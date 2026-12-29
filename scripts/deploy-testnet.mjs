import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { Keypair } from '@stellar/stellar-sdk';
import { signVoucher } from '../lib/tab402.mjs';
import { closeTabOnChain, NATIVE_SAC, openTabOnChain, simulateCloseOnChain } from '../lib/stellar.mjs';

async function fund(pub) {
  const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(pub)}`);
  if (!res.ok) throw new Error(`Friendbot failed for ${pub}: ${res.status}`);
}

async function main() {
  console.log('[1/5] Generating and funding 3 Testnet accounts (Payer, Payee, Partner)...');
  const payer = Keypair.random();
  const payee = Keypair.random();
  const partner = Keypair.random();
  await Promise.all([fund(payer.publicKey()), fund(payee.publicKey()), fund(partner.publicKey())]);

  console.log('[2/5] Building optimized Soroban WASM (wasm32v1-none)...');
  execSync('stellar contract build --manifest-path contracts/tab402-channel/Cargo.toml', {
    stdio: 'inherit',
    env: { ...process.env, RUSTUP_TOOLCHAIN: 'stable-x86_64-pc-windows-gnu' },
  });
  const wasmPath = path.resolve('target/wasm32v1-none/release/tab402_channel.wasm');
  if (!fs.existsSync(wasmPath)) throw new Error(`WASM not found at ${wasmPath}`);

  console.log('[3/5] Deploying Tab402Channel to Stellar Protocol 30 Testnet...');
  const contractId = execSync(
    `stellar contract deploy --wasm "${wasmPath}" --source-account "${payer.secret()}" --network testnet`,
    { encoding: 'utf8' }
  ).trim();
  console.log('   Contract ID:', contractId);

  // Persist .env (gitignored) & process.env for live test TXs
  const envContent = [
    `STELLAR_RPC_URL=https://soroban-testnet.stellar.org`,
    `TAB402_CONTRACT_ID=${contractId}`,
    `TAB402_TOKEN_ID=${NATIVE_SAC}`,
    `TAB402_PAYER_SECRET=${payer.secret()}`,
    `TAB402_PAYEE_ADDRESS=${payee.publicKey()}`,
    `TAB402_PARTNER_ADDRESS=${partner.publicKey()}`,
  ].join('\n');
  fs.writeFileSync('.env', envContent + '\n');
  process.env.TAB402_CONTRACT_ID = contractId;
  process.env.TAB402_TOKEN_ID = NATIVE_SAC;
  process.env.TAB402_PAYER_SECRET = payer.secret();
  process.env.TAB402_PAYEE_ADDRESS = payee.publicKey();
  process.env.TAB402_PARTNER_ADDRESS = partner.publicKey();

  console.log('[4/5] Executing live Testnet open_tab ($1.00) -> 20 signed vouchers -> close_tab ($0.20)...');
  const openRes = await openTabOnChain({ depositStroops: 10_000_000n, partnerBps: 1500, ttlSecs: 3600 });
  console.log('   open_tab TX:', openRes.txHash, '| W-Address:', openRes.wAddress);

  const v20 = signVoucher({ keypair: payer, tabId: openRes.tabId, spentStroops: 2_000_000n, nonce: 20 });
  const closeRes = await closeTabOnChain({
    tabId: openRes.tabId,
    spentStroops: 2_000_000n,
    nonce: 20,
    signatureHex: v20.signatureHex,
  });
  console.log('   close_tab TX:', closeRes.txHash, '| Receipt:', closeRes.receipt);

  console.log('[5/5] Verifying on-chain adversarial rejection (double-close replay)...');
  const replaySim = await simulateCloseOnChain({
    tabId: openRes.tabId,
    spentStroops: 2_000_000n,
    nonce: 20,
    signatureHex: v20.signatureHex,
  });
  if (replaySim.ok) throw new Error('Expected replay attack to fail on-chain!');
  console.log('   Replay rejected on-chain:', replaySim.error);

  fs.mkdirSync('deployments', { recursive: true });
  const dep = {
    network: 'Stellar Testnet (Protocol 30 "Bell")',
    rpcUrl: 'https://soroban-testnet.stellar.org',
    deployedAt: new Date().toISOString(),
    contractId,
    tokenId: NATIVE_SAC,
    accounts: {
      payer: payer.publicKey(),
      payee: payee.publicKey(),
      partner: partner.publicKey(),
    },
    transactions: {
      openTab1: openRes.txHash,
      closeTab1: closeRes.txHash,
    },
    sampleTab1: {
      tabId: openRes.tabId,
      wAddress: openRes.wAddress,
      receipt: closeRes.receipt,
      replayRejectedOnChain: replaySim.error,
    },
  };
  fs.writeFileSync('deployments/testnet.json', JSON.stringify(dep, null, 2) + '\n');
  console.log('[DONE] Saved deployments/testnet.json and .env!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
