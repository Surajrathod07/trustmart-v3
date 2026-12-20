-- Rollback script for 0002_trustmart_v4_auth_rbac.sql
-- Preserves all V1-V3 tables (users, company_profiles, product_listings, product_units, orders, order_items, verification_logs, puf_*).

DROP TABLE IF EXISTS "legacy_ownership_links";
DROP TABLE IF EXISTS "access_audit_events";
DROP TABLE IF EXISTS "company_invitations";
DROP TABLE IF EXISTS "company_applications";
DROP TABLE IF EXISTS "company_memberships";
DROP TABLE IF EXISTS "facilities";
DROP TABLE IF EXISTS "user_identities";

DROP INDEX IF EXISTS "sessions_active_lookup_idx";
DROP INDEX IF EXISTS "sessions_membership_idx";

ALTER TABLE "sessions" DROP COLUMN IF EXISTS "revoked_reason";
ALTER TABLE "sessions" DROP COLUMN IF EXISTS "revoked_at";
ALTER TABLE "sessions" DROP COLUMN IF EXISTS "last_seen_at";
ALTER TABLE "sessions" DROP COLUMN IF EXISTS "is_identity_only";
ALTER TABLE "sessions" DROP COLUMN IF EXISTS "membership_version";
ALTER TABLE "sessions" DROP COLUMN IF EXISTS "membership_id";
ALTER TABLE "sessions" DROP COLUMN IF EXISTS "active_facility_id";
ALTER TABLE "sessions" DROP COLUMN IF EXISTS "active_company_id";
ALTER TABLE "sessions" DROP COLUMN IF EXISTS "active_role";
ALTER TABLE "sessions" DROP COLUMN IF EXISTS "portal";

ALTER TABLE "users" DROP COLUMN IF EXISTS "last_google_auth_at";
ALTER TABLE "users" DROP COLUMN IF EXISTS "legacy_demo";
ALTER TABLE "users" DROP COLUMN IF EXISTS "email_verified_at";
ALTER TABLE "users" DROP COLUMN IF EXISTS "firebase_project_id";
ALTER TABLE "users" DROP COLUMN IF EXISTS "status";

DROP TYPE IF EXISTS "public"."legacy_link_status";
DROP TYPE IF EXISTS "public"."application_status";
DROP TYPE IF EXISTS "public"."invitation_status";
DROP TYPE IF EXISTS "public"."membership_status";
DROP TYPE IF EXISTS "public"."user_status";
DROP TYPE IF EXISTS "public"."v4_role";
