import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';
import { Project } from '../../../../core/services/project.service';

@Component({
  selector: 'app-dashboard-balance',
  standalone: true,
  imports: [CommonModule, NzIconModule, PaisePipe],
  templateUrl: './balance.component.html',
})
export class BalanceComponent {
  @Input({ required: true }) activeProject!: Project | null;
  @Input({ required: true }) outstandingBalancePaise!: number;
  @Input({ required: true }) isAdvance!: boolean;
}
