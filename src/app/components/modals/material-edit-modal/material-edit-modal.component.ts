import { Component, EventEmitter, Input, Output } from '@angular/core';
import type {
  MaterialCoefficientFields,
  MaterialRow,
  UpdateMaterialPayload,
} from 'src/app/models/material.model';
import {
  buildMaterialCoefficientPayload,
  emptyMaterialCoefficients,
} from 'src/app/models/material.model';
import { AlertService } from 'src/app/services/alert.service';

export interface MaterialEditDraft extends MaterialCoefficientFields {
  name: string;
  decay: number | null;
  isOutdoor: boolean;
}

@Component({
  selector: 'app-material-edit-modal',
  templateUrl: './material-edit-modal.component.html',
  styleUrls: ['./material-edit-modal.component.scss'],
})
export class MaterialEditModalComponent {
  @Input() zIndexBase = 3030;
  @Input() row!: MaterialRow; // 父層必須傳入

  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<UpdateMaterialPayload>();

  formulaOpen = true;

  draft: MaterialEditDraft = {
    name: '',
    decay: 0.1,
    isOutdoor: false,
    ...emptyMaterialCoefficients(),
  };

  constructor(private alertService: AlertService) {}

  ngOnInit(): void {
    this.draft = {
      name: this.row?.name ?? '',
      decay: this.row?.decay ?? 0,
      isOutdoor: !!this.row?.isOutdoor,
      relativePermittivityA: this.row?.relativePermittivityA ?? null,
      relativePermittivityB: this.row?.relativePermittivityB ?? null,
      conductivityC: this.row?.conductivityC ?? null,
      conductivityD: this.row?.conductivityD ?? null,
      frequencyMinGhz: this.row?.frequencyMinGhz ?? null,
      frequencyMaxGhz: this.row?.frequencyMaxGhz ?? null,
    };
  }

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
    const target = this.row;
    if (!target) return;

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

    const payload: UpdateMaterialPayload = {
      id: target.id,
      name,
      decayCoefficient: decayNum,
      isOutdoor: !!this.draft.isOutdoor,
      ...coeff.fields,
    };

    this.confirm.emit(payload);
  }
}
