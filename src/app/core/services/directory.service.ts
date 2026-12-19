import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { CoreDbService } from './core-db.service';
import { ensureLookup, GENERAL_CATEGORY, LookupTable } from './lookup.service';
import { MAX_RATE_PAISE, sum } from '../money';

export type DirectoryKind = 'retailers' | 'contractors';

export interface DirectoryEntry {
  id: number;
  partyId: number;
  name: string;
  categoryId: number;
  category: string;
  phone: string | null;
  defaultRatePaise: number;
  archived: boolean;
}

export interface DirectoryInput {
  id?: number | null;
  name: string;
  category: string;
  phone?: string | null;
  defaultRatePaise: number;
}

export interface DirectoryChange {
  kind: DirectoryKind;
}

export interface DirectoryDefinition {
  kind: DirectoryKind;
  rateColumn: 'default_delivery_paise' | 'default_rate_paise';
  categoryTable: LookupTable;
  label: 'retailer' | 'service provider';
}

export interface DirectoryOperations {
  getEntries(): Promise<DirectoryEntry[]>;
  saveEntry(entry: DirectoryInput): Promise<DirectoryEntry>;
  deleteEntry(id: number): Promise<void>;
}

export interface DirectoryPayment {
  id: number;
  amountPaise: number;
  dateTime: string;
  providerName: string;
  projectId: number | null;
  projectName: string | null;
  scope: 'linked' | 'unassigned' | 'other';
}

export function categorizePayments(
  payments: Omit<DirectoryPayment, 'scope'>[],
  projectIds: Set<number>,
): DirectoryPayment[] {
  return payments.map((payment) => ({
    ...payment,
    scope: payment.projectId === null
      ? 'unassigned'
      : projectIds.has(payment.projectId) ? 'linked' : 'other',
  }));
}

export function paymentTotal(payments: DirectoryPayment[], scope: DirectoryPayment['scope']): number {
  return sum(payments.filter((payment) => payment.scope === scope), (payment) => payment.amountPaise);
}

const ENTRY_SQL = (definition: DirectoryDefinition) => `
  SELECT d.id AS id, d.party_id AS partyId, p.display_name AS name, c.id AS categoryId, c.name AS category,
         d.phone AS phone, d.${definition.rateColumn} AS defaultRatePaise,
         CASE WHEN d.archived_at IS NULL THEN 0 ELSE 1 END AS archived
  FROM ${definition.kind} d
  JOIN parties p ON p.id = d.party_id
  JOIN ${definition.categoryTable} c ON c.id = d.category_id`;

function toEntry(row: any): DirectoryEntry {
  return {
    id: Number(row.id),
    partyId: Number(row.partyId),
    name: String(row.name),
    categoryId: Number(row.categoryId),
    category: String(row.category),
    phone: row.phone === null || row.phone === undefined ? null : String(row.phone),
    defaultRatePaise: Number(row.defaultRatePaise),
    archived: Number(row.archived) === 1,
  };
}

@Injectable({ providedIn: 'root' })
export class DirectoryService {
  readonly entriesChanged$ = new Subject<DirectoryChange>();

  constructor(private coreDb: CoreDbService) {}

  /** Active entries only: archived entries stay linked to their history but leave the lists. */
  async getEntries(definition: DirectoryDefinition): Promise<DirectoryEntry[]> {
    const rows = await this.coreDb.query(
      `${ENTRY_SQL(definition)} WHERE d.archived_at IS NULL ORDER BY p.display_name COLLATE NOCASE, d.id`,
    );
    return rows.map(toEntry);
  }

  /** By ID, including archived entries (history pages keep working after a delete). */
  async getEntry(definition: DirectoryDefinition, id: number): Promise<DirectoryEntry | null> {
    const rows = await this.coreDb.query(`${ENTRY_SQL(definition)} WHERE d.id = ?`, [id]);
    return rows[0] ? toEntry(rows[0]) : null;
  }

