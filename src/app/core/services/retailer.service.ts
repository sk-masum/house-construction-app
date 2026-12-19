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

export interface RetailerPurchase {
  id: number;
  materialId: number;
  materialName: string;
  qty: number;
  unitPricePaise: number;
  totalPricePaise: number;
  deliveryDate: string;
  projectId: number | null;
  projectName: string | null;
}

export interface RetailerHistory {
  purchases: RetailerPurchase[];
  payments: DirectoryPayment[];
  projectPurchasesPaise: number;
  unassignedPurchasesPaise: number;
  linkedPaymentsPaise: number;
  unassignedPaymentsPaise: number;
  balancePaise: number;
}

const RETAILER_DIRECTORY: DirectoryDefinition = {
  kind: 'retailers',
  rateColumn: 'default_delivery_paise',
  categoryTable: 'retailer_categories',
  label: 'retailer',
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

  saveEntry(entry: DirectoryInput): Promise<DirectoryEntry> {
    return this.directory.saveEntry(RETAILER_DIRECTORY, entry);
  }

  deleteEntry(id: number): Promise<void> {
    return this.directory.deleteEntry(RETAILER_DIRECTORY, id);
  }

  async getRetailerHistory(retailer: DirectoryEntry): Promise<RetailerHistory> {
    const [purchaseRows, payments] = await Promise.all([
      this.coreDb.query(
        `SELECT m.id AS id, m.material_id AS materialId, c.name AS materialName, m.quantity_milli AS quantityMilli,
                m.unit_price_paise AS unitPricePaise, m.total_price_paise AS totalPricePaise,
                m.delivery_date AS deliveryDate, m.project_id AS projectId, p.name AS projectName
         FROM material_purchases m
         JOIN material_catalog c ON c.id = m.material_id
         LEFT JOIN projects p ON p.id = m.project_id
         WHERE m.retailer_id = ?
         ORDER BY m.delivery_date DESC, m.id DESC`,
        [retailer.id],
      ),
      this.directory.getPartyPayments(retailer.partyId),
    ]);

    const purchases: RetailerPurchase[] = purchaseRows.map((row: any) => ({
      id: Number(row.id),
      materialId: Number(row.materialId),
      materialName: String(row.materialName),
      qty: milliToQuantity(Number(row.quantityMilli)),
      unitPricePaise: Number(row.unitPricePaise),
      totalPricePaise: Number(row.totalPricePaise),
      deliveryDate: String(row.deliveryDate),
      projectId: row.projectId === null ? null : Number(row.projectId),
      projectName: row.projectName === null ? null : String(row.projectName),
    }));

    const projectIds = new Set(
      purchases.flatMap((purchase) => (purchase.projectId === null ? [] : [purchase.projectId])),
    );
    const categorizedPayments = categorizePayments(payments, projectIds);
    const projectPurchasesPaise = sum(purchases.filter((p) => p.projectId !== null), (p) => p.totalPricePaise);
    const unassignedPurchasesPaise = sum(purchases.filter((p) => p.projectId === null), (p) => p.totalPricePaise);
    const linkedPaymentsPaise = paymentTotal(categorizedPayments, 'linked');
    return {
      purchases,
      payments: categorizedPayments,
      projectPurchasesPaise,
      unassignedPurchasesPaise,
      linkedPaymentsPaise,
      unassignedPaymentsPaise: paymentTotal(categorizedPayments, 'unassigned'),
      balancePaise: subtract(projectPurchasesPaise, linkedPaymentsPaise),
    };
  }
}
