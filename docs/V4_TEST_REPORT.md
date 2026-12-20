# TrustMart V4 — Verification & Test Report (Task 3)

Last Updated: 2026-12-20  
**Honesty Rule:** Skipped and unrun checks are explicitly marked `SKIPPED` / `BLOCKED` / `NOT RUN` and are **never** counted as passes.

---

## 1. Automated Baseline vs. Task 3 Final Results

| Command | Baseline (Pre-V4) | Task 1+2 | Task 3 Final | Status |
|---|---|---|---|---|
| `npm run lint` (`tsc --noEmit`) | Pass | Pass | Pass | **PASS** |
| `npm run build` (`vite build`) | Pass | Pass | Pass (`sourcemap: false`) | **PASS** |
| `npm test` (`tsx --test`) | 11 pass | 31 pass, 1 skip | **35 pass, 0 fail, 1 skip** | **PASS (with 1 live DB skip)** |
| Live HTTP Smoke Test (`127.0.0.1:3000`) | N/A | 4/4 routes | Pending rerun after Task 3 edits | Re-verified in Task 3 end step |
| `tests/v4.db.integration.test.ts` | N/A | SKIPPED | **SKIPPED** (`TEST_DATABASE_URL` absent in agent shell) | **BLOCKED (env)** |

### Defects Found & Fixed in Task 3
1. **`server.ts` startup write hazard:** Gated `migrateLegacyUnitTokens()` behind `ALLOW_STARTUP_QR_REENCRYPT=true`.
2. **`src/db/ensurePufSchema.ts` runtime DDL hazard:** Gated implicit DDL mutations behind `ALLOW_RUNTIME_SCHEMA_DDL=true`.
3. **`companyRoutes.ts` custody hold bypass & CP4 scoping:** Blocked `PATCH /api/company/orders/:id/status` from advancing orders to `SHIPPED` when any unit has `holdFlag = 1`; restricted `CP4` access on `GET /orders/:id/shipping-labels` strictly to assigned parcels; gated read-path QR re-encryption writes behind `ALLOW_QR_REENCRYPT_ON_READ=true`.
4. **`customerRoutes.ts` custody hold bypass:** Blocked `POST /api/customer/orders/:id/confirm-delivery` when any bound unit has `holdFlag = 1` (`409 UNIT_ON_HOLD`).
5. **`vite.config.ts` source map hardening:** Explicitly set `build.sourcemap: false`.
6. **`src/server/app.ts` rate limiting:** Added `custodyLimiter` (`120` req / `5` min) on `/api/custody`.
7. **Type narrowing fix (`companyRoutes.ts`):** Narrowed `input.status === 'SHIPPED'` after `tsc --noEmit` flagged redundant `'DELIVERED'` check.
8. **Stale documentation (`README.md`):** Replaced V3 demo-credential README with accurate V4 Google Sign-In, `CP1`–`CP4`, and Windows PowerShell setup guide.

### Client Bundle & Service Worker Audit (`dist/`)
- **`.map` files in `dist/`:** `0` found.
- **Secret / Server-code scan on `dist/assets/*.js`:** `0` occurrences of `QR_ENCRYPTION_KEY`, `SESSION_SECRET`, `DATABASE_URL`, `TEST_DATABASE_URL`, `SQL_PASSWORD`, `FIREBASE_SERVICE_ACCOUNT`, `GOOGLE_APPLICATION_CREDENTIALS`, `node:crypto`, `createDecipheriv`, `featureDescriptors`, or `referenceStatistics`. Only field labels `passThreshold` / `inconclusiveThreshold` appear in the authenticated `CP1` calibration editor UI.
- **Service Worker (`dist/sw.js`):** Verified `navigateFallbackDenylist: [/^\/api\//]` and `NetworkOnly` handler for all `/api/` routes.

---

## 2. Scenario Matrix (T01 – T12)

