import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createClient } from '@libsql/client';
import ts from 'typescript';

const source = await readFile(
  new URL('./directory-category-migration.ts', import.meta.url),
  'utf8',
);
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { migrateDirectoryCategories } = await import(
  `data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`
);

test('migrates existing data despite previously recorded migration markers', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await db.executeMultiple(`
      CREATE TABLE contractors (name TEXT PRIMARY KEY, sqftRate REAL);
      CREATE TABLE projects (id INTEGER PRIMARY KEY, contractorName TEXT);
      CREATE TABLE app_migrations (name TEXT PRIMARY KEY);
      INSERT INTO app_migrations VALUES ('add-contractor-category-v1');
      INSERT INTO app_migrations VALUES ('add-project-service-category-v1');
      INSERT INTO contractors VALUES ('Alex', 150);
      INSERT INTO projects VALUES (1, 'Alex');
    `);

    await migrateDirectoryCategories(db);
    assert.deepEqual(
      { ...(await db.execute('SELECT name, category, sqftRate FROM contractors')).rows[0] },
      { name: 'Alex', category: 'General', sqftRate: 150 },
    );
    assert.equal(
      (await db.execute('SELECT serviceProviderCategory FROM projects')).rows[0]
        .serviceProviderCategory,
      'General',
    );

    await db.execute("UPDATE contractors SET category = 'Electrician' WHERE name = 'Alex'");
    await db.execute("UPDATE projects SET serviceProviderCategory = 'Electrician' WHERE id = 1");
    await migrateDirectoryCategories(db);
    assert.equal((await db.execute('SELECT category FROM contractors')).rows[0].category, 'Electrician');
    assert.equal(
      (await db.execute('SELECT serviceProviderCategory FROM projects')).rows[0]
        .serviceProviderCategory,
      'Electrician',
    );
  } finally {
    db.close();
  }
});

test('leaves already migrated schemas unchanged', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await db.executeMultiple(`
      CREATE TABLE contractors (name TEXT PRIMARY KEY, category TEXT NOT NULL DEFAULT 'General', sqftRate REAL);
      CREATE TABLE projects (id INTEGER PRIMARY KEY, serviceProviderCategory TEXT DEFAULT 'General');
    `);
    await migrateDirectoryCategories(db);
    await db.execute("INSERT INTO contractors VALUES ('Alex', 'Tiler', 100)");
    assert.equal((await db.execute('SELECT category FROM contractors')).rows[0].category, 'Tiler');
  } finally {
    db.close();
  }
});

test('rolls back and reports migration failures', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await db.execute('CREATE TABLE contractors (name TEXT PRIMARY KEY, sqftRate REAL)');
    await assert.rejects(migrateDirectoryCategories(db));
    const columns = await db.execute('PRAGMA table_info(contractors)');
    assert.equal(columns.rows.some((row) => row.name === 'category'), false);
  } finally {
    db.close();
  }
});
