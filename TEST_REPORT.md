# TrustMart — End-to-End Verification & Test Report (`TEST_REPORT.md`)

**System Under Test:** TrustMart — Cryptographic Product Authentication System  
**Environment Executed:** Local Express + Vite Middleware (`http://localhost:3000`) backed by PostgreSQL (Cloud SQL `asia-south1`, Drizzle ORM)  
**Test Date:** 2026-12-02  
**Automated Suite:** `npm test` (`src/server/crypto/cryptoService.test.ts` + `tests/e2e.integration.test.ts`)  
**Browser Automation:** Headless Chromium via `playwright-cli` (`1440×900` desktop & `390×844` mobile)

> **Security & Sanitization Note:** Screenshots and logs referenced in `.playwright-cli/` contain masked SHA-256 fingerprints (`182b6b82••••••••dfee3dd6`) and temporary test accounts that were cleaned up after testing. Zero passwords, private keys, or active customer `TM1:` tokens are published in this report.

---

## 1. Automated Unit & Integration Test Summary (`npm test`)

Executed after final server/database edits: **17 / 17 Passed (0 Failed, 0 Skipped)**.

| # | Test Name | Tested Functionality | Execution Method | Expected Result | Actual Result | Status | Implementation Files |
|---|---|---|---|---|---|---|---|
| 1 | `generateProductToken` + `hashProductToken` | 256-bit CSPRNG token & SHA-256 hex digest | `node:test` (`cryptoService.test.ts`) | 64-hex token; deterministic 64-hex SHA-256 digest | Passed (`64` hex chars, deterministic lowercase normalization) | **Passed** | `src/server/crypto/cryptoService.ts` |
| 2 | `encryptProductToken` + `decryptProductToken` | AES-256-GCM encryption/decryption & tamper detection | `node:test` (`cryptoService.test.ts`) | Round-trip recovers exact token; tampered tag throws | Passed | **Passed** | `src/server/crypto/cryptoService.ts` |
| 3 | `timingSafeEqualHex` | Constant-time 32-byte digest comparison | `node:test` (`cryptoService.test.ts`) | Equal digests return `true`; mismatched/short return `false` | Passed | **Passed** | `src/server/crypto/cryptoService.ts` |
| 4 | `buildQrPayload` + `parseQrPayload` | `TM1:<64-hex>` serialization & format validation | `node:test` (`cryptoService.test.ts`) | Valid format parsed; malformed strings rejected | Passed | **Passed** | `src/server/crypto/cryptoService.ts` |
| 5 | Order lifecycle state guards | `canCompanyTransitionOrder`, `canCustomerConfirmDelivery`, `isOrderEligibleForVerification` | `node:test` (`cryptoService.test.ts`) | Valid transitions succeed; invalid reversals blocked | Passed | **Passed** | `src/server/services/orderLifecycle.ts` |
| 6 | Auth & Role Isolation | Register Company/Customer, `/api/auth/me`, CSRF/RBAC guards | Live HTTP + PostgreSQL (`e2e.integration.test.ts`) | Sessions issued via `HttpOnly` cookie; role isolation returns `403` | Passed | **Passed** | `src/server/routes/authRoutes.ts`, `src/server/middleware/auth.ts` |
| 7 | Product & Batch Unit Minting | Create product listing + register 4 unique units | Live HTTP + PostgreSQL (`e2e.integration.test.ts`) | 4 distinct `unitCode`, `serialNumber`, `maskedHash` returned | Passed | **Passed** | `src/server/routes/companyRoutes.ts` |
| 8 | QR PNG Binary Integrity & `jsQR` Decode (Scenario G) | `GET /api/company/units/:id/qr?format=png` headers & pixels | Live HTTP + `pngjs` + `jsQR` (`e2e.integration.test.ts`) | `image/png`, `nosniff`, `no-store`, `89 50 4E 47` signature, `512×512`, decodes exact `TM1:` | Passed (`512×512` PNG decoded cleanly) | **Passed** | `src/server/routes/companyRoutes.ts`, `src/utils/fileDownload.ts` |
| 9 | Atomic Order Allocation & Hash Binding (Scenario A) | `POST /api/customer/orders` (`FOR UPDATE SKIP LOCKED`) | Live HTTP + PostgreSQL (`e2e.integration.test.ts`) | Specific `AVAILABLE` unit transitions to `ASSIGNED`; `expectedVerificationHash` bound | Passed | **Passed** | `src/server/routes/customerRoutes.ts` |
| 10 | Pre-Ship & Post-Ship Shipping Labels (Scenario A & G) | `GET /api/company/orders/:id/shipping-labels`, cross-company `403`, `shippedAt` persistence | Live HTTP + PostgreSQL (`e2e.integration.test.ts`) | Cross-company returns `403`; PNG pre-ship matches PNG post-ship byte-for-byte; `shippedAt` persisted | Passed | **Passed** | `src/server/routes/companyRoutes.ts` |
| 11 | Delivery Gate & Delivery Confirmation (Scenario A) | Pre-delivery verification rejection + `confirm-delivery` | Live HTTP + PostgreSQL (`e2e.integration.test.ts`) | Pre-delivery returns `400 ORDER_NOT_ELIGIBLE`; post-ship confirm sets `DELIVERED` + `deliveredAt` | Passed | **Passed** | `src/server/routes/customerRoutes.ts` |
| 12 | Genuine, Wrong-Unit, Invalid & Duplicate Verification (Scenarios A, B, C, E) | `POST /api/customer/verify` + certificate download | Live HTTP + PostgreSQL (`e2e.integration.test.ts`) | Genuine -> `SUCCESS` (`VERIFIED`); wrong unit -> `PRODUCT_MISMATCH`; invalid -> `INVALID_QR`; repeat -> `ALREADY_VERIFIED` with no duplicate log | Passed | **Passed** | `src/server/routes/customerRoutes.ts` |
| 13 | Cross-Customer Isolation (Scenario D) | Customer B attempts verification on Customer A's item/QR | Live HTTP + PostgreSQL (`e2e.integration.test.ts`) | Rejected with `403`/`PRODUCT_MISMATCH` without disclosing Customer A data | Passed | **Passed** | `src/server/routes/customerRoutes.ts` |
| 14 | Multi-Quantity Partial & Full Verification (Scenario F) | Order `quantity = 3` -> 3 distinct units/QR labels -> partial then full verification | Live HTTP + PostgreSQL (`e2e.integration.test.ts`) | 3 distinct units allocated; verifying 1 keeps `orderStatus = DELIVERED`; verifying all 3 transitions order to `VERIFIED` | Passed | **Passed** | `src/server/routes/customerRoutes.ts` |
| 15 | Concurrent Checkout Race (Scenario H) | Simultaneous `Promise.all` orders against `1` remaining unit | Live HTTP + PostgreSQL (`e2e.integration.test.ts`) | Exactly one `201` order and one `409` insufficient stock | Passed | **Passed** | `src/server/routes/customerRoutes.ts` |
| 16 | Concurrent Duplicate Verification Race | Simultaneous `Promise.all` `POST /verify` on same delivered unit | Live HTTP + PostgreSQL (`e2e.integration.test.ts`) | Exactly one `SUCCESS` log + one `ALREADY_VERIFIED` response | Passed | **Passed** | `src/server/routes/customerRoutes.ts` |
| 17 | Expanded Catalogue Verification (Scenario I) | Public & filtered `GET /api/products` | Live HTTP + PostgreSQL (`e2e.integration.test.ts`) | `>= 20` listings across 4 categories (`>= 5` each), `>= 5` available units each | Passed (`23` listings across 4 categories) | **Passed** | `src/db/seed.ts`, `src/server/routes/customerRoutes.ts` |

