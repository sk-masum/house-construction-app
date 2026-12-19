import { Injectable } from '@angular/core';
import { Transaction } from '@libsql/client/web';
import { CoreDbService } from './core-db.service';

export type LookupTable = 'retailer_categories' | 'service_provider_categories' | 'units' | 'service_types';

export interface Lookup {
  id: number;
  name: string;
}

export interface ServiceType extends Lookup {
  appliesContractorDefaultRate: boolean;
}

export const GENERAL_CATEGORY = 'General';

/** Finds a lookup row by (case-insensitive) name inside a transaction, creating it when missing. */
export async function ensureLookup(transaction: Transaction, table: LookupTable, rawName: string): Promise<number> {
  const name = rawName.trim();
  if (!name) throw new Error('A name is required.');
  const existing = await transaction.execute({
    sql: `SELECT id FROM ${table} WHERE name = ?`,
    args: [name],
  });
  if (existing.rows.length > 0) return Number(existing.rows[0]['id']);
  const created = await transaction.execute({ sql: `INSERT INTO ${table} (name) VALUES (?)`, args: [name] });
  return Number(created.lastInsertRowid);
}

@Injectable({ providedIn: 'root' })
export class LookupService {
  constructor(private coreDb: CoreDbService) {}

  private list(table: LookupTable): Promise<Lookup[]> {
    return this.coreDb.query<Lookup>(
      `SELECT id, name FROM ${table} WHERE archived_at IS NULL ORDER BY name COLLATE NOCASE`,
    );
  }

  getRetailerCategories(): Promise<Lookup[]> {
    return this.list('retailer_categories');
  }

  getServiceProviderCategories(): Promise<Lookup[]> {
    return this.list('service_provider_categories');
  }

  getUnits(): Promise<Lookup[]> {
    return this.list('units');
  }

  async getServiceTypes(): Promise<ServiceType[]> {
    const rows = await this.coreDb.query<{ id: number; name: string; applies: number }>(
      `SELECT id, name, applies_contractor_default_rate AS applies FROM service_types
       WHERE archived_at IS NULL ORDER BY id`,
    );
    return rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      appliesContractorDefaultRate: Number(row.applies) === 1,
    }));
  }
}
