import { DecimalPipe, NgClass } from '@angular/common';
import { Component, Input, Output, EventEmitter } from '@angular/core';
import { RetailerSummary, MaterialViewType } from '../../models/material.model';
import { NzIconModule } from 'ng-zorro-antd/icon';

@Component({
  selector: 'app-retailer-view',
  standalone: true,
  imports: [DecimalPipe, NgClass, NzIconModule],
  templateUrl: './retailer-view.component.html',
  styleUrl: './retailer-view.component.scss',
})
export class RetailerViewComponent {
  @Input() retailerGroups: RetailerSummary[] = [];
  @Output() openDetailEvent = new EventEmitter<{
    name: string;
    type: MaterialViewType;
  }>();
  openDetail(name: string, type: MaterialViewType) {
    this.openDetailEvent.emit({ name, type });
  }
}
