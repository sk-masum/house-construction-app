import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { RetailerService } from '../../core/services/retailer.service';
import { RetailersComponent } from './retailers.component';

describe('Retailers page', () => {
  it('loads the directory and navigates to and from retailer details', async () => {
    const directory = {
      getEntries: jasmine.createSpy().and.resolveTo([
        { id: 1, name: 'Shop', phone: '123', defaultRate: 50 },
      ]),
      getRetailer: jasmine.createSpy().and.resolveTo(
        { id: 1, name: 'Shop', phone: '123', defaultRate: 50 },
      ),
      getRetailerHistory: jasmine.createSpy().and.resolveTo({
        purchases: [],
        payments: [],
        sharedProviderName: false,
        projectPurchases: 0,
        unassignedPurchases: 0,
        linkedPayments: 0,
        unassignedPayments: 0,
        balance: 0,
      }),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideNoopAnimations(),
        { provide: RetailerService, useValue: directory },
      ],
    });

    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/retailers', RetailersComponent);
    await harness.fixture.whenStable();
    harness.detectChanges();

    const page = harness.routeNativeElement as HTMLElement;
    expect(directory.getEntries).toHaveBeenCalledWith();
    expect(page.querySelector('h1')?.textContent).toContain('Retailers');
    expect(page.querySelector('.ant-drawer-open')).toBeNull();
    (page.querySelector('[aria-label="View details for Shop"]') as HTMLButtonElement).click();
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
    const detailsPage = harness.routeNativeElement as HTMLElement;
    expect(directory.getRetailer).toHaveBeenCalledWith(1);
    expect(directory.getRetailerHistory).toHaveBeenCalledWith('Shop');
    expect(detailsPage.textContent).toContain('Project payment summary');

    (detailsPage.querySelector('app-directory-retailer-detail button') as HTMLButtonElement).click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('[aria-label="View details for Shop"]')).not.toBeNull();
  });
});
