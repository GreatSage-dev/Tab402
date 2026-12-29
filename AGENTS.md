# Tab402 — Agent & Evaluator Guardrails (`AGENTS.md`)

**One-Sentence Summary:** Turn 5-second Stellar x402 API payments into 20ms signed tabs that settle 100 calls in 1 `W...` Muxed Contract transaction and refund unused USDC automatically.

## Pinned Protocol 30 ("Bell") Stack
- **Network:** Stellar Testnet (`https://soroban-testnet.stellar.org`, Protocol 30 "Bell")
- **Stellar CLI:** `30.1.0`
- **Soroban Rust SDK:** `30.1.0` (`CAP-0084` Muxed Contract routing, `CAP-0088` ms ledger timestamps, native `env.crypto().ed25519_verify`)
- **JS SDK:** `@stellar/stellar-sdk` `17.5.0` (Node `22+`, zero Express/ORM bloat)

## Hard Invariants (Zero-Mock Mandate)
1. **Zero Off-Chain Shortcuts:** Every Ed25519 voucher signature verified off-chain in `<1ms` is verified byte-for-byte on-chain by Soroban `env.crypto().ed25519_verify()` on `close_tab`.
2. **Exact Conservation of Value:** `payee_payout + partner_payout + payer_refund === deposit` (deterministic integer basis-points math, zero floats).
3. **Adversarial Refusal:** Over-deposit vouchers (`spent > deposit`), 1-byte tampered vouchers, stale/replayed nonces, and double-close attempts must fail deterministically on-chain.
4. **Trustless Refund Hatch:** If an API server disappears, `refund_expired(tab_id)` returns 100% of the deposit to `payer` after `expires_at`.
5. **No Secrets in Git:** `.env` is gitignored; zero `S...` secret keys in tracked files.

## Cut Order If Behind
1. Keep core Soroban `Tab402Channel` contract + live Testnet TXs + `tab402Middleware` + live 20-call split-screen race intact at all costs.
2. Drop optional Freighter browser-extension connect if it delays shipping (keep 1-click zero-wallet judge mode + real `curl` CLI).
3. Drop optional Post-Quantum `CAP-0087` toggle if `soroban-sdk 30.1.0` JS signing adds friction (native `Ed25519` is 100% on-chain and zero-shortcut).
