import { Component, EventEmitter, Input, Output } from '@angular/core';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';
import { MaterialDetailRequest, MaterialSummary } from '../../models/material.model';

@Component({
  selector: 'app-material-view',
  standalone: true,
  imports: [PaisePipe],
  templateUrl: './material-view.component.html',
  styleUrl: './material-view.component.scss',
})
export class MaterialViewComponent {
  @Input() materialGroups: MaterialSummary[] = [];
  @Output() openDetailEvent = new EventEmitter<MaterialDetailRequest>();

  openDetail(group: MaterialSummary) {
    this.openDetailEvent.emit({ id: group.materialId, name: group.name, type: 'material' });
  }
}
