import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { MaterialService } from '../../core/services/material.service';

interface MaterialPrice {
  name: string;
  price: number | null;
}

@Component({
  selector: 'app-material-manager',
  standalone: true,
  imports: [FormsModule, NzDrawerModule, NzSpinModule, PageHeaderComponent],
  templateUrl: './material-manager.component.html',
})
export class MaterialManagerComponent implements OnInit, OnDestroy {
  private readonly materialService = inject(MaterialService);
  private readonly cdr = inject(ChangeDetectorRef);
  private loadRequest = 0;

  prices: MaterialPrice[] = [];
  newMaterialName = '';
  newMaterialPrice: number | null = null;
  isLoading = false;
  isSaving = false;
  isAddDrawerVisible = false;
  loadFailed = false;
  error = '';
  success = '';

  ngOnInit() {
    void this.loadPrices();
  }

  ngOnDestroy() {
    this.loadRequest++;
  }

  async loadPrices() {
    const request = ++this.loadRequest;
    this.isLoading = true;
    this.loadFailed = false;
    this.error = '';
    try {
      const defaults = await this.materialService.getMaterialDefaults();
      if (request === this.loadRequest) {
        this.prices = Object.entries(defaults).map(([name, price]) => ({ name, price }));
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

    if (this.prices.some(({ price }) => price === null || !Number.isFinite(price) || price < 0)) {
      this.error = 'Enter a valid non-negative price for each material.';
      return;
    }

    this.isSaving = true;
    try {
      for (const material of this.prices) {
        if (material.price === null) {
          throw new Error('A material price is missing.');
        }
        await this.materialService.saveMaterialDefault(material.name, material.price);
      }
      const defaults = await this.materialService.getMaterialDefaults();
      this.prices = Object.entries(defaults).map(([materialName, materialPrice]) => ({
        name: materialName,
        price: materialPrice,
      }));
      this.success = 'Master prices saved.';
    } catch (error) {
      console.error('Failed to save or refresh material prices', error);
      this.error = 'Could not save or refresh all prices. Some prices may have been saved; review and retry.';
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
    this.error = '';
  }

  async addMaterial() {
    if (this.isSaving || this.isLoading || this.loadFailed) return;
    this.error = '';
    const name = this.newMaterialName.trim();
    const price = this.newMaterialPrice;
    if (!name || price === null || !Number.isFinite(price) || price <= 0) {
      this.error = 'Enter a name and a price greater than zero for the new material.';
      return;
    }
    if (this.prices.some((material) => material.name === name)) {
      this.error = 'This material already exists. Edit its price in the list instead.';
      return;
    }

    this.isSaving = true;
    try {
      await this.materialService.addMaterialDefault(name, price);
      this.prices = [...this.prices, { name, price }].sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
      );
      this.isAddDrawerVisible = false;
      this.newMaterialName = '';
      this.newMaterialPrice = null;
      this.success = `${name} added.`;
    } catch (error) {
      console.error('Failed to add material', error);
      this.error = 'Could not add the material. Check that the name is not already in use, then retry.';
    } finally {
      this.isSaving = false;
      this.cdr.markForCheck();
    }
  }
}
