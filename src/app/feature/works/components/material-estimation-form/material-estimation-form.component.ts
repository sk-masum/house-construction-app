import { Component, Input, Output, EventEmitter } from '@angular/core';
import { ProjectEstimation } from '../../../../core/services/project.service';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { TextfieldComponent } from '../../../../shared/components/textfield/textfield.component';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';
import { CatalogMaterial } from '../../../../core/services/material.service';
import { Lookup } from '../../../../core/services/lookup.service';
import { sum } from '../../../../core/money';

@Component({
  selector: 'app-material-estimation-form',
  standalone: true,
  imports: [
    PaisePipe,
    NzFormModule,
    NzButtonModule,
    NzIconModule,
    ReactiveFormsModule,
    SelectComponent,
    TextfieldComponent,
  ],
  templateUrl: './material-estimation-form.component.html',
  styleUrl: './material-estimation-form.component.scss',
})
export class MaterialEstimationFormComponent {
  @Input({ required: true }) currentEstimations: ProjectEstimation[] = [];
  @Input({ required: true }) estimationForm!: FormGroup;
  @Input({ required: true }) materialOptions: CatalogMaterial[] = [];
  @Input({ required: true }) unitOptions: Lookup[] = [];
  @Input() totalPreviewPaise = 0;
  @Input() errorMessage = '';

  @Output() removeEstimation = new EventEmitter<number>();
  @Output() addEstimation = new EventEmitter<void>();
  @Output() closeDrawer = new EventEmitter<void>();

  get currentEstimationsTotalPaise(): number {
    return sum(this.currentEstimations, (est) => est.totalCostPaise);
  }
}
