// Rehearses migration 001 on isolated copies of the legacy database.
//
//   node database/tools/rehearse.mjs --base <legacy-copy.db>
//
// The base file must be a COPY of the legacy database (never the production database).
// Each scenario gets a fresh target, restored from a dump of the base copy and executed three ways:
//   cli       sqlite3 script on a file, continues after errors        (worst-case console)
//   sequence  sqld (the libSQL server behind Turso) + executeMultiple (statements run as one sequence)
//   stream    sqld + one statement at a time on a single Hrana stream, continuing after errors
// Blocked scenarios must leave the database byte-for-byte unchanged in every mode.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const { createClient } = await import(path.join(root, 'node_modules/@libsql/client/lib-esm/node.js'));
const { createClient: createWebClient } = await import(path.join(root, 'node_modules/@libsql/client/lib-esm/web.js'));
const hrana = await import(path.join(root, 'node_modules/@libsql/hrana-client/lib-esm/index.js'));

const baseArg = process.argv.indexOf('--base');
if (baseArg < 0) throw new Error('Usage: rehearse.mjs --base <legacy-copy.db>');
const baseDb = path.resolve(process.argv[baseArg + 1]);
const sqldBinary = process.env.SQLD ?? 'sqld';
const pkg = path.join(root, 'database', 'migrations', '001_id_based_schema');
const read = (name) => fs.readFileSync(path.join(pkg, name), 'utf8');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rehearse-'));

// A portable dump (what `turso db create --from-dump` would replay): tables, rows, triggers, sequences.
function portableDump(file) {
  const q = (sql) => JSON.parse(execFileSync('sqlite3', ['-json', file, sql], { encoding: 'utf8', maxBuffer: 1 << 28 }) || '[]');
  const objects = q("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY rowid");
  const lines = [];
  for (const o of objects.filter((x) => x.type === 'table')) lines.push(`${o.sql};`);
  for (const o of objects.filter((x) => x.type === 'table')) {
    const cols = q(`SELECT name FROM pragma_table_info('${o.name}') ORDER BY cid`).map((c) => c.name);
    const quoted = cols.map((c) => `quote("${c}")`).join(" || ',' || ");
    for (const r of q(`SELECT ${quoted} AS v FROM "${o.name}" ORDER BY rowid`)) {
      lines.push(`INSERT INTO "${o.name}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${r.v});`);
    }
  }
  for (const o of objects.filter((x) => x.type !== 'table')) lines.push(`${o.sql};`);
  for (const s of q('SELECT name, seq FROM sqlite_sequence')) {
    lines.push(`DELETE FROM sqlite_sequence WHERE name = '${s.name}';`);
    lines.push(`INSERT INTO sqlite_sequence (name, seq) VALUES ('${s.name}', ${s.seq});`);
  }
  return lines.join('\n');
}
const baseDump = portableDump(baseDb);
let nextPort = 20000 + Math.floor(Math.random() * 20000);
const children = new Set();
process.on('exit', () => children.forEach((c) => c.kill()));
let failures = 0;
const log = (ok, text) => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`);
};
const codeOf = (sql) => sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').trim();
const statementsOf = (sql) => sql.split(';').map(codeOf).filter(Boolean); // naive split, like a simple console

// ---- targets ----------------------------------------------------------------------------------
async function digestOf(client) {
  const hash = crypto.createHash('sha256');
  const objects = (await client.execute("SELECT type, name, sql FROM sqlite_master WHERE name <> 'sqlite_sequence' ORDER BY name")).rows;
  for (const o of objects) {
    hash.update(JSON.stringify([o.type, o.name, o.sql]));
    if (o.type === 'table') {
      const data = await client.execute(`SELECT * FROM "${o.name}" ORDER BY rowid`);
      hash.update(JSON.stringify(data.rows.map((r) => Object.values(r).map(String))));
    }
  }
  const seq = await client.execute('SELECT name, seq FROM sqlite_sequence ORDER BY name');
  hash.update(JSON.stringify(seq.rows.map((r) => [r.name, String(r.seq)])));
  return hash.digest('hex');
}

async function makeTarget(name, mode, { empty = false } = {}) {
  if (mode === 'cli') {
    const file = path.join(work, `${name}.db`);
    execFileSync('sqlite3', [file], { input: empty ? '' : baseDump, encoding: 'utf8' });
    const client = createClient({ url: `file:${file}` });
    return {
      query: async (sql) => (await client.execute(sql)).rows.map((r) => ({ ...r })),
      script: async (sql) => { execFileSync('sqlite3', [file], { input: `PRAGMA foreign_keys = ON;\n${sql}`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }); },
      run: async (sql) => {
        try {
          execFileSync('sqlite3', [file], { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
          return [];
        } catch (error) { return [String(error.stderr || error.message).trim()]; }
      },
      digest: () => digestOf(client),
      close: () => client.close(),
    };
  }
  const port = nextPort++;
  const dir = fs.mkdtempSync(path.join(work, 'sqld-'));
  const child = spawn(sqldBinary, ['--no-welcome', '--http-listen-addr', `127.0.0.1:${port}`, '-d', dir], { stdio: 'ignore' });
  children.add(child);
  for (let i = 0; i < 200; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  const web = createWebClient({ url: `http://127.0.0.1:${port}` });
  if (!empty) await web.executeMultiple(baseDump);
  return {
    query: async (sql) => (await web.execute(sql)).rows.map((r) => ({ ...r })),
    script: async (sql) => { await web.executeMultiple(`PRAGMA foreign_keys = ON;\n${sql}`); },
    run: async (sql) => {
      if (mode === 'sequence') {
        try { await web.executeMultiple(sql); return []; } catch (error) { return [error.message]; }
      }
      const errors = [];
      const client = hrana.openWs(`ws://127.0.0.1:${port}`);
      const stream = client.openStream();
      for (const statement of statementsOf(sql)) {
        try { await stream.query(statement); } catch (error) { errors.push(`${error.message} :: ${statement.slice(0, 60).replace(/\s+/g, ' ')}`); }
      }
      stream.close();
      client.close();
      return errors;
    },
    digest: () => digestOf(web),
    close: async () => { web.close(); child.kill(); await new Promise((r) => setTimeout(r, 200)); },
  };
}