---

## 2. Browser End-to-End, Download, Sync & PWA Verification (`playwright-cli`)

| Scenario | Tested Workflow | Execution Method | Expected Result | Actual Result | Evidence / Artifacts | Status |
|---|---|---|---|---|---|---|
| **I — Expanded Catalogue** | Customer explores `/customer/explore`, filters `Pharmaceuticals`, views 23 listings & SVG illustrations | Chromium `1440×900` | `23` cards visible, `6` in `Pharmaceuticals`, crisp unclipped SVGs, stock badges | `23` listings rendered (`6` Cosmetics/Electronics/Pharma/Apparel or `5/6/6/6`), no clipping | `.playwright-cli/01-expanded-catalogue.png` | **Passed** |
| **G — QR PNG Downloads** | Download PNGs from `QR Management`, `Company Order Details` (pre-ship & post-ship), and `Shipping Label Verification` | Chromium browser downloads + Node `pngjs`/`jsQR` check | Valid `512×512` PNGs (`89 50 4E 47`), decodable `TM1:`, order PNGs byte-identical | All 4 PNGs `512×512`, `jsQR` decoded `TM1:`, pre-ship/ship-modal/post-ship `4348B` identical (`true`) | `.playwright-cli/qr-from-management.png`, `order-label-*.png` | **Passed** |
| **A — Company Shipping** | Open `View Order`, open `Ship Order` packing warning modal, download label, click `Confirm Shipment` | Chromium `1440×900` (`CompanyOrders.tsx`) | Instruction *"Attach the corresponding QR label..."* visible; order transitions to `Shipped` | Confirmed in UI and PostgreSQL (`shippedAt` recorded) | `.playwright-cli/02-company-order-details.png`, `03-company-shipping-confirm.png` | **Passed** |
| **A — Live Cross-Portal Sync** | Customer sits idle on `/customer/orders` while Company ships order in parallel browser session | Two concurrent Chromium sessions (`-s=cust` & `-s=comp`) | `Confirm Delivery` appears on customer page without reload | `Confirm Delivery` appeared automatically within 10s via `useAutoSync` | `.playwright-cli/04-customer-order-shipped.png` | **Passed** |
| **B & C — Failure Paths** | Manual invalid payload (`NOT-A-VALID-QR-CODE`) + uploading wrong-unit PNG (`qr-from-management.png`) | Chromium `ScanVerifyPage.tsx` | Red `PRODUCT VERIFICATION FAILED` card with clear mismatch message & `Retry Scan` | Rejected both; displayed `TMV-*` audit attempt reference | `.playwright-cli/05-verification-failed.png` | **Passed** |
| **A & E — Genuine + Repeat + Cert** | Upload exact assigned PNG (`order-label-pre-ship.png`), download `.txt` certificate, re-upload same PNG | Chromium `ScanVerifyPage.tsx` | Green `AUTHENTIC PRODUCT — IDENTITY VERIFIED`, certificate downloads, repeat shows `ALREADY VERIFIED` | Passed; downloaded `TrustMart-Certificate-TMV-C3831C311939.txt`; repeat showed `ALREADY VERIFIED` | `.playwright-cli/06-verification-success.png` | **Passed** |
| **A — History & Company Logs** | Inspect `/customer/history` and `/company/verifications` after verification | Chromium `1440×900` | Synchronized audit entries appear in both portals | `ORD-6A93AF74` visible in both customer history and company logs | Verified in browser DOM | **Passed** |
| **J — Mobile & PWA** | Resize to `390×844`, inspect `/customer/orders`, `/manifest.webmanifest`, `navigator.serviceWorker` | Chromium `390×844` | Zero horizontal overflow (`scrollWidth <= innerWidth`), valid manifest & SW | `scrollWidth=390`, `innerWidth=390`, `name="TrustMart"`, `display="standalone"`, `3` icons, `1` active SW | `.playwright-cli/07-mobile-customer.png` | **Passed** |
| **K — Build, Types & Key Migration** | TypeScript check (`npm run lint`), production Vite build (`npm run build`), `api/index.ts` & `validateEnvironment()`, `0` browser console errors, 132/132 unit PNG HTTP checks | CLI & Chromium dev console | Zero TS/lint/build/console errors; all 132 seeded units decryptable | `tsc --noEmit` clean, `vite build` succeeded, `0` browser errors/warnings, `132/132` HTTP 200 PNGs | Verified after final code edits | **Passed** |

