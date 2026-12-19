import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';
import { add, subtract } from '../../../../core/money';
import { CircleChartComponent } from '../circle-chart/circle-chart.component';

@Component({
  selector: 'app-dashboard-payment-breakdown',
  standalone: true,
  imports: [CommonModule, NzIconModule, CircleChartComponent, PaisePipe],
  templateUrl: './payment-breakdown.component.html',
})
export class PaymentBreakdownComponent {
  @Input({ required: true }) contractorTotalPaise!: number;
  @Input({ required: true }) contractorPaidPaise!: number;
  @Input({ required: true }) materialTotalPaise!: number;
  @Input({ required: true }) materialPaidPaise!: number;

  get overallDuePaise(): number {
    return subtract(
      add(this.contractorTotalPaise, this.materialTotalPaise),
      add(this.contractorPaidPaise, this.materialPaidPaise),
    );
  }
}
