-- 04_migrate.sql  THE MIGRATION. One transaction. Run only after 00 passed on a scratch copy, 01
-- and 03 are clean, the verified full backup exists and all writers are stopped.
-- Run the whole file in one go. A failed gate makes COMMIT fail and nothing is applied.
-- If the console reports any error, run ROLLBACK, then confirm with 05_verify_report.sql
-- that schema_migrations does not exist, and STOP.
PRAGMA foreign_keys = ON
;
BEGIN IMMEDIATE
;
-- Gate machinery. A failed gate stores ok = 0, which violates a deferred foreign key,
-- so COMMIT fails and nothing is applied. The DROPs make a rerun start from clean gates.
DROP VIEW IF EXISTS _mig_pass
;
DROP TABLE IF EXISTS _mig_gate
;
DROP TABLE IF EXISTS _mig_ok
;
CREATE TABLE _mig_ok (v INTEGER PRIMARY KEY)
;
INSERT INTO _mig_ok (v) VALUES (1)
;
CREATE TABLE _mig_gate (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  ok INTEGER NOT NULL REFERENCES _mig_ok (v) DEFERRABLE INITIALLY DEFERRED,
  detail TEXT
)
;
CREATE VIEW _mig_pass AS SELECT 1 AS ok WHERE NOT EXISTS (SELECT 1 FROM _mig_gate WHERE ok <> 1)
;
-- Gates on the current data (the same checks as 03_gate_report.sql).
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'schema:foreign_keys_enforced', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT 1 - COALESCE((SELECT foreign_keys FROM pragma_foreign_keys), 0)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'schema:migration_not_already_applied', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('database_meta', 'schema_migrations', 'seed_markers', 'migration_identity_map', 'retailer_categories', 'service_provider_categories', 'units', 'service_types', 'parties', 'idx_parties_display_name', 'idx_retailers_category', 'idx_contractors_category', 'material_catalog', 'uq_material_catalog_active_name', 'idx_projects_contractor', 'idx_estimations_project', 'idx_estimations_material', 'material_purchases', 'idx_purchases_project_date', 'idx_purchases_retailer', 'idx_purchases_material', 'idx_transactions_project_date', 'idx_transactions_receiver', 'idx_transactions_provider', 'idx_bills_contractor', 'idx_bills_project') OR name LIKE 'legacy\_%' ESCAPE '\') AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'schema:legacy_object_inventory', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT
      (SELECT COUNT(*) FROM (SELECT type, name FROM sqlite_master
         WHERE name NOT LIKE 'sqlite\_%' ESCAPE '\' AND name NOT LIKE '\_mig\_%' ESCAPE '\'
         EXCEPT SELECT column1, column2 FROM (VALUES ('table', 'app_migrations'), ('table', 'builders'), ('table', 'contractor_bills'), ('table', 'contractor_ids'), ('table', 'contractors'), ('table', 'material_defaults'), ('table', 'materials'), ('table', 'project_estimations'), ('table', 'projects'), ('table', 'retailer_ids'), ('table', 'retailers'), ('table', 'transactions'), ('trigger', 'contractor_ids_delete'), ('trigger', 'contractor_ids_insert'), ('trigger', 'contractor_ids_rename'), ('trigger', 'retailer_ids_delete'), ('trigger', 'retailer_ids_insert'), ('trigger', 'retailer_ids_rename'))))
    + (SELECT COUNT(*) FROM (SELECT column1, column2 FROM (VALUES ('table', 'app_migrations'), ('table', 'builders'), ('table', 'contractor_bills'), ('table', 'contractor_ids'), ('table', 'contractors'), ('table', 'material_defaults'), ('table', 'materials'), ('table', 'project_estimations'), ('table', 'projects'), ('table', 'retailer_ids'), ('table', 'retailers'), ('table', 'transactions'), ('trigger', 'contractor_ids_delete'), ('trigger', 'contractor_ids_insert'), ('trigger', 'contractor_ids_rename'), ('trigger', 'retailer_ids_delete'), ('trigger', 'retailer_ids_insert'), ('trigger', 'retailer_ids_rename'))
         EXCEPT SELECT type, name FROM sqlite_master))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'schema:legacy_object_sql_unchanged', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM (VALUES ('app_migrations', 'CREATETABLEapp_migrations(nameTEXTPRIMARYKEY)'), ('builders', 'CREATETABLEbuilders(nameTEXTPRIMARYKEY,deliveryChargeREALNOTNULLDEFAULT0CHECK(deliveryCharge>=0))'), ('contractor_bills', 'CREATETABLEcontractor_bills(idINTEGERPRIMARYKEYAUTOINCREMENT,contractorNameTEXT,projectDescTEXT,qtyREAL,rateREAL,totalAmountREAL,billDateTEXT,projectIdINTEGERDEFAULTNULL)'), ('contractor_ids', 'CREATETABLEcontractor_ids(idINTEGERPRIMARYKEYAUTOINCREMENT,contractorNameTEXTNOTNULLUNIQUE)'), ('contractors', 'CREATETABLEcontractors(nameTEXTPRIMARYKEY,sqftRateREALNOTNULLDEFAULT0CHECK(sqftRate>=0),categoryTEXTNOTNULLDEFAULT''General'',phoneTEXT)'), ('material_defaults', 'CREATETABLEmaterial_defaults(nameTEXTPRIMARYKEY,priceREAL)'), ('materials', 'CREATETABLEmaterials(idINTEGERPRIMARYKEYAUTOINCREMENT,nameTEXT,qtyREAL,unitPriceREAL,totalPriceREAL,deliveryDateTEXT,retailerNameTEXT,deliveryChargeREALDEFAULT0,projectIdINTEGERDEFAULTNULL)'), ('project_estimations', 'CREATETABLEproject_estimations(idINTEGERPRIMARYKEYAUTOINCREMENT,projectIdINTEGER,materialNameTEXT,qtyREAL,unitTEXT,unitPriceREALDEFAULT0,totalCostREALDEFAULT0,FOREIGNKEY(projectId)REFERENCESprojects(id)ONDELETECASCADE)'), ('projects', 'CREATETABLEprojects(idINTEGERPRIMARYKEYAUTOINCREMENT,nameTEXT,contractorNameTEXT,serviceTypeTEXT,serviceRateREAL,serviceQtyREAL,totalServiceChargeREAL,serviceProviderCategoryTEXTDEFAULT''General'')'), ('retailer_ids', 'CREATETABLEretailer_ids(idINTEGERPRIMARYKEYAUTOINCREMENT,retailerNameTEXTNOTNULLUNIQUE)'), ('retailers', 'CREATETABLE"retailers"(nameTEXTPRIMARYKEY,deliveryChargeREALNOTNULLDEFAULT0CHECK(deliveryCharge>=0),phoneTEXT,categoryTEXTNOTNULLDEFAULT''General'')'), ('transactions', 'CREATETABLEtransactions(idINTEGERPRIMARYKEYAUTOINCREMENT,amountREAL,dateTimeTEXT,providerTEXT,receiverTEXT,projectIdINTEGERDEFAULTNULL)'), ('contractor_ids_delete', 'CREATETRIGGERcontractor_ids_deleteAFTERDELETEONcontractorsBEGINDELETEFROMcontractor_idsWHEREcontractorName=OLD.nameEND'), ('contractor_ids_insert', 'CREATETRIGGERcontractor_ids_insertAFTERINSERTONcontractorsBEGININSERTINTOcontractor_ids(contractorName)VALUES(NEW.name)END'), ('contractor_ids_rename', 'CREATETRIGGERcontractor_ids_renameAFTERUPDATEOFnameONcontractorsWHENOLD.name<>NEW.nameBEGINUPDATEcontractor_idsSETcontractorName=NEW.nameWHEREcontractorName=OLD.nameEND'), ('retailer_ids_delete', 'CREATETRIGGERretailer_ids_deleteAFTERDELETEONretailersBEGINDELETEFROMretailer_idsWHEREretailerName=OLD.nameEND'), ('retailer_ids_insert', 'CREATETRIGGERretailer_ids_insertAFTERINSERTONretailersBEGININSERTINTOretailer_ids(retailerName)VALUES(NEW.name)END'), ('retailer_ids_rename', 'CREATETRIGGERretailer_ids_renameAFTERUPDATEOFnameONretailersWHENOLD.name<>NEW.nameBEGINUPDATEretailer_idsSETretailerName=NEW.nameWHEREretailerName=OLD.nameEND')) e
    WHERE NOT EXISTS (SELECT 1 FROM sqlite_master m WHERE m.name = e.column1 AND replace(replace(replace(replace(replace(m.sql, ' ', ''), char(10), ''), char(13), ''), char(9), ''), char(59), '') = e.column2)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'legacy:builders_empty', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM builders) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'legacy:marker_names_known', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM app_migrations WHERE name NOT IN ('directory-defaults-v1', 'add-contractor-category-v1', 'add-project-service-category-v1')) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'legacy:directory_ids_consistent', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT
      (SELECT COUNT(*) FROM retailers r LEFT JOIN retailer_ids i ON i.retailerName = r.name WHERE i.id IS NULL)
    + (SELECT COUNT(*) FROM retailer_ids i LEFT JOIN retailers r ON r.name = i.retailerName WHERE r.name IS NULL)
    + (SELECT COUNT(*) FROM contractors c LEFT JOIN contractor_ids i ON i.contractorName = c.name WHERE i.id IS NULL)
    + (SELECT COUNT(*) FROM contractor_ids i LEFT JOIN contractors c ON c.name = i.contractorName WHERE c.name IS NULL)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'directory:names_clean_and_unique', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT
      (SELECT COUNT(*) FROM retailers WHERE NOT COALESCE(typeof(name) = 'text' AND length(name) > 0 AND name = trim(name), 0))
    + (SELECT COUNT(*) FROM contractors WHERE NOT COALESCE(typeof(name) = 'text' AND length(name) > 0 AND name = trim(name), 0))
    + (SELECT COUNT(*) FROM (SELECT 1 FROM retailers GROUP BY lower(name) HAVING COUNT(*) > 1))
    + (SELECT COUNT(*) FROM (SELECT 1 FROM contractors GROUP BY lower(name) HAVING COUNT(*) > 1))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'directory:rates_exactly_convertible', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT
      (SELECT COUNT(*) FROM retailers WHERE NOT COALESCE(typeof(deliveryCharge) IN ('integer', 'real') AND deliveryCharge >= 0 AND deliveryCharge * 100 <= 1000000000 AND abs(deliveryCharge * 100 - round(deliveryCharge * 100)) < 0.001, 0))
    + (SELECT COUNT(*) FROM contractors WHERE NOT COALESCE(typeof(sqftRate) IN ('integer', 'real') AND sqftRate >= 0 AND sqftRate * 100 <= 1000000000 AND abs(sqftRate * 100 - round(sqftRate * 100)) < 0.001, 0))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'directory:categories_clean', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT
      (SELECT COUNT(*) FROM retailers WHERE NOT COALESCE(typeof(category) = 'text' AND length(category) > 0 AND category = trim(category), 0))
    + (SELECT COUNT(*) FROM contractors WHERE NOT COALESCE(typeof(category) = 'text' AND length(category) > 0 AND category = trim(category), 0))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'catalog:default_names_clean_and_unique', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT
      (SELECT COUNT(*) FROM material_defaults WHERE NOT COALESCE(typeof(name) = 'text' AND length(name) > 0 AND name = trim(name), 0))
    + (SELECT COUNT(*) FROM (SELECT 1 FROM material_defaults GROUP BY lower(name) HAVING COUNT(*) > 1))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'catalog:default_prices_exactly_convertible', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM material_defaults WHERE NOT COALESCE(typeof(price) IN ('integer', 'real') AND price >= 0 AND price * 100 <= 1000000000 AND abs(price * 100 - round(price * 100)) < 0.001, 0)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'catalog:delivery_rule_reviewed', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT
      (SELECT COUNT(*) FROM (SELECT name FROM material_defaults UNION SELECT name FROM (SELECT name FROM _mig_in_archived WHERE kind = 'material')) WHERE lower(trim(name)) IN ('sand', 'stone')
         AND name NOT IN (SELECT material_name FROM _mig_in_per_unit))
    + (SELECT COUNT(*) FROM _mig_in_per_unit WHERE material_name NOT IN
         (SELECT name FROM material_defaults UNION SELECT name FROM (SELECT name FROM _mig_in_archived WHERE kind = 'material')))
    + (SELECT COUNT(*) FROM _mig_in_per_unit WHERE NOT (lower(trim(material_name)) IN ('sand', 'stone')))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'purchases:required_values', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM materials WHERE NOT (COALESCE(typeof(name) = 'text' AND length(trim(name)) > 0, 0) AND COALESCE(typeof(retailerName) = 'text' AND length(trim(retailerName)) > 0, 0) AND COALESCE(typeof(deliveryDate) = 'text' AND deliveryDate GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z', 0))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'purchases:money_and_quantity_exactly_convertible', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM materials
    WHERE NOT (COALESCE(typeof(qty) IN ('integer', 'real') AND qty >= 0 AND qty <= 1000000 AND abs(qty * 1000 - round(qty * 1000)) < 0.001, 0) AND COALESCE(typeof(unitPrice) IN ('integer', 'real') AND unitPrice >= 0 AND unitPrice * 100 <= 1000000000 AND abs(unitPrice * 100 - round(unitPrice * 100)) < 0.001, 0) AND COALESCE(typeof(deliveryCharge) IN ('integer', 'real') AND deliveryCharge >= 0 AND deliveryCharge * 100 <= 1000000000000 AND abs(deliveryCharge * 100 - round(deliveryCharge * 100)) < 0.001, 0) AND COALESCE(typeof(totalPrice) IN ('integer', 'real') AND totalPrice >= 0 AND totalPrice * 100 <= 1000000000000 AND abs(totalPrice * 100 - round(totalPrice * 100)) < 0.001, 0))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'purchases:project_links_valid', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM materials
    WHERE projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId NOT IN (SELECT id FROM projects))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'purchases:retailer_resolved', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM materials WHERE trim(retailerName) NOT IN (SELECT name FROM (SELECT i.id AS id, r.name AS name FROM retailers r JOIN retailer_ids i ON i.retailerName = r.name))
    AND trim(retailerName) NOT IN (SELECT name FROM _mig_in_archived WHERE kind = 'retailer')) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'purchases:material_resolved', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM materials WHERE trim(name) NOT IN (SELECT name FROM material_defaults)
    AND trim(name) NOT IN (SELECT name FROM _mig_in_archived WHERE kind = 'material')) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'estimations:required_values', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM project_estimations
    WHERE NOT (COALESCE(typeof(materialName) = 'text' AND length(trim(materialName)) > 0, 0) AND COALESCE(typeof(unit) = 'text' AND length(unit) > 0 AND unit = trim(unit), 0) AND typeof(projectId) = 'integer'
      AND projectId IN (SELECT id FROM projects))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'estimations:money_and_quantity_exactly_convertible', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM project_estimations
    WHERE NOT (COALESCE(typeof(qty) IN ('integer', 'real') AND qty >= 0 AND qty <= 1000000 AND abs(qty * 1000 - round(qty * 1000)) < 0.001, 0) AND COALESCE(typeof(unitPrice) IN ('integer', 'real') AND unitPrice >= 0 AND unitPrice * 100 <= 1000000000 AND abs(unitPrice * 100 - round(unitPrice * 100)) < 0.001, 0) AND COALESCE(typeof(totalCost) IN ('integer', 'real') AND totalCost >= 0 AND totalCost * 100 <= 1000000000000 AND abs(totalCost * 100 - round(totalCost * 100)) < 0.001, 0))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'estimations:material_resolved', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM project_estimations WHERE trim(materialName) NOT IN (SELECT name FROM material_defaults)
    AND trim(materialName) NOT IN (SELECT name FROM _mig_in_archived WHERE kind = 'material')) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'projects:required_values', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM projects
    WHERE NOT (COALESCE(typeof(name) = 'text' AND length(trim(name)) > 0, 0) AND COALESCE(typeof(contractorName) = 'text' AND length(trim(contractorName)) > 0, 0) AND COALESCE(typeof(serviceType) = 'text' AND length(serviceType) > 0 AND serviceType = trim(serviceType), 0) AND COALESCE(typeof(serviceProviderCategory) = 'text' AND length(serviceProviderCategory) > 0 AND serviceProviderCategory = trim(serviceProviderCategory), 0))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'projects:money_and_quantity_exactly_convertible', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM projects
    WHERE NOT (COALESCE(typeof(serviceRate) IN ('integer', 'real') AND serviceRate >= 0 AND serviceRate * 100 <= 1000000000 AND abs(serviceRate * 100 - round(serviceRate * 100)) < 0.001, 0) AND COALESCE(typeof(serviceQty) IN ('integer', 'real') AND serviceQty >= 0 AND serviceQty <= 1000000 AND abs(serviceQty * 1000 - round(serviceQty * 1000)) < 0.001, 0) AND COALESCE(typeof(totalServiceCharge) IN ('integer', 'real') AND totalServiceCharge >= 0 AND totalServiceCharge * 100 <= 1000000000000 AND abs(totalServiceCharge * 100 - round(totalServiceCharge * 100)) < 0.001, 0))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'projects:contractor_resolved', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM projects WHERE trim(contractorName) NOT IN (SELECT name FROM (SELECT i.id AS id, c.name AS name FROM contractors c JOIN contractor_ids i ON i.contractorName = c.name))
    AND trim(contractorName) NOT IN (SELECT name FROM _mig_in_archived WHERE kind = 'contractor')) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'transactions:required_values', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM transactions
    WHERE NOT (COALESCE(typeof(amount) IN ('integer', 'real') AND amount >= 0 AND amount * 100 <= 1000000000000 AND abs(amount * 100 - round(amount * 100)) < 0.001, 0) AND COALESCE(typeof(dateTime) = 'text' AND dateTime GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z', 0) AND COALESCE(typeof(provider) = 'text' AND length(trim(provider)) > 0, 0) AND COALESCE(typeof(receiver) = 'text' AND length(trim(receiver)) > 0, 0))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'transactions:project_links_valid', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM transactions
    WHERE projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId NOT IN (SELECT id FROM projects))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'transactions:providers_reviewed', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT
      (SELECT COUNT(DISTINCT trim(provider)) FROM transactions WHERE trim(provider) NOT IN (SELECT provider_text FROM _mig_in_provider))
    + (SELECT COUNT(*) FROM _mig_in_provider WHERE provider_text NOT IN (SELECT trim(provider) FROM transactions))
    + (SELECT COUNT(*) FROM _mig_in_provider WHERE NOT (COALESCE(typeof(provider_text) = 'text' AND length(provider_text) > 0 AND provider_text = trim(provider_text), 0) AND COALESCE(typeof(party_label) = 'text' AND length(party_label) > 0 AND party_label = trim(party_label), 0)))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'transactions:receivers_resolved', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT
      (SELECT COUNT(*) FROM (SELECT DISTINCT trim(receiver) AS txt FROM transactions) r
        WHERE NOT (
          (txt IN (SELECT receiver_text FROM _mig_in_receiver)
            AND txt NOT IN (SELECT name FROM _mig_in_archived WHERE kind = 'receiver'))
          OR (txt IN (SELECT name FROM _mig_in_archived WHERE kind = 'receiver')
            AND txt NOT IN (SELECT receiver_text FROM _mig_in_receiver)
            AND NOT EXISTS (SELECT 1 FROM (SELECT name, 'retailer' AS role, id AS legacy_id FROM (SELECT i.id AS id, r.name AS name FROM retailers r JOIN retailer_ids i ON i.retailerName = r.name)
    UNION ALL SELECT name, 'contractor', id FROM (SELECT i.id AS id, c.name AS name FROM contractors c JOIN contractor_ids i ON i.contractorName = c.name)) c WHERE c.name = r.txt))
          OR (txt NOT IN (SELECT receiver_text FROM _mig_in_receiver)
            AND txt NOT IN (SELECT name FROM _mig_in_archived WHERE kind = 'receiver')
            AND (SELECT COUNT(*) FROM (SELECT name, 'retailer' AS role, id AS legacy_id FROM (SELECT i.id AS id, r.name AS name FROM retailers r JOIN retailer_ids i ON i.retailerName = r.name)
    UNION ALL SELECT name, 'contractor', id FROM (SELECT i.id AS id, c.name AS name FROM contractors c JOIN contractor_ids i ON i.contractorName = c.name)) c WHERE c.name = r.txt) = 1)))
    + (SELECT COUNT(*) FROM _mig_in_receiver o WHERE NOT (COALESCE(typeof(o.receiver_text) = 'text' AND length(o.receiver_text) > 0 AND o.receiver_text = trim(o.receiver_text), 0) AND o.role IN ('retailer', 'contractor')
        AND EXISTS (SELECT 1 FROM (SELECT name, 'retailer' AS role, id AS legacy_id FROM (SELECT i.id AS id, r.name AS name FROM retailers r JOIN retailer_ids i ON i.retailerName = r.name)
    UNION ALL SELECT name, 'contractor', id FROM (SELECT i.id AS id, c.name AS name FROM contractors c JOIN contractor_ids i ON i.contractorName = c.name)) c WHERE c.role = o.role AND c.legacy_id = o.legacy_id)
        AND o.receiver_text IN (SELECT trim(receiver) FROM transactions)))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'bills:required_values', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM contractor_bills WHERE NOT (COALESCE(typeof(contractorName) = 'text' AND length(trim(contractorName)) > 0, 0) AND COALESCE(typeof(billDate) = 'text' AND billDate GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z', 0))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'bills:money_and_quantity_exactly_convertible', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM contractor_bills
    WHERE NOT (COALESCE(typeof(qty) IN ('integer', 'real') AND qty >= 0 AND qty <= 1000000 AND abs(qty * 1000 - round(qty * 1000)) < 0.001, 0) AND COALESCE(typeof(rate) IN ('integer', 'real') AND rate >= 0 AND rate * 100 <= 1000000000 AND abs(rate * 100 - round(rate * 100)) < 0.001, 0) AND COALESCE(typeof(totalAmount) IN ('integer', 'real') AND totalAmount >= 0 AND totalAmount * 100 <= 1000000000000 AND abs(totalAmount * 100 - round(totalAmount * 100)) < 0.001, 0))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'bills:project_links_valid', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM contractor_bills
    WHERE projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId NOT IN (SELECT id FROM projects))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'bills:contractor_resolved', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM contractor_bills WHERE trim(contractorName) NOT IN (SELECT name FROM (SELECT i.id AS id, c.name AS name FROM contractors c JOIN contractor_ids i ON i.contractorName = c.name))
    AND trim(contractorName) NOT IN (SELECT name FROM _mig_in_archived WHERE kind = 'contractor')) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'lookups:retailer_categories_no_case_variants', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM (SELECT 1 FROM
      (SELECT category AS v FROM retailers UNION SELECT column1 FROM (VALUES ('General'), ('Builders'), ('Electric'), ('Hardware'), ('Marbles'), ('Paint'), ('Plumbing'), ('Sanitaryware'), ('Steel'), ('Tiles'), ('Timber')))
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'lookups:provider_categories_no_case_variants', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM (SELECT 1 FROM
      (SELECT category AS v FROM contractors UNION SELECT serviceProviderCategory AS v FROM projects UNION SELECT column1 FROM (VALUES ('General'), ('Carpenter'), ('Electrician'), ('Mason'), ('Painter'), ('Plumber'), ('Tiler'), ('Welder')))
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'lookups:units_no_case_variants', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM (SELECT 1 FROM
      (SELECT unit AS v FROM project_estimations UNION SELECT column1 FROM (VALUES ('Bags'), ('Pcs'), ('VC'), ('Kg'), ('Ton')))
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'lookups:service_types_no_case_variants', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM (SELECT 1 FROM
      (SELECT serviceType AS v FROM projects UNION SELECT column1 FROM (VALUES ('Sq Ft'), ('Lump Sum'), ('Daily Rate')))
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'inputs:archived_entries_valid_and_used', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT
      (SELECT COUNT(*) FROM _mig_in_archived WHERE NOT COALESCE(typeof(name) = 'text' AND length(name) > 0 AND name = trim(name), 0))
    + (SELECT COUNT(*) FROM _mig_in_archived WHERE kind = 'retailer' AND (name IN (SELECT name FROM (SELECT i.id AS id, r.name AS name FROM retailers r JOIN retailer_ids i ON i.retailerName = r.name))
         OR name NOT IN (SELECT trim(retailerName) FROM materials)))
    + (SELECT COUNT(*) FROM _mig_in_archived WHERE kind = 'contractor' AND (name IN (SELECT name FROM (SELECT i.id AS id, c.name AS name FROM contractors c JOIN contractor_ids i ON i.contractorName = c.name))
         OR name NOT IN (SELECT trim(contractorName) FROM projects UNION SELECT trim(contractorName) FROM contractor_bills)))
    + (SELECT COUNT(*) FROM _mig_in_archived WHERE kind = 'material' AND (name IN (SELECT name FROM material_defaults)
         OR name NOT IN (SELECT trim(name) FROM materials UNION SELECT trim(materialName) FROM project_estimations)))
    + (SELECT COUNT(*) FROM _mig_in_archived WHERE kind = 'receiver'
         AND name NOT IN (SELECT trim(receiver) FROM transactions))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'inputs:operator_attestation', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT 1 - COALESCE((SELECT writes_stopped = 1 AND length(trim(backup_reference)) > 0
      AND backup_reference NOT LIKE 'REPLACE%' FROM _mig_in_operator WHERE id = 1), 0)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'gates:all_pre_gates_recorded', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT CASE WHEN (SELECT COUNT(*) FROM _mig_gate) = 38 THEN 0 ELSE 1 END) AS offending)
;
-- Move the legacy tables aside. They stay until the separate cleanup gate.
ALTER TABLE retailers RENAME TO legacy_retailers
;
ALTER TABLE contractors RENAME TO legacy_contractors
;
ALTER TABLE materials RENAME TO legacy_materials
;
ALTER TABLE transactions RENAME TO legacy_transactions
;
ALTER TABLE contractor_bills RENAME TO legacy_contractor_bills
;
ALTER TABLE projects RENAME TO legacy_projects
;
ALTER TABLE project_estimations RENAME TO legacy_project_estimations
;
-- Target schema (generated from schema.sql).
CREATE TABLE database_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
)
;
CREATE TABLE schema_migrations (
  version    INTEGER PRIMARY KEY CHECK (version > 0),
  name       TEXT NOT NULL,
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
)
;
CREATE TABLE seed_markers (
  name        TEXT PRIMARY KEY,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
)
;
CREATE TABLE migration_identity_map (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  migration    INTEGER NOT NULL,
  source_table TEXT NOT NULL,
  source_key   TEXT NOT NULL,
  target_table TEXT NOT NULL,
  target_id    INTEGER NOT NULL,
  basis        TEXT NOT NULL CHECK (basis IN (
                 'preserved_id', 'exact_name_match', 'reviewed_mapping', 'derived_lookup', 'catalog_seed',
                 'new_identity')),
  UNIQUE (migration, source_table, source_key, target_table)
)
;
CREATE TABLE retailer_categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(name) > 0 AND name = trim(name)),
  archived_at TEXT
)
;
CREATE TABLE service_provider_categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(name) > 0 AND name = trim(name)),
  archived_at TEXT
)
;
CREATE TABLE units (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(name) > 0 AND name = trim(name)),
  archived_at TEXT
)
;
CREATE TABLE service_types (
  id                              INTEGER PRIMARY KEY AUTOINCREMENT,
  name                            TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(name) > 0 AND name = trim(name)),
  applies_contractor_default_rate INTEGER NOT NULL DEFAULT 0 CHECK (applies_contractor_default_rate IN (0, 1)),
  archived_at                     TEXT
)
;
CREATE TABLE parties (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  display_name  TEXT NOT NULL CHECK (length(display_name) > 0 AND display_name = trim(display_name)),
  original_name TEXT NOT NULL,
  origin        TEXT NOT NULL DEFAULT 'user' CHECK (origin IN (
                  'user', 'legacy_retailer', 'legacy_contractor', 'legacy_provider', 'legacy_historical')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  archived_at   TEXT
)
;
CREATE INDEX idx_parties_display_name ON parties (display_name COLLATE NOCASE) WHERE archived_at IS NULL
;
CREATE TABLE retailers (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  party_id               INTEGER NOT NULL UNIQUE REFERENCES parties (id),
  category_id            INTEGER NOT NULL REFERENCES retailer_categories (id),
  default_delivery_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_delivery_paise BETWEEN 0 AND 1000000000),
  phone                  TEXT,
  archived_at            TEXT
)
;
CREATE INDEX idx_retailers_category ON retailers (category_id)
;
CREATE TABLE contractors (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  party_id           INTEGER NOT NULL UNIQUE REFERENCES parties (id),
  category_id        INTEGER NOT NULL REFERENCES service_provider_categories (id),
  default_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_rate_paise BETWEEN 0 AND 1000000000),
  phone              TEXT,
  archived_at        TEXT
)
;
CREATE INDEX idx_contractors_category ON contractors (category_id)
;
CREATE TABLE material_catalog (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  name                TEXT NOT NULL CHECK (length(name) > 0 AND name = trim(name)),
  default_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_price_paise BETWEEN 0 AND 1000000000),
  delivery_mode       TEXT NOT NULL DEFAULT 'flat' CHECK (delivery_mode IN ('flat', 'per_unit')),
  archived_at         TEXT
)
;
CREATE UNIQUE INDEX uq_material_catalog_active_name ON material_catalog (name COLLATE NOCASE) WHERE archived_at IS NULL
;
CREATE TABLE projects (
  id                             INTEGER PRIMARY KEY AUTOINCREMENT,
  name                           TEXT NOT NULL CHECK (length(trim(name)) > 0),
  contractor_id                  INTEGER NOT NULL REFERENCES contractors (id),
  contractor_name_snapshot       TEXT NOT NULL,
  service_type_id                INTEGER NOT NULL REFERENCES service_types (id),
  service_provider_category_id   INTEGER NOT NULL REFERENCES service_provider_categories (id),
  service_rate_paise             INTEGER NOT NULL CHECK (service_rate_paise BETWEEN 0 AND 1000000000),
  service_qty_milli              INTEGER NOT NULL CHECK (service_qty_milli BETWEEN 0 AND 1000000000),
  total_service_charge_paise     INTEGER NOT NULL CHECK (total_service_charge_paise BETWEEN 0 AND 1000000000000)
)
;
CREATE INDEX idx_projects_contractor ON projects (contractor_id)
;
CREATE TABLE project_estimations (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id        INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  material_id       INTEGER NOT NULL REFERENCES material_catalog (id),
  unit_id           INTEGER NOT NULL REFERENCES units (id),
  quantity_milli    INTEGER NOT NULL CHECK (quantity_milli BETWEEN 0 AND 1000000000),
  unit_price_paise  INTEGER NOT NULL DEFAULT 0 CHECK (unit_price_paise BETWEEN 0 AND 1000000000),
  total_cost_paise  INTEGER NOT NULL DEFAULT 0 CHECK (total_cost_paise BETWEEN 0 AND 1000000000000)
)
;
CREATE INDEX idx_estimations_project ON project_estimations (project_id)
;
CREATE INDEX idx_estimations_material ON project_estimations (material_id)
;
CREATE TABLE material_purchases (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  material_id             INTEGER NOT NULL REFERENCES material_catalog (id),
  retailer_id             INTEGER NOT NULL REFERENCES retailers (id),
  project_id              INTEGER REFERENCES projects (id) ON DELETE SET NULL,
  material_name_snapshot  TEXT NOT NULL,
  retailer_name_snapshot  TEXT NOT NULL,
  quantity_milli          INTEGER NOT NULL CHECK (quantity_milli BETWEEN 0 AND 1000000000),
  unit_price_paise        INTEGER NOT NULL CHECK (unit_price_paise BETWEEN 0 AND 1000000000),
  delivery_charge_paise   INTEGER NOT NULL DEFAULT 0 CHECK (delivery_charge_paise BETWEEN 0 AND 1000000000000),
  total_price_paise       INTEGER NOT NULL CHECK (total_price_paise BETWEEN 0 AND 1000000000000),
  delivery_date           TEXT NOT NULL CHECK (delivery_date GLOB
    '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
)
;
CREATE INDEX idx_purchases_project_date ON material_purchases (project_id, delivery_date)
;
CREATE INDEX idx_purchases_retailer ON material_purchases (retailer_id, delivery_date)
;
CREATE INDEX idx_purchases_material ON material_purchases (material_id)
;
CREATE TABLE transactions (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_party_id       INTEGER NOT NULL REFERENCES parties (id),
  receiver_party_id       INTEGER NOT NULL REFERENCES parties (id),
  project_id              INTEGER REFERENCES projects (id) ON DELETE SET NULL,
  provider_name_snapshot  TEXT NOT NULL,
  receiver_name_snapshot  TEXT NOT NULL,
  amount_paise            INTEGER NOT NULL CHECK (amount_paise BETWEEN 0 AND 1000000000000),
  date_time               TEXT NOT NULL CHECK (date_time GLOB
    '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
)
;
CREATE INDEX idx_transactions_project_date ON transactions (project_id, date_time)
;
CREATE INDEX idx_transactions_receiver ON transactions (receiver_party_id, date_time)
;
CREATE INDEX idx_transactions_provider ON transactions (provider_party_id)
;
CREATE TABLE contractor_bills (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  contractor_id            INTEGER NOT NULL REFERENCES contractors (id),
  project_id               INTEGER REFERENCES projects (id) ON DELETE SET NULL,
  contractor_name_snapshot TEXT NOT NULL,
  description              TEXT,
  quantity_milli           INTEGER NOT NULL CHECK (quantity_milli BETWEEN 0 AND 1000000000),
  rate_paise               INTEGER NOT NULL CHECK (rate_paise BETWEEN 0 AND 1000000000),
  amount_paise             INTEGER NOT NULL CHECK (amount_paise BETWEEN 0 AND 1000000000000),
  bill_date                TEXT NOT NULL CHECK (bill_date GLOB
    '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
)
;
CREATE INDEX idx_bills_contractor ON contractor_bills (contractor_id, bill_date)
;
CREATE INDEX idx_bills_project ON contractor_bills (project_id)
;
-- Lookup seeds and metadata (generated from schema.sql).
INSERT INTO database_meta (key, value) VALUES
  ('currency', 'INR'),
  ('money_unit', 'paise'),
  ('quantity_scale', '1000')
;
INSERT INTO retailer_categories (name) VALUES
  ('General'), ('Builders'), ('Electric'), ('Hardware'), ('Marbles'), ('Paint'),
  ('Plumbing'), ('Sanitaryware'), ('Steel'), ('Tiles'), ('Timber')
;
INSERT INTO service_provider_categories (name) VALUES
  ('General'), ('Carpenter'), ('Electrician'), ('Mason'), ('Painter'), ('Plumber'), ('Tiler'), ('Welder')
;
INSERT INTO units (name) VALUES ('Bags'), ('Pcs'), ('VC'), ('Kg'), ('Ton')
;
INSERT INTO service_types (name, applies_contractor_default_rate) VALUES
  ('Sq Ft', 1), ('Lump Sum', 0), ('Daily Rate', 0)
;
-- Lookup values found in legacy data that are not seeds.
INSERT INTO retailer_categories (name)
SELECT v FROM (SELECT category AS v FROM legacy_retailers) WHERE v NOT IN (SELECT name FROM retailer_categories) AND EXISTS (SELECT 1 FROM _mig_pass)
ORDER BY v
;
INSERT INTO service_provider_categories (name)
SELECT v FROM (SELECT category AS v FROM legacy_contractors UNION SELECT serviceProviderCategory AS v FROM legacy_projects) WHERE v NOT IN (SELECT name FROM service_provider_categories) AND EXISTS (SELECT 1 FROM _mig_pass)
ORDER BY v
;
INSERT INTO units (name)
SELECT v FROM (SELECT unit AS v FROM legacy_project_estimations) WHERE v NOT IN (SELECT name FROM units) AND EXISTS (SELECT 1 FROM _mig_pass)
ORDER BY v
;
INSERT INTO service_types (name)
SELECT v FROM (SELECT serviceType AS v FROM legacy_projects) WHERE v NOT IN (SELECT name FROM service_types) AND EXISTS (SELECT 1 FROM _mig_pass)
ORDER BY v
;
-- Party identities. Retailers first, then contractors, then reviewed historical identities and
-- providers, so IDs are deterministic.
CREATE TABLE _mig_party_plan (
  party_id INTEGER PRIMARY KEY,
  display_name TEXT NOT NULL,
  origin TEXT NOT NULL,
  source_table TEXT NOT NULL,
  source_key TEXT NOT NULL,
  UNIQUE (source_table, source_key)
)
;
INSERT INTO _mig_party_plan (party_id, display_name, origin, source_table, source_key)
SELECT ROW_NUMBER() OVER (ORDER BY rank, ord, source_key), display_name, origin, source_table, source_key
FROM (
  SELECT 1 AS rank, id AS ord, name AS display_name, 'legacy_retailer' AS origin, 'retailers' AS source_table, CAST(id AS TEXT) AS source_key FROM (SELECT i.id AS id, r.name AS name FROM legacy_retailers r JOIN retailer_ids i ON i.retailerName = r.name)
  UNION ALL SELECT 2, id, name, 'legacy_contractor', 'contractors', CAST(id AS TEXT) FROM (SELECT i.id AS id, c.name AS name FROM legacy_contractors c JOIN contractor_ids i ON i.contractorName = c.name)
  UNION ALL SELECT 3, 0, name, 'legacy_historical', '_mig_in_archived.retailer', name FROM _mig_in_archived WHERE kind = 'retailer'
  UNION ALL SELECT 4, 0, name, 'legacy_historical', '_mig_in_archived.contractor', name FROM _mig_in_archived WHERE kind = 'contractor'
  UNION ALL SELECT 5, 0, name, 'legacy_historical', '_mig_in_archived.receiver', name FROM _mig_in_archived WHERE kind = 'receiver'
  UNION ALL SELECT 6, 0, party_label, 'legacy_provider', '_mig_in_provider', party_label FROM (SELECT DISTINCT party_label FROM _mig_in_provider)
)
WHERE EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO parties (id, display_name, original_name, origin, archived_at)
SELECT party_id, display_name, display_name, origin,
  CASE WHEN source_table LIKE '\_mig\_in\_archived.%' ESCAPE '\' THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') END
FROM _mig_party_plan WHERE EXISTS (SELECT 1 FROM _mig_pass) ORDER BY party_id
;
-- Directory roles keep their public IDs. Reviewed historical entries get new IDs above the old sequence.
INSERT INTO retailers (id, party_id, category_id, default_delivery_paise, phone)
SELECT i.id, pp.party_id, (SELECT id FROM retailer_categories WHERE name = r.category), CAST(round(r.deliveryCharge * 100) AS INTEGER), r.phone
FROM legacy_retailers r JOIN retailer_ids i ON i.retailerName = r.name
JOIN _mig_party_plan pp ON pp.source_table = 'retailers' AND pp.source_key = CAST(i.id AS TEXT)
WHERE EXISTS (SELECT 1 FROM _mig_pass) ORDER BY i.id
;
INSERT INTO contractors (id, party_id, category_id, default_rate_paise, phone)
SELECT i.id, pp.party_id, (SELECT id FROM service_provider_categories WHERE name = c.category), CAST(round(c.sqftRate * 100) AS INTEGER), c.phone
FROM legacy_contractors c JOIN contractor_ids i ON i.contractorName = c.name
JOIN _mig_party_plan pp ON pp.source_table = 'contractors' AND pp.source_key = CAST(i.id AS TEXT)
WHERE EXISTS (SELECT 1 FROM _mig_pass) ORDER BY i.id
;
INSERT INTO retailers (id, party_id, category_id, default_delivery_paise, phone, archived_at)
SELECT base.v + ROW_NUMBER() OVER (ORDER BY pp.party_id), pp.party_id,
  (SELECT id FROM retailer_categories WHERE name = 'General'), 0, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM _mig_party_plan pp,
  (SELECT MAX(COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'retailer_ids'), 0),
              COALESCE((SELECT MAX(id) FROM retailer_ids), 0)) AS v) base
