-- 05_verify_report.sql  READ ONLY. Run after 04 and again after the new app is deployed.
-- Every row must say OK (INFO rows are for the record). Legacy tables are still present, so
-- counts and sums are compared with the original data. Record this output with the backup.
SELECT item, status, detail FROM (
SELECT 'gate:' || name AS item, CASE WHEN ok = 1 THEN 'OK' ELSE 'STOP' END AS status, detail FROM _mig_gate

UNION ALL SELECT 'count:' || name || ' legacy=' || legacy || ' new=' || n, CASE WHEN legacy = n THEN 'OK' ELSE 'STOP' END, NULL FROM (
  SELECT 'purchases' AS name, (SELECT COUNT(*) FROM legacy_materials) AS legacy, (SELECT COUNT(*) FROM material_purchases) AS n
  UNION ALL SELECT 'transactions', (SELECT COUNT(*) FROM legacy_transactions), (SELECT COUNT(*) FROM transactions)
  UNION ALL SELECT 'estimations', (SELECT COUNT(*) FROM legacy_project_estimations), (SELECT COUNT(*) FROM project_estimations)
  UNION ALL SELECT 'projects', (SELECT COUNT(*) FROM legacy_projects), (SELECT COUNT(*) FROM projects)
  UNION ALL SELECT 'contractor_bills', (SELECT COUNT(*) FROM legacy_contractor_bills), (SELECT COUNT(*) FROM contractor_bills)
  UNION ALL SELECT 'retailers', (SELECT COUNT(*) FROM legacy_retailers), (SELECT COUNT(*) FROM retailers WHERE archived_at IS NULL)
  UNION ALL SELECT 'contractors', (SELECT COUNT(*) FROM legacy_contractors), (SELECT COUNT(*) FROM contractors WHERE archived_at IS NULL)
  UNION ALL SELECT 'material_defaults', (SELECT COUNT(*) FROM material_defaults), (SELECT COUNT(*) FROM material_catalog WHERE archived_at IS NULL))

UNION ALL SELECT 'sum_paise:' || name || ' legacy=' || legacy || ' new=' || n, CASE WHEN legacy = n THEN 'OK' ELSE 'STOP' END, NULL FROM (
  SELECT 'purchase_totals' AS name, (SELECT COALESCE(SUM(CAST(round(totalPrice * 100) AS INTEGER)), 0) FROM legacy_materials) AS legacy, (SELECT COALESCE(SUM(total_price_paise), 0) FROM material_purchases) AS n
  UNION ALL SELECT 'transaction_amounts', (SELECT COALESCE(SUM(CAST(round(amount * 100) AS INTEGER)), 0) FROM legacy_transactions), (SELECT COALESCE(SUM(amount_paise), 0) FROM transactions)
  UNION ALL SELECT 'estimation_totals', (SELECT COALESCE(SUM(CAST(round(totalCost * 100) AS INTEGER)), 0) FROM legacy_project_estimations), (SELECT COALESCE(SUM(total_cost_paise), 0) FROM project_estimations)
  UNION ALL SELECT 'project_service_charges', (SELECT COALESCE(SUM(CAST(round(totalServiceCharge * 100) AS INTEGER)), 0) FROM legacy_projects), (SELECT COALESCE(SUM(total_service_charge_paise), 0) FROM projects))

UNION ALL SELECT 'schema_version', CASE WHEN (SELECT MAX(version) FROM schema_migrations) = 1 THEN 'OK' ELSE 'STOP' END, (SELECT MAX(version) FROM schema_migrations)
UNION ALL SELECT 'foreign_key_violations', CASE WHEN (SELECT COUNT(*) FROM pragma_foreign_key_check) = 0 THEN 'OK' ELSE 'STOP' END, (SELECT COUNT(*) FROM pragma_foreign_key_check)
UNION ALL SELECT 'seed_markers_transferred', CASE WHEN (SELECT COUNT(*) FROM app_migrations WHERE name NOT IN (SELECT name FROM seed_markers)) = 0 THEN 'OK' ELSE 'STOP' END, NULL
UNION ALL SELECT 'identity_map_rows', 'INFO', (SELECT COUNT(*) FROM migration_identity_map)
)
ORDER BY CASE status WHEN 'STOP' THEN 0 WHEN 'OK' THEN 1 ELSE 2 END, item
;
