import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { CoreDbService } from './core-db.service';

export type DirectoryKind = 'retailers' | 'contractors';

export interface DirectoryEntry {
  id?: number | null;
  name: string;
  category?: string;
  phone?: string | null;
  defaultRate: number;
}

export interface DirectoryChange {
  kind: DirectoryKind;
  previousName?: string;
  name?: string;
}

export interface DirectoryDefinition {
  kind: DirectoryKind;
  rateColumn: 'deliveryCharge' | 'sqftRate';
  idsTable: 'retailer_ids' | 'contractor_ids';
  idNameColumn: 'retailerName' | 'contractorName';
  label: 'retailer' | 'service provider';
  references: ReadonlyArray<{
    table: 'materials' | 'projects' | 'contractor_bills';
    column: 'retailerName' | 'contractorName';
  }>;
  otherNames: string;
}

export interface DirectoryOperations {
  getEntries(): Promise<DirectoryEntry[]>;
  saveEntry(entry: DirectoryEntry, previousName: string | null): Promise<DirectoryEntry>;
  deleteEntry(name: string): Promise<void>;
}

export interface DirectoryPayment {
  id: number;
  amount: number | null;
  dateTime: string | null;
  provider: string;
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
  return payments.reduce(
    (total, payment) => total + (payment.scope === scope ? payment.amount ?? 0 : 0), 0,
  );
}

@Injectable({ providedIn: 'root' })
export class DirectoryService {
  readonly entriesChanged$ = new Subject<DirectoryChange>();

  constructor(private coreDb: CoreDbService) {}

  async getEntries(definition: DirectoryDefinition): Promise<DirectoryEntry[]> {
    const { kind, rateColumn, idsTable, idNameColumn } = definition;
    return this.coreDb.query<DirectoryEntry>(
      `SELECT ids.id, entry.name, entry.category, entry.phone, entry.${rateColumn} AS defaultRate
       FROM ${kind} entry LEFT JOIN ${idsTable} ids ON ids.${idNameColumn} = entry.name
       ORDER BY entry.name COLLATE NOCASE`,
    );
  }

  async getEntry(definition: DirectoryDefinition, id: number): Promise<DirectoryEntry | null> {
    const { kind, rateColumn, idsTable, idNameColumn } = definition;
    const entries = await this.coreDb.query<DirectoryEntry>(
      `SELECT ids.id, entry.name, entry.category, entry.phone, entry.${rateColumn} AS defaultRate
       FROM ${kind} entry JOIN ${idsTable} ids ON ids.${idNameColumn} = entry.name WHERE ids.id = ?`,
      [id],
    );
    return entries[0] ?? null;
  }

  getNameMatchedPayments(name: string): Promise<Omit<DirectoryPayment, 'scope'>[]> {
    return this.coreDb.query(
      `SELECT t.id, t.amount, t.dateTime, t.provider, t.projectId, p.name AS projectName
       FROM transactions t LEFT JOIN projects p ON p.id = t.projectId
       WHERE TRIM(t.receiver) = ? ORDER BY t.dateTime DESC, t.id DESC`,
      [name],
    );
  }

  async saveEntry(
    definition: DirectoryDefinition,
    entry: DirectoryEntry,
    previousName: string | null = null,
  ): Promise<DirectoryEntry> {
    const { kind, rateColumn, idsTable, idNameColumn, label, otherNames } = definition;
    const normalized = {
      name: entry.name.trim(),
      category: entry.category?.trim() || 'General',
      phone: entry.phone?.trim() || null,
      defaultRate: entry.defaultRate,
    };
    if (
      !normalized.name ||
      !Number.isFinite(normalized.defaultRate) ||
      normalized.defaultRate < 0
    ) {
      throw new Error(
        'Enter a name and a valid non-negative amount for every entry.',
      );
    }
    const references = [
      ...definition.references,
      { table: 'transactions', column: 'receiver' },
      { table: 'transactions', column: 'provider' },
    ];
    const saved = await this.coreDb.transaction(async (transaction) => {
      const savedEntry = async (): Promise<DirectoryEntry> => {
        const result = await transaction.execute({
          sql: `SELECT id FROM ${idsTable} WHERE ${idNameColumn} = ?`,
          args: [normalized.name],
        });
        const id = Number(result.rows[0]?.['id']);
        if (!Number.isSafeInteger(id) || id < 1) {
          throw new Error(`Could not find the ${label} ID. Please retry.`);
        }
        return { ...normalized, id };
      };
      const existing = await transaction.execute({
        sql: `SELECT name FROM ${kind} WHERE name = ?`,
        args: [normalized.name],
      });
      if (normalized.name !== previousName && existing.rows.length > 0) {
        throw new Error('That name already exists. Edit the existing entry instead.');
      }

      if (previousName === null) {
        await transaction.execute({
          sql: `INSERT INTO ${kind} (name, category, phone, ${rateColumn}) VALUES (?, ?, ?, ?)`,
          args: [normalized.name, normalized.category, normalized.phone, normalized.defaultRate],
        });
        return savedEntry();
      }

      if (normalized.name !== previousName) {
        const sharedName = await transaction.execute({
          sql: `SELECT name FROM (${otherNames}) WHERE TRIM(name) IN (?, ?) LIMIT 1`,
          args: [previousName, normalized.name],
        });
        if (sharedName.rows.length > 0) {
          throw new Error(
            'This name is also used by the other directory or its historical records. ' +
            'A rename would mix payment histories; you can still edit the default amount.',
          );
        }
        const historyNames = references.map((reference) =>
          `SELECT TRIM(${reference.column}) AS name FROM ${reference.table}`,
        ).join(' UNION ');
        const existingHistory = await transaction.execute({
          sql: `SELECT name FROM (${historyNames}) WHERE name = ? LIMIT 1`,
          args: [normalized.name],
        });
        if (existingHistory.rows.length > 0) {
          throw new Error(
            'That name is already used in historical records. Choose a different name to avoid merging histories.',
          );
        }
      }
      const updated = await transaction.execute({
        sql: `UPDATE ${kind} SET name = ?, category = ?, phone = ?, ${rateColumn} = ? WHERE name = ?`,
        args: [normalized.name, normalized.category, normalized.phone, normalized.defaultRate, previousName],
      });

      if (updated.rowsAffected === 0) {
        throw new Error('This entry no longer exists. Close and reopen the list to refresh.');
      }

      if (normalized.name !== previousName) {
        for (const reference of references) {
          await transaction.execute({
            sql: `UPDATE ${reference.table} SET ${reference.column} = ? WHERE TRIM(${reference.column}) = ?`,
            args: [normalized.name, previousName],
          });
        }
      }
      return savedEntry();
    });

    this.entriesChanged$.next({
      kind,
      ...(previousName !== null && previousName !== normalized.name
        ? { previousName, name: normalized.name }
        : {}),
    });
    return saved;
  }

  async deleteEntry(definition: DirectoryDefinition, name: string): Promise<void> {
    const { kind } = definition;
    await this.coreDb.transaction(async (transaction) => {
      const deleted = await transaction.execute({
        sql: `DELETE FROM ${kind} WHERE name = ?`,
        args: [name],
      });
      if (deleted.rowsAffected === 0) {
        throw new Error('This entry no longer exists. Close and reopen the list to refresh.');
      }
    });
    this.entriesChanged$.next({ kind });
  }
}
