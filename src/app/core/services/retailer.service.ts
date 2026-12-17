import { Injectable } from '@angular/core';
import { CoreDbService } from './core-db.service';
import {
  categorizePayments,
  DirectoryDefinition,
  DirectoryEntry,
  DirectoryOperations,
  DirectoryPayment,
  DirectoryService,
  paymentTotal,
} from './directory.service';

export interface RetailerPurchase {
  id: number;
  name: string;
  qty: number;
  unitPrice: number;
  totalPrice: number | null;
  deliveryDate: string | null;
  projectId: number | null;
  linkedProjectId: number | null;
  projectName: string | null;
}

export interface RetailerHistory {
  purchases: RetailerPurchase[];
  payments: DirectoryPayment[];
  sharedProviderName: boolean;
  projectPurchases: number;
  unassignedPurchases: number;
  linkedPayments: number;
  unassignedPayments: number;
  balance: number;
}

const RETAILER_DIRECTORY: DirectoryDefinition = {
  kind: 'retailers',
  rateColumn: 'deliveryCharge',
  idsTable: 'retailer_ids',
  idNameColumn: 'retailerName',
  label: 'retailer',
  references: [{ table: 'materials', column: 'retailerName' }],
  otherNames: `SELECT name FROM contractors
    UNION SELECT contractorName AS name FROM projects
    UNION SELECT contractorName AS name FROM contractor_bills`,
};

@Injectable({ providedIn: 'root' })
export class RetailerService implements DirectoryOperations {
  constructor(
    private coreDb: CoreDbService,
    private directory: DirectoryService,
  ) {}

  getEntries(): Promise<DirectoryEntry[]> {
    return this.directory.getEntries(RETAILER_DIRECTORY);
  }

  getRetailer(id: number): Promise<DirectoryEntry | null> {
    return this.directory.getEntry(RETAILER_DIRECTORY, id);
  }

  saveEntry(entry: DirectoryEntry, previousName: string | null = null): Promise<DirectoryEntry> {
    return this.directory.saveEntry(RETAILER_DIRECTORY, entry, previousName);
  }

  deleteEntry(name: string): Promise<void> {
    return this.directory.deleteEntry(RETAILER_DIRECTORY, name);
  }

  async getRetailerHistory(name: string): Promise<RetailerHistory> {
    const [purchases, payments, sharedNames] = await Promise.all([
      this.coreDb.query<RetailerPurchase>(
        `SELECT m.id, m.name, m.qty, m.unitPrice, m.totalPrice, m.deliveryDate,
                m.projectId, p.id AS linkedProjectId, p.name AS projectName
         FROM materials m LEFT JOIN projects p ON p.id = m.projectId
         WHERE TRIM(m.retailerName) = ? ORDER BY m.deliveryDate DESC, m.id DESC`,
        [name],
      ),
      this.directory.getNameMatchedPayments(name),
      this.coreDb.query<{ name: string }>(
        `SELECT name FROM contractors WHERE TRIM(name) = ?
         UNION SELECT contractorName AS name FROM projects WHERE TRIM(contractorName) = ?
         UNION SELECT contractorName AS name FROM contractor_bills WHERE TRIM(contractorName) = ?
         LIMIT 1`,
        [name, name, name],
      ),
    ]);

    const projectIds = new Set(
      purchases.flatMap((purchase) =>
        purchase.linkedProjectId === null ? [] : [purchase.linkedProjectId],
      ),
    );
    const categorizedPayments = categorizePayments(payments, projectIds);
    const projectPurchases = purchases.reduce(
      (total, purchase) => total + (purchase.linkedProjectId !== null ? purchase.totalPrice ?? 0 : 0), 0,
    );
    const unassignedPurchases = purchases.reduce(
      (total, purchase) => total + (purchase.projectId === null ? purchase.totalPrice ?? 0 : 0), 0,
    );
    const linkedPayments = paymentTotal(categorizedPayments, 'linked');
    return {
      purchases,
      payments: categorizedPayments,
      sharedProviderName: sharedNames.length > 0,
      projectPurchases,
      unassignedPurchases,
      linkedPayments,
      unassignedPayments: paymentTotal(categorizedPayments, 'unassigned'),
      balance: projectPurchases - linkedPayments,
    };
  }
}
