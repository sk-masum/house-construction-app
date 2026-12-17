import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NzIconModule } from 'ng-zorro-antd/icon';

interface ComparisonItem {
  name: string;
  estimated: number;
  actual: number;
  variance: number;
  remaining: number;
  percentSpent: number;
  color: string;
}

@Component({
  selector: 'app-budget-comparison',
  standalone: true,
  imports: [CommonModule, NzIconModule],
  templateUrl: './budget-comparison.component.html',
  styleUrl: './budget-comparison.component.scss',
})
export class BudgetComparisonComponent implements OnChanges {
  @Input() totalEstimatedMaterialCost: number = 0;
  @Input() totalMaterialCost: number = 0;
  @Input() totalServiceCharge: number = 0;
  @Input() contractorPaid: number = 0;

  comparisonItems: ComparisonItem[] = [];
  totalEstimated: number = 0;
  totalActual: number = 0;
  totalVariance: number = 0;
  totalRemaining: number = 0;

  ngOnChanges(changes: SimpleChanges) {
    if (
      changes['totalEstimatedMaterialCost'] ||
      changes['totalMaterialCost'] ||
      changes['totalServiceCharge'] ||
      changes['contractorPaid']
    ) {
      this.calculateComparison();
    }
  }

  private calculateComparison() {
    this.comparisonItems = [
      {
        name: 'Materials',
        estimated: this.totalEstimatedMaterialCost,
        actual: this.totalMaterialCost,
        variance: this.calculateVariance(
          this.totalEstimatedMaterialCost,
          this.totalMaterialCost,
        ),
        remaining: this.totalEstimatedMaterialCost - this.totalMaterialCost,
        percentSpent: this.getPercentSpent(
          this.totalMaterialCost,
          this.totalEstimatedMaterialCost,
        ),
        color: 'blue',
      },
      {
        name: 'Labor / Contractors',
        estimated: this.totalServiceCharge,
        actual: this.contractorPaid,
        variance: this.calculateVariance(this.totalServiceCharge, this.contractorPaid),
        remaining: this.totalServiceCharge - this.contractorPaid,
        percentSpent: this.getPercentSpent(
          this.contractorPaid,
          this.totalServiceCharge,
        ),
        color: 'purple',
      },
    ];

    this.totalEstimated = this.totalEstimatedMaterialCost + this.totalServiceCharge;
    this.totalActual = this.totalMaterialCost + this.contractorPaid;
    this.totalVariance = this.calculateVariance(this.totalEstimated, this.totalActual);
    this.totalRemaining = this.totalEstimated - this.totalActual;
  }

  private calculateVariance(estimated: number, actual: number): number {
    if (estimated === 0) return 0;
    return Math.round(((actual - estimated) / estimated) * 100);
  }

  private getPercentSpent(actual: number, estimated: number): number {
    if (estimated === 0) return 0;
    return Math.min(100, (actual / estimated) * 100);
  }

  getVarianceColor(variance: number): string {
    if (variance <= 0) return 'text-green-400';
    if (variance <= 10) return 'text-yellow-400';
    return 'text-red-400';
  }

  getVarianceLabel(variance: number): string {
    if (variance <= 0) return '✓ Under';
    return '⚠ Over';
  }

  getStatusIcon(variance: number): string {
    if (variance <= 0) return 'check-circle';
    if (variance <= 10) return 'exclamation-circle';
    return 'close-circle';
  }

  getBarColor(variance: number): string {
    if (variance <= 0) return '#10b981';
    if (variance <= 10) return '#f59e0b';
    return '#ef4444';
  }
}
