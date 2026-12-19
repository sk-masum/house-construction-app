-- 01_inventory_report.sql  READ ONLY. Safe to run at any time, in the production console.
-- One result table. Every row whose status is STOP must be resolved before continuing.
-- Rows whose status is REVIEW list identities that need a reviewed entry in
-- tools/reviewed-inputs.json (or an operator decision). INFO rows record counts to compare
-- with 05_verify_report.sql. Nothing here depends on the reviewed inputs.
SELECT check_name, status, offending FROM (
  SELECT 'schema:foreign_keys_enforced' AS check_name, CASE WHEN (SELECT 1 - COALESCE((SELECT foreign_keys FROM pragma_foreign_keys), 0)) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT 1 - COALESCE((SELECT foreign_keys FROM pragma_foreign_keys), 0)) AS offending
  UNION ALL
  SELECT 'schema:migration_not_already_applied' AS check_name, CASE WHEN (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('database_meta', 'schema_migrations', 'seed_markers', 'migration_identity_map', 'retailer_categories', 'service_provider_categories', 'units', 'service_types', 'parties', 'idx_parties_display_name', 'idx_retailers_category', 'idx_contractors_category', 'material_catalog', 'uq_material_catalog_active_name', 'idx_projects_contractor', 'idx_estimations_project', 'idx_estimations_material', 'material_purchases', 'idx_purchases_project_date', 'idx_purchases_retailer', 'idx_purchases_material', 'idx_transactions_project_date', 'idx_transactions_receiver', 'idx_transactions_provider', 'idx_bills_contractor', 'idx_bills_project') OR name LIKE 'legacy\_%' ESCAPE '\') = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('database_meta', 'schema_migrations', 'seed_markers', 'migration_identity_map', 'retailer_categories', 'service_provider_categories', 'units', 'service_types', 'parties', 'idx_parties_display_name', 'idx_retailers_category', 'idx_contractors_category', 'material_catalog', 'uq_material_catalog_active_name', 'idx_projects_contractor', 'idx_estimations_project', 'idx_estimations_material', 'material_purchases', 'idx_purchases_project_date', 'idx_purchases_retailer', 'idx_purchases_material', 'idx_transactions_project_date', 'idx_transactions_receiver', 'idx_transactions_provider', 'idx_bills_contractor', 'idx_bills_project') OR name LIKE 'legacy\_%' ESCAPE '\') AS offending
  UNION ALL
  SELECT 'schema:legacy_object_inventory' AS check_name, CASE WHEN (SELECT
      (SELECT COUNT(*) FROM (SELECT type, name FROM sqlite_master
         WHERE name NOT LIKE 'sqlite\_%' ESCAPE '\' AND name NOT LIKE '\_mig\_%' ESCAPE '\'
         EXCEPT SELECT column1, column2 FROM (VALUES ('table', 'app_migrations'), ('table', 'builders'), ('table', 'contractor_bills'), ('table', 'contractor_ids'), ('table', 'contractors'), ('table', 'material_defaults'), ('table', 'materials'), ('table', 'project_estimations'), ('table', 'projects'), ('table', 'retailer_ids'), ('table', 'retailers'), ('table', 'transactions'), ('trigger', 'contractor_ids_delete'), ('trigger', 'contractor_ids_insert'), ('trigger', 'contractor_ids_rename'), ('trigger', 'retailer_ids_delete'), ('trigger', 'retailer_ids_insert'), ('trigger', 'retailer_ids_rename'))))
    + (SELECT COUNT(*) FROM (SELECT column1, column2 FROM (VALUES ('table', 'app_migrations'), ('table', 'builders'), ('table', 'contractor_bills'), ('table', 'contractor_ids'), ('table', 'contractors'), ('table', 'material_defaults'), ('table', 'materials'), ('table', 'project_estimations'), ('table', 'projects'), ('table', 'retailer_ids'), ('table', 'retailers'), ('table', 'transactions'), ('trigger', 'contractor_ids_delete'), ('trigger', 'contractor_ids_insert'), ('trigger', 'contractor_ids_rename'), ('trigger', 'retailer_ids_delete'), ('trigger', 'retailer_ids_insert'), ('trigger', 'retailer_ids_rename'))
         EXCEPT SELECT type, name FROM sqlite_master))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT
      (SELECT COUNT(*) FROM (SELECT type, name FROM sqlite_master
         WHERE name NOT LIKE 'sqlite\_%' ESCAPE '\' AND name NOT LIKE '\_mig\_%' ESCAPE '\'
         EXCEPT SELECT column1, column2 FROM (VALUES ('table', 'app_migrations'), ('table', 'builders'), ('table', 'contractor_bills'), ('table', 'contractor_ids'), ('table', 'contractors'), ('table', 'material_defaults'), ('table', 'materials'), ('table', 'project_estimations'), ('table', 'projects'), ('table', 'retailer_ids'), ('table', 'retailers'), ('table', 'transactions'), ('trigger', 'contractor_ids_delete'), ('trigger', 'contractor_ids_insert'), ('trigger', 'contractor_ids_rename'), ('trigger', 'retailer_ids_delete'), ('trigger', 'retailer_ids_insert'), ('trigger', 'retailer_ids_rename'))))
    + (SELECT COUNT(*) FROM (SELECT column1, column2 FROM (VALUES ('table', 'app_migrations'), ('table', 'builders'), ('table', 'contractor_bills'), ('table', 'contractor_ids'), ('table', 'contractors'), ('table', 'material_defaults'), ('table', 'materials'), ('table', 'project_estimations'), ('table', 'projects'), ('table', 'retailer_ids'), ('table', 'retailers'), ('table', 'transactions'), ('trigger', 'contractor_ids_delete'), ('trigger', 'contractor_ids_insert'), ('trigger', 'contractor_ids_rename'), ('trigger', 'retailer_ids_delete'), ('trigger', 'retailer_ids_insert'), ('trigger', 'retailer_ids_rename'))
         EXCEPT SELECT type, name FROM sqlite_master))) AS offending
  UNION ALL
  SELECT 'schema:legacy_object_sql_unchanged' AS check_name, CASE WHEN (SELECT COUNT(*) FROM (VALUES ('app_migrations', 'CREATETABLEapp_migrations(nameTEXTPRIMARYKEY)'), ('builders', 'CREATETABLEbuilders(nameTEXTPRIMARYKEY,deliveryChargeREALNOTNULLDEFAULT0CHECK(deliveryCharge>=0))'), ('contractor_bills', 'CREATETABLEcontractor_bills(idINTEGERPRIMARYKEYAUTOINCREMENT,contractorNameTEXT,projectDescTEXT,qtyREAL,rateREAL,totalAmountREAL,billDateTEXT,projectIdINTEGERDEFAULTNULL)'), ('contractor_ids', 'CREATETABLEcontractor_ids(idINTEGERPRIMARYKEYAUTOINCREMENT,contractorNameTEXTNOTNULLUNIQUE)'), ('contractors', 'CREATETABLEcontractors(nameTEXTPRIMARYKEY,sqftRateREALNOTNULLDEFAULT0CHECK(sqftRate>=0),categoryTEXTNOTNULLDEFAULT''General'',phoneTEXT)'), ('material_defaults', 'CREATETABLEmaterial_defaults(nameTEXTPRIMARYKEY,priceREAL)'), ('materials', 'CREATETABLEmaterials(idINTEGERPRIMARYKEYAUTOINCREMENT,nameTEXT,qtyREAL,unitPriceREAL,totalPriceREAL,deliveryDateTEXT,retailerNameTEXT,deliveryChargeREALDEFAULT0,projectIdINTEGERDEFAULTNULL)'), ('project_estimations', 'CREATETABLEproject_estimations(idINTEGERPRIMARYKEYAUTOINCREMENT,projectIdINTEGER,materialNameTEXT,qtyREAL,unitTEXT,unitPriceREALDEFAULT0,totalCostREALDEFAULT0,FOREIGNKEY(projectId)REFERENCESprojects(id)ONDELETECASCADE)'), ('projects', 'CREATETABLEprojects(idINTEGERPRIMARYKEYAUTOINCREMENT,nameTEXT,contractorNameTEXT,serviceTypeTEXT,serviceRateREAL,serviceQtyREAL,totalServiceChargeREAL,serviceProviderCategoryTEXTDEFAULT''General'')'), ('retailer_ids', 'CREATETABLEretailer_ids(idINTEGERPRIMARYKEYAUTOINCREMENT,retailerNameTEXTNOTNULLUNIQUE)'), ('retailers', 'CREATETABLE"retailers"(nameTEXTPRIMARYKEY,deliveryChargeREALNOTNULLDEFAULT0CHECK(deliveryCharge>=0),phoneTEXT,categoryTEXTNOTNULLDEFAULT''General'')'), ('transactions', 'CREATETABLEtransactions(idINTEGERPRIMARYKEYAUTOINCREMENT,amountREAL,dateTimeTEXT,providerTEXT,receiverTEXT,projectIdINTEGERDEFAULTNULL)'), ('contractor_ids_delete', 'CREATETRIGGERcontractor_ids_deleteAFTERDELETEONcontractorsBEGINDELETEFROMcontractor_idsWHEREcontractorName=OLD.nameEND'), ('contractor_ids_insert', 'CREATETRIGGERcontractor_ids_insertAFTERINSERTONcontractorsBEGININSERTINTOcontractor_ids(contractorName)VALUES(NEW.name)END'), ('contractor_ids_rename', 'CREATETRIGGERcontractor_ids_renameAFTERUPDATEOFnameONcontractorsWHENOLD.name<>NEW.nameBEGINUPDATEcontractor_idsSETcontractorName=NEW.nameWHEREcontractorName=OLD.nameEND'), ('retailer_ids_delete', 'CREATETRIGGERretailer_ids_deleteAFTERDELETEONretailersBEGINDELETEFROMretailer_idsWHEREretailerName=OLD.nameEND'), ('retailer_ids_insert', 'CREATETRIGGERretailer_ids_insertAFTERINSERTONretailersBEGININSERTINTOretailer_ids(retailerName)VALUES(NEW.name)END'), ('retailer_ids_rename', 'CREATETRIGGERretailer_ids_renameAFTERUPDATEOFnameONretailersWHENOLD.name<>NEW.nameBEGINUPDATEretailer_idsSETretailerName=NEW.nameWHEREretailerName=OLD.nameEND')) e
    WHERE NOT EXISTS (SELECT 1 FROM sqlite_master m WHERE m.name = e.column1 AND replace(replace(replace(replace(replace(m.sql, ' ', ''), char(10), ''), char(13), ''), char(9), ''), char(59), '') = e.column2)) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM (VALUES ('app_migrations', 'CREATETABLEapp_migrations(nameTEXTPRIMARYKEY)'), ('builders', 'CREATETABLEbuilders(nameTEXTPRIMARYKEY,deliveryChargeREALNOTNULLDEFAULT0CHECK(deliveryCharge>=0))'), ('contractor_bills', 'CREATETABLEcontractor_bills(idINTEGERPRIMARYKEYAUTOINCREMENT,contractorNameTEXT,projectDescTEXT,qtyREAL,rateREAL,totalAmountREAL,billDateTEXT,projectIdINTEGERDEFAULTNULL)'), ('contractor_ids', 'CREATETABLEcontractor_ids(idINTEGERPRIMARYKEYAUTOINCREMENT,contractorNameTEXTNOTNULLUNIQUE)'), ('contractors', 'CREATETABLEcontractors(nameTEXTPRIMARYKEY,sqftRateREALNOTNULLDEFAULT0CHECK(sqftRate>=0),categoryTEXTNOTNULLDEFAULT''General'',phoneTEXT)'), ('material_defaults', 'CREATETABLEmaterial_defaults(nameTEXTPRIMARYKEY,priceREAL)'), ('materials', 'CREATETABLEmaterials(idINTEGERPRIMARYKEYAUTOINCREMENT,nameTEXT,qtyREAL,unitPriceREAL,totalPriceREAL,deliveryDateTEXT,retailerNameTEXT,deliveryChargeREALDEFAULT0,projectIdINTEGERDEFAULTNULL)'), ('project_estimations', 'CREATETABLEproject_estimations(idINTEGERPRIMARYKEYAUTOINCREMENT,projectIdINTEGER,materialNameTEXT,qtyREAL,unitTEXT,unitPriceREALDEFAULT0,totalCostREALDEFAULT0,FOREIGNKEY(projectId)REFERENCESprojects(id)ONDELETECASCADE)'), ('projects', 'CREATETABLEprojects(idINTEGERPRIMARYKEYAUTOINCREMENT,nameTEXT,contractorNameTEXT,serviceTypeTEXT,serviceRateREAL,serviceQtyREAL,totalServiceChargeREAL,serviceProviderCategoryTEXTDEFAULT''General'')'), ('retailer_ids', 'CREATETABLEretailer_ids(idINTEGERPRIMARYKEYAUTOINCREMENT,retailerNameTEXTNOTNULLUNIQUE)'), ('retailers', 'CREATETABLE"retailers"(nameTEXTPRIMARYKEY,deliveryChargeREALNOTNULLDEFAULT0CHECK(deliveryCharge>=0),phoneTEXT,categoryTEXTNOTNULLDEFAULT''General'')'), ('transactions', 'CREATETABLEtransactions(idINTEGERPRIMARYKEYAUTOINCREMENT,amountREAL,dateTimeTEXT,providerTEXT,receiverTEXT,projectIdINTEGERDEFAULTNULL)'), ('contractor_ids_delete', 'CREATETRIGGERcontractor_ids_deleteAFTERDELETEONcontractorsBEGINDELETEFROMcontractor_idsWHEREcontractorName=OLD.nameEND'), ('contractor_ids_insert', 'CREATETRIGGERcontractor_ids_insertAFTERINSERTONcontractorsBEGININSERTINTOcontractor_ids(contractorName)VALUES(NEW.name)END'), ('contractor_ids_rename', 'CREATETRIGGERcontractor_ids_renameAFTERUPDATEOFnameONcontractorsWHENOLD.name<>NEW.nameBEGINUPDATEcontractor_idsSETcontractorName=NEW.nameWHEREcontractorName=OLD.nameEND'), ('retailer_ids_delete', 'CREATETRIGGERretailer_ids_deleteAFTERDELETEONretailersBEGINDELETEFROMretailer_idsWHEREretailerName=OLD.nameEND'), ('retailer_ids_insert', 'CREATETRIGGERretailer_ids_insertAFTERINSERTONretailersBEGININSERTINTOretailer_ids(retailerName)VALUES(NEW.name)END'), ('retailer_ids_rename', 'CREATETRIGGERretailer_ids_renameAFTERUPDATEOFnameONretailersWHENOLD.name<>NEW.nameBEGINUPDATEretailer_idsSETretailerName=NEW.nameWHEREretailerName=OLD.nameEND')) e
    WHERE NOT EXISTS (SELECT 1 FROM sqlite_master m WHERE m.name = e.column1 AND replace(replace(replace(replace(replace(m.sql, ' ', ''), char(10), ''), char(13), ''), char(9), ''), char(59), '') = e.column2)) AS offending
  UNION ALL
  SELECT 'legacy:builders_empty' AS check_name, CASE WHEN (SELECT COUNT(*) FROM builders) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM builders) AS offending
  UNION ALL
  SELECT 'legacy:marker_names_known' AS check_name, CASE WHEN (SELECT COUNT(*) FROM app_migrations WHERE name NOT IN ('directory-defaults-v1', 'add-contractor-category-v1', 'add-project-service-category-v1')) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM app_migrations WHERE name NOT IN ('directory-defaults-v1', 'add-contractor-category-v1', 'add-project-service-category-v1')) AS offending
  UNION ALL
  SELECT 'legacy:directory_ids_consistent' AS check_name, CASE WHEN (SELECT
      (SELECT COUNT(*) FROM retailers r LEFT JOIN retailer_ids i ON i.retailerName = r.name WHERE i.id IS NULL)
    + (SELECT COUNT(*) FROM retailer_ids i LEFT JOIN retailers r ON r.name = i.retailerName WHERE r.name IS NULL)
    + (SELECT COUNT(*) FROM contractors c LEFT JOIN contractor_ids i ON i.contractorName = c.name WHERE i.id IS NULL)
    + (SELECT COUNT(*) FROM contractor_ids i LEFT JOIN contractors c ON c.name = i.contractorName WHERE c.name IS NULL)) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT
      (SELECT COUNT(*) FROM retailers r LEFT JOIN retailer_ids i ON i.retailerName = r.name WHERE i.id IS NULL)
    + (SELECT COUNT(*) FROM retailer_ids i LEFT JOIN retailers r ON r.name = i.retailerName WHERE r.name IS NULL)
    + (SELECT COUNT(*) FROM contractors c LEFT JOIN contractor_ids i ON i.contractorName = c.name WHERE i.id IS NULL)
    + (SELECT COUNT(*) FROM contractor_ids i LEFT JOIN contractors c ON c.name = i.contractorName WHERE c.name IS NULL)) AS offending
  UNION ALL
  SELECT 'directory:names_clean_and_unique' AS check_name, CASE WHEN (SELECT
      (SELECT COUNT(*) FROM retailers WHERE NOT COALESCE(typeof(name) = 'text' AND length(name) > 0 AND name = trim(name), 0))
    + (SELECT COUNT(*) FROM contractors WHERE NOT COALESCE(typeof(name) = 'text' AND length(name) > 0 AND name = trim(name), 0))
    + (SELECT COUNT(*) FROM (SELECT 1 FROM retailers GROUP BY lower(name) HAVING COUNT(*) > 1))
    + (SELECT COUNT(*) FROM (SELECT 1 FROM contractors GROUP BY lower(name) HAVING COUNT(*) > 1))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT
      (SELECT COUNT(*) FROM retailers WHERE NOT COALESCE(typeof(name) = 'text' AND length(name) > 0 AND name = trim(name), 0))
    + (SELECT COUNT(*) FROM contractors WHERE NOT COALESCE(typeof(name) = 'text' AND length(name) > 0 AND name = trim(name), 0))
    + (SELECT COUNT(*) FROM (SELECT 1 FROM retailers GROUP BY lower(name) HAVING COUNT(*) > 1))
    + (SELECT COUNT(*) FROM (SELECT 1 FROM contractors GROUP BY lower(name) HAVING COUNT(*) > 1))) AS offending
  UNION ALL
  SELECT 'directory:rates_exactly_convertible' AS check_name, CASE WHEN (SELECT
      (SELECT COUNT(*) FROM retailers WHERE NOT COALESCE(typeof(deliveryCharge) IN ('integer', 'real') AND deliveryCharge >= 0 AND deliveryCharge * 100 <= 1000000000 AND abs(deliveryCharge * 100 - round(deliveryCharge * 100)) < 0.001, 0))
    + (SELECT COUNT(*) FROM contractors WHERE NOT COALESCE(typeof(sqftRate) IN ('integer', 'real') AND sqftRate >= 0 AND sqftRate * 100 <= 1000000000 AND abs(sqftRate * 100 - round(sqftRate * 100)) < 0.001, 0))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT
      (SELECT COUNT(*) FROM retailers WHERE NOT COALESCE(typeof(deliveryCharge) IN ('integer', 'real') AND deliveryCharge >= 0 AND deliveryCharge * 100 <= 1000000000 AND abs(deliveryCharge * 100 - round(deliveryCharge * 100)) < 0.001, 0))
    + (SELECT COUNT(*) FROM contractors WHERE NOT COALESCE(typeof(sqftRate) IN ('integer', 'real') AND sqftRate >= 0 AND sqftRate * 100 <= 1000000000 AND abs(sqftRate * 100 - round(sqftRate * 100)) < 0.001, 0))) AS offending
  UNION ALL
  SELECT 'directory:categories_clean' AS check_name, CASE WHEN (SELECT
      (SELECT COUNT(*) FROM retailers WHERE NOT COALESCE(typeof(category) = 'text' AND length(category) > 0 AND category = trim(category), 0))
    + (SELECT COUNT(*) FROM contractors WHERE NOT COALESCE(typeof(category) = 'text' AND length(category) > 0 AND category = trim(category), 0))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT
      (SELECT COUNT(*) FROM retailers WHERE NOT COALESCE(typeof(category) = 'text' AND length(category) > 0 AND category = trim(category), 0))
    + (SELECT COUNT(*) FROM contractors WHERE NOT COALESCE(typeof(category) = 'text' AND length(category) > 0 AND category = trim(category), 0))) AS offending
  UNION ALL
  SELECT 'catalog:default_names_clean_and_unique' AS check_name, CASE WHEN (SELECT
      (SELECT COUNT(*) FROM material_defaults WHERE NOT COALESCE(typeof(name) = 'text' AND length(name) > 0 AND name = trim(name), 0))
    + (SELECT COUNT(*) FROM (SELECT 1 FROM material_defaults GROUP BY lower(name) HAVING COUNT(*) > 1))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT
      (SELECT COUNT(*) FROM material_defaults WHERE NOT COALESCE(typeof(name) = 'text' AND length(name) > 0 AND name = trim(name), 0))
    + (SELECT COUNT(*) FROM (SELECT 1 FROM material_defaults GROUP BY lower(name) HAVING COUNT(*) > 1))) AS offending
  UNION ALL
  SELECT 'catalog:default_prices_exactly_convertible' AS check_name, CASE WHEN (SELECT COUNT(*) FROM material_defaults WHERE NOT COALESCE(typeof(price) IN ('integer', 'real') AND price >= 0 AND price * 100 <= 1000000000 AND abs(price * 100 - round(price * 100)) < 0.001, 0)) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM material_defaults WHERE NOT COALESCE(typeof(price) IN ('integer', 'real') AND price >= 0 AND price * 100 <= 1000000000 AND abs(price * 100 - round(price * 100)) < 0.001, 0)) AS offending
  UNION ALL
  SELECT 'purchases:required_values' AS check_name, CASE WHEN (SELECT COUNT(*) FROM materials WHERE NOT (COALESCE(typeof(name) = 'text' AND length(trim(name)) > 0, 0) AND COALESCE(typeof(retailerName) = 'text' AND length(trim(retailerName)) > 0, 0) AND COALESCE(typeof(deliveryDate) = 'text' AND deliveryDate GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z', 0))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM materials WHERE NOT (COALESCE(typeof(name) = 'text' AND length(trim(name)) > 0, 0) AND COALESCE(typeof(retailerName) = 'text' AND length(trim(retailerName)) > 0, 0) AND COALESCE(typeof(deliveryDate) = 'text' AND deliveryDate GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z', 0))) AS offending
  UNION ALL
  SELECT 'purchases:money_and_quantity_exactly_convertible' AS check_name, CASE WHEN (SELECT COUNT(*) FROM materials
    WHERE NOT (COALESCE(typeof(qty) IN ('integer', 'real') AND qty >= 0 AND qty <= 1000000 AND abs(qty * 1000 - round(qty * 1000)) < 0.001, 0) AND COALESCE(typeof(unitPrice) IN ('integer', 'real') AND unitPrice >= 0 AND unitPrice * 100 <= 1000000000 AND abs(unitPrice * 100 - round(unitPrice * 100)) < 0.001, 0) AND COALESCE(typeof(deliveryCharge) IN ('integer', 'real') AND deliveryCharge >= 0 AND deliveryCharge * 100 <= 1000000000000 AND abs(deliveryCharge * 100 - round(deliveryCharge * 100)) < 0.001, 0) AND COALESCE(typeof(totalPrice) IN ('integer', 'real') AND totalPrice >= 0 AND totalPrice * 100 <= 1000000000000 AND abs(totalPrice * 100 - round(totalPrice * 100)) < 0.001, 0))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM materials
    WHERE NOT (COALESCE(typeof(qty) IN ('integer', 'real') AND qty >= 0 AND qty <= 1000000 AND abs(qty * 1000 - round(qty * 1000)) < 0.001, 0) AND COALESCE(typeof(unitPrice) IN ('integer', 'real') AND unitPrice >= 0 AND unitPrice * 100 <= 1000000000 AND abs(unitPrice * 100 - round(unitPrice * 100)) < 0.001, 0) AND COALESCE(typeof(deliveryCharge) IN ('integer', 'real') AND deliveryCharge >= 0 AND deliveryCharge * 100 <= 1000000000000 AND abs(deliveryCharge * 100 - round(deliveryCharge * 100)) < 0.001, 0) AND COALESCE(typeof(totalPrice) IN ('integer', 'real') AND totalPrice >= 0 AND totalPrice * 100 <= 1000000000000 AND abs(totalPrice * 100 - round(totalPrice * 100)) < 0.001, 0))) AS offending
  UNION ALL
  SELECT 'purchases:project_links_valid' AS check_name, CASE WHEN (SELECT COUNT(*) FROM materials
    WHERE projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId NOT IN (SELECT id FROM projects))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM materials
    WHERE projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId NOT IN (SELECT id FROM projects))) AS offending
  UNION ALL
  SELECT 'estimations:required_values' AS check_name, CASE WHEN (SELECT COUNT(*) FROM project_estimations
    WHERE NOT (COALESCE(typeof(materialName) = 'text' AND length(trim(materialName)) > 0, 0) AND COALESCE(typeof(unit) = 'text' AND length(unit) > 0 AND unit = trim(unit), 0) AND typeof(projectId) = 'integer'
      AND projectId IN (SELECT id FROM projects))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM project_estimations
    WHERE NOT (COALESCE(typeof(materialName) = 'text' AND length(trim(materialName)) > 0, 0) AND COALESCE(typeof(unit) = 'text' AND length(unit) > 0 AND unit = trim(unit), 0) AND typeof(projectId) = 'integer'
      AND projectId IN (SELECT id FROM projects))) AS offending
  UNION ALL
  SELECT 'estimations:money_and_quantity_exactly_convertible' AS check_name, CASE WHEN (SELECT COUNT(*) FROM project_estimations
    WHERE NOT (COALESCE(typeof(qty) IN ('integer', 'real') AND qty >= 0 AND qty <= 1000000 AND abs(qty * 1000 - round(qty * 1000)) < 0.001, 0) AND COALESCE(typeof(unitPrice) IN ('integer', 'real') AND unitPrice >= 0 AND unitPrice * 100 <= 1000000000 AND abs(unitPrice * 100 - round(unitPrice * 100)) < 0.001, 0) AND COALESCE(typeof(totalCost) IN ('integer', 'real') AND totalCost >= 0 AND totalCost * 100 <= 1000000000000 AND abs(totalCost * 100 - round(totalCost * 100)) < 0.001, 0))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM project_estimations
    WHERE NOT (COALESCE(typeof(qty) IN ('integer', 'real') AND qty >= 0 AND qty <= 1000000 AND abs(qty * 1000 - round(qty * 1000)) < 0.001, 0) AND COALESCE(typeof(unitPrice) IN ('integer', 'real') AND unitPrice >= 0 AND unitPrice * 100 <= 1000000000 AND abs(unitPrice * 100 - round(unitPrice * 100)) < 0.001, 0) AND COALESCE(typeof(totalCost) IN ('integer', 'real') AND totalCost >= 0 AND totalCost * 100 <= 1000000000000 AND abs(totalCost * 100 - round(totalCost * 100)) < 0.001, 0))) AS offending
  UNION ALL
  SELECT 'projects:required_values' AS check_name, CASE WHEN (SELECT COUNT(*) FROM projects
    WHERE NOT (COALESCE(typeof(name) = 'text' AND length(trim(name)) > 0, 0) AND COALESCE(typeof(contractorName) = 'text' AND length(trim(contractorName)) > 0, 0) AND COALESCE(typeof(serviceType) = 'text' AND length(serviceType) > 0 AND serviceType = trim(serviceType), 0) AND COALESCE(typeof(serviceProviderCategory) = 'text' AND length(serviceProviderCategory) > 0 AND serviceProviderCategory = trim(serviceProviderCategory), 0))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM projects
    WHERE NOT (COALESCE(typeof(name) = 'text' AND length(trim(name)) > 0, 0) AND COALESCE(typeof(contractorName) = 'text' AND length(trim(contractorName)) > 0, 0) AND COALESCE(typeof(serviceType) = 'text' AND length(serviceType) > 0 AND serviceType = trim(serviceType), 0) AND COALESCE(typeof(serviceProviderCategory) = 'text' AND length(serviceProviderCategory) > 0 AND serviceProviderCategory = trim(serviceProviderCategory), 0))) AS offending
  UNION ALL
  SELECT 'projects:money_and_quantity_exactly_convertible' AS check_name, CASE WHEN (SELECT COUNT(*) FROM projects
    WHERE NOT (COALESCE(typeof(serviceRate) IN ('integer', 'real') AND serviceRate >= 0 AND serviceRate * 100 <= 1000000000 AND abs(serviceRate * 100 - round(serviceRate * 100)) < 0.001, 0) AND COALESCE(typeof(serviceQty) IN ('integer', 'real') AND serviceQty >= 0 AND serviceQty <= 1000000 AND abs(serviceQty * 1000 - round(serviceQty * 1000)) < 0.001, 0) AND COALESCE(typeof(totalServiceCharge) IN ('integer', 'real') AND totalServiceCharge >= 0 AND totalServiceCharge * 100 <= 1000000000000 AND abs(totalServiceCharge * 100 - round(totalServiceCharge * 100)) < 0.001, 0))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM projects
    WHERE NOT (COALESCE(typeof(serviceRate) IN ('integer', 'real') AND serviceRate >= 0 AND serviceRate * 100 <= 1000000000 AND abs(serviceRate * 100 - round(serviceRate * 100)) < 0.001, 0) AND COALESCE(typeof(serviceQty) IN ('integer', 'real') AND serviceQty >= 0 AND serviceQty <= 1000000 AND abs(serviceQty * 1000 - round(serviceQty * 1000)) < 0.001, 0) AND COALESCE(typeof(totalServiceCharge) IN ('integer', 'real') AND totalServiceCharge >= 0 AND totalServiceCharge * 100 <= 1000000000000 AND abs(totalServiceCharge * 100 - round(totalServiceCharge * 100)) < 0.001, 0))) AS offending
  UNION ALL
  SELECT 'transactions:required_values' AS check_name, CASE WHEN (SELECT COUNT(*) FROM transactions
    WHERE NOT (COALESCE(typeof(amount) IN ('integer', 'real') AND amount >= 0 AND amount * 100 <= 1000000000000 AND abs(amount * 100 - round(amount * 100)) < 0.001, 0) AND COALESCE(typeof(dateTime) = 'text' AND dateTime GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z', 0) AND COALESCE(typeof(provider) = 'text' AND length(trim(provider)) > 0, 0) AND COALESCE(typeof(receiver) = 'text' AND length(trim(receiver)) > 0, 0))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM transactions
    WHERE NOT (COALESCE(typeof(amount) IN ('integer', 'real') AND amount >= 0 AND amount * 100 <= 1000000000000 AND abs(amount * 100 - round(amount * 100)) < 0.001, 0) AND COALESCE(typeof(dateTime) = 'text' AND dateTime GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z', 0) AND COALESCE(typeof(provider) = 'text' AND length(trim(provider)) > 0, 0) AND COALESCE(typeof(receiver) = 'text' AND length(trim(receiver)) > 0, 0))) AS offending
  UNION ALL
  SELECT 'transactions:project_links_valid' AS check_name, CASE WHEN (SELECT COUNT(*) FROM transactions
    WHERE projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId NOT IN (SELECT id FROM projects))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM transactions
    WHERE projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId NOT IN (SELECT id FROM projects))) AS offending
  UNION ALL
  SELECT 'bills:required_values' AS check_name, CASE WHEN (SELECT COUNT(*) FROM contractor_bills WHERE NOT (COALESCE(typeof(contractorName) = 'text' AND length(trim(contractorName)) > 0, 0) AND COALESCE(typeof(billDate) = 'text' AND billDate GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z', 0))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM contractor_bills WHERE NOT (COALESCE(typeof(contractorName) = 'text' AND length(trim(contractorName)) > 0, 0) AND COALESCE(typeof(billDate) = 'text' AND billDate GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z', 0))) AS offending
  UNION ALL
  SELECT 'bills:money_and_quantity_exactly_convertible' AS check_name, CASE WHEN (SELECT COUNT(*) FROM contractor_bills
    WHERE NOT (COALESCE(typeof(qty) IN ('integer', 'real') AND qty >= 0 AND qty <= 1000000 AND abs(qty * 1000 - round(qty * 1000)) < 0.001, 0) AND COALESCE(typeof(rate) IN ('integer', 'real') AND rate >= 0 AND rate * 100 <= 1000000000 AND abs(rate * 100 - round(rate * 100)) < 0.001, 0) AND COALESCE(typeof(totalAmount) IN ('integer', 'real') AND totalAmount >= 0 AND totalAmount * 100 <= 1000000000000 AND abs(totalAmount * 100 - round(totalAmount * 100)) < 0.001, 0))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM contractor_bills
    WHERE NOT (COALESCE(typeof(qty) IN ('integer', 'real') AND qty >= 0 AND qty <= 1000000 AND abs(qty * 1000 - round(qty * 1000)) < 0.001, 0) AND COALESCE(typeof(rate) IN ('integer', 'real') AND rate >= 0 AND rate * 100 <= 1000000000 AND abs(rate * 100 - round(rate * 100)) < 0.001, 0) AND COALESCE(typeof(totalAmount) IN ('integer', 'real') AND totalAmount >= 0 AND totalAmount * 100 <= 1000000000000 AND abs(totalAmount * 100 - round(totalAmount * 100)) < 0.001, 0))) AS offending
  UNION ALL
  SELECT 'bills:project_links_valid' AS check_name, CASE WHEN (SELECT COUNT(*) FROM contractor_bills
    WHERE projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId NOT IN (SELECT id FROM projects))) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM contractor_bills
    WHERE projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId NOT IN (SELECT id FROM projects))) AS offending
  UNION ALL
  SELECT 'lookups:retailer_categories_no_case_variants' AS check_name, CASE WHEN (SELECT COUNT(*) FROM (SELECT 1 FROM
      (SELECT category AS v FROM retailers UNION SELECT column1 FROM (VALUES ('General'), ('Builders'), ('Electric'), ('Hardware'), ('Marbles'), ('Paint'), ('Plumbing'), ('Sanitaryware'), ('Steel'), ('Tiles'), ('Timber')))
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM (SELECT 1 FROM
      (SELECT category AS v FROM retailers UNION SELECT column1 FROM (VALUES ('General'), ('Builders'), ('Electric'), ('Hardware'), ('Marbles'), ('Paint'), ('Plumbing'), ('Sanitaryware'), ('Steel'), ('Tiles'), ('Timber')))
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)) AS offending
  UNION ALL
  SELECT 'lookups:provider_categories_no_case_variants' AS check_name, CASE WHEN (SELECT COUNT(*) FROM (SELECT 1 FROM
      (SELECT category AS v FROM contractors UNION SELECT serviceProviderCategory AS v FROM projects UNION SELECT column1 FROM (VALUES ('General'), ('Carpenter'), ('Electrician'), ('Mason'), ('Painter'), ('Plumber'), ('Tiler'), ('Welder')))
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM (SELECT 1 FROM
      (SELECT category AS v FROM contractors UNION SELECT serviceProviderCategory AS v FROM projects UNION SELECT column1 FROM (VALUES ('General'), ('Carpenter'), ('Electrician'), ('Mason'), ('Painter'), ('Plumber'), ('Tiler'), ('Welder')))
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)) AS offending
  UNION ALL
  SELECT 'lookups:units_no_case_variants' AS check_name, CASE WHEN (SELECT COUNT(*) FROM (SELECT 1 FROM
      (SELECT unit AS v FROM project_estimations UNION SELECT column1 FROM (VALUES ('Bags'), ('Pcs'), ('VC'), ('Kg'), ('Ton')))
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM (SELECT 1 FROM
      (SELECT unit AS v FROM project_estimations UNION SELECT column1 FROM (VALUES ('Bags'), ('Pcs'), ('VC'), ('Kg'), ('Ton')))
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)) AS offending
  UNION ALL
  SELECT 'lookups:service_types_no_case_variants' AS check_name, CASE WHEN (SELECT COUNT(*) FROM (SELECT 1 FROM
      (SELECT serviceType AS v FROM projects UNION SELECT column1 FROM (VALUES ('Sq Ft'), ('Lump Sum'), ('Daily Rate')))
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)) = 0 THEN 'OK' ELSE 'STOP' END AS status, (SELECT COUNT(*) FROM (SELECT 1 FROM
      (SELECT serviceType AS v FROM projects UNION SELECT column1 FROM (VALUES ('Sq Ft'), ('Lump Sum'), ('Daily Rate')))
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)) AS offending

UNION ALL SELECT 'info:count:' || name, 'INFO', n FROM (
  SELECT 'materials' AS name, COUNT(*) AS n FROM materials
  UNION ALL SELECT 'transactions', COUNT(*) FROM transactions
  UNION ALL SELECT 'project_estimations', COUNT(*) FROM project_estimations
  UNION ALL SELECT 'projects', COUNT(*) FROM projects
  UNION ALL SELECT 'contractor_bills', COUNT(*) FROM contractor_bills
  UNION ALL SELECT 'retailers', COUNT(*) FROM retailers
  UNION ALL SELECT 'contractors', COUNT(*) FROM contractors
  UNION ALL SELECT 'material_defaults', COUNT(*) FROM material_defaults)

UNION ALL SELECT 'review:provider_text_needs_mapping:' || txt, 'REVIEW', n FROM (
  SELECT trim(provider) AS txt, COUNT(*) AS n FROM transactions GROUP BY trim(provider))
UNION ALL SELECT 'review:receiver_not_exactly_one_directory_match:' || txt, 'REVIEW', n FROM (
  SELECT trim(receiver) AS txt, (SELECT COUNT(*) FROM (SELECT name, 'retailer' AS role, id AS legacy_id FROM (SELECT i.id AS id, r.name AS name FROM retailers r JOIN retailer_ids i ON i.retailerName = r.name)
    UNION ALL SELECT name, 'contractor', id FROM (SELECT i.id AS id, c.name AS name FROM contractors c JOIN contractor_ids i ON i.contractorName = c.name)) c WHERE c.name = trim(t.receiver)) AS n
  FROM transactions t GROUP BY trim(receiver)) WHERE n <> 1
UNION ALL SELECT 'review:purchase_retailer_not_in_directory:' || txt, 'REVIEW', n FROM (
  SELECT trim(retailerName) AS txt, COUNT(*) AS n FROM materials
  WHERE trim(retailerName) NOT IN (SELECT name FROM (SELECT i.id AS id, r.name AS name FROM retailers r JOIN retailer_ids i ON i.retailerName = r.name)) GROUP BY 1)
UNION ALL SELECT 'review:material_name_not_in_defaults:' || txt, 'REVIEW', n FROM (
  SELECT txt, COUNT(*) AS n FROM (SELECT trim(name) AS txt FROM materials UNION ALL SELECT trim(materialName) FROM project_estimations)
  WHERE txt NOT IN (SELECT name FROM material_defaults) GROUP BY txt)
UNION ALL SELECT 'review:project_contractor_not_in_directory:' || txt, 'REVIEW', n FROM (
  SELECT txt, COUNT(*) AS n FROM (SELECT trim(contractorName) AS txt FROM projects UNION ALL SELECT trim(contractorName) FROM contractor_bills)
  WHERE txt NOT IN (SELECT name FROM (SELECT i.id AS id, c.name AS name FROM contractors c JOIN contractor_ids i ON i.contractorName = c.name)) GROUP BY txt)
UNION ALL SELECT 'review:legacy_per_unit_delivery_rule:' || name, 'REVIEW', 1 FROM material_defaults
  WHERE lower(trim(name)) IN ('sand', 'stone')
)
ORDER BY CASE status WHEN 'STOP' THEN 0 WHEN 'REVIEW' THEN 1 WHEN 'OK' THEN 2 ELSE 3 END, check_name
;