  async getPartyPayments(partyId: number): Promise<Omit<DirectoryPayment, 'scope'>[]> {
    const rows = await this.coreDb.query(
      `SELECT t.id AS id, t.amount_paise AS amountPaise, t.date_time AS dateTime,
              provider.display_name AS providerName, t.project_id AS projectId, pr.name AS projectName
       FROM transactions t
       JOIN parties provider ON provider.id = t.provider_party_id
       LEFT JOIN projects pr ON pr.id = t.project_id
       WHERE t.receiver_party_id = ?
       ORDER BY t.date_time DESC, t.id DESC`,
      [partyId],
    );
    return rows.map((row: any) => ({
      id: Number(row.id),
      amountPaise: Number(row.amountPaise),
      dateTime: String(row.dateTime),
      providerName: String(row.providerName),
      projectId: row.projectId === null ? null : Number(row.projectId),
      projectName: row.projectName === null ? null : String(row.projectName),
    }));
  }

  async saveEntry(definition: DirectoryDefinition, entry: DirectoryInput): Promise<DirectoryEntry> {
    const { kind, rateColumn, categoryTable, label } = definition;
    const name = entry.name.trim();
    const phone = entry.phone?.trim() || null;
    if (
      !name ||
      !Number.isSafeInteger(entry.defaultRatePaise) ||
      entry.defaultRatePaise < 0 ||
      entry.defaultRatePaise > MAX_RATE_PAISE
    ) {
      throw new Error('Enter a name and a valid non-negative amount for every entry.');
    }

    const savedId = await this.coreDb.transaction(async (transaction) => {
      const categoryId = await ensureLookup(transaction, categoryTable, entry.category?.trim() || GENERAL_CATEGORY);
      const duplicate = await transaction.execute({
        sql: `SELECT d.id FROM ${kind} d JOIN parties p ON p.id = d.party_id
              WHERE d.archived_at IS NULL AND p.display_name = ? COLLATE NOCASE AND d.id <> ?`,
        args: [name, entry.id ?? 0],
      });
      if (duplicate.rows.length > 0) {
        throw new Error(`That name is already used by another ${label}. Edit the existing entry instead.`);
      }

      if (entry.id === null || entry.id === undefined) {
        const party = await transaction.execute({
          sql: `INSERT INTO parties (display_name, original_name, origin) VALUES (?, ?, 'user')`,
          args: [name, name],
        });
        const created = await transaction.execute({
          sql: `INSERT INTO ${kind} (party_id, category_id, ${rateColumn}, phone) VALUES (?, ?, ?, ?)`,
          args: [Number(party.lastInsertRowid), categoryId, entry.defaultRatePaise, phone],
        });
        return Number(created.lastInsertRowid);
      }

      const existing = await transaction.execute({
        sql: `SELECT party_id FROM ${kind} WHERE id = ? AND archived_at IS NULL`,
        args: [entry.id],
      });
      if (existing.rows.length === 0) {
        throw new Error('This entry no longer exists. Close and reopen the list to refresh.');
      }
      await transaction.execute({
        sql: `UPDATE parties SET display_name = ? WHERE id = ?`,
        args: [name, Number(existing.rows[0]['party_id'])],
      });
      await transaction.execute({
        sql: `UPDATE ${kind} SET category_id = ?, ${rateColumn} = ?, phone = ? WHERE id = ?`,
        args: [categoryId, entry.defaultRatePaise, phone, entry.id],
      });
      return entry.id;
    });

    const saved = await this.getEntry(definition, savedId);
    if (!saved) throw new Error(`Could not read back the saved ${label}. Please reload.`);
    this.entriesChanged$.next({ kind });
    return saved;
  }

  /** Archives the entry (and its party when no other active role uses it); history stays linked. */
  async deleteEntry(definition: DirectoryDefinition, id: number): Promise<void> {
    const { kind } = definition;
    await this.coreDb.transaction(async (transaction) => {
      const archived = await transaction.execute({
        sql: `UPDATE ${kind} SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
              WHERE id = ? AND archived_at IS NULL RETURNING party_id`,
        args: [id],
      });
      if (archived.rows.length === 0) {
        throw new Error('This entry no longer exists. Close and reopen the list to refresh.');
      }
      await transaction.execute({
        sql: `UPDATE parties SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
              WHERE id = ? AND archived_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM retailers WHERE party_id = parties.id AND archived_at IS NULL)
                AND NOT EXISTS (SELECT 1 FROM contractors WHERE party_id = parties.id AND archived_at IS NULL)`,
        args: [Number(archived.rows[0]['party_id'])],
      });
    });
    this.entriesChanged$.next({ kind });
  }
}
