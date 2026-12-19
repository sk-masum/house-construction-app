import { Component, Input, Output, EventEmitter } from '@angular/core';
import { ReceiverSummary } from '../../models/transaction.model';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';

@Component({
  selector: 'app-transaction-receiver',
  standalone: true,
  imports: [PaisePipe],
  templateUrl: './transaction-receiver.component.html',
  styleUrl: './transaction-receiver.component.scss',
})
export class TransactionReceiverComponent {
  @Input({ required: true }) receiverGroups: ReceiverSummary[] = [];
  @Output() openDetailEvent = new EventEmitter<{
    partyId: number;
    name: string;
  }>();
}
