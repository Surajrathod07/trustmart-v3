# TrustMart — Complete Technical Knowledge Base (`Brain.md`)

**Tagline:** *One Product. One Identity. Verified Trust.*

---

## 1. The Problem & What Exact Problem We Are Solving

### 1.1 High-Level Problem Statement
Modern e-commerce buyers and direct-to-consumer (D2C) manufacturers have no affordable, cryptographically verifiable way to prove that **the physical product inside a delivered parcel is the exact unit manufactured by the brand and allocated to that specific customer's order**.

### 1.2 The Exact Problems TrustMart Solves (5 Root Failure Modes)

1. **Static Brand QR Codes Are Meaningless for Unit Authentication:**
   - Most brands print a single generic QR code (e.g., `https://brand.com/verify` or a SKU barcode) on millions of boxes. Scanning it only opens a marketing page and proves nothing about the specific physical item in hand.
2. **Sequential Serial Numbers Can Be Guessed or Replayed:**
   - Predictable serials like `SN-0001`, `SN-0002` can be enumerated by counterfeiters or brute-forced against a naive lookup API.
3. **Unlinked Verification Records Allow "Real QR Swap" Attacks:**
   - Even if a QR code points to a real unit registered in a factory database, an attacker can buy one genuine item, copy its valid QR onto counterfeit boxes, or swap a cheaper/unrelated genuine item into a high-value customer shipment. Without **binding the unit's cryptographic hash directly to the buyer's order item at checkout**, the scanner only knows *"this QR exists somewhere"* — not *"this QR belongs to YOUR order."*
4. **Plaintext Token Storage Leaks Secret Identities:**
   - If a manufacturer stores raw QR tokens in plaintext inside the database, any SQL read leak, support export, or compromised customer API exposes every unshipped product's secret identity before delivery.
5. **Race Conditions & Duplicate Verification Exploits:**
   - Without row-level locking (`FOR UPDATE SKIP LOCKED` / `FOR UPDATE`), two concurrent orders can double-allocate the last physical unit, and concurrent scans can create duplicate verification certificates or inflate verified counters.

### 1.3 Our Solution: Dual-Record Cryptographic Binding + AES-256-GCM + TrustMart V3 Optical PUF
 
TrustMart combines **Layer 1 Digital Cryptographic Identity** with **Layer 2 Physical Optical PUF Authentication** backed by PostgreSQL ACID transactions:
 
1. **Per-Unit 256-Bit CSPRNG Identity (`T`):** At manufacturing/registration time, the server generates a cryptographically random 256-bit token `T` (`crypto.randomBytes(32)`) for each individual physical unit.
2. **One-Way Company Hash (`H_company`):** The server computes `H_company = SHA-256(T)` and stores it in `product_units.verification_hash`.
3. **AES-256-GCM Key Custody (Escrow):** Instead of storing `T` in plaintext, the server encrypts `T` with `AES-256-GCM` using a unique 96-bit random IV per unit and stores `{ encrypted_token, encryption_iv, encryption_auth_tag }`. Only the owning manufacturer can later decrypt `T` to print or download the `512 × 512` PNG QR label (`TM1:<T>`).
4. **Optical PUF Enrollment (5 Poses × 2 Samples = 10 Images):** Using `PufEnrollmentPage.tsx`, manufacturers enroll each serialized unit's unique physical surface/micro-seal across 5 guided camera orientations (`0° Normal`, `-30° Left`, `+30° Right`, `+30° Forward`, `-30° Back`, 2 samples per pose). The server CV engine (`pufVisionEngine.ts`) validates Laplacian sharpness & glare, extracts oriented binary keypoints, spatial LBP texture (`4×4×16`), Sobel HOG (`4×4×8`), `16×16` ZNCC structural patch, and radial reflectance profile, and computes a deterministic SHA-256 `template_commitment`.
5. **Atomic Order-Item Hash & Seal Binding (`H_customer` + `pufTemplateCommitment`):** When a customer places an order, PostgreSQL atomically locks `N` `AVAILABLE` physical units via `SELECT ... FOR UPDATE SKIP LOCKED`, marks them `ASSIGNED`, and binds both `expected_verification_hash` (`H_customer`) and the unit's enrolled `puf_seal_id` / `puf_template_commitment` into `order_items`.
6. **Delivery-Gated Dual-Layer Challenge Verification:**
   - **Layer 1 (Digital QR):** After delivery confirmation, the customer scans `TM1:<T_scanned>`. Constant-time `crypto.timingSafeEqual` verifies `H_scanned === H_company === H_customer`. For units without an enrolled optical PUF seal, verification completes as `DIGITAL_ONLY_VERIFIED`.
   - **Layer 2 (3-Angle Randomized Optical PUF Challenge):** For PUF-enrolled units, `POST /api/customer/puf/challenge/start` issues a single-use cryptographic challenge session (`sessionToken`, `challengeNonce`, 10-minute TTL) selecting 3 randomized orientations from the 5-pose catalog.
   - **Server-Side Feature Matching & Anti-Replay:** `POST /api/customer/puf/challenge/submit` validates session expiry, single-use consumption, duplicate/replayed image hashes (`REPLAY_SUSPECTED`), capture quality (`sharpnessScore`, `glareRatio`), and scores all 3 challenge angles against the enrolled pose templates (`40%` geometric + `25%` LBP texture + `20%` HOG/ZNCC structural + `15%` reflectance), transitioning the order item & unit to `DUAL_LAYER_VERIFICATION_PASSED` (`>= 680/1000`), `MATCH_UNCALIBRATED` (`520–679`), or failure outcomes (`PHYSICAL_SEAL_MISMATCH`, `POSE_ALIGNMENT_FAILED`, `CAPTURE_QUALITY_INSUFFICIENT`).

### 1.4 Honest Scope & Known Prototype Limitations
1. **Unenrolled Legacy Units vs. Dual-Layer Units:** Units without an enrolled optical PUF seal verify via Layer 1 Digital QR only (`DIGITAL_ONLY_VERIFIED`), whereas PUF-enrolled units require passing both Layer 1 (`TM1:` cryptographic token) and Layer 2 (3-angle optical seal CV challenge).
2. **Self-Registered Demo Manufacturers:** Manufacturers in this prototype are self-registered without external KYB/legal entity verification.
3. **Manual Delivery Confirmation:** Customers confirm parcel receipt in the UI (`Confirm Delivery`) instead of integrating external courier webhook APIs.
4. **Demo Pharmaceutical SKUs:** Seeded items in the `Pharmaceuticals` category are fictional demonstration records labeled as non-clinical placeholders.

---

## 2. Complete System Architecture

```mermaid
flowchart LR
  subgraph Client["Browser / Android PWA (React 19 + Vite 8)"]
    LP["Landing Page (src/pages/LandingPage.tsx)"]
    CP["Company Portal (src/pages/company/*)"]
    CU["Customer Portal (src/pages/customer/*)"]
    CAM["Camera (html5-qrcode) & Upload (jsQR)"]
    SYNC["useAutoSync (Focus + Visibility + 5s Poll)"]
  end

  subgraph Edge["Node Express / Vercel Serverless (server.ts | api/index.ts)"]
    MW["Helmet + RateLimit + CookieParser + CSRF + Auth Guards"]
    AUTH["/api/auth/* (authRoutes.ts)"]
    COMP["/api/company/* (companyRoutes.ts)"]
    CUST["/api/customer/* & /api/products/* (customerRoutes.ts)"]
    CR["cryptoService.ts (CSPRNG, SHA-256, AES-256-GCM, timingSafeEqual)"]
    QR["qrcode (512px Binary PNG & DataURL)"]
  end

  DB[("Neon / Cloud SQL PostgreSQL\n(Drizzle ORM + FOR UPDATE SKIP LOCKED)")]
  FB["Optional Firebase Auth (Client + Admin SDK)"]

  LP --> MW
  CP --> MW
  CU --> MW
  CAM --> CU
  SYNC --> CP
  SYNC --> CU
  MW --> AUTH
  MW --> COMP
  MW --> CUST
  COMP --> CR
  COMP --> QR
  CUST --> CR
  AUTH --> DB
  COMP --> DB
  CUST --> DB
  AUTH -.-> FB
```

