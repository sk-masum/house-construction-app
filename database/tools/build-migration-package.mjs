// Builds the dashboard-ready SQL files for migration 001 from one source of truth:
//   database/schema.sql                 target DDL and lookup seeds
//   database/tools/legacy-schema.json   the inspected live schema (expected fingerprint)
//   database/tools/reviewed-inputs.json reviewed identity inputs
// Usage: node database/tools/build-migration-package.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dbDir = path.resolve(here, '..');
const outDir = path.join(dbDir, 'migrations', '001_id_based_schema');
const schemaSql = fs.readFileSync(path.join(dbDir, 'schema.sql'), 'utf8');
const legacy = JSON.parse(fs.readFileSync(path.join(here, 'legacy-schema.json'), 'utf8'));
const inputs = JSON.parse(fs.readFileSync(path.join(here, 'reviewed-inputs.json'), 'utf8'));

const lit = (value) => `'${String(value).replaceAll("'", "''")}'`;
const RATE = 1_000_000_000; // paise, rates
const AMOUNT = 1_000_000_000_000; // paise, amounts
const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;
const DATE_GLOB = `'[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'`;
const PASS = `EXISTS (SELECT 1 FROM _mig_pass)`;
const norm = (expr) => `replace(replace(replace(replace(replace(${expr}, ' ', ''), char(10), ''), char(13), ''), char(9), ''), char(59), '')`;

