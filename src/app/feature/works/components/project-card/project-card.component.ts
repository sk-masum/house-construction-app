import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CardComponent } from '../../../../shared/components/card/card.component';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';
import { Project } from '../../../../core/services/project.service';

@Component({
  selector: 'app-project-card',
  standalone: true,
  imports: [CardComponent, PaisePipe],
  templateUrl: './project-card.component.html',
  styleUrl: './project-card.component.scss',
})
export class ProjectCardComponent {
  @Input() project!: Project;
  @Output() editProject = new EventEmitter<Project>();
  @Output() deleteProject = new EventEmitter<number>();
}
