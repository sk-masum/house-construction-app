import { Injectable } from '@angular/core';
import { CoreDbService } from './core-db.service';
import { ProjectService } from './project.service';
import { MAX_AMOUNT_PAISE, MoneyError } from '../money';

/** A payment between two parties. `amountPaise` is integer paise. */
export interface Transaction {
  id?: number;
  amountPaise: number;
  dateTime: string;
  providerPartyId: number;
  providerName: string;
  receiverPartyId: number;
  receiverName: string;
  projectId: number | null;
}

export interface TransactionInput {
  id?: number | null;
  amountPaise: number;
  dateTime: string | Date;
  providerPartyId: number;
  receiverPartyId: number;
  projectId: number | null;
}

export interface TransactionFilters {
  providerPartyIds?: number[];
  receiverPartyIds?: number[];
  startDate?: string;
  endDate?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface PartyOption {
  partyId: number;
  name: string;
  group: 'Retailers' | 'Contractors' | 'Previous Receivers' | 'Providers';
}

const TRANSACTION_SQL = `
  SELECT t.id AS id, t.amount_paise AS amountPaise, t.date_time AS dateTime,
         t.provider_party_id AS providerPartyId, pp.display_name AS providerName,
         t.receiver_party_id AS receiverPartyId, rp.display_name AS receiverName, t.project_id AS projectId
  FROM transactions t
  JOIN parties pp ON pp.id = t.provider_party_id
  JOIN parties rp ON rp.id = t.receiver_party_id`;

function toTransaction(row: any): Transaction {
  return {
    id: Number(row.id),
    amountPaise: Number(row.amountPaise),
    dateTime: String(row.dateTime),
    providerPartyId: Number(row.providerPartyId),
    providerName: String(row.providerName),
    receiverPartyId: Number(row.receiverPartyId),
    receiverName: String(row.receiverName),
    projectId: row.projectId === null ? null : Number(row.projectId),
  };
}

@Injectable({ providedIn: 'root' })
export class TransactionService {
  constructor(
    private coreDb: CoreDbService,
    private projectService: ProjectService,
  ) {}

  async getAllTransactions(): Promise<Transaction[]> {
    return (await this.coreDb.query(`${TRANSACTION_SQL} ORDER BY t.date_time DESC, t.id DESC`)).map(toTransaction);
  }

  async getRecentTransactions(limit: number, projectId: number | null = null): Promise<Transaction[]> {
    return (await this.coreDb.query(
      `${TRANSACTION_SQL} ${projectId === null ? '' : 'WHERE t.project_id = ?'} ORDER BY t.date_time DESC, t.id DESC LIMIT ?`,
      projectId === null ? [limit] : [projectId, limit],
    )).map(toTransaction);
  }

  async getTransactionsForProject(projectId: number): Promise<Transaction[]> {
    return (await this.coreDb.query(
      `${TRANSACTION_SQL} WHERE t.project_id = ? ORDER BY t.date_time DESC, t.id DESC`,
      [projectId],
    )).map(toTransaction);
  }

  async addTransaction(input: TransactionInput): Promise<number> {
    return this.saveTransaction({ ...input, id: null });
  }

  async updateTransaction(input: TransactionInput): Promise<void> {
    if (!input.id) throw new Error('This transaction has no ID.');
    await this.saveTransaction(input);
  }

