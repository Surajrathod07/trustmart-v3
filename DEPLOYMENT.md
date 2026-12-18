# TrustMart V3 — Standalone Vercel Deployment & GitHub Sync Guide (`DEPLOYMENT.md`)

TrustMart V3 runs as a **standalone Vercel full-stack deployment** (React Vite PWA in `dist/` + Express & Optical PUF CV engine via `/api/index.ts` routed by `vercel.json`), with zero Render dependencies. Your existing TrustMart V2 repository and deployment (`https://trustmart-sigma.vercel.app/`) remain untouched.

---

## 1. Syncing the Entire V3 Codebase to `Surajrathod07/trustmart-v3` (`main`)

Because this AI Studio agent container does not hold GitHub OAuth credentials or SSH keys (`terminal prompts disabled`), push using **either** the AI Studio GitHub UI or a full local Git push so **100% of source files** (not a partial diff) land on `main`:

### Option A — Reconnect GitHub Inside Google AI Studio UI
1. Click the **GitHub icon** in the Google AI Studio top bar (or open **Settings → GitHub Integration**).
2. If an older V2 repository is linked, click **Disconnect / Change Repository** so you never overwrite V2.
3. Authorize/select **`Surajrathod07/trustmart-v3`**, set branch to **`main`**, ensure all repository files are included (not only modified files), and push.
   > *If AI Studio's UI only offers modified-file diffs against a prior commit, use Option B below so the entire workspace source tree is committed cleanly.*

### Option B — Guaranteed Full-Project Push to `main` (All Source Files)
1. Click **Download / Export project as ZIP** in Google AI Studio and extract it locally.
2. Verify no local `.env` or `firebase-applet-config.json` files are staged (`.gitignore` already excludes `.env*`, `node_modules/`, `dist/`, `.playwright-cli/`, `firebase-applet-config.json`).
3. Push the **entire** extracted project directory to `main`:
   ```bash
   cd trustmart-v3
   git init
   git branch -M main
   git add -A
   git status
   git commit -m "TrustMart V3: standalone Vercel dual-layer QR + Optical PUF app"
   git remote add origin https://github.com/Surajrathod07/trustmart-v3.git
   git push -u origin main
   ```

---

## 2. Database Setup (Isolated PostgreSQL / Cloud SQL on Vercel)

> **Important:** Use an **isolated PostgreSQL database/branch** for V3 so existing V2 production data is never touched.

- **Option 1 (Recommended — `DATABASE_URL`):** Create an isolated Neon branch/database (or obtain a Cloud SQL PostgreSQL connection URI with `?sslmode=require`) and apply migrations:
  ```bash
  npm install
  DATABASE_URL="postgresql://<user>:<password>@<host>/<v3-db>?sslmode=require" npm run db:migrate
  ```
- **Option 2 (Cloud SQL Discrete Variables):** Reuse Cloud SQL with a dedicated V3 database (`SQL_DB_NAME`) where Cloud SQL public IP / authorized networks permit Vercel connections (`SQL_SSL=true`). Ensure `npm run db:migrate` runs against the new database; on first `/api/*` request, `ensurePufV3Schema()` also non-destructively guarantees all V3 Optical PUF tables/columns exist.
- *(Optional Demo Seed)*:
  ```bash
  DATABASE_URL="<your-v3-db-url>" \
  QR_ENCRYPTION_KEY="<your-64-hex-key>" \
  ALLOW_DEMO_SEED=true \
  NODE_ENV=production \
  npm run db:seed
  ```

---

## 3. Standalone Vercel Project Configuration

Create a **brand-new Vercel Project** (for example `trustmart-v3`) linked to `Surajrathod07/trustmart-v3` (`main`) on the **Hobby (Free)** tier:
- **Framework Preset:** `Vite`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **API Routing (`vercel.json`):** `/api/(.*)` automatically executes `/api/index.ts` (Express + Optical PUF CV engine + PostgreSQL).

### Mandatory Vercel Environment Variables
Add these in **Vercel Project → Settings → Environment Variables** *(generate 64-hex keys locally with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`, and **never** prefix secrets with `VITE_`)*:

| Variable | Scope | Value / Purpose |
| :--- | :--- | :--- |
| `NODE_ENV` | Production | `production` |
| `DATABASE_URL` | Server *(or use `SQL_*` below)* | Isolated PostgreSQL connection string (`?sslmode=require`) |
| `SESSION_SECRET` | Server *(Mandatory)* | Fresh 64-character hex HMAC session signing key |
| `QR_ENCRYPTION_KEY` | Server *(Mandatory)* | 64-character hex AES-256-GCM master key *(use matching seed key if seeded)* |
| `PG_POOL_MAX` | Server *(Recommended)* | `5` (tuned for Vercel Serverless concurrency) |
| `ALLOW_DEMO_SEED` | Server | `false` |

#### Cloud SQL Alternative Variables *(only if `DATABASE_URL` is omitted)*
- `SQL_HOST`, `SQL_PORT` (`5432`), `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_SSL` (`true`)

#### Firebase Auth Reuse *(Recommended to preserve Google Sign-In on Vercel)*
Because `firebase-applet-config.json` is excluded from Git, configure these **non-secret Firebase web identifiers** + `FIREBASE_PROJECT_ID` in Vercel:
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_APP_ID`
- `FIREBASE_PROJECT_ID`
*(Also add your new `<your-v3-project>.vercel.app` domain under **Firebase Console → Authentication → Settings → Authorized domains** so Google Sign-In works on the new Vercel origin.)*

---

## 4. Android Smartphone PWA Launch & Verification Checklist

1. **Health Check:** Confirm `GET https://<your-v3-project>.vercel.app/api/health` returns `200 OK` (`{"status":"ok"}`).
2. **Install PWA:** Open `https://<your-v3-project>.vercel.app` in Android Chrome, tap **Install App** (or `⋮ → Install app`), and launch **TrustMart** standalone (`display: standalone`).
3. **Auth & No-Cache Verification:** Sign in (or use Google Sign-In) and confirm `/api/*` calls use `NetworkOnly` with `Cache-Control: no-store` (zero cached auth/verification data in Workbox CacheStorage).
4. **Manufacturer 10-Image Optical PUF Enrollment:** Open **Company Portal → PUF Enrollment**, tap **Start Camera**, verify rear-camera preview, live Sharpness/Glare/Tilt readouts, **Recapture Shot**, and submit all 10 captures across 5 orientations (`ENROLLED`).
5. **Customer Dual-Layer Scan:** Fulfill an order, tap **Confirm Delivery**, open **Scan & Verify**, scan the `512 × 512` QR via rear camera (`TM1:` Layer 1), and complete the randomized **3-angle Optical PUF challenge** (`DUAL LAYER VERIFICATION PASSED`).
