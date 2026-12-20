import { ChangeDetectorRef, Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { CdkStepperModule } from '@angular/cdk/stepper';
import { Subscription } from 'rxjs';
import { StepperComponent } from './components/stepper/stepper.component';
import { ContractDetailsFormComponent } from './components/contract-details-form/contract-details-form.component';
import { MaterialEstimationFormComponent } from './components/material-estimation-form/material-estimation-form.component';
import { ProjectEstimation, ProjectService } from '../../core/services/project.service';
import { CatalogMaterial, MaterialService } from '../../core/services/material.service';
import { DirectoryEntry, DirectoryService } from '../../core/services/directory.service';
import { Lookup, LookupService, ServiceType } from '../../core/services/lookup.service';
import { ServiceProviderService } from '../../core/services/service-provider.service';
import { multiply, paiseToRupees, quantityToMilli, rateToPaise } from '../../core/money';

@Component({
  selector: 'app-project-editor',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    CdkStepperModule,
    StepperComponent,
    ContractDetailsFormComponent,
    MaterialEstimationFormComponent,
  ],
  templateUrl: './project-editor.component.html',
})
export class ProjectEditorComponent implements OnInit, OnDestroy {
  @ViewChild('stepper') stepper!: StepperComponent;
  private subs = new Subscription();

  contractorOptions: DirectoryEntry[] = [];
  categoryOptions: Lookup[] = [];
  serviceTypeOptions: ServiceType[] = [];
  materialOptions: CatalogMaterial[] = [];
  unitOptions: Lookup[] = [];

  isSaving = false;
  isLoading = true;
  errorMessage = '';
  currentWorkId: number | null = null;
  currentEstimations: ProjectEstimation[] = [];

  workForm!: FormGroup;
  estimationForm!: FormGroup;
  projectTotalPreviewPaise = 0;
  estimationTotalPreviewPaise = 0;

  constructor(
    private fb: FormBuilder,
    private route: ActivatedRoute,
    private router: Router,
    private projectService: ProjectService,
    private materialService: MaterialService,
    private directoryService: DirectoryService,
    private serviceProviderService: ServiceProviderService,
    private lookupService: LookupService,
    private cdr: ChangeDetectorRef,
  ) {}

  async ngOnInit() {
    this.initForms();
    this.subs.add(this.materialService.catalogChanged$.subscribe(() => this.loadMasterData()));
    this.subs.add(
      this.directoryService.entriesChanged$.subscribe(({ kind }) => {
        if (kind === 'contractors') void this.loadContractors();
      }),
    );
    await Promise.all([this.loadMasterData(), this.loadContractors()]);

    const idParam = this.route.snapshot.paramMap.get('id');
    if (idParam === null) {
      this.workForm.reset({
        serviceTypeId: this.defaultServiceTypeId(),
        serviceProviderCategoryId: this.categoryOptions.find((c) => c.name === 'General')?.id ?? null,
        serviceRate: 0,
        serviceQty: 1,
      });
    } else {
      await this.loadProject(Number(idParam));
    }
    this.isLoading = false;
    this.cdr.detectChanges();
  }

  ngOnDestroy() {
    this.subs.unsubscribe();
  }

  private initForms() {
    this.workForm = this.fb.group({
      id: [null],
      name: [null, Validators.required],
      contractorId: [null, Validators.required],
      serviceProviderCategoryId: [null, Validators.required],
      serviceTypeId: [null, Validators.required],
      serviceRate: [0, Validators.required],
      serviceQty: [1, Validators.required],
    });
    this.subs.add(this.workForm.valueChanges.subscribe(() => this.updateProjectPreview()));
    this.subs.add(this.workForm.get('contractorId')!.valueChanges.subscribe(() => this.applyContractorRate()));
    this.subs.add(this.workForm.get('serviceTypeId')!.valueChanges.subscribe(() => this.applyContractorRate()));

    this.estimationForm = this.fb.group({
      materialId: [null, Validators.required],
      qty: [null, Validators.required],
      unitId: [null, Validators.required],
      unitPrice: [0],
    });
    this.subs.add(
      this.estimationForm.get('materialId')!.valueChanges.subscribe((id) => {
        const material = this.materialOptions.find((m) => m.id === id);
        if (material) {
          this.estimationForm.patchValue({ unitPrice: paiseToRupees(material.defaultPricePaise) });
        }
      }),
    );
    this.subs.add(this.estimationForm.valueChanges.subscribe(() => this.updateEstimationPreview()));
  }

