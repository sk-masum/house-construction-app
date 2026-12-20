import { Component, OnInit, ChangeDetectorRef, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import {
  MaterialService,
} from '../../core/services/material.service';
import {
  Project,
  ProjectEstimation,
  ProjectService,
} from '../../core/services/project.service';
import { TransactionService } from '../../core/services/transaction.service';
import { DirectoryService } from '../../core/services/directory.service';
import {
  add,
  formatPaise,
  milliToQuantity,
  subtract,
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
    const [summary, purchased, recentMaterials, recentTransactions] = await Promise.all([
      this.projectService.getDashboardSummary(currentProjectId),
      this.materialService.getPurchasedQuantities(currentProjectId),
      this.materialService.getRecentMaterials(5, currentProjectId),
      this.transactionService.getRecentTransactions(5, currentProjectId),
    ]);

    if (currentProjectId !== null) {
      const [project, estimations] = await Promise.all([
        this.projectService.getProjectById(currentProjectId),
        this.projectService.getEstimationsForProject(currentProjectId),
      ]);
      this.contractorTotalPaise = project?.totalServiceChargePaise || 0;
      this.materialTotalPaise = summary.estimatedMaterialPaise;
      this.contractorPaidPaise = summary.contractorPaidPaise;
      this.materialPaidPaise = summary.materialPaidPaise;
      this.activeProject = project ?? null;
      this.progressData = this.buildProgressData(estimations, purchased);
      this.totalServiceChargePaise = this.activeProject?.totalServiceChargePaise || 0;
      this.totalEstimatedMaterialCostPaise = this.materialTotalPaise;
    } else {
      this.activeProject = null;
      this.progressData = this.buildProgressData(await this.projectService.getAllEstimations(), purchased);
      this.contractorTotalPaise = summary.serviceChargePaise;
      this.materialTotalPaise = summary.estimatedMaterialPaise;
      this.contractorPaidPaise = summary.contractorPaidPaise;
      this.materialPaidPaise = summary.materialPaidPaise;
      this.totalEstimatedMaterialCostPaise = summary.estimatedMaterialPaise;
      this.totalServiceChargePaise = summary.serviceChargePaise;
    }

    this.totalMaterialCostPaise = summary.totalMaterialCostPaise;
    this.totalTransactionsPaise = summary.totalTransactionsPaise;

    this.totalLiabilityPaise = add(this.totalMaterialCostPaise, this.totalServiceChargePaise);
    this.outstandingBalancePaise = subtract(this.totalLiabilityPaise, this.totalTransactionsPaise);
    this.isAdvance = this.outstandingBalancePaise < 0;

    const mappedMaterials = recentMaterials.map((material) => ({
      title: `Material: ${material.materialName}`,
      subtitle: `₹${formatPaise(material.totalPricePaise)}`,
      date: material.deliveryDate,
      color: 'blue',
    }));
    const mappedTrans = recentTransactions.map((transaction) => ({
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
    purchased: { materialId: number; materialName: string; quantityMilli: number }[],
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

    for (const material of purchased) {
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
