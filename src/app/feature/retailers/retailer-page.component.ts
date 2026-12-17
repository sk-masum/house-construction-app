import { ChangeDetectorRef, Component, OnDestroy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { RetailerDetailComponent } from '../../core/components/directory-manager/retailer-detail.component';
import { DirectoryEntry } from '../../core/services/directory.service';
import { RetailerService } from '../../core/services/retailer.service';

@Component({
  selector: 'app-retailer-page',
  standalone: true,
  imports: [RetailerDetailComponent, RouterLink],
  templateUrl: './retailer-page.component.html',
})
export class RetailerPageComponent implements OnDestroy {
  retailer: DirectoryEntry | null = null;
  isLoading = true;
  error = '';
  private id: number | null = null;
  private request = 0;

  constructor(
    route: ActivatedRoute,
    private router: Router,
    private retailerService: RetailerService,
    private cdr: ChangeDetectorRef,
  ) {
    route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const value = params.get('id') ?? '';
      const id = Number(value);
      this.id = /^[1-9]\d*$/.test(value) && Number.isSafeInteger(id) ? id : null;
      void this.loadRetailer();
    });
  }

  async loadRetailer() {
    const request = ++this.request;
    this.retailer = null;
    this.error = '';
    this.isLoading = true;
    try {
      const retailer = this.id === null ? null : await this.retailerService.getRetailer(this.id);
      if (request === this.request) {
        this.retailer = retailer;
        if (!retailer) this.error = 'Retailer not found. It may have been deleted.';
      }
    } catch (error) {
      console.error('Failed to load retailer', error);
      if (request === this.request) {
        this.error = 'Could not load retailer. Please retry.';
      }
    } finally {
      if (request === this.request) {
        this.isLoading = false;
        this.cdr.markForCheck();
      }
    }
  }

  backToRetailers() {
    void this.router.navigateByUrl('/retailers');
  }

  ngOnDestroy() {
    this.request++;
  }
}