  private async loadProject(id: number) {
    const project = Number.isSafeInteger(id) && id > 0 ? await this.projectService.getProjectById(id) : undefined;
    if (!project || project.id === undefined) {
      void this.router.navigateByUrl('/projects');
      return;
    }
    this.workForm.reset();
    this.workForm.patchValue(
      {
        id: project.id,
        name: project.name,
        contractorId: project.contractorId,
        serviceProviderCategoryId: project.serviceProviderCategoryId,
        serviceTypeId: project.serviceTypeId,
        serviceRate: paiseToRupees(project.serviceRatePaise),
        serviceQty: project.serviceQty,
      },
      { emitEvent: false },
    );
    this.updateProjectPreview();
    this.currentWorkId = project.id;
    this.currentEstimations = await this.projectService.getEstimationsForProject(project.id);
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

  private async loadMasterData() {
    [this.materialOptions, this.unitOptions, this.categoryOptions, this.serviceTypeOptions] = await Promise.all([
      this.materialService.getCatalog(),
      this.lookupService.getUnits(),
      this.lookupService.getServiceProviderCategories(),
      this.lookupService.getServiceTypes(),
    ]);
    this.cdr.detectChanges();
  }

  private async loadContractors() {
    try {
      this.contractorOptions = await this.serviceProviderService.getEntries();
      this.cdr.markForCheck();
    } catch (error) {
      console.error('Failed to load contractors', error);
      alert('Failed to load contractors. Please reload the page to retry.');
    }
  }

  private applyContractorRate() {
    const contractor = this.contractorOptions.find((c) => c.id === this.workForm.get('contractorId')?.value);
    const type = this.serviceTypeOptions.find((t) => t.id === this.workForm.get('serviceTypeId')?.value);
    if (contractor && type?.appliesContractorDefaultRate) {
      this.workForm.patchValue({ serviceRate: paiseToRupees(contractor.defaultRatePaise) });
    }
  }

  private defaultServiceTypeId(): number | null {
    return this.serviceTypeOptions.find((t) => t.appliesContractorDefaultRate)?.id
      ?? this.serviceTypeOptions[0]?.id ?? null;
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
      this.stepper.selectStepByIndex(1);
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not save the project.';
    } finally {
      this.isSaving = false;
      this.cdr.detectChanges();
    }
  }

  async addEstimation() {
    if (!this.currentWorkId) {
      this.errorMessage = 'Save the project details first.';
      this.cdr.detectChanges();
      return;
    }
    if (this.estimationForm.invalid) {
      this.estimationForm.markAllAsTouched();
      this.errorMessage = 'Select a material, quantity and unit.';
      this.cdr.detectChanges();
      return;
    }
    this.errorMessage = '';
    try {
      const val = this.estimationForm.getRawValue();
      await this.projectService.addEstimation({
        projectId: this.currentWorkId,
        materialId: val.materialId,
        unitId: val.unitId,
        quantityMilli: quantityToMilli(val.qty, 'Quantity'),
        unitPricePaise: rateToPaise(val.unitPrice ?? 0, 'Unit price'),
      });
      this.estimationForm.reset({ unitPrice: 0 });
      this.currentEstimations = await this.projectService.getEstimationsForProject(this.currentWorkId);
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not add the estimate.';
    }
    this.cdr.detectChanges();
  }

  async removeEstimation(id: number) {
    await this.projectService.deleteEstimation(id);
    if (this.currentWorkId) {
      this.currentEstimations = await this.projectService.getEstimationsForProject(this.currentWorkId);
      this.cdr.detectChanges();
    }
  }

  finish() {
    void this.router.navigateByUrl('/projects');
  }
}
