# TrustMart — Cryptographic Product Authentication System

**One Product. One Identity. Verified Trust.**

TrustMart is a full-stack cryptographic product authentication platform and Android-installable Progressive Web App (PWA). Manufacturers register individual physical units with unique 256-bit cryptographically secure random tokens (`SHA-256` hashed for verification, `AES-256-GCM` encrypted for label recovery). When customers place orders, PostgreSQL atomically allocates available physical units and binds their expected verification hashes to the customer's order items. After parcel delivery confirmation, customers scan the attached QR seal via rear smartphone camera, upload the PNG/JPG label, or enter the payload manually to verify authenticity against both manufacturer and order records in constant time.

---

## Problem Statement & Proposed Solution

- **Problem:** Plain serial numbers and static brand URLs printed on packaging can be copied across unrelated orders or tampered with, giving buyers no cryptographic proof that the specific unit in their parcel matches what the manufacturer originally allocated to their order.
- **Solution:** TrustMart links every physical unit to an independent 256-bit random token (`TM1:<64-hex>`). At checkout, PostgreSQL locks available units (`FOR UPDATE SKIP LOCKED`) and binds `H_customer = H_company = SHA-256(T)` directly to the `order_items` row. Verification succeeds if and only if `H_scanned == H_company == H_customer` (`crypto.timingSafeEqual`) **and** the authenticated buyer owns the delivered order item.

---

## Main Features

- **Company Portal:** Product catalogue CRUD, batch physical-unit registration (`1–50` units per batch), `512 × 512` binary PNG QR label downloads (`Register Product`, `QR Management`, `Order Details`, `Shipping Confirmation`, and shipped orders), order-bound shipping label verification modal, identity revocation, and live verification logs.
- **Customer Portal:** Dynamic multi-category catalogue (`Cosmetics`, `Electronics`, `Pharmaceuticals`, `Apparel` — 23+ listings, 5+ available units each), atomic single/multi-quantity checkout, 5-stage live order tracker (`Order Placed → Confirmed / Allocated → Shipped → Delivered → Verified`), manual delivery confirmation, rear-camera/upload/manual verification, duplicate-scan (`ALREADY_VERIFIED`) protection, and downloadable `.txt` verification certificates.
- **Cross-Portal Auto-Sync:** Polling + focus/visibility synchronization (`useAutoSync`) backed by PostgreSQL so shipments, deliveries, stock counts, and verification logs stay synchronized across tabs and devices without WebSockets.
- **Android PWA:** Web App Manifest (`display: standalone`, `192×192`, `512×512`, maskable icon), `Install App` button with manual Chrome instructions, and `NetworkOnly` service-worker caching for `/api/*` so verification always queries the authoritative server.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, React Router v7, Vite 8, Tailwind CSS v4 (Neumorphic UI), `vite-plugin-pwa`, `html5-qrcode`, `jsqr`, `lucide-react`
- **Backend:** Node.js, Express 4, Zod, `bcryptjs`, `qrcode`, `helmet`, `cookie-parser`, `express-rate-limit`
- **Database:** PostgreSQL (Neon / Cloud SQL / local) via `pg` + Drizzle ORM (`drizzle-kit` migrations)
- **Testing:** `tsx --test` (`node:test` unit + live HTTP/PostgreSQL integration suite) & headless Chromium E2E (`playwright-cli`)

---

## System Architecture & Cryptographic Workflow

1. **Registration (`src/server/routes/companyRoutes.ts`):** Company registers `N` units -> backend creates `T = crypto.randomBytes(32).toString('hex')`, computes `H_company = SHA-256(lowercase(T))`, encrypts `T` with `AES-256-GCM`, and stores the unit in `product_units`.
2. **Checkout Allocation (`src/server/routes/customerRoutes.ts`):** Customer orders quantity `Q` -> PostgreSQL transaction executes `FOR UPDATE SKIP LOCKED LIMIT Q`, marks `Q` distinct `AVAILABLE` units as `ASSIGNED`, and copies each unit's `H_company` into `order_items.expected_verification_hash`.
3. **Dispatch (`CompanyOrders.tsx`):** Company views exact pre-allocated unit serials and downloads/prints `512 × 512` PNG QR labels before clicking `Confirm Shipment` (`shippedAt` persisted).
4. **Delivery & Scan (`MyOrders.tsx` + `ScanVerifyPage.tsx`):** Customer sees `Shipped` automatically -> confirms delivery -> scans QR via rear camera, uploads PNG/JPG, or enters payload -> `POST /api/customer/verify` validates `H_scanned == H_company == H_customer` via `crypto.timingSafeEqual()`, marks unit/item/order `VERIFIED`, and logs the certificate.

