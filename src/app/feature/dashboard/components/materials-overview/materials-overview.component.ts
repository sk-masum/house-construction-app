import { Component, Input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { subtract } from '../../../../core/money';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';

export interface MaterialProgress {
  materialId: number;
  materialName: string;
  estimatedQtyMilli: number;
  estimatedQty: number;
  unit: string | number;
  actualQtyMilli: number;
  actualQty: number;
  overQty: number;
  percent: number;
}

@Component({
  selector: 'app-materials-overview',
  standalone: true,
  imports: [CommonModule, NzIconModule, NzToolTipModule],
  templateUrl: './materials-overview.component.html',
  styleUrls: ['./materials-overview.component.scss'],
})
export class MaterialsOverviewComponent implements OnInit {
  @Input({ required: true }) progressData!: MaterialProgress[];
  @Input({ required: true }) totalEstimatedCostPaise!: number;
  @Input({ required: true }) totalSpentCostPaise!: number;

  hasOverPurchased = false;

  ngOnInit() {
    this.checkOverPurchased();
  }

  checkOverPurchased() {
    this.hasOverPurchased = this.progressData.some((m) => m.actualQtyMilli > m.estimatedQtyMilli);
  }

  get totalMaterials(): number {
    return this.progressData.length;
  }

  get completionPercentage(): number {
    if (this.progressData.length === 0) return 0;
    const totalPercent = this.progressData.reduce((sum, item) => sum + item.percent, 0);
    return Math.round(totalPercent / this.progressData.length);
  }

  get budgetVariance(): number {
    if (this.totalEstimatedCostPaise === 0) return 0;
    return Math.round((subtract(this.totalSpentCostPaise, this.totalEstimatedCostPaise) / this.totalEstimatedCostPaise) * 100);
  }

  get budgetVarianceLabel(): string {
    const variance = this.budgetVariance;
    if (variance === 0) return 'On Budget';
    if (variance > 0) return `${variance}% Over Budget`;
    return `${Math.abs(variance)}% Under Budget`;
  }

  getVarianceColor(variance: number): string {
    if (variance === 0) return 'text-blue-400';
    if (variance > 0) return 'text-red-400';
    return 'text-emerald-400';
  }

  getProgressColor(percent: number): string {
    if (percent >= 100) return 'bg-emerald-500';
    if (percent >= 75) return 'bg-blue-500';
    if (percent >= 50) return 'bg-yellow-500';
    if (percent >= 25) return 'bg-orange-500';
    return 'bg-red-500';
  }

  getStatusIcon(percent: number): string {
    if (percent >= 100) return 'check-circle';
    if (percent >= 75) return 'sync';
    if (percent >= 50) return 'clock-circle';
    return 'exclamation-circle';
  }

  isOverPurchased(material: MaterialProgress): boolean {
    return material.actualQtyMilli > material.estimatedQtyMilli;
  }

  getQtyColor(material: MaterialProgress): string {
    if (this.isOverPurchased(material)) {
      return 'text-red-400';
    }
    return 'text-neutral-500';
  }
}
