import { Component, inject } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { DirectoryEditorComponent, DirectoryListing } from '../../core/components/directory-manager/directory-manager.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { ServiceProviderService } from '../../core/services/service-provider.service';

@Component({
  selector: 'app-service-providers',
  standalone: true,
  imports: [DecimalPipe, DirectoryEditorComponent, NzPopconfirmModule, NzSpinModule, PageHeaderComponent],
  templateUrl: './service-providers.component.html',
})
export class ServiceProvidersComponent extends DirectoryListing {
  readonly kind = 'contractors';
  protected readonly detailsPath = '/service-providers/details';
  protected readonly directoryService = inject(ServiceProviderService);
}