const MODES = ['cli', 'sequence', 'stream'];
const operatorReady = "UPDATE _mig_in_operator SET writes_stopped = 1, backup_reference = 'rehearsal backup';";

async function prepared(name, mode, { mutate, editInputs, attest = true } = {}) {
  const target = await makeTarget(`${name}-${mode}`, mode);
  if (mutate) await target.script(mutate);
  await target.script(editInputs ? editInputs(read('02_reviewed_inputs.sql')) : read('02_reviewed_inputs.sql'));
  if (attest) await target.script(operatorReady);
  return target;
}

const noStops = (rows, key = 'status') => rows.filter((r) => r[key] === 'STOP');
const select = (name) => read(name).replace(/;\s*$/, '');

async function blocked(name, options, expectGate, migration = read('04_migrate.sql')) {
  for (const mode of MODES) {
    const target = await prepared(name, mode, options);
    try {
      if (expectGate && mode === 'cli') {
        const report = await target.query(select('03_gate_report.sql'));
        log(noStops(report).some((r) => r.check_name === expectGate), `report names ${expectGate}`);
      }
      const before = await target.digest();
      await target.run(migration);
      const after = await target.digest();
      const applied = Number((await target.query("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'schema_migrations'"))[0].n) > 0;
      log(!applied && before === after, `[${mode}] blocked, database unchanged: ${name}`);
    } finally { await target.close(); }
  }
}

// ---- 0. canary ------------------------------------------------------------------------------------
console.log('== canary (sqld) ==');
for (const mode of ['sequence', 'stream']) {
  const target = await makeTarget(`canary-${mode}`, mode);
  try {
    const blocks = read('00_canary.sql').split(/^-- BLOCK /m).slice(1).map((b) => b.split('\n').slice(1).join('\n'));
    await target.run(blocks[1]);
    const rolled = (await target.query("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'canary_rolled_back'"))[0].n;
    log(Number(rolled) === 0, `[${mode}] canary 2: ROLLBACK discards DDL`);
    const errors = await target.run(blocks[3]);
    const leaked = (await target.query("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'canary_must_not_exist'"))[0].n;
    log(errors.some((e) => /FOREIGN KEY constraint failed/.test(e)) && Number(leaked) === 0,
      `[${mode}] canary 3: COMMIT with a failed gate errors and applies nothing`);
  } finally { await target.close(); }
}

