import { Component, Input, Output, EventEmitter } from '@angular/core';
import { DatePipe } from '@angular/common';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { CardComponent } from '../../../../shared/components/card/card.component';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';

@Component({
  selector: 'app-transaction-card',
  standalone: true,
  imports: [PaisePipe, DatePipe, NzIconModule, CardComponent],
  templateUrl: './transaction-card.component.html',
  styleUrl: './transaction-card.component.scss',
})
export class TransactionCardComponent {
  @Input() item: any;
  @Output() openDrawerEvent = new EventEmitter<any>();
  @Output() deleteTransactionEvent = new EventEmitter<number>();
}
