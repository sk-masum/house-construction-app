import { ChangeDetectorRef, Component, Directive, Input, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { TextfieldComponent } from '../../../shared/components/textfield/textfield.component';
import { DirectoryEntry, DirectoryKind, DirectoryOperations } from '../../services/directory.service';
import { LookupService } from '../../services/lookup.service';
import { paiseToRupees, rateToPaise } from '../../money';

const DEFAULT_CATEGORY = 'General';

@Directive()
export abstract class DirectoryListing implements OnInit, OnDestroy {
  abstract readonly kind: DirectoryKind;
  protected abstract readonly detailsPath: string;
  protected abstract readonly directoryService: DirectoryOperations;

  private readonly cdr = inject(ChangeDetectorRef);
  private readonly router = inject(Router);
  private readonly lookupService = inject(LookupService);
  private loadRequest = 0;

  entries: DirectoryEntry[] = [];
  categories: string[] = [];
  newName = '';
  newCategory = '';
  isCustomRetailerType = false;
  newPhone = '';
  newRate: number | string = 0;
  editingId: number | null = null;
  isLoading = false;
  isSaving = false;
  isEditorVisible = false;
  loadFailed = false;
  error = '';
  success = '';

  get title(): string {
    return this.kind === 'retailers' ? 'Retailers' : 'Service Providers';
  }

  ngOnInit() {
    void this.loadEntries();
  }

  ngOnDestroy() {
    this.loadRequest++;
  }

  async loadEntries() {
    const request = ++this.loadRequest;
    this.isLoading = true;
    this.loadFailed = false;
    this.error = '';
    this.success = '';
    this.entries = [];
    try {
      const [entries, categories] = await Promise.all([
        this.directoryService.getEntries(),
        this.kind === 'retailers'
          ? this.lookupService.getRetailerCategories()
          : this.lookupService.getServiceProviderCategories(),
      ]);
      if (request === this.loadRequest) {
        this.entries = entries;
        this.categories = categories.map((category) => category.name);
      }
    } catch (error) {
      console.error(`Failed to load ${this.kind}`, error);
      if (request === this.loadRequest) {
        this.loadFailed = true;
        this.error = `Could not load ${this.title.toLowerCase()}. Please retry.`;
      }
    } finally {
      if (request === this.loadRequest) {
        this.isLoading = false;
        this.cdr.markForCheck();
      }
    }
  }

  openEditor() {
    if (this.isLoading || this.loadFailed || this.isSaving) return;
    this.cancelEdit();
    this.newCategory = this.categories.includes(DEFAULT_CATEGORY)
      ? DEFAULT_CATEGORY
      : (this.categories[0] ?? DEFAULT_CATEGORY);
    this.success = '';
    this.isEditorVisible = true;
  }

  openEntry(entry: DirectoryEntry) {
    if (typeof entry.id !== 'number' || !Number.isSafeInteger(entry.id) || entry.id < 1) {
      this.error = `Could not open ${this.kind === 'retailers' ? 'retailer' : 'service provider'}: its ID is unavailable. Please reload the list.`;
      return;
    }
    void this.router.navigate([this.detailsPath, entry.id]);
  }

  editEntry(entry: DirectoryEntry) {
    this.editingId = entry.id;
    this.newName = entry.name;
    this.newCategory = entry.category || DEFAULT_CATEGORY;
    const missingCategory = !this.categories.includes(this.newCategory);
    if (missingCategory && this.kind !== 'retailers') this.categories = [...this.categories, this.newCategory];
    this.isCustomRetailerType = this.kind === 'retailers' && missingCategory;
    this.newPhone = entry.phone ?? '';
    this.newRate = paiseToRupees(entry.defaultRatePaise);
    this.error = '';
    this.success = '';
    this.isEditorVisible = true;
  }

  closeEditor() {
    if (!this.isSaving) this.cancelEdit();
  }

  selectRetailerType(type: string | null) {
    this.isCustomRetailerType = type === null;
    this.newCategory = type ?? '';
  }

  cancelEdit() {
    this.isEditorVisible = false;
    this.editingId = null;
    this.newName = '';
    this.newCategory = '';
    this.isCustomRetailerType = false;
    this.newPhone = '';
    this.newRate = 0;
    this.error = '';
  }

  async deleteEntry(entry: DirectoryEntry) {
    if (this.isSaving) return;
    this.isSaving = true;
    this.error = '';
    this.success = '';
    try {
      await this.directoryService.deleteEntry(entry.id);
      this.entries = this.entries.filter((item) => item.id !== entry.id);
      if (this.editingId === entry.id) this.cancelEdit();
      this.success = `${entry.name} removed from the list. Historical records were kept.`;
    } catch (error) {
      console.error(`Failed to delete from ${this.kind}`, error);
      this.error = error instanceof Error ? error.message : 'Failed to delete the entry. Please try again.';
    } finally {
      this.isSaving = false;
      this.cdr.markForCheck();
    }
  }

  async save() {
    if (this.isSaving || this.isLoading) return;
    this.error = '';
    this.success = '';
    if (this.kind === 'retailers' && this.isCustomRetailerType && !this.newCategory.trim()) {
      this.error = 'Enter a custom retailer type.';
      return;
    }
    this.isSaving = true;
    try {
      const editingId = this.editingId;
      const saved = await this.directoryService.saveEntry({
        id: editingId,
        name: this.newName,
        category: this.newCategory,
        phone: this.newPhone,
        defaultRatePaise: rateToPaise(this.newRate === '' || this.newRate === null ? 0 : this.newRate),
      });
      this.entries = [
        ...this.entries.filter((entry) => entry.id !== saved.id),
        saved,
      ].sort((a, b) => a.name.localeCompare(b.name));
      if (!this.categories.includes(saved.category)) {
        this.categories = [...this.categories, saved.category].sort((a, b) => a.localeCompare(b));
      }
      this.cancelEdit();
      this.success = `${saved.name} ${editingId === null ? 'added' : 'updated'}.`;
    } catch (error) {
      console.error(`Failed to save ${this.kind}`, error);
      this.error = error instanceof Error
        ? error.message
        : `Failed to save ${this.title.toLowerCase()}. Please try again.`;
    } finally {
      this.isSaving = false;
      this.cdr.markForCheck();
    }
  }
}

@Component({
  selector: 'app-directory-editor',
  standalone: true,
  imports: [FormsModule, NzDrawerModule, TextfieldComponent],
  templateUrl: './directory-manager.component.html',
})
export class DirectoryEditorComponent {
  @Input({ required: true }) listing!: DirectoryListing;

  get rateLabel(): string {
    return this.listing.kind === 'retailers'
      ? 'Default delivery charge (₹)'
      : 'Default sqft rate (₹ / sqft)';
  }
}