WHERE pp.source_table = '_mig_in_archived.retailer' AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO contractors (id, party_id, category_id, default_rate_paise, phone, archived_at)
SELECT base.v + ROW_NUMBER() OVER (ORDER BY pp.party_id), pp.party_id,
  (SELECT id FROM service_provider_categories WHERE name = 'General'), 0, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM _mig_party_plan pp,
  (SELECT MAX(COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'contractor_ids'), 0),
              COALESCE((SELECT MAX(id) FROM contractor_ids), 0)) AS v) base
WHERE pp.source_table = '_mig_in_archived.contractor' AND EXISTS (SELECT 1 FROM _mig_pass)
;
-- Material catalog from the old defaults (insertion order) plus reviewed historical materials.
INSERT INTO material_catalog (name, default_price_paise, delivery_mode, archived_at)
SELECT name, price_paise, CASE WHEN name IN (SELECT material_name FROM _mig_in_per_unit) THEN 'per_unit' ELSE 'flat' END, archived_at
FROM (
  SELECT name, CAST(round(price * 100) AS INTEGER) AS price_paise, NULL AS archived_at, 0 AS rank, rowid AS ord FROM material_defaults
  UNION ALL SELECT name, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 1, 0 FROM _mig_in_archived WHERE kind = 'material'
)
WHERE EXISTS (SELECT 1 FROM _mig_pass) ORDER BY rank, ord, name
;
-- Resolution tables: legacy text -> new ID. Used by the copy statements and kept for audit.
CREATE TABLE _mig_retailer_ref (source_text TEXT PRIMARY KEY, retailer_id INTEGER NOT NULL)
;
INSERT INTO _mig_retailer_ref (source_text, retailer_id)
SELECT p.display_name, r.id FROM retailers r JOIN parties p ON p.id = r.party_id WHERE EXISTS (SELECT 1 FROM _mig_pass)
;
CREATE TABLE _mig_contractor_ref (source_text TEXT PRIMARY KEY, contractor_id INTEGER NOT NULL)
;
INSERT INTO _mig_contractor_ref (source_text, contractor_id)
SELECT p.display_name, c.id FROM contractors c JOIN parties p ON p.id = c.party_id WHERE EXISTS (SELECT 1 FROM _mig_pass)
;
CREATE TABLE _mig_material_ref (source_text TEXT PRIMARY KEY, material_id INTEGER NOT NULL)
;
INSERT INTO _mig_material_ref (source_text, material_id) SELECT name, id FROM material_catalog WHERE EXISTS (SELECT 1 FROM _mig_pass)
;
CREATE TABLE _mig_provider_ref (source_text TEXT PRIMARY KEY, party_id INTEGER NOT NULL)
;
INSERT INTO _mig_provider_ref (source_text, party_id)
SELECT i.provider_text, pp.party_id FROM _mig_in_provider i
JOIN _mig_party_plan pp ON pp.source_table = '_mig_in_provider' AND pp.source_key = i.party_label WHERE EXISTS (SELECT 1 FROM _mig_pass)
;
CREATE TABLE _mig_receiver_ref (source_text TEXT PRIMARY KEY, party_id INTEGER NOT NULL, basis TEXT NOT NULL)
;
INSERT INTO _mig_receiver_ref (source_text, party_id, basis)
SELECT o.receiver_text,
  CASE o.role WHEN 'retailer' THEN (SELECT party_id FROM retailers WHERE id = o.legacy_id)
              ELSE (SELECT party_id FROM contractors WHERE id = o.legacy_id) END,
  'reviewed_mapping'
