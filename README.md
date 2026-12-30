# Tab402

**Think of it like a bar tab for APIs and AI agents: put $1 down once, make 20–100 penny calls in under a millisecond each, and settle once at the end with automatic change back.**

Built on Stellar Protocol 30 ("Bell") to turn 5-second `x402` API payments into sub-millisecond signed tabs that settle in 1 `W...` transaction.

![Stellar Protocol 30](https://img.shields.io/badge/Stellar-Protocol%2030%20Bell-059669)
![Soroban Rust](https://img.shields.io/badge/Contract-Live%20Testnet-0f172a)
![Zero Shortcuts](https://img.shields.io/badge/Verification-100%25%20On--Chain-2563eb)

**[Live App (`tab402.vercel.app`)](https://tab402.vercel.app/)** · **[Zero-Wallet Workbench (`/dashboard`)](https://tab402.vercel.app/dashboard)** · **[Live RPC Health (`/api/status`)](https://tab402.vercel.app/api/status)** · [60-Second Judge Guide](#for-judges-60-second-zero-wallet-walkthrough) · [Live Protocol 30 Proof](#falsifiable-protocol-30-testnet-receipts)

---

## The Problem & 10-Line Mechanism

- **Card rails kill sub-dollar payments:** Stripe's `2.9% + $0.30` minimum fee makes `$0.01` API calls and `$0.15` articles lose money — forcing `$15/mo` subscriptions and blocking AI agents that cannot hold Visa cards.
- **Standard `x402` stalls on 5-second blocks:** Paying on-chain per HTTP `402` request forces **20 separate ledger waits (`~100s`)** and sequence-number contention across rapid AI agent loops.
- **How Tab402 fixes both in 1 Protocol 30 `W...` tab:**
  1. **Open a `$1.00` bar tab (`open_tab`, 1 TX):** Locks a deposit in `Tab402Channel` and maps `tab_id` 1:1 to a zero-reserve **Protocol 30 `CAP-0084` `W...` Muxed Contract Address** (zero memos, zero extra account reserve).
  2. **Fire 20–100 paid HTTP `402` calls in `<1ms` each:** Each request sends a monotonic Ed25519 voucher (`nonce=1..N`, `spent_amount`) in `X-TAB402-VOUCHER`. Middleware verifies locally in `<1ms` and returns data immediately.
  3. **Settle + split + auto-refund in 1 TX (`close_tab`):** Only the final voucher hits Stellar. Soroban verifies the exact same Ed25519 signature natively (`env.crypto().ed25519_verify`), splits revenue (`payee + partner + refund == deposit`), and returns every unspent cent in one ledger.
  4. **Trustless timeout hatch (`refund_expired`):** If a server disappears, the payer recovers 100% of their deposit on-chain once `expires_at` passes.

---

## Architecture & Wire Flow

```text
  AI Agent / Browser Client                         HTTP 402 API Server (lib/tab402.mjs)
  ─────────────────────────                         ────────────────────────────────────
  1. GET /api/gated/market-feed  ─────────────────► 402 Payment Required
                                 ◄───────────────── X-TAB402-PRICE-STROOPS: 100000

  2. Sign monotonic Ed25519 tally (<0.4ms)
     X-TAB402-VOUCHER: {tabId, nonce:1..20, spent} ─► Local Ed25519 verify (<1ms, 0s wait)
                                 ◄───────────────── 200 OK + live JSON payload (×20 calls)

  3. Close tab once (only final voucher #20)
                                                    │
                                                    ▼
                     Stellar Protocol 30 Soroban Contract (Tab402Channel)
                     CAP-0084 W... Address · env.crypto().ed25519_verify
                     ────────────────────────────────────────────────────
                     ├──► API Payee (85%)        +$0.17  (atomic bps split)
                     ├──► Partner Vault (15%)    +$0.03  (atomic bps split)
                     └──► Payer Auto-Refund      +$0.80  (exact change back)
                     [Replay Lock: TabStatus::Closed -> Error(Contract, #5)]
```

---

## Falsifiable Protocol 30 Testnet Receipts

Every claim below can be verified live with `curl` or Stellar Expert — zero mocked JSON:

- **Live RPC & Signer Health:** [`GET https://tab402.vercel.app/api/status`](https://tab402.vercel.app/api/status) (`hasLiveSigner: true`, live Soroban RPC balances & call counters)
- **Live Endpoints & Settled Receipts:** [`GET https://tab402.vercel.app/api/tabs`](https://tab402.vercel.app/api/tabs)
- **Network:** Stellar Testnet (`https://soroban-testnet.stellar.org`, Protocol 30 "Bell")
- **Contract ID:** [`CBPL3OEBS5DDIBXTXZG53WLPLJS65BXDAB3HLZQVRM4BBY57K3W5OVWP`](https://stellar.expert/explorer/testnet/contract/CBPL3OEBS5DDIBXTXZG53WLPLJS65BXDAB3HLZQVRM4BBY57K3W5OVWP)
- **Tab #1 `CAP-0084` `W...` Address:** `WBPL3OEBS5DDIBXTXZG53WLPLJS65BXDAB3HLZQVRM4BBY57K3W5OAAAAAAAAAAAAGXRY`
- **Live `open_tab` TX (`$1.00`, Ledger `#6507642`):** [`1da87b2702ebceea64f323e79218f3c7a933a9ddb3824e676e54743ba83038ee`](https://stellar.expert/explorer/testnet/tx/1da87b2702ebceea64f323e79218f3c7a933a9ddb3824e676e54743ba83038ee)
- **Live `close_tab` TX (`20` calls → `+$0.17` Payee, `+$0.03` Partner, `+$0.80` Refund, Ledger `#6507643`):** [`a0993bbc22de5f34f7906365be11d13c3f56615f297d93d9748d002150cd5ceb`](https://stellar.expert/explorer/testnet/tx/a0993bbc22de5f34f7906365be11d13c3f56615f297d93d9748d002150cd5ceb)
- **Live On-Chain Replay Rejection:** Re-submitting closed Tab #1 returns `HostError: Error(Contract, #5)` (`TabAlreadyClosed`).

---

## For Judges: 60-Second Zero-Wallet Walkthrough

**Zero wallet extension, zero Testnet XLM, and zero hardware required** — the live hosted workbench uses a funded Protocol 30 Testnet account so you can verify every on-chain flow in 60 seconds:

1. **0:00 — Open [`https://tab402.vercel.app/dashboard`](https://tab402.vercel.app/dashboard):** Confirm the top strip loads live on-chain **Calls Settled** and **Payer / Payee / Partner** balances directly from Soroban RPC.
2. **0:10 — Inspect or Create HTTP 402 Routes (`Endpoints`):** Click **`Probe 402`** on any route to view live `402 Payment Required` headers, or click **`+ New endpoint`** to register a custom pay-per-call route live.
3. **0:20 — Real `Open → Call → Close` or 20-Call Race (`Active tab`):**
   - **Step-by-step:** Click **`Open tab`** (real `open_tab` TX) → **`Call API (+1)`** or **`Burst +5`** (`<1ms` signed Ed25519 calls) → **`Close & refund`** (1 TX atomic split + change back).
   - **Or 1-click benchmark:** Switch to **`20-call speed race`** and click **`Run automated race on Testnet`** to compare Tab402 (`<200ms`, 1 TX) against standard per-call `x402` (`~104s`, 20 waits).
4. **0:45 — Deterministic Security Proofs (`Wire & guard`):** Trigger **`1-stroop tamper`** (`INVALID_SIGNATURE`), **`Over-deposit #7`** (`EXCEEDS_DEPOSIT`), and live on-chain **`Double-close #5`** (`TabAlreadyClosed`).

### Run Locally & Verify Everything (Cross-Platform: macOS, Linux, Windows)

```bash
git clone https://github.com/GreatSage-dev/Tab402.git
cd Tab402
npm install && npm run dev    # http://localhost:3040/dashboard
npm test                      # 6 Rust contract tests + 3 unit + 100k fuzz + HTTP 402 suite
npm run verify                # Secret scan + live Protocol 30 RPC & Horizon TX verification
```

---

## Drop-In HTTP 402 SDK (Server + Auto-Paying Client)

**Server middleware (4 lines, zero framework lock-in):**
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

---

## Verification Matrix & Honesty Table

| Capability | Status | Evidence / Scope Note |
|---|---|---|
| Soroban Protocol 30 `Tab402Channel` contract (`open_tab`, `close_tab`, `refund_expired`) | ✅ Live On-Chain | Deployed at `CBPL3O...5OVWP`; 6 Rust unit/adversarial tests (`cargo test`) |
| Native `env.crypto().ed25519_verify` + `CAP-0084` `W...` muxed addresses | ✅ Live On-Chain | Byte-identical digest in Rust & JS; 500 unique `W...` addresses verified |
| Integer conservation (`payee + partner + refund == deposit`) & 1-bit tamper rejection | ✅ Fuzz-Verified | `100,000` randomized conservation cases + `500` 1-bit tamper mutations (`tests/fuzz.test.mjs`) |
| Real HTTP `402` middleware + auto-paying `createTab402Fetch()` SDK + TypeScript types | ✅ Live & Tested | `lib/tab402.mjs`, `lib/client.mjs`, `lib/tab402.d.ts`; live `POST` & `GET` verified on Vercel |
| Serverless cold-start tab recovery | ✅ Live On-Chain | `hydrateTabIfMissing()` restores open tabs from Soroban `get_tab(tab_id)` |
| Settlement asset | 🔧 Testnet Scoped | Uses Testnet XLM SAC (`CDLZFC...CYSC`) for instant Friendbot funding; swap to Mainnet USDC SAC via `TAB402_TOKEN_ID` |
| High-concurrency off-chain voucher cache | 🔧 Demo Scoped | Per-instance memory `Map` + on-chain `get_tab` fallback; swap to Redis/KV for multi-region production |
| Multi-wallet user Freighter connect | 🔧 Demo Scoped | Zero-wallet hosted Testnet signer enabled by default for instant judging; Freighter signing plugs into `createTab402Fetch()` |
