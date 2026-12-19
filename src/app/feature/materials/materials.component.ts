import {
  Component,
  OnInit,
  OnDestroy,
  ChangeDetectorRef,
  inject,
} from '@angular/core';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { RetailerViewComponent } from './components/retailer-view/retailer-view.component';
import { ProjectService } from '../../core/services/project.service';
import { DirectoryEntry, DirectoryService } from '../../core/services/directory.service';
import { RetailerService } from '../../core/services/retailer.service';
import { MaterialCardComponent } from './components/material-card/material-card.component';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Subscription } from 'rxjs';
import {
  calculatePurchaseTotal,
  CatalogMaterial,
  Material,
  MaterialFilters,
  MaterialInput,
  MaterialService,
} from '../../core/services/material.service';
import {
  TabSwitcherComponent,
  TabConfig,
} from '../../shared/components/tab-switcher.component';

import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import {
  Transaction,
  TransactionService,
} from '../../core/services/transaction.service';
import { MaterialFormComponent, RetailerOption } from './components/material-form/material-form.component';
import { RetailerDetailsComponent } from './components/retailer-details/retailer-details.component';
import {
  MaterialDetailGroup,
  MaterialDetailRequest,
  MaterialSummary,
  RetailerSummary,
} from './models/material.model';
import { MaterialViewComponent } from './components/material-view/material-view.component';
import { DateViewComponent } from './components/date-view/date-view.component';
import {
  add,
  milliToQuantity,
  paiseToRupees,
  quantityToMilli,
  rateToPaise,
  subtract,
  MoneyError,
} from '../../core/money';

interface DateGroup {
  dateKey: string;
  displayDate: string;
  totalPricePaise: number;
  count: number;
  items: Material[];
}

@Component({
  selector: 'app-materials',
  standalone: true,
  imports: [
    TabSwitcherComponent,
    RetailerViewComponent,
    MaterialCardComponent,
    MaterialFormComponent,
    RetailerDetailsComponent,
    MaterialViewComponent,
    DateViewComponent,
    PageHeaderComponent,
    NzSpinModule,
    CommonModule,
    NzDrawerModule,
  ],
  templateUrl: './materials.component.html',
})
export class MaterialsComponent implements OnInit, OnDestroy {
  private projectService = inject(ProjectService);
  private materialService = inject(MaterialService);
  private transactionService = inject(TransactionService);
  private directoryService = inject(DirectoryService);
  private retailerService = inject(RetailerService);
  private workSub!: Subscription;
  private catalogSub!: Subscription;
  private directorySub!: Subscription;
  private retailerEntries: DirectoryEntry[] = [];
  private catalog: CatalogMaterial[] = [];
  retailerOptions: RetailerOption[] = [];
  materialOptions: CatalogMaterial[] = [];

  readonly tabs: TabConfig[] = [
    { label: 'By Date', value: 'date' },
    { label: 'By Material', value: 'material' },
    { label: 'By Retailer', value: 'retailer' },
  ];

  dateGroups: DateGroup[] = [];
  isLoading = true;

  // Form States
  isDrawerVisible = false;
  formError = '';
  materialForm!: FormGroup;
  filterForm!: FormGroup;

  // View & Data States
  activeView: 'date' | 'material' | 'retailer' = 'date';
  displayMaterials: Material[] = [];
  sortOrder: 'desc' | 'asc' = 'desc';

  // Aggregated Groups
  materialGroups: MaterialSummary[] = [];
  retailerGroups: RetailerSummary[] = [];

  // Drill-Down Detail State
  isDetailVisible = false;
  detailId: number | null = null;
  detailTitle = '';
  detailItems: Material[] = [];
  retailerDetailGroups: MaterialDetailGroup[] = [];
  currentSqlFilters: MaterialFilters = {};

  private formSub!: Subscription;
  private filterSub!: Subscription;