FROM _mig_in_receiver o WHERE EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO _mig_receiver_ref (source_text, party_id, basis)
SELECT a.name, pp.party_id, 'reviewed_mapping' FROM _mig_in_archived a
JOIN _mig_party_plan pp ON pp.source_table = '_mig_in_archived.receiver' AND pp.source_key = a.name
WHERE a.kind = 'receiver' AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO _mig_receiver_ref (source_text, party_id, basis)
SELECT d.name,
  CASE d.role WHEN 'retailer' THEN (SELECT party_id FROM retailers WHERE id = d.legacy_id)
              ELSE (SELECT party_id FROM contractors WHERE id = d.legacy_id) END,
  'exact_name_match'
FROM (SELECT name, 'retailer' AS role, id AS legacy_id FROM (SELECT i.id AS id, r.name AS name FROM legacy_retailers r JOIN retailer_ids i ON i.retailerName = r.name)
    UNION ALL SELECT name, 'contractor', id FROM (SELECT i.id AS id, c.name AS name FROM legacy_contractors c JOIN contractor_ids i ON i.contractorName = c.name)) d
WHERE d.name IN (SELECT trim(receiver) FROM legacy_transactions)
  AND d.name NOT IN (SELECT receiver_text FROM _mig_in_receiver)
  AND d.name NOT IN (SELECT name FROM _mig_in_archived WHERE kind = 'receiver')
  AND (SELECT COUNT(*) FROM (SELECT name, 'retailer' AS role, id AS legacy_id FROM (SELECT i.id AS id, r.name AS name FROM legacy_retailers r JOIN retailer_ids i ON i.retailerName = r.name)
    UNION ALL SELECT name, 'contractor', id FROM (SELECT i.id AS id, c.name AS name FROM legacy_contractors c JOIN contractor_ids i ON i.contractorName = c.name)) x WHERE x.name = d.name) = 1
  AND EXISTS (SELECT 1 FROM _mig_pass)
