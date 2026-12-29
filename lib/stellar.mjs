import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Address,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
} from '@stellar/stellar-sdk';
import { encodeMuxedContractId } from './tab402.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RPC_URL = process.env.STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org';
export const NATIVE_SAC = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

function loadDotEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadDotEnv();

export function loadDeployment() {
  const p = path.join(ROOT, 'deployments', 'testnet.json');
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
}

export function getServer() {
  return new rpc.Server(RPC_URL);
}

export function getConfig() {
  const dep = loadDeployment();
  const payerSecret = (process.env.TAB402_PAYER_SECRET || '').trim();
  let payerKp = null;
  if (payerSecret) {
    try {
      payerKp = Keypair.fromSecret(payerSecret);
    } catch {
      payerKp = null;
    }
  }
  return {
    contractId: (process.env.TAB402_CONTRACT_ID || dep?.contractId || '').trim(),
    tokenId: (process.env.TAB402_TOKEN_ID || dep?.tokenId || NATIVE_SAC).trim(),
    payerKp,
    payerAddress: payerKp ? payerKp.publicKey() : (dep?.accounts?.payer || '').trim(),
    payeeAddress: (process.env.TAB402_PAYEE_ADDRESS || dep?.accounts?.payee || '').trim(),
    partnerAddress: (process.env.TAB402_PARTNER_ADDRESS || dep?.accounts?.partner || '').trim(),
    hasLiveSigner: Boolean(payerKp),
  };
}

async function submitAndWait(server, preparedTx, signerKp) {
  preparedTx.sign(signerKp);
  const t0 = performance.now();
  const sent = await server.sendTransaction(preparedTx);
  if (sent.status === 'ERROR') {
    throw new Error(`sendTransaction failed: ${JSON.stringify(sent.errorResult)}`);
  }
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const res = await server.getTransaction(sent.hash);
    if (res.status === 'SUCCESS') {
      return {
        txHash: sent.hash,
        ledger: res.ledger,
        latencyMs: Math.round(performance.now() - t0),
        returnValue: res.returnValue ? scValToNative(res.returnValue) : null,
      };
    }
    if (res.status === 'FAILED') {
      throw new Error(`Transaction failed on-chain: ${sent.hash}`);
    }
  }
  throw new Error(`Timed out waiting for TX ${sent.hash}`);
}