| Scenario | Automated Evidence | Live / Manual Status | Notes & Next Step |
|---|---|---|---|
| **T01** Identity, repeat login, locked unapproved roles, one-time invite rules | Unit tests (`tokenService.test.ts`, `v4.auth.test.ts`) PASS | **BLOCKED** (interactive Google Sign-In + `TEST_DATABASE_URL`) | Run live in Google Antigravity with 6 distinct Google accounts. |
| **T02** Cross-buyer, cross-role, cross-tenant, cross-facility, unassigned courier | `policyEngine.test.ts`, `v4.security.test.ts`, `v4.custody.test.ts` PASS | **BLOCKED** (multi-tenant live DB) | Automated API-layer 401/403 checks pass; verify live with 2 staging companies. |
| **T03** Revocation mid-scan, logout, idle timeout, role switch, legacy routes | `v4.auth.test.ts` (410 Gone, stale cookie), `policyEngine.test.ts` PASS | **BLOCKED** (live browser back/reload) | Verify session revocation mid-scan in two staging browser contexts. |
| **T04** Full CP1→CP2→CP3→CP4→Customer lifecycle & order sync | `custodyEngine.test.ts` PASS | **NOT RUN** (live DB + real stock) | Execute full order flow in `/company/custody` after migration `0003`. |
| **T05** Cross-portal sync latency (<= 5s), no stale reversal or leak | Pure engine & auto-sync design | **NOT RUN** (multi-session live browser) | Time commit-to-visible across CP1/CP2/CP3/CP4/Admin/Customer windows. |
| **T06** Physical PUF seal vs copied QR, blur/glare, replay, incomplete poses | `pufVisionEngine.test.ts` (4 CV tests), `cryptoService.test.ts` PASS | **BLOCKED** (owner-controlled physical seal stock) | Test with genuine seal, wrong unit, copied QR, glare, blur, and tilted captures. |
| **T07** Incident drill: CP2 release → CP3 mismatch hold → blocks CP4 → independent resolution | `v4.security.test.ts` T07 drill PASS | **NOT RUN** (live DB persistence) | Confirm append-only `MISMATCH` stays in ledger drawer after admin clearance. |
| **T08** Concurrent requests, double-submit, out-of-order, TX failure rollback | `custodyEngine.test.ts`, `v4.security.test.ts` PASS (optimistic `version` check in route) | **NOT RUN** (live Postgres race test) | Fire parallel `POST /api/custody/handover` requests against isolated Neon branch. |
| **T09** Two-unit order with hold on one unit + legacy V3 QR compatibility | `cryptoService.test.ts`, `v4.security.test.ts` PASS | **NOT RUN** (live multi-unit order) | Confirm partial hold blocks order advancement without erasing history. |
| **T10** Mobile Android camera over HTTPS, permission denied, PWA install, offline | `dist/sw.js` `NetworkOnly` verified | **NOT RUN** (physical Android device over HTTPS) | Test on Android Chrome over deployed HTTPS staging URL. |
| **T11** Vercel routing (`vercel.json`), same-origin `/api`, payload limits | `api.test.ts`, `v4.security.test.ts` (`no-store`, CSRF) PASS | **NOT RUN** (split-instance Vercel staging) | Measure real 3-pose PUF upload size (< 12MB cap; watch Vercel 4.5MB body limit!). |
| **T12** Clean-room extraction, install, migrate, build, smoke test | Staged export archive + allowlist check verified in Task 3 | **PARTIAL** (local `npm run db:migrate:v4:test` pending on Windows) | See `docs/ANTIGRAVITY_HANDOFF.md` for Windows clean-room rerun commands. |

> **Important T11 Platform Note:** Express PUF routes allow up to `12mb` JSON (`pufJsonParser` in `src/server/app.ts`), whereas **Vercel Serverless Functions enforce a `4.5 MB` request body limit**. Before releasing optical PUF verification on Vercel, measure actual 3-pose JPEG payload sizes during T06/T11 testing and compress/resize client captures below `4 MB` total (or move to signed short-lived upload references if needed).
