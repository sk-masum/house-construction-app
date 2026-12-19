import { DatePipe } from '@angular/common';
import { PaisePipe } from '../../pipes/paise.pipe';
import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-date-header',
  standalone: true,
  imports: [DatePipe, PaisePipe],
  templateUrl: './date-header.component.html',
  styleUrl: './date-header.component.scss',
})
export class DateHeaderComponent {
  @Input() totalAmountPaise!: number;
  @Input() numberOfPayments!: number;
  @Input() displayDate!: Date;
  @Input() theme = 'blue';
}