export async function readTokenBalance(address) {
  const cfg = getConfig();
  if (!address || !cfg.tokenId) return 0n;
  const server = getServer();
  const source = await server.getAccount(address);
  const tokenContract = new Contract(cfg.tokenId);
  const tx = new TransactionBuilder(source, { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(tokenContract.call('balance', Address.fromString(address).toScVal()))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result?.retval) return 0n;
  return BigInt(scValToNative(sim.result.retval));
}

export async function getProtocolStats() {
  const cfg = getConfig();
  if (!cfg.contractId || !cfg.payerAddress) return null;
  const server = getServer();
  const source = await server.getAccount(cfg.payerAddress);
  const contract = new Contract(cfg.contractId);
  const tx = new TransactionBuilder(source, { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(contract.call('get_stats'))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result?.retval) return null;
  const raw = scValToNative(sim.result.retval);
  return {
    totalTabsOpened: Number(raw.total_tabs_opened),
    totalTabsClosed: Number(raw.total_tabs_closed),
    totalCallsSettled: Number(raw.total_calls_settled),
    totalVolumeStroops: BigInt(raw.total_volume_settled).toString(),
  };
}

export async function getTabOnChain(tabId) {
  const cfg = getConfig();
  if (!cfg.contractId || !cfg.payerAddress) return null;
  const server = getServer();
  const source = await server.getAccount(cfg.payerAddress);
  const contract = new Contract(cfg.contractId);
  const tx = new TransactionBuilder(source, { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(contract.call('get_tab', nativeToScVal(BigInt(tabId), { type: 'u64' })))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result?.retval) return null;
  const raw = scValToNative(sim.result.retval);
  const statusTag = Array.isArray(raw.status) ? raw.status[0] : String(raw.status || 'Open');
  return {
    tabId: Number(raw.id ?? tabId),
    wAddress: encodeMuxedContractId(cfg.contractId, Number(raw.id ?? tabId)),
    payerPubKeyHex: Buffer.from(raw.payer_pubkey).toString('hex'),
    depositStroops: BigInt(raw.deposit).toString(),
    spentStroops: BigInt(raw.spent ?? 0).toString(),
    nonce: Number(raw.settled_nonce ?? 0),
    partnerBps: Number(raw.partner_bps ?? 1500),
    status: statusTag === 'Open' ? 'open' : statusTag === 'Closed' ? 'closed' : 'refunded',
  };
}

export async function openTabOnChain({ depositStroops, partnerBps = 1500, ttlSecs = 3600 }) {
  const cfg = getConfig();
  if (!cfg.payerKp || !cfg.contractId) throw new Error('Live Testnet signer or contract not configured');
  const server = getServer();
  const source = await server.getAccount(cfg.payerAddress);
  const contract = new Contract(cfg.contractId);
  const tx = new TransactionBuilder(source, { fee: '100000', networkPassphrase: Networks.TESTNET })
    .addOperation(
      contract.call(
        'open_tab',
        Address.fromString(cfg.payerAddress).toScVal(),
        nativeToScVal(Buffer.from(cfg.payerKp.rawPublicKey()), { type: 'bytes' }),
        Address.fromString(cfg.payeeAddress).toScVal(),
        Address.fromString(cfg.partnerAddress).toScVal(),
        nativeToScVal(Number(partnerBps), { type: 'u32' }),
        Address.fromString(cfg.tokenId).toScVal(),
        nativeToScVal(BigInt(depositStroops), { type: 'i128' }),
        nativeToScVal(BigInt(ttlSecs), { type: 'u64' })
      )
    )
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  const res = await submitAndWait(server, prepared, cfg.payerKp);
  const tabId = Number(res.returnValue);
  return {
    tabId,
    wAddress: encodeMuxedContractId(cfg.contractId, tabId),
    txHash: res.txHash,
    ledger: res.ledger,
    latencyMs: res.latencyMs,
  };
}

export async function closeTabOnChain({ tabId, spentStroops, nonce, signatureHex }) {
  const cfg = getConfig();
  if (!cfg.payerKp || !cfg.contractId) throw new Error('Live Testnet signer or contract not configured');
  const server = getServer();
  const source = await server.getAccount(cfg.payerAddress);
  const contract = new Contract(cfg.contractId);
  const tx = new TransactionBuilder(source, { fee: '100000', networkPassphrase: Networks.TESTNET })
    .addOperation(
      contract.call(
        'close_tab',
        nativeToScVal(BigInt(tabId), { type: 'u64' }),
        nativeToScVal(BigInt(spentStroops), { type: 'i128' }),
        nativeToScVal(BigInt(nonce), { type: 'u64' }),
        nativeToScVal(Buffer.from(signatureHex, 'hex'), { type: 'bytes' })
      )
    )
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  const res = await submitAndWait(server, prepared, cfg.payerKp);
  const r = res.returnValue || {};
  return {
    txHash: res.txHash,
    ledger: res.ledger,
    latencyMs: res.latencyMs,
    receipt: {
      tabId: Number(r.tab_id ?? tabId),
      spentStroops: BigInt(r.spent_amount ?? spentStroops).toString(),
      payeePayoutStroops: BigInt(r.payee_payout ?? 0).toString(),
      partnerPayoutStroops: BigInt(r.partner_payout ?? 0).toString(),
      payerRefundStroops: BigInt(r.payer_refund ?? 0).toString(),
      callsSettled: Number(r.calls_settled ?? nonce),
      closedAt: Number(r.closed_at ?? 0),
    },
  };
}

export async function simulateCloseOnChain({ tabId, spentStroops, nonce, signatureHex }) {
  const cfg = getConfig();
  const server = getServer();
  const source = await server.getAccount(cfg.payerAddress);
  const contract = new Contract(cfg.contractId);
  const tx = new TransactionBuilder(source, { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(
      contract.call(
        'close_tab',
        nativeToScVal(BigInt(tabId), { type: 'u64' }),
        nativeToScVal(BigInt(spentStroops), { type: 'i128' }),
        nativeToScVal(BigInt(nonce), { type: 'u64' }),
        nativeToScVal(Buffer.from(signatureHex, 'hex'), { type: 'bytes' })
      )
    )
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationSuccess(sim)) return { ok: true };
  return { ok: false, error: sim.error || 'Soroban simulation rejected' };
}