// ---- 1. happy path --------------------------------------------------------------------------------
console.log('\n== happy path ==');
for (const mode of MODES) {
  const target = await prepared('happy', mode);
  try {
    const counts = (await target.query('SELECT (SELECT COUNT(*) FROM materials) AS m, (SELECT COUNT(*) FROM transactions) AS t'))[0];
    const report = await target.query(select('03_gate_report.sql'));
    log(noStops(report).length === 0, `[${mode}] 03 gate report is all OK before migrating`);
    const errors = await target.run(read('04_migrate.sql'));
    log(errors.length === 0, `[${mode}] migration ran without errors ${errors[0] ?? ''}`);
    const verify = await target.query(select('05_verify_report.sql'));
    log(noStops(verify).length === 0 && verify.some((r) => r.item === 'schema_version' && r.status === 'OK'),
      `[${mode}] 05 verify report all OK (${counts.m} purchases, ${counts.t} transactions)`);
    const normalized = "replace(replace(replace(sql, char(10), ''), ' ', ''), char(59), '')";
    const migrated = Object.fromEntries((await target.query(`SELECT name, ${normalized} AS s FROM sqlite_master WHERE sql IS NOT NULL`)).map((r) => [r.name, r.s]));

    if (mode === 'sequence') {
      const fresh = await makeTarget('fresh', 'cli', { empty: true });
      await fresh.script(fs.readFileSync(path.join(root, 'database', 'schema.sql'), 'utf8'));
      const objects = await fresh.query(`SELECT name, ${normalized} AS s FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'`);
      const drift = objects.filter((o) => migrated[o.name] !== o.s).map((o) => o.name);
      log(drift.length === 0 && objects.length > 30, `migrated objects are identical to schema.sql (${objects.length} compared) ${drift.join(',')}`);
      const seeds = await fresh.query("SELECT 'units' AS t, name FROM units UNION ALL SELECT 'service_types', name FROM service_types UNION ALL SELECT 'retailer_categories', name FROM retailer_categories UNION ALL SELECT 'service_provider_categories', name FROM service_provider_categories");
      let missing = 0;
      for (const s of seeds) {
        if ((await target.query(`SELECT 1 AS x FROM ${s.t} WHERE name = '${String(s.name).replaceAll("'", "''")}'`)).length === 0) missing++;
      }
      log(missing === 0, 'every schema.sql lookup seed exists after migration');
      fresh.close();

      const plan = async (sql) => (await target.query(`EXPLAIN QUERY PLAN ${sql}`)).map((r) => r.detail).join(' | ');
      const checks = [
        ['purchases by project', 'SELECT * FROM material_purchases WHERE project_id = 1 ORDER BY delivery_date DESC', /idx_purchases_project_date/],
        ['transactions by project', 'SELECT * FROM transactions WHERE project_id = 1 ORDER BY date_time DESC', /idx_transactions_project_date/],
        ['estimations by project', 'SELECT * FROM project_estimations WHERE project_id = 1', /idx_estimations_project/],
        ['transactions by receiver', 'SELECT * FROM transactions WHERE receiver_party_id = 1 ORDER BY date_time DESC', /idx_transactions_receiver/],
        ['purchases by retailer', 'SELECT * FROM material_purchases WHERE retailer_id = 1 ORDER BY delivery_date DESC', /idx_purchases_retailer/],
      ];
      for (const [label, sql, pattern] of checks) {
        const p = await plan(sql);
        log(pattern.test(p) && !/TEMP B-TREE/.test(p), `${label} uses its index without a sort (${p})`);
      }

      const projectId = (await target.query('SELECT id FROM projects ORDER BY id LIMIT 1'))[0].id;
      const before = (await target.query('SELECT (SELECT COUNT(*) FROM material_purchases) AS p, (SELECT COUNT(*) FROM transactions) AS t'))[0];
      await target.script(`DELETE FROM projects WHERE id = ${projectId};`);
      const after = (await target.query(`SELECT (SELECT COUNT(*) FROM material_purchases) AS p, (SELECT COUNT(*) FROM transactions) AS t,
        (SELECT COUNT(*) FROM material_purchases WHERE project_id = ${projectId}) AS pl,
        (SELECT COUNT(*) FROM project_estimations WHERE project_id = ${projectId}) AS el`))[0];
      log(after.p === before.p && after.t === before.t && after.pl === 0 && after.el === 0,
        'deleting a project keeps purchases/transactions (project NULL) and cascades estimations');
    }
  } finally { await target.close(); }
}

