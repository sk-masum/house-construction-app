import { booleanAttribute, Component, EventEmitter, Input, Output } from '@angular/core';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';

/** Shared surface card: themed background/border, optional edit & delete actions pinned top-right. */
@Component({
  selector: 'app-card',
  standalone: true,
  imports: [NzIconModule, NzPopconfirmModule],
  host: { class: 'block' },
  template: `
    <div
      class="surface-card relative"
      [class.rounded-xl]="radius === 'xl'"
      [class.rounded-2xl]="radius === '2xl'"
      [class.p-4]="padding === 'md'"
      [class.p-6]="padding === 'lg'"
      [class.overflow-hidden]="clip"
    >
      @if (editable || deletable) {
        <div class="absolute right-2 top-3 flex gap-1">
          @if (editable) {
            <button
              type="button"
              aria-label="Edit"
              (click)="edit.emit()"
              class="text-neutral-400 hover:text-blue-400 bg-transparent border-none p-1 cursor-pointer"
            >
              <span nz-icon nzType="edit"></span>
            </button>
          }
          @if (deletable) {
            <button
              type="button"
              aria-label="Delete"
              nz-popconfirm
              [nzPopconfirmTitle]="deleteTitle"
              nzPopconfirmPlacement="left"
              (nzOnConfirm)="delete.emit()"
              class="text-neutral-400 hover:text-red-400 bg-transparent border-none p-1 cursor-pointer"
            >
              <span nz-icon nzType="delete"></span>
            </button>
          }
        </div>
      }
      <ng-content></ng-content>
    </div>
  `,
})
export class CardComponent {
  @Input({ transform: booleanAttribute }) editable = false;
  @Input({ transform: booleanAttribute }) deletable = false;
  @Input() deleteTitle = 'Delete?';
  @Input() radius: 'xl' | '2xl' = 'xl';
  @Input() padding: 'none' | 'md' | 'lg' = 'md';
  @Input({ transform: booleanAttribute }) clip = false;
  @Output() edit = new EventEmitter<void>();
  @Output() delete = new EventEmitter<void>();
}
