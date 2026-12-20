# TrustMart V4 — Migration, Provider Separation & Key Rotation Guide

## 1. Environment Provider Map (Sanitized — No Credentials)

| Environment | Accessible Provider | Migration Status | Notes |
|---|---|---|---|
| **AI Studio Agent Shell** | `Cloud SQL PostgreSQL` (`SQL_*` env vars) | **Unmigrated for V4 (`0002`, `0003`)** | Do **not** run V4 migrations from agent shell against Cloud SQL. |
| **AI Studio Running Express Process (`PID 2687`)** | `DATABASE_URL` & `TEST_DATABASE_URL` both `PRESENT` (plus `SQL_*`) | Preview auth fails closed cleanly if connected DB lacks `0002`/`0003` | Secrets panel UI hides entries visually past ~11 rows. |
| **Local Google Antigravity (Isolated Test Branch)** | `TEST_DATABASE_URL` (separate Neon testing branch) | Ready to run `npm run db:migrate:v4:test` | Script enforces different host/db fingerprint from `DATABASE_URL` and `SQL_*`. |
| **Production (Vercel + Neon)** | **Not inspected / Not inferred** | **NOT touched** | Apply migrations only after backup and full staging sign-off. |

---

## 2. Safe Runtime Hardening (Task 3)

- `server.ts` startup QR re-encryption (`migrateLegacyUnitTokens`) is now **disabled by default** (`ALLOW_STARTUP_QR_REENCRYPT=true` required to opt in).
- `src/db/ensurePufSchema.ts` runtime DDL is now **disabled by default** (`ALLOW_RUNTIME_SCHEMA_DDL=true` required to opt in).
- `companyRoutes.ts` read-path legacy QR re-encryption writeback is now **disabled by default** (`ALLOW_QR_REENCRYPT_ON_READ=true` required to opt in). Fallback decryption remains enabled for reading V3 records safely.

---

## 3. Forward Migration Sequence (`0000 -> 0001 -> 0002 -> 0003`)

All migrations are **strictly additive** and never delete V1–V3 products, units, orders, verification logs, or PUF templates:

1. `drizzle/0000_eager_thanos.sql` — Base V1/V2 tables (`users`, `company_profiles`, `product_listings`, `product_units`, `orders`, `order_items`, `verification_logs`, `sessions`).
2. `drizzle/0001_trustmart_v3_puf.sql` — V3 Optical PUF tables (`puf_seals`, `puf_pose_templates`, `puf_verification_sessions`, `puf_verification_results`, `puf_calibration_settings`).
3. `drizzle/0002_trustmart_v4_auth_rbac.sql` — V4 Task 1 enums, additive columns on `users`/`sessions`, and 7 new tables (`user_identities`, `facilities`, `company_memberships`, `company_applications`, `company_invitations`, `access_audit_events`, `legacy_ownership_links`). Also marks pre-V4 sessions revoked without deleting history.
4. `drizzle/0003_trustmart_v4_custody.sql` — V4 Task 2 enums (`custody_stage`, `custody_event_type`, `seal_check_status`, `discrepancy_status`) and 3 new tables (`unit_custody_state`, `custody_handover_events`, `custody_discrepancies`).

### Execute on Isolated Testing Branch Only
```powershell
npm run db:migrate:v4:test
```

### Backup Before Any Future Staging/Production Cutover
```powershell
# Create a logical backup of schema + data before running 0002/0003
pg_dump --format=custom --no-owner --file="trustmart-pre-v4-$(Get-Date -Format 'yyyyMMdd-HHmm').dump" $env:STAGING_DATABASE_URL
```

---

## 4. Non-Destructive Rollback Procedure

On an isolated test branch (never production unless performing an approved incident recovery):

```powershell
psql $env:TEST_DATABASE_URL -f drizzle/0003_trustmart_v4_custody_rollback.sql
psql $env:TEST_DATABASE_URL -f drizzle/0002_trustmart_v4_auth_rbac_rollback.sql
```

Both rollback scripts preserve `users`, `company_profiles`, `product_listings`, `product_units`, `orders`, `order_items`, `verification_logs`, and all `puf_*` tables.

---

## 5. `QR_ENCRYPTION_KEY` Stability, Versioning & Rotation Procedure

**Do NOT rotate `QR_ENCRYPTION_KEY` unless executing this full planned procedure.** Rotating the key without re-encrypting existing rows breaks QR label regeneration for previously minted V3/V4 units (`422 Unable to decrypt QR identity`).

### Current Design
- Unit tokens (`T`) are 32-byte CSPRNG values hashed with `SHA-256` (`verification_hash` — **key-independent**, so customer QR scanning keeps working even if `QR_ENCRYPTION_KEY` is unavailable) and encrypted with `AES-256-GCM` (`encrypted_token`, `encryption_iv`, `encryption_auth_tag`).
- `decryptProductTokenWithFallback` supports primary key decryption first and development legacy fallbacks.

### Safe Future Rotation Procedure (Zero-Downtime, Not Executed)
1. Take a verified `pg_dump` backup of `product_units`.
2. Add an additive nullable `encryption_key_version varchar(16) DEFAULT 'v1'` column in a new Drizzle migration.
3. Introduce `QR_ENCRYPTION_KEY_NEXT` and `QR_ENCRYPTION_KEY_PREV` (read-only fallback) in server environment.
4. Run a dedicated one-off re-encryption script inside bounded batches that decrypts with `PREV`, verifies `SHA-256(T) === verification_hash`, re-encrypts with `NEXT`, and sets `encryption_key_version = 'v2'`.
5. Confirm zero rows remain on `v1`, promote `NEXT` -> `QR_ENCRYPTION_KEY`, remove `PREV`, and invalidate temporary opt-in flags.
