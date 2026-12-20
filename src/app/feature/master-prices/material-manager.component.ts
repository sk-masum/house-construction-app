import { CardComponent } from '../../shared/components/card/card.component';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { CatalogMaterial, MaterialService } from '../../core/services/material.service';
import { rateToPaise, paiseToRupees } from '../../core/money';

interface MaterialPrice {
  id: number;
  name: string;
  price: number | null;
  perUnitDelivery: boolean;
}

function toRow(material: CatalogMaterial): MaterialPrice {
  return {
    id: material.id,
    name: material.name,
    price: paiseToRupees(material.defaultPricePaise),
    perUnitDelivery: material.deliveryMode === 'per_unit',
  };
}

@Component({
  selector: 'app-material-manager',
  standalone: true,
  imports: [CardComponent, FormsModule, NzDrawerModule, NzSpinModule, PageHeaderComponent],
  templateUrl: './material-manager.component.html',
})
export class MaterialManagerComponent implements OnInit, OnDestroy {
  private readonly materialService = inject(MaterialService);
  private readonly cdr = inject(ChangeDetectorRef);
  private catalogSub?: Subscription;
  private loadRequest = 0;

  prices: MaterialPrice[] = [];
  newMaterialName = '';
  newMaterialPrice: number | null = null;
  newMaterialPerUnit = false;
  isLoading = false;
  isSaving = false;
  isAddDrawerVisible = false;
  loadFailed = false;
  error = '';
  success = '';

  ngOnInit() {
    // Saves made here reload explicitly; only react to changes made elsewhere.
    this.catalogSub = this.materialService.catalogChanged$.subscribe(() => {
      if (!this.isSaving) void this.loadPrices();
    });
    void this.loadPrices();
  }

  ngOnDestroy() {
    this.loadRequest++;
    this.catalogSub?.unsubscribe();
  }

  async loadPrices() {
    const request = ++this.loadRequest;
    this.isLoading = true;
    this.loadFailed = false;
    this.error = '';
    try {
      const catalog = await this.materialService.getCatalog();
      if (request === this.loadRequest) {
        this.prices = catalog.map(toRow);
      }
    } catch (error) {
      console.error('Failed to load material prices', error);
      if (request === this.loadRequest) {
        this.loadFailed = true;
        this.error = 'Could not load master prices. Please retry.';
      }
    } finally {
      if (request === this.loadRequest) {
        this.isLoading = false;
        this.cdr.markForCheck();
      }
    }
  }

  async saveUpdatedPrices() {
    if (this.isSaving || this.isLoading || this.loadFailed) return;
    this.error = '';
    this.success = '';

    this.isSaving = true;
    try {
      const updates = this.prices.map((material) => ({
        id: material.id,
        name: material.name,
        defaultPricePaise: rateToPaise(material.price, `Default price for ${material.name || 'material'}`),
        deliveryMode: material.perUnitDelivery ? ('per_unit' as const) : ('flat' as const),
      }));
      for (const update of updates) {
        await this.materialService.saveCatalogMaterial(update);
      }
      this.prices = (await this.materialService.getCatalog()).map(toRow);
      this.success = 'Master prices saved.';
    } catch (error) {
      console.error('Failed to save or refresh material prices', error);
      this.error = error instanceof Error
        ? `${error.message} Some prices may have been saved; review and retry.`
        : 'Could not save or refresh all prices. Some prices may have been saved; review and retry.';
    } finally {
      this.isSaving = false;
      this.cdr.markForCheck();
    }
  }

  openAddDrawer() {
    if (this.isLoading || this.loadFailed || this.isSaving) return;
    this.error = '';
    this.success = '';
    this.isAddDrawerVisible = true;
  }

  closeAddDrawer() {
    if (this.isSaving) return;
    this.isAddDrawerVisible = false;
    this.newMaterialName = '';
    this.newMaterialPrice = null;
    this.newMaterialPerUnit = false;
    this.error = '';
  }

  async addMaterial() {
    if (this.isSaving || this.isLoading || this.loadFailed) return;
    this.error = '';
    const name = this.newMaterialName.trim();
    if (!name) {
      this.error = 'Enter a name and a price greater than zero for the new material.';
      return;
    }
    if (this.prices.some((material) => material.name.trim().toLowerCase() === name.toLowerCase())) {
      this.error = 'This material already exists. Edit its price in the list instead.';
      return;
    }

    this.isSaving = true;
    try {
      const defaultPricePaise = rateToPaise(this.newMaterialPrice, 'Default price');
      if (defaultPricePaise <= 0) {
        this.error = 'Enter a name and a price greater than zero for the new material.';
        return;
      }
      await this.materialService.saveCatalogMaterial({
        name,
        defaultPricePaise,
        deliveryMode: this.newMaterialPerUnit ? 'per_unit' : 'flat',
      });
      this.prices = (await this.materialService.getCatalog()).map(toRow);
      this.isAddDrawerVisible = false;
      this.newMaterialName = '';
      this.newMaterialPrice = null;
      this.newMaterialPerUnit = false;
      this.success = `${name} added.`;
    } catch (error) {
      console.error('Failed to add material', error);
      this.error = error instanceof Error
        ? error.message
        : 'Could not add the material. Check that the name is not already in use, then retry.';
    } finally {
      this.isSaving = false;
      this.cdr.markForCheck();
    }
  }
}
