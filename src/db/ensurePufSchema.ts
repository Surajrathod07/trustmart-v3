import { pool } from './index.ts';

declare global {
  var _trustmartPufSchemaReady: Promise<void> | undefined;
}

async function runIdempotentV3SchemaCheck(): Promise<void> {
  // Fast read-only probe first so databases already migrated via Drizzle/RPC skip DDL entirely
  const probe = await pool.query(`
    SELECT
      (SELECT count(*)::int FROM information_schema.columns
       WHERE table_name = 'product_units' AND column_name IN ('has_puf_seal', 'puf_seal_id')) AS unit_cols,
      (SELECT count(*)::int FROM information_schema.columns
       WHERE table_name = 'order_items' AND column_name IN ('puf_seal_id', 'puf_template_commitment', 'dual_layer_status')) AS item_cols,
      (SELECT count(*)::int FROM information_schema.columns
       WHERE table_name = 'puf_pose_templates' AND column_name IN ('sample_index', 'quality_score', 'image_sha256')) AS tpl_cols,
      (SELECT count(*)::int FROM information_schema.columns
       WHERE table_name = 'puf_seals' AND column_name = 'reference_image_count') AS seal_cols,
      (SELECT count(*)::int FROM information_schema.columns
       WHERE table_name = 'puf_verification_sessions' AND column_name = 'submitted_image_hashes') AS sess_cols
  `);

  const row = probe.rows[0] as {
    unit_cols: number;
    item_cols: number;
    tpl_cols: number;
    seal_cols: number;
    sess_cols: number;
  };

  if (
    row.unit_cols === 2 &&
    row.item_cols === 3 &&
    row.tpl_cols === 3 &&
    row.seal_cols === 1 &&
    row.sess_cols === 1
  ) {
    return;
  }

  // Never execute implicit DDL writes during normal request handling unless explicitly opted in.
  if (process.env.ALLOW_RUNTIME_SCHEMA_DDL !== 'true') {
    console.warn(
      '[TrustMart Schema] Missing V3 PUF schema columns. Run drizzle migrations explicitly or set ALLOW_RUNTIME_SCHEMA_DDL=true for disposable dev databases.'
    );
    return;
  }

  // Non-destructive, additive-only V3 Optical PUF migration for opted-in dev Postgres / Neon instances
  await pool.query(`
    DO $$ BEGIN
      CREATE TYPE "public"."puf_enrollment_status" AS ENUM('PENDING', 'ENROLLED', 'REVOKED');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    DO $$ BEGIN
      CREATE TYPE "public"."puf_pose_id" AS ENUM('POSE_A_NORMAL', 'POSE_B_LEFT_30', 'POSE_C_RIGHT_30', 'POSE_D_FWD_30', 'POSE_E_BACK_30');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    DO $$ BEGIN
      CREATE TYPE "public"."puf_verification_outcome" AS ENUM(
        'DUAL_LAYER_VERIFICATION_PASSED',
        'DIGITAL_ONLY_VERIFIED',
        'PHYSICAL_SEAL_MISMATCH',
        'CAPTURE_QUALITY_INSUFFICIENT',
        'POSE_ALIGNMENT_FAILED',
        'CHALLENGE_EXPIRED',
        'REPLAY_SUSPECTED',
        'SEAL_NOT_ENROLLED',
        'MATCH_UNCALIBRATED',
        'VERIFICATION_UNAVAILABLE',
        'DIGITAL_IDENTITY_FAILED'
      );
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    CREATE TABLE IF NOT EXISTS "puf_calibration_settings" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "company_id" uuid NOT NULL REFERENCES "company_profiles"("id") ON DELETE cascade,
      "calibration_name" varchar(64) DEFAULT 'Default Prototype Calibration' NOT NULL,
      "weight_geometric" integer DEFAULT 40 NOT NULL,
      "weight_texture" integer DEFAULT 25 NOT NULL,
      "weight_structural" integer DEFAULT 20 NOT NULL,
      "weight_reflectance" integer DEFAULT 15 NOT NULL,
      "pass_threshold" integer DEFAULT 680 NOT NULL,
      "inconclusive_threshold" integer DEFAULT 520 NOT NULL,
      "min_sharpness_score" integer DEFAULT 60 NOT NULL,
      "max_glare_ratio" integer DEFAULT 18 NOT NULL,
      "is_default" integer DEFAULT 1 NOT NULL,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "puf_seals" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "seal_code" varchar(48) NOT NULL,
      "manufacturer_id" uuid NOT NULL REFERENCES "company_profiles"("id") ON DELETE cascade,
      "product_unit_id" uuid NOT NULL REFERENCES "product_units"("id") ON DELETE cascade,
      "enrollment_status" "puf_enrollment_status" DEFAULT 'PENDING' NOT NULL,
      "enrollment_mode" varchar(32) DEFAULT 'LIVE_CAMERA' NOT NULL,
      "template_version" varchar(24) DEFAULT 'v1.0' NOT NULL,
      "algorithm_version" varchar(32) DEFAULT 'TRUSTMART-CV-ORB-LBP-v3' NOT NULL,
      "template_commitment" varchar(64) NOT NULL,
      "calibration_status" varchar(32) DEFAULT 'EXPERIMENTAL_CALIBRATED' NOT NULL,
      "seal_description" text DEFAULT '' NOT NULL,
      "reference_image_count" integer DEFAULT 10 NOT NULL,
      "enrolled_at" timestamp with time zone,
      "revoked_at" timestamp with time zone,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "puf_pose_templates" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "seal_id" uuid NOT NULL REFERENCES "puf_seals"("id") ON DELETE cascade,
      "pose_id" "puf_pose_id" NOT NULL,
      "sample_index" integer DEFAULT 1 NOT NULL,
      "target_angle_pitch" integer NOT NULL,
      "target_angle_yaw" integer NOT NULL,
      "estimated_orientation" text NOT NULL,
      "feature_descriptors" text NOT NULL,
      "reference_statistics" text NOT NULL,
      "quality_metrics" text NOT NULL,
      "quality_score" integer DEFAULT 0 NOT NULL,
      "image_sha256" varchar(64) DEFAULT '' NOT NULL,
      "crop_preview_data_url" text,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "puf_verification_sessions" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "session_token" varchar(64) NOT NULL,
      "customer_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
      "order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE cascade,
      "order_item_id" uuid NOT NULL REFERENCES "order_items"("id") ON DELETE cascade,
      "product_unit_id" uuid NOT NULL REFERENCES "product_units"("id") ON DELETE cascade,
      "puf_seal_id" uuid REFERENCES "puf_seals"("id") ON DELETE set null,
      "challenge_nonce" varchar(64) NOT NULL,
      "requested_poses" text NOT NULL,
      "submitted_image_hashes" text DEFAULT '[]' NOT NULL,
      "consumed" integer DEFAULT 0 NOT NULL,
      "expires_at" timestamp with time zone NOT NULL,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "puf_verification_results" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "session_id" uuid REFERENCES "puf_verification_sessions"("id") ON DELETE set null,
      "customer_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
      "order_item_id" uuid NOT NULL REFERENCES "order_items"("id") ON DELETE cascade,
      "puf_seal_id" uuid REFERENCES "puf_seals"("id") ON DELETE set null,
      "digital_verification_status" varchar(32) NOT NULL,
      "physical_verification_status" varchar(32) NOT NULL,
      "overall_dual_status" "puf_verification_outcome" NOT NULL,
      "overall_score" integer NOT NULL,
      "per_pose_scores" text NOT NULL,
      "geometry_status" varchar(32) NOT NULL,
      "image_quality_status" varchar(32) NOT NULL,
      "algorithm_version" varchar(32) NOT NULL,
      "decision_reason" text NOT NULL,
      "verification_reference" varchar(48) NOT NULL,
      "verified_at" timestamp with time zone DEFAULT now() NOT NULL
    );

    ALTER TABLE "product_units" ADD COLUMN IF NOT EXISTS "has_puf_seal" integer DEFAULT 0 NOT NULL;
    ALTER TABLE "product_units" ADD COLUMN IF NOT EXISTS "puf_seal_id" uuid;

    ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "puf_seal_id" uuid;
    ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "puf_template_version" varchar(24);
    ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "puf_template_commitment" varchar(64);
    ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "dual_layer_status" varchar(48) DEFAULT 'PENDING' NOT NULL;

    ALTER TABLE "puf_seals" ADD COLUMN IF NOT EXISTS "reference_image_count" integer DEFAULT 10 NOT NULL;
    ALTER TABLE "puf_pose_templates" ADD COLUMN IF NOT EXISTS "sample_index" integer DEFAULT 1 NOT NULL;
    ALTER TABLE "puf_pose_templates" ADD COLUMN IF NOT EXISTS "quality_score" integer DEFAULT 0 NOT NULL;
    ALTER TABLE "puf_pose_templates" ADD COLUMN IF NOT EXISTS "image_sha256" varchar(64) DEFAULT '' NOT NULL;
    ALTER TABLE "puf_verification_sessions" ADD COLUMN IF NOT EXISTS "submitted_image_hashes" text DEFAULT '[]' NOT NULL;

    DROP INDEX IF EXISTS "puf_pose_templates_seal_pose_unique";
    CREATE INDEX IF NOT EXISTS "puf_calib_company_idx" ON "puf_calibration_settings" USING btree ("company_id");
    CREATE UNIQUE INDEX IF NOT EXISTS "puf_pose_templates_seal_pose_sample_unique" ON "puf_pose_templates" USING btree ("seal_id","pose_id","sample_index");
    CREATE INDEX IF NOT EXISTS "puf_pose_templates_seal_idx" ON "puf_pose_templates" USING btree ("seal_id");
    CREATE UNIQUE INDEX IF NOT EXISTS "puf_seals_code_unique" ON "puf_seals" USING btree ("seal_code");
    CREATE UNIQUE INDEX IF NOT EXISTS "puf_seals_unit_unique" ON "puf_seals" USING btree ("product_unit_id");
    CREATE INDEX IF NOT EXISTS "puf_seals_mfg_idx" ON "puf_seals" USING btree ("manufacturer_id");
    CREATE UNIQUE INDEX IF NOT EXISTS "puf_ver_results_ref_unique" ON "puf_verification_results" USING btree ("verification_reference");
    CREATE INDEX IF NOT EXISTS "puf_ver_results_item_idx" ON "puf_verification_results" USING btree ("order_item_id");
    CREATE INDEX IF NOT EXISTS "puf_ver_results_seal_idx" ON "puf_verification_results" USING btree ("puf_seal_id");
    CREATE INDEX IF NOT EXISTS "puf_ver_results_cust_idx" ON "puf_verification_results" USING btree ("customer_id");
    CREATE UNIQUE INDEX IF NOT EXISTS "puf_ver_sess_token_unique" ON "puf_verification_sessions" USING btree ("session_token");
    CREATE INDEX IF NOT EXISTS "puf_ver_sess_item_idx" ON "puf_verification_sessions" USING btree ("order_item_id");
    CREATE INDEX IF NOT EXISTS "puf_ver_sess_cust_idx" ON "puf_verification_sessions" USING btree ("customer_id");
  `);
}

export function ensurePufV3Schema(): Promise<void> {
  if (!global._trustmartPufSchemaReady) {
    global._trustmartPufSchemaReady = runIdempotentV3SchemaCheck().catch((err) => {
      global._trustmartPufSchemaReady = undefined;
      console.error('TrustMart V3 schema ensure warning:', err instanceof Error ? err.message : err);
    });
  }
  return global._trustmartPufSchemaReady;
}
