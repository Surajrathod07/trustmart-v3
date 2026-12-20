# TrustMart V4 — Google Antigravity Handoff & Clean-Room Verification

## 1. Ready-to-Paste Local Agent Instruction

Paste the block below into Google Antigravity after extracting `TrustMart-V4.zip`:

```text
You are resuming verification of TrustMart V4 in this freshly extracted repository.
1. Inspect README.md, docs/V4_PROGRESS.md, docs/V4_ARCHITECTURE.md, docs/V4_MIGRATION.md, docs/V4_TEST_REPORT.md, and .env.example.
2. Preserve all V3 data contracts (TM1 QR payloads, SHA-256 verification_hash, AES-256-GCM escrow, and puf_* enrollment tables). Do NOT introduce demo logins, password auth, or bypasses. Do NOT touch production DATABASE_URL or deploy/publish.
3. Verify required runtime (Node v22.x) and install strictly from the active lockfile (bun.lock via `bun install --frozen-lockfile`, or `npm install` only if Bun is unavailable).
4. Validate environment variable NAMES only (never print values): confirm DATABASE_URL, TEST_DATABASE_URL (isolated Neon testing branch with a different host/db than DATABASE_URL), SESSION_SECRET, QR_ENCRYPTION_KEY, FIREBASE_PROJECT_ID, and VITE_FIREBASE_* are present in .env.
5. Run `npm run db:migrate:v4:test` against TEST_DATABASE_URL (0000 -> 0001 -> 0002 -> 0003) and confirm 10/10 V4 tables exist. Test rollback scripts (`drizzle/0003_trustmart_v4_custody_rollback.sql` and `drizzle/0002_trustmart_v4_auth_rbac_rollback.sql`) ONLY on the isolated testing branch, verifying V1-V3 row counts remain intact, then re-apply forward.
6. Run `npm run lint`, `npm test` (confirming `tests/v4.db.integration.test.ts` executes and passes — not skipped), and `npm run build`.
7. Check `dist/` has zero `.map` files and zero leaked server credentials or private CV templates, and verify `dist/sw.js` keeps `/api/` strictly NetworkOnly.
8. Execute live scenarios T01–T11 on the isolated staging database using distinct Google accounts for CUSTOMER, CP1, CP2, CP3, CP4, and COMPANY_ADMIN, including physical QR + PUF seal checks (measure 3-pose payload size against Vercel's 4.5 MB limit!).
9. Fix any issues discovered, re-run the full suite + build, and update docs/V4_TEST_REPORT.md with actual observed results and evidence. Stop before production deployment.
```

---

## 2. Verify Archive Integrity (Windows PowerShell)

```powershell
# Calculate SHA-256 checksum of TrustMart-V4.zip and compare against reported checksum
Get-FileHash -Path .\TrustMart-V4.zip -Algorithm SHA256 | Format-List

# Confirm NO real .env, .env.vercel, firebase-applet-config.json, node_modules, or dist entries exist
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path .\TrustMart-V4.zip).Path)
$bad = $zip.Entries | Where-Object {
  $_.FullName -match '(^|/)(node_modules|dist|dev-dist|\.git|\.aistudio|aistudio)(/|$)' -or
  $_.FullName -match '(^|/)\.env($|\.(?!example))' -or
  $_.FullName -match 'firebase-applet-config\.json|\.pem$|\.key$|\.zip$'
}
if ($bad) {
  Write-Host "SENSITIVE/EXCLUDED FILES FOUND:" -ForegroundColor Red
  $bad.FullName
} else {
  Write-Host "CLEAN: $($zip.Entries.Count) files verified." -ForegroundColor Green
}
$zip.Dispose()
```

---

## 3. Clean-Room Rerun Procedure (Windows PowerShell)

```powershell
Expand-Archive -Path .\TrustMart-V4.zip -DestinationPath .\trustmart-v4-clean
Set-Location .\trustmart-v4-clean
bun install --frozen-lockfile
Copy-Item .env.example .env
# Populate .env with isolated TEST_DATABASE_URL + secrets before running:
npm run lint
npm run db:migrate:v4:test
npm test
npm run build
$env:NODE_ENV = "production"
npm start
# In a second terminal:
Invoke-RestMethod -Uri "http://localhost:3000/api/health"
```
