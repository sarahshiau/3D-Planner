import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { RisMaterialOption } from '../../../models/ris.model';

type RisEditDraft = {
  name: string;
  type: '主動' | '被動';
  freqStartMHz: string;
  freqEndMHz: string;
  vendor: string;
  materialId: string;
  elemCountX: string;
  elemCountY: string;
  elemSizeX: string;
  elemSizeY: string;
  avgPower: number;
  price: number;
};

@Component({
  selector: 'app-ris-edit-modal',
  templateUrl: './ris-edit-modal.component.html',
  styleUrls: ['./ris-edit-modal.component.scss'],
})
export class RisEditModalComponent implements OnChanges {
  @Input() zIndexBase = 3030;
  @Input() open = false;
  @Input() row: any = null;
  @Input() materialOptions: RisMaterialOption[] = [];

  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<any>();

  private get materialIdWhitelist(): Set<number> {
    return new Set(
      (this.materialOptions ?? [])
        .map((opt) => Number(opt?.id))
        .filter((id) => Number.isFinite(id) && id > 0)
    );
  }

  step: 1 | 2 = 1;

  draft: RisEditDraft = this.createEmptyDraft();

  selectedFileName = '';
  private selectedFile: File | null = null;

  private createEmptyDraft(): RisEditDraft {
    return {
      name: '',
      type: '被動',
      freqStartMHz: '',
      freqEndMHz: '',
      vendor: '',
      materialId: '',
      elemCountX: '',
      elemCountY: '',
      elemSizeX: '',
      elemSizeY: '',
      avgPower: 0,
      price: 0,
    };
  }

  private coerceNumber(value: unknown): number {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  }

  private resolveTypeLabel(type: unknown): '主動' | '被動' {
    const value = String(type ?? '').trim().toLowerCase();
    if (value === 'active' || value === '主動') {
      return '主動';
    }
    return '被動';
  }

  private parseRangePair(
    formatted: unknown,
    separators: RegExp
  ): [number, number] | null {
    if (typeof formatted !== 'string') {
      return null;
    }
    const trimmed = formatted.trim();
    if (!trimmed || trimmed === '-') {
      return null;
    }
    const parts = trimmed.split(separators).map((part) => part.trim()).filter(Boolean);
    if (parts.length < 2) {
      return null;
    }
    return [this.coerceNumber(parts[0]), this.coerceNumber(parts[1])];
  }

  private resolveFrequency(row: any): [number, number] {
    if (Array.isArray(row?.frequency) && row.frequency.length >= 2) {
      return [this.coerceNumber(row.frequency[0]), this.coerceNumber(row.frequency[1])];
    }

    if (row?.hasFrequency === true || row?.frequencyMin != null || row?.frequencyMax != null) {
      return [this.coerceNumber(row.frequencyMin ?? 0), this.coerceNumber(row.frequencyMax ?? 0)];
    }

    const fromFormatted = this.parseRangePair(row?.freqMHz, /[~\-–]/);
    if (fromFormatted) {
      return fromFormatted;
    }

    return [0, 0];
  }

  private resolveElementCount(row: any): [number, number] {
    if (Array.isArray(row?.elementNumber) && row.elementNumber.length >= 2) {
      return [this.coerceNumber(row.elementNumber[0]), this.coerceNumber(row.elementNumber[1])];
    }

    if (row?.elementCols != null || row?.elementRows != null) {
      return [this.coerceNumber(row.elementCols ?? 0), this.coerceNumber(row.elementRows ?? 0)];
    }

    return [0, 0];
  }

  private resolveElementSize(row: any): [number, number] {
    if (Array.isArray(row?.elementSize) && row.elementSize.length >= 2) {
      return [this.coerceNumber(row.elementSize[0]), this.coerceNumber(row.elementSize[1])];
    }

    if (row?.elementWidth != null || row?.elementHeight != null) {
      return [this.coerceNumber(row.elementWidth ?? 0), this.coerceNumber(row.elementHeight ?? 0)];
    }

    const fromFormatted = this.parseRangePair(row?.elementSizeMm, /[xX×]/);
    if (fromFormatted) {
      return fromFormatted;
    }

    return [0, 0];
  }

  private resolveMaterialId(row: any): string {
    const materialId = Number(row?.materialId ?? row?.materialID ?? 0);
    if (Number.isFinite(materialId) && materialId > 0 && this.materialIdWhitelist.has(materialId)) {
      return String(materialId);
    }

    const byName = (this.materialOptions ?? []).find(
      (opt) => opt.label === String(row?.material ?? row?.materialName ?? '').trim()
    );
    return byName ? String(byName.id) : '';
  }

  private fillDraftFromRow(row: any): void {
    if (!row) {
      this.draft = this.createEmptyDraft();
      return;
    }

    const [freqStart, freqEnd] = this.resolveFrequency(row);
    const [elemCountX, elemCountY] = this.resolveElementCount(row);
    const [elemSizeX, elemSizeY] = this.resolveElementSize(row);

    this.draft = {
      name: String(row.name ?? row.risName ?? ''),
      type: this.resolveTypeLabel(row.type),
      freqStartMHz: String(freqStart),
      freqEndMHz: String(freqEnd),
      vendor: String(row.manufacturer ?? row.vendor ?? row.vendorName ?? row.maker ?? ''),
      materialId: this.resolveMaterialId(row),
      elemCountX: String(elemCountX),
      elemCountY: String(elemCountY),
      elemSizeX: String(elemSizeX),
      elemSizeY: String(elemSizeY),
      avgPower: this.coerceNumber(row.risEnergy ?? row.avgPower ?? 0),
      price: this.coerceNumber(row.risCost ?? row.price ?? 0),
    };

    this.selectedFileName = '';
    this.selectedFile = null;
    this.step = 1;
  }

  constructor() {
    console.log('[RisEditModal] constructor');
  }

  ngOnChanges(changes: SimpleChanges): void {
    const shouldFill =
      this.open &&
      ('row' in changes || 'open' in changes || 'materialOptions' in changes);

    if (shouldFill) {
      this.fillDraftFromRow(this.row);
    }
  }

  onBackdropClick(): void {
    console.log('[RisEditModal] backdrop clicked (blocked)');
  }

  onClose(): void {
    console.log('[RisEditModal] close clicked');
    this.close.emit();
  }

  onCancel(): void {
    console.log('[RisEditModal] cancel clicked');
    this.close.emit();
  }

  goNext(): void {
    console.log('[RisEditModal] next step');
    this.step = 2;
  }

  goPrev(): void {
    console.log('[RisEditModal] prev step');
    this.step = 1;
  }

  downloadTemplate(): void {
    const url = 'assets/templates/ITRI_RIS_Profile_template.xlsx';
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ITRI_RIS_Profile_template.xlsx';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();

    console.log('[RisEditModal] template download clicked');
  }

  onFileSelected(evt: Event): void {
    const input = evt.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;

    const ok = !!file && /\.(xlsx|xls)$/i.test(file.name);
    if (!ok) {
      this.selectedFile = null;
      input.value = '';
      console.log('[RisEditModal] invalid file type. Only .xlsx/.xls allowed.');
      return;
    }

    this.selectedFile = file;
    this.selectedFileName = file.name;

    console.log('[RisEditModal] file selected =', file.name, 'size=', file.size);
  }

  onConfirm(): void {
    const payload = {
      ...this.draft,
      fileName: this.selectedFile ? this.selectedFileName : '',
      file: this.selectedFile,
    };

    console.log('[RisEditModal] confirm clicked - payload=', payload);
    this.confirm.emit(payload);
  }
}
