-- Rollback script for 0003_trustmart_v4_custody.sql
-- Preserves all V1-V3 and Task 1 auth/RBAC tables and data.

DROP TABLE IF EXISTS "custody_discrepancies";
DROP TABLE IF EXISTS "custody_handover_events";
DROP TABLE IF EXISTS "unit_custody_state";

DROP TYPE IF EXISTS "public"."discrepancy_status";
DROP TYPE IF EXISTS "public"."seal_check_status";
DROP TYPE IF EXISTS "public"."custody_event_type";
DROP TYPE IF EXISTS "public"."custody_stage";
