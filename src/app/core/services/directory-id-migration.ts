import { Client } from '@libsql/client/web';

export async function migrateDirectoryIds(db: Client): Promise<void> {
  const transaction = await db.transaction('write');
  try {
    for (const { table, ids, nameColumn, label } of [
      { table: 'retailers', ids: 'retailer_ids', nameColumn: 'retailerName', label: 'Retailer' },
      { table: 'contractors', ids: 'contractor_ids', nameColumn: 'contractorName', label: 'Service provider' },
    ]) {
      await transaction.execute(`
        CREATE TABLE IF NOT EXISTS ${ids} (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ${nameColumn} TEXT NOT NULL UNIQUE
        )
      `);
      const orphanedIds = await transaction.execute(`
        SELECT ${ids}.id FROM ${ids}
        LEFT JOIN ${table} ON ${table}.name = ${ids}.${nameColumn}
        WHERE ${table}.name IS NULL LIMIT 1
      `);
      if (orphanedIds.rows.length) {
        throw new Error(`${label} IDs are inconsistent with the directory; manual repair is required.`);
      }
      await transaction.execute(`
        INSERT INTO ${ids} (${nameColumn})
        SELECT name FROM ${table}
        WHERE NOT EXISTS (
          SELECT 1 FROM ${ids} WHERE ${nameColumn} = ${table}.name
        )
      `);
      await transaction.execute(`
        CREATE TRIGGER IF NOT EXISTS ${ids}_insert AFTER INSERT ON ${table}
        BEGIN
          INSERT INTO ${ids} (${nameColumn}) VALUES (NEW.name);
        END
      `);
      await transaction.execute(`
        CREATE TRIGGER IF NOT EXISTS ${ids}_rename AFTER UPDATE OF name ON ${table}
        WHEN OLD.name <> NEW.name
        BEGIN
          UPDATE ${ids} SET ${nameColumn} = NEW.name WHERE ${nameColumn} = OLD.name;
        END
      `);
      await transaction.execute(`
        CREATE TRIGGER IF NOT EXISTS ${ids}_delete AFTER DELETE ON ${table}
        BEGIN
          DELETE FROM ${ids} WHERE ${nameColumn} = OLD.name;
        END
      `);
    }
    await transaction.commit();
  } catch (error) {
    if (!transaction.closed) await transaction.rollback();
    throw error;
  } finally {
    transaction.close();
  }
}
