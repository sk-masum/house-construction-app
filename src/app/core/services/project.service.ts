import { Injectable } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { CoreDbService } from './core-db.service';
import {
  add,
  checkedAmount,
  MAX_RATE_PAISE,
  milliToQuantity,
  MoneyError,
  multiply,
} from '../money';

/** A project with its contractor and recorded service terms. Money is paise; quantities thousandths. */
export interface Project {
  id?: number;
  name: string;
  contractorId: number;
  contractorName: string;
  serviceTypeId: number;
  serviceType: string;
  serviceProviderCategoryId: number;
  serviceProviderCategory: string;
  serviceRatePaise: number;
  serviceQtyMilli: number;
  serviceQty: number;
  totalServiceChargePaise: number;
  totalEstimatedMaterialCostPaise?: number;
  grandTotalPaise?: number;
}

export interface ProjectInput {
  id?: number | null;
  name: string;
  contractorId: number;
  serviceTypeId: number;
  serviceProviderCategoryId: number;
  serviceRatePaise: number;
  serviceQtyMilli: number;
}

export interface ProjectEstimation {
  id?: number;
  projectId: number;
  materialId: number;
  materialName: string;
  unitId: number;
  unit: string;
  quantityMilli: number;
  qty: number;
  unitPricePaise: number;
  totalCostPaise: number;
}

export interface ProjectEstimationInput {
  projectId: number;
  materialId: number;
  unitId: number;
  quantityMilli: number;
  unitPricePaise: number;
}

const PROJECT_COLUMNS = `
  SELECT p.id AS id, p.name AS name, p.contractor_id AS contractorId, cp.display_name AS contractorName,
         p.service_type_id AS serviceTypeId, st.name AS serviceType,
         p.service_provider_category_id AS serviceProviderCategoryId, sc.name AS serviceProviderCategory,
         p.service_rate_paise AS serviceRatePaise, p.service_qty_milli AS serviceQtyMilli,
         p.total_service_charge_paise AS totalServiceChargePaise`;
const PROJECT_FROM = `
  FROM projects p
  JOIN contractors c ON c.id = p.contractor_id
  JOIN parties cp ON cp.id = c.party_id
  JOIN service_types st ON st.id = p.service_type_id
  JOIN service_provider_categories sc ON sc.id = p.service_provider_category_id`;
const PROJECT_SQL = `${PROJECT_COLUMNS}${PROJECT_FROM}`;

function toProject(row: any): Project {
  return {
    id: Number(row.id),
    name: String(row.name),
    contractorId: Number(row.contractorId),
    contractorName: String(row.contractorName),
    serviceTypeId: Number(row.serviceTypeId),
    serviceType: String(row.serviceType),
    serviceProviderCategoryId: Number(row.serviceProviderCategoryId),
    serviceProviderCategory: String(row.serviceProviderCategory),
    serviceRatePaise: Number(row.serviceRatePaise),
    serviceQtyMilli: Number(row.serviceQtyMilli),
    serviceQty: milliToQuantity(Number(row.serviceQtyMilli)),
    totalServiceChargePaise: Number(row.totalServiceChargePaise),
  };
}

function toDashboardSummary(row: any = {}): DashboardSummary {
  return {
    serviceChargePaise: Number(row.service_charge_paise ?? 0),
    estimatedMaterialPaise: Number(row.estimated_material_paise ?? 0),
    contractorPaidPaise: Number(row.contractor_paid_paise ?? 0),
    materialPaidPaise: Number(row.material_paid_paise ?? 0),
    totalMaterialCostPaise: Number(row.total_material_cost_paise ?? 0),
    totalTransactionsPaise: Number(row.total_transactions_paise ?? 0),
  };
}

function toEstimation(row: any): ProjectEstimation {
  const quantityMilli = Number(row.quantityMilli);
  return {
    id: Number(row.id),
    projectId: Number(row.projectId),
    materialId: Number(row.materialId),
    materialName: String(row.materialName),
    unitId: Number(row.unitId),
    unit: String(row.unit),
    quantityMilli,
    qty: milliToQuantity(quantityMilli),
    unitPricePaise: Number(row.unitPricePaise),
    totalCostPaise: Number(row.totalCostPaise),
  };
}

export interface DashboardSummary {
  serviceChargePaise: number;
  estimatedMaterialPaise: number;
  contractorPaidPaise: number;
  materialPaidPaise: number;
  totalMaterialCostPaise: number;
  totalTransactionsPaise: number;
}

