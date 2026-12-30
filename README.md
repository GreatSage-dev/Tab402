# Tab402

**Turn 5-second Stellar x402 API payments into 20ms signed tabs that settle 100 calls in 1 `W...` transaction and refund unused USDC.**

![Stellar Protocol 30](https://img.shields.io/badge/Stellar-Protocol%2030%20Bell-059669)
![Soroban Rust](https://img.shields.io/badge/Contract-Live%20Testnet-0f172a)
![Zero Shortcuts](https://img.shields.io/badge/Verification-100%25%20On--Chain-2563eb)

**[Live App (`tab402.vercel.app`)](https://tab402.vercel.app/)** · **[Live Workbench (`/dashboard`)](https://tab402.vercel.app/dashboard)** · [60-Second Judge Guide (`JUDGES.md`)](JUDGES.md) · [Live Protocol 30 Proof](#verified-protocol-30-testnet-receipts) · [How to Run](#how-to-run)

---

## The Problem

- **Stripe kills sub-dollar payments:** A `2.9% + $0.30` minimum fee makes a `$0.15` article or `$0.01` API call lose money — forcing `$15/month` subscriptions and blocking AI agents that cannot hold credit cards.
- **Standard `x402` stalls on 5-second blocks:** Even on Stellar, settling 20 rapid-fire AI agent or API calls one-by-one forces **20 separate ledger waits (~100 seconds)** and sequence-number contention.

## How Tab402 Solves It (100% On-Chain, Zero Shortcuts)

1. **Open a `$1.00` Bar Tab (`open_tab` — 1 TX):** Locks a deposit in `Tab402Channel` and assigns a unique `tab_id` mapped 1:1 to a zero-reserve **Protocol 30 `CAP-0084` `W...` Muxed Contract Address** (zero memos, zero extra XLM account reserve).
2. **Fire 20–100 Paid HTTP `402` Calls in `<20ms` Each:** On each request, the client sends a monotonically increasing Ed25519 voucher (`nonce=1..N`, `spent_amount`) in the `X-TAB402-VOUCHER` header. The drop-in middleware verifies the signature locally in `<1ms` and returns the API response immediately.
3. **Settle All Calls + Split + Auto-Refund in 1 TX (`close_tab`):** The server submits **only the final voucher**. Soroban verifies the exact same Ed25519 signature natively on-chain (`env.crypto().ed25519_verify`), splits revenue (`85%` API / `15%` Partner via integer bps math), and refunds unused funds to the payer in the same ledger.
4. **Trustless Refund Hatch (`refund_expired`):** If an API provider disappears, the payer recovers 100% of their deposit on-chain once `expires_at` passes.

---

## Verified Protocol 30 Testnet Receipts

- **Network:** Stellar Testnet (Protocol 30 "Bell", `https://soroban-testnet.stellar.org`)
- **Contract ID:** [`CBPL3OEBS5DDIBXTXZG53WLPLJS65BXDAB3HLZQVRM4BBY57K3W5OVWP`](https://stellar.expert/explorer/testnet/contract/CBPL3OEBS5DDIBXTXZG53WLPLJS65BXDAB3HLZQVRM4BBY57K3W5OVWP)
- **Sample `CAP-0084` `W...` Address (Tab #1):** `WBPL3OEBS5DDIBXTXZG53WLPLJS65BXDAB3HLZQVRM4BBY57K3W5OAAAAAAAAAAAAGXRY`
- **Live Testnet Transactions:**
  - `open_tab` (`$1.00` deposit): [`1da87b2702ebceea64f323e79218f3c7a933a9ddb3824e676e54743ba83038ee`](https://stellar.expert/explorer/testnet/tx/1da87b2702ebceea64f323e79218f3c7a933a9ddb3824e676e54743ba83038ee)
  - `close_tab` (`20` calls settled → `+$0.17` Payee, `+$0.03` Partner, `+$0.80` Payer refund): [`a0993bbc22de5f34f7906365be11d13c3f56615f297d93d9748d002150cd5ceb`](https://stellar.expert/explorer/testnet/tx/a0993bbc22de5f34f7906365be11d13c3f56615f297d93d9748d002150cd5ceb)
  - **Live Replay Attack Verification:** Rejected on-chain with `HostError: Error(Contract, #5)` (`TabAlreadyClosed`).

---

## How to Run

```bash
git clone https://github.com/GreatSage-dev/Tab402.git
cd Tab402
npm install && npm run dev
```

Open **`http://localhost:3040/dashboard`** (zero wallet extension, zero Testnet XLM needed).

### Run All Automated Tests & Live Verifier

```bash
npm test
# Runs:
# - 6 Soroban Protocol 30 Rust contract unit, adversarial & conservation tests (cargo test)
# - 3 Ed25519 voucher, CAP-0084 W-address & 20-call throughput unit tests (node --test)
# - 100,000-case conservation fuzz, 500-case 1-bit tamper fuzz, 500 W-address uniqueness & SDK tests
# - Live HTTP 402 middleware integration & replay-rejection test (node --test)

npm run verify
# Scans tracked files for leaked secrets + verifies live Protocol 30 contract & Horizon TX hashes
```

---

## Drop-In HTTP 402 SDK (Server + Auto-Paying Client)

**Server middleware (4 lines):**
```js
import { verifyTab402Request } from './lib/tab402.mjs';

const check = verifyTab402Request({
  headerValue: req.headers['x-tab402-voucher'],
  priceStroops: 100_000n, // $0.01 per call
  tabStore,
  contractId: process.env.TAB402_CONTRACT_ID,
});
if (!check.ok) return res.writeHead(402, check.headers).end(JSON.stringify(check));
```

**Auto-paying AI agent / client `fetch` (2 lines, typed via `lib/tab402.d.ts`):**
```js
import { createTab402Fetch } from './lib/client.mjs';

const paidFetch = createTab402Fetch({ keypair, tabId: 1, depositStroops: 10_000_000n });
const res = await paidFetch('https://tab402.vercel.app/api/gated/market-feed');
```

## Honest Scope Notes
- **100% Real & On-Chain:** Soroban Rust `Tab402Channel` contract deployed on Protocol 30 Testnet; native `env.crypto().ed25519_verify` voucher verification; exact integer bps split + automatic refund; `CAP-0084` `W...` muxed contract address encoding; `refund_expired` trustless timeout hatch; live HTTP `402` middleware; on-chain `get_tab` cold-start hydration on Vercel serverless.
- **Testnet Demo Scoping:** Uses Testnet native XLM SAC (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`) so Friendbot funds accounts instantaneously (drop-in swap to Mainnet USDC SAC via `TAB402_TOKEN_ID`). Active off-chain voucher counters are cached in memory per serverless instance with automatic on-chain `get_tab` recovery on cold starts (swap to Redis/KV for high-concurrency multi-region production).
