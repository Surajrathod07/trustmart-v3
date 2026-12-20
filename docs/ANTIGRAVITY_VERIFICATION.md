# TrustMart V4 — Local Google Antigravity Verification Checklist

Last Updated: 2026-12-20  
Purpose: Complete live database, real Google Sign-In, and end-to-end physical custody handover checks locally against an **isolated testing Neon branch** (never production `DATABASE_URL` or live Cloud SQL).

---

## 1. AI Studio Secrets Panel Findings (Sanitized — Names Only)

The AI Studio Secrets panel UI only renders roughly 11 entries, giving the appearance that saved variables disappeared. Direct inspection of environment variable **names only** inside the running Express server process (`PID 2687`, independent of the agent shell) confirmed that all previously saved variables were **PRESENT** in the server runtime:

| Variable | Running Express Process | Category |
|---|---|---|
| `DATABASE_URL` | **PRESENT** | Essential Secret (existing DB) |
| `TEST_DATABASE_URL` | **PRESENT** | Essential Secret (isolated Neon test branch) |
| `SESSION_SECRET` | **PRESENT** | Essential Secret |
| `QR_ENCRYPTION_KEY` | **PRESENT** | Essential Secret (preserve for existing V3 QR records) |
| `FIREBASE_PROJECT_ID` | **PRESENT** | Essential Public Config |
| `VITE_FIREBASE_API_KEY` | **PRESENT** | Essential Public Config |
| `VITE_FIREBASE_AUTH_DOMAIN` | **PRESENT** | Essential Public Config |
| `VITE_FIREBASE_PROJECT_ID` | **PRESENT** | Essential Public Config |
| `VITE_FIREBASE_APP_ID` | **PRESENT** | Essential Public Config |
| `FRONTEND_ORIGIN` | **PRESENT** | Optional override (strict allowlist in production; preview allows same-origin) |
| `APP_URL` | **PRESENT** | Platform-injected |
| `NODE_ENV` | **PRESENT** | Runtime |
| `PORT` | **PRESENT** | Built-in default (`3000`) |
| `PG_POOL_MAX` | **PRESENT** | Built-in default (`10` local / `5` serverless) |
| `IDENTITY_SESSION_MINUTES` | **PRESENT** | Built-in default (`15`) |
| `STAFF_SESSION_IDLE_MINUTES` | **PRESENT** | Built-in default (`30`) |
| `STAFF_SESSION_ABSOLUTE_HOURS` | **PRESENT** | Built-in default (`8`) |
| `CUSTOMER_SESSION_DAYS` | **PRESENT** | Built-in default (`7`) |
| `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_SSL` | **PRESENT** | Existing Cloud SQL |
| `VITE_ENABLE_DEMO_AUTH`, `ALLOW_DEMO_SEED` | **PRESENT** | Inert / deprecated |
| `VITE_API_BASE_URL` | **MISSING** | Optional (only for split frontend/backend origins) |
| `GOOGLE_APPLICATION_CREDENTIALS` | **MISSING** | Optional (not required on Firebase Starter Tier) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | **MISSING** | Optional (not required on Firebase Starter Tier) |

**No values were printed, logged, or copied into code or documentation.**

---

## 2. Minimal Mandatory Secrets (Safe Built-In Defaults Enabled)

All non-sensitive tuning values (`PORT`, `PG_POOL_MAX`, `IDENTITY_SESSION_MINUTES`, `STAFF_SESSION_IDLE_MINUTES`, `STAFF_SESSION_ABSOLUTE_HOURS`, `CUSTOMER_SESSION_DAYS`) now live in `src/server/config.ts` with bounded validation and safe defaults. You only need to keep these ~9 essential entries in Secrets/Vercel:

1. `DATABASE_URL` (or `SQL_*` for Cloud SQL)
2. `TEST_DATABASE_URL` (isolated Neon testing branch only)
3. `SESSION_SECRET`
4. `QR_ENCRYPTION_KEY` (must match existing encrypted product units)
5. `FIREBASE_PROJECT_ID`
6. `VITE_FIREBASE_API_KEY`
7. `VITE_FIREBASE_AUTH_DOMAIN`
8. `VITE_FIREBASE_PROJECT_ID`
9. `VITE_FIREBASE_APP_ID`

Firebase Starter Tier (Spark Plan) continues to verify Google ID tokens via public Secure Token x509 RS256 certificates without requiring `FIREBASE_SERVICE_ACCOUNT_JSON` or `GOOGLE_APPLICATION_CREDENTIALS`.

---

## 3. Step-by-Step Local Verification in Google Antigravity

### Step A — Configure `.env.local` (Isolated Testing DB Only)
1. Create `.env.local` (gitignored) with the 9 essential variables above.
2. Confirm `TEST_DATABASE_URL` points to an **isolated Neon testing branch** with a different host or database name than `DATABASE_URL`.
3. Never run test migrations against production `DATABASE_URL`.

