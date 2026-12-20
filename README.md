# TrustMart V4 — Cryptographic Product Authentication & Custody Ledger

**One Product. One Identity. Verified Trust.**

TrustMart V4 combines unique unit cryptographic QR tokens (`TM1:<64-hex>`, `SHA-256` hashed and `AES-256-GCM` escrowed), multi-angle optical PUF seal verification, real Firebase Google Sign-In with explicit role-scoped sessions (`CP1`–`CP4`, `COMPANY_ADMIN`, `CUSTOMER`), and an append-only SHA-256 physical custody handover ledger synchronized with `orders.status`.

---

## 1. Two Top-Level Portals & Roles

- **Customer Portal (`/customer/*`)**: Real Google Sign-In (`CUSTOMER` role). Browse catalogue, place orders, view timeline, confirm delivery (blocked if a unit is on `DISCREPANCY_HOLD`), and complete final QR + optical PUF verification.
- **Company Portal (`/company/*`)**: Real Google Sign-In with explicit pre-scope checkpoint selection and approved PostgreSQL memberships:
  - `CP1` — **Manufacturer**: Register products/units, enroll 10-image optical PUF seals, bind units to orders (`FACTORY_BOUND`), release units to Inventory (`FACTORY_RELEASED`).
  - `CP2` — **Inventory**: Receive incoming units (`INVENTORY_RECEIVED`), place holds (`INVENTORY_HELD`), release to Dispatch (`INVENTORY_RELEASED`).
  - `CP3` — **Dispatch Hub**: Receive parcels (`DISPATCH_RECEIVED`), assign active `CP4` couriers (`COURIER_ASSIGNED`), release for delivery (`DISPATCH_RELEASED` → syncs `orders.status = SHIPPED`).
  - `CP4` — **Delivery Courier**: Scoped strictly to assigned parcels. Confirm pickup (`DELIVERY_PICKED_UP`) and doorstep delivery (`DELIVERY_HANDOVER_VERIFIED` → syncs `orders.status = DELIVERED`).
  - `COMPANY_ADMIN` — **Protected Admin Management (`/company/admin`)**: Manage facilities, copy-once staff invitations, memberships (immediate session revocation on suspend), applications, audit events, and independent discrepancy hold resolutions. **Blocked from unit processing, seal enrollment, and operational handovers (separation of duties).**

Legacy password logins, demo autofill buttons, and public staff registration routes permanently return `410 Gone`.

---

## 2. Stack & Verified Requirements

- **Runtime:** Node.js `v22.x` (tested on `v22.24.0`), TypeScript `7.0.2`
- **Package Manager & Lockfile:** `bun.lock` is the active lockfile (`bun install --frozen-lockfile` preferred; `npm install` also works if Bun is not installed)
- **Frontend:** React 19, Vite 8 (`build.sourcemap: false`), Tailwind CSS v4, `vite-plugin-pwa` (`NetworkOnly` for `/api/*`)
- **Backend:** Express 4 (`src/server/app.ts`), Drizzle ORM + `pg`, Zod, `helmet`, `express-rate-limit`, `firebase-admin@^13.6.0` (supports Spark/Starter Tier public-key RS256 verification without service account JSON)
- **Database:** PostgreSQL (Neon or Cloud SQL). Keep `TEST_DATABASE_URL` pointed strictly at an **isolated testing branch**.
- **Deployment Target:** Same-origin Vercel (`vercel.json` + `api/index.ts`).

---

## 3. Fresh Checkout Setup in Google Antigravity (Windows PowerShell)

```powershell
# 1. Verify required tools
node -v        # Expect v22.x
bun -v         # Recommended (matches bun.lock)

# 2. Extract TrustMart-V4.zip into a clean folder and enter it
Expand-Archive -Path .\TrustMart-V4.zip -DestinationPath .\trustmart-v4
Set-Location .\trustmart-v4

# 3. Clean install from lockfile
bun install --frozen-lockfile
# Fallback if Bun is unavailable:
# npm install

# 4. Create local environment file (gitignored — NEVER commit .env)
Copy-Item .env.example .env

# 5. Generate 32-byte (64-hex) secrets for SESSION_SECRET and QR_ENCRYPTION_KEY
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# Paste into .env. If reusing an existing V3 database, preserve the ORIGINAL QR_ENCRYPTION_KEY!
```

### Populate `.env` with Variable Names Below (Isolated Testing DB First)

| Variable | Classification | Required | Format / Example | Environment |
|---|---|---|---|---|
| `DATABASE_URL` | Server Secret | Yes (or `SQL_*`) | `postgresql://user:pass@host/db?sslmode=require` | Server (all) |
| `TEST_DATABASE_URL` | Server Secret | Yes (for V4 test migration & DB integration test) | Isolated Neon branch URL (different host/db from `DATABASE_URL`) | Local / CI only |
| `SESSION_SECRET` | Server Secret | Yes (prod) | `64`-char hex string (`>= 32` chars) | Server (all) |
| `QR_ENCRYPTION_KEY` | Server Secret | Yes (prod) | `64`-char hex string (`32` bytes). **Never change if V3 units exist.** | Server (all) |
| `FIREBASE_PROJECT_ID` | Server Config | Yes | Firebase project ID string | Server (all) |
| `VITE_FIREBASE_API_KEY` | Public Client Config | Yes | Firebase web app API key | Client + Build |
| `VITE_FIREBASE_AUTH_DOMAIN` | Public Client Config | Yes | `<project-id>.firebaseapp.com` | Client + Build |
| `VITE_FIREBASE_PROJECT_ID` | Public Client Config | Yes | Same Firebase project ID | Client + Build |
| `VITE_FIREBASE_APP_ID` | Public Client Config | Yes | Firebase web app ID | Client + Build |
| `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_SSL` | Server Secret (fallback) | Only if `DATABASE_URL` unset | Cloud SQL connection parameters | Server |
| `FRONTEND_ORIGIN` | Server Config | Optional (strict in prod) | `https://your-app.vercel.app` (no trailing slash, no `*`) | Server (prod / split origin) |
| `APP_URL` | Server Config | Optional | Platform app URL | Server |
| `VITE_API_BASE_URL` | Public Client Config | Optional | Leave empty for same-origin `/api` (Vercel & local) | Client + Build |
| `GOOGLE_APPLICATION_CREDENTIALS` | Server Secret | Optional | Path to service account JSON (not required on Spark/Starter Tier) | Server |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Server Secret | Optional | Raw service account JSON (enables `checkRevoked` & `getUser().disabled`) | Server |
| `ALLOW_RUNTIME_SCHEMA_DDL` | Server Flag | Optional (`false` default) | Keep unset/false in prod; only `true` on disposable dev DBs | Dev only |
| `ALLOW_STARTUP_QR_REENCRYPT` | Server Flag | Optional (`false` default) | Keep unset/false unless running a planned key migration | Ops only |
| `ALLOW_QR_REENCRYPT_ON_READ` | Server Flag | Optional (`false` default) | Keep unset/false unless running a planned key migration | Ops only |

