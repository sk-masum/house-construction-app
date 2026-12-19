-- 02_reviewed_inputs.sql  The ONLY write before the migration. Additive: it creates _mig_in_*
-- tables that the old app never reads. Run it once, after 01 is clean and the values below
-- have been reviewed. EDIT the two operator lines first:
--   backup_reference : where the verified full backup lives
--   writes_stopped   : set to 1 only when every writer and cached client is stopped
-- To abandon the migration before 04, run 09_abort_drop_inputs.sql.
DROP TABLE IF EXISTS _mig_in_operator
;
CREATE TABLE _mig_in_operator (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  backup_reference TEXT NOT NULL,
  writes_stopped INTEGER NOT NULL CHECK (writes_stopped IN (0, 1))
)
;
INSERT INTO _mig_in_operator (id, backup_reference, writes_stopped)
VALUES (1, 'REPLACE: identifier or path of the verified full backup', 0)
;
DROP TABLE IF EXISTS _mig_in_provider
;
CREATE TABLE _mig_in_provider (provider_text TEXT PRIMARY KEY, party_label TEXT NOT NULL)
;
INSERT INTO _mig_in_provider VALUES
  ('Cash', 'Cash'),
  ('Gpay', 'Gpay'),
  ('Phonepe', 'Phonepe'),
  ('Ruhi’s Gpay', 'Ruhi’s Gpay'),
  ('Slice', 'Slice'),
  ('Slice CC', 'Slice CC')
;
DROP TABLE IF EXISTS _mig_in_archived
;
CREATE TABLE _mig_in_archived (
  kind TEXT NOT NULL CHECK (kind IN ('retailer', 'contractor', 'receiver', 'material')),
  name TEXT NOT NULL,
  PRIMARY KEY (kind, name)
)
;
DROP TABLE IF EXISTS _mig_in_receiver
;
CREATE TABLE _mig_in_receiver (
  receiver_text TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('retailer', 'contractor')),
  legacy_id INTEGER NOT NULL
)
;
DROP TABLE IF EXISTS _mig_in_per_unit
;
CREATE TABLE _mig_in_per_unit (material_name TEXT PRIMARY KEY)
;
INSERT INTO _mig_in_per_unit VALUES
  ('Sand'),
  ('Stone')
;
SELECT 'inputs recorded' AS result
;
