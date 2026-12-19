import { Component, EventEmitter, Input, Output, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TextfieldComponent } from '../../../../shared/components/textfield/textfield.component';
import { DatepickerComponent } from '../../../../shared/components/datepicker/datepicker.component';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { NzFormModule } from 'ng-zorro-antd/form';
import { Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { CatalogMaterial } from '../../../../core/services/material.service';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';

export interface RetailerOption {
  id: number;
  name: string;
}

@Component({
  selector: 'app-material-form',
  standalone: true,
  imports: [
    CommonModule,
    SelectComponent,
    DatepickerComponent,
    TextfieldComponent,
    NzFormModule,
    ReactiveFormsModule,
    PaisePipe,
  ],
  templateUrl: './material-form.component.html',
  styleUrl: './material-form.component.scss',
})
export class MaterialFormComponent implements OnInit, OnDestroy {
  @Input() materialForm!: FormGroup;
  @Input() materialOptions: CatalogMaterial[] = [];
  @Input() retailerOptions: RetailerOption[] = [];
  @Input() submitError = '';

  @Output() submitFormEvent = new EventEmitter();

  priceUpdateAnimation = false;
  private priceUpdateSub?: Subscription;

  get deliveryPerUnit(): boolean {
    const materialId = this.materialForm.get('materialId')?.value;
    return this.materialOptions.find((material) => material.id === materialId)?.deliveryMode === 'per_unit';
  }

  ngOnInit() {
    if (this.materialForm) {
      this.priceUpdateSub = this.materialForm
        .get('totalPrice')
        ?.valueChanges.pipe(debounceTime(100))
        .subscribe(() => {
          this.triggerPriceAnimation();
        });
    }
  }

  triggerPriceAnimation() {
    this.priceUpdateAnimation = true;
    setTimeout(() => {
      this.priceUpdateAnimation = false;
    }, 600);
  }

  submitForm() {
    this.submitFormEvent.emit();
  }

  ngOnDestroy() {
    this.priceUpdateSub?.unsubscribe();
  }
}
