import { DatePipe } from '@angular/common';
import { Component, Input, Output, EventEmitter } from '@angular/core';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { Material } from '../../../../core/services/material.service';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';

@Component({
  selector: 'app-material-card',
  standalone: true,
  imports: [
    DatePipe,
    PaisePipe,
    NzButtonModule,
    NzIconModule,
    NzPopconfirmModule,
  ],
  templateUrl: './material-card.component.html',
  styleUrl: './material-card.component.scss',
})
export class MaterialCardComponent {
  @Input() item!: Material;
  @Input() view!: string;
  @Output() openDrawerEvent = new EventEmitter<Material>();
  @Output() deleteMaterialEvent = new EventEmitter<number>();

  openDrawer(item: Material) {
    this.openDrawerEvent.emit(item);
  }

  deleteMaterial(id: number) {
    this.deleteMaterialEvent.emit(id);
  }
}
