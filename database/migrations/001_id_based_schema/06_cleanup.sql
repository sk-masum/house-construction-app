-- 06_cleanup.sql  SEPARATELY AUTHORIZED. Do not run until:
--   * the new app has been live and verified against the migrated data,
--   * 05_verify_report.sql is all OK,
--   * a fresh full backup was taken after that, and
--   * you have been explicitly approved to remove the legacy objects.
-- To approve, replace the two REPLACE values in the first INSERT: the token must be exactly
-- CLEANUP-001-APPROVED. Run the whole file. If COMMIT fails, nothing was removed.
-- It drops: legacy_* tables, retailer_ids, contractor_ids (and their triggers), material_defaults,
-- app_migrations, builders, and the _mig_* working tables.
-- The audit table migration_identity_map and the _mig_gate / _mig_ok tables are kept.
CREATE TABLE IF NOT EXISTS _mig_cleanup_approval (id INTEGER PRIMARY KEY CHECK (id = 1), token TEXT NOT NULL, backup_reference TEXT NOT NULL)
;
DELETE FROM _mig_cleanup_approval
;
INSERT INTO _mig_cleanup_approval (id, token, backup_reference)
VALUES (1, 'REPLACE-WITH-APPROVAL-TOKEN', 'REPLACE: identifier of the verified full backup taken after 05 passed')
;
PRAGMA foreign_keys = ON
;
BEGIN IMMEDIATE
;
CREATE TABLE _mig_cleanup_ok (v INTEGER PRIMARY KEY)
;
INSERT INTO _mig_cleanup_ok (v) VALUES (1)
;
CREATE TABLE _mig_cleanup_gate (
  name TEXT PRIMARY KEY,
  ok INTEGER NOT NULL REFERENCES _mig_cleanup_ok (v) DEFERRABLE INITIALLY DEFERRED
)
;
INSERT INTO _mig_cleanup_gate (name, ok) SELECT 'cleanup:foreign_keys_enforced', CASE WHEN offending = 0 THEN 1 ELSE 0 END FROM (SELECT (SELECT 1 - COALESCE((SELECT foreign_keys FROM pragma_foreign_keys), 0)) AS offending)
;
INSERT INTO _mig_cleanup_gate (name, ok) SELECT 'cleanup:approval_token_edited', CASE WHEN offending = 0 THEN 1 ELSE 0 END FROM (SELECT (SELECT 1 - COALESCE((SELECT token = 'CLEANUP-001-APPROVED' AND backup_reference NOT LIKE 'REPLACE%' FROM _mig_cleanup_approval), 0)) AS offending)
;
INSERT INTO _mig_cleanup_gate (name, ok) SELECT 'cleanup:migration_recorded', CASE WHEN offending = 0 THEN 1 ELSE 0 END FROM (SELECT (SELECT CASE WHEN (SELECT MAX(version) FROM schema_migrations) = 1 THEN 0 ELSE 1 END) AS offending)
;
INSERT INTO _mig_cleanup_gate (name, ok) SELECT 'cleanup:migration_gates_all_passed', CASE WHEN offending = 0 THEN 1 ELSE 0 END FROM (SELECT (SELECT COUNT(*) FROM _mig_gate WHERE ok <> 1) AS offending)
;
INSERT INTO _mig_cleanup_gate (name, ok) SELECT 'cleanup:builders_still_empty', CASE WHEN offending = 0 THEN 1 ELSE 0 END FROM (SELECT (SELECT COUNT(*) FROM builders) AS offending)
;
INSERT INTO _mig_cleanup_gate (name, ok) SELECT 'cleanup:every_legacy_id_present_in_new_tables', CASE WHEN offending = 0 THEN 1 ELSE 0 END FROM (SELECT (SELECT
        (SELECT COUNT(*) FROM (SELECT id FROM legacy_materials EXCEPT SELECT id FROM material_purchases))
      + (SELECT COUNT(*) FROM (SELECT id FROM legacy_transactions EXCEPT SELECT id FROM transactions))
      + (SELECT COUNT(*) FROM (SELECT id FROM legacy_project_estimations EXCEPT SELECT id FROM project_estimations))
      + (SELECT COUNT(*) FROM (SELECT id FROM legacy_projects EXCEPT SELECT id FROM projects))
      + (SELECT COUNT(*) FROM (SELECT id FROM legacy_contractor_bills EXCEPT SELECT id FROM contractor_bills))) AS offending)
