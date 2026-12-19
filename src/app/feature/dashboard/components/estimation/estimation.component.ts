import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzProgressModule } from 'ng-zorro-antd/progress';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';
import { add } from '../../../../core/money';
import { Project } from '../../../../core/services/project.service';

export interface MaterialProgress {
  materialId: number;
  materialName: string;
  estimatedQtyMilli: number;
  estimatedQty: number;
  unit: string;
  actualQtyMilli: number;
  actualQty: number;
  overQty: number;
  percent: number;
}

@Component({
  selector: 'app-dashboard-estimation',
  standalone: true,
  imports: [CommonModule, NzIconModule, NzProgressModule, PaisePipe],
  templateUrl: './estimation.component.html',
})
export class EstimationComponent {
  @Input({ required: true }) activeProject!: Project | null;
  @Input({ required: true }) totalEstimatedMaterialCostPaise!: number;
  @Input({ required: true }) totalServiceChargePaise!: number;
  @Input({ required: true }) progressData!: MaterialProgress[];

  get totalEstimatedProjectCostPaise(): number {
    return add(this.totalEstimatedMaterialCostPaise, this.totalServiceChargePaise);
  }
}
