import { CardComponent } from '../../shared/components/card/card.component';
import { Component, inject } from '@angular/core';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { DirectoryEditorComponent, DirectoryListing } from '../../core/components/directory-manager/directory-manager.component';
import { PaisePipe } from '../../shared/pipes/paise.pipe';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { RetailerService } from '../../core/services/retailer.service';

@Component({
  selector: 'app-retailers',
  standalone: true,
  imports: [CardComponent, DirectoryEditorComponent, NzPopconfirmModule, NzSpinModule, PageHeaderComponent, PaisePipe],
  templateUrl: './retailers.component.html',
})
export class RetailersComponent extends DirectoryListing {
  readonly kind = 'retailers';
  protected readonly detailsPath = '/details';
  protected readonly directoryService = inject(RetailerService);
}