  constructor(
    private fb: FormBuilder,
    private cdr: ChangeDetectorRef,
  ) {}

  async ngOnInit() {
    this.initForm();
    this.catalogSub = this.materialService.catalogChanged$.subscribe(
      async () => {
        await this.loadMasterData();
        await this.reloadAfterChange();
      },
    );
    this.directorySub = this.directoryService.entriesChanged$.subscribe(
      async ({ kind }) => {
        if (kind !== 'retailers') return;
        await this.loadRetailerDefaults();
        await this.reloadAfterChange();
      },
    );
    await Promise.all([this.loadMasterData(), this.loadRetailerDefaults()]);
    this.workSub = this.projectService.activeProjectId$.subscribe(async () => {
      await this.loadMaterials();
    });

    this.filterSub = this.filterForm.valueChanges.subscribe(() => {
      this.applyFilters();
    });
  }

  private async reloadAfterChange() {
    await this.loadMaterials();
    if (this.isDetailVisible) await this.updateDetailView();
  }

  async loadMasterData() {
    this.catalog = await this.materialService.getCatalog();
    this.materialOptions = this.catalog;
    this.cdr.detectChanges();
  }

  async loadRetailerDefaults() {
    try {
      this.retailerEntries = await this.retailerService.getEntries();
      this.retailerOptions = this.retailerEntries.map(({ id, name }) => ({ id, name }));
      this.cdr.markForCheck();
    } catch (error) {
      console.error('Failed to load retailers', error);
      alert('Failed to load retailers. Please reopen Materials to retry.');
    }
  }

  initForm(): void {
    this.materialForm = this.fb.group({
      id: [null],
      materialId: [null, [Validators.required]],
      qty: [1, [Validators.required, Validators.min(0.01)]],
      unitPrice: [0, [Validators.required, Validators.min(0)]],
      totalPricePaise: [{ value: 0, disabled: true }],
      deliveryDate: [new Date(), [Validators.required]],
      retailerId: [null, [Validators.required]],
      deliveryCharge: [0, [Validators.required, Validators.min(0)]],
    });

    this.filterForm = this.fb.group({
      materialIds: [[]],
      retailerIds: [[]],
      dateRange: [[]],
    });

    // Auto-fill delivery charge based on selected retailer
    this.materialForm.get('retailerId')?.valueChanges.subscribe((retailerId) => {
      const retailer = this.retailerEntries.find((entry) => entry.id === retailerId);
      if (retailer) {
        this.materialForm.patchValue(
          { deliveryCharge: paiseToRupees(retailer.defaultRatePaise) },
          { emitEvent: true },
        );
      }
    });

    // Auto-fill unit price based on selected catalog material
    this.materialForm.get('materialId')?.valueChanges.subscribe((materialId) => {
      const material = this.catalog.find((item) => item.id === materialId);
      if (material) {
        this.materialForm.patchValue(
          { unitPrice: paiseToRupees(material.defaultPricePaise) },
          { emitEvent: true },
        );
      }
    });

    this.formSub = this.materialForm.valueChanges.subscribe(() =>
      this.calculateTotal(),
    );
  }

  calculateTotal(): void {
    const value = this.materialForm.getRawValue();
    const mode =
      this.materialOptions.find((item) => item.id === value.materialId)?.deliveryMode ?? 'flat';
    let totalPricePaise = 0;
    try {
      totalPricePaise = calculatePurchaseTotal(
        {
          quantityMilli: quantityToMilli(value.qty || 0),
          unitPricePaise: rateToPaise(value.unitPrice || 0),
          deliveryChargePaise: rateToPaise(value.deliveryCharge || 0),
        },
        mode,
      );
    } catch {
      // The preview shows 0 for input that cannot be priced; submitting reports the exact problem.
    }
    this.materialForm.patchValue({ totalPricePaise }, { emitEvent: false });
  }

  async loadMaterials() {
    await this.applyFilters();
  }

