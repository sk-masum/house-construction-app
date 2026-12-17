import { ChangeDetectorRef, Component, Directive, Input, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { TextfieldComponent } from '../../../shared/components/textfield/textfield.component';
import { DirectoryEntry, DirectoryKind, DirectoryOperations } from '../../services/directory.service';

const RETAILER_TYPES: readonly string[] = [
  'General', 'Builders', 'Electric', 'Hardware', 'Marbles', 'Paint',
  'Plumbing', 'Sanitaryware', 'Steel', 'Tiles', 'Timber',
];

@Directive()
export abstract class DirectoryListing implements OnInit, OnDestroy {
  abstract readonly kind: DirectoryKind;
  protected abstract readonly detailsPath: string;
  protected abstract readonly directoryService: DirectoryOperations;

  private readonly cdr = inject(ChangeDetectorRef);
  private readonly router = inject(Router);
  private loadRequest = 0;

  entries: DirectoryEntry[] = [];
  newName = '';
  newCategory = '';
  isCustomRetailerType = false;
  newPhone = '';
  newRate = 0;
  editingName: string | null = null;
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
      const entries = await this.directoryService.getEntries();
      if (request === this.loadRequest) this.entries = entries;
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
    this.newCategory = 'General';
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
    this.editingName = entry.name;
    this.newName = entry.name;
    this.newCategory = entry.category || 'General';
    this.isCustomRetailerType =
      this.kind === 'retailers' && !RETAILER_TYPES.includes(this.newCategory);
    this.newPhone = entry.phone ?? '';
    this.newRate = entry.defaultRate;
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
    this.editingName = null;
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
      await this.directoryService.deleteEntry(entry.name);
      this.entries = this.entries.filter((item) => item.name !== entry.name);
      if (this.editingName === entry.name) this.cancelEdit();
      this.success = `${entry.name} deleted. Historical records were kept.`;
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
      const previousName = this.editingName;
      const saved = await this.directoryService.saveEntry(
        {
          name: this.newName,
          category: this.newCategory,
          phone: this.newPhone,
          defaultRate: this.newRate,
        },
        previousName,
      );
      this.entries = [
        ...this.entries.filter((entry) => entry.name !== previousName),
        saved,
      ].sort((a, b) => a.name.localeCompare(b.name));
      this.cancelEdit();
      this.success = `${saved.name} ${previousName === null ? 'added' : 'updated'}.`;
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

  readonly RETAILER_TYPES = RETAILER_TYPES;
  readonly CONTRACTOR_CATEGORIES = [
    'Carpenter', 'Electrician', 'Mason', 'Painter', 'Plumber', 'Tiler', 'Welder', 'General',
  ];

  get rateLabel(): string {
    return this.listing.kind === 'retailers'
      ? 'Default delivery charge (₹)'
      : 'Default sqft rate (₹ / sqft)';
  }
}
