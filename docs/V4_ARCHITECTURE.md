# TrustMart V4 — Architecture & Security Specification

## 1. Layered Architecture

```
[ React 19 + Vite 8 PWA Client ]   (No secrets, no templates, NetworkOnly for /api/*)
            |
            |  Same-origin HTTPS + HttpOnly opaque cookie (tm_session)
            v
[ Express 4 API / Vercel Serverless (api/index.ts -> src/server/app.ts) ]
   ├── Middleware: helmet, strict CORS/originPolicy, CSRF check, rateLimit, errorHandler
   ├── Auth & Authority: tokenService (RS256/Admin) + sessionService + policyEngine (single source of truth)
   ├── Domain Engines:
   │     ├── src/server/crypto/cryptoService.ts     (TM1 QR tokens, SHA-256, AES-256-GCM, timingSafeEqual)
   │     ├── src/server/puf/pufVisionEngine.ts      (Server-side CV quality, ORB/LBP matching, commitments)
   │     ├── src/server/custody/custodyEngine.ts    (Authoritative CP1-CP4 transitions & SHA-256 chain)
   │     └── src/server/services/orderLifecycle.ts  (Order status transition validation)
   ├── Route Handlers: authRoutes, adminRoutes, custodyRoutes, companyRoutes, pufCompanyRoutes, customerRoutes, pufCustomerRoutes
   └── Persistence: Drizzle ORM + node-postgres (src/db/schema.ts, migrations 0000 -> 0003)
```

---

## 2. Role & Action Authorization Matrix (`src/server/auth/policyEngine.ts`)

| Action | `CP1` | `CP2` | `CP3` | `CP4` | `COMPANY_ADMIN` | `CUSTOMER` |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| `company:dashboard:read` / `orders:read` | Allow | Allow | Allow | Allow | Allow | Deny |
| `company:products:read` / `units:qr:read` | Allow | Allow | Allow | Deny | Products only | Deny |
| `cp1:products:write` / `units:mint` / `units:revoke` | Allow | Deny | Deny | Deny | **Deny (SoD)** | Deny |
| `cp1:puf:enroll` / `calibration:write` / `seals:revoke` | Allow | Deny | Deny | Deny | **Deny (SoD)** | Deny |
| `cp1:puf:quality_check` / `checkpoint:puf:poses:read` | Allow | Allow | Allow | Allow | Deny | Deny |
| `custody:read` | Allow | Allow | Allow | Assigned only | Allow | Deny |
| `custody:handover` | Allow (CP1 events) | Allow (CP2 events) | Allow (CP3 events) | Assigned only (CP4 events) | **Deny (SoD)** | Deny |
| `custody:couriers:read` | Deny | Deny | Allow | Deny | Allow | Deny |
| `custody:discrepancy:resolve` | Deny | Deny | Deny | Deny | Allow (non-reporter only) | Deny |
| `admin:facilities|invitations|memberships|applications|audit|legacy_links` | Deny | Deny | Deny | Deny | Allow | Deny |
| `customer:orders:*` / `verify:qr` / `verify:puf` | Deny | Deny | Deny | Deny | Deny | Owner only |

*SoD = Separation of Duties. `COMPANY_ADMIN` cannot mint units, enroll/revoke seals, perform handovers, or clear their own reported discrepancy.*

---

## 3. Physical Custody State Machine (`src/server/custody/custodyEngine.ts`)

```
AT_FACTORY
  ├── FACTORY_BOUND (CP1, QR ok) ──► AT_FACTORY  [syncs orders.status = PROCESSING]
  └── FACTORY_RELEASED (CP1, QR ok) ──► IN_TRANSIT_TO_INVENTORY
                                           └── INVENTORY_RECEIVED (CP2, QR ok) ──► AT_INVENTORY
                                                                                    └── INVENTORY_RELEASED (CP2, QR ok) ──► IN_TRANSIT_TO_DISPATCH
                                                                                                                             └── DISPATCH_RECEIVED (CP3, QR ok) ──► AT_DISPATCH_HUB
                                                                                                                                                                     ├── COURIER_ASSIGNED (CP3, active CP4) ──► AT_DISPATCH_HUB
                                                                                                                                                                     └── DISPATCH_RELEASED (CP3, QR ok, CP4) ──► OUT_FOR_DELIVERY  [syncs orders.status = SHIPPED]
                                                                                                                                                                                                                  ├── DELIVERY_PICKED_UP (CP4 assigned, QR ok) ──► OUT_FOR_DELIVERY
                                                                                                                                                                                                                  └── DELIVERY_HANDOVER_VERIFIED (CP4 assigned, QR ok) ──► DELIVERED_TO_CUSTOMER  [syncs orders.status = DELIVERED]

Any stage (CP1–CP4) with DISCREPANCY_FLAGGED, INVENTORY_HELD, or seal MISMATCH / TAMPERED:
  ──► DISCREPANCY_HOLD  (holdFlag = 1; creates OPEN custody_discrepancies ticket; blocks forward movement & orders.status advancement)
         └── DISCREPANCY_RESOLVED (independent COMPANY_ADMIN, reporter ≠ resolver)
                ├── CLEARED ──► AT_INVENTORY  (holdFlag = 0; original failure event remains permanently in ledger)
                └── QUARANTINED ──► DISCREPANCY_HOLD  (holdFlag = 1)
```

