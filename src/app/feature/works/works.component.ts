import {
  Component,
  OnInit,
  OnDestroy,
  ChangeDetectorRef,
  ViewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { CommonModule } from '@angular/common';
import { StepperComponent } from './components/stepper/stepper.component';
import { TextfieldComponent } from '../../shared/components/textfield/textfield.component';
import {
  FormBuilder,
  FormGroup,
  Validators,
  ReactiveFormsModule,
  FormsModule,
} from '@angular/forms';
import {
  Project,
  ProjectEstimation,
  ProjectService,
} from '../../core/services/project.service';
import { CatalogMaterial, MaterialService } from '../../core/services/material.service';
import { DirectoryEntry, DirectoryService } from '../../core/services/directory.service';
import { Lookup, LookupService, ServiceType } from '../../core/services/lookup.service';
import { multiply, paiseToRupees, quantityToMilli, rateToPaise } from '../../core/money';
import { ServiceProviderService } from '../../core/services/service-provider.service';

import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { SelectComponent } from '../../shared/components/select/select.component';
import { CdkStepperModule } from '@angular/cdk/stepper';
import { ProjectCardComponent } from './components/project-card/project-card.component';
import { ContractDetailsFormComponent } from './components/contract-details-form/contract-details-form.component';
import { MaterialEstimationFormComponent } from './components/material-estimation-form/material-estimation-form.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';

@Component({
  selector: 'app-works',
  standalone: true,
  imports: [
    CommonModule,
    NzDrawerModule,
    CdkStepperModule,
    StepperComponent,
    PageHeaderComponent,
    ProjectCardComponent,
    ContractDetailsFormComponent,
    MaterialEstimationFormComponent,
  ],
  templateUrl: './works.component.html',
})
export class WorksComponent implements OnInit, OnDestroy {
  @ViewChild('stepper') stepper!: StepperComponent;
  private catalogSub!: Subscription;
  private directorySub!: Subscription;
  contractorOptions: DirectoryEntry[] = [];
  categoryOptions: Lookup[] = [];
  serviceTypeOptions: ServiceType[] = [];
  materialOptions: CatalogMaterial[] = [];
  unitOptions: Lookup[] = [];

  isSaving = false;
  errorMessage = '';
  works: Project[] = [];

  isDrawerVisible = false;
  currentWorkId: number | null = null;
  currentEstimations: ProjectEstimation[] = [];

  workForm!: FormGroup;
  estimationForm!: FormGroup;

  projectTotalPreviewPaise = 0;
  estimationTotalPreviewPaise = 0;

  constructor(
    private fb: FormBuilder,
    private projectService: ProjectService,
    private materialService: MaterialService,
    private directoryService: DirectoryService,
    private serviceProviderService: ServiceProviderService,
    private lookupService: LookupService,
    private cdr: ChangeDetectorRef,
  ) {}

  async ngOnInit() {
    this.initForms();
    this.catalogSub = this.materialService.catalogChanged$.subscribe(() =>
      this.loadMasterData(),
    );
    this.directorySub = this.directoryService.entriesChanged$.subscribe(
      async ({ kind }) => {
        if (kind !== 'contractors') return;
        await this.loadContractorDefaults();
        await this.loadWorks();
      },
    );
    await Promise.all([this.loadMasterData(), this.loadContractorDefaults()]);
    await this.loadWorks();
  }

  initForms() {
    this.workForm = this.fb.group({
      id: [null],
      name: [null, Validators.required],
      contractorId: [null, Validators.required],
      serviceProviderCategoryId: [null, Validators.required],
      serviceTypeId: [null, Validators.required],
      serviceRate: [0, Validators.required],
      serviceQty: [1, Validators.required],
    });

    this.workForm.valueChanges.subscribe(() => this.updateProjectPreview());
    this.workForm.get('contractorId')?.valueChanges.subscribe(() => this.applyContractorRate());
    this.workForm.get('serviceTypeId')?.valueChanges.subscribe(() => this.applyContractorRate());

    this.estimationForm = this.fb.group({
      materialId: [null, Validators.required],
      qty: [null, Validators.required],
      unitId: [null, Validators.required],
      unitPrice: [0, Validators.required],
    });
    this.estimationForm.get('materialId')?.valueChanges.subscribe((id) => {
      const material = this.materialOptions.find((m) => m.id === id);
      if (material) {
        this.estimationForm.patchValue({ unitPrice: paiseToRupees(material.defaultPricePaise) });
      }
    });
    this.estimationForm.valueChanges.subscribe(() => this.updateEstimationPreview());
  }

  private updateProjectPreview() {
    const v = this.workForm.getRawValue();
    try {
      this.projectTotalPreviewPaise = multiply(rateToPaise(v.serviceRate ?? 0), quantityToMilli(v.serviceQty ?? 0));
    } catch {
      this.projectTotalPreviewPaise = 0;
    }
  }

  private updateEstimationPreview() {
    const v = this.estimationForm.getRawValue();
    try {
      this.estimationTotalPreviewPaise = multiply(rateToPaise(v.unitPrice ?? 0), quantityToMilli(v.qty ?? 0));
    } catch {
      this.estimationTotalPreviewPaise = 0;
    }
  }

  async loadWorks() {
    this.works = await this.projectService.getProjects();
    this.cdr.detectChanges();
  }

  async loadMasterData() {
    [this.materialOptions, this.unitOptions, this.categoryOptions, this.serviceTypeOptions] = await Promise.all([
      this.materialService.getCatalog(),
      this.lookupService.getUnits(),
      this.lookupService.getServiceProviderCategories(),
      this.lookupService.getServiceTypes(),
    ]);
    this.cdr.detectChanges();
  }

  async loadContractorDefaults() {
    try {
      this.contractorOptions = await this.serviceProviderService.getEntries();
      this.cdr.markForCheck();
    } catch (error) {
      console.error('Failed to load contractors', error);
      alert('Failed to load contractors. Please reopen Projects to retry.');
    }
  }

  private applyContractorRate() {
    const contractor = this.contractorOptions.find(
      (c) => c.id === this.workForm.get('contractorId')?.value,
    );
    const type = this.serviceTypeOptions.find(
      (t) => t.id === this.workForm.get('serviceTypeId')?.value,
    );
    if (contractor && type?.appliesContractorDefaultRate) {
      this.workForm.patchValue({ serviceRate: paiseToRupees(contractor.defaultRatePaise) });
    }
  }

  private defaultServiceTypeId(): number | null {
    return this.serviceTypeOptions.find((t) => t.appliesContractorDefaultRate)?.id
      ?? this.serviceTypeOptions[0]?.id ?? null;
  }

  private defaultCategoryId(): number | null {
    return this.categoryOptions.find((c) => c.name === 'General')?.id ?? null;
  }

  openNewWork() {
    this.workForm.reset({
      serviceTypeId: this.defaultServiceTypeId(),
      serviceProviderCategoryId: this.defaultCategoryId(),
      serviceRate: 0,
      serviceQty: 1,
    });
    this.errorMessage = '';
    this.currentWorkId = null;
    this.currentEstimations = [];
    this.estimationForm.reset();
    this.stepper?.selectStepByIndex(0);
    this.isDrawerVisible = true;
  }

  async saveWorkStep() {
    if (this.workForm.invalid || this.isSaving) return;
    this.isSaving = true;
    this.errorMessage = '';
    try {
      const val = this.workForm.getRawValue();
      const input = {
        name: val.name,
        contractorId: val.contractorId,
        serviceTypeId: val.serviceTypeId,
        serviceProviderCategoryId: val.serviceProviderCategoryId,
        serviceRatePaise: rateToPaise(val.serviceRate, 'Rate'),
        serviceQtyMilli: quantityToMilli(val.serviceQty, 'Quantity'),
      };
      if (this.currentWorkId !== null) {
        await this.projectService.updateProject({ ...input, id: this.currentWorkId });
      } else {
        this.currentWorkId = await this.projectService.addProject(input);
        this.workForm.patchValue({ id: this.currentWorkId });
      }

      await this.loadWorks();
      this.stepper.selectStepByIndex(1);
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not save the project.';
    } finally {
      this.isSaving = false;
      this.cdr.detectChanges();
    }
  }

  async addEstimation() {
    if (!this.estimationForm.valid || !this.currentWorkId) return;
    this.errorMessage = '';
    try {
      const val = this.estimationForm.getRawValue();
      await this.projectService.addEstimation({
        projectId: this.currentWorkId,
        materialId: val.materialId,
        unitId: val.unitId,
        quantityMilli: quantityToMilli(val.qty, 'Quantity'),
        unitPricePaise: rateToPaise(val.unitPrice, 'Unit price'),
      });
      this.estimationForm.reset();
      this.currentEstimations = await this.projectService.getEstimationsForProject(this.currentWorkId);
      await this.loadWorks();
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not add the estimate.';
    }
    this.cdr.detectChanges();
  }

  async removeEstimation(id: number) {
    await this.projectService.deleteEstimation(id);
    if (this.currentWorkId) {
      this.currentEstimations = await this.projectService.getEstimationsForProject(this.currentWorkId);
      await this.loadWorks();
      this.cdr.detectChanges();
    }
  }

  async editProject(work: Project) {
    if (work.id === undefined) return;
    this.workForm.reset();
    this.workForm.patchValue(
      {
        id: work.id,
        name: work.name,
        contractorId: work.contractorId,
        serviceProviderCategoryId: work.serviceProviderCategoryId,
        serviceTypeId: work.serviceTypeId,
        serviceRate: paiseToRupees(work.serviceRatePaise),
        serviceQty: work.serviceQty,
      },
      { emitEvent: false },
    );
    this.updateProjectPreview();
    this.errorMessage = '';
    this.currentWorkId = work.id;
    this.currentEstimations = await this.projectService.getEstimationsForProject(work.id);
    this.isDrawerVisible = true;
    this.cdr.detectChanges();
  }

  async deleteProject(id: number) {
    if (!id) return;
    await this.projectService.deleteProject(id);
    if (this.projectService.activeProjectId$.value === id) {
      this.projectService.activeProjectId$.next(null);
    }
    await this.loadWorks();
    this.cdr.detectChanges();
  }

  closeDrawer() {
    this.isDrawerVisible = false;
    this.stepper?.selectStepByIndex(0);
    this.estimationForm.reset();
  }

  ngOnDestroy() {
    this.directorySub?.unsubscribe();
    this.catalogSub?.unsubscribe();
  }
}