### End-to-End Authentication & Verification Sequence

```mermaid
sequenceDiagram
  autonumber
  actor Co as Manufacturer (Company Portal)
  actor Cu as Customer (Customer Portal)
  participant API as Express API + cryptoService.ts
  participant DB as PostgreSQL (Drizzle ORM)

  Co->>API: POST /api/company/products/:id/units (quantity = N)
  API->>API: T = randomBytes(32), H_company = SHA256(T), Enc = AES-256-GCM(T)
  API->>DB: INSERT product_units (status = AVAILABLE)
  API-->>Co: QR Data URLs + masked SHA-256 fingerprints

  Co->>API: GET /api/company/units/:id/qr?format=png
  API->>DB: SELECT encryptedToken, IV, authTag
  API->>API: T = decryptProductTokenWithFallback(...), QRCode.toBuffer("TM1:"+T, 512px)
  API-->>Co: Binary image/png (TrustMart-QR-<serial>.png)

  Cu->>API: POST /api/customer/orders (productListingId, quantity)
  API->>DB: BEGIN -> SELECT ... FROM product_units WHERE status='AVAILABLE' FOR UPDATE SKIP LOCKED
  API->>DB: UPDATE product_units SET status='ASSIGNED'
  API->>DB: INSERT orders (PLACED) + order_items (expected_verification_hash = H_company)

  Co->>API: GET /api/company/orders/:id/shipping-labels & PATCH /status (SHIPPED)
  API->>DB: Decrypt T -> render exact pre-bound QR labels -> SET status='SHIPPED', shipped_at=NOW()

  Cu->>API: POST /api/customer/orders/:id/confirm-delivery
  API->>DB: UPDATE orders SET status='DELIVERED', delivered_at=NOW()

  Cu->>API: POST /api/customer/verify (orderItemId, qrPayload="TM1:"+T_scanned)
  API->>DB: SELECT order_items FOR UPDATE -> check ownership & DELIVERED/VERIFIED
  API->>API: H_scanned = SHA256(T_scanned) -> timingSafeEqual(H_scanned, H_company) && timingSafeEqual(H_scanned, H_customer)
  API->>DB: SET item/unit/order VERIFIED + INSERT verification_logs (SUCCESS)
  API-->>Cu: Certificate Details (TMV-*) or ALREADY_VERIFIED on rescan
```

---

## 3. Complete Project File Structure

Every file and directory in the repository is listed below with its exact role:

```text
.
├── api/
│   └── index.ts                                  # Vercel Serverless Function entry point; exports createApiApp()
├── drizzle/
│   ├── 0000_eager_thanos.sql                     # Initial PostgreSQL DDL migration (8 core tables, enums & indexes)
│   ├── 0001_trustmart_v3_puf.sql                 # TrustMart V3 Optical PUF DDL migration (5 PUF tables, enums & unit/item bindings)
│   └── meta/
│       ├── 0000_snapshot.json                    # Drizzle Kit schema snapshot
│       └── _journal.json                         # Drizzle Kit migration journal
├── public/
│   ├── apple-touch-icon.png                      # iOS/Apple PWA home-screen icon (180x180)
│   ├── favicon.ico                               # Static favicon served from public root
│   ├── icon.svg                                  # Vector TrustMart emerald shield SVG icon
│   ├── pwa-192x192.png                           # Android PWA launcher icon (192x192)
│   ├── pwa-512x512.png                           # Android PWA launcher icon (512x512)
│   ├── pwa-maskable-512x512.png                  # Android adaptive maskable launcher icon (512x512)
│   └── assets/
│       └── products/                             # 19 crisp local SVG product illustrations used across seeded catalogue
│           ├── apparel-hoodie.svg
│           ├── apparel-jeans.svg
│           ├── apparel-shirt.svg
│           ├── apparel-shoes.svg
│           ├── apparel-tshirt.svg
│           ├── cosmetics-cleanser.svg
│           ├── cosmetics-moisturizer.svg
│           ├── cosmetics-sunscreen.svg
│           ├── cosmetics-vitc-serum.svg
│           ├── electronics-charger.svg
│           ├── electronics-earbuds.svg
│           ├── electronics-powerbank.svg
│           ├── electronics-smartwatch.svg
│           ├── electronics-speaker.svg
│           ├── pharma-antiseptic.svg
│           ├── pharma-multivitamin.svg
│           ├── pharma-ors-sachets.svg
│           ├── pharma-thermometer.svg
│           └── pharma-vitc-tablets.svg
├── src/
│   ├── assets/
│   │   └── images/                               # 5 locally bundled high-res product & hero JPEG assets
│   │       ├── hero_trustmart_auth_1796226662372.jpg
│   │       ├── product_apparel_jacket_1796226665449.jpg
│   │       ├── product_cosmetics_serum_1796226663200.jpg
│   │       ├── product_electronics_earbuds_1796226663383.jpg
│   │       └── product_pharma_capsules_1796226662220.jpg
│   ├── components/
│   │   ├── NeumorphicUI.tsx                      # TrustMartLogo, StatusLabel (V1/V2 + V3 Dual-Layer badges), ProductImage, SkeletonBlock, EmptyState
│   │   ├── PWAInstallButton.tsx                  # Chrome/Android PWA install CTA + manual browser install guide modal
│   │   ├── PufCameraCapture.tsx                  # Guided live-camera / upload Optical PUF capture widget with pose alignment & recapture
│   │   └── VerificationReportCard.tsx            # Renders Layer 1 & Dual-Layer Optical PUF reports, pose breakdowns & certificate download
│   ├── contexts/
│   │   ├── AuthContext.tsx                       # Auth state (/api/auth/me), login, registerCompany, registerCustomer, logout, optional Google Auth
│   │   └── ToastContext.tsx                      # Global accessible toast queue (success / error / info)
│   ├── db/
│   │   ├── drizzle.config.ts                     # Drizzle Kit config supporting DATABASE_URL (Neon) or SQL_* (Cloud SQL)
│   │   ├── ensurePufSchema.ts                    # Idempotent non-destructive runtime schema check & V3 PUF table/column provisioner
│   │   ├── index.ts                              # pg.Pool singleton + Drizzle instance (auto-SSL for Neon/remote Postgres)
│   │   ├── schema.ts                             # 13 PostgreSQL tables, 8 enums, unique/composite indexes & Drizzle relations
│   │   └── seed.ts                               # Idempotent seeder: 2 demo accounts, 23 listings (4 categories), >=5 units each, sample orders
│   ├── hooks/
│   │   ├── useAutoSync.ts                        # Cross-portal auto-refresh hook (5s polling while visible + focus + visibilitychange)
│   │   ├── useOnlineStatus.ts                    # Tracks navigator.onLine for PWA offline awareness
│   │   └── usePWAInstall.ts                      # Captures beforeinstallprompt & detects standalone display mode
│   ├── layouts/
│   │   └── DashboardLayout.tsx                   # Neumorphic sidebar (desktop) + sticky bottom nav (mobile) + portal header
│   ├── lib/
│   │   ├── firebase-admin.ts                     # Optional server-side Firebase Admin ID token verifier (auto-disabled if unconfigured)
│   │   └── firebase.ts                           # Optional client-side Firebase Web Auth SDK (auto-disabled if unconfigured)
│   ├── pages/
│   │   ├── LandingPage.tsx                       # Public landing page with Dual-Record visual, 3-step mechanism, scope & portal links
│   │   ├── auth/
│   │   │   ├── CompanyAuthPage.tsx               # Manufacturer Sign-In / Registration (+ dev-gated demo autofill)
│   │   │   └── CustomerAuthPage.tsx              # Customer Sign-In / Registration (+ dev-gated demo autofill)
│   │   ├── company/
│   │   │   ├── CompanyOverview.tsx               # 6 live KPIs, recent orders & recent verification attempts
│   │   │   ├── ProductCatalogue.tsx              # Create/edit/filter/search manufacturer product listings
│   │   │   ├── PufEnrollmentPage.tsx             # 10-image / 5-pose Optical PUF enrollment, quality check, recapture & template commitment
│   │   │   ├── RegisterUnits.tsx                 # Mint 1–50 physical units, render QR previews, download 512px PNG labels & enroll PUF
│   │   │   ├── QRManagement.tsx                  # Search/filter units, view printable QR cards, download PNGs, PUF status & revoke units
│   │   │   ├── CompanyOrders.tsx                 # Order list, View Order/Ship Order modals, shipping label PNG downloads, Ship transition
│   │   │   ├── VerificationLogs.tsx              # Company-wide verification audit log with result filtering
│   │   │   └── CompanySettings.tsx               # Edit company name, contact name, and manufacturing description
│   │   └── customer/
│   │       ├── CustomerOverview.tsx              # Buyer KPI summary + recent orders & quick verify links
│   │       ├── ExploreProducts.tsx               # Public/buyer catalogue (23+ SKUs), search, category filter, qty selector & checkout
│   │       ├── MyOrders.tsx                      # 5-step order lifecycle stepper, Dual-Layer badges, Confirm Delivery & Verify deep links
│   │       ├── ScanVerifyPage.tsx                # Layer 1 QR scan/upload + Layer 2 randomized 3-angle Optical PUF challenge verification
│   │       ├── VerificationHistory.tsx           # Buyer QR + Optical PUF verification history & downloadable certificates
│   │       └── CustomerProfile.tsx               # Customer account profile & security overview
│   ├── server/
│   │   ├── app.ts                                # Express app factory: Helmet, CORS (FRONTEND_ORIGIN), rate limiters, ensurePufV3Schema, routers
│   │   ├── env.ts                                # Startup environment validator (DATABASE_URL vs CLOUD_SQL, SESSION_SECRET, QR_ENCRYPTION_KEY)
│   │   ├── crypto/
│   │   │   ├── cryptoService.ts                  # CORE CRYPTO MODULE: CSPRNG, SHA-256, AES-256-GCM, timingSafeEqual, QR payload codec
│   │   │   └── cryptoService.test.ts             # Node test suite for all cryptographic primitives & order lifecycle rules
│   │   ├── puf/
│   │   │   ├── pufPoseCatalog.ts                 # 5-pose angle definitions, scoring weights & quality thresholds (DEFAULT_PUF_CALIBRATION)
│   │   │   ├── pufVisionEngine.ts                # Server-side CV engine: PNG/JPEG decode, Laplacian/glare QC, ORB-BRIEF, LBP, HOG, ZNCC, reflectance
│   │   │   ├── pufTestHelpers.ts                 # Deterministic synthetic optical micro-texture generator for automated unit/E2E CV tests
│   │   │   └── pufVisionEngine.test.ts           # Unit tests covering PNG/JPEG decode, blur/glare checks, genuine vs counterfeit & pose sign
│   │   ├── middleware/
│   │   │   ├── auth.ts                           # Cookie/Bearer resolution, DB session lookup, CSRF protection, requireAuth/Company/Customer
│   │   │   └── errorHandler.ts                   # AppError, ZodError, and PostgreSQL 23505 unique-constraint error mapper
│   │   ├── routes/
│   │   │   ├── authRoutes.ts                     # /api/auth/* (company/customer register, login, firebase exchange, logout, me)
│   │   │   ├── companyRoutes.ts                  # /api/company/* (dashboard, products, unit minting, QR PNG/JSON, shipping labels, orders, logs)
│   │   │   ├── customerRoutes.ts                 # /api/products/* & /api/customer/* (catalogue, checkout, delivery, Layer 1 verify, cert)
│   │   │   ├── pufCompanyRoutes.ts               # /api/company/puf/* (poses, calibration, quality-check, seals, 10-image enroll, revoke)
│   │   │   └── pufCustomerRoutes.ts              # /api/customer/puf/* (challenge/start, challenge/submit, results, downloadable reports)
│   │   ├── services/
│   │   │   └── orderLifecycle.ts                 # Strict state transition rules (PLACED -> PROCESSING -> SHIPPED -> DELIVERED -> VERIFIED)
│   │   └── validators/
│   │       └── schemas.ts                        # Zod validation schemas for auth, product, unit, order, verification & Optical PUF payloads
│   ├── services/
│   │   └── api.ts                                # Typed fetch client (VITE_API_BASE_URL support, credentials: 'include', X-Requested-With)
│   ├── types/
│   │   └── index.ts                              # Shared TypeScript interfaces for User, ProductListing, OrderRecord, PUF seals & Dual-Layer reports
│   ├── utils/
│   │   └── fileDownload.ts                       # Binary PNG magic-byte check & certificate download helper
│   ├── App.tsx                                   # React Router v7 routes & role-enforced CompanyGuard / CustomerGuard
│   ├── index.css                                 # Tailwind CSS v4 + Neumorphic surface/shadow design tokens + @media print rules
│   └── main.tsx                                  # React 19 DOM entry point
├── tests/
│   ├── e2e.integration.test.ts                   # Live HTTP + PostgreSQL integration suite (Tests 1–15 including full Optical PUF V3 E2E)
│   └── browser.e2e.test.ts                       # Headless Chromium Playwright E2E flow verifying both portals, downloads & verification
├── .env.example                                  # Sanitized template for DATABASE_URL, SQL_*, SESSION_SECRET, QR_ENCRYPTION_KEY, CORS/API URLs
├── .gitignore                                    # Ignores node_modules, dist, .env*, .playwright-cli, coverage
├── Brain.md                                      # This complete technical knowledge base
├── DEPLOYMENT.md                                 # Step-by-step GitHub + Render Backend + Vercel Frontend + Neon PostgreSQL + Android PWA guide
├── README.md                                     # Repository overview & quick-start instructions
├── TEST_REPORT.md                                # Recorded results from unit, integration, browser E2E, Optical PUF CV, and Neon DB runs
├── docker-compose.yml                            # Optional local PostgreSQL container setup
├── favicon.ico                                   # Root favicon fallback
├── firebase-applet-config.json                   # Optional Firebase client config (safe to omit/ignore if Firebase is unused)
├── index.html                                    # HTML shell with SEO/OpenGraph metadata and theme color
├── metadata.json                                 # App metadata & capabilities manifest
├── package.json                                  # Dependencies & scripts (dev, build, start, lint, db:migrate, db:seed, test)
├── server.ts                                     # Local/Node Express + Vite middleware server + startup legacy QR key migrator
├── tsconfig.json                                 # TypeScript configuration
├── vercel.json                                   # Vercel SPA + serverless rewrite config
└── vite.config.ts                                # Vite 8 + React + Tailwind v4 + VitePWA (Workbox) + asset copier plugin
```

---

## 4. The Cryptography File (`src/server/crypto/cryptoService.ts`)

This file is the cryptographic heart of TrustMart. It relies **exclusively on Node.js built-in `node:crypto`** (zero third-party crypto dependencies) to guarantee audited primitives:

- **CSPRNG Token (`generateProductToken`)**: `crypto.randomBytes(32)` (256 bits of entropy = $2^{256}$ search space).
- **One-Way Digest (`hashProductToken`)**: Normalizes hex to lowercase UTF-8 and computes `SHA-256` (64 hex chars).
- **Constant-Time Verification (`timingSafeEqualHex`)**: Decodes both 64-hex digests into 32-byte buffers and executes `crypto.timingSafeEqual` so timing side-channels cannot leak partial hash matches.
- **Authenticated Key Custody (`encryptProductToken` / `decryptProductTokenWithFallback`)**: Encrypts raw tokens using `AES-256-GCM` with a fresh 12-byte random IV (`crypto.randomBytes(12)`) and 16-byte GCM authentication tag so manufacturers can re-print/download exact labels without storing plaintext tokens or allowing silent tampering.
- **Key Resolution (`getEncryptionKey`)**: Uses `QR_ENCRYPTION_KEY` (direct 32-byte hex if 64 hex chars, or `SHA-256(QR_ENCRYPTION_KEY)` if passphrase). In `NODE_ENV=production` without `SQL_PASSWORD`, missing `QR_ENCRYPTION_KEY` throws immediately.