// ---- 2. rerun --------------------------------------------------------------------------------------
console.log('\n== rerun after success ==');
for (const mode of MODES) {
  const target = await prepared('rerun', mode);
  try {
    await target.run(read('04_migrate.sql'));
    const before = await target.digest();
    await target.run(read('04_migrate.sql'));
    log((await target.digest()) === before, `[${mode}] running 04 a second time changes nothing`);
  } finally { await target.close(); }
}

// ---- 3. blocked scenarios ----------------------------------------------------------------------------
console.log('\n== blocked scenarios ==');
const first = (table) => `(SELECT MIN(id) FROM ${table})`;
await blocked('schema-drift', { mutate: 'ALTER TABLE materials ADD COLUMN extra TEXT;' }, 'schema:legacy_object_sql_unchanged');
await blocked('populated-builders', { mutate: "INSERT INTO builders (name, deliveryCharge) VALUES ('X', 1);" }, 'legacy:builders_empty');
await blocked('inexact-amount', { mutate: `UPDATE transactions SET amount = 12.345 WHERE id = ${first('transactions')};` }, 'transactions:required_values');
await blocked('negative-amount', { mutate: `UPDATE materials SET totalPrice = -5 WHERE id = ${first('materials')};` }, 'purchases:money_and_quantity_exactly_convertible');
await blocked('quantity-precision', { mutate: `UPDATE materials SET qty = 1.2345 WHERE id = ${first('materials')};` }, 'purchases:money_and_quantity_exactly_convertible');
await blocked('orphan-project-link', { mutate: `UPDATE materials SET projectId = 999 WHERE id = ${first('materials')};` }, 'purchases:project_links_valid');
await blocked('missing-retailer', { mutate: `UPDATE materials SET retailerName = 'Ghost' WHERE id = ${first('materials')};` }, 'purchases:retailer_resolved');
await blocked('missing-material', { mutate: `UPDATE materials SET name = 'Ghost' WHERE id = ${first('materials')};` }, 'purchases:material_resolved');
await blocked('missing-contractor', { mutate: "UPDATE projects SET contractorName = 'Ghost';" }, 'projects:contractor_resolved');
await blocked('new-provider-text', { mutate: `UPDATE transactions SET provider = 'NewBank' WHERE id = ${first('transactions')};` }, 'transactions:providers_reviewed');
await blocked('ambiguous-receiver', { mutate: "INSERT INTO contractors (name, sqftRate, category) VALUES ('Nice', 0, 'General');" }, 'transactions:receivers_resolved');
await blocked('unknown-receiver', { mutate: `UPDATE transactions SET receiver = 'Stranger' WHERE id = ${first('transactions')};` }, 'transactions:receivers_resolved');
await blocked('case-variant-category', { mutate: "UPDATE retailers SET category = 'builders' WHERE name = 'Adhikary';" }, 'lookups:retailer_categories_no_case_variants');
await blocked('blank-category', { mutate: 'UPDATE projects SET serviceProviderCategory = NULL;' }, 'projects:required_values');
await blocked('unknown-marker', { mutate: "INSERT INTO app_migrations (name) VALUES ('mystery');" }, 'legacy:marker_names_known');
await blocked('stale-provider-input', {
  editInputs: (sql) => sql.replace("('Cash', 'Cash')", "('Cash', 'Cash'), ('Unused', 'Unused')"),
}, 'transactions:providers_reviewed');
await blocked('no-operator-attestation', { attest: false }, 'inputs:operator_attestation');
{
  // Remove the pre-copy gates for a bad row: only the post-copy gates and the commit latch can stop this.
  const migration = read('04_migrate.sql')
    .split('\n;\n')
    .filter((s) => !s.includes("'purchases:retailer_resolved'") && !s.includes("'gates:all_pre_gates_recorded'"))
    .join('\n;\n');
  await blocked('post-copy-gates-latch-commit', { mutate: `UPDATE materials SET retailerName = 'Ghost' WHERE id = ${first('materials')};` }, null, migration);
}