---

## 4. Append-Only Custody Event Schema (`custody_handover_events`)

Each row stores:
- `company_id`, `product_unit_id`, `order_id`, `order_item_id`
- `event_type`, `from_stage`, `to_stage`
- `actor_user_id`, `actor_role`, `from_facility_id`, `to_facility_id`, `assigned_courier_user_id`
- `qr_check_passed` (strictly server-verified via `parseQrPayload` + `hashProductToken` + `timingSafeEqualHex`)
- `seal_check_status`, `seal_score`, `notes`
- `prev_event_hash` (genesis = `'0'.repeat(64)`), `event_hash` (`SHA-256` canonical pipe-delimited payload), `created_at`

`verifyCustodyChain(...)` recomputes every link from genesis to head so any database row alteration or deletion is surfaced immediately as **Tampered** with the exact event index.

---

## 5. Protection Boundary (What a Copied Frontend Cannot Do)

- **Client bundle boundary:** Verified zero server secrets, zero `QR_ENCRYPTION_KEY`/`SESSION_SECRET`, zero `node:crypto` decryption logic, zero enrolled `featureDescriptors`/`referenceStatistics`, and zero source maps in `dist/`.
- **Service Worker boundary:** `dist/sw.js` sets `navigateFallbackDenylist: [/^\/api\//]` and `NetworkOnly` for all `/api/*` requests. Private API responses are never cached offline.
- **Server-only authority:** Even if someone copies the entire frontend build, they cannot sign in as an approved staff role without a verified Google ID token + active `company_memberships` row, cannot forge `TM1` QR decryption or verification passes, cannot compute optical PUF scores against hidden templates, and cannot mutate custody state or `orders.status` without passing `policyEngine` + `evaluateCustodyTransition` inside a PostgreSQL transaction.
- **No security through obscurity:** TrustMart relies on vetted libraries (`pg`, `drizzle-orm`, `zod`, `helmet`, `express-rate-limit`, `firebase-admin`, Node `crypto`) rather than JS obfuscation or custom ciphers.

---

## 6. Known Limits & Honest Boundaries

1. **Optical PUF false rejects / sensitivity:** Lighting, glare, focus blur, and camera tilt variance can reject genuine seals (`CAPTURE_QUALITY_INSUFFICIENT` / `POSE_ALIGNMENT_FAILED`). Accuracy figures must only come from controlled physical test stock—none are fabricated.
2. **Physical seal transfer risk:** A high-skill physical transfer of an intact genuine seal onto a different item cannot always be ruled out by surface imaging alone.
3. **Camera replay limitation:** Duplicate frame hash checks block identical raw image replays across poses/sessions, and fresh random 3-pose challenges raise replay difficulty, but a determined attacker re-photographing a high-resolution screen may evade basic single-frame hash checks.
4. **Incident interval vs. proof of responsibility:** A mismatch recorded at CP3 after a valid CP2 release establishes the *custody interval* (`CP2 release -> CP3 receipt`), **not** legal proof of which individual caused the tamper.
5. **Firebase Starter Tier (no service account JSON):** RS256 public-key verification enforces `aud`, `iss`, `exp`, `auth_time`, `email_verified`, and `google.com` provider, but does not invoke IAM-backed `checkRevoked` or `getUser().disabled` unless `FIREBASE_SERVICE_ACCOUNT_JSON` / `GOOGLE_APPLICATION_CREDENTIALS` is configured.
6. **Data retention:** Raw camera captures are analyzed in memory and not persisted by default; only SHA-256 hashes, extracted features (server-side), scores, and audit records are stored. Production deployments should define retention policies for `access_audit_events` and `custody_handover_events`.