;
-- Projects, then everything that references them. IDs are preserved and recorded totals are copied, not recalculated.
INSERT INTO projects (id, name, contractor_id, contractor_name_snapshot, service_type_id, service_provider_category_id,
  service_rate_paise, service_qty_milli, total_service_charge_paise)
SELECT p.id, p.name, cr.contractor_id, p.contractorName,
  (SELECT id FROM service_types WHERE name = p.serviceType),
  (SELECT id FROM service_provider_categories WHERE name = p.serviceProviderCategory),
  CAST(round(p.serviceRate * 100) AS INTEGER), CAST(round(p.serviceQty * 1000) AS INTEGER), CAST(round(p.totalServiceCharge * 100) AS INTEGER)
FROM legacy_projects p JOIN _mig_contractor_ref cr ON cr.source_text = trim(p.contractorName)
WHERE EXISTS (SELECT 1 FROM _mig_pass) ORDER BY p.id
;
INSERT INTO project_estimations (id, project_id, material_id, unit_id, quantity_milli, unit_price_paise, total_cost_paise)
SELECT e.id, e.projectId, mr.material_id, (SELECT id FROM units WHERE name = e.unit),
  CAST(round(e.qty * 1000) AS INTEGER), CAST(round(e.unitPrice * 100) AS INTEGER), CAST(round(e.totalCost * 100) AS INTEGER)
