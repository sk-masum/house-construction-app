import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';
import { subtract } from '../../../../core/money';
import { Project } from '../../../../core/services/project.service';

@Component({
  selector: 'app-dashboard-current-purchase',
  standalone: true,
  imports: [CommonModule, NzIconModule, PaisePipe],
  templateUrl: './current-purchase.component.html',
})
export class CurrentPurchaseComponent {
  @Input({ required: true }) activeProject!: Project | null;
  @Input({ required: true }) totalMaterialCostPaise!: number;
  @Input({ required: true }) totalEstimatedMaterialCostPaise!: number;
  @Input({ required: true }) contractorPaidPaise!: number;
  @Input({ required: true }) totalTransactionsPaise!: number;

  get exceededByPaise(): number {
    return subtract(this.totalMaterialCostPaise, this.totalEstimatedMaterialCostPaise);
  }

  get remainingPaise(): number {
    return subtract(this.totalEstimatedMaterialCostPaise, this.totalMaterialCostPaise);
  }
}
