import { DatePipe } from '@angular/common';
import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CardComponent } from '../../../../shared/components/card/card.component';
import { Material } from '../../../../core/services/material.service';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';

@Component({
  selector: 'app-material-card',
  standalone: true,
  imports: [
    DatePipe,
    PaisePipe,
    CardComponent,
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