> **Built-in safe defaults (`src/server/config.ts`):** `PORT` (`3000`), `PG_POOL_MAX` (`10` local / `5` serverless), `IDENTITY_SESSION_MINUTES` (`15`), `STAFF_SESSION_IDLE_MINUTES` (`30`), `STAFF_SESSION_ABSOLUTE_HOURS` (`8`), `CUSTOMER_SESSION_DAYS` (`7`). `VITE_ENABLE_DEMO_AUTH` and `ALLOW_DEMO_SEED` are permanently inert.

### Firebase Console Setup (Manual)
1. Enable **Authentication → Sign-in method → Google** in Firebase Console.
2. Add `localhost` (and your staging/Vercel domain) under **Authentication → Settings → Authorized domains**.
3. Copy only the public Web App config (`VITE_FIREBASE_*` + `FIREBASE_PROJECT_ID`). Service account JSON is optional on Firebase Spark/Starter Tier.

---

## 4. Database Migration, First Admin Bootstrap & Running Locally (PowerShell)

```powershell
# 1. Apply migrations 0000 -> 0001 -> 0002 -> 0003 against isolated TEST_DATABASE_URL
npm run db:migrate:v4:test
# Success indicator: "V4 migrations verified: 10/10 new tables present"

# 2. Start full-stack dev server (Express API + Vite SPA on http://localhost:3000)
npm run dev

# 3. Verify health endpoint (new PowerShell window)
Invoke-RestMethod -Uri "http://localhost:3000/api/health"
# Success indicator: status = "ok", service = "TrustMart"

# 4. Sign in ONCE at http://localhost:3000/company/auth with the real Google account
#    that will become the first COMPANY_ADMIN. Copy its Firebase UID from Firebase Console.

# 5. Bootstrap the first COMPANY_ADMIN (idempotent, audited CLI)
npm run auth:bootstrap-admin -- --uid=<FIREBASE_UID> --company-id=<COMPANY_UUID> --confirm

# 6. Invite four real staff accounts (CP1, CP2, CP3, CP4) from http://localhost:3000/company/admin
#    Copy each one-time token (stored as SHA-256 digest only; NOT emailed automatically).
```

---

## 5. Type-Check, Test, Build & Production Preview Commands

```powershell
# Type-check entire codebase
npm run lint

# Run all unit, policy, custody engine, HTTP security, and isolated DB tests
npm test

# Build production SPA + PWA bundle (no source maps emitted)
npm run build

# Run production server locally against built dist/
$env:NODE_ENV = "production"
npm start
```

### Real Scripts Available in `package.json`
`dev`, `build`, `start`, `preview`, `clean`, `lint`, `db:push`, `db:generate`, `db:migrate`, `db:seed` (demo seeding disabled), `db:migrate:v4:test`, `auth:bootstrap-admin`, `test`.

---

## 6. Troubleshooting

- **`503 V4_SCHEMA_MIGRATION_REQUIRED` or `V4_CUSTODY_MIGRATION_REQUIRED`:** Run `npm run db:migrate:v4:test` against the isolated testing database (or apply `0002` and `0003` explicitly to staging after backup).
- **`401 UNAUTHENTICATED` on `/api/auth/me` after reload:** Expected when signed out or when a stale legacy cookie was cleared.
- **`403 CSRF validation failed`:** Confirm `FRONTEND_ORIGIN` matches the exact browser origin (no trailing slash) when deploying cross-origin.
- **Rear camera blocked:** Browsers require HTTPS (or `localhost`). Use PNG/JPG upload fallback on plain HTTP LAN IPs.

---

## 7. Security & Architecture Documentation

- [`docs/V4_ARCHITECTURE.md`](./docs/V4_ARCHITECTURE.md) — Layers, role/action matrix, custody state diagram, protection boundary, and known limits.
- [`docs/V4_MIGRATION.md`](./docs/V4_MIGRATION.md) — Backup, forward/rollback SQL, key stability & rotation procedure, and environment provider map.
- [`docs/V4_TEST_REPORT.md`](./docs/V4_TEST_REPORT.md) — T01–T12 scenario results (pass / skip / blocked) and manual verification steps.
- [`docs/ANTIGRAVITY_HANDOFF.md`](./docs/ANTIGRAVITY_HANDOFF.md) — Ready-to-paste local Google Antigravity prompt and archive checksum instructions.
- [`docs/V4_PROGRESS.md`](./docs/V4_PROGRESS.md) — Milestones across Tasks 1, 2, and 3.