  async applyFilters() {
    this.isLoading = true;
    this.cdr.detectChanges();

    const formVals = this.filterForm.value;

    this.currentSqlFilters = {
      materialIds: formVals.materialIds || [],
      retailerIds: formVals.retailerIds || [],
      startDate: formVals.dateRange?.[0]
        ? new Date(
            new Date(formVals.dateRange[0]).setHours(0, 0, 0, 0),
          ).toISOString()
        : undefined,
      endDate: formVals.dateRange?.[1]
        ? new Date(
            new Date(formVals.dateRange[1]).setHours(23, 59, 59, 999),
          ).toISOString()
        : undefined,
      sortOrder: this.sortOrder,
    };

    try {
      const [display, transactions] = await Promise.all([
        this.materialService.getFilteredMaterials(this.currentSqlFilters),
        this.transactionService.getFilteredTransactions({}),
      ]);

      this.displayMaterials = display;
      this.retailerGroups = await this.buildRetailerSummaries(display, transactions);
      this.materialGroups = this.buildMaterialSummaries(display);
      this.buildDateGroups();
    } finally {
      this.isLoading = false;
      this.cdr.detectChanges();
    }
  }

  private buildMaterialSummaries(materials: Material[]): MaterialSummary[] {
    const groups = new Map<number, MaterialSummary>();
    for (const material of materials) {
      const group = groups.get(material.materialId) ?? {
        materialId: material.materialId,
        name: material.materialName,
        count: 0,
        totalPricePaise: 0,
        totalQtyMilli: 0,
        totalQty: 0,
      };
      group.count += 1;
      group.totalPricePaise = add(group.totalPricePaise, material.totalPricePaise);
      group.totalQtyMilli = add(group.totalQtyMilli, material.quantityMilli);
      group.totalQty = milliToQuantity(group.totalQtyMilli);
      groups.set(material.materialId, group);
    }
    return Array.from(groups.values()).sort(
      (a, b) => b.totalPricePaise - a.totalPricePaise,
    );
  }

  private async buildRetailerSummaries(
    materials: Material[],
    transactions: Transaction[],
  ): Promise<RetailerSummary[]> {
    const partyByRetailer = new Map(
      this.retailerEntries.map((entry) => [entry.id, entry.partyId]),
    );
    // Archived retailers are not in the active list but their purchases still belong to them.
    const missing = new Set(
      materials
        .map((material) => material.retailerId)
        .filter((retailerId) => !partyByRetailer.has(retailerId)),
    );
    const archived = await Promise.all(
      Array.from(missing, (retailerId) => this.retailerService.getRetailer(retailerId)),
    );
    for (const entry of archived) {
      if (entry) partyByRetailer.set(entry.id, entry.partyId);
    }

    const paymentsByParty = new Map<number, number>();
    for (const transaction of transactions) {
      paymentsByParty.set(
        transaction.receiverPartyId,
        add(paymentsByParty.get(transaction.receiverPartyId) ?? 0, transaction.amountPaise),
      );
    }

    const groups = new Map<number, RetailerSummary>();
    for (const material of materials) {
      const group = groups.get(material.retailerId) ?? {
        retailerId: material.retailerId,
        name: material.retailerName,
        count: 0,
        totalPricePaise: 0,
        totalPaidPaise: 0,
        dueAmountPaise: 0,
      };
      group.count += 1;
      group.totalPricePaise = add(group.totalPricePaise, material.totalPricePaise);
      groups.set(material.retailerId, group);
    }

    for (const group of groups.values()) {
      const partyId = partyByRetailer.get(group.retailerId);
      group.totalPaidPaise = partyId === undefined ? 0 : (paymentsByParty.get(partyId) ?? 0);
      group.dueAmountPaise = subtract(group.totalPricePaise, group.totalPaidPaise);
    }
    return Array.from(groups.values()).sort(
      (a, b) => b.totalPricePaise - a.totalPricePaise,
    );
  }

