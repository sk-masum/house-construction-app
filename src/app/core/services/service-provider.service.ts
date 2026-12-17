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

export interface ProviderProject {
  id: number;
  name: string;
  serviceType: string;
  serviceRate: number;
  serviceQty: number;
  totalServiceCharge: number | null;
}

export interface ProviderBill {
  id: number;
  projectDesc: string | null;
  totalAmount: number | null;
  billDate: string | null;
}

export interface ProviderHistory {
  projects: ProviderProject[];
  payments: DirectoryPayment[];
  bills: ProviderBill[];
  sharedRetailerName: boolean;
  projectCharges: number;
  linkedPayments: number;
  unassignedPayments: number;
  balance: number;
}

const PROVIDER_DIRECTORY: DirectoryDefinition = {
  kind: 'contractors',
  rateColumn: 'sqftRate',
  idsTable: 'contractor_ids',
  idNameColumn: 'contractorName',
  label: 'service provider',
  references: [
    { table: 'projects', column: 'contractorName' },
    { table: 'contractor_bills', column: 'contractorName' },
  ],
  otherNames: `SELECT name FROM retailers UNION SELECT retailerName AS name FROM materials`,
};

@Injectable({ providedIn: 'root' })
export class ServiceProviderService implements DirectoryOperations {
  constructor(
    private coreDb: CoreDbService,
    private directory: DirectoryService,
  ) {}

  getEntries(): Promise<DirectoryEntry[]> {
    return this.directory.getEntries(PROVIDER_DIRECTORY);
  }

  getProvider(id: number): Promise<DirectoryEntry | null> {
    return this.directory.getEntry(PROVIDER_DIRECTORY, id);
  }

  saveEntry(entry: DirectoryEntry, previousName: string | null = null): Promise<DirectoryEntry> {
    return this.directory.saveEntry(PROVIDER_DIRECTORY, entry, previousName);
  }

  deleteEntry(name: string): Promise<void> {
    return this.directory.deleteEntry(PROVIDER_DIRECTORY, name);
  }

  async getProviderHistory(name: string): Promise<ProviderHistory> {
    const [projects, payments, bills, sharedNames] = await Promise.all([
      this.coreDb.query<ProviderProject>(
        `SELECT id, name, serviceType, serviceRate, serviceQty, totalServiceCharge
         FROM projects WHERE TRIM(contractorName) = ? ORDER BY id DESC`,
        [name],
      ),
      this.directory.getNameMatchedPayments(name),
      this.coreDb.query<ProviderBill>(
        `SELECT id, projectDesc, totalAmount, billDate FROM contractor_bills
         WHERE TRIM(contractorName) = ? ORDER BY billDate DESC, id DESC`,
        [name],
      ),
      this.coreDb.query<{ name: string }>(
        `SELECT name FROM retailers WHERE TRIM(name) = ?
         UNION SELECT retailerName AS name FROM materials WHERE TRIM(retailerName) = ?
         LIMIT 1`,
        [name, name],
      ),
    ]);

    const projectIds = new Set(projects.map((project) => project.id));
    const categorizedPayments = categorizePayments(payments, projectIds);
    const projectCharges = projects.reduce(
      (total, project) => total + (project.totalServiceCharge ?? 0), 0,
    );
    const linkedPayments = paymentTotal(categorizedPayments, 'linked');
    const unassignedPayments = paymentTotal(categorizedPayments, 'unassigned');
    return {
      projects,
      payments: categorizedPayments,
      bills,
      sharedRetailerName: sharedNames.length > 0,
      projectCharges,
      linkedPayments,
      unassignedPayments,
      balance: projectCharges - linkedPayments,
    };
  }
}
