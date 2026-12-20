import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { CoreDbService } from './core-db.service';
import { ProjectService } from './project.service';
import {
  checkedAmount,
  add,
  milliToQuantity,
  MAX_RATE_PAISE,
  MoneyError,
  multiply,
} from '../money';

export type DeliveryMode = 'flat' | 'per_unit';

export interface CatalogMaterial {
  id: number;
  name: string;
  defaultPricePaise: number;
  deliveryMode: DeliveryMode;
}

export interface CatalogMaterialInput {
  id?: number | null;
  name: string;
  defaultPricePaise: number;
  deliveryMode: DeliveryMode;
}

/** A purchase. Money is paise, quantityMilli is thousandths; `qty` is the same quantity for display. */
export interface Material {
  id?: number;
  projectId: number | null;
  materialId: number;
  materialName: string;
  deliveryMode: DeliveryMode;
  retailerId: number;
  retailerName: string;
  quantityMilli: number;
  qty: number;
  unitPricePaise: number;
  deliveryChargePaise: number;
  totalPricePaise: number;
  deliveryDate: string;
}

export interface MaterialInput {
  id?: number | null;
  projectId: number | null;
  materialId: number;
  retailerId: number;
  quantityMilli: number;
  unitPricePaise: number;
  deliveryChargePaise: number;
  deliveryDate: string | Date;
}

export interface MaterialFilters {
  materialIds?: number[];
  retailerIds?: number[];
  startDate?: string;
  endDate?: string;
  sortOrder?: 'asc' | 'desc';
}

/**
 * total = quantity x unit price + delivery, where delivery is the flat charge or, for per-unit
 * materials, the per-unit rate x quantity. Every product is rounded half-up to a whole paisa.
 */
export function calculatePurchaseTotal(
  purchase: Pick<MaterialInput, 'quantityMilli' | 'unitPricePaise' | 'deliveryChargePaise'>,
  deliveryMode: DeliveryMode,
): number {
  const goods = multiply(purchase.unitPricePaise, purchase.quantityMilli);
  const delivery = deliveryMode === 'per_unit'
    ? multiply(purchase.deliveryChargePaise, purchase.quantityMilli)
    : purchase.deliveryChargePaise;
  return checkedAmount(add(goods, delivery));
}

const PURCHASE_SQL = `
  SELECT m.id AS id, m.project_id AS projectId, m.material_id AS materialId, c.name AS materialName,
         c.delivery_mode AS deliveryMode, m.retailer_id AS retailerId, rp.display_name AS retailerName,
         m.quantity_milli AS quantityMilli, m.unit_price_paise AS unitPricePaise,
         m.delivery_charge_paise AS deliveryChargePaise, m.total_price_paise AS totalPricePaise,
         m.delivery_date AS deliveryDate
  FROM material_purchases m
  JOIN material_catalog c ON c.id = m.material_id
  JOIN retailers r ON r.id = m.retailer_id
  JOIN parties rp ON rp.id = r.party_id`;

function toMaterial(row: any): Material {
  const quantityMilli = Number(row.quantityMilli);
  return {
    id: Number(row.id),
    projectId: row.projectId === null ? null : Number(row.projectId),
    materialId: Number(row.materialId),
    materialName: String(row.materialName),
    deliveryMode: row.deliveryMode === 'per_unit' ? 'per_unit' : 'flat',
    retailerId: Number(row.retailerId),
    retailerName: String(row.retailerName),
    quantityMilli,
    qty: milliToQuantity(quantityMilli),
    unitPricePaise: Number(row.unitPricePaise),
    deliveryChargePaise: Number(row.deliveryChargePaise),
    totalPricePaise: Number(row.totalPricePaise),
    deliveryDate: String(row.deliveryDate),
  };
}

function isoDate(value: string | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('Enter a valid delivery date.');
  return date.toISOString();
}

@Injectable({ providedIn: 'root' })
export class MaterialService {
  readonly catalogChanged$ = new Subject<void>();

  constructor(
    private coreDb: CoreDbService,
    private projectService: ProjectService,
  ) {}

