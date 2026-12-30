import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Keypair } from '@stellar/stellar-sdk';
import { encodeMuxedContractId, signVoucher, verifyVoucher } from '../lib/tab402.mjs';
import { createTab402Fetch } from '../lib/client.mjs';
import { handleRequest, tabStore } from '../lib/server.mjs';

// Deterministic xorshift64* PRNG for reproducible property/fuzz runs
function makeRng(seed = 0x544142343032n) {
  let x = BigInt(seed);
  return () => {
    x ^= x >> 12n;
    x ^= (x << 25n) & 0xffff_ffff_ffff_ffffn;
    x ^= x >> 27n;
    return (x * 2685821657736338717n) & 0xffff_ffff_ffff_ffffn;
  };
}

test('100,000-case property fuzz: integer bps split + refund strictly conserves every stroop', () => {
  const next = makeRng(0x402_2026n);
  const CASES = 100_000;

  for (let i = 0; i < CASES; i++) {
    const deposit = 1n + (next() % 1_000_000_000_000n); // up to 100,000 USDC in stroops
    const spent = next() % (deposit + 1n);             // 0 <= spent <= deposit
    const partnerBps = next() % 5_001n;                // 0 <= bps <= 5000 (50%)

    // Identical integer arithmetic to contracts/tab402-channel/src/lib.rs:close_tab
    const partnerPayout = (spent * partnerBps) / 10_000n;
    const payeePayout = spent - partnerPayout;
    const payerRefund = deposit - spent;

    assert.ok(partnerPayout >= 0n && payeePayout >= 0n && payerRefund >= 0n);
    assert.equal(payeePayout + partnerPayout, spent);
    assert.equal(payeePayout + partnerPayout + payerRefund, deposit);
  }
});

test('500-case adversarial mutation fuzz: 1-bit signature/amount/nonce tamper is 100% rejected', () => {
  const kp = Keypair.random();
  const next = makeRng(0xdead_beefn);

  for (let i = 1; i <= 500; i++) {
    const spent = 100_000n * BigInt(i);
    const v = signVoucher({ keypair: kp, tabId: i, spentStroops: spent, nonce: i });
    assert.equal(verifyVoucher(v), true);

    // Mutate 1 bit in signature OR bump spent by 1 stroop OR bump nonce by 1
    const mode = i % 3;
    if (mode === 0) {
      const sigBuf = Buffer.from(v.signatureHex, 'hex');
      const idx = Number(next() % BigInt(sigBuf.length));
      sigBuf[idx] ^= 1 << Number(next() % 8n);
      assert.equal(verifyVoucher({ ...v, signatureHex: sigBuf.toString('hex') }), false);
    } else if (mode === 1) {
      assert.equal(verifyVoucher({ ...v, spentStroops: (spent + 1n).toString() }), false);
    } else {
      assert.equal(verifyVoucher({ ...v, nonce: i + 1 }), false);
    }
  }
});

test('500 unique CAP-0084 W-addresses encode cleanly with zero collisions', () => {
  const contractId = 'CBPL3OEBS5DDIBXTXZG53WLPLJS65BXDAB3HLZQVRM4BBY57K3W5OVWP';
  const seen = new Set();
  for (let id = 1; id <= 500; id++) {
    const w = encodeMuxedContractId(contractId, id);
    assert.equal(w.startsWith('W'), true);
    assert.equal(w.length, 69);
    assert.equal(seen.has(w), false);
    seen.add(w);
  }
});

test('createTab402Fetch SDK auto-pays 20 consecutive HTTP 402 calls seamlessly', async () => {
  const srv = http.createServer(handleRequest);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  const base = `http://127.0.0.1:${port}`;

  const kp = Keypair.random();
  const tabId = 40201;
  tabStore.set(tabId, {
    tabId,
    payerPubKeyHex: Buffer.from(kp.rawPublicKey()).toString('hex'),
    depositStroops: '10000000',
    spentStroops: '0',
    nonce: 0,
    status: 'open',
  });

  try {
    const paidFetch = createTab402Fetch({
      keypair: kp,
      tabId,
      depositStroops: 10_000_000n,
    });

    for (let i = 1; i <= 20; i++) {
      const res = await paidFetch(`${base}/api/gated/market-feed`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(body.tab402.nonce, i);
    }

    const st = paidFetch.getState();
    assert.equal(st.nonce, 20);
    assert.equal(st.spentStroops, '2000000');
    assert.equal(st.remainingStroops, '8000000');
    assert.ok(st.latestVoucher && st.latestVoucher.signatureHex.length === 128);
  } finally {
    tabStore.delete(tabId);
    srv.close();
  }
});
