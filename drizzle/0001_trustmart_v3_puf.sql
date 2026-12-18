CREATE TYPE "public"."puf_enrollment_status" AS ENUM('PENDING', 'ENROLLED', 'REVOKED');--> statement-breakpoint
CREATE TYPE "public"."puf_pose_id" AS ENUM('POSE_A_NORMAL', 'POSE_B_LEFT_30', 'POSE_C_RIGHT_30', 'POSE_D_FWD_30', 'POSE_E_BACK_30');--> statement-breakpoint
CREATE TYPE "public"."puf_verification_outcome" AS ENUM('DUAL_LAYER_VERIFICATION_PASSED', 'DIGITAL_ONLY_VERIFIED', 'PHYSICAL_SEAL_MISMATCH', 'CAPTURE_QUALITY_INSUFFICIENT', 'POSE_ALIGNMENT_FAILED', 'CHALLENGE_EXPIRED', 'REPLAY_SUSPECTED', 'SEAL_NOT_ENROLLED', 'MATCH_UNCALIBRATED', 'VERIFICATION_UNAVAILABLE', 'DIGITAL_IDENTITY_FAILED');--> statement-breakpoint
CREATE TABLE "puf_calibration_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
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
--> statement-breakpoint
CREATE TABLE "puf_pose_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seal_id" uuid NOT NULL,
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
--> statement-breakpoint
CREATE TABLE "puf_seals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seal_code" varchar(48) NOT NULL,
	"manufacturer_id" uuid NOT NULL,
	"product_unit_id" uuid NOT NULL,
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
--> statement-breakpoint
CREATE TABLE "puf_verification_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid,
	"customer_id" uuid NOT NULL,
	"order_item_id" uuid NOT NULL,
	"puf_seal_id" uuid,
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
--> statement-breakpoint
CREATE TABLE "puf_verification_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_token" varchar(64) NOT NULL,
	"customer_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"order_item_id" uuid NOT NULL,
	"product_unit_id" uuid NOT NULL,
	"puf_seal_id" uuid,
	"challenge_nonce" varchar(64) NOT NULL,
	"requested_poses" text NOT NULL,
	"submitted_image_hashes" text DEFAULT '[]' NOT NULL,
	"consumed" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "puf_seal_id" uuid;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "puf_template_version" varchar(24);--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "puf_template_commitment" varchar(64);--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "dual_layer_status" varchar(48) DEFAULT 'PENDING' NOT NULL;--> statement-breakpoint
ALTER TABLE "product_units" ADD COLUMN "has_puf_seal" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "product_units" ADD COLUMN "puf_seal_id" uuid;--> statement-breakpoint
ALTER TABLE "puf_calibration_settings" ADD CONSTRAINT "puf_calibration_settings_company_id_company_profiles_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puf_pose_templates" ADD CONSTRAINT "puf_pose_templates_seal_id_puf_seals_id_fk" FOREIGN KEY ("seal_id") REFERENCES "public"."puf_seals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puf_seals" ADD CONSTRAINT "puf_seals_manufacturer_id_company_profiles_id_fk" FOREIGN KEY ("manufacturer_id") REFERENCES "public"."company_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puf_seals" ADD CONSTRAINT "puf_seals_product_unit_id_product_units_id_fk" FOREIGN KEY ("product_unit_id") REFERENCES "public"."product_units"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puf_verification_results" ADD CONSTRAINT "puf_verification_results_session_id_puf_verification_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."puf_verification_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puf_verification_results" ADD CONSTRAINT "puf_verification_results_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puf_verification_results" ADD CONSTRAINT "puf_verification_results_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puf_verification_results" ADD CONSTRAINT "puf_verification_results_puf_seal_id_puf_seals_id_fk" FOREIGN KEY ("puf_seal_id") REFERENCES "public"."puf_seals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puf_verification_sessions" ADD CONSTRAINT "puf_verification_sessions_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puf_verification_sessions" ADD CONSTRAINT "puf_verification_sessions_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puf_verification_sessions" ADD CONSTRAINT "puf_verification_sessions_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puf_verification_sessions" ADD CONSTRAINT "puf_verification_sessions_product_unit_id_product_units_id_fk" FOREIGN KEY ("product_unit_id") REFERENCES "public"."product_units"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puf_verification_sessions" ADD CONSTRAINT "puf_verification_sessions_puf_seal_id_puf_seals_id_fk" FOREIGN KEY ("puf_seal_id") REFERENCES "public"."puf_seals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "puf_calib_company_idx" ON "puf_calibration_settings" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "puf_pose_templates_seal_pose_sample_unique" ON "puf_pose_templates" USING btree ("seal_id","pose_id","sample_index");--> statement-breakpoint
CREATE INDEX "puf_pose_templates_seal_idx" ON "puf_pose_templates" USING btree ("seal_id");--> statement-breakpoint
CREATE UNIQUE INDEX "puf_seals_code_unique" ON "puf_seals" USING btree ("seal_code");--> statement-breakpoint
CREATE UNIQUE INDEX "puf_seals_unit_unique" ON "puf_seals" USING btree ("product_unit_id");--> statement-breakpoint
CREATE INDEX "puf_seals_mfg_idx" ON "puf_seals" USING btree ("manufacturer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "puf_ver_results_ref_unique" ON "puf_verification_results" USING btree ("verification_reference");--> statement-breakpoint
CREATE INDEX "puf_ver_results_item_idx" ON "puf_verification_results" USING btree ("order_item_id");--> statement-breakpoint
CREATE INDEX "puf_ver_results_seal_idx" ON "puf_verification_results" USING btree ("puf_seal_id");--> statement-breakpoint
CREATE INDEX "puf_ver_results_cust_idx" ON "puf_verification_results" USING btree ("customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "puf_ver_sess_token_unique" ON "puf_verification_sessions" USING btree ("session_token");--> statement-breakpoint
CREATE INDEX "puf_ver_sess_item_idx" ON "puf_verification_sessions" USING btree ("order_item_id");--> statement-breakpoint
CREATE INDEX "puf_ver_sess_cust_idx" ON "puf_verification_sessions" USING btree ("customer_id");