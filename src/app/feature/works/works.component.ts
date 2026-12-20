import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { Project, ProjectService } from '../../core/services/project.service';
import { DirectoryService } from '../../core/services/directory.service';
import { ProjectCardComponent } from './components/project-card/project-card.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';

@Component({
  selector: 'app-works',
  standalone: true,
  imports: [CommonModule, PageHeaderComponent, ProjectCardComponent],
  templateUrl: './works.component.html',
})
export class WorksComponent implements OnInit, OnDestroy {
  private directorySub!: Subscription;
  works: Project[] = [];

  constructor(
    private router: Router,
    private projectService: ProjectService,
    private directoryService: DirectoryService,
    private cdr: ChangeDetectorRef,
  ) {}

  async ngOnInit() {
    this.directorySub = this.directoryService.entriesChanged$.subscribe(({ kind }) => {
      if (kind === 'contractors') void this.loadWorks();
    });
    await this.loadWorks();
  }

  async loadWorks() {
    this.works = await this.projectService.getProjects();
    this.cdr.detectChanges();
  }

  openNewWork() {
    void this.router.navigateByUrl('/projects/new');
  }

  editProject(work: Project) {
    if (work.id === undefined) return;
    void this.router.navigate(['/projects', work.id, 'edit']);
  }

  async deleteProject(id: number) {
    if (!id) return;
    await this.projectService.deleteProject(id);
    if (this.projectService.activeProjectId$.value === id) {
      this.projectService.activeProjectId$.next(null);
    }
    await this.loadWorks();
  }

  ngOnDestroy() {
    this.directorySub?.unsubscribe();
  }
}