  async getAllMaterials(): Promise<Material[]> {
    return (await this.coreDb.query(`${PURCHASE_SQL} ORDER BY m.delivery_date DESC, m.id DESC`)).map(toMaterial);
  }

  async getRecentMaterials(limit: number, projectId: number | null = null): Promise<Material[]> {
    return (await this.coreDb.query(
      `${PURCHASE_SQL} ${projectId === null ? '' : 'WHERE m.project_id = ?'} ORDER BY m.delivery_date DESC, m.id DESC LIMIT ?`,
      projectId === null ? [limit] : [projectId, limit],
    )).map(toMaterial);
  }

  /** Total purchased quantity per material, aggregated in SQL. */
  async getPurchasedQuantities(projectId: number | null = null): Promise<{ materialId: number; materialName: string; quantityMilli: number }[]> {
    const rows = await this.coreDb.query(
      `SELECT m.material_id AS materialId, c.name AS materialName, SUM(m.quantity_milli) AS quantityMilli
       FROM material_purchases m JOIN material_catalog c ON c.id = m.material_id
       ${projectId === null ? '' : 'WHERE m.project_id = ?'}
       GROUP BY m.material_id, c.name`,
      projectId === null ? [] : [projectId],
    );
    return rows.map((row: any) => ({
      materialId: Number(row.materialId),
      materialName: String(row.materialName),
      quantityMilli: Number(row.quantityMilli),
    }));
  }

  async getMaterialsForProject(projectId: number): Promise<Material[]> {
    return (await this.coreDb.query(
      `${PURCHASE_SQL} WHERE m.project_id = ? ORDER BY m.delivery_date DESC, m.id DESC`,
      [projectId],
    )).map(toMaterial);
  }

  async addMaterial(input: MaterialInput): Promise<number> {
    return this.savePurchase({ ...input, id: null });
  }

  async updateMaterial(input: MaterialInput): Promise<void> {
    if (!input.id) throw new Error('This purchase has no ID.');
    await this.savePurchase(input);
  }

