# Senior gap audit: Tab402

2026-12-30 · Stage assumed: Public Testnet hackathon submission (Stellar Hacks: Full Orbit) with real on-chain Soroban contract and live interactive web workbench · Read fully: `contracts/tab402-channel/src/lib.rs`, `lib/tab402.mjs`, `lib/stellar.mjs`, `server.mjs`, `api/index.mjs`, `vercel.json`, `package.json`, `deployments/testnet.json`, `README.md`, `JUDGES.md`, `tests/http.test.mjs`, `public/dashboard.html`, `public/index.html` · Screens visually inspected via headless Chrome at `1440×900` and `390×844`: Landing Page (Tabs 0, 1, 4) and Dashboard (`Endpoints`, `Active tab`, `Wire & guard`, Mobile).

> This is a gap-finding self-check, not an assurance audit. Closing these gaps brings the app close to what a senior engineer and designer would build; it doesn't certify that it is secure, production-ready or well designed.

---

## Verdict

**Senior Engineer:** The core Soroban Protocol 30 contract (`Tab402Channel`) and zero-bloat Node HTTP `402` middleware are remarkably clean, disciplined, and genuinely load-bearing — real Ed25519 verification, exact integer bps conservation, and a live deployed Testnet contract with zero fake mocks. However, three concrete operational bugs would bite a judge immediately: `npm test` hardcodes a Windows-only Rust toolchain (breaking macOS/Linux judges), `getSeededReceipts()` reads the wrong keys from `deployments/testnet.json` (leaving Tab #1's `closeTxHash` blank), and in-memory `tabStore` will lose open tab state across Vercel serverless cold starts unless it hydrates from Soroban's `get_tab`.

**Senior Designer:** After the polish pass, both the Landing Page and Dashboard feel cohesive, calm, and intentional — warm archival stone, borderless layered cards, crisp uniform `1.55px` icons, and restrained Glacier/Apricot/Sage/Sky washes. Only a few subtle tells remain: a duplicate `+ New endpoint` button on `Endpoints`, a hardcoded `15% atomic` label in the `Running bar tab` box that ignores custom route splits, and literal `...` loading text in the top metric strip before RPC responds.

**Engineering: 7.5/10 · Design: 8.5/10**

| Engineering area | Score | One-line reason |
|---|---|---|
| Core smart contract & invariants | 9 | Real Soroban Protocol 30 Ed25519 verify, integer conservation, replay protection, timeout refund hatch |
| Cross-platform build & tests | 5 | `package.json` hardcodes Windows-only `stable-x86_64-pc-windows-gnu` toolchain; breaks macOS/Linux `npm test` |
| Data integrity & serverless state | 6 | Wrong JSON key in `getSeededReceipts()` (`closeTab` vs `closeTab1`) and volatile in-memory `tabStore` on Vercel |
| Error handling & input validation | 7 | Clean 402 error codes, but malformed POST JSON returns `500` and `/api/status` swallows RPC failures silently |
| Security & secrets hygiene | 8 | No secrets in git, real Ed25519 & on-chain replay checks; transitive `axios` advisory via `@stellar/stellar-sdk` |
| Operations, docs & deploy readiness | 6 | Missing `.env.example`, stale `JUDGES.md` walkthrough, and not yet deployed to Vercel |

| Design and UX area | Score | One-line reason |
|---|---|---|
| Visual hierarchy & restraint | 9 | Borderless layered surfaces, cohesive landing-to-dashboard gradient washes, generous whitespace |
| Iconography & typography | 9 | Consistent `1.55px` rounded stroke icons and exact `Urbanist` + `Jost` + `Geist Mono` scale |
| Interactive states & feedback | 8 | Clear 3-step stepper and live call stream, but `...` loading placeholders and hardcoded `15% atomic` label |
| Information architecture | 8 | Clean 5-tab rail and collapsible endpoint drawer, with one duplicate `+ New endpoint` button |
| Mobile responsiveness | 9 | Zero horizontal overflow at `390×844` on both `/` and `/dashboard` with clean stacked grids |

---

## Fix first

1. **[Critical · Engineering · Effort: S] `npm test` breaks on macOS & Linux**
   - **What's wrong:** `package.json:11` hardcodes `cargo +stable-x86_64-pc-windows-gnu test ...`. Judges cloning on macOS or Linux will get an immediate toolchain error on `npm test`.
   - **Evidence:** `package.json:11`.
   - **Fix:** Add a 10-line cross-platform runner (`scripts/test-contract.mjs`) that uses `+stable-x86_64-pc-windows-gnu` only on Windows and standard `cargo test` on macOS/Linux.

2. **[High · Engineering · Effort: S] Seeded Tab #1 receipt drops `closeTxHash` & `openTxHash`**
   - **What's wrong:** `server.mjs:72-84` reads `dep.transactions?.openTab` and `dep.transactions?.closeTab`, while `deployments/testnet.json:14-15` defines `openTab1` and `closeTab1`, and nests amounts under `dep.sampleTab1.receipt.*`.
   - **Evidence:** `server.mjs:70-87` vs `deployments/testnet.json:14-27`; confirmed visually in `Wire & guard` (`"closeTxHash": ""`) and `Receipts` (missing Explorer link on Tab #1).
   - **Fix:** Read `dep.transactions?.openTab1`, `dep.transactions?.closeTab1`, and `dep.sampleTab1?.receipt.*`.

3. **[High · Engineering · Effort: S] Vercel serverless cold-start breaks `open → call → close` state**
   - **What's wrong:** `tabStore` in `server.mjs:25` is an in-memory `Map`. On Vercel serverless, `POST /api/tabs/call` or `POST /api/tabs/close` can hit a different Lambda instance than `POST /api/tabs/open` and fail with `404 Tab #N not found`.
   - **Evidence:** `server.mjs:25`, `server.mjs:445`, `server.mjs:520`.
   - **Fix:** Add `getTabOnChain(tabId)` in `lib/stellar.mjs` calling our live contract's `get_tab(tab_id)` and auto-hydrate `tabStore` on cache miss so multi-step sessions survive Vercel instance switches with zero external database.

4. **[High · Engineering · Effort: S] Missing `.env.example` and stale `JUDGES.md`**
   - **What's wrong:** No `.env.example` exists for judges/deployers, and `JUDGES.md:10-24` still describes the old 1-page dashboard button labels instead of the 5-tab workbench.
   - **Evidence:** Repo root listing + `JUDGES.md:12-23`.
   - **Fix:** Add `.env.example` with all 5 env keys and update `JUDGES.md` to match the real `Endpoints → Active tab → Wire & guard` flow.

5. **[Medium · Design · Effort: S] Duplicate `+ New endpoint` CTA & hardcoded `15% atomic` label**
   - **What's wrong:** On `Endpoints`, `+ New endpoint` appears both in the top-right Glacier banner and again right below in the `Live HTTP 402 routes` header. On `Active tab`, the right-hand `Running bar tab` box hardcodes `15% atomic` (`public/dashboard.html:529`) even if the user selects Paid Article (`20%`) or a custom route.
   - **Evidence:** `public/dashboard.html:464`, `public/dashboard.html:529`, and Desktop screenshot `qa_v3_dash_endpoints.png`.
   - **Fix:** Remove the duplicate button in the section header and bind the `Partner split` row dynamically to the active route's `partnerBps`.

6. **[Medium · Engineering · Effort: S] Malformed JSON returns `500` instead of `400` & thin HTTP test coverage**
   - **What's wrong:** `readJsonBody()` throws a `SyntaxError` caught as `500` in route handlers; `tests/http.test.mjs` does not yet test `POST /api/tabs/call`, malformed JSON `400`, or unknown tab `404`.
   - **Evidence:** `server.mjs:96-102`, `tests/http.test.mjs:1-82`.
   - **Fix:** Return `400` on invalid JSON and add tests for `POST /api/tabs/call`, `400`, `404`, and `402 EXCEEDS_DEPOSIT`.

---

## Engineering findings

- **Critical · Effort S · Cross-platform `npm test` failure** (`package.json:11`): Hardcoded Windows GNU toolchain breaks Linux/macOS evaluators. Fix via `scripts/test-contract.mjs`.
- **High · Effort S · Key mismatch in `getSeededReceipts()`** (`server.mjs:70-87`): Reads `openTab`/`closeTab` instead of `openTab1`/`closeTab1` and misses `sampleTab1.receipt.*`.
- **High · Effort S · Volatile in-memory `tabStore` on Vercel** (`server.mjs:25`): Multi-step `open → call → close` can 404 across serverless invocations. Hydrate from on-chain `get_tab(tab_id)` on miss.
- **High · Effort S · Missing `.env.example` & stale `JUDGES.md`** (`JUDGES.md:10-25`): Update instructions to match the 5-tab workbench and document env vars.
- **Medium · Effort S · `500` on malformed JSON & silent RPC catch** (`server.mjs:96-102`, `server.mjs:153-155`): Distinguish `400` client JSON errors from `500` server errors and surface `rpcDegraded: true` in `/api/status` when RPC is unreachable.
- **Medium · Effort S · Thin HTTP session test coverage** (`tests/http.test.mjs`): Add deterministic tests for `/api/tabs/call`, over-deposit rejection, and invalid JSON.
- **Low · Effort S · Transitive `axios` advisory (`npm audit`)**: `@stellar/stellar-sdk@17.5.0` pulls in `axios <=1.21.1` (2 high advisories; fix requires breaking downgrade to `15.0.0`). Not triggered by Tab402 (no user-controlled URLs passed to `axios`); note honestly.

---

## Design and UX findings

- **Medium · Tell · Effort S · Duplicate `+ New endpoint` CTA** (`public/dashboard.html:464`): Two identical `+ New endpoint` triggers stacked vertically on `Endpoints`. Keep the banner primary button and remove the redundant secondary one.
- **Medium · Effort S · Hardcoded `15% atomic` in Running Bar Tab** (`public/dashboard.html:529`): Does not reflect the selected route's actual `partnerBps` (e.g., `20%` on Paid Article or custom split).
- **Low · Tell · Effort S · Literal `...` loading placeholders** (`public/dashboard.html:404-422`): Top metric cards display `...` before `/api/status` resolves. Replace with `—` + subtle pulse or instant initial dash.

---

## What reads as AI-generated

1. **Duplicate CTA in adjacent headers:** Placing `+ New endpoint` in both the top banner and the section header right underneath is a classic multi-pass AI layout tell.
2. **Hardcoded display string disconnected from live state:** `15% atomic` in the `Running bar tab` card stayed static after dynamic routes with `20%` and custom splits were added.
3. **Stale docs lagging behind UI upgrades:** `JUDGES.md` still refers to the first iteration's single-page layout.

---

## Already at senior level

- **Zero-bloat backend architecture (`server.mjs`, `lib/tab402.mjs`, `lib/stellar.mjs`):** Single runtime dependency (`@stellar/stellar-sdk`), clean separation between pure crypto/middleware (`lib/tab402.mjs`) and RPC I/O (`lib/stellar.mjs`), zero framework bloat.
- **Real Protocol 30 Soroban contract (`contracts/tab402-channel/src/lib.rs`):** Native `env.crypto().ed25519_verify`, exact integer conservation (`payee + partner + refund == deposit`), permanent `TabAlreadyClosed` replay lock, and `refund_expired` unilateral escape hatch — all backed by 6 passing Rust unit/adversarial tests and live Testnet TXs.
- **Visual craft & cohesion (`public/index.html`, `public/dashboard.html`):** Genuine design-system discipline — borderless layered surfaces, curated Glacier/Apricot/Sage/Sky washes, uniform `1.55px` icons, `0` console errors, and `0` horizontal overflow on desktop and mobile.

---

## Not checked

- **Live Vercel production deployment:** Not yet deployed to Vercel; once deployed, run `submit-audit.mjs --demo-url <url> --github-url https://github.com/GreatSage-dev/Tab402 --run-tests` and test a full live `open → call → close` cycle against the production URL.
- **Mainnet USDC SAC:** Intentionally scoped to Stellar Testnet native XLM SAC for zero-friction judging.

---

## Re-audit when

Re-run after closing the 6 **Fix first** items and deploying to Vercel with live `.env` variables configured.
