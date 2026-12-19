import { Component, Input, Output, EventEmitter } from '@angular/core';
import { NzFormModule } from 'ng-zorro-antd/form';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ReceiverOption } from '../../models/transaction.model';
import { TransactionService } from '../../../../core/services/transaction.service';
import { DatepickerComponent } from '../../../../shared/components/datepicker/datepicker.component';
import { SelectComponent } from '../../../../shared/components/select/select.component';

@Component({
  selector: 'app-transaction-form',
  standalone: true,
  imports: [
    NzFormModule,
    ReactiveFormsModule,
    SelectComponent,
    DatepickerComponent,
  ],
  templateUrl: './transaction-form.component.html',
  styleUrl: './transaction-form.component.scss',
})
export class TransactionFormComponent {
  @Input() transactionForm!: FormGroup;
  @Output() submitEvent = new EventEmitter<void>();
  @Output() providerCreated = new EventEmitter<void>();
  @Input() providerOptions: ReceiverOption[] = [];
  @Input() receiverOptions: ReceiverOption[] = [];
  @Input() errorMessage = '';

  isAddingProvider = false;
  newProviderName = '';
  providerError = '';
  isSavingProvider = false;

  constructor(private transactionService: TransactionService) {}

  toggleAddProvider(): void {
    this.isAddingProvider = !this.isAddingProvider;
    this.newProviderName = '';
    this.providerError = '';
  }

  async addProvider(): Promise<void> {
    if (this.isSavingProvider) return;
    this.isSavingProvider = true;
    this.providerError = '';
    try {
      const partyId = await this.transactionService.createProvider(
        this.newProviderName,
      );
      this.transactionForm.patchValue({ providerPartyId: partyId });
      this.providerCreated.emit();
      this.isAddingProvider = false;
      this.newProviderName = '';
    } catch (error) {
      this.providerError =
        error instanceof Error ? error.message : 'Could not add the provider.';
    } finally {
      this.isSavingProvider = false;
    }
  }
}
