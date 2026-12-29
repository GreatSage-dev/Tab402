# Tab402 — 60-Second Judge Guide (`JUDGES.md`)

**Zero wallet extension. Zero Testnet XLM needed.**

## 0:00 — Launch (One Command)
```bash
npm install && npm run dev
```
Open **`http://localhost:3040/dashboard`** (or **`http://localhost:3040/`** for the overview).

## 0:10 — Live 20-Call Race (Standard x402 vs. Tab402)
1. Confirm the top strip displays live on-chain **Calls Settled** and **Payer / Payee / Partner** balances queried directly from Stellar Protocol 30 Testnet (`CBPL3OEBS5DDIBXTXZG53WLPLJS65BXDAB3HLZQVRM4BBY57K3W5OVWP`).
2. Click **`Run Live Race on Testnet →`**.
   - Opens a real `$1.00` tab on Protocol 30 Testnet with a unique `CAP-0084` `W...` address.
   - Fires **20 real Ed25519-signed HTTP `402` calls** (`$0.01` each) in `<200ms` total.
   - Closes the tab in **1 single Testnet TX** — atomically splitting `$0.17` Payee + `$0.03` Partner and refunding `$0.80` to the Payer.
   - Click the returned **Open TX** and **Close TX** links to verify both live on Stellar Expert.

## 0:40 — Deterministic Security Proofs (50/50 Throttle Law)
Scroll to **Deterministic Security Proofs** and click all 3 attacks:
- **1-Stroop Tamper Attack:** Rejected instantly by Ed25519 (`INVALID_SIGNATURE`).
- **Over-Deposit Drain Attack (`$5.00 > $1.00`):** Blocked by Deposit Cap Invariant (`EXCEEDS_DEPOSIT` / Soroban `#7`).
- **Live On-Chain Double-Close Replay:** Rejected live by Soroban Testnet with `Error(Contract, #5)` (`TabAlreadyClosed`).

## 0:55 — Run Automated Tests
```bash
npm test
```
Runs all Soroban Rust contract tests + Ed25519/CAP-0084 unit tests + live HTTP `402` middleware tests and exits `0`.
