import { Injectable } from '@angular/core';
import { CoreDbService } from './core-db.service';
import {
  categorizePayments,
  DirectoryDefinition,
  DirectoryEntry,
  DirectoryInput,
  DirectoryOperations,
  DirectoryPayment,
  DirectoryService,
  paymentTotal,
} from './directory.service';
import { milliToQuantity, subtract, sum } from '../money';

export interface ProviderProject {
  id: number;
  name: string;
  serviceType: string;
  serviceRatePaise: number;
  serviceQty: number;
  totalServiceChargePaise: number;
}

export interface ProviderBill {
  id: number;
  description: string | null;
  amountPaise: number;
  billDate: string;
}

export interface ProviderHistory {
  projects: ProviderProject[];
  payments: DirectoryPayment[];
  bills: ProviderBill[];
  projectChargesPaise: number;
  linkedPaymentsPaise: number;
  unassignedPaymentsPaise: number;
  balancePaise: number;
}

const PROVIDER_DIRECTORY: DirectoryDefinition = {
  kind: 'contractors',
  rateColumn: 'default_rate_paise',
  categoryTable: 'service_provider_categories',
  label: 'service provider',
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

  saveEntry(entry: DirectoryInput): Promise<DirectoryEntry> {
    return this.directory.saveEntry(PROVIDER_DIRECTORY, entry);
  }

  deleteEntry(id: number): Promise<void> {
    return this.directory.deleteEntry(PROVIDER_DIRECTORY, id);
  }

  async getProviderHistory(provider: DirectoryEntry): Promise<ProviderHistory> {
    const [projectRows, payments, billRows] = await Promise.all([
      this.coreDb.query(
        `SELECT p.id AS id, p.name AS name, st.name AS serviceType, p.service_rate_paise AS serviceRatePaise,
                p.service_qty_milli AS serviceQtyMilli, p.total_service_charge_paise AS totalServiceChargePaise
         FROM projects p JOIN service_types st ON st.id = p.service_type_id
         WHERE p.contractor_id = ? ORDER BY p.id DESC`,
        [provider.id],
      ),
      this.directory.getPartyPayments(provider.partyId),
      this.coreDb.query(
        `SELECT id, description, amount_paise AS amountPaise, bill_date AS billDate
         FROM contractor_bills WHERE contractor_id = ? ORDER BY bill_date DESC, id DESC`,
        [provider.id],
      ),
    ]);

    const projects: ProviderProject[] = projectRows.map((row: any) => ({
      id: Number(row.id),
      name: String(row.name),
      serviceType: String(row.serviceType),
      serviceRatePaise: Number(row.serviceRatePaise),
      serviceQty: milliToQuantity(Number(row.serviceQtyMilli)),
      totalServiceChargePaise: Number(row.totalServiceChargePaise),
    }));
    const bills: ProviderBill[] = billRows.map((row: any) => ({
      id: Number(row.id),
      description: row.description === null ? null : String(row.description),
      amountPaise: Number(row.amountPaise),
      billDate: String(row.billDate),
    }));

    const projectIds = new Set(projects.map((project) => project.id));
    const categorizedPayments = categorizePayments(payments, projectIds);
    const projectChargesPaise = sum(projects, (project) => project.totalServiceChargePaise);
    const linkedPaymentsPaise = paymentTotal(categorizedPayments, 'linked');
    return {
      projects,
      payments: categorizedPayments,
      bills,
      projectChargesPaise,
      linkedPaymentsPaise,
      unassignedPaymentsPaise: paymentTotal(categorizedPayments, 'unassigned'),
      balancePaise: subtract(projectChargesPaise, linkedPaymentsPaise),
    };
  }
}
