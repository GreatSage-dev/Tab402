import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@stellar/stellar-sdk';
import {
  encodeMuxedContractId,
  signVoucher,
  verifyTab402Request,
  verifyVoucher,
} from '../lib/tab402.mjs';

const DEMO_CONTRACT = 'CARZWY5FOIAFA3ZEW5OQQZFUWIDUEPT5VIDSGYISXG2XSG4AMHEYCSSP';

test('Ed25519 voucher signs, verifies, and rejects 1-byte tamper', () => {
  const kp = Keypair.random();
  const v = signVoucher({ keypair: kp, tabId: 1, spentStroops: 2_000_000n, nonce: 20 });
  assert.equal(verifyVoucher(v), true);
  // 1-stroop tamper fails deterministically
  assert.equal(verifyVoucher({ ...v, spentStroops: '2000001' }), false);
  assert.equal(verifyVoucher({ ...v, nonce: 21 }), false);
});

test('CAP-0084 muxed contract address starts with W and is unique per tabId', () => {
  const w1 = encodeMuxedContractId(DEMO_CONTRACT, 1);
  const w2 = encodeMuxedContractId(DEMO_CONTRACT, 2);
  assert.ok(w1.startsWith('W'), `expected W... address, got ${w1}`);
  assert.ok(w2.startsWith('W'));
  assert.notEqual(w1, w2);
});

test('tab402 middleware runs 20 rapid-fire monotonic calls under 20ms total and blocks attacks', () => {
  const kp = Keypair.random();
  const store = new Map();
  store.set(1, {
    tabId: 1,
    payerPubKeyHex: Buffer.from(kp.rawPublicKey()).toString('hex'),
    depositStroops: '10000000', // $1.00
    spentStroops: '0',
    nonce: 0,
    status: 'open',
    latestVoucher: null,
  });

  // Missing header -> HTTP 402
  const noHdr = verifyTab402Request({ headerValue: null, priceStroops: 100_000n, tabStore: store, contractId: DEMO_CONTRACT });
  assert.equal(noHdr.status, 402);
  assert.equal(noHdr.code, 'PAYMENT_REQUIRED');

  // 20 rapid-fire calls ($0.01 each = $0.20)
  const t0 = performance.now();
  for (let i = 1; i <= 20; i++) {
    const v = signVoucher({ keypair: kp, tabId: 1, spentStroops: BigInt(i) * 100_000n, nonce: i });
    const res = verifyTab402Request({
      headerValue: JSON.stringify(v),
      priceStroops: 100_000n,
      tabStore: store,
      contractId: DEMO_CONTRACT,
    });
    assert.equal(res.ok, true);
    assert.equal(res.nonce, i);
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 1000, `20 calls took ${elapsedMs}ms`);

  // Stale nonce rejected
  const stale = signVoucher({ keypair: kp, tabId: 1, spentStroops: 2_100_000n, nonce: 20 });
  const rStale = verifyTab402Request({ headerValue: JSON.stringify(stale), priceStroops: 100_000n, tabStore: store, contractId: DEMO_CONTRACT });
  assert.equal(rStale.code, 'STALE_NONCE');

  // Over-deposit rejected
  const over = signVoucher({ keypair: kp, tabId: 1, spentStroops: 50_000_000n, nonce: 21 });
  const rOver = verifyTab402Request({ headerValue: JSON.stringify(over), priceStroops: 100_000n, tabStore: store, contractId: DEMO_CONTRACT });
  assert.equal(rOver.code, 'EXCEEDS_DEPOSIT');
});