### Exact Complete Source Code — `src/server/crypto/cryptoService.ts`

```typescript
import crypto from 'node:crypto';

const QR_PAYLOAD_PREFIX = 'TM1:';
const TOKEN_HEX_REGEX = /^[a-f0-9]{64}$/i;

function getEncryptionKey(): Buffer {
  const configured = process.env.QR_ENCRYPTION_KEY?.trim();
  if (configured) {
    if (/^[a-f0-9]{64}$/i.test(configured)) {
      return Buffer.from(configured, 'hex');
    }
    return crypto.createHash('sha256').update(configured, 'utf8').digest();
  }

  const sqlPassword = process.env.SQL_PASSWORD || '';
  if (process.env.NODE_ENV === 'production' && !sqlPassword) {
    throw new Error('QR_ENCRYPTION_KEY environment variable is required in production.');
  }

  // Deterministic derivation from stable database identity (never ephemeral container hostname)
  const devMaterial = `${sqlPassword}:${process.env.SQL_DB_NAME || 'trustmart'}:${process.env.SQL_USER || 'trustmart-dev'}`;
  return crypto.scryptSync(devMaterial, 'trustmart-qr-dev-salt', 32);
}

function getLegacyFallbackKeys(): Buffer[] {
  if (process.env.NODE_ENV === 'production') {
    return [];
  }
  const sqlPassword = process.env.SQL_PASSWORD || '';
  const candidates = new Set<string>([
    `${sqlPassword}:${process.env.SQL_DB_NAME || 'trustmart'}:${process.env.SQL_USER || 'trustmart-dev'}`,
    `${sqlPassword}:localhost`,
    `${sqlPassword}:`,
    `${sqlPassword}:${process.env.APPLET_ID || 'localhost'}`,
    `:localhost`,
  ]);
  return Array.from(candidates).map((material) =>
    crypto.scryptSync(material, 'trustmart-qr-dev-salt', 32)
  );
}

function decryptWithKey(
  key: Buffer,
  encryptedToken: string,
  encryptionIV: string,
  encryptionAuthTag: string
): string {
  const iv = Buffer.from(encryptionIV, 'hex');
  const authTag = Buffer.from(encryptionAuthTag, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedToken, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function generateProductToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashProductToken(tokenHex: string): string {
  return crypto.createHash('sha256').update(tokenHex.toLowerCase(), 'utf8').digest('hex');
}

export function timingSafeEqualHex(hexA: string, hexB: string): boolean {
  if (typeof hexA !== 'string' || typeof hexB !== 'string') {
    return false;
  }
  const normalizedA = hexA.trim().toLowerCase();
  const normalizedB = hexB.trim().toLowerCase();
  if (!TOKEN_HEX_REGEX.test(normalizedA) || !TOKEN_HEX_REGEX.test(normalizedB)) {
    return false;
  }
  const bufA = Buffer.from(normalizedA, 'hex');
  const bufB = Buffer.from(normalizedB, 'hex');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function encryptProductToken(tokenHex: string): {
  encryptedToken: string;
  encryptionIV: string;
  encryptionAuthTag: string;
} {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(tokenHex, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedToken: encrypted.toString('hex'),
    encryptionIV: iv.toString('hex'),
    encryptionAuthTag: authTag.toString('hex'),
  };
}

export function decryptProductToken(
  encryptedToken: string,
  encryptionIV: string,
  encryptionAuthTag: string
): string {
  return decryptWithKey(getEncryptionKey(), encryptedToken, encryptionIV, encryptionAuthTag);
}

export function decryptProductTokenWithFallback(
  encryptedToken: string,
  encryptionIV: string,
  encryptionAuthTag: string,
  expectedHash?: string
): { token: string; usedLegacyKey: boolean } {
  const primaryKey = getEncryptionKey();
  try {
    const token = decryptWithKey(primaryKey, encryptedToken, encryptionIV, encryptionAuthTag);
    return { token, usedLegacyKey: false };
  } catch (primaryErr) {
    for (const legacyKey of getLegacyFallbackKeys()) {
      try {
        const token = decryptWithKey(legacyKey, encryptedToken, encryptionIV, encryptionAuthTag);
        if (!expectedHash || hashProductToken(token) === expectedHash) {
          return { token, usedLegacyKey: true };
        }
      } catch {
        // Continue trying legacy candidates
      }
    }
    throw primaryErr;
  }
}

export function buildQrPayload(tokenHex: string): string {
  return `${QR_PAYLOAD_PREFIX}${tokenHex.toLowerCase()}`;
}

export function parseQrPayload(rawPayload: string): { valid: boolean; token?: string; reason?: string } {
  if (typeof rawPayload !== 'string') {
    return { valid: false, reason: 'Invalid QR code payload.' };
  }
  const trimmed = rawPayload.trim();
  if (!trimmed.startsWith(QR_PAYLOAD_PREFIX)) {
    return { valid: false, reason: 'Invalid QR code format. Expected a TrustMart cryptographic identity tag.' };
  }
  const token = trimmed.slice(QR_PAYLOAD_PREFIX.length).trim().toLowerCase();
  if (!TOKEN_HEX_REGEX.test(token)) {
    return { valid: false, reason: 'Malformed product cryptographic token.' };
  }
  return { valid: true, token };
}

export function maskVerificationHash(hashHex: string): string {
  if (!hashHex || hashHex.length < 16) return '••••';
  return `${hashHex.slice(0, 8)}••••••••${hashHex.slice(-8)}`;
}

export function generateVerificationReference(): string {
  return `TMV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

export function generateUnitCode(): string {
  return `TMU-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function generateOrderNumber(): string {
  return `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}
