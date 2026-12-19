import { Component, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { TransactionByDateComponent } from './components/transaction-by-date/transaction-by-date.component';
import { TransactionReceiverComponent } from './components/transaction-receiver/transaction-receiver.component';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { ProjectService } from '../../core/services/project.service';
import { DirectoryService } from '../../core/services/directory.service';
import {
  Transaction,
  TransactionFilters,
  TransactionInput,
  TransactionService,
} from '../../core/services/transaction.service';
import {
  TabSwitcherComponent,
  TabConfig,
} from '../../shared/components/tab-switcher.component';

import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { Subscription } from 'rxjs';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { TransactionCardComponent } from './components/transaction-card/transaction-card.component';
import { TransactionFormComponent } from './components/transaction-form/transaction-form.component';
import { ReceiverOption, ReceiverSummary } from './models/transaction.model';
import { add, amountToPaise, paiseToRupees } from '../../core/money';

@Component({
  selector: 'app-transactions',
  standalone: true,
  imports: [
    CommonModule,
    NzDrawerModule,
    TabSwitcherComponent,
    PageHeaderComponent,
    TransactionCardComponent,
    TransactionReceiverComponent,
    TransactionFormComponent,
    TransactionByDateComponent,
  ],
  templateUrl: './transactions.component.html',
})
export class TransactionsComponent implements OnInit, OnDestroy {
  private projectSub!: Subscription;
  private directorySub!: Subscription;

  readonly tabs: TabConfig[] = [
    { label: 'By Date', value: 'date' },
    { label: 'By Receiver', value: 'receiver' },
  ];

  receiverOptions: ReceiverOption[] = [];
  providerOptions: ReceiverOption[] = [];
  private loadedReceivers: ReceiverOption[] = [];
  private loadedProviders: ReceiverOption[] = [];
  private editedTransaction?: Transaction;
  currentSqlFilters: TransactionFilters = {};
  isLoading = false;

  // Form & View States
  isDrawerVisible = false;
  transactionForm!: FormGroup;
  formError = '';
  activeView: 'date' | 'receiver' = 'date';
  sortOrder: 'desc' | 'asc' = 'desc';

  // Data States
  displayTransactions: Transaction[] = [];

  // Aggregated Groups
  dateGroups: any[] = [];
  receiverGroups: ReceiverSummary[] = [];

  // Drill-Down States
  isDetailVisible = false;
  detailTitle = '';
  detailPartyId: number | null = null;
  detailItems: Transaction[] = [];

  constructor(
    private fb: FormBuilder,
    private projectService: ProjectService,
    private transactionService: TransactionService,
    private directoryService: DirectoryService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.initForm();
    void this.loadPartyOptions();
    this.directorySub = this.directoryService.entriesChanged$.subscribe(
      async () => {
        await this.loadTransactions();
        if (this.isDetailVisible) await this.updateDetailView();
        await this.loadPartyOptions();
      },
    );
    this.projectSub = this.projectService.activeProjectId$.subscribe(
      async () => {
        await this.loadTransactions();
      },
    );
  }

  private async loadPartyOptions() {
    try {
      const [receivers, providers] = await Promise.all([
        this.transactionService.getReceiverOptions(),
        this.transactionService.getProviderOptions(),
      ]);
      this.loadedReceivers = receivers;
      this.loadedProviders = providers;
      this.withCurrentParties(this.editedTransaction);
      this.cdr.markForCheck();
    } catch (error) {
      console.error('Failed to load payment parties', error);
      alert('Failed to load payment receivers. Please reopen Ledger to retry.');
    }
  }

  /** Options for the open form, plus the edited transaction's parties when they are not listed. */
  private withCurrentParties(transaction?: Transaction): void {
    this.receiverOptions = this.loadedReceivers;
    this.providerOptions = this.loadedProviders;
    if (!transaction) return;
    if (!this.receiverOptions.some((o) => o.partyId === transaction.receiverPartyId)) {
      this.receiverOptions = [
        ...this.receiverOptions,
        {
          partyId: transaction.receiverPartyId,
          name: transaction.receiverName,
          group: 'Previous Receivers',
        },
      ];
    }
    if (!this.providerOptions.some((o) => o.partyId === transaction.providerPartyId)) {
      this.providerOptions = [
        ...this.providerOptions,
        {
          partyId: transaction.providerPartyId,
          name: transaction.providerName,
          group: 'Providers',
        },
      ];
    }
  }

  async onProviderCreated(): Promise<void> {
    await this.loadPartyOptions();
  }

  initForm(): void {
    this.transactionForm = this.fb.group({
      id: [null],
      amount: [null, [Validators.required, Validators.min(1)]],
      dateTime: [new Date(), [Validators.required]],
      providerPartyId: [null, [Validators.required]],
      receiverPartyId: [null, [Validators.required]],
    });
  }

  async loadTransactions() {
    await this.applyFilters();
  }

  async applyFilters() {
    this.isLoading = true;
    this.cdr.detectChanges();

    // Set up current filters (currently just sortOrder, but ready for a filterForm if you add one)
    this.currentSqlFilters = {
      sortOrder: this.sortOrder,
    };

    try {
      const display = await this.transactionService.getFilteredTransactions(
        this.currentSqlFilters,
      );
      this.displayTransactions = display;
      this.receiverGroups = this.buildReceiverSummaries(display);
      this.buildDateGroups();
    } finally {
      this.isLoading = false;
      this.cdr.detectChanges();
    }
  }

  private buildReceiverSummaries(
    transactions: Transaction[],
  ): ReceiverSummary[] {
    const groups = new Map<number, ReceiverSummary>();
    for (const transaction of transactions) {
      const group = groups.get(transaction.receiverPartyId) ?? {
        partyId: transaction.receiverPartyId,
        name: transaction.receiverName,
        count: 0,
        totalAmountPaise: 0,
      };
      group.count += 1;
      group.totalAmountPaise = add(group.totalAmountPaise, transaction.amountPaise);
      groups.set(transaction.receiverPartyId, group);
    }
    return Array.from(groups.values()).sort(
      (a, b) => b.totalAmountPaise - a.totalAmountPaise,
    );
  }

  buildDateGroups(): void {
    const dateMap = new Map<string, any>();
    for (const item of this.displayTransactions) {
      const d = new Date(item.dateTime);
      const dateKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

      if (!dateMap.has(dateKey)) {
        dateMap.set(dateKey, {
          dateKey,
          displayDate: item.dateTime,
          totalAmountPaise: 0,
          count: 0,
          items: [],
        });
      }
      const dGroup = dateMap.get(dateKey);
      dGroup.totalAmountPaise = add(dGroup.totalAmountPaise, item.amountPaise);
      dGroup.count++;
      dGroup.items.push(item);
    }
    // They are already sorted by SQL, so just convert to array
    this.dateGroups = Array.from(dateMap.values());
  }

  // --- Navigation & Drill Down ---
  setView(view: 'date' | 'receiver') {
    this.activeView = view;
  }

  onTabChange(value: string) {
    this.setView(value as 'date' | 'receiver');
  }

  async openDetail(partyId: number, title: string) {
    this.detailTitle = title;
    this.detailPartyId = partyId;
    this.isDetailVisible = true;
    this.detailItems = []; // Clear for instant UI feedback
    this.cdr.detectChanges();

    await this.updateDetailView();
  }

  closeDetail() {
    this.isDetailVisible = false;
  }

  private async updateDetailView() {
    if (this.detailPartyId === null) return;
    const partyId = this.detailPartyId;
    const name = this.receiverGroups.find((g) => g.partyId === partyId)?.name;
    if (name) this.detailTitle = name;
    this.detailItems = await this.transactionService.getFilteredTransactions({
      ...this.currentSqlFilters,
      receiverPartyIds: [partyId],
    });
    this.cdr.detectChanges();
  }

  // --- CRUD Methods ---
  openDrawer(transaction?: Transaction): void {
    this.formError = '';
    this.editedTransaction = transaction;
    this.withCurrentParties(transaction);
    void this.loadPartyOptions();
    if (transaction) {
      this.transactionForm.patchValue({
        id: transaction.id,
        amount: paiseToRupees(transaction.amountPaise),
        dateTime: transaction.dateTime,
        providerPartyId: transaction.providerPartyId,
        receiverPartyId: transaction.receiverPartyId,
      });
    } else {
      this.transactionForm.reset({ dateTime: new Date() });
    }
    this.isDrawerVisible = true;
  }

  closeDrawer(): void {
    this.isDrawerVisible = false;
  }

  async submitForm() {
    if (!this.transactionForm.valid) return;
    const formValue = this.transactionForm.getRawValue();

    try {
      const transactionToSave: TransactionInput = {
        id: formValue.id,
        amountPaise: amountToPaise(formValue.amount),
        dateTime: new Date(formValue.dateTime),
        providerPartyId: formValue.providerPartyId,
        receiverPartyId: formValue.receiverPartyId,
        projectId: this.projectService.activeProjectId$.value,
      };

      if (transactionToSave.id) {
        await this.transactionService.updateTransaction(transactionToSave);
      } else {
        await this.transactionService.addTransaction(transactionToSave);
      }
    } catch (error) {
      this.formError = error instanceof Error ? error.message : 'Could not save the transaction.';
      this.cdr.markForCheck();
      return;
    }

    this.closeDrawer();
    await this.loadTransactions();
    await this.loadPartyOptions();
  }

  async deleteTransaction(id: number) {
    if (id) {
      await this.transactionService.deleteTransaction(id);
      await this.loadTransactions();

      if (this.isDetailVisible) {
        await this.updateDetailView();
        if (this.detailItems.length === 0) this.closeDetail();
      }
    }
  }

  ngOnDestroy(): void {
    this.directorySub?.unsubscribe();
    if (this.projectSub) this.projectSub.unsubscribe();
  }
}
