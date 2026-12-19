import { Component, EventEmitter, Input, Output } from '@angular/core';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';
import { Project } from '../../../../core/services/project.service';

@Component({
  selector: 'app-project-card',
  standalone: true,
  imports: [NzIconModule, NzPopconfirmModule, PaisePipe],
  templateUrl: './project-card.component.html',
  styleUrl: './project-card.component.scss',
})
export class ProjectCardComponent {
  @Input() project!: Project;
  @Output() editProject = new EventEmitter<Project>();
  @Output() deleteProject = new EventEmitter<number>();
}
