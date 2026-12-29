import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Keypair } from '@stellar/stellar-sdk';
import { handleRequest, tabStore } from '../server.mjs';
import { signVoucher } from '../lib/tab402.mjs';

test('HTTP 402 middleware enforces payment required and unlocks on valid Ed25519 voucher', async () => {
  const srv = http.createServer(handleRequest);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Unpaid request -> HTTP 402 with X-TAB402 headers
    const r402 = await fetch(`${base}/api/gated/market-feed`);
    assert.equal(r402.status, 402);
    assert.equal(r402.headers.get('x-tab402-protocol'), 'stellar-tab402/1');

    // 2. Seed an open tab and send 5 rapid-fire paid requests
    const kp = Keypair.random();
    tabStore.set(999, {
      tabId: 999,
      payerPubKeyHex: Buffer.from(kp.rawPublicKey()).toString('hex'),
      depositStroops: '10000000',
      spentStroops: '0',
      nonce: 0,
      status: 'open',
    });

    for (let i = 1; i <= 5; i++) {
      const v = signVoucher({ keypair: kp, tabId: 999, spentStroops: BigInt(i) * 100_000n, nonce: i });
      const res = await fetch(`${base}/api/gated/market-feed`, {
        headers: { 'X-TAB402-VOUCHER': JSON.stringify(v) },
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(body.tab402.nonce, i);
      assert.equal(body.data.asset, 'XLM/USDC');
    }

    // 3. Replaying nonce 5 fails with 402 STALE_NONCE
    const replayV = signVoucher({ keypair: kp, tabId: 999, spentStroops: 600_000n, nonce: 5 });
    const rReplay = await fetch(`${base}/api/gated/market-feed`, {
      headers: { 'X-TAB402-VOUCHER': JSON.stringify(replayV) },
    });
    assert.equal(rReplay.status, 402);
    const replayJson = await rReplay.json();
    assert.equal(replayJson.code, 'STALE_NONCE');

    // 4. Status endpoint responds 200
    const rStatus = await fetch(`${base}/api/status`);
    assert.equal(rStatus.status, 200);
    const st = await rStatus.json();
    assert.equal(st.ok, true);
  } finally {
    tabStore.delete(999);
    srv.close();
  }
});