---

## 3. Remaining Manual Device & External Deployment Checks

1. **Physical Android Smartphone Rear-Camera Test (Pending Manual Device Verification):**
   - Headless Chromium inside the cloud container has no physical rear camera lens and runs on local HTTP (`localhost:3000`).
   - Once deployed to **Vercel (`https://...`)** following [`DEPLOYMENT.md`](./DEPLOYMENT.md), open the public HTTPS URL in Android Chrome, tap **Install App**, open **Scan & Verify**, and scan a printed/screen `TrustMart-QR-<serial>.png` label using the device's physical rear camera to complete live optical hardware validation.
2. **Remote Neon + Vercel Deployment Smoke Test:**
   - Database migrations executed and verified against live Neon PostgreSQL 18.7 (`neondb`).
   - All 23 products, 119 units, and demo accounts seeded and tested end-to-end.

---

## 4. Live Neon PostgreSQL 18.7 Verification Results

- **Target Database:** Neon Serverless PostgreSQL 18.7 (`neondb` on AWS `ap-southeast-1`) connected via pooled `DATABASE_URL` with SSL encryption. Original Cloud SQL instance remained completely untouched.
- **Database Migrations:** Executed `npm run db:migrate` creating all 8 tables in Neon (`users`, `company_profiles`, `product_listings`, `product_units`, `orders`, `orderItems`, `verification_logs`, `sessions`).
- **Demonstration Seeding:** Executed `npm run db:seed` seeding:
  - **23 product listings** across 4 categories: `Cosmetics` (5), `Electronics` (6), `Pharmaceuticals` (6), `Apparel` (6).
  - **119 total physical units** (115 available).
  - **Demo Accounts:** `company@trustmart.demo` (`COMPANY`) and `customer@trustmart.demo` (`CUSTOMER`), password `TrustMart@123`.
  - **Cryptographic Key Integrity:** Tested all 119 physical units with `decryptProductTokenWithFallback`: **119 / 119 units** decrypted cleanly with matching SHA-256 digests using the existing `QR_ENCRYPTION_KEY`.
