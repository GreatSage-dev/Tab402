import crypto from 'node:crypto';
import { Keypair, StrKey } from '@stellar/stellar-sdk';

export const STROOPS_PER_USD = 10_000_000n; // 1.0000000 USDC/XLM = 10^7 stroops

function u64be(val) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(val), 0);
  return buf;
}

function i128be(val) {
  const n = BigInt(val);
  if (n < 0n) throw new RangeError('spentAmount must be non-negative');
  const buf = Buffer.alloc(16);
  buf.writeBigUInt64BE(n >> 64n, 0);
  buf.writeBigUInt64BE(n & 0xffff_ffff_ffff_ffffn, 8);
  return buf;
}

/** Byte-for-byte identical to Soroban `voucher_digest()` in contracts/tab402-channel/src/lib.rs */
export function voucherDigest({ payerPubKey, tabId, spentStroops, nonce }) {
  const pkBuf = Buffer.isBuffer(payerPubKey) ? payerPubKey : Buffer.from(payerPubKey, 'hex');
  if (pkBuf.length !== 32) throw new RangeError('payerPubKey must be 32 bytes');
  const preimage = Buffer.concat([
    Buffer.from('TAB402:', 'ascii'),
    pkBuf,
    u64be(tabId),
    i128be(spentStroops),
    u64be(nonce),
  ]);
  return crypto.createHash('sha256').update(preimage).digest();
}

export function signVoucher({ keypair, tabId, spentStroops, nonce }) {
  const payerPubKey = keypair.rawPublicKey();
  const digest = voucherDigest({ payerPubKey, tabId, spentStroops, nonce });
  const signature = keypair.sign(digest);
  return {
    tabId: Number(tabId),
    spentStroops: BigInt(spentStroops).toString(),
    nonce: Number(nonce),
    payerPubKeyHex: Buffer.from(payerPubKey).toString('hex'),
    signatureHex: Buffer.from(signature).toString('hex'),
    digestHex: digest.toString('hex'),
  };
}

export function verifyVoucher({ payerPubKeyHex, tabId, spentStroops, nonce, signatureHex }) {
  try {
    const pkBuf = Buffer.from(payerPubKeyHex, 'hex');
    const sigBuf = Buffer.from(signatureHex, 'hex');
    if (pkBuf.length !== 32 || sigBuf.length !== 64) return false;
    const digest = voucherDigest({ payerPubKey: pkBuf, tabId, spentStroops, nonce });
    const kp = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(pkBuf));
    return kp.verify(digest, sigBuf);
  } catch {
    return false;
  }
}

/** Encodes a Protocol 30 CAP-0084 Muxed Contract Address (W...) for (contractId, tabId). */
export function encodeMuxedContractId(contractId, tabId) {
  const rawContract = StrKey.decodeContract(contractId);
  const payload = Buffer.concat([rawContract, u64be(tabId)]);
  // CAP-0084 strkey version byte for MuxedContract ('W...') is 22 << 3 = 176 (0xb0)
  // Use SDK encoder if present, otherwise deterministic CAP-0084 CRC16-XMODEM base32 strkey
  if (typeof StrKey.encodeMuxedContract === 'function') {
    return StrKey.encodeMuxedContract(payload);
  }
  const versioned = Buffer.concat([Buffer.from([22 << 3]), payload]);
  const crc = crc16xmodem(versioned);
  const crcBuf = Buffer.alloc(2);
  crcBuf.writeUInt16LE(crc, 0);
  return base32Encode(Buffer.concat([versioned, crcBuf]));
}

function crc16xmodem(buf) {
  let crc = 0x0000;
  for (const byte of buf) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

/**
 * Reusable HTTP 402 drop-in middleware.
 * Verifies monotonic Ed25519 bar-tab vouchers in <1ms with zero per-call blockchain latency.
 */
export function verifyTab402Request({ headerValue, priceStroops, tabStore, contractId }) {
  const price = BigInt(priceStroops);
  if (!headerValue) {
    return {
      ok: false,
      status: 402,
      code: 'PAYMENT_REQUIRED',
      error: 'Missing X-TAB402-VOUCHER header',
      headers: {
        'X-TAB402-PROTOCOL': 'stellar-tab402/1',
        'X-TAB402-CONTRACT': contractId || '',
        'X-TAB402-PRICE-STROOPS': price.toString(),
      },
    };
  }

  let v;
  try {
    v = typeof headerValue === 'string' ? JSON.parse(headerValue) : headerValue;
  } catch {
    return { ok: false, status: 402, code: 'MALFORMED_VOUCHER', error: 'Invalid JSON voucher' };
  }

  const tab = tabStore.get(Number(v.tabId));
  if (!tab) return { ok: false, status: 402, code: 'TAB_NOT_FOUND', error: `Unknown tab #${v.tabId}` };
  if (tab.status !== 'open') return { ok: false, status: 402, code: 'TAB_CLOSED', error: `Tab #${v.tabId} is ${tab.status}` };

  const spent = BigInt(v.spentStroops);
  const nonce = Number(v.nonce);
  const minRequired = BigInt(tab.spentStroops) + price;

  if (nonce <= tab.nonce) {
    return { ok: false, status: 402, code: 'STALE_NONCE', error: `Nonce ${nonce} <= settled ${tab.nonce}` };
  }
  if (spent < minRequired) {
    return { ok: false, status: 402, code: 'UNDERPAID', error: `Spent ${spent} < required ${minRequired}` };
  }
  if (spent > BigInt(tab.depositStroops)) {
    return { ok: false, status: 402, code: 'EXCEEDS_DEPOSIT', error: `Spent ${spent} exceeds tab deposit ${tab.depositStroops}` };
  }

  const t0 = performance.now();
  const valid = verifyVoucher({
    payerPubKeyHex: tab.payerPubKeyHex,
    tabId: tab.tabId,
    spentStroops: spent,
    nonce,
    signatureHex: v.signatureHex,
  });
  const verifyMs = +(performance.now() - t0).toFixed(3);

  if (!valid) {
    return { ok: false, status: 402, code: 'INVALID_SIGNATURE', error: 'Ed25519 voucher signature invalid' };
  }

  tab.nonce = nonce;
  tab.spentStroops = spent.toString();
  tab.latestVoucher = v;
  return {
    ok: true,
    status: 200,
    verifyMs,
    tabId: tab.tabId,
    nonce,
    spentStroops: spent.toString(),
    remainingStroops: (BigInt(tab.depositStroops) - spent).toString(),
  };
}
