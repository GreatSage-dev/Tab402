#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token, Address, Bytes, BytesN, Env,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum TabError {
    InvalidDeposit = 1,
    InvalidPartnerBps = 2,
    InvalidTtl = 3,
    TabNotFound = 4,
    TabAlreadyClosed = 5,
    InvalidSpentAmount = 6,
    ExceedsDeposit = 7,
    InvalidNonce = 8,
    TabNotExpired = 9,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum TabStatus {
    Open = 0,
    Closed = 1,
    Refunded = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Tab {
    pub id: u64,
    pub payer: Address,
    pub payer_pubkey: BytesN<32>,
    pub payee: Address,
    pub partner: Address,
    pub partner_bps: u32,
    pub token: Address,
    pub deposit: i128,
    pub spent: i128,
    pub settled_nonce: u64,
    pub created_at: u64,
    pub expires_at: u64,
    pub status: TabStatus,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CloseReceipt {
    pub tab_id: u64,
    pub spent_amount: i128,
    pub payee_payout: i128,
    pub partner_payout: i128,
    pub payer_refund: i128,
    pub calls_settled: u64,
    pub closed_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProtocolStats {
    pub total_tabs_opened: u64,
    pub total_tabs_closed: u64,
    pub total_calls_settled: u64,
    pub total_volume_settled: i128,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    NextTabId,
    Tab(u64),
    Stats,
}

fn voucher_digest(
    env: &Env,
    payer_pubkey: &BytesN<32>,
    tab_id: u64,
    spent_amount: i128,
    nonce: u64,
) -> BytesN<32> {
    let mut preimage = Bytes::new(env);
    preimage.append(&Bytes::from_slice(env, b"TAB402:"));
    preimage.append(&Bytes::from_slice(env, &payer_pubkey.to_array()));
    preimage.append(&Bytes::from_slice(env, &tab_id.to_be_bytes()));
    preimage.append(&Bytes::from_slice(env, &spent_amount.to_be_bytes()));
    preimage.append(&Bytes::from_slice(env, &nonce.to_be_bytes()));
    env.crypto().sha256(&preimage).into()
}

#[contract]
pub struct Tab402Channel;

#[contractimpl]
impl Tab402Channel {
    /// Opens a prepaid bar-tab channel backed by a unique tab_id (1:1 with CAP-0084 W... address).
    pub fn open_tab(
        env: Env,
        payer: Address,
        payer_pubkey: BytesN<32>,
        payee: Address,
        partner: Address,
        partner_bps: u32,
        token: Address,
        deposit: i128,
        ttl_secs: u64,
    ) -> Result<u64, TabError> {
        if deposit <= 0 {
            return Err(TabError::InvalidDeposit);
        }
        if partner_bps > 5_000 {
            return Err(TabError::InvalidPartnerBps);
        }
        if ttl_secs < 60 || ttl_secs > 2_592_000 {
            return Err(TabError::InvalidTtl);
        }

        payer.require_auth();

        let token_client = token::Client::new(&env, &token);
        token_client.transfer(&payer, &env.current_contract_address(), &deposit);

        let next_id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextTabId)
            .unwrap_or(1u64);
        let now = env.ledger().timestamp();

        let tab = Tab {
            id: next_id,
            payer,
            payer_pubkey,
            payee,
            partner,
            partner_bps,
            token,
            deposit,
            spent: 0,
            settled_nonce: 0,
            created_at: now,
            expires_at: now.saturating_add(ttl_secs),
            status: TabStatus::Open,
        };

        env.storage().persistent().set(&DataKey::Tab(next_id), &tab);
        env.storage()
            .instance()
            .set(&DataKey::NextTabId, &(next_id + 1));

        let mut stats = Self::get_stats(env.clone());
        stats.total_tabs_opened += 1;
        env.storage().instance().set(&DataKey::Stats, &stats);

        Ok(next_id)
    }

    /// Settles N off-chain HTTP 402 calls in 1 TX: verifies Ed25519 voucher, splits revenue, refunds remainder.
    pub fn close_tab(
        env: Env,
        tab_id: u64,
        spent_amount: i128,
        nonce: u64,
        signature: BytesN<64>,
    ) -> Result<CloseReceipt, TabError> {
        let mut tab: Tab = env
            .storage()
            .persistent()
            .get(&DataKey::Tab(tab_id))
            .ok_or(TabError::TabNotFound)?;

        if tab.status != TabStatus::Open {
            return Err(TabError::TabAlreadyClosed);
        }
        if spent_amount < 0 {
            return Err(TabError::InvalidSpentAmount);
        }
        if spent_amount > tab.deposit {
            return Err(TabError::ExceedsDeposit);
        }
        if nonce == 0 {
            return Err(TabError::InvalidNonce);
        }

        // Native Soroban Ed25519 verification over SHA-256("TAB402:" || pubkey || tab_id || spent || nonce)
        let digest = voucher_digest(&env, &tab.payer_pubkey, tab_id, spent_amount, nonce);
        let msg: Bytes = digest.into();
        env.crypto()
            .ed25519_verify(&tab.payer_pubkey, &msg, &signature);

        // Exact integer basis-points split: payee + partner + refund == deposit
        let partner_payout = (spent_amount * (tab.partner_bps as i128)) / 10_000;
        let payee_payout = spent_amount - partner_payout;
        let payer_refund = tab.deposit - spent_amount;

        let token_client = token::Client::new(&env, &tab.token);
        let self_addr = env.current_contract_address();

        if payee_payout > 0 {
            token_client.transfer(&self_addr, &tab.payee, &payee_payout);
        }
        if partner_payout > 0 {
            token_client.transfer(&self_addr, &tab.partner, &partner_payout);
        }
        if payer_refund > 0 {
            token_client.transfer(&self_addr, &tab.payer, &payer_refund);
        }

        let now = env.ledger().timestamp();
        tab.spent = spent_amount;
        tab.settled_nonce = nonce;
        tab.status = TabStatus::Closed;
        env.storage().persistent().set(&DataKey::Tab(tab_id), &tab);

        let mut stats = Self::get_stats(env.clone());
        stats.total_tabs_closed += 1;
        stats.total_calls_settled += nonce;
        stats.total_volume_settled += spent_amount;
        env.storage().instance().set(&DataKey::Stats, &stats);

        Ok(CloseReceipt {
            tab_id,
            spent_amount,
            payee_payout,
            partner_payout,
            payer_refund,
            calls_settled: nonce,
            closed_at: now,
        })
    }

    /// Trustless unilateral refund if the API provider disappears past expires_at.
    pub fn refund_expired(env: Env, tab_id: u64) -> Result<i128, TabError> {
        let mut tab: Tab = env
            .storage()
            .persistent()
            .get(&DataKey::Tab(tab_id))
            .ok_or(TabError::TabNotFound)?;

        if tab.status != TabStatus::Open {
            return Err(TabError::TabAlreadyClosed);
        }
        if env.ledger().timestamp() < tab.expires_at {
            return Err(TabError::TabNotExpired);
        }

        let token_client = token::Client::new(&env, &tab.token);
        token_client.transfer(&env.current_contract_address(), &tab.payer, &tab.deposit);

        tab.status = TabStatus::Refunded;
        env.storage().persistent().set(&DataKey::Tab(tab_id), &tab);
        Ok(tab.deposit)
    }

    pub fn get_tab(env: Env, tab_id: u64) -> Result<Tab, TabError> {
        env.storage()
            .persistent()
            .get(&DataKey::Tab(tab_id))
            .ok_or(TabError::TabNotFound)
    }

    pub fn get_stats(env: Env) -> ProtocolStats {
        env.storage()
            .instance()
            .get(&DataKey::Stats)
            .unwrap_or(ProtocolStats {
                total_tabs_opened: 0,
                total_tabs_closed: 0,
                total_calls_settled: 0,
                total_volume_settled: 0,
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    use sha2::{Digest, Sha256};
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::token::StellarAssetClient;

    fn sign_voucher(
        sk: &SigningKey,
        tab_id: u64,
        spent_amount: i128,
        nonce: u64,
    ) -> ([u8; 32], [u8; 64]) {
        let pk = sk.verifying_key().to_bytes();
        let mut h = Sha256::new();
        h.update(b"TAB402:");
        h.update(pk);
        h.update(tab_id.to_be_bytes());
        h.update(spent_amount.to_be_bytes());
        h.update(nonce.to_be_bytes());
        let digest = h.finalize();
        let sig = sk.sign(&digest).to_bytes();
        (pk, sig)
    }

    fn setup<'a>() -> (
        Env,
        Tab402ChannelClient<'a>,
        Address,
        Address,
        Address,
        Address,
        SigningKey,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_767_000_000);

        let contract_id = env.register(Tab402Channel, ());
        let client = Tab402ChannelClient::new(&env, &contract_id);

        let token_admin = Address::generate(&env);
        let sac = env.register_stellar_asset_contract_v2(token_admin);
        let token_addr = sac.address();
        let payer = Address::generate(&env);
        let payee = Address::generate(&env);
        let partner = Address::generate(&env);

        StellarAssetClient::new(&env, &token_addr).mint(&payer, &100_000_000);
        let sk = SigningKey::from_bytes(&[7u8; 32]);

        (env, client, token_addr, payer, payee, partner, sk)
    }

    #[test]
    fn happy_path_20_calls_settle_split_and_refund() {
        let (env, client, token_addr, payer, payee, partner, sk) = setup();
        let pk_bytes = BytesN::from_array(&env, &sk.verifying_key().to_bytes());

        // Deposit 10_000_000 stroops ($1.00), 15% (1500 bps) partner split
        let tab_id = client.open_tab(
            &payer,
            &pk_bytes,
            &payee,
            &partner,
            &1_500,
            &token_addr,
            &10_000_000,
            &3_600,
        );
        assert_eq!(tab_id, 1);

        // 20 off-chain API calls * 100_000 stroops ($0.01) = 2_000_000 ($0.20)
        let (_, sig_arr) = sign_voucher(&sk, tab_id, 2_000_000, 20);
        let receipt = client.close_tab(
            &tab_id,
            &2_000_000,
            &20,
            &BytesN::from_array(&env, &sig_arr),
        );

        assert_eq!(receipt.payee_payout, 1_700_000);
        assert_eq!(receipt.partner_payout, 300_000);
        assert_eq!(receipt.payer_refund, 8_000_000);
        assert_eq!(receipt.calls_settled, 20);

        // Conservation invariant check
        let tc = token::Client::new(&env, &token_addr);
        assert_eq!(tc.balance(&payee), 1_700_000);
        assert_eq!(tc.balance(&partner), 300_000);
        assert_eq!(tc.balance(&payer), 98_000_000); // 100M - 10M + 8M refund

        let stats = client.get_stats();
        assert_eq!(stats.total_tabs_opened, 1);
        assert_eq!(stats.total_tabs_closed, 1);
        assert_eq!(stats.total_calls_settled, 20);
        assert_eq!(stats.total_volume_settled, 2_000_000);
    }

    #[test]
    fn rejects_over_deposit_voucher() {
        let (env, client, token_addr, payer, payee, partner, sk) = setup();
        let pk_bytes = BytesN::from_array(&env, &sk.verifying_key().to_bytes());
        let tab_id = client.open_tab(
            &payer, &pk_bytes, &payee, &partner, &1_000, &token_addr, &10_000_000, &3_600,
        );
        let (_, sig_arr) = sign_voucher(&sk, tab_id, 50_000_000, 50);
        let res = client.try_close_tab(&tab_id, &50_000_000, &50, &BytesN::from_array(&env, &sig_arr));
        assert_eq!(res, Err(Ok(TabError::ExceedsDeposit)));
    }

    #[test]
    #[should_panic]
    fn rejects_one_byte_tampered_voucher() {
        let (env, client, token_addr, payer, payee, partner, sk) = setup();
        let pk_bytes = BytesN::from_array(&env, &sk.verifying_key().to_bytes());
        let tab_id = client.open_tab(
            &payer, &pk_bytes, &payee, &partner, &1_000, &token_addr, &10_000_000, &3_600,
        );
        let (_, sig_arr) = sign_voucher(&sk, tab_id, 2_000_000, 20);
        // Attacker bumps spent_amount by 1 stroop
        client.close_tab(&tab_id, &2_000_001, &20, &BytesN::from_array(&env, &sig_arr));
    }

    #[test]
    fn rejects_double_close_replay() {
        let (env, client, token_addr, payer, payee, partner, sk) = setup();
        let pk_bytes = BytesN::from_array(&env, &sk.verifying_key().to_bytes());
        let tab_id = client.open_tab(
            &payer, &pk_bytes, &payee, &partner, &1_000, &token_addr, &10_000_000, &3_600,
        );
        let (_, sig_arr) = sign_voucher(&sk, tab_id, 2_000_000, 20);
        client.close_tab(&tab_id, &2_000_000, &20, &BytesN::from_array(&env, &sig_arr));

        let replay = client.try_close_tab(&tab_id, &2_000_000, &20, &BytesN::from_array(&env, &sig_arr));
        assert_eq!(replay, Err(Ok(TabError::TabAlreadyClosed)));
    }

    #[test]
    fn unilateral_refund_after_expiry_and_rejects_early_refund() {
        let (env, client, token_addr, payer, payee, partner, sk) = setup();
        let pk_bytes = BytesN::from_array(&env, &sk.verifying_key().to_bytes());
        let tab_id = client.open_tab(
            &payer, &pk_bytes, &payee, &partner, &1_000, &token_addr, &10_000_000, &600,
        );

        assert_eq!(client.try_refund_expired(&tab_id), Err(Ok(TabError::TabNotExpired)));

        env.ledger().set_timestamp(1_767_000_601);
        let refunded = client.refund_expired(&tab_id);
        assert_eq!(refunded, 10_000_000);
        assert_eq!(token::Client::new(&env, &token_addr).balance(&payer), 100_000_000);
    }

    #[test]
    fn rejects_invalid_open_params() {
        let (env, client, token_addr, payer, payee, partner, sk) = setup();
        let pk_bytes = BytesN::from_array(&env, &sk.verifying_key().to_bytes());
        assert_eq!(
            client.try_open_tab(&payer, &pk_bytes, &payee, &partner, &1_000, &token_addr, &0, &600),
            Err(Ok(TabError::InvalidDeposit))
        );
        assert_eq!(
            client.try_open_tab(&payer, &pk_bytes, &payee, &partner, &6_000, &token_addr, &1_000, &600),
            Err(Ok(TabError::InvalidPartnerBps))
        );
        assert_eq!(
            client.try_open_tab(&payer, &pk_bytes, &payee, &partner, &1_000, &token_addr, &1_000, &10),
            Err(Ok(TabError::InvalidTtl))
        );
    }
}
