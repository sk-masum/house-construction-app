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
import { DirectoryService } from '../../core/services/directory.service';
import { RetailerService } from '../../core/services/retailer.service';
import { MaterialCardComponent } from './components/material-card/material-card.component';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Subscription } from 'rxjs';
import {
  Material,
  MaterialFilters,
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
import { MaterialFormComponent } from './components/material-form/material-form.component';
import { RetailerDetailsComponent } from './components/retailer-details/retailer-details.component';
import {
  MaterialSummary,
  RetailerSummary,
  MaterialViewType,
  isDeliveryPerUnit,
} from './models/material.model';
import { MaterialViewComponent } from './components/material-view/material-view.component';
import { DateViewComponent } from './components/date-view/date-view.component';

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
  private materialDefaultsSub!: Subscription;
  private directorySub!: Subscription;
  retailerOptions: string[] = [];
  deliveryDefaults: Record<string, number> = {};

  readonly tabs: TabConfig[] = [
    { label: 'By Date', value: 'date' },
    { label: 'By Material', value: 'material' },
    { label: 'By Retailer', value: 'retailer' },
  ];

  dateGroups: any[] = [];
  isLoading = true;

  dynamicMaterialOptions: string[] = [];
  dynamicPriceDefaults: Record<string, number> = {};

  // Form States
  isDrawerVisible = false;
  materialForm!: FormGroup;
  filterForm!: FormGroup;

  // View & Data States
  activeView: 'date' | 'material' | 'retailer' = 'date';
  // rawMaterials: Material[] = [];
  displayMaterials: Material[] = [];
  sortOrder: 'desc' | 'asc' = 'desc';

  // Aggregated Groups
  materialGroups: MaterialSummary[] = [];
  retailerGroups: RetailerSummary[] = [];

  // Drill-Down Detail State
  isDetailVisible = false;
  detailTitle = '';
  detailItems: Material[] = [];
  retailerDetailGroups: any[] = [];
  currentSqlFilters: MaterialFilters = {};

  private formSub!: Subscription;
  private filterSub!: Subscription;

  constructor(
    private fb: FormBuilder,
    private cdr: ChangeDetectorRef,
  ) {}

  async ngOnInit() {
    this.initForm();
    this.materialDefaultsSub =
      this.materialService.materialDefaultsChanged$.subscribe(() =>
        this.loadMasterData(),
      );
    this.directorySub = this.directoryService.entriesChanged$.subscribe(
      async ({ kind, previousName, name }) => {
        if (kind !== 'retailers') return;
        if (previousName && name) {
          if (this.materialForm.get('retailerName')?.value === previousName) {
            this.materialForm.patchValue(
              { retailerName: name },
              { emitEvent: false },
            );
          }
          const retailers: string[] =
            this.filterForm.get('retailers')?.value || [];
          this.filterForm.patchValue(
            {
              retailers: retailers.map((retailer) =>
                retailer === previousName ? name : retailer,
              ),
            },
            { emitEvent: false },
          );
          if (
            this.activeView === 'retailer' &&
            this.detailTitle === previousName
          ) {
            this.detailTitle = name;
          }
          await this.loadMaterials();
          if (this.isDetailVisible) await this.updateDetailView();
        }
        await this.loadRetailerDefaults();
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

  async loadMasterData() {
    this.dynamicPriceDefaults =
      await this.materialService.getMaterialDefaults();
    this.dynamicMaterialOptions = Object.keys(this.dynamicPriceDefaults);
    this.cdr.detectChanges();
  }

  async loadRetailerDefaults() {
    try {
      const retailers = await this.retailerService.getEntries();
      this.retailerOptions = retailers.map((retailer) => retailer.name);
      this.deliveryDefaults = Object.fromEntries(
        retailers.map((retailer) => [retailer.name, retailer.defaultRate]),
      );
      this.cdr.markForCheck();
    } catch (error) {
      console.error('Failed to load retailers', error);
      alert('Failed to load retailers. Please reopen Materials to retry.');
    }
  }

  initForm(): void {
    this.materialForm = this.fb.group({
      id: [null],
      name: [null, [Validators.required]],
      qty: [1, [Validators.required, Validators.min(0.01)]],
      unitPrice: [0, [Validators.required, Validators.min(0)]],
      totalPrice: [{ value: 0, disabled: true }],
      deliveryDate: [new Date(), [Validators.required]],
      retailerName: [null, [Validators.required]],
      deliveryCharge: [0, [Validators.required, Validators.min(0)]],
    });

    this.filterForm = this.fb.group({
      materials: [[]],
      retailers: [[]],
      dateRange: [[]],
    });

    // Auto-fill delivery charge based on selected retailer
    this.materialForm.get('retailerName')?.valueChanges.subscribe((retailer) => {
      if (retailer && this.deliveryDefaults[retailer] !== undefined) {
        this.materialForm.patchValue(
          { deliveryCharge: this.deliveryDefaults[retailer] },
          { emitEvent: true },
        );
      }
    });

    // Auto-fill unit price based on selected material name
    this.materialForm.get('name')?.valueChanges.subscribe((matName) => {
      if (matName && this.dynamicPriceDefaults[matName] !== undefined) {
        this.materialForm.patchValue(
          { unitPrice: this.dynamicPriceDefaults[matName] },
          { emitEvent: true },
        );
      }
    });

    this.formSub = this.materialForm.valueChanges.subscribe(() =>
      this.calculateTotal(),
    );
  }

  calculateTotal(): void {
    const qty = this.materialForm.get('qty')?.value || 0;
    const price = this.materialForm.get('unitPrice')?.value || 0;
    const delivery = this.materialForm.get('deliveryCharge')?.value || 0;
    const name = this.materialForm.get('name')?.value;

    this.materialForm.patchValue(
      { totalPrice: qty * price + (isDeliveryPerUnit(name) ? qty * delivery : delivery) },
      { emitEvent: false },
    );
  }

  async loadMaterials() {
    await this.applyFilters();
  }

  async applyFilters() {
    this.isLoading = true;
    this.cdr.detectChanges();

    const formVals = this.filterForm.value;

    this.currentSqlFilters = {
      materials: formVals.materials || [],
      retailers: formVals.retailers || [],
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
      this.retailerGroups = this.buildRetailerSummaries(display, transactions);
      this.materialGroups = this.buildMaterialSummaries(display);
      this.buildDateGroups();
    } finally {
      this.isLoading = false;
      this.cdr.detectChanges();
    }
  }

  private buildMaterialSummaries(materials: Material[]): MaterialSummary[] {
    const groups = new Map<string, MaterialSummary>();
    for (const material of materials) {
      const group = groups.get(material.name) ?? {
        name: material.name,
        count: 0,
        totalPrice: 0,
        totalQty: 0,
      };
      group.count += 1;
      group.totalPrice += material.totalPrice || 0;
      group.totalQty += material.qty || 0;
      groups.set(material.name, group);
    }
    return Array.from(groups.values()).sort(
      (a, b) => b.totalPrice - a.totalPrice,
    );
  }

  private buildRetailerSummaries(
    materials: Material[],
    transactions: Transaction[],
  ): RetailerSummary[] {
    const paymentsByRetailer = new Map<string, number>();
    for (const transaction of transactions) {
      paymentsByRetailer.set(
        transaction.receiver,
        (paymentsByRetailer.get(transaction.receiver) ?? 0) +
          (transaction.amount || 0),
      );
    }

    const groups = new Map<string, RetailerSummary>();
    for (const material of materials) {
      const group = groups.get(material.retailerName) ?? {
        name: material.retailerName,
        count: 0,
        totalPrice: 0,
        totalPaid: 0,
        dueAmount: 0,
      };
      group.count += 1;
      group.totalPrice += material.totalPrice || 0;
      groups.set(material.retailerName, group);
    }

    for (const group of groups.values()) {
      group.totalPaid = paymentsByRetailer.get(group.name) ?? 0;
      group.dueAmount = group.totalPrice - group.totalPaid;
    }
    return Array.from(groups.values()).sort(
      (a, b) => b.totalPrice - a.totalPrice,
    );
  }

  buildDateGroups(): void {
    const dateMap = new Map<string, any>();
    for (const item of this.displayMaterials) {
      const dateKey = item.deliveryDate.toString().split('T')[0];
      if (!dateMap.has(dateKey)) {
        dateMap.set(dateKey, {
          dateKey,
          displayDate: item.deliveryDate,
          totalPrice: 0,
          count: 0,
          items: [],
        });
      }
      const dGroup = dateMap.get(dateKey);
      dGroup.totalPrice += item.totalPrice;
      dGroup.count++;
      dGroup.items.push(item);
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

  async openDetail(title: string, type: MaterialViewType) {
    this.detailTitle = title;
    this.isDetailVisible = true;
    this.detailItems = []; // Clear old data to prevent flickering
    this.cdr.detectChanges();

    // Create a specific filter object for this drill-down
    const drillDownFilters = { ...this.currentSqlFilters };
    if (type === 'retailer') drillDownFilters.retailers = [title];
    if (type === 'material') drillDownFilters.materials = [title];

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
    if (material) {
      this.materialForm.patchValue(
        {
          ...material,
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
    if (this.materialForm.valid) {
      this.calculateTotal();
      const formValue = this.materialForm.getRawValue();

      // 1. BULLETPROOF OBJECT CREATION: Bypass Angular form restrictions
      const materialToSave = {
        ...formValue,
        projectId: this.projectService.activeProjectId$.value || null, // Safely inject the context
      };

      // 2. Format Date
      if (!(materialToSave.deliveryDate instanceof Date)) {
        materialToSave.deliveryDate = new Date(materialToSave.deliveryDate);
      }

      // Save through the Turso-backed material service.
      if (materialToSave.id) {
        await this.materialService.updateMaterial(materialToSave);
      } else {
        delete materialToSave.id;
        await this.materialService.addMaterial(materialToSave);
      }

      this.closeDrawer();
      await this.loadMaterials();

      if (this.isDetailVisible) {
        await this.updateDetailView();
      }
    }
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

    if (this.activeView === 'retailer') {
      drillDownFilters.retailers = [this.detailTitle];
    } else if (this.activeView === 'material') {
      drillDownFilters.materials = [this.detailTitle];
    }

    this.detailItems =
      await this.materialService.getFilteredMaterials(drillDownFilters);

    // Re-run the grouping for the UI
    this.processDetailGroups();
    this.cdr.detectChanges();
  }

  toggleSort(): void {
    this.sortOrder = this.sortOrder === 'desc' ? 'asc' : 'desc';
    this.applyFilters();
  }

  resetFilters(): void {
    this.filterForm.reset({ materials: [], retailers: [], dateRange: [] });
  }

  processDetailGroups() {
    if (this.activeView === 'retailer') {
      const map = new Map<string, any>();

      for (const item of this.detailItems) {
        if (!map.has(item.name)) {
          map.set(item.name, {
            materialName: item.name,
            totalQty: 0,
            totalPrice: 0,
            logsCount: 0,
            items: [],
          });
        }
        const g = map.get(item.name);
        g.totalQty += item.qty;
        g.totalPrice += item.totalPrice;
        g.logsCount += 1;
        g.items.push(item);
      }

      // Sort items inside each group by Date (newest first)
      for (const group of map.values()) {
        group.items.sort(
          (a: any, b: any) =>
            new Date(b.deliveryDate).getTime() -
            new Date(a.deliveryDate).getTime(),
        );
      }

      // Sort the categories themselves by total price (highest first)
      this.retailerDetailGroups = Array.from(map.values()).sort(
        (a, b) => b.totalPrice - a.totalPrice,
      );
    } else if (this.activeView === 'material') {
      const map = new Map<string, any>();

      for (const item of this.detailItems) {
        if (!map.has(item.retailerName)) {
          map.set(item.retailerName, {
            materialName: item.retailerName,
            totalQty: 0,
            totalPrice: 0,
            logsCount: 0,
            items: [],
          });
        }
        const g = map.get(item.retailerName);
        g.totalQty += item.qty;
        g.totalPrice += item.totalPrice;
        g.logsCount += 1;
        g.items.push(item);
      }

      // Sort items inside each group by Date (newest first)
      for (const group of map.values()) {
        group.items.sort(
          (a: any, b: any) =>
            new Date(b.deliveryDate).getTime() -
            new Date(a.deliveryDate).getTime(),
        );
      }

      // Sort the categories themselves by total price (highest first)
      this.retailerDetailGroups = Array.from(map.values()).sort(
        (a, b) => b.totalPrice - a.totalPrice,
      );
    }
  }

  ngOnDestroy(): void {
    this.directorySub?.unsubscribe();
    this.materialDefaultsSub?.unsubscribe();
    if (this.formSub) this.formSub.unsubscribe();
    if (this.filterSub) this.filterSub.unsubscribe();
    if (this.workSub) this.workSub.unsubscribe();
  }
}