// ---- schema.sql parsing ---------------------------------------------------------------
function statementsOf(sql) {
  return sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(/;[ \t]*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}
const schemaStatements = statementsOf(schemaSql);
const ddl = schemaStatements.filter((s) => /^CREATE /i.test(s));
const lookupSeeds = schemaStatements.filter((s) =>
  /^INSERT INTO (retailer_categories|service_provider_categories|units|service_types|database_meta)\b/.test(s));
const seedNames = (table) => {
  const statement = lookupSeeds.find((s) => s.startsWith(`INSERT INTO ${table} `));
  return [...statement.matchAll(/\(\s*'([^']*)'/g)].map((m) => m[1]);
};
const valuesOf = (names) => `(VALUES ${names.map((n) => `(${lit(n)})`).join(', ')})`;
const targetObjectNames = ddl.map((s) => /^CREATE (?:UNIQUE )?(?:TABLE|INDEX) (\S+)/i.exec(s)[1]);

// ---- legacy table access (before and after the rename) ----------------------------------
const tablesBefore = {
  retailers: 'retailers', contractors: 'contractors', materials: 'materials', transactions: 'transactions',
  bills: 'contractor_bills', projects: 'projects', estimations: 'project_estimations',
};
const tablesAfter = Object.fromEntries(Object.entries(tablesBefore).map(([k, v]) => [k, `legacy_${v}`]));
const renamePairs = Object.values(tablesBefore);

function views(T) {
  const retIds = `(SELECT i.id AS id, r.name AS name FROM ${T.retailers} r JOIN retailer_ids i ON i.retailerName = r.name)`;
  const conIds = `(SELECT i.id AS id, c.name AS name FROM ${T.contractors} c JOIN contractor_ids i ON i.contractorName = c.name)`;
  const candidates = `(SELECT name, 'retailer' AS role, id AS legacy_id FROM ${retIds}
    UNION ALL SELECT name, 'contractor', id FROM ${conIds})`;
  return { retIds, conIds, candidates };
}

// ---- value predicates ---------------------------------------------------------------------
const okPaise = (col, max) =>
  `COALESCE(typeof(${col}) IN ('integer', 'real') AND ${col} >= 0 AND ${col} * 100 <= ${max} AND abs(${col} * 100 - round(${col} * 100)) < 0.001, 0)`;
const okQty = (col) =>
  `COALESCE(typeof(${col}) IN ('integer', 'real') AND ${col} >= 0 AND ${col} <= 1000000 AND abs(${col} * 1000 - round(${col} * 1000)) < 0.001, 0)`;
const okDate = (col) => `COALESCE(typeof(${col}) = 'text' AND ${col} GLOB ${DATE_GLOB}, 0)`;
const okText = (col) => `COALESCE(typeof(${col}) = 'text' AND length(trim(${col})) > 0, 0)`;
const okClean = (col) => `COALESCE(typeof(${col}) = 'text' AND length(${col}) > 0 AND ${col} = trim(${col}), 0)`;
const toPaise = (col) => `CAST(round(${col} * 100) AS INTEGER)`;
const toMilli = (col) => `CAST(round(${col} * 1000) AS INTEGER)`;

// ---- checks: bad = number of offending rows, 0 means OK ------------------------------------
function buildChecks(T) {
  const { retIds, conIds, candidates } = views(T);
  const archived = (kind) => `(SELECT name FROM _mig_in_archived WHERE kind = ${lit(kind)})`;
  const perUnitRule = `lower(trim(name)) IN ('sand', 'stone')`;
  const checks = [];
  const add = (name, bad, needsInputs = false) => checks.push({ name, bad, needsInputs });

  // schema and state
  add('schema:foreign_keys_enforced', `SELECT 1 - COALESCE((SELECT foreign_keys FROM pragma_foreign_keys), 0)`);
  const newOnly = targetObjectNames.filter((n) => !renamePairs.includes(n));
  add('schema:migration_not_already_applied',
    `SELECT COUNT(*) FROM sqlite_master WHERE name IN (${newOnly.map(lit).join(', ')}) OR name LIKE 'legacy\\_%' ESCAPE '\\'`);
  const expectedObjects = legacy.map((o) => `(${lit(o.type)}, ${lit(o.name)})`).join(', ');
  add('schema:legacy_object_inventory', `SELECT
      (SELECT COUNT(*) FROM (SELECT type, name FROM sqlite_master
         WHERE name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_mig\\_%' ESCAPE '\\'
         EXCEPT SELECT column1, column2 FROM (VALUES ${expectedObjects})))
    + (SELECT COUNT(*) FROM (SELECT column1, column2 FROM (VALUES ${expectedObjects})
         EXCEPT SELECT type, name FROM sqlite_master))`);
  const expectedSql = legacy.map((o) => `(${lit(o.name)}, ${lit(o.sql.replace(/[ \n\r\t;]/g, ''))})`).join(', ');
  add('schema:legacy_object_sql_unchanged', `SELECT COUNT(*) FROM (VALUES ${expectedSql}) e
    WHERE NOT EXISTS (SELECT 1 FROM sqlite_master m WHERE m.name = e.column1 AND ${norm('m.sql')} = e.column2)`);
  add('legacy:builders_empty', `SELECT COUNT(*) FROM builders`);
  add('legacy:marker_names_known',
    `SELECT COUNT(*) FROM app_migrations WHERE name NOT IN ('directory-defaults-v1', 'add-contractor-category-v1', 'add-project-service-category-v1')`);
  add('legacy:directory_ids_consistent', `SELECT
      (SELECT COUNT(*) FROM ${T.retailers} r LEFT JOIN retailer_ids i ON i.retailerName = r.name WHERE i.id IS NULL)
    + (SELECT COUNT(*) FROM retailer_ids i LEFT JOIN ${T.retailers} r ON r.name = i.retailerName WHERE r.name IS NULL)
    + (SELECT COUNT(*) FROM ${T.contractors} c LEFT JOIN contractor_ids i ON i.contractorName = c.name WHERE i.id IS NULL)
    + (SELECT COUNT(*) FROM contractor_ids i LEFT JOIN ${T.contractors} c ON c.name = i.contractorName WHERE c.name IS NULL)`);

  // directories
  add('directory:names_clean_and_unique', `SELECT
      (SELECT COUNT(*) FROM ${T.retailers} WHERE NOT ${okClean('name')})
    + (SELECT COUNT(*) FROM ${T.contractors} WHERE NOT ${okClean('name')})
    + (SELECT COUNT(*) FROM (SELECT 1 FROM ${T.retailers} GROUP BY lower(name) HAVING COUNT(*) > 1))
    + (SELECT COUNT(*) FROM (SELECT 1 FROM ${T.contractors} GROUP BY lower(name) HAVING COUNT(*) > 1))`);
  add('directory:rates_exactly_convertible', `SELECT
      (SELECT COUNT(*) FROM ${T.retailers} WHERE NOT ${okPaise('deliveryCharge', RATE)})
    + (SELECT COUNT(*) FROM ${T.contractors} WHERE NOT ${okPaise('sqftRate', RATE)})`);
  add('directory:categories_clean', `SELECT
      (SELECT COUNT(*) FROM ${T.retailers} WHERE NOT ${okClean('category')})
    + (SELECT COUNT(*) FROM ${T.contractors} WHERE NOT ${okClean('category')})`);

  // materials catalog
  add('catalog:default_names_clean_and_unique', `SELECT
      (SELECT COUNT(*) FROM material_defaults WHERE NOT ${okClean('name')})
    + (SELECT COUNT(*) FROM (SELECT 1 FROM material_defaults GROUP BY lower(name) HAVING COUNT(*) > 1))`);
  add('catalog:default_prices_exactly_convertible',
    `SELECT COUNT(*) FROM material_defaults WHERE NOT ${okPaise('price', RATE)}`);
  add('catalog:delivery_rule_reviewed', `SELECT
      (SELECT COUNT(*) FROM (SELECT name FROM material_defaults UNION SELECT name FROM ${archived('material')}) WHERE ${perUnitRule}
         AND name NOT IN (SELECT material_name FROM _mig_in_per_unit))
    + (SELECT COUNT(*) FROM _mig_in_per_unit WHERE material_name NOT IN
         (SELECT name FROM material_defaults UNION SELECT name FROM ${archived('material')}))
    + (SELECT COUNT(*) FROM _mig_in_per_unit WHERE NOT (${perUnitRule.replaceAll('name', 'material_name')}))`, true);

  // purchases
  add('purchases:required_values', `SELECT COUNT(*) FROM ${T.materials} WHERE NOT (${okText('name')} AND ${okText('retailerName')} AND ${okDate('deliveryDate')})`);
  add('purchases:money_and_quantity_exactly_convertible', `SELECT COUNT(*) FROM ${T.materials}
    WHERE NOT (${okQty('qty')} AND ${okPaise('unitPrice', RATE)} AND ${okPaise('deliveryCharge', AMOUNT)} AND ${okPaise('totalPrice', AMOUNT)})`);
  add('purchases:project_links_valid', `SELECT COUNT(*) FROM ${T.materials}
    WHERE projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId NOT IN (SELECT id FROM ${T.projects}))`);
  add('purchases:retailer_resolved', `SELECT COUNT(*) FROM ${T.materials} WHERE trim(retailerName) NOT IN (SELECT name FROM ${retIds})
    AND trim(retailerName) NOT IN ${archived('retailer')}`, true);
  add('purchases:material_resolved', `SELECT COUNT(*) FROM ${T.materials} WHERE trim(name) NOT IN (SELECT name FROM material_defaults)
    AND trim(name) NOT IN ${archived('material')}`, true);

  // estimations
  add('estimations:required_values', `SELECT COUNT(*) FROM ${T.estimations}
    WHERE NOT (${okText('materialName')} AND ${okClean('unit')} AND typeof(projectId) = 'integer'
      AND projectId IN (SELECT id FROM ${T.projects}))`);
  add('estimations:money_and_quantity_exactly_convertible', `SELECT COUNT(*) FROM ${T.estimations}
    WHERE NOT (${okQty('qty')} AND ${okPaise('unitPrice', RATE)} AND ${okPaise('totalCost', AMOUNT)})`);
  add('estimations:material_resolved', `SELECT COUNT(*) FROM ${T.estimations} WHERE trim(materialName) NOT IN (SELECT name FROM material_defaults)
    AND trim(materialName) NOT IN ${archived('material')}`, true);

  // projects
  add('projects:required_values', `SELECT COUNT(*) FROM ${T.projects}
    WHERE NOT (${okText('name')} AND ${okText('contractorName')} AND ${okClean('serviceType')} AND ${okClean('serviceProviderCategory')})`);
  add('projects:money_and_quantity_exactly_convertible', `SELECT COUNT(*) FROM ${T.projects}
    WHERE NOT (${okPaise('serviceRate', RATE)} AND ${okQty('serviceQty')} AND ${okPaise('totalServiceCharge', AMOUNT)})`);
  add('projects:contractor_resolved', `SELECT COUNT(*) FROM ${T.projects} WHERE trim(contractorName) NOT IN (SELECT name FROM ${conIds})
    AND trim(contractorName) NOT IN ${archived('contractor')}`, true);

  // transactions
  add('transactions:required_values', `SELECT COUNT(*) FROM ${T.transactions}
    WHERE NOT (${okPaise('amount', AMOUNT)} AND ${okDate('dateTime')} AND ${okText('provider')} AND ${okText('receiver')})`);
  add('transactions:project_links_valid', `SELECT COUNT(*) FROM ${T.transactions}
    WHERE projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId NOT IN (SELECT id FROM ${T.projects}))`);
  add('transactions:providers_reviewed', `SELECT
      (SELECT COUNT(DISTINCT trim(provider)) FROM ${T.transactions} WHERE trim(provider) NOT IN (SELECT provider_text FROM _mig_in_provider))
    + (SELECT COUNT(*) FROM _mig_in_provider WHERE provider_text NOT IN (SELECT trim(provider) FROM ${T.transactions}))
    + (SELECT COUNT(*) FROM _mig_in_provider WHERE NOT (${okClean('provider_text')} AND ${okClean('party_label')}))`, true);
  add('transactions:receivers_resolved', `SELECT
      (SELECT COUNT(*) FROM (SELECT DISTINCT trim(receiver) AS txt FROM ${T.transactions}) r
        WHERE NOT (
          (txt IN (SELECT receiver_text FROM _mig_in_receiver)
            AND txt NOT IN ${archived('receiver')})
          OR (txt IN ${archived('receiver')}
            AND txt NOT IN (SELECT receiver_text FROM _mig_in_receiver)
            AND NOT EXISTS (SELECT 1 FROM ${candidates} c WHERE c.name = r.txt))
          OR (txt NOT IN (SELECT receiver_text FROM _mig_in_receiver)
            AND txt NOT IN ${archived('receiver')}
            AND (SELECT COUNT(*) FROM ${candidates} c WHERE c.name = r.txt) = 1)))
    + (SELECT COUNT(*) FROM _mig_in_receiver o WHERE NOT (${okClean('o.receiver_text')} AND o.role IN ('retailer', 'contractor')
        AND EXISTS (SELECT 1 FROM ${candidates} c WHERE c.role = o.role AND c.legacy_id = o.legacy_id)
        AND o.receiver_text IN (SELECT trim(receiver) FROM ${T.transactions})))`, true);

  // contractor bills
  add('bills:required_values', `SELECT COUNT(*) FROM ${T.bills} WHERE NOT (${okText('contractorName')} AND ${okDate('billDate')})`);
  add('bills:money_and_quantity_exactly_convertible', `SELECT COUNT(*) FROM ${T.bills}
    WHERE NOT (${okQty('qty')} AND ${okPaise('rate', RATE)} AND ${okPaise('totalAmount', AMOUNT)})`);
  add('bills:project_links_valid', `SELECT COUNT(*) FROM ${T.bills}
    WHERE projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId NOT IN (SELECT id FROM ${T.projects}))`);
  add('bills:contractor_resolved', `SELECT COUNT(*) FROM ${T.bills} WHERE trim(contractorName) NOT IN (SELECT name FROM ${conIds})
    AND trim(contractorName) NOT IN ${archived('contractor')}`, true);

  // lookup values: case variants would be merged silently by the NOCASE unique names
  const collide = (selects, seeds) => `SELECT COUNT(*) FROM (SELECT 1 FROM
      (${selects.map((s) => `SELECT ${s.col} AS v FROM ${s.table}`).join(' UNION ')} UNION SELECT column1 FROM ${valuesOf(seeds)})
      WHERE v IS NOT NULL GROUP BY lower(v) HAVING COUNT(*) > 1)`;
  add('lookups:retailer_categories_no_case_variants',
    collide([{ col: 'category', table: T.retailers }], seedNames('retailer_categories')));
  add('lookups:provider_categories_no_case_variants',
    collide([{ col: 'category', table: T.contractors }, { col: 'serviceProviderCategory', table: T.projects }], seedNames('service_provider_categories')));
  add('lookups:units_no_case_variants', collide([{ col: 'unit', table: T.estimations }], seedNames('units')));
  add('lookups:service_types_no_case_variants', collide([{ col: 'serviceType', table: T.projects }], seedNames('service_types')));

  // reviewed inputs
  add('inputs:archived_entries_valid_and_used', `SELECT
      (SELECT COUNT(*) FROM _mig_in_archived WHERE NOT ${okClean('name')})
    + (SELECT COUNT(*) FROM _mig_in_archived WHERE kind = 'retailer' AND (name IN (SELECT name FROM ${retIds})
         OR name NOT IN (SELECT trim(retailerName) FROM ${T.materials})))
    + (SELECT COUNT(*) FROM _mig_in_archived WHERE kind = 'contractor' AND (name IN (SELECT name FROM ${conIds})
         OR name NOT IN (SELECT trim(contractorName) FROM ${T.projects} UNION SELECT trim(contractorName) FROM ${T.bills})))
    + (SELECT COUNT(*) FROM _mig_in_archived WHERE kind = 'material' AND (name IN (SELECT name FROM material_defaults)
         OR name NOT IN (SELECT trim(name) FROM ${T.materials} UNION SELECT trim(materialName) FROM ${T.estimations})))
    + (SELECT COUNT(*) FROM _mig_in_archived WHERE kind = 'receiver'
         AND name NOT IN (SELECT trim(receiver) FROM ${T.transactions}))`, true);
  add('inputs:operator_attestation', `SELECT 1 - COALESCE((SELECT writes_stopped = 1 AND length(trim(backup_reference)) > 0
      AND backup_reference NOT LIKE 'REPLACE%' FROM _mig_in_operator WHERE id = 1), 0)`, true);
  return checks;
}

const gateSelect = (name, bad) =>
  `INSERT INTO _mig_gate (name, ok, detail)
SELECT ${lit(name)}, CASE WHEN offending = 0 THEN 1 ELSE 0 END, 'offending=' || offending
FROM (SELECT (${bad}) AS offending)`;

function reportQuery(checks) {
  const union = checks
    .map((c) => `  SELECT ${lit(c.name)} AS check_name, (${c.bad}) AS offending`)
    .join('\n  UNION ALL\n');
  return `SELECT check_name, CASE WHEN offending = 0 THEN 'OK' ELSE 'STOP' END AS status, offending
FROM (
${union}
)
ORDER BY CASE WHEN offending = 0 THEN 1 ELSE 0 END, check_name`;
}

// ---- 00 canary --------------------------------------------------------------------------
function buildCanary() {
  return `-- 00_canary.sql  RUN ONLY ON A SCRATCH COPY OF THE DATABASE, NEVER ON PRODUCTION.
-- Proves that the console you will use keeps a transaction open across statements, that
-- ROLLBACK discards DDL, and that a failed gate makes COMMIT fail. Run each numbered block
-- separately, in order, and compare the output with the expectation printed above it.
-- If any expectation is not met STOP: do not run the migration with this console.

-- BLOCK 1 expect foreign_keys = 1
PRAGMA foreign_keys = ON
;
SELECT foreign_keys AS foreign_keys_on, sqlite_version() AS sqlite_version FROM pragma_foreign_keys
;

-- BLOCK 2 transaction must hold across statements. Run these four statements in this order.
BEGIN IMMEDIATE
;
CREATE TABLE canary_rolled_back (id INTEGER PRIMARY KEY)
;
INSERT INTO canary_rolled_back (id) VALUES (1)
;
ROLLBACK
;
-- BLOCK 2 check: expect 0
SELECT COUNT(*) AS must_be_zero FROM sqlite_master WHERE name = 'canary_rolled_back'
;

-- BLOCK 3 a failed gate must make COMMIT fail. The COMMIT below is EXPECTED TO ERROR with
-- FOREIGN KEY constraint failed. If it succeeds, STOP.
CREATE TABLE canary_ok (v INTEGER PRIMARY KEY)
;
INSERT INTO canary_ok (v) VALUES (1)
;
CREATE TABLE canary_gate (ok INTEGER NOT NULL REFERENCES canary_ok (v) DEFERRABLE INITIALLY DEFERRED)
;
BEGIN IMMEDIATE
;
CREATE TABLE canary_must_not_exist (id INTEGER PRIMARY KEY)
;
INSERT INTO canary_gate (ok) VALUES (0)
;
COMMIT
;
-- If the console reports that no transaction is active the next statement is harmless.
ROLLBACK
;
-- BLOCK 3 check: expect 0
SELECT COUNT(*) AS must_be_zero FROM sqlite_master WHERE name = 'canary_must_not_exist'
;

-- BLOCK 4 tidy the scratch database
DROP TABLE canary_gate
;
DROP TABLE canary_ok
;
`;
}

// ---- 01 inventory report -----------------------------------------------------------------
function buildInventory() {
  const T = tablesBefore;
  const checks = buildChecks(T).filter((c) => !c.needsInputs);
  const { candidates } = views(T);
  const info = `
UNION ALL SELECT 'info:count:' || name, 'INFO', n FROM (
  SELECT 'materials' AS name, COUNT(*) AS n FROM ${T.materials}
  UNION ALL SELECT 'transactions', COUNT(*) FROM ${T.transactions}
  UNION ALL SELECT 'project_estimations', COUNT(*) FROM ${T.estimations}
  UNION ALL SELECT 'projects', COUNT(*) FROM ${T.projects}
  UNION ALL SELECT 'contractor_bills', COUNT(*) FROM ${T.bills}
  UNION ALL SELECT 'retailers', COUNT(*) FROM ${T.retailers}
  UNION ALL SELECT 'contractors', COUNT(*) FROM ${T.contractors}
  UNION ALL SELECT 'material_defaults', COUNT(*) FROM material_defaults)`;
  const unresolved = `
UNION ALL SELECT 'review:provider_text_needs_mapping:' || txt, 'REVIEW', n FROM (
  SELECT trim(provider) AS txt, COUNT(*) AS n FROM ${T.transactions} GROUP BY trim(provider))
UNION ALL SELECT 'review:receiver_not_exactly_one_directory_match:' || txt, 'REVIEW', n FROM (
  SELECT trim(receiver) AS txt, (SELECT COUNT(*) FROM ${candidates} c WHERE c.name = trim(t.receiver)) AS n
  FROM ${T.transactions} t GROUP BY trim(receiver)) WHERE n <> 1
UNION ALL SELECT 'review:purchase_retailer_not_in_directory:' || txt, 'REVIEW', n FROM (
  SELECT trim(retailerName) AS txt, COUNT(*) AS n FROM ${T.materials}
  WHERE trim(retailerName) NOT IN (SELECT name FROM ${views(T).retIds}) GROUP BY 1)
UNION ALL SELECT 'review:material_name_not_in_defaults:' || txt, 'REVIEW', n FROM (
  SELECT txt, COUNT(*) AS n FROM (SELECT trim(name) AS txt FROM ${T.materials} UNION ALL SELECT trim(materialName) FROM ${T.estimations})
  WHERE txt NOT IN (SELECT name FROM material_defaults) GROUP BY txt)
UNION ALL SELECT 'review:project_contractor_not_in_directory:' || txt, 'REVIEW', n FROM (
  SELECT txt, COUNT(*) AS n FROM (SELECT trim(contractorName) AS txt FROM ${T.projects} UNION ALL SELECT trim(contractorName) FROM ${T.bills})
  WHERE txt NOT IN (SELECT name FROM ${views(T).conIds}) GROUP BY txt)
UNION ALL SELECT 'review:legacy_per_unit_delivery_rule:' || name, 'REVIEW', 1 FROM material_defaults
  WHERE lower(trim(name)) IN ('sand', 'stone')`;
  const checkUnion = checks
    .map((c) => `  SELECT ${lit(c.name)} AS check_name, CASE WHEN (${c.bad}) = 0 THEN 'OK' ELSE 'STOP' END AS status, (${c.bad}) AS offending`)
    .join('\n  UNION ALL\n');
  return `-- 01_inventory_report.sql  READ ONLY. Safe to run at any time, in the production console.
-- One result table. Every row whose status is STOP must be resolved before continuing.
-- Rows whose status is REVIEW list identities that need a reviewed entry in
-- tools/reviewed-inputs.json (or an operator decision). INFO rows record counts to compare
-- with 05_verify_report.sql. Nothing here depends on the reviewed inputs.
SELECT check_name, status, offending FROM (
${checkUnion}
${info}
${unresolved}
)
ORDER BY CASE status WHEN 'STOP' THEN 0 WHEN 'REVIEW' THEN 1 WHEN 'OK' THEN 2 ELSE 3 END, check_name
;
`;
}

// ---- 02 reviewed inputs ----------------------------------------------------------------
function buildInputs() {
  const rows = (list, f) => list.map(f).join(',\n  ');
  const providerRows = rows(inputs.providers, (p) => `(${lit(p.text)}, ${lit(p.label)})`);
  const archivedRows = rows(inputs.archived, (a) => `(${lit(a.kind)}, ${lit(a.name)})`);
  const overrideRows = rows(inputs.receiverOverrides, (o) => `(${lit(o.text)}, ${lit(o.role)}, ${Number(o.legacyId)})`);
  const perUnitRows = rows(inputs.perUnitMaterials, (m) => `(${lit(m)})`);
  const insert = (table, body) => (body ? `INSERT INTO ${table} VALUES\n  ${body}\n;\n` : '');
  return `-- 02_reviewed_inputs.sql  The ONLY write before the migration. Additive: it creates _mig_in_*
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
${insert('_mig_in_provider', providerRows)}DROP TABLE IF EXISTS _mig_in_archived
;
CREATE TABLE _mig_in_archived (
  kind TEXT NOT NULL CHECK (kind IN ('retailer', 'contractor', 'receiver', 'material')),
  name TEXT NOT NULL,
  PRIMARY KEY (kind, name)
)
;
${insert('_mig_in_archived', archivedRows)}DROP TABLE IF EXISTS _mig_in_receiver
;
CREATE TABLE _mig_in_receiver (
  receiver_text TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('retailer', 'contractor')),
  legacy_id INTEGER NOT NULL
)
;
${insert('_mig_in_receiver', overrideRows)}DROP TABLE IF EXISTS _mig_in_per_unit
;
CREATE TABLE _mig_in_per_unit (material_name TEXT PRIMARY KEY)
;
${insert('_mig_in_per_unit', perUnitRows)}SELECT 'inputs recorded' AS result
;
`;
}

// ---- 03 gate report ----------------------------------------------------------------------
function buildGateReport() {
  const checks = buildChecks(tablesBefore);
  return `-- 03_gate_report.sql  READ ONLY. Evaluates every gate the migration will enforce, including
-- the reviewed inputs created by 02. Proceed to 04 only when every row says OK.
${reportQuery(checks)}
;
`;
}

// ---- 04 migration --------------------------------------------------------------------------
function buildMigration() {
  const T = tablesAfter;
  const { retIds, conIds, candidates } = views(T);
  const preChecks = buildChecks(tablesBefore);
  const out = [];
  let pending = '';
  const push = (sql) => {
    out.push(`${pending}${sql.trim()}`);
    pending = '';
  };
  const comment = (text) => {
    pending += `${text.split('\n').map((l) => `-- ${l}`).join('\n')}\n`;
  };

  push('PRAGMA foreign_keys = ON');
  push('BEGIN IMMEDIATE');

  comment('Gate machinery. A failed gate stores ok = 0, which violates a deferred foreign key,\nso COMMIT fails and nothing is applied. The DROPs make a rerun start from clean gates.');
  push('DROP VIEW IF EXISTS _mig_pass');
  push('DROP TABLE IF EXISTS _mig_gate');
  push('DROP TABLE IF EXISTS _mig_ok');
  push('CREATE TABLE _mig_ok (v INTEGER PRIMARY KEY)');
  push('INSERT INTO _mig_ok (v) VALUES (1)');
  push(`CREATE TABLE _mig_gate (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  ok INTEGER NOT NULL REFERENCES _mig_ok (v) DEFERRABLE INITIALLY DEFERRED,
  detail TEXT
)`);
  push(`CREATE VIEW _mig_pass AS SELECT 1 AS ok WHERE NOT EXISTS (SELECT 1 FROM _mig_gate WHERE ok <> 1)`);

  comment('Gates on the current data (the same checks as 03_gate_report.sql).');
  for (const check of preChecks) push(gateSelect(check.name, check.bad));
  const preCount = preChecks.length;
  push(gateSelect('gates:all_pre_gates_recorded',
    `SELECT CASE WHEN (SELECT COUNT(*) FROM _mig_gate) = ${preCount} THEN 0 ELSE 1 END`));

  comment('Move the legacy tables aside. They stay until the separate cleanup gate.');
  for (const name of renamePairs) push(`ALTER TABLE ${name} RENAME TO legacy_${name}`);

  comment('Target schema (generated from schema.sql).');
  for (const statement of ddl) push(statement);

  comment('Lookup seeds and metadata (generated from schema.sql).');
  for (const statement of lookupSeeds) push(statement);

  comment('Lookup values found in legacy data that are not seeds.');
  const derive = (table, selects) => push(`INSERT INTO ${table} (name)
SELECT v FROM (${selects.join(' UNION ')}) WHERE v NOT IN (SELECT name FROM ${table}) AND ${PASS}
ORDER BY v`);
  derive('retailer_categories', [`SELECT category AS v FROM ${T.retailers}`]);
  derive('service_provider_categories',
    [`SELECT category AS v FROM ${T.contractors}`, `SELECT serviceProviderCategory AS v FROM ${T.projects}`]);
  derive('units', [`SELECT unit AS v FROM ${T.estimations}`]);
  derive('service_types', [`SELECT serviceType AS v FROM ${T.projects}`]);

  comment('Party identities. Retailers first, then contractors, then reviewed historical identities and\nproviders, so IDs are deterministic.');
  push(`CREATE TABLE _mig_party_plan (
  party_id INTEGER PRIMARY KEY,
  display_name TEXT NOT NULL,
  origin TEXT NOT NULL,
  source_table TEXT NOT NULL,
  source_key TEXT NOT NULL,
  UNIQUE (source_table, source_key)
)`);
  push(`INSERT INTO _mig_party_plan (party_id, display_name, origin, source_table, source_key)
SELECT ROW_NUMBER() OVER (ORDER BY rank, ord, source_key), display_name, origin, source_table, source_key
FROM (
  SELECT 1 AS rank, id AS ord, name AS display_name, 'legacy_retailer' AS origin, 'retailers' AS source_table, CAST(id AS TEXT) AS source_key FROM ${retIds}
  UNION ALL SELECT 2, id, name, 'legacy_contractor', 'contractors', CAST(id AS TEXT) FROM ${conIds}
  UNION ALL SELECT 3, 0, name, 'legacy_historical', '_mig_in_archived.retailer', name FROM _mig_in_archived WHERE kind = 'retailer'
  UNION ALL SELECT 4, 0, name, 'legacy_historical', '_mig_in_archived.contractor', name FROM _mig_in_archived WHERE kind = 'contractor'
  UNION ALL SELECT 5, 0, name, 'legacy_historical', '_mig_in_archived.receiver', name FROM _mig_in_archived WHERE kind = 'receiver'
  UNION ALL SELECT 6, 0, party_label, 'legacy_provider', '_mig_in_provider', party_label FROM (SELECT DISTINCT party_label FROM _mig_in_provider)
)
WHERE ${PASS}`);
  push(`INSERT INTO parties (id, display_name, original_name, origin, archived_at)
SELECT party_id, display_name, display_name, origin,
  CASE WHEN source_table LIKE '\\_mig\\_in\\_archived.%' ESCAPE '\\' THEN ${NOW} END
FROM _mig_party_plan WHERE ${PASS} ORDER BY party_id`);

  comment('Directory roles keep their public IDs. Reviewed historical entries get new IDs above the old sequence.');
  push(`INSERT INTO retailers (id, party_id, category_id, default_delivery_paise, phone)
SELECT i.id, pp.party_id, (SELECT id FROM retailer_categories WHERE name = r.category), ${toPaise('r.deliveryCharge')}, r.phone
FROM ${T.retailers} r JOIN retailer_ids i ON i.retailerName = r.name
JOIN _mig_party_plan pp ON pp.source_table = 'retailers' AND pp.source_key = CAST(i.id AS TEXT)
WHERE ${PASS} ORDER BY i.id`);
  push(`INSERT INTO contractors (id, party_id, category_id, default_rate_paise, phone)
SELECT i.id, pp.party_id, (SELECT id FROM service_provider_categories WHERE name = c.category), ${toPaise('c.sqftRate')}, c.phone
FROM ${T.contractors} c JOIN contractor_ids i ON i.contractorName = c.name
JOIN _mig_party_plan pp ON pp.source_table = 'contractors' AND pp.source_key = CAST(i.id AS TEXT)
WHERE ${PASS} ORDER BY i.id`);
  const archivedRole = (table, ids, seqName, categoryTable, rateColumn) => push(`INSERT INTO ${table} (id, party_id, category_id, ${rateColumn}, phone, archived_at)
SELECT base.v + ROW_NUMBER() OVER (ORDER BY pp.party_id), pp.party_id,
  (SELECT id FROM ${categoryTable} WHERE name = 'General'), 0, NULL, ${NOW}
FROM _mig_party_plan pp,
  (SELECT MAX(COALESCE((SELECT seq FROM sqlite_sequence WHERE name = '${seqName}'), 0),
              COALESCE((SELECT MAX(id) FROM ${ids}), 0)) AS v) base
WHERE pp.source_table = '_mig_in_archived.${table === 'retailers' ? 'retailer' : 'contractor'}' AND ${PASS}`);
  archivedRole('retailers', 'retailer_ids', 'retailer_ids', 'retailer_categories', 'default_delivery_paise');
  archivedRole('contractors', 'contractor_ids', 'contractor_ids', 'service_provider_categories', 'default_rate_paise');

  comment('Material catalog from the old defaults (insertion order) plus reviewed historical materials.');
  push(`INSERT INTO material_catalog (name, default_price_paise, delivery_mode, archived_at)
SELECT name, price_paise, CASE WHEN name IN (SELECT material_name FROM _mig_in_per_unit) THEN 'per_unit' ELSE 'flat' END, archived_at
FROM (
  SELECT name, ${toPaise('price')} AS price_paise, NULL AS archived_at, 0 AS rank, rowid AS ord FROM material_defaults
  UNION ALL SELECT name, 0, ${NOW}, 1, 0 FROM _mig_in_archived WHERE kind = 'material'
)
WHERE ${PASS} ORDER BY rank, ord, name`);

  comment('Resolution tables: legacy text -> new ID. Used by the copy statements and kept for audit.');
  push(`CREATE TABLE _mig_retailer_ref (source_text TEXT PRIMARY KEY, retailer_id INTEGER NOT NULL)`);
  push(`INSERT INTO _mig_retailer_ref (source_text, retailer_id)
SELECT p.display_name, r.id FROM retailers r JOIN parties p ON p.id = r.party_id WHERE ${PASS}`);
  push(`CREATE TABLE _mig_contractor_ref (source_text TEXT PRIMARY KEY, contractor_id INTEGER NOT NULL)`);
  push(`INSERT INTO _mig_contractor_ref (source_text, contractor_id)
SELECT p.display_name, c.id FROM contractors c JOIN parties p ON p.id = c.party_id WHERE ${PASS}`);
  push(`CREATE TABLE _mig_material_ref (source_text TEXT PRIMARY KEY, material_id INTEGER NOT NULL)`);
  push(`INSERT INTO _mig_material_ref (source_text, material_id) SELECT name, id FROM material_catalog WHERE ${PASS}`);
  push(`CREATE TABLE _mig_provider_ref (source_text TEXT PRIMARY KEY, party_id INTEGER NOT NULL)`);
  push(`INSERT INTO _mig_provider_ref (source_text, party_id)
SELECT i.provider_text, pp.party_id FROM _mig_in_provider i
JOIN _mig_party_plan pp ON pp.source_table = '_mig_in_provider' AND pp.source_key = i.party_label WHERE ${PASS}`);
  push(`CREATE TABLE _mig_receiver_ref (source_text TEXT PRIMARY KEY, party_id INTEGER NOT NULL, basis TEXT NOT NULL)`);
  push(`INSERT INTO _mig_receiver_ref (source_text, party_id, basis)
SELECT o.receiver_text,
  CASE o.role WHEN 'retailer' THEN (SELECT party_id FROM retailers WHERE id = o.legacy_id)
              ELSE (SELECT party_id FROM contractors WHERE id = o.legacy_id) END,
  'reviewed_mapping'
FROM _mig_in_receiver o WHERE ${PASS}`);
  push(`INSERT INTO _mig_receiver_ref (source_text, party_id, basis)
SELECT a.name, pp.party_id, 'reviewed_mapping' FROM _mig_in_archived a
JOIN _mig_party_plan pp ON pp.source_table = '_mig_in_archived.receiver' AND pp.source_key = a.name
WHERE a.kind = 'receiver' AND ${PASS}`);
  push(`INSERT INTO _mig_receiver_ref (source_text, party_id, basis)
SELECT d.name,
  CASE d.role WHEN 'retailer' THEN (SELECT party_id FROM retailers WHERE id = d.legacy_id)
              ELSE (SELECT party_id FROM contractors WHERE id = d.legacy_id) END,
  'exact_name_match'
FROM ${candidates} d
WHERE d.name IN (SELECT trim(receiver) FROM ${T.transactions})
  AND d.name NOT IN (SELECT receiver_text FROM _mig_in_receiver)
  AND d.name NOT IN (SELECT name FROM _mig_in_archived WHERE kind = 'receiver')
  AND (SELECT COUNT(*) FROM ${candidates} x WHERE x.name = d.name) = 1
  AND ${PASS}`);

  comment('Projects, then everything that references them. IDs are preserved and recorded totals are copied, not recalculated.');
  push(`INSERT INTO projects (id, name, contractor_id, contractor_name_snapshot, service_type_id, service_provider_category_id,
  service_rate_paise, service_qty_milli, total_service_charge_paise)
SELECT p.id, p.name, cr.contractor_id, p.contractorName,
  (SELECT id FROM service_types WHERE name = p.serviceType),
  (SELECT id FROM service_provider_categories WHERE name = p.serviceProviderCategory),
  ${toPaise('p.serviceRate')}, ${toMilli('p.serviceQty')}, ${toPaise('p.totalServiceCharge')}
FROM ${T.projects} p JOIN _mig_contractor_ref cr ON cr.source_text = trim(p.contractorName)
WHERE ${PASS} ORDER BY p.id`);
  push(`INSERT INTO project_estimations (id, project_id, material_id, unit_id, quantity_milli, unit_price_paise, total_cost_paise)
SELECT e.id, e.projectId, mr.material_id, (SELECT id FROM units WHERE name = e.unit),
  ${toMilli('e.qty')}, ${toPaise('e.unitPrice')}, ${toPaise('e.totalCost')}
FROM ${T.estimations} e JOIN _mig_material_ref mr ON mr.source_text = trim(e.materialName)
WHERE ${PASS} ORDER BY e.id`);
  push(`INSERT INTO material_purchases (id, material_id, retailer_id, project_id, material_name_snapshot, retailer_name_snapshot,
  quantity_milli, unit_price_paise, delivery_charge_paise, total_price_paise, delivery_date)
SELECT m.id, mr.material_id, rr.retailer_id, m.projectId, m.name, m.retailerName,
  ${toMilli('m.qty')}, ${toPaise('m.unitPrice')}, ${toPaise('m.deliveryCharge')}, ${toPaise('m.totalPrice')}, m.deliveryDate
FROM ${T.materials} m
JOIN _mig_material_ref mr ON mr.source_text = trim(m.name)
JOIN _mig_retailer_ref rr ON rr.source_text = trim(m.retailerName)
WHERE ${PASS} ORDER BY m.id`);
  push(`INSERT INTO transactions (id, provider_party_id, receiver_party_id, project_id, provider_name_snapshot, receiver_name_snapshot,
  amount_paise, date_time)
SELECT t.id, pr.party_id, rr.party_id, t.projectId, t.provider, t.receiver, ${toPaise('t.amount')}, t.dateTime
FROM ${T.transactions} t
JOIN _mig_provider_ref pr ON pr.source_text = trim(t.provider)
JOIN _mig_receiver_ref rr ON rr.source_text = trim(t.receiver)
WHERE ${PASS} ORDER BY t.id`);
  push(`INSERT INTO contractor_bills (id, contractor_id, project_id, contractor_name_snapshot, description,
  quantity_milli, rate_paise, amount_paise, bill_date)
SELECT b.id, cr.contractor_id, b.projectId, b.contractorName, b.projectDesc,
  ${toMilli('b.qty')}, ${toPaise('b.rate')}, ${toPaise('b.totalAmount')}, b.billDate
FROM ${T.bills} b JOIN _mig_contractor_ref cr ON cr.source_text = trim(b.contractorName)
WHERE ${PASS} ORDER BY b.id`);

  comment('Never reuse an ID the old tables had already issued.');
  const sequences = [
    ['retailers', 'retailer_ids'], ['contractors', 'contractor_ids'], ['projects', 'legacy_projects'],
    ['project_estimations', 'legacy_project_estimations'], ['material_purchases', 'legacy_materials'],
    ['transactions', 'legacy_transactions'], ['contractor_bills', 'legacy_contractor_bills'],
  ];
  for (const [target, source] of sequences) {
    push(`INSERT INTO sqlite_sequence (name, seq) SELECT '${target}', 0 WHERE ${PASS}
  AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = '${target}')`);
    push(`UPDATE sqlite_sequence SET seq = MAX(seq, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = '${source}'), 0))
WHERE name = '${target}' AND ${PASS}`);
  }

  comment('Markers, metadata and the identity audit trail.');
  push(`INSERT INTO seed_markers (name) SELECT name FROM app_migrations WHERE ${PASS}`);
  push(`INSERT INTO seed_markers (name) SELECT 'material-catalog-defaults-v1' WHERE ${PASS}`);
  push(`INSERT INTO database_meta (key, value) SELECT 'migration_1_backup_reference', backup_reference FROM _mig_in_operator WHERE ${PASS}`);
  const mapRows = (sql) => push(`INSERT INTO migration_identity_map (migration, source_table, source_key, target_table, target_id, basis)\n${sql} AND ${PASS}`);
  mapRows(`SELECT 1, 'retailers', CAST(id AS TEXT), 'retailers', id, 'preserved_id' FROM ${retIds} WHERE 1 = 1`);
  mapRows(`SELECT 1, 'contractors', CAST(id AS TEXT), 'contractors', id, 'preserved_id' FROM ${conIds} WHERE 1 = 1`);
  mapRows(`SELECT 1, source_table, source_key, 'parties', party_id,
  CASE WHEN source_table IN ('retailers', 'contractors') THEN 'new_identity' ELSE 'reviewed_mapping' END FROM _mig_party_plan WHERE 1 = 1`);
  mapRows(`SELECT 1, 'material_defaults', name, 'material_catalog', id, 'catalog_seed' FROM material_catalog
  WHERE name IN (SELECT name FROM material_defaults)`);
  mapRows(`SELECT 1, 'purchase_or_estimation_material_name', source_text, 'material_catalog', material_id, 'exact_name_match' FROM _mig_material_ref WHERE 1 = 1`);
  mapRows(`SELECT 1, 'purchase_retailer_name', source_text, 'retailers', retailer_id, 'exact_name_match' FROM _mig_retailer_ref WHERE 1 = 1`);
  mapRows(`SELECT 1, 'project_or_bill_contractor_name', source_text, 'contractors', contractor_id, 'exact_name_match' FROM _mig_contractor_ref WHERE 1 = 1`);
  mapRows(`SELECT 1, 'transaction_provider_text', source_text, 'parties', party_id, 'reviewed_mapping' FROM _mig_provider_ref WHERE 1 = 1`);
  mapRows(`SELECT 1, 'transaction_receiver_text', source_text, 'parties', party_id, basis FROM _mig_receiver_ref WHERE 1 = 1`);
  const lookupMap = (source, valueSql, target, from) => mapRows(`SELECT 1, '${source}', v, '${target}', (SELECT id FROM ${target} WHERE name = v), 'derived_lookup'
FROM (SELECT DISTINCT ${valueSql} AS v FROM ${from}) WHERE 1 = 1`);
  lookupMap('legacy_retailers.category', 'category', 'retailer_categories', T.retailers);
  lookupMap('legacy_contractors.category', 'category', 'service_provider_categories', T.contractors);
  lookupMap('legacy_projects.serviceProviderCategory', 'serviceProviderCategory', 'service_provider_categories', T.projects);
  lookupMap('legacy_projects.serviceType', 'serviceType', 'service_types', T.projects);
  lookupMap('legacy_project_estimations.unit', 'unit', 'units', T.estimations);

  comment('Post-copy gates: counts, preserved IDs, every migrated value, every resolved identity, foreign keys.');
  const post = [];
  const addPost = (name, bad) => post.push({ name: `post:${name}`, bad });
  const idDiff = (legacyTable, newTable) =>
    `(SELECT COUNT(*) FROM (SELECT id FROM ${legacyTable} EXCEPT SELECT id FROM ${newTable}))
    + (SELECT COUNT(*) FROM (SELECT id FROM ${newTable} EXCEPT SELECT id FROM ${legacyTable}))`;
  addPost('ids_preserved_purchases', `SELECT ${idDiff(T.materials, 'material_purchases')}`);
  addPost('ids_preserved_transactions', `SELECT ${idDiff(T.transactions, 'transactions')}`);
  addPost('ids_preserved_estimations', `SELECT ${idDiff(T.estimations, 'project_estimations')}`);
  addPost('ids_preserved_projects', `SELECT ${idDiff(T.projects, 'projects')}`);
  addPost('ids_preserved_bills', `SELECT ${idDiff(T.bills, 'contractor_bills')}`);
  addPost('ids_preserved_directories', `SELECT
      (SELECT COUNT(*) FROM (SELECT id FROM ${retIds} EXCEPT SELECT id FROM retailers WHERE archived_at IS NULL))
    + (SELECT COUNT(*) FROM (SELECT id FROM retailers WHERE archived_at IS NULL EXCEPT SELECT id FROM ${retIds}))
    + (SELECT COUNT(*) FROM (SELECT id FROM ${conIds} EXCEPT SELECT id FROM contractors WHERE archived_at IS NULL))
    + (SELECT COUNT(*) FROM (SELECT id FROM contractors WHERE archived_at IS NULL EXCEPT SELECT id FROM ${conIds}))`);
  addPost('directory_values_match', `SELECT COUNT(*) FROM ${retIds} i JOIN ${T.retailers} r ON r.name = i.name
    LEFT JOIN retailers n ON n.id = i.id LEFT JOIN parties p ON p.id = n.party_id LEFT JOIN retailer_categories c ON c.id = n.category_id
    WHERE NOT COALESCE(p.display_name = r.name AND p.original_name = r.name AND c.name = r.category
      AND n.default_delivery_paise = ${toPaise('r.deliveryCharge')} AND n.phone IS r.phone AND n.archived_at IS NULL, 0)`);
  addPost('contractor_values_match', `SELECT COUNT(*) FROM ${conIds} i JOIN ${T.contractors} r ON r.name = i.name
    LEFT JOIN contractors n ON n.id = i.id LEFT JOIN parties p ON p.id = n.party_id LEFT JOIN service_provider_categories c ON c.id = n.category_id
    WHERE NOT COALESCE(p.display_name = r.name AND p.original_name = r.name AND c.name = r.category
      AND n.default_rate_paise = ${toPaise('r.sqftRate')} AND n.phone IS r.phone AND n.archived_at IS NULL, 0)`);
  addPost('catalog_values_match', `SELECT COUNT(*) FROM material_defaults d LEFT JOIN material_catalog c ON c.name = d.name
    WHERE NOT COALESCE(c.default_price_paise = ${toPaise('d.price')} AND c.archived_at IS NULL
      AND c.delivery_mode = CASE WHEN d.name IN (SELECT material_name FROM _mig_in_per_unit) THEN 'per_unit' ELSE 'flat' END, 0)`);
  addPost('catalog_row_count', `SELECT (SELECT COUNT(*) FROM material_catalog)
    - (SELECT COUNT(*) FROM material_defaults) - (SELECT COUNT(*) FROM _mig_in_archived WHERE kind = 'material')`);
  addPost('party_row_count', `SELECT (SELECT COUNT(*) FROM parties) - (SELECT COUNT(*) FROM _mig_party_plan)`);
  addPost('purchase_values_match', `SELECT COUNT(*) FROM ${T.materials} m LEFT JOIN material_purchases n ON n.id = m.id
    LEFT JOIN material_catalog c ON c.id = n.material_id LEFT JOIN retailers r ON r.id = n.retailer_id LEFT JOIN parties p ON p.id = r.party_id
    WHERE NOT COALESCE(c.name = trim(m.name) AND p.display_name = trim(m.retailerName) AND n.project_id IS m.projectId
      AND n.material_name_snapshot = m.name AND n.retailer_name_snapshot = m.retailerName
      AND n.quantity_milli = ${toMilli('m.qty')} AND n.unit_price_paise = ${toPaise('m.unitPrice')}
      AND n.delivery_charge_paise = ${toPaise('m.deliveryCharge')} AND n.total_price_paise = ${toPaise('m.totalPrice')}
      AND n.delivery_date = m.deliveryDate, 0)`);
  addPost('estimation_values_match', `SELECT COUNT(*) FROM ${T.estimations} e LEFT JOIN project_estimations n ON n.id = e.id
    LEFT JOIN material_catalog c ON c.id = n.material_id LEFT JOIN units u ON u.id = n.unit_id
    WHERE NOT COALESCE(c.name = trim(e.materialName) AND u.name = e.unit AND n.project_id = e.projectId
      AND n.quantity_milli = ${toMilli('e.qty')} AND n.unit_price_paise = ${toPaise('e.unitPrice')}
      AND n.total_cost_paise = ${toPaise('e.totalCost')}, 0)`);
  addPost('project_values_match', `SELECT COUNT(*) FROM ${T.projects} p LEFT JOIN projects n ON n.id = p.id
    LEFT JOIN contractors k ON k.id = n.contractor_id LEFT JOIN parties kp ON kp.id = k.party_id
    LEFT JOIN service_types st ON st.id = n.service_type_id LEFT JOIN service_provider_categories sc ON sc.id = n.service_provider_category_id
    WHERE NOT COALESCE(n.name = p.name AND kp.display_name = trim(p.contractorName) AND n.contractor_name_snapshot = p.contractorName
      AND st.name = p.serviceType AND sc.name = p.serviceProviderCategory
      AND n.service_rate_paise = ${toPaise('p.serviceRate')} AND n.service_qty_milli = ${toMilli('p.serviceQty')}
      AND n.total_service_charge_paise = ${toPaise('p.totalServiceCharge')}, 0)`);
  addPost('transaction_values_match', `SELECT COUNT(*) FROM ${T.transactions} t LEFT JOIN transactions n ON n.id = t.id
    LEFT JOIN _mig_receiver_ref rr ON rr.source_text = trim(t.receiver) LEFT JOIN parties rp ON rp.id = n.receiver_party_id
    LEFT JOIN _mig_in_provider ip ON ip.provider_text = trim(t.provider) LEFT JOIN parties pp ON pp.id = n.provider_party_id
    WHERE NOT COALESCE(pp.display_name = ip.party_label AND n.receiver_party_id = rr.party_id
      AND (rr.basis = 'reviewed_mapping' OR rp.display_name = trim(t.receiver))
      AND n.project_id IS t.projectId AND n.provider_name_snapshot = t.provider AND n.receiver_name_snapshot = t.receiver
      AND n.amount_paise = ${toPaise('t.amount')} AND n.date_time = t.dateTime, 0)`);
  addPost('bill_values_match', `SELECT COUNT(*) FROM ${T.bills} b LEFT JOIN contractor_bills n ON n.id = b.id
    LEFT JOIN contractors k ON k.id = n.contractor_id LEFT JOIN parties kp ON kp.id = k.party_id
    WHERE NOT COALESCE(kp.display_name = trim(b.contractorName) AND n.project_id IS b.projectId
      AND n.contractor_name_snapshot = b.contractorName AND n.description IS b.projectDesc
      AND n.quantity_milli = ${toMilli('b.qty')} AND n.rate_paise = ${toPaise('b.rate')}
      AND n.amount_paise = ${toPaise('b.totalAmount')} AND n.bill_date = b.billDate, 0)`);
  addPost('monetary_totals_reconcile', `SELECT
      abs((SELECT COALESCE(SUM(total_price_paise), 0) FROM material_purchases) - (SELECT COALESCE(SUM(${toPaise('totalPrice')}), 0) FROM ${T.materials}))
    + abs((SELECT COALESCE(SUM(amount_paise), 0) FROM transactions) - (SELECT COALESCE(SUM(${toPaise('amount')}), 0) FROM ${T.transactions}))
    + abs((SELECT COALESCE(SUM(total_cost_paise), 0) FROM project_estimations) - (SELECT COALESCE(SUM(${toPaise('totalCost')}), 0) FROM ${T.estimations}))
    + abs((SELECT COALESCE(SUM(total_service_charge_paise), 0) FROM projects) - (SELECT COALESCE(SUM(${toPaise('totalServiceCharge')}), 0) FROM ${T.projects}))
    + abs((SELECT COALESCE(SUM(amount_paise), 0) FROM contractor_bills) - (SELECT COALESCE(SUM(${toPaise('totalAmount')}), 0) FROM ${T.bills}))`);
  addPost('sequences_not_reduced', `SELECT COUNT(*) FROM (VALUES ('retailers', 'retailer_ids'), ('contractors', 'contractor_ids'),
      ('projects', 'legacy_projects'), ('project_estimations', 'legacy_project_estimations'),
      ('material_purchases', 'legacy_materials'), ('transactions', 'legacy_transactions'), ('contractor_bills', 'legacy_contractor_bills')) s
    WHERE COALESCE((SELECT seq FROM sqlite_sequence WHERE name = s.column1), 0) < COALESCE((SELECT seq FROM sqlite_sequence WHERE name = s.column2), 0)`);
  addPost('foreign_keys_clean', `SELECT ${['parties', 'retailers', 'contractors', 'material_catalog', 'projects', 'project_estimations',
    'material_purchases', 'transactions', 'contractor_bills'].map((t) => `(SELECT COUNT(*) FROM pragma_foreign_key_check(${lit(t)}))`).join(' + ')}`);
  addPost('integrity_check', `SELECT CASE WHEN (SELECT integrity_check FROM pragma_integrity_check LIMIT 1) = 'ok' THEN 0 ELSE 1 END`);
  for (const check of post) push(gateSelect(check.name, check.bad));
  const total = preCount + 1 + post.length + 1; // + pre count gate, + the post count gate itself
  push(gateSelect('post:all_gates_recorded',
    `SELECT CASE WHEN (SELECT COUNT(*) FROM _mig_gate) = ${total - 1} THEN 0 ELSE 1 END`));

  comment('Record the schema version only when every gate passed, then check it was written.');
  push(`INSERT INTO schema_migrations (version, name) SELECT 1, 'id-based-schema' WHERE ${PASS}`);
  push(gateSelect('post:version_recorded', `SELECT CASE WHEN EXISTS (SELECT 1 FROM schema_migrations WHERE version = 1) THEN 0 ELSE 1 END`));
  push('COMMIT');
  push(`SELECT 'COMMIT was reached. Confirm with 05_verify_report.sql in a new console session.' AS result`);

  return `-- 04_migrate.sql  THE MIGRATION. One transaction. Run only after 00 passed on a scratch copy, 01
-- and 03 are clean, the verified full backup exists and all writers are stopped.
-- Run the whole file in one go. A failed gate makes COMMIT fail and nothing is applied.
-- If the console reports any error, run ROLLBACK, then confirm with 05_verify_report.sql
-- that schema_migrations does not exist, and STOP.
${out.join('\n;\n')}
;
`;
}

// ---- 05 verify report ---------------------------------------------------------------------
function buildVerify() {
  const T = tablesAfter;
  const gate = `SELECT 'gate:' || name AS item, CASE WHEN ok = 1 THEN 'OK' ELSE 'STOP' END AS status, detail FROM _mig_gate`;
  const counts = `
UNION ALL SELECT 'count:' || name || ' legacy=' || legacy || ' new=' || n, CASE WHEN legacy = n THEN 'OK' ELSE 'STOP' END, NULL FROM (
  SELECT 'purchases' AS name, (SELECT COUNT(*) FROM ${T.materials}) AS legacy, (SELECT COUNT(*) FROM material_purchases) AS n
  UNION ALL SELECT 'transactions', (SELECT COUNT(*) FROM ${T.transactions}), (SELECT COUNT(*) FROM transactions)
  UNION ALL SELECT 'estimations', (SELECT COUNT(*) FROM ${T.estimations}), (SELECT COUNT(*) FROM project_estimations)
  UNION ALL SELECT 'projects', (SELECT COUNT(*) FROM ${T.projects}), (SELECT COUNT(*) FROM projects)
  UNION ALL SELECT 'contractor_bills', (SELECT COUNT(*) FROM ${T.bills}), (SELECT COUNT(*) FROM contractor_bills)
  UNION ALL SELECT 'retailers', (SELECT COUNT(*) FROM ${T.retailers}), (SELECT COUNT(*) FROM retailers WHERE archived_at IS NULL)
  UNION ALL SELECT 'contractors', (SELECT COUNT(*) FROM ${T.contractors}), (SELECT COUNT(*) FROM contractors WHERE archived_at IS NULL)
  UNION ALL SELECT 'material_defaults', (SELECT COUNT(*) FROM material_defaults), (SELECT COUNT(*) FROM material_catalog WHERE archived_at IS NULL))`;
  const totals = `
UNION ALL SELECT 'sum_paise:' || name || ' legacy=' || legacy || ' new=' || n, CASE WHEN legacy = n THEN 'OK' ELSE 'STOP' END, NULL FROM (
  SELECT 'purchase_totals' AS name, (SELECT COALESCE(SUM(${toPaise('totalPrice')}), 0) FROM ${T.materials}) AS legacy, (SELECT COALESCE(SUM(total_price_paise), 0) FROM material_purchases) AS n
  UNION ALL SELECT 'transaction_amounts', (SELECT COALESCE(SUM(${toPaise('amount')}), 0) FROM ${T.transactions}), (SELECT COALESCE(SUM(amount_paise), 0) FROM transactions)
  UNION ALL SELECT 'estimation_totals', (SELECT COALESCE(SUM(${toPaise('totalCost')}), 0) FROM ${T.estimations}), (SELECT COALESCE(SUM(total_cost_paise), 0) FROM project_estimations)
  UNION ALL SELECT 'project_service_charges', (SELECT COALESCE(SUM(${toPaise('totalServiceCharge')}), 0) FROM ${T.projects}), (SELECT COALESCE(SUM(total_service_charge_paise), 0) FROM projects))`;
  const state = `
UNION ALL SELECT 'schema_version', CASE WHEN (SELECT MAX(version) FROM schema_migrations) = 1 THEN 'OK' ELSE 'STOP' END, (SELECT MAX(version) FROM schema_migrations)
UNION ALL SELECT 'foreign_key_violations', CASE WHEN (SELECT COUNT(*) FROM pragma_foreign_key_check) = 0 THEN 'OK' ELSE 'STOP' END, (SELECT COUNT(*) FROM pragma_foreign_key_check)
UNION ALL SELECT 'seed_markers_transferred', CASE WHEN (SELECT COUNT(*) FROM app_migrations WHERE name NOT IN (SELECT name FROM seed_markers)) = 0 THEN 'OK' ELSE 'STOP' END, NULL
UNION ALL SELECT 'identity_map_rows', 'INFO', (SELECT COUNT(*) FROM migration_identity_map)`;
  return `-- 05_verify_report.sql  READ ONLY. Run after 04 and again after the new app is deployed.
-- Every row must say OK (INFO rows are for the record). Legacy tables are still present, so
-- counts and sums are compared with the original data. Record this output with the backup.
SELECT item, status, detail FROM (
${gate}
${counts}
${totals}
${state}
)
ORDER BY CASE status WHEN 'STOP' THEN 0 WHEN 'OK' THEN 1 ELSE 2 END, item
;
`;
}

// ---- 06 cleanup -----------------------------------------------------------------------------
function buildCleanup() {
  const legacyTables = [...[...renamePairs].reverse().map((t) => `legacy_${t}`), 'retailer_ids', 'contractor_ids', 'material_defaults', 'app_migrations', 'builders'];
  const working = ['_mig_party_plan', '_mig_retailer_ref', '_mig_contractor_ref', '_mig_material_ref', '_mig_provider_ref', '_mig_receiver_ref',
    '_mig_in_operator', '_mig_in_provider', '_mig_in_archived', '_mig_in_receiver', '_mig_in_per_unit'];
  const out = [];
  const push = (sql) => out.push(sql.trim());
  push('CREATE TABLE IF NOT EXISTS _mig_cleanup_approval (id INTEGER PRIMARY KEY CHECK (id = 1), token TEXT NOT NULL, backup_reference TEXT NOT NULL)');
  push('DELETE FROM _mig_cleanup_approval');
  push(`INSERT INTO _mig_cleanup_approval (id, token, backup_reference)
VALUES (1, 'REPLACE-WITH-APPROVAL-TOKEN', 'REPLACE: identifier of the verified full backup taken after 05 passed')`);
  push('PRAGMA foreign_keys = ON');
  push('BEGIN IMMEDIATE');
  push('CREATE TABLE _mig_cleanup_ok (v INTEGER PRIMARY KEY)');
  push('INSERT INTO _mig_cleanup_ok (v) VALUES (1)');
  push(`CREATE TABLE _mig_cleanup_gate (
  name TEXT PRIMARY KEY,
  ok INTEGER NOT NULL REFERENCES _mig_cleanup_ok (v) DEFERRABLE INITIALLY DEFERRED
)`);
  const gates = [
    ['cleanup:foreign_keys_enforced', `SELECT 1 - COALESCE((SELECT foreign_keys FROM pragma_foreign_keys), 0)`],
    ['cleanup:approval_token_edited', `SELECT 1 - COALESCE((SELECT token = 'CLEANUP-001-APPROVED' AND backup_reference NOT LIKE 'REPLACE%' FROM _mig_cleanup_approval), 0)`],
    ['cleanup:migration_recorded', `SELECT CASE WHEN (SELECT MAX(version) FROM schema_migrations) = 1 THEN 0 ELSE 1 END`],
    ['cleanup:migration_gates_all_passed', `SELECT COUNT(*) FROM _mig_gate WHERE ok <> 1`],
    ['cleanup:builders_still_empty', `SELECT COUNT(*) FROM builders`],
    ['cleanup:every_legacy_id_present_in_new_tables', `SELECT
        (SELECT COUNT(*) FROM (SELECT id FROM legacy_materials EXCEPT SELECT id FROM material_purchases))
      + (SELECT COUNT(*) FROM (SELECT id FROM legacy_transactions EXCEPT SELECT id FROM transactions))
      + (SELECT COUNT(*) FROM (SELECT id FROM legacy_project_estimations EXCEPT SELECT id FROM project_estimations))
      + (SELECT COUNT(*) FROM (SELECT id FROM legacy_projects EXCEPT SELECT id FROM projects))
      + (SELECT COUNT(*) FROM (SELECT id FROM legacy_contractor_bills EXCEPT SELECT id FROM contractor_bills))`],
    ['cleanup:foreign_keys_clean', `SELECT COUNT(*) FROM pragma_foreign_key_check`],
    ['cleanup:identity_map_present', `SELECT CASE WHEN (SELECT COUNT(*) FROM migration_identity_map WHERE migration = 1) > 0 THEN 0 ELSE 1 END`],
  ];
  for (const [name, bad] of gates) {
    push(`INSERT INTO _mig_cleanup_gate (name, ok) SELECT ${lit(name)}, CASE WHEN offending = 0 THEN 1 ELSE 0 END FROM (SELECT (${bad}) AS offending)`);
  }
  push(`INSERT INTO _mig_cleanup_gate (name, ok) SELECT 'cleanup:all_gates_recorded',
  CASE WHEN (SELECT COUNT(*) FROM _mig_cleanup_gate) = ${gates.length} THEN 1 ELSE 0 END`);
  push('CREATE VIEW _mig_cleanup_pass AS SELECT 1 AS ok WHERE NOT EXISTS (SELECT 1 FROM _mig_cleanup_gate WHERE ok <> 1)');
  // Destructive statements cannot be made conditional, so they are written as guarded deletes that
  // first prove the gates, and the commit itself is latched by the deferred foreign key above.
  push(`INSERT INTO _mig_cleanup_gate (name, ok)
SELECT 'cleanup:ready_to_drop', CASE WHEN EXISTS (SELECT 1 FROM _mig_cleanup_pass) THEN 1 ELSE 0 END`);
  for (const table of legacyTables) push(`DROP TABLE IF EXISTS ${table}`);
  push('DROP VIEW IF EXISTS _mig_pass');
  for (const table of working) push(`DROP TABLE IF EXISTS ${table}`);
  push(`INSERT INTO seed_markers (name) SELECT 'legacy-cleanup-001' WHERE EXISTS (SELECT 1 FROM _mig_cleanup_pass)`);
  push('COMMIT');
  push('SELECT name AS remaining_object FROM sqlite_master WHERE name LIKE \'legacy\\_%\' ESCAPE \'\\\' OR name LIKE \'\\_mig\\_%\' ESCAPE \'\\\' OR name IN (\'retailer_ids\', \'contractor_ids\', \'material_defaults\', \'app_migrations\', \'builders\')');
  return `-- 06_cleanup.sql  SEPARATELY AUTHORIZED. Do not run until:
--   * the new app has been live and verified against the migrated data,
--   * 05_verify_report.sql is all OK,
--   * a fresh full backup was taken after that, and
--   * you have been explicitly approved to remove the legacy objects.
-- To approve, replace the two REPLACE values in the first INSERT: the token must be exactly
-- CLEANUP-001-APPROVED. Run the whole file. If COMMIT fails, nothing was removed.
-- It drops: legacy_* tables, retailer_ids, contractor_ids (and their triggers), material_defaults,
-- app_migrations, builders, and the _mig_* working tables.
-- The audit table migration_identity_map and the _mig_gate / _mig_ok tables are kept.
${out.join('\n;\n')}
;
`;
}

function buildAbort() {
  return `-- 09_abort_drop_inputs.sql  Use only if you abandon the migration BEFORE 04 ran successfully.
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
`;
}

fs.mkdirSync(outDir, { recursive: true });
const files = {
  '00_canary.sql': buildCanary(),
  '01_inventory_report.sql': buildInventory(),
  '02_reviewed_inputs.sql': buildInputs(),
  '03_gate_report.sql': buildGateReport(),
  '04_migrate.sql': buildMigration(),
  '05_verify_report.sql': buildVerify(),
  '06_cleanup.sql': buildCleanup(),
  '09_abort_drop_inputs.sql': buildAbort(),
};
for (const [name, body] of Object.entries(files)) {
  const semicolonsInText = body.split('\n').filter((l) => l.trim().startsWith('--') && l.includes(';'));
  if (semicolonsInText.length) throw new Error(`Semicolon inside a comment in ${name}: ${semicolonsInText[0]}`);
  fs.writeFileSync(path.join(outDir, name), body);
  console.log(`wrote ${name} (${body.length} bytes)`);
}
