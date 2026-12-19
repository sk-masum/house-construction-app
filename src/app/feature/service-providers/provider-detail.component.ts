import { DatePipe } from '@angular/common';
import { ChangeDetectorRef, Component, OnDestroy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DirectoryEntry } from '../../core/services/directory.service';
import { ProviderHistory, ServiceProviderService } from '../../core/services/service-provider.service';
import { PaisePipe } from '../../shared/pipes/paise.pipe';
import { TabConfig, TabSwitcherComponent } from '../../shared/components/tab-switcher.component';

@Component({
  selector: 'app-provider-detail',
  standalone: true,
  imports: [DatePipe, PaisePipe, RouterLink, TabSwitcherComponent],
  templateUrl: './provider-detail.component.html',
})
export class ProviderDetailComponent implements OnDestroy {
  provider: DirectoryEntry | null = null;
  history: ProviderHistory | null = null;
  historyTabs: TabConfig[] = [];
  activeHistory = 'projects';
  isLoading = true;
  error = '';
  private id: number | null = null;
  private request = 0;

  constructor(
    route: ActivatedRoute,
    private providerService: ServiceProviderService,
    private cdr: ChangeDetectorRef,
  ) {
    route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const value = params.get('id') ?? '';
      const id = Number(value);
      this.id = /^[1-9]\d*$/.test(value) && Number.isSafeInteger(id) ? id : null;
      this.activeHistory = 'projects';
      void this.loadProvider();
    });
  }

  async loadProvider() {
    const request = ++this.request;
    this.provider = null;
    this.history = null;
    this.error = '';
    this.isLoading = true;
    try {
      const provider = this.id === null ? null : await this.providerService.getProvider(this.id);
      if (request !== this.request) return;
      if (!provider) {
        this.error = 'Service provider not found. It may have been deleted.';
        return;
      }
      this.provider = provider;
      this.cdr.markForCheck();
      const history = await this.providerService.getProviderHistory(provider);
      if (request === this.request) {
        this.history = history;
        this.historyTabs = [
          { label: `Projects (${history.projects.length})`, value: 'projects' },
          { label: `Payments (${history.payments.length})`, value: 'payments' },
          ...(history.bills.length ? [{ label: `Bills (${history.bills.length})`, value: 'bills' }] : []),
        ];
      }
    } catch (error) {
      console.error('Failed to load service provider details', error);
      if (request === this.request) {
        this.error = 'Could not load service provider details. Please retry.';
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
