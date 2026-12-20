import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { add, subtract } from '../../../../core/money';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';

interface ComparisonItem {
  name: string;
  estimatedPaise: number;
  actualPaise: number;
  variance: number;
  remainingPaise: number;
  percentSpent: number;
  color: string;
}

@Component({
  selector: 'app-budget-comparison',
  standalone: true,
  imports: [CommonModule, NzIconModule, PaisePipe],
  templateUrl: './budget-comparison.component.html',
  styleUrl: './budget-comparison.component.scss',
})
export class BudgetComparisonComponent implements OnChanges {
  @Input() totalEstimatedMaterialCostPaise: number = 0;
  @Input() totalMaterialCostPaise: number = 0;
  @Input() totalServiceChargePaise: number = 0;
  @Input() contractorPaidPaise: number = 0;

  comparisonItems: ComparisonItem[] = [];
  totalEstimatedPaise: number = 0;
  totalActualPaise: number = 0;
  totalVariance: number = 0;
  totalRemainingPaise: number = 0;

  ngOnChanges(changes: SimpleChanges) {
    if (
      changes['totalEstimatedMaterialCostPaise'] ||
      changes['totalMaterialCostPaise'] ||
      changes['totalServiceChargePaise'] ||
      changes['contractorPaidPaise']
    ) {
      this.calculateComparison();
    }
  }

  private calculateComparison() {
    this.comparisonItems = [
      {
        name: 'Materials',
        estimatedPaise: this.totalEstimatedMaterialCostPaise,
        actualPaise: this.totalMaterialCostPaise,
        variance: this.calculateVariance(
          this.totalEstimatedMaterialCostPaise,
          this.totalMaterialCostPaise,
        ),
        remainingPaise: subtract(
          this.totalEstimatedMaterialCostPaise,
          this.totalMaterialCostPaise,
        ),
        percentSpent: this.getPercentSpent(
          this.totalMaterialCostPaise,
          this.totalEstimatedMaterialCostPaise,
        ),
        color: 'blue',
      },
      {
        name: 'Labor / Contractors',
        estimatedPaise: this.totalServiceChargePaise,
        actualPaise: this.contractorPaidPaise,
        variance: this.calculateVariance(this.totalServiceChargePaise, this.contractorPaidPaise),
        remainingPaise: subtract(this.totalServiceChargePaise, this.contractorPaidPaise),
        percentSpent: this.getPercentSpent(
          this.contractorPaidPaise,
          this.totalServiceChargePaise,
        ),
        color: 'purple',
      },
    ];

    this.totalEstimatedPaise = add(this.totalEstimatedMaterialCostPaise, this.totalServiceChargePaise);
    this.totalActualPaise = add(this.totalMaterialCostPaise, this.contractorPaidPaise);
    this.totalVariance = this.calculateVariance(this.totalEstimatedPaise, this.totalActualPaise);
    this.totalRemainingPaise = subtract(this.totalEstimatedPaise, this.totalActualPaise);
  }

  private calculateVariance(estimated: number, actual: number): number {
    if (estimated === 0) return 0;
    return Math.round(((actual - estimated) / estimated) * 100);
  }

  private getPercentSpent(actual: number, estimated: number): number {
    if (estimated === 0) return 0;
    return Math.min(100, (actual / estimated) * 100);
  }

  /** Share of the bar covered by the budget; the rest (if over) is drawn red. */
  barBaseWidth(item: ComparisonItem): number {
    return item.actualPaise > item.estimatedPaise
      ? (item.estimatedPaise / item.actualPaise) * 100
      : item.percentSpent;
  }

  barOverWidth(item: ComparisonItem): number {
    return item.actualPaise > item.estimatedPaise ? 100 - this.barBaseWidth(item) : 0;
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