FROM legacy_project_estimations e JOIN _mig_material_ref mr ON mr.source_text = trim(e.materialName)
WHERE EXISTS (SELECT 1 FROM _mig_pass) ORDER BY e.id
;
INSERT INTO material_purchases (id, material_id, retailer_id, project_id, material_name_snapshot, retailer_name_snapshot,
  quantity_milli, unit_price_paise, delivery_charge_paise, total_price_paise, delivery_date)
SELECT m.id, mr.material_id, rr.retailer_id, m.projectId, m.name, m.retailerName,
  CAST(round(m.qty * 1000) AS INTEGER), CAST(round(m.unitPrice * 100) AS INTEGER), CAST(round(m.deliveryCharge * 100) AS INTEGER), CAST(round(m.totalPrice * 100) AS INTEGER), m.deliveryDate
FROM legacy_materials m
JOIN _mig_material_ref mr ON mr.source_text = trim(m.name)
JOIN _mig_retailer_ref rr ON rr.source_text = trim(m.retailerName)
WHERE EXISTS (SELECT 1 FROM _mig_pass) ORDER BY m.id
;
INSERT INTO transactions (id, provider_party_id, receiver_party_id, project_id, provider_name_snapshot, receiver_name_snapshot,
  amount_paise, date_time)
SELECT t.id, pr.party_id, rr.party_id, t.projectId, t.provider, t.receiver, CAST(round(t.amount * 100) AS INTEGER), t.dateTime
FROM legacy_transactions t
JOIN _mig_provider_ref pr ON pr.source_text = trim(t.provider)
JOIN _mig_receiver_ref rr ON rr.source_text = trim(t.receiver)
WHERE EXISTS (SELECT 1 FROM _mig_pass) ORDER BY t.id
;
INSERT INTO contractor_bills (id, contractor_id, project_id, contractor_name_snapshot, description,
  quantity_milli, rate_paise, amount_paise, bill_date)
