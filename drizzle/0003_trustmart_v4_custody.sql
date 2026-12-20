-- TrustMart V4 Task 2: Physical Custody Handover Ledger & Synchronized Order Processing
-- Strictly additive & non-destructive: preserves all V1-V3 & Task 1 tables and data.

DO $$ BEGIN
  CREATE TYPE "public"."custody_stage" AS ENUM(
    'AT_FACTORY',
    'IN_TRANSIT_TO_INVENTORY',
    'AT_INVENTORY',
    'DISCREPANCY_HOLD',
    'IN_TRANSIT_TO_DISPATCH',
    'AT_DISPATCH_HUB',
    'OUT_FOR_DELIVERY',
    'DELIVERED_TO_CUSTOMER'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "public"."custody_event_type" AS ENUM(
    'FACTORY_BOUND',
    'FACTORY_RELEASED',
    'INVENTORY_RECEIVED',
    'INVENTORY_HELD',
    'INVENTORY_RELEASED',
    'DISPATCH_RECEIVED',
    'COURIER_ASSIGNED',
    'DISPATCH_RELEASED',
    'DELIVERY_PICKED_UP',
    'DELIVERY_HANDOVER_VERIFIED',
    'DISCREPANCY_FLAGGED',
    'DISCREPANCY_RESOLVED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "public"."seal_check_status" AS ENUM(
    'NOT_CHECKED',
    'PASSED',
    'MISMATCH',
    'QUALITY_INSUFFICIENT',
    'TAMPERED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "public"."discrepancy_status" AS ENUM(
    'OPEN',
    'UNDER_REVIEW',
    'RESOLVED_CLEARED',
    'RESOLVED_QUARANTINED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Authoritative current physical custody snapshot per physical unit
CREATE TABLE IF NOT EXISTS "unit_custody_state" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_unit_id" uuid NOT NULL REFERENCES "product_units"("id") ON DELETE cascade,
  "company_id" uuid NOT NULL REFERENCES "company_profiles"("id") ON DELETE cascade,
  "order_id" uuid REFERENCES "orders"("id") ON DELETE set null,
  "order_item_id" uuid REFERENCES "order_items"("id") ON DELETE set null,
  "stage" "custody_stage" DEFAULT 'AT_FACTORY' NOT NULL,
  "current_facility_id" uuid REFERENCES "facilities"("id") ON DELETE set null,
  "assigned_courier_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "last_seal_check_status" "seal_check_status" DEFAULT 'NOT_CHECKED' NOT NULL,
  "last_event_id" uuid,
  "last_event_hash" varchar(64),
  "hold_flag" integer DEFAULT 0 NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "unit_custody_state_unit_unique"
  ON "unit_custody_state" USING btree ("product_unit_id");
CREATE INDEX IF NOT EXISTS "unit_custody_state_company_stage_idx"
  ON "unit_custody_state" USING btree ("company_id", "stage");
CREATE INDEX IF NOT EXISTS "unit_custody_state_courier_idx"
  ON "unit_custody_state" USING btree ("assigned_courier_user_id");
CREATE INDEX IF NOT EXISTS "unit_custody_state_order_idx"
  ON "unit_custody_state" USING btree ("order_id");

-- Append-only SHA-256 hash-chained custody handover ledger
CREATE TABLE IF NOT EXISTS "custody_handover_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "company_id" uuid NOT NULL REFERENCES "company_profiles"("id") ON DELETE cascade,
  "product_unit_id" uuid NOT NULL REFERENCES "product_units"("id") ON DELETE cascade,
  "order_id" uuid REFERENCES "orders"("id") ON DELETE set null,
  "order_item_id" uuid REFERENCES "order_items"("id") ON DELETE set null,
  "event_type" "custody_event_type" NOT NULL,
  "from_stage" "custody_stage",
  "to_stage" "custody_stage" NOT NULL,
  "actor_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE restrict,
  "actor_role" "v4_role" NOT NULL,
  "from_facility_id" uuid REFERENCES "facilities"("id") ON DELETE set null,
  "to_facility_id" uuid REFERENCES "facilities"("id") ON DELETE set null,
  "assigned_courier_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "qr_check_passed" integer DEFAULT 0 NOT NULL,
  "seal_check_status" "seal_check_status" DEFAULT 'NOT_CHECKED' NOT NULL,
  "seal_score" integer,
  "notes" text DEFAULT '' NOT NULL,
  "prev_event_hash" varchar(64) NOT NULL,
  "event_hash" varchar(64) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "custody_handover_events_hash_unique"
  ON "custody_handover_events" USING btree ("event_hash");
CREATE INDEX IF NOT EXISTS "custody_handover_events_unit_idx"
  ON "custody_handover_events" USING btree ("product_unit_id", "created_at");
CREATE INDEX IF NOT EXISTS "custody_handover_events_company_idx"
  ON "custody_handover_events" USING btree ("company_id", "created_at");
CREATE INDEX IF NOT EXISTS "custody_handover_events_order_idx"
  ON "custody_handover_events" USING btree ("order_id");

-- Discrepancy hold incidents enforcing separation of duties (reporter != resolver)
CREATE TABLE IF NOT EXISTS "custody_discrepancies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "company_id" uuid NOT NULL REFERENCES "company_profiles"("id") ON DELETE cascade,
  "product_unit_id" uuid NOT NULL REFERENCES "product_units"("id") ON DELETE cascade,
  "order_id" uuid REFERENCES "orders"("id") ON DELETE set null,
  "trigger_event_id" uuid REFERENCES "custody_handover_events"("id") ON DELETE set null,
  "reported_by_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE restrict,
  "reported_by_role" "v4_role" NOT NULL,
  "severity" varchar(16) DEFAULT 'HIGH' NOT NULL,
  "reason" text NOT NULL,
  "status" "discrepancy_status" DEFAULT 'OPEN' NOT NULL,
  "resolved_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "resolution_note" text,
  "resolved_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "custody_discrepancies_company_status_idx"
  ON "custody_discrepancies" USING btree ("company_id", "status");
CREATE INDEX IF NOT EXISTS "custody_discrepancies_unit_idx"
  ON "custody_discrepancies" USING btree ("product_unit_id");
