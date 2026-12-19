# Cleanup inventory: legacy objects → replacement

Scope: the schema inspected on the live database before migration 001 (12 tables, 6 triggers, no
explicit indexes). "Old readers/writers" are the code paths of the previous app release.
**Decision** legend: *migrate* = data moves to the new object, the legacy object is removed only by
`06_cleanup.sql`; *retain* = kept in the target schema; *remove* = dropped by the separately approved
cleanup after verification. Nothing is removed by `04_migrate.sql`: the legacy tables are only renamed
to `legacy_*` and stay available for verification and recovery until cleanup.

An empty table, or a field that one screen does not read, was not treated as disposable on its own.

## Tables

| Legacy object | Replacement | Old readers | Old writers | Decision |
| --- | --- | --- | --- | --- |
| `retailers` (`name` PK, `deliveryCharge`, `phone`, `category`) | `retailers` (`id`, `party_id`, `category_id`, `default_delivery_paise`, `phone`, `archived_at`) + `parties.display_name` | DirectoryService (lists, rename), RetailerService, MaterialsComponent, TransactionsComponent | DirectoryService save/rename/delete | migrate. Public ID = old `retailer_ids.id`. Legacy table kept as `legacy_retailers` until cleanup |
| `contractors` (`name` PK, `sqftRate`, `category`, `phone`) | `contractors` (`id`, `party_id`, `category_id`, `default_rate_paise`, `phone`, `archived_at`) | DirectoryService, ServiceProviderService, WorksComponent | DirectoryService | migrate (public ID = old `contractor_ids.id`) |
| `retailer_ids`, `contractor_ids` (name → ID) | the IDs are now the primary keys of `retailers` / `contractors` | DirectoryService (every list and detail page) | the six triggers | remove at cleanup, **after** IDs were copied and verified (`post:ids_preserved_directories`, `post:directory_values_match`) |
| 6 triggers (`*_ids_insert`, `*_ids_rename`, `*_ids_delete`) | none needed (IDs are keys) | n/a | maintain the two ID tables | remove with their tables at cleanup |
| `materials` (purchases) | `material_purchases` | MaterialService, RetailerService history, BackupService export, dashboard | MaterialService, DirectoryService rename, BackupService import, ProjectService delete (project link) | migrate, IDs preserved |
| `material_defaults` (`name` PK, `price`) | `material_catalog` (`id`, `name`, `default_price_paise`, `delivery_mode`, `archived_at`) | MaterialService defaults, WorksComponent, MaterialManager | MaterialService, CoreDb seeding | migrate; superseded only after every name and price was copied and verified (`post:catalog_values_match`) |
| `transactions` | `transactions` (provider/receiver party IDs, `project_id`) | TransactionService, dashboard, directory history | TransactionService, DirectoryService rename, BackupService import | migrate, IDs preserved |
| `contractor_bills` | `contractor_bills` (`contractor_id`) | ServiceProviderService history, ProjectService delete | none in the current app (empty when inspected) | **retain** and migrate. The app still reads it for provider history and project deletion |
| `projects` | `projects` (`contractor_id`, lookup IDs, paise/milli) | ProjectService, dashboard, ServiceProviderService | ProjectService, BackupService import | migrate, IDs preserved |
| `project_estimations` | `project_estimations` (`material_id`, `unit_id`) | ProjectService, dashboard | ProjectService, BackupService import | migrate, IDs preserved |
| `app_migrations` (markers) | `seed_markers` | CoreDb startup seeding | CoreDb startup | migrate (all three markers transferred, `material-catalog-defaults-v1` added); remove after verification |
| `builders` | none | `retailer-migration` only (legacy rename) | none | removal candidate **only if still empty** at cutover. `legacy:builders_empty` stops a populated table; `06_cleanup.sql` re-checks it |

## Columns