---

## Local Setup Instructions

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env
# Populate DATABASE_URL (or SQL_*), SESSION_SECRET, and QR_ENCRYPTION_KEY

# 3. Apply PostgreSQL migrations
npm run db:migrate

# 4. Optional: seed demonstration catalogue & demo accounts (dev only)
npm run db:seed

# 5. Start full-stack dev server (Express + Vite middleware on http://localhost:3000)
npm run dev
```

### Demo Credentials (Development Mode Only)

- **Company Portal:** `company@trustmart.demo` / `TrustMart@123`
- **Customer Portal:** `customer@trustmart.demo` / `TrustMart@123`

Demo autofill buttons and default seeding are disabled in `NODE_ENV=production` unless explicitly opted into via `VITE_ENABLE_DEMO_AUTH=true` / `ALLOW_DEMO_SEED=true`.

---

## Environment Variable Requirements

| Variable | Format | Mandatory | Description |
|---|---|---|---|
| `DATABASE_URL` | `postgresql://user:pass@host/db?sslmode=require` | Yes (or `SQL_*`) | Neon / external PostgreSQL connection string |
| `SESSION_SECRET` | `>= 32` chars (`64`-hex recommended) | Yes (prod) | Server secret for session cookie signing |
| `QR_ENCRYPTION_KEY` | `64`-char hex string (`32` bytes) | Yes (prod) | AES-256-GCM key protecting escrowed unit tokens |
| `NODE_ENV` | `development` \| `production` | Yes (prod) | Enables strict key checks and production SPA behavior |
| `PG_POOL_MAX` | Integer (e.g., `5` on Vercel) | Optional | Max pool connections per serverless instance |
| `VITE_ENABLE_DEMO_AUTH` | `true` \| `false` | Optional | Enables demo autofill buttons in build (`false` in prod) |
| `ALLOW_DEMO_SEED` | `true` \| `false` | Optional | Allows `npm run db:seed` when `NODE_ENV=production` |

Generate 32-byte (64-hex) secrets safely:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## Testing Instructions

```bash
# Type-check entire TypeScript codebase
npm run lint

# Run unit + live PostgreSQL integration tests (17 assertions across Scenarios A-I)
npm test

# Build production Vite + PWA bundle
npm run build
```

See [`TEST_REPORT.md`](./TEST_REPORT.md) for executed unit, integration, QR PNG byte validation, and browser E2E results.

---

## Deployment Instructions

TrustMart is pre-configured for **GitHub + Vercel (`api/index.ts` + `vercel.json`) + Neon PostgreSQL (`DATABASE_URL`)** on free-tier infrastructure. Follow the step-by-step instructions in [`DEPLOYMENT.md`](./DEPLOYMENT.md).

---

## Known Limitations

- **Physical QR Label Duplication:** Verifying a scanned QR proves the digital cryptographic token matches the unit registered and allocated to the customer's order, but cannot independently prevent physical photocopying of a static printed QR sticker onto non-authentic hardware.
- **Prototype Scope:** Manufacturer profiles are self-registered without external KYB verification, delivery confirmation is buyer-confirmed without paid courier tracking webhooks, and `Pharmaceuticals` catalogue entries are fictional demonstration listings.
- **HTTPS Requirement for Camera:** Rear-camera QR scanning requires HTTPS (or `localhost`); over plain HTTP LAN IPs, browsers block `getUserMedia()`, and users must use the PNG/JPG upload fallback.

---

## Documentation References

- [`Brain.md`](./Brain.md) — Complete technical knowledge base, code implementation map, schema, API docs, and faculty presentation guide.
- [`DEPLOYMENT.md`](./DEPLOYMENT.md) — 15-step beginner guide for GitHub export, Vercel deployment, Neon PostgreSQL, migrations, and Android PWA camera testing.
- [`TEST_REPORT.md`](./TEST_REPORT.md) — Detailed test results, verification screenshots, and remaining physical-device checks.