;
INSERT INTO _mig_cleanup_gate (name, ok) SELECT 'cleanup:foreign_keys_clean', CASE WHEN offending = 0 THEN 1 ELSE 0 END FROM (SELECT (SELECT COUNT(*) FROM pragma_foreign_key_check) AS offending)
;
INSERT INTO _mig_cleanup_gate (name, ok) SELECT 'cleanup:identity_map_present', CASE WHEN offending = 0 THEN 1 ELSE 0 END FROM (SELECT (SELECT CASE WHEN (SELECT COUNT(*) FROM migration_identity_map WHERE migration = 1) > 0 THEN 0 ELSE 1 END) AS offending)
;
INSERT INTO _mig_cleanup_gate (name, ok) SELECT 'cleanup:all_gates_recorded',
  CASE WHEN (SELECT COUNT(*) FROM _mig_cleanup_gate) = 8 THEN 1 ELSE 0 END
;
CREATE VIEW _mig_cleanup_pass AS SELECT 1 AS ok WHERE NOT EXISTS (SELECT 1 FROM _mig_cleanup_gate WHERE ok <> 1)
;
INSERT INTO _mig_cleanup_gate (name, ok)
SELECT 'cleanup:ready_to_drop', CASE WHEN EXISTS (SELECT 1 FROM _mig_cleanup_pass) THEN 1 ELSE 0 END
;
DROP TABLE IF EXISTS legacy_project_estimations
;
DROP TABLE IF EXISTS legacy_projects
;
DROP TABLE IF EXISTS legacy_contractor_bills
;
DROP TABLE IF EXISTS legacy_transactions
;
DROP TABLE IF EXISTS legacy_materials
;
DROP TABLE IF EXISTS legacy_contractors
;
DROP TABLE IF EXISTS legacy_retailers
;
DROP TABLE IF EXISTS retailer_ids
;
DROP TABLE IF EXISTS contractor_ids
;
DROP TABLE IF EXISTS material_defaults
;
DROP TABLE IF EXISTS app_migrations
;
DROP TABLE IF EXISTS builders
;
DROP VIEW IF EXISTS _mig_pass
;
DROP TABLE IF EXISTS _mig_party_plan
;
DROP TABLE IF EXISTS _mig_retailer_ref
;
DROP TABLE IF EXISTS _mig_contractor_ref
;
DROP TABLE IF EXISTS _mig_material_ref
;
DROP TABLE IF EXISTS _mig_provider_ref
;
DROP TABLE IF EXISTS _mig_receiver_ref
;
DROP TABLE IF EXISTS _mig_in_operator
;
DROP TABLE IF EXISTS _mig_in_provider
;
DROP TABLE IF EXISTS _mig_in_archived
;
DROP TABLE IF EXISTS _mig_in_receiver
;
DROP TABLE IF EXISTS _mig_in_per_unit
;
INSERT INTO seed_markers (name) SELECT 'legacy-cleanup-001' WHERE EXISTS (SELECT 1 FROM _mig_cleanup_pass)
;
COMMIT
;
SELECT name AS remaining_object FROM sqlite_master WHERE name LIKE 'legacy\_%' ESCAPE '\' OR name LIKE '\_mig\_%' ESCAPE '\' OR name IN ('retailer_ids', 'contractor_ids', 'material_defaults', 'app_migrations', 'builders')
;
