import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createClient } from '@libsql/client';
import ts from 'typescript';

const source = await readFile(new URL('./retailer-migration.ts', import.meta.url), 'utf8');
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { migrateRetailers } = await import(
  `data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`
);

test('migrates existing purchases and directories without changing their data', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await db.executeMultiple(`
      CREATE TABLE builders (name TEXT PRIMARY KEY, deliveryCharge REAL);
      CREATE TABLE materials (id INTEGER PRIMARY KEY, builderName TEXT, totalPrice REAL);
      CREATE TABLE contractors (name TEXT PRIMARY KEY);
      CREATE TABLE transactions (receiver TEXT, amount REAL);
      INSERT INTO builders VALUES ('Shop', 150);
      INSERT INTO materials VALUES (1, 'Shop', 900);
      INSERT INTO contractors VALUES ('Electrician');
      INSERT INTO transactions VALUES ('Shop', 500);
    `);
    await migrateRetailers(db);
    assert.deepEqual(
      { ...(await db.execute('SELECT name, deliveryCharge, phone FROM retailers')).rows[0] },
      { name: 'Shop', deliveryCharge: 150, phone: null },
    );
    assert.deepEqual(
      { ...(await db.execute('SELECT retailerName, totalPrice FROM materials')).rows[0] },
      { retailerName: 'Shop', totalPrice: 900 },
    );
    assert.equal((await db.execute('SELECT phone FROM contractors')).rows[0].phone, null);
    assert.equal((await db.execute('SELECT receiver FROM transactions')).rows[0].receiver, 'Shop');
    await db.execute("UPDATE retailers SET phone = '+91 123-456' WHERE name = 'Shop'");
    await migrateRetailers(db);
    assert.equal((await db.execute('SELECT phone FROM retailers')).rows[0].phone, '+91 123-456');
  } finally {
    db.close();
  }
});

test('handles a fresh database and an already migrated database', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await migrateRetailers(db);
    await db.executeMultiple(`
      CREATE TABLE retailers (name TEXT PRIMARY KEY, phone TEXT);
      CREATE TABLE materials (retailerName TEXT);
      CREATE TABLE contractors (name TEXT PRIMARY KEY, phone TEXT);
    `);
    await migrateRetailers(db);
    await migrateRetailers(db);
  } finally {
    db.close();
  }
});

test('rolls back renaming when the materials schema conflicts', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await db.executeMultiple(`
      CREATE TABLE builders (name TEXT PRIMARY KEY);
      CREATE TABLE materials (builderName TEXT, retailerName TEXT);
      INSERT INTO builders VALUES ('Shop');
    `);
    await assert.rejects(migrateRetailers(db), /exactly one retailer name/);
    assert.equal((await db.execute('SELECT name FROM builders')).rows[0].name, 'Shop');
    assert.equal(
      (await db.execute("SELECT name FROM sqlite_master WHERE name = 'retailers'")).rows.length,
      0,
    );
  } finally {
    db.close();
  }
});

test('allows an empty legacy builders table alongside retailers', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await db.executeMultiple(`
      CREATE TABLE builders (name TEXT);
      CREATE TABLE retailers (name TEXT);
      INSERT INTO retailers VALUES ('Shop');
    `);
    await migrateRetailers(db);
    await migrateRetailers(db);
    assert.equal((await db.execute('SELECT name FROM retailers')).rows[0].name, 'Shop');
    assert.equal((await db.execute('SELECT COUNT(*) AS count FROM builders')).rows[0].count, 0);
  } finally {
    db.close();
  }
});

test('rejects conflicting directory tables rather than merging data', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await db.executeMultiple(`
      CREATE TABLE builders (name TEXT);
      CREATE TABLE retailers (name TEXT);
      INSERT INTO builders VALUES ('Shop');
    `);
    await assert.rejects(migrateRetailers(db), /Both builders and retailers/);
    assert.equal((await db.execute('SELECT name FROM builders')).rows[0].name, 'Shop');
  } finally {
    db.close();
  }
});
