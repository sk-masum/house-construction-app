import { DatePipe } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
} from '@angular/core';
import {
  DirectoryEntry,
} from '../../services/directory.service';
import { PaisePipe } from '../../../shared/pipes/paise.pipe';
import { RetailerHistory, RetailerService } from '../../services/retailer.service';
import {
  TabConfig,
  TabSwitcherComponent,
} from '../../../shared/components/tab-switcher.component';

@Component({
  selector: 'app-directory-retailer-detail',
  standalone: true,
  imports: [DatePipe, PaisePipe, TabSwitcherComponent],
  templateUrl: './retailer-detail.component.html',
})
export class RetailerDetailComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) retailer!: DirectoryEntry;
  @Output() back = new EventEmitter<void>();

  history: RetailerHistory | null = null;
  historyTabs: TabConfig[] = [];
  activeHistory = 'purchases';
  isLoading = false;
  error = '';
  private request = 0;

  constructor(
    private retailerService: RetailerService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnChanges(changes: SimpleChanges) {
    if (changes['retailer']) void this.loadHistory();
  }

  async loadHistory() {
    const request = ++this.request;
    this.history = null;
    this.error = '';
    this.isLoading = true;
    try {
      const history = await this.retailerService.getRetailerHistory(
        this.retailer,
      );
      if (request === this.request) {
        this.history = history;
        this.historyTabs = [
          { label: `Purchases (${history.purchases.length})`, value: 'purchases' },
          { label: `Payments (${history.payments.length})`, value: 'payments' },
        ];
      }
    } catch (error) {
      console.error('Failed to load retailer details', error);
      if (request === this.request) {
        this.error = 'Could not load retailer details. Please retry.';
      }
    } finally {
      if (request === this.request) {
        this.isLoading = false;
        this.cdr.markForCheck();
      }
    }
  }

  isValidDate(value: string): boolean {
    return !Number.isNaN(Date.parse(value));
  }

  ngOnDestroy() {
    this.request++;
  }
}