SELECT b.id, cr.contractor_id, b.projectId, b.contractorName, b.projectDesc,
  CAST(round(b.qty * 1000) AS INTEGER), CAST(round(b.rate * 100) AS INTEGER), CAST(round(b.totalAmount * 100) AS INTEGER), b.billDate
FROM legacy_contractor_bills b JOIN _mig_contractor_ref cr ON cr.source_text = trim(b.contractorName)
WHERE EXISTS (SELECT 1 FROM _mig_pass) ORDER BY b.id
;
-- Never reuse an ID the old tables had already issued.
INSERT INTO sqlite_sequence (name, seq) SELECT 'retailers', 0 WHERE EXISTS (SELECT 1 FROM _mig_pass)
  AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'retailers')
;
UPDATE sqlite_sequence SET seq = MAX(seq, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'retailer_ids'), 0))
WHERE name = 'retailers' AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO sqlite_sequence (name, seq) SELECT 'contractors', 0 WHERE EXISTS (SELECT 1 FROM _mig_pass)
  AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'contractors')
;
UPDATE sqlite_sequence SET seq = MAX(seq, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'contractor_ids'), 0))
WHERE name = 'contractors' AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO sqlite_sequence (name, seq) SELECT 'projects', 0 WHERE EXISTS (SELECT 1 FROM _mig_pass)
  AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'projects')