```

---

## 5. Exact Main Code Blocks That Generate, Download, Bind & Verify QR Codes

### 5.1 Block 1 — Unit Minting & Initial QR Code Generation (`src/server/routes/companyRoutes.ts`, lines 310–382)

When a manufacturer registers `1–50` physical units, the server generates a unique 256-bit token, hashes it, encrypts it with AES-256-GCM, persists the unit as `AVAILABLE`, and encodes `TM1:<token>` into a QR Data URL using the `qrcode` library (`errorCorrectionLevel: 'M'`, `margin: 4` white quiet zone):

```typescript
router.post('/products/:id/units', async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const productId = String(req.params.id);
    const input = registerUnitsSchema.parse(req.body);

    const listingRows = await db
      .select()
      .from(productListings)
      .where(and(eq(productListings.id, productId), eq(productListings.companyId, companyId)))
      .limit(1);

    if (listingRows.length === 0) {
      throw new AppError('Product listing not found or unauthorized.', 404);
    }

    const createdUnits = await db.transaction(async (tx) => {
      const inserted = [];
      for (let i = 0; i < input.quantity; i++) {
        const serialNumber =
          input.quantity === 1
            ? input.serialNumber
            : `${input.serialNumber}-${String(i + 1).padStart(3, '0')}`;

        const token = generateProductToken();
        const verificationHash = hashProductToken(token);
        const encrypted = encryptProductToken(token);
        const unitCode = generateUnitCode();

        const [unit] = await tx
          .insert(productUnits)
          .values({
            unitCode,
            productListingId: productId,
            serialNumber,
            batchNumber: input.batchNumber,
            manufacturingDate: input.manufacturingDate,
            verificationHash,
            encryptedToken: encrypted.encryptedToken,
            encryptionIV: encrypted.encryptionIV,
            encryptionAuthTag: encrypted.encryptionAuthTag,
            status: 'AVAILABLE',
          })
          .returning();

        const qrDataUrl = await QRCode.toDataURL(buildQrPayload(token), {
          width: 320,
          margin: 4,
          errorCorrectionLevel: 'M',
          color: { dark: '#111827', light: '#FFFFFF' },
        });

        inserted.push({
          id: unit.id,
          unitCode: unit.unitCode,
          productListingId: unit.productListingId,
          serialNumber: unit.serialNumber,
          batchNumber: unit.batchNumber,
          manufacturingDate: unit.manufacturingDate,
          maskedHash: maskVerificationHash(unit.verificationHash),
          status: unit.status,
          createdAt: unit.createdAt,
          qrDataUrl,
        });
      }
      return inserted;
    });

    res.status(201).json({ units: createdUnits });
  } catch (error) {
    next(error);
  }
});
```

### 5.2 Block 2 — Exact Main QR PNG Label & Preview Generator (`src/server/routes/companyRoutes.ts`, lines 430–549)

This is the **primary QR generation & download endpoint** (`GET /api/company/units/:id/qr?format=png|json`). It enforces manufacturer ownership, authenticates & decrypts the AES-256-GCM ciphertext, builds `TM1:<token>`, renders a high-resolution `512 × 512` PNG buffer (`QRCode.toBuffer`), verifies the 4-byte PNG magic signature (`0x89 0x50 0x4E 0x47`), and streams it with strict `image/png` download headers:

```typescript
router.get('/units/:id/qr', async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const unitId = String(req.params.id);
    const format = String(req.query.format || 'json');

    const rows = await db
      .select({
        id: productUnits.id,
        unitCode: productUnits.unitCode,
        serialNumber: productUnits.serialNumber,
        batchNumber: productUnits.batchNumber,
        manufacturingDate: productUnits.manufacturingDate,
        verificationHash: productUnits.verificationHash,
        encryptedToken: productUnits.encryptedToken,
        encryptionIV: productUnits.encryptionIV,
        encryptionAuthTag: productUnits.encryptionAuthTag,
        status: productUnits.status,
        createdAt: productUnits.createdAt,
        companyId: productListings.companyId,
        productName: productListings.name,
        brand: productListings.brand,
      })
      .from(productUnits)
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .where(eq(productUnits.id, unitId))
      .limit(1);

    if (rows.length === 0) {
      throw new AppError('Product unit not found.', 404);
    }

    const unit = rows[0];
    if (unit.companyId !== companyId) {
      throw new AppError('Access denied. You do not own this product unit.', 403);
    }

    let token: string;
    try {
      const result = decryptProductTokenWithFallback(
        unit.encryptedToken,
        unit.encryptionIV,
        unit.encryptionAuthTag,
        unit.verificationHash
      );
      token = result.token;

      if (result.usedLegacyKey) {
        const reEncrypted = encryptProductToken(token);
        await db
          .update(productUnits)
          .set({
            encryptedToken: reEncrypted.encryptedToken,
            encryptionIV: reEncrypted.encryptionIV,
            encryptionAuthTag: reEncrypted.encryptionAuthTag,
          })
          .where(eq(productUnits.id, unit.id));
      }
    } catch {
      throw new AppError(
        'QR label ciphertext could not be authenticated with the current encryption key. Please register a replacement unit.',
        422
      );
    }
    const payload = buildQrPayload(token);

    if (format === 'png') {
      const pngBuffer = await QRCode.toBuffer(payload, {
        type: 'png',
        width: 512,
        margin: 4,
        errorCorrectionLevel: 'M',
        color: { dark: '#111827', light: '#FFFFFF' },
      });
      if (
        pngBuffer.length < 16 ||
        pngBuffer[0] !== 0x89 ||
        pngBuffer[1] !== 0x50 ||
        pngBuffer[2] !== 0x4e ||
        pngBuffer[3] !== 0x47
      ) {
        throw new AppError('Generated QR image failed PNG binary verification.', 500);
      }
      const safeSerial = unit.serialNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Content-Length', String(pngBuffer.length));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="TrustMart-QR-${safeSerial}.png"`
      );
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).end(pngBuffer);
      return;
    }

    const qrDataUrl = await QRCode.toDataURL(payload, {
      width: 400,
      margin: 4,
      errorCorrectionLevel: 'M',
      color: { dark: '#111827', light: '#FFFFFF' },
    });

    res.json({
      unitId: unit.id,
      unitCode: unit.unitCode,
      serialNumber: unit.serialNumber,
      batchNumber: unit.batchNumber,
      manufacturingDate: unit.manufacturingDate,
      productName: unit.productName,
      brand: unit.brand,
      maskedHash: maskVerificationHash(unit.verificationHash),
      status: unit.status,
      createdAt: unit.createdAt,
      qrDataUrl,
    });
  } catch (error) {
    next(error);
  }
});
```

### 5.3 Block 3 — Order-Bound Shipping Label Generation (`src/server/routes/companyRoutes.ts`, lines 699–821)

When fulfilling an order (`View Order` / `Ship Order`), the company calls `GET /api/company/orders/:id/shipping-labels`. It decrypts the exact unit(s) allocated to that order and generates `qrDataUrl` previews (`width: 360`) alongside unit serials so the warehouse attaches the **exact allocated QR label** (and can download its `512 × 512` PNG via Block 2):

```typescript
const qrDataUrl = await QRCode.toDataURL(buildQrPayload(token), {
  width: 360,
  margin: 4,
  errorCorrectionLevel: 'M',
  color: { dark: '#111827', light: '#FFFFFF' },
});
```

### 5.4 Block 4 — Client-Side Binary PNG Downloader (`src/utils/fileDownload.ts`, lines 1–76)

Prevents corrupted/HTML downloads by checking `res.ok`, `Content-Type: image/png`, and the 8-byte PNG header (`\x89PNG\r\n\x1a\n`), and defers `URL.revokeObjectURL` by `2500ms` so mobile and desktop download managers finish writing the file:

```typescript
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function hasValidPngSignature(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PNG_SIGNATURE.length + 16) {
    return false;
  }
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      return false;
    }
  }
  return true;
}

export async function downloadQrPngLabel(unitId: string, serialNumber: string): Promise<void> {
  const safeSerial = serialNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
  const url = `/api/company/units/${encodeURIComponent(unitId)}/qr?format=png`;

  const res = await fetch(url, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'X-Requested-With': 'TrustMart-Client',
      Accept: 'image/png',
    },
  });

  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('image/png')) {
    throw new Error('Server did not return a valid PNG image response.');
  }

  const arrayBuffer = await res.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  if (!hasValidPngSignature(bytes)) {
    throw new Error('Downloaded QR payload failed PNG binary signature verification.');
  }

  const pngBlob = new Blob([bytes], { type: 'image/png' });
  triggerBlobDownload(pngBlob, `TrustMart-QR-${safeSerial}.png`);
}
```

### 5.5 Block 5 — Atomic Allocation & Constant-Time Verification (`src/server/routes/customerRoutes.ts`)

**Atomic Unit Allocation (`POST /api/customer/orders`, lines 234–298):**
```sql
SELECT id, serial_number, verification_hash
FROM product_units
WHERE product_listing_id = ${listing.id}
  AND status = 'AVAILABLE'
