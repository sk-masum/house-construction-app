import { CardComponent } from '../../shared/components/card/card.component';
import { Component, inject } from '@angular/core';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { DirectoryEditorComponent, DirectoryListing } from '../../core/components/directory-manager/directory-manager.component';
import { PaisePipe } from '../../shared/pipes/paise.pipe';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { ServiceProviderService } from '../../core/services/service-provider.service';

@Component({
  selector: 'app-service-providers',
  standalone: true,
  imports: [CardComponent, DirectoryEditorComponent, NzPopconfirmModule, NzSpinModule, PageHeaderComponent, PaisePipe],
  templateUrl: './service-providers.component.html',
})
export class ServiceProvidersComponent extends DirectoryListing {
  readonly kind = 'contractors';
  protected readonly detailsPath = '/service-providers/details';
  protected readonly directoryService = inject(ServiceProviderService);
}