;
UPDATE sqlite_sequence SET seq = MAX(seq, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'legacy_projects'), 0))
WHERE name = 'projects' AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO sqlite_sequence (name, seq) SELECT 'project_estimations', 0 WHERE EXISTS (SELECT 1 FROM _mig_pass)
  AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'project_estimations')
;
UPDATE sqlite_sequence SET seq = MAX(seq, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'legacy_project_estimations'), 0))
WHERE name = 'project_estimations' AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO sqlite_sequence (name, seq) SELECT 'material_purchases', 0 WHERE EXISTS (SELECT 1 FROM _mig_pass)
  AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'material_purchases')
;
UPDATE sqlite_sequence SET seq = MAX(seq, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'legacy_materials'), 0))
WHERE name = 'material_purchases' AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO sqlite_sequence (name, seq) SELECT 'transactions', 0 WHERE EXISTS (SELECT 1 FROM _mig_pass)
  AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'transactions')
;
UPDATE sqlite_sequence SET seq = MAX(seq, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'legacy_transactions'), 0))
WHERE name = 'transactions' AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO sqlite_sequence (name, seq) SELECT 'contractor_bills', 0 WHERE EXISTS (SELECT 1 FROM _mig_pass)
  AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'contractor_bills')
;
UPDATE sqlite_sequence SET seq = MAX(seq, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'legacy_contractor_bills'), 0))
WHERE name = 'contractor_bills' AND EXISTS (SELECT 1 FROM _mig_pass)
;
-- Markers, metadata and the identity audit trail.
INSERT INTO seed_markers (name) SELECT name FROM app_migrations WHERE EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO seed_markers (name) SELECT 'material-catalog-defaults-v1' WHERE EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO database_meta (key, value) SELECT 'migration_1_backup_reference', backup_reference FROM _mig_in_operator WHERE EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'retailers', CAST(id AS TEXT), 'retailers', id, 'preserved_id' FROM (SELECT i.id AS id, r.name AS name FROM legacy_retailers r JOIN retailer_ids i ON i.retailerName = r.name) WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'contractors', CAST(id AS TEXT), 'contractors', id, 'preserved_id' FROM (SELECT i.id AS id, c.name AS name FROM legacy_contractors c JOIN contractor_ids i ON i.contractorName = c.name) WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, source_table, source_key, 'parties', party_id,
  CASE WHEN source_table IN ('retailers', 'contractors') THEN 'new_identity' ELSE 'reviewed_mapping' END FROM _mig_party_plan WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'material_defaults', name, 'material_catalog', id, 'catalog_seed' FROM material_catalog
  WHERE name IN (SELECT name FROM material_defaults) AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'purchase_or_estimation_material_name', source_text, 'material_catalog', material_id, 'exact_name_match' FROM _mig_material_ref WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'purchase_retailer_name', source_text, 'retailers', retailer_id, 'exact_name_match' FROM _mig_retailer_ref WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'project_or_bill_contractor_name', source_text, 'contractors', contractor_id, 'exact_name_match' FROM _mig_contractor_ref WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'transaction_provider_text', source_text, 'parties', party_id, 'reviewed_mapping' FROM _mig_provider_ref WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'transaction_receiver_text', source_text, 'parties', party_id, basis FROM _mig_receiver_ref WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'legacy_retailers.category', v, 'retailer_categories', (SELECT id FROM retailer_categories WHERE name = v), 'derived_lookup'