ORDER BY created_at ASC
FOR UPDATE SKIP LOCKED
LIMIT ${reqItem.quantity}
```
Each locked unit is marked `ASSIGNED` and its `verification_hash` (`H_company`) is copied into `order_items.expected_verification_hash` (`H_customer`).

**Cryptographic Verification (`POST /api/customer/verify`, lines 512–816):**
1. Executes `SELECT id FROM order_items WHERE id = ${input.orderItemId} FOR UPDATE` to serialize concurrent scans.
2. Checks `item.orderCustomerId === customerId` and `isOrderEligibleForVerification(item.orderStatus)` (`DELIVERED` or `VERIFIED`).
3. Parses `TM1:<64-hex>` with `parseQrPayload()`, computes `scannedHash = hashProductToken(parsedPayload.token)`, and fetches the `product_units` row.
4. Rejects unregistered tokens (`UNREGISTERED_IDENTITY`) and revoked units (`IDENTITY_REVOKED`).
5. Performs **constant-time equality check**:
   ```typescript
   const matchesCompanyHash = timingSafeEqualHex(scannedHash, item.assignedUnitHash);
   const matchesCustomerHash = timingSafeEqualHex(scannedHash, item.expectedVerificationHash);
   const matchesAssignedUnit = scannedUnit.id === item.assignedUnitId;
   ```
   Any mismatch logs a `FAILED` attempt (`PRODUCT_MISMATCH`) distinguishing wrong product vs. wrong physical unit of the same product.
6. If `item.verificationStatus === 'VERIFIED'`, returns `ALREADY_VERIFIED` with the original `TMV-*` certificate reference without inserting a duplicate `SUCCESS` log.
7. Otherwise, atomically updates `order_items.verification_status = 'VERIFIED'`, `product_units.status = 'VERIFIED'`, promotes `orders.status = 'VERIFIED'` once all sibling items are verified, and writes one `SUCCESS` log in `verification_logs`.

### 5.6 Block 6 — Browser QR Scanning & Image Decoding (`src/pages/customer/ScanVerifyPage.tsx`)

Supports 3 input paths converging on `submitQrPayload(qrPayload)`:
1. **Rear Smartphone Camera (`startScanner`, lines 142–204):** Calls `Html5Qrcode.getCameras()`, prefers rear/environment lenses (`/back|rear|environment/i` or `{ facingMode: 'environment' }`), and decodes live video frames at `10 fps`.
2. **PNG/JPG/WEBP QR Upload (`handleImageUpload`, lines 216–244):** Draws the uploaded image onto an offscreen `<canvas>` via `createImageBitmap` and runs `jsQR(imageData.data, imageData.width, imageData.height)` client-side.
3. **Manual Payload Entry (`handleManualSubmit`, lines 246–253):** Direct `TM1:<64-hex>` input for accessibility and debugging.

---

## 6. Database Schema (`src/db/schema.ts` & `src/db/index.ts`)

### Connection Layer (`src/db/index.ts`)
- Prefers `DATABASE_URL` when set (e.g., **Neon Serverless PostgreSQL** with automatic `ssl: { rejectUnauthorized: false }` for non-local hosts, `max: 5` on Vercel or `10` locally).
- Falls back to Cloud SQL environment variables (`SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`) if `DATABASE_URL` is absent.
- Migration files live in `drizzle/0000_eager_thanos.sql` and `drizzle/0001_trustmart_v3_puf.sql`, supplemented at API startup by `ensurePufV3Schema()` (`src/db/ensurePufSchema.ts`) which non-destructively guarantees V3 enums, tables, and columns exist across Cloud SQL and Neon PostgreSQL.

### All 13 Tables & 8 Enums (`src/db/schema.ts`)

| Table | Purpose | Key Columns & Constraints |
|---|---|---|
| `users` | Auth accounts | `id` (UUID PK), `name`, `email` (unique), `password_hash`, `firebase_uid` (unique, optional), `role` (`COMPANY` \| `CUSTOMER`) |
| `company_profiles` | Manufacturer details | `id` (UUID PK), `user_id` (unique FK -> `users.id` cascade), `company_name`, `company_description` |
| `product_listings` | Brand product SKUs | `id` (UUID PK), `company_id` (FK -> `company_profiles.id` cascade), `name`, `brand`, `category`, `description`, `model_number`, `manufacturing_details`, `price` (integer INR), `image_url` |
| `product_units` | Physical unit identities | `id` (UUID PK), `unit_code` (`TMU-*`, unique), `product_listing_id` (FK), `serial_number` (unique), `batch_number`, `manufacturing_date`, `verification_hash` (unique 64-hex SHA-256), `encrypted_token`, `encryption_iv`, `encryption_auth_tag`, `status` (`AVAILABLE` \| `ASSIGNED` \| `VERIFIED` \| `REVOKED`), `has_puf_seal`, `puf_seal_id`, `verified_at` |
| `orders` | Customer orders | `id` (UUID PK), `order_number` (`ORD-*`, unique), `customer_id` (FK -> `users.id`), `status` (`PLACED` \| `PROCESSING` \| `SHIPPED` \| `DELIVERED` \| `VERIFIED`), `total_amount`, `shipped_at`, `delivered_at` |
| `order_items` | Order-to-unit & PUF binding | `id` (UUID PK), `order_id` (FK -> `orders.id` cascade), `product_unit_id` (unique FK -> `product_units.id` restrict), `expected_verification_hash` (64-hex), `unit_price`, `verification_status` (`PENDING` \| `VERIFIED` \| `FAILED`), `puf_seal_id`, `puf_template_version`, `puf_template_commitment` (64-hex), `dual_layer_status`, `verified_at` |
| `verification_logs` | Layer 1 immutable audit trail | `id` (UUID PK), `order_item_id` (FK), `customer_id` (FK), `scanned_product_unit_id` (nullable FK), `result` (`SUCCESS` \| `FAILED` \| `ALREADY_VERIFIED`), `reason`, `verification_reference` (`TMV-*`, unique), `created_at` |
| `sessions` | Serverless DB sessions | `id` (UUID PK), `token_hash` (unique 64-hex SHA-256), `user_id` (FK cascade), `expires_at` |
| `puf_seals` | Enrolled optical seal master record | `id` (UUID PK), `seal_code` (`PUF-*`, unique), `manufacturer_id` (FK), `product_unit_id` (unique FK), `enrollment_status` (`PENDING` \| `ENROLLED` \| `REVOKED`), `enrollment_mode`, `template_version`, `algorithm_version`, `template_commitment` (SHA-256), `reference_image_count` (10) |
| `puf_pose_templates` | 10 multi-angle CV feature records | `id` (UUID PK), `seal_id` (FK -> `puf_seals.id` cascade), `pose_id` (`POSE_A_NORMAL`..`POSE_E_BACK_30`), `sample_index` (1..2), `target_angle_pitch`, `target_angle_yaw`, `feature_descriptors` (JSON), `reference_statistics` (JSON), `quality_metrics` (JSON), `quality_score`, `image_sha256`, `crop_preview_data_url` |
| `puf_verification_sessions` | Anti-replay 3-angle challenges | `id` (UUID PK), `session_token` (64-hex unique), `customer_id`, `order_id`, `order_item_id`, `product_unit_id`, `puf_seal_id`, `challenge_nonce`, `requested_poses` (3 poses JSON), `submitted_image_hashes`, `consumed` (`0`/`1`), `expires_at` |
| `puf_verification_results` | Layer 2 optical CV audit trail | `id` (UUID PK), `session_id`, `customer_id`, `order_item_id`, `puf_seal_id`, `digital_verification_status`, `physical_verification_status`, `overall_dual_status` (`puf_verification_outcome`), `overall_score` (`0..1000`), `per_pose_scores` (JSON), `geometry_status`, `image_quality_status`, `algorithm_version`, `decision_reason`, `verification_reference` (`TMPUF-*`, unique) |
| `puf_calibration_settings` | Company-tunable CV thresholds | `id` (UUID PK), `company_id` (FK), `weight_geometric` (`40`), `weight_texture` (`25`), `weight_structural` (`20`), `weight_reflectance` (`15`), `pass_threshold` (`680`), `inconclusive_threshold` (`520`), `min_sharpness_score` (`60`), `max_glare_ratio` (`18`) |

```mermaid
erDiagram
  users ||--o| company_profiles : "owns profile"
  users ||--o{ orders : "places"
  users ||--o{ sessions : "authenticates"
  users ||--o{ verification_logs : "triggers"
  company_profiles ||--o{ product_listings : "publishes"
  product_listings ||--o{ product_units : "registers"
  orders ||--o{ order_items : "contains"
  product_units ||--|| order_items : "allocated 1:1"
  order_items ||--o{ verification_logs : "records attempts"
  product_units ||--o{ verification_logs : "scanned unit"
```

---

## 7. Complete API Reference

| Method & Path | Auth & Role | Request Body / Query | Response / Purpose | Source File |
|---|---|---|---|---|
| `GET /api/health` | Public | — | Executes `SELECT 1`; returns `200 ok` or `503 degraded` | `src/server/app.ts` |
| `POST /api/auth/company/register` | Public | `{companyName, companyDescription?, name?, email, password}` | Creates `users` (`COMPANY`) + `company_profiles`, sets `tm_session` cookie | `src/server/routes/authRoutes.ts` |
| `POST /api/auth/customer/register` | Public | `{name, email, password}` | Creates `users` (`CUSTOMER`), sets `tm_session` cookie | `src/server/routes/authRoutes.ts` |
| `POST /api/auth/login` | Public | `{email, password, expectedRole?}` | Verifies `bcryptjs`, enforces portal role match, sets cookie | `src/server/routes/authRoutes.ts` |
| `POST /api/auth/firebase` | Bearer ID Token | `{role, companyName?, companyDescription?}` | Optional Firebase Google Sign-In session exchange | `src/server/routes/authRoutes.ts` |
| `POST /api/auth/logout` | Session | — | Deletes `sessions` row and clears `tm_session` cookie | `src/server/routes/authRoutes.ts` |
| `GET /api/auth/me` | Optional | Cookie / Bearer | Returns `{ user }` or `{ user: null }` | `src/server/routes/authRoutes.ts` |
| `GET /api/products` | Public | `?category=&q=` | Lists all catalogue SKUs with live `availableStock` counts | `src/server/routes/customerRoutes.ts` |
| `GET /api/products/:id` | Public | `:id` | Single product details + live stock (never exposes hashes/tokens) | `src/server/routes/customerRoutes.ts` |
| `GET /api/company/dashboard` | `COMPANY` | — | 6 KPI stats, recent orders, recent verification logs | `src/server/routes/companyRoutes.ts` |
| `GET /api/company/products` | `COMPANY` | — | Company's listings with registered/available/assigned/verified counts | `src/server/routes/companyRoutes.ts` |
| `POST /api/company/products` | `COMPANY` | `{name, brand, category, description, price, ...}` | Creates new product listing | `src/server/routes/companyRoutes.ts` |
| `PATCH /api/company/products/:id` | `COMPANY` | Partial product fields | Updates owned product listing | `src/server/routes/companyRoutes.ts` |
| `POST /api/company/products/:id/units` | `COMPANY` | `{serialNumber, batchNumber, manufacturingDate, quantity}` | Mints `1–50` units with CSPRNG tokens, hashes, AES-GCM & QR Data URLs | `src/server/routes/companyRoutes.ts` |
| `GET /api/company/units` | `COMPANY` | — | Lists all registered units with masked SHA-256 hashes & statuses | `src/server/routes/companyRoutes.ts` |
| `GET /api/company/units/:id/qr` | `COMPANY` | `?format=png \| json` | Streams `512 × 512` `image/png` attachment or JSON with `qrDataUrl` | `src/server/routes/companyRoutes.ts` |
| `PATCH /api/company/units/:id/revoke` | `COMPANY` | `:id` | Marks unit `REVOKED` so future scans fail with `IDENTITY_REVOKED` | `src/server/routes/companyRoutes.ts` |
| `GET /api/company/orders` | `COMPANY` | — | Lists orders containing company's units + masked expected hashes | `src/server/routes/companyRoutes.ts` |
| `GET /api/company/orders/:id/shipping-labels` | `COMPANY` | `:id` | Decrypts assigned unit tokens and returns order-bound QR previews | `src/server/routes/companyRoutes.ts` |
| `PATCH /api/company/orders/:id/status` | `COMPANY` | `{status: "PROCESSING" \| "SHIPPED"}` | Enforces `canCompanyTransitionOrder`, sets `shippedAt` when `SHIPPED` | `src/server/routes/companyRoutes.ts` |
| `GET /api/company/verifications` | `COMPANY` | `?result=` | Company verification audit trail | `src/server/routes/companyRoutes.ts` |
| `PATCH /api/company/settings` | `COMPANY` | `{companyName, companyDescription, contactName}` | Updates manufacturer profile & contact user | `src/server/routes/companyRoutes.ts` |
| `GET /api/customer/dashboard` | `CUSTOMER` | — | Buyer stats (`totalOrders`, `awaitingVerification`, `verifiedProducts`) | `src/server/routes/customerRoutes.ts` |
| `POST /api/customer/orders` | `CUSTOMER` | `{productListingId, quantity}` or `{items: [...]}` | Atomic `FOR UPDATE SKIP LOCKED` checkout & hash binding | `src/server/routes/customerRoutes.ts` |
| `GET /api/customer/orders` | `CUSTOMER` | — | Customer orders with per-unit status & masked expected hashes | `src/server/routes/customerRoutes.ts` |
| `GET /api/customer/orders/:id` | `CUSTOMER` | `:id` | Single customer order with ownership check | `src/server/routes/customerRoutes.ts` |
| `POST /api/customer/orders/:id/confirm-delivery` | `CUSTOMER` | `:id` | Transitions `SHIPPED -> DELIVERED`, persists `deliveredAt` | `src/server/routes/customerRoutes.ts` |
| `POST /api/customer/verify` | `CUSTOMER` | `{orderItemId, qrPayload}` | Constant-time verification (`SUCCESS`, `FAILED`, or `ALREADY_VERIFIED`) | `src/server/routes/customerRoutes.ts` |
| `GET /api/customer/verifications` | `CUSTOMER` | — | Customer verification history | `src/server/routes/customerRoutes.ts` |
| `GET /api/customer/verifications/:id/report` | `CUSTOMER` | `?format=download` | Downloads `.txt` certificate (`TrustMart-Certificate-TMV-*.txt`) or JSON | `src/server/routes/customerRoutes.ts` |
| `GET /api/company/puf/poses` | `COMPANY` | — | Lists the 5 guided camera poses, pitch/yaw targets & required image count (`10`) | `src/server/routes/pufCompanyRoutes.ts` |
| `GET /api/company/puf/calibration` | `COMPANY` | — | Fetches or initializes company CV matching weights and thresholds | `src/server/routes/pufCompanyRoutes.ts` |
| `PATCH /api/company/puf/calibration` | `COMPANY` | Weights + pass/inconclusive/QC thresholds | Updates company-specific PUF CV calibration parameters | `src/server/routes/pufCompanyRoutes.ts` |
| `POST /api/company/puf/quality-check` | `COMPANY` | `{poseId, imageDataUrl}` | Runs live Laplacian sharpness, glare ratio & directional pose checks prior to commit | `src/server/routes/pufCompanyRoutes.ts` |
| `GET /api/company/puf/seals` | `COMPANY` | `?unitId=&status=` | Lists enrolled/revoked optical seals belonging to the company | `src/server/routes/pufCompanyRoutes.ts` |
| `GET /api/company/puf/units/:unitId` | `COMPANY` | `:unitId` | Returns detailed seal state, template commitment, and 10 crop/template summaries | `src/server/routes/pufCompanyRoutes.ts` |
| `POST /api/company/puf/units/:unitId/enroll` | `COMPANY` | `{enrollmentMode, sealDescription, samples[10]}` | Extracts CV features from 10 images across 5 poses & binds SHA-256 `template_commitment` | `src/server/routes/pufCompanyRoutes.ts` |
| `PATCH /api/company/puf/seals/:sealId/revoke` | `COMPANY` | `:sealId` | Marks an enrolled optical seal `REVOKED` | `src/server/routes/pufCompanyRoutes.ts` |
| `POST /api/customer/puf/challenge/start` | `CUSTOMER` | `{orderItemId}` | Issues single-use 10-min session (`sessionToken`, 3 randomized poses) after Layer 1 pass | `src/server/routes/pufCustomerRoutes.ts` |
| `POST /api/customer/puf/challenge/submit` | `CUSTOMER` | `{sessionToken, captures[3]}` | Runs server-side CV matching across 3 challenge poses, checks anti-replay & persists outcome | `src/server/routes/pufCustomerRoutes.ts` |
| `GET /api/customer/puf/results` | `CUSTOMER` | — | Lists customer's optical PUF dual-layer verification history | `src/server/routes/pufCustomerRoutes.ts` |
| `GET /api/customer/puf/results/:id/report` | `CUSTOMER` | `?format=download` | Downloads `.txt` dual-layer report or JSON including per-pose CV sub-scores | `src/server/routes/pufCustomerRoutes.ts` |

---

## 8. Frontend Portals, Design System & PWA Architecture

### 8.1 Design System (`src/index.css` & `src/components/NeumorphicUI.tsx`)
- **Theme:** Tactile Neumorphism on matte cool-grey canvas (`#EAECEF`), deep slate typography (`#1A202C`), emerald trust accents (`#059669`), soft outer highlights/shadows (`neu-card`, `neu-btn`, `neu-btn-primary`, `neu-inset`, `neu-input`), and `@media print` rules (`no-print`) for clean physical label/certificate printing.
- **Typography:** `Plus Jakarta Sans` (display), `Inter` (body), `JetBrains Mono` (`font-mono-tabular` for serial numbers, order IDs, and masked hashes).

### 8.2 Company & Customer Portals
- **Routing (`src/App.tsx`):** `CompanyGuard` protects `/company/*`; `CustomerGuard` protects `/customer/*`; `DashboardLayout` provides a persistent desktop sidebar and mobile bottom navigation bar.
- **Live Cross-Portal Sync (`src/hooks/useAutoSync.ts`):** Refetches portal data every `5000ms` while `document.visibilityState === 'visible'` plus on `focus` and `visibilitychange` events—allowing Company shipments and Customer delivery/verification updates to sync across browser tabs/devices without WebSocket overhead on Vercel Serverless Functions.
- **PWA Support (`vite.config.ts`, `src/hooks/usePWAInstall.ts`, `src/components/PWAInstallButton.tsx`):**
  - Generates `manifest.webmanifest` (`display: 'standalone'`, `theme_color: '#EAECEF'`, 192px/512px/maskable icons).
  - Workbox caches static assets (`js, css, html, ico, png, svg, woff2`) while keeping all `/api/*` requests strictly `NetworkOnly` so stock, order status, and cryptographic verification never serve stale cached responses.

---

## 9. Security, Middleware & Validation

1. **Helmet & Rate Limiting (`src/server/app.ts`):**
   - `helmet` security headers (`frameguard: false` for AI Studio iframe preview compatibility).
   - `authLimiter` (`120` reqs / 15 min on `/api/auth`) and `verifyLimiter` (`100` reqs / 5 min on `/api/customer/verify`).
   - `express.json({ limit: '256kb' })`.
2. **DB-Backed `HttpOnly` Sessions (`src/server/middleware/auth.ts`):**
   - Stores `SHA-256(rawSessionToken)` in PostgreSQL `sessions` (`7`-day TTL).
   - Sets `HttpOnly; Path=/; Max-Age=604800`, automatically adding `SameSite=None; Secure; Partitioned` behind HTTPS proxies (Vercel / Cloud Run) and `SameSite=Lax` on `http://localhost`.
3. **CSRF Protection (`csrfProtection` in `src/server/middleware/auth.ts`):**
   - Checks `Origin` vs `Host` (`x-forwarded-host`) on all state-mutating verbs (`POST`, `PUT`, `PATCH`, `DELETE`) and blocks `sec-fetch-site: cross-site` unless carrying `X-Requested-With: TrustMart-Client` or `Authorization: Bearer ...`.
4. **Input Validation (`src/server/validators/schemas.ts`) & Error Normalization (`src/server/middleware/errorHandler.ts`):**
   - Strict Zod schemas enforce password length (`>= 8`), INR positive integer pricing, `YYYY-MM-DD` manufacturing dates, batch size (`1–50`), checkout quantity (`1–10`), UUID formats, and safe HTTP(S)/local asset URLs.
   - Maps `ZodError` -> `400`, `AppError` -> custom status, and PostgreSQL unique constraint `23505` -> `409`.
5. **Startup Key Migration (`server.ts:15-62`):**
   - `migrateLegacyUnitTokens()` runs on local Node server boot to upgrade any dev units encrypted with historical fallback keys to the current `QR_ENCRYPTION_KEY`.
6. **Optional Firebase (`src/lib/firebase.ts` & `src/lib/firebase-admin.ts`):**
   - Completely optional. When `firebase-applet-config.json` / `VITE_FIREBASE_*` / `FIREBASE_PROJECT_ID` are absent, Google Sign-In UI and Admin token verification disable cleanly without affecting PostgreSQL email/password authentication.

---

## 10. Seeding, Testing & Deployment Readiness

### 10.1 Database Seeding (`src/db/seed.ts` — `npm run db:seed`)
- Blocked in `NODE_ENV=production` unless `ALLOW_DEMO_SEED=true`.
- Idempotently seeds:
  - Demo Company: `company@trustmart.demo` (`Aegis Authentics Pvt Ltd`)
  - Demo Customer: `customer@trustmart.demo` (`Aarav Mehta`)
  - **23 Product Listings** across 4 categories (`Cosmetics`: 5, `Electronics`: 6, `Pharmaceuticals`: 6, `Apparel`: 6), ensuring `>= 5 AVAILABLE` physical units per product (`119+` total units).
  - **Sample Lifecycle Orders:** `VERIFIED`, `DELIVERED`, `SHIPPED`, and `PLACED` examples.

### 10.2 Test Suites (`npm test` & `tests/browser.e2e.test.ts`)
- **Cryptography & Lifecycle Unit Tests (`src/server/crypto/cryptoService.test.ts`):** 6 tests validating CSPRNG entropy & uniqueness, SHA-256 normalization, AES-256-GCM encryption/decryption & tamper detection, QR payload formatting/rejection, and order lifecycle state guards.
- **Optical PUF CV Engine Unit Tests (`src/server/puf/pufVisionEngine.test.ts`):** 4 tests validating PNG & JPEG (`jpeg-js`) decoding, Laplacian sharpness & glare rejection, deterministic SHA-256 template commitment hashing, cross-format genuine-vs-counterfeit discrimination, and directional gradient pose-tilt sign.
- **Integration Suite (`tests/e2e.integration.test.ts`):** 12 end-to-end HTTP + PostgreSQL tests covering company/customer auth, role isolation (`403`), batch unit creation, `512 × 512` PNG magic-byte & `jsQR` decode verification, atomic checkout (`FOR UPDATE SKIP LOCKED`), pre-ship/post-ship shipping label byte parity, delivery confirmation gate, genuine/wrong-unit/invalid/cross-customer/duplicate verification, `qty=3` partial & full verification, concurrent checkout race (`201` + `409`), concurrent duplicate-verify race, `>= 20` catalogue listings, and **Test 15 — Optical PUF V3** (10-image enrollment, commitment verification, blur/glare QC rejection, Layer 1 gating, 3-angle randomized challenge pass, counterfeit seal rejection, replay rejection, and dual-layer report download).
- **Browser E2E (`playwright-cli` & `tests/browser.e2e.test.ts`):** Full Chromium desktop (`1440×900`) and mobile (`390×844`) validation covering V1/V2 flows and V3 Optical PUF manufacturer 10-image enrollment + recapture + customer 3-angle verification (`DUAL LAYER VERIFICATION PASSED`), zero console/network errors, and zero horizontal overflow.

### 10.3 Deployment Architecture (Standalone Vercel + Isolated PostgreSQL)
- **Local / AI Studio Development:** `npm run dev` runs `tsx server.ts` (Express `/api/*` + Vite SPA middleware on port `3000`).
- **Standalone Vercel Full-Stack (`vercel.json` + `/api/index.ts`):**
  - `npm run build` builds the Vite React PWA into `dist/` and copies `src/assets/` into `dist/src/assets/`.
  - `vercel.json` routes `/api/(.*)` directly to the Serverless Function `/api/index.ts` (running Express + Optical PUF CV engine) and SPA routes to `/index.html`.
  - Connects to an isolated PostgreSQL instance (`DATABASE_URL` or Cloud SQL `SQL_*` with `SQL_SSL=true`) and automatically verifies V3 schema readiness via `ensurePufV3Schema()`.
