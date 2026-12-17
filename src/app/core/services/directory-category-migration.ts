import { Client } from '@libsql/client/web';

export async function migrateDirectoryCategories(db: Client): Promise<void> {
  const transaction = await db.transaction('write');
  try {
    const contractors = await transaction.execute('PRAGMA table_info(contractors)');
    if (!contractors.rows.some((row) => row['name'] === 'category')) {
      await transaction.execute(
        "ALTER TABLE contractors ADD COLUMN category TEXT NOT NULL DEFAULT 'General'",
      );
    }

    const projects = await transaction.execute('PRAGMA table_info(projects)');
    if (!projects.rows.some((row) => row['name'] === 'serviceProviderCategory')) {
      await transaction.execute(
        "ALTER TABLE projects ADD COLUMN serviceProviderCategory TEXT DEFAULT 'General'",
      );
    }
    await transaction.commit();
  } catch (error) {
    if (!transaction.closed) await transaction.rollback();
    throw error;
  } finally {
    transaction.close();
  }
}