FROM (SELECT DISTINCT category AS v FROM legacy_retailers) WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'legacy_contractors.category', v, 'service_provider_categories', (SELECT id FROM service_provider_categories WHERE name = v), 'derived_lookup'
FROM (SELECT DISTINCT category AS v FROM legacy_contractors) WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'legacy_projects.serviceProviderCategory', v, 'service_provider_categories', (SELECT id FROM service_provider_categories WHERE name = v), 'derived_lookup'
FROM (SELECT DISTINCT serviceProviderCategory AS v FROM legacy_projects) WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'legacy_projects.serviceType', v, 'service_types', (SELECT id FROM service_types WHERE name = v), 'derived_lookup'
FROM (SELECT DISTINCT serviceType AS v FROM legacy_projects) WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)
SELECT 1, 'legacy_project_estimations.unit', v, 'units', (SELECT id FROM units WHERE name = v), 'derived_lookup'
FROM (SELECT DISTINCT unit AS v FROM legacy_project_estimations) WHERE 1 = 1 AND EXISTS (SELECT 1 FROM _mig_pass)
;
-- Post-copy gates: counts, preserved IDs, every migrated value, every resolved identity, foreign keys.
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:ids_preserved_purchases', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT (SELECT COUNT(*) FROM (SELECT id FROM legacy_materials EXCEPT SELECT id FROM material_purchases))
    + (SELECT COUNT(*) FROM (SELECT id FROM material_purchases EXCEPT SELECT id FROM legacy_materials))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:ids_preserved_transactions', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT (SELECT COUNT(*) FROM (SELECT id FROM legacy_transactions EXCEPT SELECT id FROM transactions))
    + (SELECT COUNT(*) FROM (SELECT id FROM transactions EXCEPT SELECT id FROM legacy_transactions))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:ids_preserved_estimations', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT (SELECT COUNT(*) FROM (SELECT id FROM legacy_project_estimations EXCEPT SELECT id FROM project_estimations))
    + (SELECT COUNT(*) FROM (SELECT id FROM project_estimations EXCEPT SELECT id FROM legacy_project_estimations))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:ids_preserved_projects', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT (SELECT COUNT(*) FROM (SELECT id FROM legacy_projects EXCEPT SELECT id FROM projects))
    + (SELECT COUNT(*) FROM (SELECT id FROM projects EXCEPT SELECT id FROM legacy_projects))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:ids_preserved_bills', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT (SELECT COUNT(*) FROM (SELECT id FROM legacy_contractor_bills EXCEPT SELECT id FROM contractor_bills))
    + (SELECT COUNT(*) FROM (SELECT id FROM contractor_bills EXCEPT SELECT id FROM legacy_contractor_bills))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:ids_preserved_directories', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT
      (SELECT COUNT(*) FROM (SELECT id FROM (SELECT i.id AS id, r.name AS name FROM legacy_retailers r JOIN retailer_ids i ON i.retailerName = r.name) EXCEPT SELECT id FROM retailers WHERE archived_at IS NULL))
    + (SELECT COUNT(*) FROM (SELECT id FROM retailers WHERE archived_at IS NULL EXCEPT SELECT id FROM (SELECT i.id AS id, r.name AS name FROM legacy_retailers r JOIN retailer_ids i ON i.retailerName = r.name)))
    + (SELECT COUNT(*) FROM (SELECT id FROM (SELECT i.id AS id, c.name AS name FROM legacy_contractors c JOIN contractor_ids i ON i.contractorName = c.name) EXCEPT SELECT id FROM contractors WHERE archived_at IS NULL))
    + (SELECT COUNT(*) FROM (SELECT id FROM contractors WHERE archived_at IS NULL EXCEPT SELECT id FROM (SELECT i.id AS id, c.name AS name FROM legacy_contractors c JOIN contractor_ids i ON i.contractorName = c.name)))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:directory_values_match', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM (SELECT i.id AS id, r.name AS name FROM legacy_retailers r JOIN retailer_ids i ON i.retailerName = r.name) i JOIN legacy_retailers r ON r.name = i.name
    LEFT JOIN retailers n ON n.id = i.id LEFT JOIN parties p ON p.id = n.party_id LEFT JOIN retailer_categories c ON c.id = n.category_id
    WHERE NOT COALESCE(p.display_name = r.name AND p.original_name = r.name AND c.name = r.category
      AND n.default_delivery_paise = CAST(round(r.deliveryCharge * 100) AS INTEGER) AND n.phone IS r.phone AND n.archived_at IS NULL, 0)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:contractor_values_match', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM (SELECT i.id AS id, c.name AS name FROM legacy_contractors c JOIN contractor_ids i ON i.contractorName = c.name) i JOIN legacy_contractors r ON r.name = i.name
    LEFT JOIN contractors n ON n.id = i.id LEFT JOIN parties p ON p.id = n.party_id LEFT JOIN service_provider_categories c ON c.id = n.category_id
    WHERE NOT COALESCE(p.display_name = r.name AND p.original_name = r.name AND c.name = r.category
      AND n.default_rate_paise = CAST(round(r.sqftRate * 100) AS INTEGER) AND n.phone IS r.phone AND n.archived_at IS NULL, 0)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:catalog_values_match', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM material_defaults d LEFT JOIN material_catalog c ON c.name = d.name
    WHERE NOT COALESCE(c.default_price_paise = CAST(round(d.price * 100) AS INTEGER) AND c.archived_at IS NULL
      AND c.delivery_mode = CASE WHEN d.name IN (SELECT material_name FROM _mig_in_per_unit) THEN 'per_unit' ELSE 'flat' END, 0)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:catalog_row_count', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT (SELECT COUNT(*) FROM material_catalog)
    - (SELECT COUNT(*) FROM material_defaults) - (SELECT COUNT(*) FROM _mig_in_archived WHERE kind = 'material')) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:party_row_count', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT (SELECT COUNT(*) FROM parties) - (SELECT COUNT(*) FROM _mig_party_plan)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:purchase_values_match', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM legacy_materials m LEFT JOIN material_purchases n ON n.id = m.id
    LEFT JOIN material_catalog c ON c.id = n.material_id LEFT JOIN retailers r ON r.id = n.retailer_id LEFT JOIN parties p ON p.id = r.party_id
    WHERE NOT COALESCE(c.name = trim(m.name) AND p.display_name = trim(m.retailerName) AND n.project_id IS m.projectId
      AND n.material_name_snapshot = m.name AND n.retailer_name_snapshot = m.retailerName
      AND n.quantity_milli = CAST(round(m.qty * 1000) AS INTEGER) AND n.unit_price_paise = CAST(round(m.unitPrice * 100) AS INTEGER)
      AND n.delivery_charge_paise = CAST(round(m.deliveryCharge * 100) AS INTEGER) AND n.total_price_paise = CAST(round(m.totalPrice * 100) AS INTEGER)
      AND n.delivery_date = m.deliveryDate, 0)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:estimation_values_match', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM legacy_project_estimations e LEFT JOIN project_estimations n ON n.id = e.id
    LEFT JOIN material_catalog c ON c.id = n.material_id LEFT JOIN units u ON u.id = n.unit_id
    WHERE NOT COALESCE(c.name = trim(e.materialName) AND u.name = e.unit AND n.project_id = e.projectId
      AND n.quantity_milli = CAST(round(e.qty * 1000) AS INTEGER) AND n.unit_price_paise = CAST(round(e.unitPrice * 100) AS INTEGER)
      AND n.total_cost_paise = CAST(round(e.totalCost * 100) AS INTEGER), 0)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:project_values_match', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM legacy_projects p LEFT JOIN projects n ON n.id = p.id
    LEFT JOIN contractors k ON k.id = n.contractor_id LEFT JOIN parties kp ON kp.id = k.party_id
    LEFT JOIN service_types st ON st.id = n.service_type_id LEFT JOIN service_provider_categories sc ON sc.id = n.service_provider_category_id
    WHERE NOT COALESCE(n.name = p.name AND kp.display_name = trim(p.contractorName) AND n.contractor_name_snapshot = p.contractorName
      AND st.name = p.serviceType AND sc.name = p.serviceProviderCategory
      AND n.service_rate_paise = CAST(round(p.serviceRate * 100) AS INTEGER) AND n.service_qty_milli = CAST(round(p.serviceQty * 1000) AS INTEGER)
      AND n.total_service_charge_paise = CAST(round(p.totalServiceCharge * 100) AS INTEGER), 0)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:transaction_values_match', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM legacy_transactions t LEFT JOIN transactions n ON n.id = t.id
    LEFT JOIN _mig_receiver_ref rr ON rr.source_text = trim(t.receiver) LEFT JOIN parties rp ON rp.id = n.receiver_party_id
    LEFT JOIN _mig_in_provider ip ON ip.provider_text = trim(t.provider) LEFT JOIN parties pp ON pp.id = n.provider_party_id
    WHERE NOT COALESCE(pp.display_name = ip.party_label AND n.receiver_party_id = rr.party_id
      AND (rr.basis = 'reviewed_mapping' OR rp.display_name = trim(t.receiver))
      AND n.project_id IS t.projectId AND n.provider_name_snapshot = t.provider AND n.receiver_name_snapshot = t.receiver
      AND n.amount_paise = CAST(round(t.amount * 100) AS INTEGER) AND n.date_time = t.dateTime, 0)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:bill_values_match', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM legacy_contractor_bills b LEFT JOIN contractor_bills n ON n.id = b.id
    LEFT JOIN contractors k ON k.id = n.contractor_id LEFT JOIN parties kp ON kp.id = k.party_id
    WHERE NOT COALESCE(kp.display_name = trim(b.contractorName) AND n.project_id IS b.projectId
      AND n.contractor_name_snapshot = b.contractorName AND n.description IS b.projectDesc
      AND n.quantity_milli = CAST(round(b.qty * 1000) AS INTEGER) AND n.rate_paise = CAST(round(b.rate * 100) AS INTEGER)
      AND n.amount_paise = CAST(round(b.totalAmount * 100) AS INTEGER) AND n.bill_date = b.billDate, 0)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:monetary_totals_reconcile', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT
      abs((SELECT COALESCE(SUM(total_price_paise), 0) FROM material_purchases) - (SELECT COALESCE(SUM(CAST(round(totalPrice * 100) AS INTEGER)), 0) FROM legacy_materials))
    + abs((SELECT COALESCE(SUM(amount_paise), 0) FROM transactions) - (SELECT COALESCE(SUM(CAST(round(amount * 100) AS INTEGER)), 0) FROM legacy_transactions))
    + abs((SELECT COALESCE(SUM(total_cost_paise), 0) FROM project_estimations) - (SELECT COALESCE(SUM(CAST(round(totalCost * 100) AS INTEGER)), 0) FROM legacy_project_estimations))
    + abs((SELECT COALESCE(SUM(total_service_charge_paise), 0) FROM projects) - (SELECT COALESCE(SUM(CAST(round(totalServiceCharge * 100) AS INTEGER)), 0) FROM legacy_projects))
    + abs((SELECT COALESCE(SUM(amount_paise), 0) FROM contractor_bills) - (SELECT COALESCE(SUM(CAST(round(totalAmount * 100) AS INTEGER)), 0) FROM legacy_contractor_bills))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:sequences_not_reduced', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT COUNT(*) FROM (VALUES ('retailers', 'retailer_ids'), ('contractors', 'contractor_ids'),
      ('projects', 'legacy_projects'), ('project_estimations', 'legacy_project_estimations'),
      ('material_purchases', 'legacy_materials'), ('transactions', 'legacy_transactions'), ('contractor_bills', 'legacy_contractor_bills')) s
    WHERE COALESCE((SELECT seq FROM sqlite_sequence WHERE name = s.column1), 0) < COALESCE((SELECT seq FROM sqlite_sequence WHERE name = s.column2), 0)) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:foreign_keys_clean', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT (SELECT COUNT(*) FROM pragma_foreign_key_check('parties')) + (SELECT COUNT(*) FROM pragma_foreign_key_check('retailers')) + (SELECT COUNT(*) FROM pragma_foreign_key_check('contractors')) + (SELECT COUNT(*) FROM pragma_foreign_key_check('material_catalog')) + (SELECT COUNT(*) FROM pragma_foreign_key_check('projects')) + (SELECT COUNT(*) FROM pragma_foreign_key_check('project_estimations')) + (SELECT COUNT(*) FROM pragma_foreign_key_check('material_purchases')) + (SELECT COUNT(*) FROM pragma_foreign_key_check('transactions')) + (SELECT COUNT(*) FROM pragma_foreign_key_check('contractor_bills'))) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:integrity_check', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT CASE WHEN (SELECT integrity_check FROM pragma_integrity_check LIMIT 1) = 'ok' THEN 0 ELSE 1 END) AS offending)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:all_gates_recorded', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT CASE WHEN (SELECT COUNT(*) FROM _mig_gate) = 59 THEN 0 ELSE 1 END) AS offending)
;
-- Record the schema version only when every gate passed, then check it was written.
INSERT INTO schema_migrations (version, name) SELECT 1, 'id-based-schema' WHERE EXISTS (SELECT 1 FROM _mig_pass)
;
INSERT INTO _mig_gate (name, ok, detail)
SELECT 'post:version_recorded', CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (SELECT CASE WHEN EXISTS (SELECT 1 FROM schema_migrations WHERE version = 1) THEN 0 ELSE 1 END) AS offending)
;
COMMIT
;
SELECT 'COMMIT was reached. Confirm with 05_verify_report.sql in a new console session.' AS result
;
