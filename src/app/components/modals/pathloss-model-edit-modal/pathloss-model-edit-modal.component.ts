import { Component, EventEmitter, Input, Output } from '@angular/core';
import { PathLossModelRow, UpdatePathLossModelPayload } from '../../../models/pathloss-model.model';

export type PathlossEditPayload = UpdatePathLossModelPayload & { file?: File | null };

export interface PathlossEditDraft {
  name: string;
  distancePowerLoss: string;
  floorPenetrationLoss: string;
  file?: File | null;
}

@Component({
  selector: 'app-pathloss-model-edit-modal',
  templateUrl: './pathloss-model-edit-modal.component.html',
  styleUrls: ['./pathloss-model-edit-modal.component.scss'],
})
export class PathlossModelEditModalComponent {
  @Input() zIndexBase = 3030;
  @Input() updating = false;
  @Input() row!: PathLossModelRow;

  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<PathlossEditPayload>();

  draft: PathlossEditDraft = {
    name: '',
    distancePowerLoss: '',
    floorPenetrationLoss: '',
    file: null,
  };

  selectedFileName = '';

  ngOnInit(): void {
    this.draft = {
      name: this.row?.name ?? '',
      distancePowerLoss: String(this.row?.distancePowerLoss ?? ''),
      floorPenetrationLoss: String(this.row?.floorPenetrationLoss ?? ''),
      file: null,
    };

    this.selectedFileName = '';
  }

  onBackdropClick(): void {}

  onClose(): void {
    this.close.emit();
  }

  onCancel(): void {
    this.close.emit();
  }

  downloadTemplate(): void {
    const url = 'assets/templates/ITRI_pathlossmodel_template.xlsx';

    const a = document.createElement('a');
    a.href = url;
    a.download = 'ITRI_pathlossmodel_template.xlsx';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  onFileSelected(evt: Event): void {
    const input = evt.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;

    const ok = !!file && /\.(xlsx|xls)$/i.test(file.name);
    this.draft.file = ok ? file : null;
    if (!ok) {
      this.selectedFileName = '';
      input.value = '';
      return;
    }

    this.selectedFileName = file.name;
  }

  onConfirm(): void {
    const payload: PathlossEditPayload = {
      file: this.draft.file,
      id: this.row.id,
      name: this.draft.name ?? this.row.name,
      distancePowerLoss: Number(this.draft.distancePowerLoss ?? this.row.distancePowerLoss),
      floorPenetrationLoss: Number(this.draft.floorPenetrationLoss ?? this.row.floorPenetrationLoss),
      property: this.row.property,
    };
    this.confirm.emit(payload);
  }
}