### Step B — Apply & Verify Migrations (`0000 -> 0001 -> 0002 -> 0003`)
```bash
npm run db:migrate:v4:test
```
Expected result:
- Guard confirms `TEST_DATABASE_URL` does not match `DATABASE_URL` or `SQL_HOST/SQL_DB_NAME`.
- Applies `0000` -> `0001` -> `0002_trustmart_v4_auth_rbac.sql` -> `0003_trustmart_v4_custody.sql`.
- Verifies all **10/10** V4 tables exist:
  - Task 1: `user_identities`, `facilities`, `company_memberships`, `company_applications`, `company_invitations`, `access_audit_events`, `legacy_ownership_links`
  - Task 2: `unit_custody_state`, `custody_handover_events`, `custody_discrepancies`

### Step C — Run Full Automated & DB Integration Test Suite
```bash
npm test
```
Verify `tests/v4.db.integration.test.ts` **executes (not skipped)** and all unit, policy, custody engine, HTTP auth, HTTP custody, and DB integration tests pass.

### Step D — Verify Non-Destructive Rollback SQL (on isolated branch only)
Test that rolling back `0003` and `0002` preserves all V1–V3 tables (`users`, `company_profiles`, `product_listings`, `product_units`, `orders`, `order_items`, `verification_logs`, `puf_*`):
```bash
psql "$TEST_DATABASE_URL" -f drizzle/0003_trustmart_v4_custody_rollback.sql
psql "$TEST_DATABASE_URL" -f drizzle/0002_trustmart_v4_auth_rbac_rollback.sql
# Re-apply forward afterward:
npm run db:migrate:v4:test
```

### Step E — Live Google Sign-In & RBAC Verification
1. Bootstrap initial `COMPANY_ADMIN` (idempotent CLI):
   ```bash
   npm run auth:bootstrap-admin -- --uid=<FIREBASE_UID> --company-id=<COMPANY_UUID> --confirm
   ```
2. Sign in with real Google accounts across portals:
   - Customer Portal (`/customer/auth`): verify order placement, QR scan, and Optical PUF verification remain intact.
   - Company Portal (`/company/auth`): invite `CP1`, `CP2`, `CP3`, `CP4` users via copy-once token, confirm explicit role selection, verify locked unauthorized checkpoints.
   - Verify `COMPANY_ADMIN` is blocked from unit/seal processing and custody handovers (`403 ADMIN_SEPARATION_OF_DUTIES`).
   - Suspend a staff membership in `/company/admin` and confirm their active session is immediately revoked.

### Step F — Live Task 2 Physical Custody & Synchronized Order Processing
1. Navigate to `/company/custody` as each role:
   - **CP1:** Submit `FACTORY_BOUND` with valid `TM1:...` QR payload -> verify `orders.status` synchronizes to `PROCESSING` in the same transaction. Submit `FACTORY_RELEASED` -> stage becomes `IN_TRANSIT_TO_INVENTORY`.
   - **CP2:** Submit `INVENTORY_RECEIVED` -> `AT_INVENTORY`; submit `INVENTORY_RELEASED` -> `IN_TRANSIT_TO_DISPATCH`.
   - **CP3:** Submit `DISPATCH_RECEIVED` -> `AT_DISPATCH_HUB`; assign active `CP4` courier (`COURIER_ASSIGNED`); submit `DISPATCH_RELEASED` -> `OUT_FOR_DELIVERY` and confirm `orders.status` synchronizes to `SHIPPED`.
   - **CP4 (assigned courier):** Verify unassigned `CP4` accounts **cannot** see or handle the parcel (`403 NOT_ASSIGNED`). As the assigned courier, submit `DELIVERY_PICKED_UP` and `DELIVERY_HANDOVER_VERIFIED` -> `DELIVERED_TO_CUSTOMER` and confirm `orders.status` synchronizes to `DELIVERED`.
2. **Forced Discrepancy Hold:** Record a handover with `sealCheckStatus: 'MISMATCH'` or `'TAMPERED'` -> confirm stage is forced to `DISCREPANCY_HOLD`, an `OPEN` row is added to `custody_discrepancies`, and forward transitions are blocked (`409 UNIT_ON_HOLD`).
3. **Separation of Duties:** Confirm the reporter cannot resolve their own discrepancy; sign in as an independent `COMPANY_ADMIN` and clear (`RESOLVED_CLEARED` -> `AT_INVENTORY`) or quarantine (`RESOLVED_QUARANTINED`).
4. **SHA-256 Chain Tamper Check:** Open the **Ledger** drawer and verify `SHA-256 Chain Integrity: Valid`. Optionally tamper one test row's `notes`/`to_stage` in the isolated test branch and re-open the drawer to confirm it flags **Tampered** with the exact event index.

### Step G — Optional External Production Hardening
- Only if you want IAM-backed `checkRevoked` and `getUser().disabled` checks beyond Starter Tier RS256 public-key verification, add `FIREBASE_SERVICE_ACCOUNT_JSON` (or `GOOGLE_APPLICATION_CREDENTIALS`) to production server environment variables.