| Legacy column | New column / object | Notes |
| --- | --- | --- |
| `materials.name`, `materials.retailerName` | `material_id` → `material_catalog`, `retailer_id` → `retailers`; text kept as `material_name_snapshot`, `retailer_name_snapshot` | resolved by exact (trimmed) name against the directory/defaults, or a reviewed archived identity |
| `materials.qty` | `quantity_milli` | 3 decimals, exact |
| `materials.unitPrice` / `deliveryCharge` / `totalPrice` | `unit_price_paise` / `delivery_charge_paise` / `total_price_paise` | `REAL` → exact paise or the gate stops; recorded total copied, never recalculated |
| `materials.deliveryDate`, `transactions.dateTime`, `contractor_bills.billDate` | `delivery_date`, `date_time`, `bill_date` | same ISO text, now checked by pattern |
| `materials.projectId`, `transactions.projectId`, `contractor_bills.projectId` | `project_id` FK, `ON DELETE SET NULL` | nullable links preserved; orphans stop the migration |
| `transactions.provider` (free text) | `provider_party_id` → `parties`; text kept as `provider_name_snapshot` | each distinct text is a reviewed party |
| `transactions.receiver` (free text) | `receiver_party_id` → `parties` | exact unique match to a retailer/contractor, or reviewed override/archived identity |
| `projects.contractorName` | `contractor_id` NOT NULL; `contractor_name_snapshot` | |
| `projects.serviceType`, `serviceProviderCategory` | `service_type_id`, `service_provider_category_id` | lookup rows derived from distinct legacy values |
| `projects.serviceRate`, `serviceQty`, `totalServiceCharge` | `service_rate_paise`, `service_qty_milli`, `total_service_charge_paise` | recorded terms, not recalculated from directory defaults |
| `project_estimations.materialName`, `unit` | `material_id`, `unit_id` | |
| `project_estimations.qty`, `unitPrice`, `totalCost` | `quantity_milli`, `unit_price_paise`, `total_cost_paise` | |
| `retailers.category`, `contractors.category` | `category_id` → `retailer_categories` / `service_provider_categories` | custom values preserved as lookup rows |
| `retailers.deliveryCharge`, `contractors.sqftRate` | `default_delivery_paise`, `default_rate_paise` | |
| `contractor_bills.contractorName`, `projectDesc`, `qty`, `rate`, `totalAmount` | `contractor_id`, `description`, `quantity_milli`, `rate_paise`, `amount_paise` | |
| name-based delivery rule (`isDeliveryPerUnit('sand'/'stone')`, code) | `material_catalog.delivery_mode` | reviewed `perUnitMaterials`; gate `catalog:delivery_rule_reviewed` |
| hard-coded `'Sq Ft'` default-rate rule (code) | `service_types.applies_contractor_default_rate` | |

## Indexes

The legacy schema had only the automatic primary-key and unique indexes. The target adds the indexes
listed in `schema.sql` (purchases by project/date, retailer/date and material; transactions by
project/date, receiver/date and provider; estimations by project and material; bills by contractor
and project; projects by contractor). Lookup tables are never deleted from (they are archived), so
their foreign keys are not indexed. Query plans for the hot paths are asserted by `tools/rehearse.mjs`.

## Migration markers and seed semantics

`directory-defaults-v1`, `add-contractor-category-v1`, `add-project-service-category-v1` are copied to
`seed_markers` so deleted default entries are never recreated; `material-catalog-defaults-v1` marks the
catalog as seeded. The app no longer seeds or alters anything at startup: it only checks
`schema_migrations` / `database_meta` and refuses to run on an incompatible database.

## External-client assumptions

* **Old browser/PWA clients** read and write the legacy names and REAL amounts: they must not run after
  step 4. Stop writes first, let the service worker update to the compatible release before reopening.
* **Project JSON exports** (format 1/2: names, rupee floats) are still importable (converted exactly,
  or refused when a value has more than paise precision). New exports are format 3 (see below).
  Exports never contained directories, so they are not database backups.
* **Format 3** (`formatVersion: 3`, INR paise): materials, retailers, the service provider and parties are
  described by name and role and linked by keys local to the file. It carries no database IDs and can
  be imported into any database; items that already exist are shown to the user and linked or created
  separately only after an explicit choice.
* **`databases/before-migration.db`** (an earlier local export) was tracked in git. It is now ignored and
  untracked but still contains business data in git history.
* **Browser-held Turso token**: see the README, "Credentials".