  private async saveTransaction(input: TransactionInput): Promise<number> {
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0 || input.amountPaise > MAX_AMOUNT_PAISE) {
      throw new MoneyError('Enter a valid amount.');
    }
    const when = new Date(input.dateTime);
    if (Number.isNaN(when.getTime())) throw new Error('Enter a valid date and time.');
    return this.coreDb.transaction(async (transaction) => {
      const names = await transaction.execute({
        sql: 'SELECT id, display_name FROM parties WHERE id IN (?, ?)',
        args: [input.providerPartyId, input.receiverPartyId],
      });
      const nameOf = (id: number) => names.rows.find((row) => Number(row['id']) === id)?.['display_name'];
      const provider = nameOf(input.providerPartyId);
      const receiver = nameOf(input.receiverPartyId);
      if (provider === undefined) throw new Error('Choose a valid provider.');
      if (receiver === undefined) throw new Error('Choose a valid receiver.');
      const args = [
        input.providerPartyId, input.receiverPartyId, input.projectId,
        String(provider), String(receiver), input.amountPaise, when.toISOString(),
      ];
      if (input.id) {
        const updated = await transaction.execute({
          sql: `UPDATE transactions SET provider_party_id = ?, receiver_party_id = ?, project_id = ?,
                  provider_name_snapshot = ?, receiver_name_snapshot = ?, amount_paise = ?, date_time = ?
                WHERE id = ?`,
          args: [...args, input.id],
        });
        if (updated.rowsAffected === 0) throw new Error('This transaction no longer exists.');
        return input.id;
      }
      const inserted = await transaction.execute({
        sql: `INSERT INTO transactions (provider_party_id, receiver_party_id, project_id, provider_name_snapshot,
                receiver_name_snapshot, amount_paise, date_time) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args,
      });
      return Number(inserted.lastInsertRowid);
    });
  }

  async deleteTransaction(id: number): Promise<void> {
    await this.coreDb.run('DELETE FROM transactions WHERE id = ?', [id]);
  }

  // --- PARTIES ---

  /** Active parties that are not an active retailer or service provider: banks, wallets, cash, people. */
  async getProviderOptions(): Promise<PartyOption[]> {
    const rows = await this.coreDb.query(
      `SELECT p.id AS partyId, p.display_name AS name FROM parties p
       WHERE p.archived_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM retailers r WHERE r.party_id = p.id AND r.archived_at IS NULL)
         AND NOT EXISTS (SELECT 1 FROM contractors c WHERE c.party_id = p.id AND c.archived_at IS NULL)
       ORDER BY p.display_name COLLATE NOCASE, p.id`,
    );
    return rows.map((row: any) => ({ partyId: Number(row.partyId), name: String(row.name), group: 'Providers' as const }));
  }

  async createProvider(rawName: string): Promise<number> {
    const name = rawName.trim();
    if (!name) throw new Error('Enter a provider name.');
    return this.coreDb.transaction(async (transaction) => {
      const existing = await transaction.execute({
        sql: 'SELECT id FROM parties WHERE archived_at IS NULL AND display_name = ? COLLATE NOCASE',
        args: [name],
      });
      if (existing.rows.length > 0) throw new Error('A provider with that name already exists. Select it from the list.');
      const created = await transaction.execute({
        sql: `INSERT INTO parties (display_name, original_name, origin) VALUES (?, ?, 'user')`,
        args: [name, name],
      });
      return Number(created.lastInsertRowid);
    });
  }

  /** Active retailers and service providers, plus parties that received payments but are no longer listed. */
  async getReceiverOptions(): Promise<PartyOption[]> {
    const rows = await this.coreDb.query(
      `SELECT partyId, name, grp FROM (
       SELECT p.id AS partyId, p.display_name AS name, 'Retailers' AS grp
         FROM retailers r JOIN parties p ON p.id = r.party_id WHERE r.archived_at IS NULL
       UNION ALL
       SELECT p.id, p.display_name, 'Contractors'
         FROM contractors c JOIN parties p ON p.id = c.party_id WHERE c.archived_at IS NULL
       UNION ALL
       SELECT p.id, p.display_name, 'Previous Receivers'
         FROM parties p
         WHERE EXISTS (SELECT 1 FROM transactions t WHERE t.receiver_party_id = p.id)
           AND NOT EXISTS (SELECT 1 FROM retailers r WHERE r.party_id = p.id AND r.archived_at IS NULL)
           AND NOT EXISTS (SELECT 1 FROM contractors c WHERE c.party_id = p.id AND c.archived_at IS NULL)
       ) ORDER BY grp, name COLLATE NOCASE, partyId`,
    );
    return rows.map((row: any) => ({
      partyId: Number(row.partyId),
      name: String(row.name),
      group: row.grp as PartyOption['group'],
    }));
  }

  // --- FILTERS ---

  private buildTransactionFilterClause(filters: TransactionFilters) {
    let where = '1=1';
    const args: any[] = [];
    const activeProjectId = this.projectService.activeProjectId$.value;

    if (activeProjectId) {
      where += ` AND t.project_id = ?`;
      args.push(activeProjectId);
    }
    if (filters.providerPartyIds?.length) {
      where += ` AND t.provider_party_id IN (${filters.providerPartyIds.map(() => '?').join(',')})`;
      args.push(...filters.providerPartyIds);
    }
    if (filters.receiverPartyIds?.length) {
      where += ` AND t.receiver_party_id IN (${filters.receiverPartyIds.map(() => '?').join(',')})`;
      args.push(...filters.receiverPartyIds);
    }
    if (filters.startDate && filters.endDate) {
      where += ` AND t.date_time >= ? AND t.date_time <= ?`;
      args.push(filters.startDate, filters.endDate);
    }
    return { where, args };
  }

  async getFilteredTransactions(filters: TransactionFilters): Promise<Transaction[]> {
    const { where, args } = this.buildTransactionFilterClause(filters);
    const order = filters.sortOrder === 'asc' ? 'ASC' : 'DESC';
    return (await this.coreDb.query(
      `${TRANSACTION_SQL} WHERE ${where} ORDER BY t.date_time ${order}, t.id ${order}`,
      args,
    )).map(toTransaction);
  }
}
