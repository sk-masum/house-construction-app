import { Component, Input, Output, EventEmitter } from '@angular/core';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';
import { NzFormModule } from 'ng-zorro-antd/form';
import { TextfieldComponent } from '../../../../shared/components/textfield/textfield.component';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';
import { DirectoryEntry } from '../../../../core/services/directory.service';
import { Lookup, ServiceType } from '../../../../core/services/lookup.service';

@Component({
  selector: 'app-contract-details-form',
  standalone: true,
  imports: [
    NzFormModule,
    ReactiveFormsModule,
    PaisePipe,
    TextfieldComponent,
    SelectComponent,
  ],
  templateUrl: './contract-details-form.component.html',
  styleUrl: './contract-details-form.component.scss',
})
export class ContractDetailsFormComponent {
  @Input({ required: true }) projectForm!: FormGroup;
  @Input({ required: true }) contractorOptions: DirectoryEntry[] = [];
  @Input({ required: true }) categoryOptions: Lookup[] = [];
  @Input({ required: true }) serviceTypeOptions: ServiceType[] = [];
  @Input() totalPreviewPaise = 0;
  @Input() errorMessage = '';

  @Output() saveWorkStep = new EventEmitter<void>();
}
