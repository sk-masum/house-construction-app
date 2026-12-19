-- 09_abort_drop_inputs.sql  Use only if you abandon the migration BEFORE 04 ran successfully.
-- Removes the additive _mig_in_* tables created by 02. It touches no application table.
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
