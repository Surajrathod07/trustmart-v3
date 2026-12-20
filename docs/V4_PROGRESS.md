# TrustMart V4 Progress Log — Tasks 1, 2 & 3

Status: **Tasks 1–3 Implemented & Hardened (Source Export Verified; Live Staging/Camera Checks Pending in Antigravity)**  
Last Updated: 2026-12-20

## 1. Secrets Panel Investigation & Minimal Defaults

- **Root Cause Confirmed:** The AI Studio Secrets panel UI only renders ~11 visible entries, giving the illusion that saved variables disappeared. Inspection of environment variable **names only** inside the running Express process (`PID 2687`, separate from the agent shell) confirmed all essential Secrets, `DATABASE_URL`, `TEST_DATABASE_URL`, `SESSION_SECRET`, `QR_ENCRYPTION_KEY`, and `VITE_FIREBASE_*` entries are **PRESENT**.
- **Built-In Defaults Added:** Created `src/server/config.ts` with bounded defaults for `PORT` (`3000`), `PG_POOL_MAX` (`10` local / `5` serverless), `IDENTITY_SESSION_MINUTES` (`15`), `STAFF_SESSION_IDLE_MINUTES` (`30`), `STAFF_SESSION_ABSOLUTE_HOURS` (`8`), and `CUSTOMER_SESSION_DAYS` (`7`). Wired into `src/server/auth/sessionService.ts` and `src/db/index.ts`.
- **Streamlined `.env.example`:** Reduced recommended Secrets to ~9 essential entries while preserving Firebase Starter Tier RS256 public-key compatibility (no mandatory service account JSON).
- **Zero Production Writes:** No migrations or writes were executed against `DATABASE_URL` or live Cloud SQL.

## 2. Task 1 Summary (Auth, RBAC, Portals & Unmigrated DB Safety)

- `src/shared/authRoles.ts`, `src/db/schema.ts`, `drizzle/0002_trustmart_v4_auth_rbac.sql`, `drizzle/0002_trustmart_v4_auth_rbac_rollback.sql`.
- `src/server/auth/tokenService.ts`, `policyEngine.ts`, `sessionService.ts`, `auditService.ts`, `adminBootstrapCli.ts`, `schemaError.ts`, `originPolicy.ts`.
- `src/server/middleware/auth.ts` & `errorHandler.ts` (HttpOnly opaque cookies, fail-closed on unmigrated schema, stale cookie clearing on `/api/auth/me`, `503 V4_SCHEMA_MIGRATION_REQUIRED` on Google sign-in if unmigrated).
- `src/server/routes/authRoutes.ts` (legacy password/demo/register endpoints disabled with `410 Gone`), `adminRoutes.ts`, and `requireAction(...)` gating on all company, PUF, and customer endpoints.
- Frontend: `CompanyAuthPage.tsx`, `CustomerAuthPage.tsx`, `AdminManagementPage.tsx`, `AccessDeniedPage.tsx`, `AuthContext.tsx` (`scopeEpoch` clearing), `DashboardLayout.tsx`, `App.tsx`.

## 3. Task 2 Summary (Physical Custody Handover Ledger & Order Sync)

### Schema & Additive Migration `0003`
- `src/db/schema.ts` — Added enums (`custody_stage`, `custody_event_type`, `seal_check_status`, `discrepancy_status`) and tables `unit_custody_state`, `custody_handover_events`, `custody_discrepancies`.
- `drizzle/0003_trustmart_v4_custody.sql` — Strictly additive DDL and indexes.
- `drizzle/0003_trustmart_v4_custody_rollback.sql` — Preserves all V1–V3 and Task 1 data.
- `drizzle/meta/_journal.json` — Registered `idx: 3` (`0003_trustmart_v4_custody`).
- `src/db/migrateV4Test.ts` — Applies `0000 -> 0001 -> 0002 -> 0003` against isolated `TEST_DATABASE_URL` and verifies all `10/10` V4 tables.