@Injectable({ providedIn: 'root' })
export class ProjectService {
  public activeProjectId$ = new BehaviorSubject<number | null>(null);
  public projectsListChanged$ = new Subject<void>();

  constructor(private coreDb: CoreDbService) {}

  async getProjects(): Promise<Project[]> {
    const rows = await this.coreDb.query(
      `${PROJECT_COLUMNS},
         COALESCE((SELECT SUM(e.total_cost_paise) FROM project_estimations e WHERE e.project_id = p.id), 0) AS estimatedPaise
       ${PROJECT_FROM} ORDER BY p.id DESC`,
    );
    return rows.map((row: any) => {
      const project = toProject(row);
      const estimated = Number(row.estimatedPaise);
      return {
        ...project,
        totalEstimatedMaterialCostPaise: estimated,
        grandTotalPaise: add(project.totalServiceChargePaise, estimated),
      };
    });
  }

  /** Reads the dashboard_summary view: one row for a project, or the all-projects row when null. */
  async getDashboardSummary(projectId: number | null): Promise<DashboardSummary> {
    if (projectId !== null) return this.getProjectDashboardSummary(projectId);
    return this.getAllProjectsDashboardSummary();
  }

  // The view's all-projects row leaves estimates and paid amounts at 0, so aggregate them from every project here.
  private async getAllProjectsDashboardSummary(): Promise<DashboardSummary> {
    const rows = await this.coreDb.query(
      `SELECT
         COALESCE((SELECT SUM(total_service_charge_paise) FROM projects), 0) AS service_charge_paise,
         COALESCE((SELECT SUM(total_cost_paise) FROM project_estimations), 0) AS estimated_material_paise,
         COALESCE((SELECT SUM(t.amount_paise) FROM transactions t
                   WHERE t.receiver_party_id IN (SELECT c.party_id FROM contractors c
                                                 WHERE c.id IN (SELECT contractor_id FROM projects))), 0) AS contractor_paid_paise,
         COALESCE((SELECT SUM(t.amount_paise) FROM transactions t
                   WHERE t.receiver_party_id NOT IN (SELECT c.party_id FROM contractors c
                                                     WHERE c.id IN (SELECT contractor_id FROM projects))), 0) AS material_paid_paise,
         COALESCE((SELECT SUM(total_price_paise) FROM material_purchases), 0) AS total_material_cost_paise,
         COALESCE((SELECT SUM(amount_paise) FROM transactions), 0) AS total_transactions_paise`,
    );
    return toDashboardSummary(rows[0]);
  }

  async getAllEstimations(): Promise<ProjectEstimation[]> {
    const rows = await this.coreDb.query(
      `SELECT e.id AS id, e.project_id AS projectId, e.material_id AS materialId, c.name AS materialName,
              e.unit_id AS unitId, u.name AS unit, e.quantity_milli AS quantityMilli,
              e.unit_price_paise AS unitPricePaise, e.total_cost_paise AS totalCostPaise
       FROM project_estimations e
       JOIN material_catalog c ON c.id = e.material_id
       JOIN units u ON u.id = e.unit_id
       ORDER BY e.id`,
    );
    return rows.map(toEstimation);
  }

  // Scoped to the project's own purchases and transactions; the dashboard_summary view's per-project rows use global totals.
  private async getProjectDashboardSummary(projectId: number): Promise<DashboardSummary> {
    const rows = await this.coreDb.query(
      `SELECT
         p.total_service_charge_paise AS service_charge_paise,
         COALESCE((SELECT SUM(e.total_cost_paise) FROM project_estimations e WHERE e.project_id = p.id), 0) AS estimated_material_paise,
         COALESCE((SELECT SUM(t.amount_paise) FROM transactions t
                   WHERE t.project_id = p.id
                     AND t.receiver_party_id = (SELECT c.party_id FROM contractors c WHERE c.id = p.contractor_id)), 0) AS contractor_paid_paise,
         COALESCE((SELECT SUM(t.amount_paise) FROM transactions t
                   WHERE t.project_id = p.id
                     AND t.receiver_party_id <> (SELECT c.party_id FROM contractors c WHERE c.id = p.contractor_id)), 0) AS material_paid_paise,
         COALESCE((SELECT SUM(m.total_price_paise) FROM material_purchases m WHERE m.project_id = p.id), 0) AS total_material_cost_paise,
         COALESCE((SELECT SUM(t.amount_paise) FROM transactions t WHERE t.project_id = p.id), 0) AS total_transactions_paise
       FROM projects p WHERE p.id = ?`,
      [projectId],
    );
    return toDashboardSummary(rows[0]);
  }

