import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
  {
    path: 'dashboard',
    loadComponent: () =>
      import('./feature/dashboard/dashboard.component').then(
        (m) => m.DashboardComponent,
      ),
  },
  {
    path: 'materials',
    loadComponent: () =>
      import('./feature/materials/materials.component').then(
        (m) => m.MaterialsComponent,
      ),
  },
  {
    path: 'master-prices',
    data: { hideBottomDock: true, hideProjectSelector: true },
    loadComponent: () =>
      import('./feature/master-prices/material-manager.component').then(
        (m) => m.MaterialManagerComponent,
      ),
  },
  {
    path: 'transactions',
    loadComponent: () =>
      import('./feature/transactions/transactions.component').then(
        (m) => m.TransactionsComponent,
      ),
  },
  {
    path: 'retailers',
    data: { hideBottomDock: true, hideProjectSelector: true },
    loadComponent: () =>
      import('./feature/retailers/retailers.component').then(
        (m) => m.RetailersComponent,
      ),
  },
  {
    path: 'details/:id',
    data: { hideBottomDock: true, hideProjectSelector: true },
    loadComponent: () =>
      import('./feature/retailers/retailer-page.component').then(
        (m) => m.RetailerPageComponent,
      ),
  },
  {
    path: 'service-providers',
    data: { hideBottomDock: true, hideProjectSelector: true },
    loadComponent: () =>
      import('./feature/service-providers/service-providers.component').then(
        (m) => m.ServiceProvidersComponent,
      ),
  },
  {
    path: 'service-providers/details/:id',
    data: { hideBottomDock: true, hideProjectSelector: true },
    loadComponent: () =>
      import('./feature/service-providers/provider-detail.component').then(
        (m) => m.ProviderDetailComponent,
      ),
  },
  {
    path: 'projects/new',
    data: { hideBottomDock: true, hideProjectSelector: true },
    loadComponent: () =>
      import('./feature/works/project-editor.component').then(
        (m) => m.ProjectEditorComponent,
      ),
  },
  {
    path: 'projects/:id/edit',
    data: { hideBottomDock: true, hideProjectSelector: true },
    loadComponent: () =>
      import('./feature/works/project-editor.component').then(
        (m) => m.ProjectEditorComponent,
      ),
  },
  {
    path: 'projects',
    data: { hideProjectSelector: true, hideBottomDock: true },
    loadComponent: () =>
      import('./feature/works/works.component').then((m) => m.WorksComponent),
  },
];
