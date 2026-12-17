import { Component, EventEmitter, Input, Output, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TextfieldComponent } from '../../../../shared/components/textfield/textfield.component';
import { DatepickerComponent } from '../../../../shared/components/datepicker/datepicker.component';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { NzFormModule } from 'ng-zorro-antd/form';
import { DecimalPipe } from '@angular/common';
import { Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { isDeliveryPerUnit } from '../../models/material.model';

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
    DecimalPipe,
  ],
  templateUrl: './material-form.component.html',
  styleUrl: './material-form.component.scss',
})
export class MaterialFormComponent implements OnInit, OnDestroy {
  @Input() materialForm!: FormGroup;
  @Input() dynamicMaterialOptions: string[] = [];
  @Input() dynamicPriceDefaults: Record<string, number> = {};
  @Input() retailerOptions: string[] = [];

  @Output() submitFormEvent = new EventEmitter();

  priceUpdateAnimation = false;
  private priceUpdateSub?: Subscription;

  get deliveryPerUnit(): boolean {
    return isDeliveryPerUnit(this.materialForm.get('name')?.value);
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
