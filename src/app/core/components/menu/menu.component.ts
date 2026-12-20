import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  ViewChild,
} from '@angular/core';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { BackupService } from '../../services/backup.service';
import { ProjectService } from '../../services/project.service';
import { SkSidebarMenu } from '@seakh/ui-angular';
import { Router } from '@angular/router';

@Component({
  selector: 'app-menu',
  standalone: true,
  imports: [
    NzIconModule,
    SkSidebarMenu,
  ],
  templateUrl: './menu.component.html',
  styleUrl: './menu.component.scss',
})
export class MenuComponent {
  isMenuOpen = false;
  isExporting = false;
  isImporting = false;

  @ViewChild('fileInput') fileInput!: ElementRef<HTMLInputElement>;

  constructor(
    private projectService: ProjectService,
    private backupService: BackupService,
    private cdr: ChangeDetectorRef,
    private router: Router,
  ) {}

  get menuItems() {
    const isBusy = this.isImporting || this.isExporting;

    return [
      {
        id: 'dashboard',
        label: 'Dashboard',
        description: 'Project overview',
        disabled: isBusy,
      },
      {
        id: 'projects',
        label: 'Projects',
        description: 'Project works & estimates',
        disabled: isBusy,
      },
      {
        id: 'materials',
        label: 'Master Prices',
        description: 'Materials & default prices',
        disabled: isBusy,
      },
      {
        id: 'retailers',
        label: 'Retailers',
        description: 'Retailers & delivery charges',
        disabled: isBusy,
      },
      {
        id: 'contractors',
        label: 'Service Providers',
        description: 'Service providers & square-foot rates',
        disabled: isBusy,
      },
    ];
  }

  openMenu() {
    this.isMenuOpen = true;
  }

  onMenuItemSelect(event: CustomEvent<{ id: string }>) {
    this.isMenuOpen = false;

    switch (event.detail.id) {
      case 'dashboard':
        void this.router.navigateByUrl('/dashboard');
        break;
      case 'projects':
        void this.router.navigateByUrl('/projects');
        break;
      case 'materials':
        void this.router.navigateByUrl('/master-prices');
        break;
      case 'retailers':
        void this.router.navigateByUrl('/retailers');
        break;
      case 'contractors':
        void this.router.navigateByUrl('/service-providers');
        break;
    }
  }

  async exportProject() {
    if (this.isExporting) return;
    const projectId = this.projectService.activeProjectId$.value;
    if (projectId === null) {
      alert('Please select a specific project from the top menu first.');
      return;
    }

    this.isExporting = true;
    try {
      await this.backupService.exportProjectToFile(projectId);
      this.isMenuOpen = false;
    } catch (error) {
      console.error('Export failed', error);
      alert('Failed to export project. Please try again.');
    } finally {
      this.isExporting = false;
      this.cdr.markForCheck();
    }
  }

  importProjectClick() {
    this.fileInput.nativeElement.click();
  }

  async onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files?.length) return;

    const file = input.files[0];
    this.isImporting = true;

    try {
      const plan = await this.backupService.planImport(file);
      for (const conflict of plan.conflicts) {
        if (conflict.resolution !== null) continue;
        const link = confirm(
          `"${conflict.name}" already exists as a ${conflict.kind}. OK = link this project's records to the existing one, Cancel = create a separate new one.`,
        );
        conflict.resolution = link ? conflict.matches[0].id : 'create';
      }
      const projectName = await this.backupService.commitImport(plan);
      this.isMenuOpen = false;
      alert(`Successfully imported: ${projectName}`);
    } catch (error) {
      console.error('Import failed', error);
      alert(
        `Failed to import project. ${error instanceof Error ? error.message : 'Ensure it is a valid SiteLedger JSON backup.'}`,
      );
    } finally {
      input.value = '';
      this.isImporting = false;
      this.cdr.markForCheck();
    }
  }
}
