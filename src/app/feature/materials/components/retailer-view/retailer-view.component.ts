import { CardComponent } from '../../../../shared/components/card/card.component';
import { NgClass } from '@angular/common';
import { Component, Input, Output, EventEmitter } from '@angular/core';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';
import { MaterialDetailRequest, RetailerSummary } from '../../models/material.model';
import { NzIconModule } from 'ng-zorro-antd/icon';

@Component({
  selector: 'app-retailer-view',
  standalone: true,
  imports: [CardComponent, PaisePipe, NgClass, NzIconModule],
  templateUrl: './retailer-view.component.html',
  styleUrl: './retailer-view.component.scss',
})
export class RetailerViewComponent {
  @Input() retailerGroups: RetailerSummary[] = [];
  @Output() openDetailEvent = new EventEmitter<MaterialDetailRequest>();
  openDetail(group: RetailerSummary) {
    this.openDetailEvent.emit({ id: group.retailerId, name: group.name, type: 'retailer' });
  }
}