// ---- 4. other legitimate data shapes -------------------------------------------------------------------
console.log('\n== other data shapes ==');
{
  const target = await prepared('shapes', 'sequence', {
    mutate: `
      INSERT INTO contractor_bills (contractorName, projectDesc, qty, rate, totalAmount, billDate, projectId)
        VALUES ('Ajit', 'Wiring', 10.5, 250, 2625, '2026-12-01T00:00:00.000Z', ${first('projects')});
      INSERT INTO retailers (name, deliveryCharge, category) VALUES ('Custom Tiles', 0, 'Tiles Deluxe');
      UPDATE materials SET qty = 2.125, unitPrice = 12.6, totalPrice = 26.78 WHERE id = ${first('materials')};
      UPDATE transactions SET receiver = 'Gone Retailer' WHERE id = ${first('transactions')};
      UPDATE materials SET retailerName = 'Deleted Shop' WHERE id = (SELECT MAX(id) FROM materials);`,
    editInputs: (sql) => sql.replace('INSERT INTO _mig_in_per_unit', "INSERT INTO _mig_in_archived VALUES ('receiver', 'Gone Retailer'), ('retailer', 'Deleted Shop');\n;\nINSERT INTO _mig_in_per_unit"),
  });
  try {
    const errors = await target.run(read('04_migrate.sql'));
    log(errors.length === 0, `bills, custom category, 3-decimal quantity and archived identities migrate ${errors[0] ?? ''}`);
    const verify = await target.query(select('05_verify_report.sql'));
    log(noStops(verify).length === 0, '05 verify report all OK for these shapes');
    const info = (await target.query(`SELECT
      (SELECT COUNT(*) FROM contractor_bills) AS bills,
      (SELECT COUNT(*) FROM retailer_categories WHERE name = 'Tiles Deluxe') AS custom_category,
      (SELECT quantity_milli FROM material_purchases ORDER BY id LIMIT 1) AS qty_milli,
      (SELECT COUNT(*) FROM parties WHERE archived_at IS NOT NULL) AS archived_parties,
      (SELECT COUNT(*) FROM retailers WHERE archived_at IS NOT NULL) AS archived_retailers,
      (SELECT MAX(id) FROM retailers) AS max_retailer_id,
      (SELECT seq FROM sqlite_sequence WHERE name = 'retailers') AS retailer_seq`))[0];
    log(Number(info.bills) === 1 && Number(info.custom_category) === 1 && Number(info.qty_milli) === 2125
      && Number(info.archived_parties) === 2 && Number(info.archived_retailers) === 1 && Number(info.retailer_seq) >= Number(info.max_retailer_id),
    `shapes verified ${JSON.stringify(info)}`);
  } finally { await target.close(); }
}

// ---- 5. cleanup gate ----------------------------------------------------------------------------------------
console.log('\n== cleanup ==');
{
  const unedited = read('06_cleanup.sql');
  const approved = unedited
    .replace("'REPLACE-WITH-APPROVAL-TOKEN'", "'CLEANUP-001-APPROVED'")
    .replace("'REPLACE: identifier of the verified full backup taken after 05 passed'", "'rehearsal backup 2'");
  const legacyCount = "SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'legacy\\_%' ESCAPE '\\'";
  for (const mode of MODES) {
    const target = await prepared('cleanup', mode);
    try {
      await target.run(read('04_migrate.sql'));
      await target.run(unedited);
      log(Number((await target.query(legacyCount))[0].n) === 7, `[${mode}] cleanup without the approval token keeps every legacy object`);
      const errors = await target.run(approved);
      const leftovers = await target.query("SELECT name FROM sqlite_master WHERE name LIKE 'legacy\\_%' ESCAPE '\\' OR name IN ('retailer_ids','contractor_ids','material_defaults','app_migrations','builders') OR name LIKE '\\_mig\\_in\\_%' ESCAPE '\\'");
      const intact = (await target.query('SELECT (SELECT COUNT(*) FROM material_purchases) AS p, (SELECT COUNT(*) FROM parties) AS pa'))[0];
      const violations = await target.query('SELECT * FROM pragma_foreign_key_check');
      log(leftovers.length === 0 && errors.length === 0 && violations.length === 0 && Number(intact.p) > 0,
        `[${mode}] approved cleanup removes legacy objects and keeps the new data ${errors[0] ?? ''} ${leftovers.map((l) => l.name)}`);
    } finally { await target.close(); }
  }
  for (const mode of MODES) {
    const target = await prepared('cleanup-missing', mode);
    try {
      await target.run(read('04_migrate.sql'));
      await target.script('DELETE FROM material_purchases WHERE id = (SELECT MIN(id) FROM material_purchases);');
      await target.run(approved);
      log(Number((await target.query(legacyCount))[0].n) === 7, `[${mode}] cleanup refuses when a legacy ID is missing from the new tables`);
    } finally { await target.close(); }
  }
}

fs.rmSync(work, { recursive: true, force: true });
console.log(failures === 0 ? '\nALL REHEARSAL CHECKS PASSED' : `\n${failures} REHEARSAL CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
