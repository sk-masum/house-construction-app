import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { formatPaise, subtract } from '../../../../core/money';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';

@Component({
  selector: 'app-project-overspend-alert',
  standalone: true,
  imports: [CommonModule, NzIconModule, PaisePipe],
  templateUrl: './project-overspend-alert.component.html',
  styleUrls: ['./project-overspend-alert.component.scss'],
})
export class ProjectOverspendAlertComponent {
  @Input({ required: true }) totalEstimatedPaise!: number;
  @Input({ required: true }) totalSpentPaise!: number;

  protected Math = Math;

  get variance(): number {
    if (this.totalEstimatedPaise === 0) return 0;
    return Math.round(
      (subtract(this.totalSpentPaise, this.totalEstimatedPaise) / this.totalEstimatedPaise) * 100,
    );
  }

  get remainingPaise(): number {
    return subtract(this.totalEstimatedPaise, this.totalSpentPaise);
  }

  get isOverspent(): boolean {
    return this.totalSpentPaise > this.totalEstimatedPaise;
  }

  get percentSpent(): number {
    if (this.totalEstimatedPaise === 0) return 0;
    return Math.round((this.totalSpentPaise / this.totalEstimatedPaise) * 100);
  }

  get statusLabel(): string {
    if (!this.isOverspent) {
      if (this.remainingPaise === 0) return 'On Budget';
      const wholeRupeesPaise = Math.floor(Math.abs(this.remainingPaise) / 100) * 100;
      return `${formatPaise(wholeRupeesPaise, 0, 0)} Remaining`;
    }
    return `${Math.abs(this.variance)}% Over Budget`;
  }

  get statusColor(): string {
    if (this.isOverspent) return 'text-red-400';
    if (this.remainingPaise === 0) return 'text-blue-400';
    return 'text-emerald-400';
  }

  get barColor(): string {
    if (this.isOverspent) return 'bg-red-500';
    if (this.percentSpent >= 90) return 'bg-yellow-500';
    return 'bg-emerald-500';
  }

  get alertBgColor(): string {
    if (this.isOverspent) return 'bg-red-950/30 border-red-900/50';
    if (this.percentSpent >= 90) return 'bg-yellow-950/30 border-yellow-900/50';
    return 'bg-emerald-950/30 border-emerald-900/50';
  }

  get alertIcon(): string {
    if (this.isOverspent) return 'exclamation-circle';
    if (this.percentSpent >= 90) return 'warning';
    return 'check-circle';
  }

  get alertIconColor(): string {
    if (this.isOverspent) return 'text-red-400';
    if (this.percentSpent >= 90) return 'text-yellow-400';
    return 'text-emerald-400';
  }
}