  buildDateGroups(): void {
    const dateMap = new Map<string, DateGroup>();
    for (const item of this.displayMaterials) {
      const dateKey = item.deliveryDate.toString().split('T')[0];
      let group = dateMap.get(dateKey);
      if (!group) {
        group = {
          dateKey,
          displayDate: item.deliveryDate,
          totalPricePaise: 0,
          count: 0,
          items: [],
        };
        dateMap.set(dateKey, group);
      }
      group.totalPricePaise = add(group.totalPricePaise, item.totalPricePaise);
      group.count++;
      group.items.push(item);
    }
    this.dateGroups = Array.from(dateMap.values());
  }

  // --- View Navigation & Drill Down ---
  setView(view: 'date' | 'material' | 'retailer') {
    this.activeView = view;
  }

  onTabChange(value: string) {
    this.setView(value as 'date' | 'material' | 'retailer');
  }

  async openDetail({ id, name, type }: MaterialDetailRequest) {
    this.detailId = id;
    this.detailTitle = name;
    this.isDetailVisible = true;
    this.detailItems = []; // Clear old data to prevent flickering
    this.cdr.detectChanges();

    // Create a specific filter object for this drill-down
    const drillDownFilters = { ...this.currentSqlFilters };
    if (type === 'retailer') drillDownFilters.retailerIds = [id];
    if (type === 'material') drillDownFilters.materialIds = [id];

    this.detailItems =
      await this.materialService.getFilteredMaterials(drillDownFilters);

    this.processDetailGroups(); // Runs your existing invoice-style grouping
    this.cdr.detectChanges();
  }

  closeDetail() {
    this.isDetailVisible = false;
  }

  // --- Form CRUD ---
  openDrawer(material?: Material): void {
    this.formError = '';
    this.retailerOptions = this.retailerEntries.map(({ id, name }) => ({ id, name }));
    this.materialOptions = this.catalog;
    if (material) {
      // Keep the purchase's own retailer/material selectable even if archived.
      if (!this.retailerOptions.some((option) => option.id === material.retailerId)) {
        this.retailerOptions = [
          ...this.retailerOptions,
          { id: material.retailerId, name: material.retailerName },
        ];
      }
      if (!this.materialOptions.some((option) => option.id === material.materialId)) {
        this.materialOptions = [
          ...this.materialOptions,
          {
            id: material.materialId,
            name: material.materialName,
            defaultPricePaise: material.unitPricePaise,
            deliveryMode: material.deliveryMode,
          },
        ];
      }
      this.materialForm.patchValue(
        {
          id: material.id,
          materialId: material.materialId,
          retailerId: material.retailerId,
          qty: material.qty,
          unitPrice: paiseToRupees(material.unitPricePaise),
          deliveryCharge: paiseToRupees(material.deliveryChargePaise),
          deliveryDate: new Date(material.deliveryDate),
        },
        { emitEvent: false },
      );
      this.calculateTotal();
    } else {
      this.materialForm.reset({
        qty: 1,
        unitPrice: 0,
        deliveryDate: new Date(),
      });
    }
    this.isDrawerVisible = true;
  }

  closeDrawer(): void {
    this.isDrawerVisible = false;
  }

