import { Component, signal, inject } from '@angular/core';
import { NavigationEnd, RouterOutlet, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { HeaderComponent } from './core/components/header/header.component';
import { LoadingService } from './core/services/loading.service';
import { CoreDbService } from './core/services/core-db.service';
import { SkBottomDock } from '@seakh/ui-angular';
import { NzIconModule } from 'ng-zorro-antd/icon';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, NzIconModule, HeaderComponent, SkBottomDock],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss'],
})
export class AppComponent {
  private router = inject(Router);
  private coreDb = inject(CoreDbService);
  isLoading = inject(LoadingService).isLoading;
  dbError = signal<string | null>(null);
  activeTab = signal('dashboard');
  hideBottomDock = signal(false);
  hideProjectSelector = signal(false);
  dockItems = [
    { id: 'dashboard', label: 'Dashboard', href: '/dashboard' },
    { id: 'materials', label: 'Materials', href: '/materials' },
    {
      id: 'transactions',
      label: 'Transactions',
      href: '/transactions',
    },
  ];

  constructor() {
    this.coreDb.readyPromise.catch((error: unknown) => {
      console.error('Database is not usable', error);
      this.dbError.set(
        error instanceof Error && error.message
          ? error.message
          : 'The database could not be opened.',
      );
    });

    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      takeUntilDestroyed(),
    ).subscribe((event) => {
      const path = event.urlAfterRedirects.split(/[?#]/)[0];
      this.activeTab.set(this.dockItems.find((item) => item.href === path)?.id ?? '');
      let route = this.router.routerState.snapshot.root;
      while (route.firstChild) route = route.firstChild;
      this.hideBottomDock.set(route.data['hideBottomDock'] === true);
      this.hideProjectSelector.set(route.data['hideProjectSelector'] === true);
    });
  }

  onTabSelect(event: CustomEvent<{ id: string; label: string; href: string }>) {
    this.activeTab.set(event.detail.id);
    this.router.navigateByUrl(event.detail.href);
  }
}