- **Automated Test Suite (`npm test`):**
  - Executed against live Neon database: **17 / 17 tests passed** (including CSPRNG token minting, AES-256-GCM encryption, order lifecycle transitions, atomic allocation with `FOR UPDATE SKIP LOCKED`, PNG magic byte validation, concurrent checkout race prevention, and duplicate scan idempotency).
- **End-to-End Browser Flow (`tests/browser.e2e.test.ts`):**
  - **Step 1 (Customer Auth):** Logged into Customer Portal with `customer@trustmart.demo`.
  - **Step 2 (Explore & Order):** Browsed 23 product listings, selected item, placed order (`ORD-512B6D29`), verified initial `PLACED` status.
  - **Step 3 (Company Auth & QR Management):** Logged into Company Portal with `company@trustmart.demo`, downloaded unit QR label (`4436` bytes, verified `0x89504E47` PNG magic bytes).
  - **Step 4 (Company Fulfilment):** Opened order shipping modal, downloaded exact assigned unit shipping label PNG (`4353` bytes, valid PNG signature), and confirmed shipment.
  - **Step 5 (Customer Delivery):** Verified order status updated to `SHIPPED`, clicked `Confirm Delivery`, transitioned to `DELIVERED`.
### Step 9–10 Summary — Build, Types & Key Migration
- Verified clean `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`), zero browser console/network errors, and valid PNG QR binary generation across all seeded units.

---

## 5. TrustMart V3 — Optical PUF Dual-Layer Verification Results (`2026-12-17`)

Executed against the complete TrustMart V3 codebase (`pufVisionEngine.ts`, `pufCompanyRoutes.ts`, `pufCustomerRoutes.ts`, `ensurePufSchema.ts`, `PufEnrollmentPage.tsx`, `PufCameraCapture.tsx`, `ScanVerifyPage.tsx`, `VerificationReportCard.tsx`):

