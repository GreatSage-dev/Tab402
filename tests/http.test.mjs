import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Keypair } from '@stellar/stellar-sdk';
import { handleRequest, tabStore } from '../lib/server.mjs';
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

    // 5. Workbench session routes: GET /api/tabs + POST /api/endpoints
    const rTabs = await fetch(`${base}/api/tabs`);
    assert.equal(rTabs.status, 200);
    const tabsData = await rTabs.json();
    assert.equal(tabsData.ok, true);
    assert.ok(Array.isArray(tabsData.endpoints) && tabsData.endpoints.length >= 3);
    assert.ok(Array.isArray(tabsData.receipts) && tabsData.receipts.length >= 1);

    // Verify seeded Testnet Tab #1 receipt includes real closeTxHash
    const tab1Receipt = tabsData.receipts.find((r) => r.tabId === 1);
    assert.ok(tab1Receipt && tab1Receipt.closeTxHash.length === 64, 'Seeded Tab #1 receipt must include live closeTxHash');

    const rEp = await fetch(`${base}/api/endpoints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'test-quote', name: 'Test Quote', priceUsd: 0.02, partnerBps: 1500 }),
    });
    assert.equal(rEp.status, 200);
    const epData = await rEp.json();
    assert.equal(epData.ok, true);
    assert.equal(epData.endpoint.route, '/api/gated/test-quote');

    // Verify the newly registered custom route enforces HTTP 402 immediately
    const rCustom402 = await fetch(`${base}/api/gated/test-quote`);
    assert.equal(rCustom402.status, 402);

    // 6. Malformed JSON returns 400 Bad Request (not 500)
    const rBadJson = await fetch(`${base}/api/attack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(rBadJson.status, 400);

    // 7. Calling an unknown tab returns 404
    const rUnknownTab = await fetch(`${base}/api/tabs/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tabId: 999999, route: '/api/gated/market-feed', count: 1 }),
    });
    assert.equal(rUnknownTab.status, 404);
  } finally {
    tabStore.delete(999);
    srv.close();
  }
});
