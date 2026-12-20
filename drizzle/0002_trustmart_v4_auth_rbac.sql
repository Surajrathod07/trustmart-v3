-- TrustMart V4 Task 1: Real Google Sign-In, Identities, RBAC, Invitations & Session Hardening
-- Strictly additive & non-destructive: preserves all V1-V3 users, companies, products, units, orders, logs, and PUF seals.

DO $$ BEGIN
  CREATE TYPE "public"."v4_role" AS ENUM('CP1', 'CP2', 'CP3', 'CP4', 'COMPANY_ADMIN', 'CUSTOMER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "public"."user_status" AS ENUM('ACTIVE', 'SUSPENDED', 'DISABLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "public"."membership_status" AS ENUM('PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "public"."invitation_status" AS ENUM('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "public"."application_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "public"."legacy_link_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Additive columns on users (existing rows preserved)
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "status" "user_status" DEFAULT 'ACTIVE' NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "firebase_project_id" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email_verified_at" timestamp with time zone;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "legacy_demo" integer DEFAULT 0 NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_google_auth_at" timestamp with time zone;

-- Additive columns on sessions (opaque DB-backed scope & revocation support)
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "portal" varchar(16) DEFAULT 'CUSTOMER' NOT NULL;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "active_role" "v4_role";
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "active_company_id" uuid REFERENCES "company_profiles"("id") ON DELETE set null;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "active_facility_id" uuid;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "membership_id" uuid;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "membership_version" integer;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "is_identity_only" integer DEFAULT 0 NOT NULL;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "revoked_at" timestamp with time zone;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "revoked_reason" text;

-- Invalidate pre-V4 legacy/demo sessions safely without deleting audit history
UPDATE "sessions"
SET "revoked_at" = now(),
    "revoked_reason" = 'PRE_V4_SESSION_INVALIDATED'
WHERE "active_role" IS NULL
  AND "is_identity_only" = 0
  AND "revoked_at" IS NULL;

-- Canonical identity mapping keyed uniquely by (firebase_project_id, firebase_uid)
CREATE TABLE IF NOT EXISTS "user_identities" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "firebase_project_id" text NOT NULL,
  "firebase_uid" text NOT NULL,
  "provider" varchar(64) DEFAULT 'google.com' NOT NULL,
  "email" text NOT NULL,
  "email_verified" integer DEFAULT 0 NOT NULL,
  "last_auth_time" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_identities_project_uid_unique"
  ON "user_identities" USING btree ("firebase_project_id", "firebase_uid");
CREATE INDEX IF NOT EXISTS "user_identities_user_idx"
  ON "user_identities" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "user_identities_email_idx"
  ON "user_identities" USING btree ("email");

-- Company facilities scoped to checkpoints
CREATE TABLE IF NOT EXISTS "facilities" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "company_id" uuid NOT NULL REFERENCES "company_profiles"("id") ON DELETE cascade,
  "code" varchar(32) NOT NULL,
  "name" text NOT NULL,
  "checkpoint_type" "v4_role" NOT NULL,
  "address" text DEFAULT '' NOT NULL,
  "status" "membership_status" DEFAULT 'ACTIVE' NOT NULL,
  "created_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "facilities_company_code_unique"
  ON "facilities" USING btree ("company_id", "code");
CREATE INDEX IF NOT EXISTS "facilities_company_idx"
  ON "facilities" USING btree ("company_id");

-- Role & facility memberships (multiple grants per user supported; explicit activation required)
CREATE TABLE IF NOT EXISTS "company_memberships" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "company_id" uuid NOT NULL REFERENCES "company_profiles"("id") ON DELETE cascade,
  "role" "v4_role" NOT NULL,
  "facility_id" uuid REFERENCES "facilities"("id") ON DELETE set null,
  "status" "membership_status" DEFAULT 'PENDING' NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "approved_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "approved_at" timestamp with time zone,
  "suspended_at" timestamp with time zone,
  "suspended_reason" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "company_memberships_user_idx"
  ON "company_memberships" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "company_memberships_company_role_idx"
  ON "company_memberships" USING btree ("company_id", "role", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "company_memberships_user_company_role_facility_unique"
  ON "company_memberships" USING btree (
    "user_id",
    "company_id",
    "role",
    COALESCE("facility_id", '00000000-0000-0000-0000-000000000000'::uuid)
  );

-- Pending company applications (never auto-approve first registrant as admin)
CREATE TABLE IF NOT EXISTS "company_applications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "applicant_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "company_name" text NOT NULL,
  "company_description" text DEFAULT '' NOT NULL,
  "requested_checkpoint" "v4_role" DEFAULT 'CP1' NOT NULL,
  "status" "application_status" DEFAULT 'PENDING' NOT NULL,
  "review_note" text,
  "reviewed_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "reviewed_at" timestamp with time zone,
  "linked_company_id" uuid REFERENCES "company_profiles"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "company_applications_applicant_idx"
  ON "company_applications" USING btree ("applicant_user_id");
CREATE INDEX IF NOT EXISTS "company_applications_status_idx"
  ON "company_applications" USING btree ("status");

-- Single-use expiring high-entropy invitations (digest only stored)
CREATE TABLE IF NOT EXISTS "company_invitations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "company_id" uuid NOT NULL REFERENCES "company_profiles"("id") ON DELETE cascade,
  "invited_email" text NOT NULL,
  "role" "v4_role" NOT NULL,
  "facility_id" uuid REFERENCES "facilities"("id") ON DELETE set null,
  "token_digest" varchar(64) NOT NULL,
  "status" "invitation_status" DEFAULT 'PENDING' NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_by_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE restrict,
  "accepted_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "accepted_by_firebase_uid" text,
  "accepted_at" timestamp with time zone,
  "revoked_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "revoked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "company_invitations_token_digest_unique"
  ON "company_invitations" USING btree ("token_digest");
CREATE INDEX IF NOT EXISTS "company_invitations_company_idx"
  ON "company_invitations" USING btree ("company_id", "status");
CREATE INDEX IF NOT EXISTS "company_invitations_email_idx"
  ON "company_invitations" USING btree ("invited_email", "status");

-- Append-only security & authority audit log
CREATE TABLE IF NOT EXISTS "access_audit_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "actor_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "company_id" uuid REFERENCES "company_profiles"("id") ON DELETE set null,
  "target_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "action" varchar(96) NOT NULL,
  "outcome" varchar(24) NOT NULL,
  "role" "v4_role",
  "facility_id" uuid REFERENCES "facilities"("id") ON DELETE set null,
  "metadata_json" text DEFAULT '{}' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "access_audit_company_idx"
  ON "access_audit_events" USING btree ("company_id", "created_at");
CREATE INDEX IF NOT EXISTS "access_audit_actor_idx"
  ON "access_audit_events" USING btree ("actor_user_id", "created_at");
CREATE INDEX IF NOT EXISTS "access_audit_action_idx"
  ON "access_audit_events" USING btree ("action");

-- Controlled, audited legacy ownership-linking workflow (never merges demo accounts silently)
CREATE TABLE IF NOT EXISTS "legacy_ownership_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "legacy_company_id" uuid NOT NULL REFERENCES "company_profiles"("id") ON DELETE cascade,
  "target_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "requested_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "reviewed_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "status" "legacy_link_status" DEFAULT 'PENDING' NOT NULL,
  "justification" text DEFAULT '' NOT NULL,
  "review_note" text,
  "reviewed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "legacy_ownership_links_company_idx"
  ON "legacy_ownership_links" USING btree ("legacy_company_id", "status");
CREATE INDEX IF NOT EXISTS "legacy_ownership_links_target_idx"
  ON "legacy_ownership_links" USING btree ("target_user_id");

CREATE INDEX IF NOT EXISTS "sessions_active_lookup_idx"
  ON "sessions" USING btree ("user_id", "revoked_at", "expires_at");
CREATE INDEX IF NOT EXISTS "sessions_membership_idx"
  ON "sessions" USING btree ("membership_id");