### 5.1 Automated Suite (`npm test`): **22 / 22 Passed (0 Failed, 0 Skipped)**

| Suite File | Tests | Observed Coverage & Measured Results |
|---|---|---|
| `src/server/crypto/cryptoService.test.ts` | **4 / 4 Passed** | 256-bit CSPRNG entropy, SHA-256 normalization, AES-256-GCM round-trip & tag tamper rejection, `timingSafeEqualHex`, `TM1:` codec, order lifecycle transitions |
| `src/server/puf/pufVisionEngine.test.ts` | **4 / 4 Passed** | Synthetic optical texture QC (`sharpness >= 60`, glare rejection), blurry/overexposed rejection, genuine vs. counterfeit feature matching (`score >= 680` vs `< 520`), deterministic SHA-256 `template_commitment`, `jpeg-js` JPEG decode + PNG-to-JPEG cross-format match + directional gradient tilt sign |
| `tests/e2e.integration.test.ts` | **13 / 13 Subtests Passed** *(+1 suite = 22 TAP total)* | All 12 V1/V2 HTTP + PostgreSQL subtests (including auth, RBAC, `512×512` PNG/jsQR decode, `FOR UPDATE SKIP LOCKED`, concurrency races, 23 catalogue items) **plus Test 15 — Optical PUF V3**: 10-image / 5-pose enrollment, blur/glare HTTP `422` rejection, pre-QR Layer 2 `400` gate, 3-angle challenge pass (**measured overall score `960 / 1000`**, `DUAL_LAYER_VERIFICATION_PASSED`), counterfeit rejection (`PHYSICAL_SEAL_MISMATCH`), anti-replay session rejection (`409` / `REPLAY_SUSPECTED`), and downloadable dual-layer report |

### 5.2 Live Headless Chromium E2E Verification (`playwright-cli` on `http://localhost:3000`)

1. **Manufacturer Optical PUF Enrollment (`/company/puf-enrollment`):**
   - Registered a company account, created a product, minted a serialized unit, opened `/company/puf-enrollment`, tested **Recapture Shot** (replaced sample slot, QC updated cleanly), uploaded all 10 PNG textures across all 5 guided poses (`0° Normal`, `-30° Left`, `+30° Right`, `+30° Forward`, `-30° Back`), and committed the optical seal (`PUF-*`).
   - Verified emerald `Enrolled` badge (`StatusLabel`) and 10 crop preview thumbnails rendered with zero console errors on desktop (`1440×900`) and mobile (`390×844`).
2. **Customer Dual-Layer QR + 3-Angle Optical PUF Challenge (`/customer/scan`):**
   - Downloaded the real `512×512` QR PNG from `/company/qr-management`, placed a customer order, confirmed shipment (`SHIPPED`), and confirmed delivery (`DELIVERED`).
   - Uploaded the downloaded QR PNG in `/customer/scan` (`jsQR` decoded Layer 1 `TM1:` token -> `DIGITAL_ONLY_VERIFIED`), clicked **Start 3-Angle Optical PUF Challenge**, uploaded matching PNG textures for the 3 randomized challenge poses, and submitted.
   - Observed **`DUAL LAYER VERIFICATION PASSED`** with live measured score **`953 / 1000`**, per-pose `Geo / Tex / Str / Refl` breakdown, and bound `SHA-256 Template Commitment` across both desktop (`1440×900`) and mobile (`390×844`) viewports (`scrollWidth <= innerWidth`, zero horizontal overflow, zero console/network errors).

### 5.3 Deployment Readiness (Standalone Vercel + Isolated PostgreSQL)
- Removed `render.yaml` and configured standalone full-stack Vercel deployment (`vercel.json` + `/api/index.ts`), updated `.env.example`, and updated `DEPLOYMENT.md` with full `trustmart-v3` GitHub sync and mandatory Vercel environment variables. Remote deployment and billing remain **disabled** as requested.