  async submitForm() {
    this.formError = '';
    if (this.materialForm.invalid) {
      this.materialForm.markAllAsTouched();
      this.formError = 'Fill in all required fields correctly.';
      return;
    }

    try {
      const formValue = this.materialForm.getRawValue();
      const quantityMilli = quantityToMilli(formValue.qty, 'Quantity');
      if (quantityMilli <= 0) {
        throw new MoneyError('Quantity must be greater than zero.');
      }
      const input: MaterialInput = {
        id: formValue.id,
        projectId: this.projectService.activeProjectId$.value || null,
        materialId: formValue.materialId,
        retailerId: formValue.retailerId,
        quantityMilli,
        unitPricePaise: rateToPaise(formValue.unitPrice, 'Unit price'),
        deliveryChargePaise: rateToPaise(formValue.deliveryCharge, 'Delivery charge'),
        deliveryDate:
          formValue.deliveryDate instanceof Date
            ? formValue.deliveryDate
            : new Date(formValue.deliveryDate),
      };

      if (input.id) {
        await this.materialService.updateMaterial(input);
      } else {
        await this.materialService.addMaterial(input);
      }
    } catch (error) {
      console.error('Failed to save material', error);
      this.formError =
        error instanceof Error ? error.message : 'Could not save the material.';
      this.cdr.detectChanges();
      return;
    }

    this.closeDrawer();
    await this.reloadAfterChange();
  }

  async deleteMaterial(id: number) {
    if (id) {
      await this.materialService.deleteMaterial(id);
      await this.loadMaterials();

      if (this.isDetailVisible) {
        await this.updateDetailView();

        if (this.detailItems.length === 0) {
          this.closeDetail();
        }
      }
    }
  }

  private async updateDetailView() {
    // Create a specific filter object for this drill-down
    const drillDownFilters = { ...this.currentSqlFilters };

    if (this.detailId !== null) {
      if (this.activeView === 'retailer') {
        drillDownFilters.retailerIds = [this.detailId];
      } else if (this.activeView === 'material') {
        drillDownFilters.materialIds = [this.detailId];
      }
    }

    this.detailItems =
      await this.materialService.getFilteredMaterials(drillDownFilters);

    // Names are display-only, so pick up renames from the reloaded rows.
    const first = this.detailItems[0];
    if (first && this.activeView === 'retailer') this.detailTitle = first.retailerName;
    if (first && this.activeView === 'material') this.detailTitle = first.materialName;

    // Re-run the grouping for the UI
    this.processDetailGroups();
    this.cdr.detectChanges();
  }

  toggleSort(): void {
    this.sortOrder = this.sortOrder === 'desc' ? 'asc' : 'desc';
    this.applyFilters();
  }

  resetFilters(): void {
    this.filterForm.reset({ materialIds: [], retailerIds: [], dateRange: [] });
  }

  processDetailGroups() {
    if (this.activeView !== 'retailer' && this.activeView !== 'material') return;
    const byRetailer = this.activeView === 'material';
    const map = new Map<number, MaterialDetailGroup>();

    for (const item of this.detailItems) {
      const key = byRetailer ? item.retailerId : item.materialId;
      let group = map.get(key);
      if (!group) {
        group = {
          key,
          materialName: byRetailer ? item.retailerName : item.materialName,
          totalQtyMilli: 0,
          totalQty: 0,
          totalPricePaise: 0,
          logsCount: 0,
          items: [],
        };
        map.set(key, group);
      }
      group.totalQtyMilli = add(group.totalQtyMilli, item.quantityMilli);
      group.totalPricePaise = add(group.totalPricePaise, item.totalPricePaise);
      group.logsCount += 1;
      group.items.push(item);
    }

    for (const group of map.values()) {
      group.totalQty = milliToQuantity(group.totalQtyMilli);
      // Sort items inside each group by Date (newest first)
      group.items.sort(
        (a, b) =>
          new Date(b.deliveryDate).getTime() -
          new Date(a.deliveryDate).getTime(),
      );
    }

    // Sort the categories themselves by total price (highest first)
    this.retailerDetailGroups = Array.from(map.values()).sort(
      (a, b) => b.totalPricePaise - a.totalPricePaise,
    );
  }

  ngOnDestroy(): void {
    this.directorySub?.unsubscribe();
    this.catalogSub?.unsubscribe();
    if (this.formSub) this.formSub.unsubscribe();
    if (this.filterSub) this.filterSub.unsubscribe();
    if (this.workSub) this.workSub.unsubscribe();
  }
}