  private async savePurchase(input: MaterialInput): Promise<number> {
    const deliveryDate = isoDate(input.deliveryDate);
    if (input.deliveryChargePaise < 0 || input.deliveryChargePaise > MAX_RATE_PAISE) {
      throw new MoneyError('Delivery charge is out of range.');
    }
    return this.coreDb.transaction(async (transaction) => {
      const material = await transaction.execute({
        sql: 'SELECT name, delivery_mode FROM material_catalog WHERE id = ?',
        args: [input.materialId],
      });
      const retailer = await transaction.execute({
        sql: `SELECT p.display_name AS name FROM retailers r JOIN parties p ON p.id = r.party_id WHERE r.id = ?`,
        args: [input.retailerId],
      });
      if (material.rows.length === 0) throw new Error('Choose a valid material.');
      if (retailer.rows.length === 0) throw new Error('Choose a valid retailer.');
      const mode: DeliveryMode = material.rows[0]['delivery_mode'] === 'per_unit' ? 'per_unit' : 'flat';
      const total = calculatePurchaseTotal(input, mode);
      const args = [
        input.materialId, input.retailerId, input.projectId,
        String(material.rows[0]['name']), String(retailer.rows[0]['name']),
        input.quantityMilli, input.unitPricePaise, input.deliveryChargePaise, total, deliveryDate,
      ];
      if (input.id) {
        const updated = await transaction.execute({
          sql: `UPDATE material_purchases SET material_id = ?, retailer_id = ?, project_id = ?,
                  material_name_snapshot = ?, retailer_name_snapshot = ?, quantity_milli = ?,
                  unit_price_paise = ?, delivery_charge_paise = ?, total_price_paise = ?, delivery_date = ?
                WHERE id = ?`,
          args: [...args, input.id],
        });
        if (updated.rowsAffected === 0) throw new Error('This purchase no longer exists.');
        return input.id;
      }
      const inserted = await transaction.execute({
        sql: `INSERT INTO material_purchases (material_id, retailer_id, project_id, material_name_snapshot,
                retailer_name_snapshot, quantity_milli, unit_price_paise, delivery_charge_paise,
                total_price_paise, delivery_date)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args,
      });
      return Number(inserted.lastInsertRowid);
    });
  }

  async deleteMaterial(id: number): Promise<void> {
    await this.coreDb.run('DELETE FROM material_purchases WHERE id = ?', [id]);
  }

  // --- FILTERS ---

  private buildFilterClause(filters: MaterialFilters) {
    let where = '1=1';
    const args: any[] = [];
    const activeProjectId = this.projectService.activeProjectId$.value;

    if (activeProjectId) {
      where += ` AND m.project_id = ?`;
      args.push(activeProjectId);
    }
    if (filters.materialIds?.length) {
      where += ` AND m.material_id IN (${filters.materialIds.map(() => '?').join(',')})`;
      args.push(...filters.materialIds);
    }
    if (filters.retailerIds?.length) {
      where += ` AND m.retailer_id IN (${filters.retailerIds.map(() => '?').join(',')})`;
      args.push(...filters.retailerIds);
    }
    if (filters.startDate && filters.endDate) {
      where += ` AND m.delivery_date >= ? AND m.delivery_date <= ?`;
      args.push(filters.startDate, filters.endDate);
    }
    return { where, args };
  }

  async getFilteredMaterials(filters: MaterialFilters): Promise<Material[]> {
    const { where, args } = this.buildFilterClause(filters);
    const order = filters.sortOrder === 'asc' ? 'ASC' : 'DESC';
    return (await this.coreDb.query(
      `${PURCHASE_SQL} WHERE ${where} ORDER BY m.delivery_date ${order}, m.id ${order}`,
      args,
    )).map(toMaterial);
  }

  // --- CATALOG (shared materials and their default prices) ---

  async getCatalog(): Promise<CatalogMaterial[]> {
    const rows = await this.coreDb.query(
      `SELECT id, name, default_price_paise AS defaultPricePaise, delivery_mode AS deliveryMode
       FROM material_catalog WHERE archived_at IS NULL ORDER BY name COLLATE NOCASE`,
    );
    return rows.map((row: any) => ({
      id: Number(row.id),
      name: String(row.name),
      defaultPricePaise: Number(row.defaultPricePaise),
      deliveryMode: row.deliveryMode === 'per_unit' ? 'per_unit' : 'flat',
    }));
  }

  /** Creates or updates a catalog material by ID; renaming keeps every purchase and estimate linked. */
  async saveCatalogMaterial(input: CatalogMaterialInput): Promise<number> {
    const name = input.name.trim();
    if (!name) throw new Error('Enter a material name.');
    if (!Number.isSafeInteger(input.defaultPricePaise) || input.defaultPricePaise < 0 || input.defaultPricePaise > MAX_RATE_PAISE) {
      throw new MoneyError('Default price is out of range.');
    }
    const id = await this.coreDb.transaction(async (transaction) => {
      const duplicate = await transaction.execute({
        sql: `SELECT id FROM material_catalog WHERE archived_at IS NULL AND name = ? COLLATE NOCASE AND id <> ?`,
        args: [name, input.id ?? 0],
      });
      if (duplicate.rows.length > 0) throw new Error('A material with that name already exists.');
      if (input.id) {
        const updated = await transaction.execute({
          sql: `UPDATE material_catalog SET name = ?, default_price_paise = ?, delivery_mode = ?
                WHERE id = ? AND archived_at IS NULL`,
          args: [name, input.defaultPricePaise, input.deliveryMode, input.id],
        });
        if (updated.rowsAffected === 0) throw new Error('This material no longer exists.');
        return input.id;
      }
      const inserted = await transaction.execute({
        sql: 'INSERT INTO material_catalog (name, default_price_paise, delivery_mode) VALUES (?, ?, ?)',
        args: [name, input.defaultPricePaise, input.deliveryMode],
      });
      return Number(inserted.lastInsertRowid);
    });
    this.catalogChanged$.next();
    return id;
  }
}
