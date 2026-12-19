import { Injectable, inject } from '@angular/core';
import { createClient, Client, Transaction } from '@libsql/client/web';
import { LoadingService } from './loading.service';
import { environment } from '../../../environments/environment';

/** Schema version this build of the app is written for (see database/schema.sql). */
export const REQUIRED_SCHEMA_VERSION = 2;

export class IncompatibleSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IncompatibleSchemaError';
  }
}

@Injectable({ providedIn: 'root' })
export class CoreDbService {
  private db!: Client;
  public readyPromise: Promise<void>;
  private loading = inject(LoadingService);

  constructor() {
    this.readyPromise = this.loading.track(() => this.initDb());
  }

  private async initDb(): Promise<void> {
    this.db = createClient({
      url: environment.tursoUrl,
      authToken: environment.tursoToken,
    });
    await this.verifySchema();
  }

  // The app never creates or alters tables. It only checks that the database was migrated to the
  // schema it was built for (database/README.md) and refuses to run otherwise.
  private async verifySchema(): Promise<void> {
    let version: number | null;
    let meta: Record<string, string>;
    try {
      const [versionResult, metaResult] = await this.db.batch([
        'SELECT MAX(version) AS version FROM schema_migrations',
        'SELECT key, value FROM database_meta',
      ], 'read');
      const raw = versionResult.rows[0]?.['version'];
      version = raw === null || raw === undefined ? null : Number(raw);
      meta = Object.fromEntries(metaResult.rows.map((row) => [String(row['key']), String(row['value'])]));
    } catch (error) {
      console.error('Schema check failed', error);
      throw new IncompatibleSchemaError(
        'The database has not been migrated to the ID-based schema this version of SiteLedger needs. ' +
        'Apply database/migrations/001_id_based_schema as described in database/README.md, or use the matching app release.',
      );
    }
    if (version !== REQUIRED_SCHEMA_VERSION) {
      throw new IncompatibleSchemaError(
        `The database schema version is ${version ?? 'unknown'} but this app needs ${REQUIRED_SCHEMA_VERSION}. Deploy the matching release.`,
      );
    }
    if (meta['currency'] !== 'INR' || meta['money_unit'] !== 'paise' || meta['quantity_scale'] !== '1000') {
      throw new IncompatibleSchemaError('The database uses money or quantity units this app does not support.');
    }
    await this.assertForeignKeys(this.db);
  }

  private async assertForeignKeys(executor: Pick<Client, 'execute'> | Transaction): Promise<void> {
    const result = await executor.execute('SELECT foreign_keys AS enabled FROM pragma_foreign_keys');
    if (Number(result.rows[0]?.['enabled']) !== 1) {
      throw new Error('Foreign key enforcement is off for this database connection. Refusing to continue.');
    }
  }

  async transaction<T>(work: (transaction: Transaction) => Promise<T>): Promise<T> {
    return this.loading.track(async () => {
      await this.readyPromise;
      const transaction = await this.db.transaction('write');
      try {
        await this.assertForeignKeys(transaction);
        const result = await work(transaction);
        await transaction.commit();
        return result;
      } catch (error) {
        if (!transaction.closed) await transaction.rollback();
        throw error;
      } finally {
        transaction.close();
      }
    });
  }

  async query<T = any>(sql: string, args: any[] = []): Promise<T[]> {
    return this.loading.track(async () => {
      await this.readyPromise;
      const result = await this.db.execute({ sql, args });
      return result.rows as unknown as T[];
    });
  }

  async run(sql: string, args: any[] = []): Promise<void> {
    await this.loading.track(async () => {
      await this.readyPromise;
      await this.db.execute({ sql, args });
    });
  }

  async insert(sql: string, args: any[] = []): Promise<number> {
    return this.loading.track(async () => {
      await this.readyPromise;
      const result = await this.db.execute({ sql, args });
      return Number(result.lastInsertRowid);
    });
  }
}
