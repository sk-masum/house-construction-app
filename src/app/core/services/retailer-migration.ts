import { Client } from '@libsql/client/web';

export async function migrateRetailers(db: Client): Promise<void> {
  const transaction = await db.transaction('write');
  try {
    const tables = await transaction.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('builders', 'retailers', 'materials', 'contractors')",
    );
    const names = new Set(tables.rows.map((row) => row['name']));
    if (names.has('builders') && names.has('retailers')) {
      const builders = await transaction.execute('SELECT 1 FROM builders LIMIT 1');
      if (builders.rows.length) {
        throw new Error('Both builders and retailers tables exist; manual migration is required.');
      }
    }
    if (names.has('builders') && !names.has('retailers')) {
      await transaction.execute('ALTER TABLE builders RENAME TO retailers');
      names.add('retailers');
    }

    if (names.has('materials')) {
      const columns = await transaction.execute('PRAGMA table_info(materials)');
      const hasBuilder = columns.rows.some((row) => row['name'] === 'builderName');
      const hasRetailer = columns.rows.some((row) => row['name'] === 'retailerName');
      if (hasBuilder === hasRetailer) {
        throw new Error('Materials must have exactly one retailer name column.');
      }
      if (hasBuilder) {
        await transaction.execute(
          'ALTER TABLE materials RENAME COLUMN builderName TO retailerName',
        );
      }
    }

    for (const table of ['retailers', 'contractors'] as const) {
      if (!names.has(table)) continue;
      const columns = await transaction.execute(`PRAGMA table_info(${table})`);
      if (!columns.rows.some((row) => row['name'] === 'phone')) {
        await transaction.execute(`ALTER TABLE ${table} ADD COLUMN phone TEXT`);
      }
    }
    if (names.has('retailers')) {
      const columns = await transaction.execute('PRAGMA table_info(retailers)');
      if (!columns.rows.some((row) => row['name'] === 'category')) {
        await transaction.execute(
          "ALTER TABLE retailers ADD COLUMN category TEXT NOT NULL DEFAULT 'General'",
        );
      }
    }
    await transaction.commit();
  } catch (error) {
    if (!transaction.closed) await transaction.rollback();
    throw error;
  } finally {
    transaction.close();
  }
}
