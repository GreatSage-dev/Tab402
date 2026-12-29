# Tab402 — 60-Second Judge Guide (`JUDGES.md`)

**Zero wallet extension. Zero Testnet XLM needed.**

## 0:00 — Launch (One Command)
```bash
npm install && npm run dev
```
Open **`http://localhost:3040/dashboard`** (or **`http://localhost:3040/`** for the overview).

## 0:10 — Inspect Live HTTP 402 Endpoints (`Endpoints`)
1. Confirm the top strip displays live on-chain **On-chain calls settled** and **Payer / Payee / Partner** balances queried directly from Stellar Protocol 30 Testnet (`CBPL3OEBS5DDIBXTXZG53WLPLJS65BXDAB3HLZQVRM4BBY57K3W5OVWP`).
2. Click **`Probe 402`** on any route (or click **`+ New endpoint`** to register your own live HTTP `402` route on the fly).

## 0:20 — Real End-to-End Tab or 20-Call Race (`Active tab`)
1. Click **`Active tab`** in the left rail (or **`Open tab`** on any route card).
2. **Step-by-step mode:** Click **`Open tab`** (real `open_tab` TX on Protocol 30 Testnet) → click **`Call API (+1)`** or **`Burst +5`** (`<1ms` signed Ed25519 vouchers unlocking live JSON payloads) → click **`Close & refund`** (1 single Testnet TX splitting Payee + Partner and refunding exact change).
3. **Or 1-click benchmark:** Toggle **`20-call speed race`** and click **`Run automated race on Testnet`** to compare standard per-call `x402` (`~104s`) against Tab402 (`<200ms`, 1 settlement TX), with clickable Stellar Expert Open & Close TX links.

## 0:45 — Receipts & Deterministic Security Proofs (`Receipts` & `Wire & guard`)
1. Open **`Receipts`** to inspect recorded Protocol 30 settlements with Explorer TX links.
2. Open **`Wire & guard`** and click all 3 deterministic attacks:
   - **`1-stroop tamper`:** Rejected instantly by Ed25519 (`INVALID_SIGNATURE`).
   - **`Over-deposit #7`:** Blocked by Deposit Cap Invariant (`EXCEEDS_DEPOSIT` / Soroban `#7`).
   - **`Double-close #5`:** Rejected live by Soroban Testnet with `Error(Contract, #5)` (`TabAlreadyClosed`).

## 0:55 — Run All Automated Tests (Cross-Platform)
```bash
npm test
```
Runs all Soroban Rust contract tests + Ed25519/CAP-0084 unit tests + live HTTP `402` & session route integration tests and exits `0`.