### Pure Custody Engine, Policy & API
- `src/server/custody/custodyEngine.ts` — Strict `CP1 -> CP2 -> CP3 -> CP4` transition state machine, forced `DISCREPANCY_HOLD` on `MISMATCH`/`TAMPERED`, assigned-courier enforcement for `CP4`, separation of duties (`COMPANY_ADMIN` blocked from operational handovers; reporter cannot resolve own discrepancy), SHA-256 hash chaining (`computeCustodyEventHash`, `verifyCustodyChain`), and `orderStatusSync` (`PROCESSING` / `SHIPPED` / `DELIVERED`).
- `src/server/custody/custodyEngine.test.ts` — Unit tests covering state transitions, forced holds, courier scoping, separation of duties, and tamper detection.
- `src/server/auth/policyEngine.ts` — Added `custody:read`, `custody:handover`, `custody:couriers:read`, `custody:discrepancy:resolve`.
- `src/server/routes/custodyRoutes.ts` — Mounted at `/api/custody` in `src/server/app.ts`:
  - `GET /units` (company-scoped; `CP4` strictly scoped to assigned parcels)
  - `GET /units/:unitId/ledger` (chain-ordered append-only events + live `chainIntegrity`)
  - `GET /couriers` (`CP3`/`COMPANY_ADMIN` active `CP4` picker)
  - `POST /handover` (server-side QR verification via `parseQrPayload` + `hashProductToken` + `timingSafeEqualHex`, optimistic concurrency check, hash-chained append, automatic discrepancy ticket on hold, transactional `orders.status` synchronization)
  - `GET /discrepancies` & `POST /discrepancies/:id/resolve` (independent `COMPANY_ADMIN` resolution only)
  - Clean `503 V4_CUSTODY_MIGRATION_REQUIRED` handling when migration `0003` is not yet applied.
- `tests/v4.custody.test.ts` — HTTP auth tests verifying unauthenticated and stale-cookie requests fail closed on `/api/custody/*`.

### Frontend UI
- `src/pages/company/CustodyWorkflowPage.tsx` — Neumorphic custody queue, role-filtered handover modal with server-verified QR input, courier assignment picker, discrepancy hold tab with independent admin resolution, and append-only SHA-256 ledger drawer.
- `src/App.tsx` — Added `/company/custody` route and `Custody Handover` navigation link for `CP1`–`CP4` and `COMPANY_ADMIN`.

## 4. Task 3 Summary (Hardening, Security Audit, Docs & Export)

- **Hardening fixes:** Gated startup QR re-encryption (`server.ts`), runtime schema DDL (`ensurePufSchema.ts`), and read-path re-encryption writes (`companyRoutes.ts`) behind explicit `false`-by-default flags; added `custodyLimiter` on `/api/custody`; blocked `DISCREPANCY_HOLD` bypasses on `PATCH /api/company/orders/:id/status` and `POST /api/customer/orders/:id/confirm-delivery`; restricted `CP4` on `GET /api/company/orders/:id/shipping-labels` to assigned parcels; explicitly set `build.sourcemap: false` in `vite.config.ts`.
- **Regression suite:** Added `tests/v4.security.test.ts` (CSRF, `no-store`, unauthenticated API sweep, cross-tenant/facility/courier/buyer checks, T07 incident drill, out-of-order & V3 `TM1` QR compatibility). Total: `35 pass, 0 fail, 1 skipped` (`tests/v4.db.integration.test.ts`).
- **Bundle & SW audit:** Zero `.map` files, zero leaked server credentials/templates in `dist/assets/*.js`, and `dist/sw.js` keeps `/api/` strictly `NetworkOnly`.
- **Documentation & handoff:** Rewrote `README.md` (Windows PowerShell + `bun.lock` + real scripts), added `docs/V4_ARCHITECTURE.md`, `docs/V4_MIGRATION.md`, `docs/V4_TEST_REPORT.md`, and `docs/ANTIGRAVITY_HANDOFF.md`.

## 5. Pending Live Checks (Google Antigravity)

See `docs/V4_TEST_REPORT.md` and `docs/ANTIGRAVITY_HANDOFF.md` for full local verification steps:
- Run `npm run db:migrate:v4:test` against the isolated Neon testing branch (`0000 -> 0001 -> 0002 -> 0003`).
- Run `npm test` with `TEST_DATABASE_URL` exported so `tests/v4.db.integration.test.ts` executes live.
- Execute real human Google Sign-In across `CP1`–`CP4`, `COMPANY_ADMIN`, and `CUSTOMER`, plus physical QR + PUF seal checks (verify 3-pose JPEG payload size fits Vercel's `4.5 MB` body limit).
