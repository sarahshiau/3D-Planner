import { Component, EventEmitter, Input, Output } from '@angular/core';
import {
  AddMaterialPayload,
  MaterialCoefficientFields,
  buildMaterialCoefficientPayload,
  emptyMaterialCoefficients,
} from 'src/app/models/material.model';
import { AlertService } from 'src/app/services/alert.service';

export interface MaterialAddDraft extends MaterialCoefficientFields {
  name: string;
  decay: number | null;
  isOutdoor: boolean;
}

@Component({
  selector: 'app-material-add-modal',
  templateUrl: './material-add-modal.component.html',
  styleUrls: ['./material-add-modal.component.scss'],
})
export class MaterialAddModalComponent {
  @Input() zIndexBase = 3020;
  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<AddMaterialPayload>();

  formulaOpen = true;

  draft: MaterialAddDraft = {
    name: '',
    decay: 0.1,
    isOutdoor: false,
    ...emptyMaterialCoefficients(),
  };

  constructor(private alertService: AlertService) {}

  ngOnInit(): void {}

  onBackdropClick(): void {}

  onClose(): void {
    this.close.emit();
  }

  onCancel(): void {
    this.close.emit();
  }

  toggleFormula(): void {
    this.formulaOpen = !this.formulaOpen;
  }

  setIsOutdoor(value: boolean): void {
    this.draft.isOutdoor = value;
  }

  onConfirm(): void {
    const name = (this.draft.name ?? '').trim();
    const decayNum = Number(this.draft.decay);

    if (!name) {
      this.alertService.info('請輸入材質名稱');
      return;
    }
    if (!Number.isFinite(decayNum)) {
      this.alertService.info('材質衰減係數格式不正確');
      return;
    }
    if (decayNum < 0) {
      this.alertService.info('材質衰減係數不可小於 0');
      return;
    }

    const coeff = buildMaterialCoefficientPayload(this.draft);
    if (coeff.ok === false) {
      this.alertService.info(coeff.message);
      return;
    }

    const payload: AddMaterialPayload = {
      name,
      decayCoefficient: decayNum,
      isOutdoor: !!this.draft.isOutdoor,
      ...coeff.fields,
    };

    this.confirm.emit(payload);
  }
}
