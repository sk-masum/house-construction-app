import { Component, OnInit, ChangeDetectorRef, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import {
  Material,
  MaterialService,
} from '../../core/services/material.service';
import {
  Project,
  ProjectEstimation,
  ProjectService,
} from '../../core/services/project.service';
import { TransactionService } from '../../core/services/transaction.service';
import { DirectoryService } from '../../core/services/directory.service';
import { ServiceProviderService } from '../../core/services/service-provider.service';
import {
  add,
  formatPaise,
  milliToQuantity,
  subtract,
  sum,
} from '../../core/money';

import {
  provideCharts,
  withDefaultRegisterables,
} from 'ng2-charts';

import { BalanceComponent } from './components/balance/balance.component';
import {
  EstimationComponent,
  MaterialProgress,
} from './components/estimation/estimation.component';
import { BudgetComparisonComponent } from './components/budget-comparison/budget-comparison.component';
import {
  DashboardActivity,
  RecentActivityComponent,
} from './components/recent-activity/recent-activity.component';
import { MaterialsOverviewComponent } from './components/materials-overview/materials-overview.component';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    BalanceComponent,
    EstimationComponent,
    BudgetComparisonComponent,
    RecentActivityComponent,
    MaterialsOverviewComponent,
  ],
  providers: [provideCharts(withDefaultRegisterables())],
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent implements OnInit, OnDestroy {
  private projectSub!: Subscription;
  totalMaterialCostPaise = 0;
  totalTransactionsPaise = 0;
  recentActivity: DashboardActivity[] = [];

  activeProject: Project | null = null;
  totalServiceChargePaise = 0;
  progressData: MaterialProgress[] = [];
  totalLiabilityPaise = 0; // Material + Labor

  outstandingBalancePaise = 0;
  isAdvance = false;

  totalEstimatedMaterialCostPaise = 0;

  contractorTotalPaise = 0;
  contractorPaidPaise = 0;
  materialTotalPaise = 0;
  materialPaidPaise = 0;

  constructor(
    private projectService: ProjectService,
    private materialService: MaterialService,
    private transactionService: TransactionService,
    private directoryService: DirectoryService,
    private serviceProviderService: ServiceProviderService,
    private cdr: ChangeDetectorRef,
  ) {}

  async ngOnInit() {
    this.projectSub = this.projectService.activeProjectId$.subscribe(
      async () => {
        await this.loadDashboardData();
      },
    );
    this.projectSub.add(this.directoryService.entriesChanged$.subscribe(
      async () => {
        await this.loadDashboardData();
      },
    ));
  }

  async loadDashboardData() {
    const currentProjectId = this.projectService.activeProjectId$.value;
    const [materials, transactions] = await Promise.all([
      this.materialService.getFilteredMaterials({}),
      this.transactionService.getFilteredTransactions({}),
    ]);

    if (currentProjectId !== null) {
      const [project, estimations] = await Promise.all([
        this.projectService.getProjectById(currentProjectId),
        this.projectService.getEstimationsForProject(currentProjectId),
      ]);
      const contractor = project
        ? await this.serviceProviderService.getProvider(project.contractorId)
        : null;

      this.contractorTotalPaise = project?.totalServiceChargePaise || 0;
      this.materialTotalPaise = sum(estimations, (est) => est.totalCostPaise);
      // Reset counters
      this.contractorPaidPaise = 0;
      this.materialPaidPaise = 0;

      for (const txn of transactions) {
        // If the money was paid to the primary contractor, count it towards labor
        if (contractor && txn.receiverPartyId === contractor.partyId) {
          this.contractorPaidPaise = add(this.contractorPaidPaise, txn.amountPaise);
        } else {
          // Otherwise, assume it was paid to a hardware store/retailer for materials
          this.materialPaidPaise = add(this.materialPaidPaise, txn.amountPaise);
        }
      }
      this.activeProject = project ?? null;
      this.progressData = this.buildProgressData(estimations, materials);
      this.totalServiceChargePaise = this.activeProject?.totalServiceChargePaise || 0;
      this.totalEstimatedMaterialCostPaise = this.materialTotalPaise;
    } else {
      this.activeProject = null;
      this.progressData = [];
      this.totalEstimatedMaterialCostPaise = 0;
      const projects = await this.projectService.getProjects();
      this.totalServiceChargePaise = sum(
        projects,
        (project) => project.totalServiceChargePaise,
      );
    }

    this.totalMaterialCostPaise = sum(materials, (material) => material.totalPricePaise);
    this.totalTransactionsPaise = sum(transactions, (transaction) => transaction.amountPaise);

    this.totalLiabilityPaise = add(this.totalMaterialCostPaise, this.totalServiceChargePaise);
    this.outstandingBalancePaise = subtract(this.totalLiabilityPaise, this.totalTransactionsPaise);
    this.isAdvance = this.outstandingBalancePaise < 0;

    const mappedMaterials = materials.map((material) => ({
      title: `Material: ${material.materialName}`,
      subtitle: `₹${formatPaise(material.totalPricePaise)}`,
      date: material.deliveryDate,
      color: 'blue',
    }));
    const mappedTrans = transactions.map((transaction) => ({
      title: `Paid: ${transaction.receiverName}`,
      subtitle: `₹${formatPaise(transaction.amountPaise)}`,
      date: transaction.dateTime,
      color: 'green',
    }));
    this.recentActivity = [...mappedMaterials, ...mappedTrans]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 5);

    this.cdr.detectChanges();
  }

  private buildProgressData(
    estimations: ProjectEstimation[],
    materials: Material[],
  ): MaterialProgress[] {
    const progress = new Map<number, MaterialProgress>();
    for (const estimation of estimations) {
      const item = progress.get(estimation.materialId) ?? {
        materialId: estimation.materialId,
        materialName: estimation.materialName,
        estimatedQtyMilli: 0,
        estimatedQty: 0,
        unit: estimation.unit,
        actualQtyMilli: 0,
        actualQty: 0,
        overQty: 0,
        percent: 0,
      };
      item.estimatedQtyMilli = add(item.estimatedQtyMilli, estimation.quantityMilli);
      if (estimation.unit > item.unit) item.unit = estimation.unit;
      progress.set(estimation.materialId, item);
    }

    for (const material of materials) {
      const item = progress.get(material.materialId) ?? {
        materialId: material.materialId,
        materialName: material.materialName,
        estimatedQtyMilli: 0,
        estimatedQty: 0,
        unit: 'Units',
        actualQtyMilli: 0,
        actualQty: 0,
        overQty: 0,
        percent: 0,
      };
      item.actualQtyMilli = add(item.actualQtyMilli, material.quantityMilli);
      progress.set(material.materialId, item);
    }

    return Array.from(progress.values())
      .map((item) => ({
        ...item,
        estimatedQty: milliToQuantity(item.estimatedQtyMilli),
        actualQty: milliToQuantity(item.actualQtyMilli),
        overQty: milliToQuantity(
          Math.max(subtract(item.actualQtyMilli, item.estimatedQtyMilli), 0),
        ),
        percent:
          item.estimatedQtyMilli > 0
            ? Math.round((item.actualQtyMilli / item.estimatedQtyMilli) * 100)
            : item.actualQtyMilli > 0
              ? 100
              : 0,
      }))
      .sort((a, b) => b.percent - a.percent);
  }

  ngOnDestroy() {
    if (this.projectSub) this.projectSub.unsubscribe();
  }
}