  async addProject(project: ProjectInput): Promise<number> {
    return this.saveProject({ ...project, id: null });
  }

  async updateProject(project: ProjectInput): Promise<void> {
    if (!project.id) throw new Error('This project has no ID.');
    await this.saveProject(project);
  }

  private async saveProject(input: ProjectInput): Promise<number> {
    if (!input.name.trim()) throw new Error('Enter a project name.');
    if (input.serviceRatePaise < 0 || input.serviceRatePaise > MAX_RATE_PAISE) {
      throw new MoneyError('Service rate is out of range.');
    }
    const total = checkedAmount(multiply(input.serviceRatePaise, input.serviceQtyMilli));
    const id = await this.coreDb.transaction(async (transaction) => {
      const contractor = await transaction.execute({
        sql: `SELECT p.display_name AS name FROM contractors c JOIN parties p ON p.id = c.party_id WHERE c.id = ?`,
        args: [input.contractorId],
      });
      if (contractor.rows.length === 0) throw new Error('Choose a valid service provider.');
      const args = [
        input.name.trim(), input.contractorId, String(contractor.rows[0]['name']),
        input.serviceTypeId, input.serviceProviderCategoryId,
        input.serviceRatePaise, input.serviceQtyMilli, total,
      ];
      if (input.id) {
        const updated = await transaction.execute({
          sql: `UPDATE projects SET name = ?, contractor_id = ?, contractor_name_snapshot = ?, service_type_id = ?,
                  service_provider_category_id = ?, service_rate_paise = ?, service_qty_milli = ?,
                  total_service_charge_paise = ? WHERE id = ?`,
          args: [...args, input.id],
        });
        if (updated.rowsAffected === 0) throw new Error('This project no longer exists.');
        return input.id;
      }
      const inserted = await transaction.execute({
        sql: `INSERT INTO projects (name, contractor_id, contractor_name_snapshot, service_type_id,
                service_provider_category_id, service_rate_paise, service_qty_milli, total_service_charge_paise)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args,
      });
      return Number(inserted.lastInsertRowid);
    });
    this.projectsListChanged$.next();
    return id;
  }

  /**
   * One atomic statement: the foreign keys detach purchases, transactions and bills (ON DELETE SET NULL)
   * and remove the estimations (ON DELETE CASCADE).
   */
  async deleteProject(id: number): Promise<void> {
    await this.coreDb.transaction(async (transaction) => {
      await transaction.execute({ sql: 'DELETE FROM projects WHERE id = ?', args: [id] });
    });
    this.projectsListChanged$.next();
  }

  async getProjectById(id: number): Promise<Project | undefined> {
    const rows = await this.coreDb.query(`${PROJECT_SQL} WHERE p.id = ?`, [id]);
    return rows[0] ? toProject(rows[0]) : undefined;
  }

  // --- ESTIMATIONS ---

  async getEstimationsForProject(projectId: number): Promise<ProjectEstimation[]> {
    const rows = await this.coreDb.query(
      `SELECT e.id AS id, e.project_id AS projectId, e.material_id AS materialId, c.name AS materialName,
              e.unit_id AS unitId, u.name AS unit, e.quantity_milli AS quantityMilli,
              e.unit_price_paise AS unitPricePaise, e.total_cost_paise AS totalCostPaise
       FROM project_estimations e
       JOIN material_catalog c ON c.id = e.material_id
       JOIN units u ON u.id = e.unit_id
       WHERE e.project_id = ? ORDER BY e.id`,
      [projectId],
    );
    return rows.map(toEstimation);
  }

  async addEstimation(est: ProjectEstimationInput): Promise<void> {
    const total = checkedAmount(multiply(est.unitPricePaise, est.quantityMilli));
    await this.coreDb.run(
      `INSERT INTO project_estimations (project_id, material_id, unit_id, quantity_milli, unit_price_paise, total_cost_paise)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [est.projectId, est.materialId, est.unitId, est.quantityMilli, est.unitPricePaise, total],
    );
  }

  async deleteEstimation(id: number): Promise<void> {
    await this.coreDb.run('DELETE FROM project_estimations WHERE id = ?', [id]);
  }
}
