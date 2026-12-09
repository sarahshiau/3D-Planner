import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
} from '@angular/core';
import { FormBuilder, FormGroup } from '@angular/forms';
import { Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';

import { ObstacleMasterService } from 'src/app/services/obstacle-master.service';
import { normalizeObstacleColorHex, resolveObstacleMaterialFields } from 'src/app/utils/obstacle-material.util';

import {
  readObstacleSettingsChange, readObstacleSettingsForm,
  type ObstacleSettingsChange, type ObstacleSettingsRow,
} from 'src/app/features/planner/field/obstacle-settings';

type MaterialOption = {
  id: number;
  value: number;
  name: string;
  label: string;
  decay: number;
};

@Component({
  selector: 'app-object-settings-modal',
  host: { class: 'planner-object-settings' },
  templateUrl: './object-settings-modal.component.html',
  styleUrls: ['./object-settings-modal.component.scss'],
})
export class ObjectSettingsModalComponent implements OnChanges, OnDestroy {
  @Input() visible = false;
  @Input() row: ObstacleSettingsRow | null = null;
  @Input() zIndexBase = 4400;

  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<ObstacleSettingsChange>();
  /** 表單數值變更時即時同步至場景／store（不需等到按確定） */
  @Output() liveChange = new EventEmitter<ObstacleSettingsChange>();

  form: FormGroup;

  materialOptions: MaterialOption[] = [];
  loadingMaterials = false;
  materialLoadError = '';

  selectedMaterialDecay: number | null = null;
  selectedMaterialName = '';

  private formSub?: Subscription;
  private materialIdSub?: Subscription;
  private suppressLiveEmit = false;

  constructor(
    private readonly fb: FormBuilder,
    private readonly obstacleMasterService: ObstacleMasterService
  ) {
    this.form = this.fb.group({
      startHeight: [0],
      obstacleHeight: [0.8],
      width: [1],
      length: [1],
      angle: [0],
      color: ['#73805c'],
      materialId: [null as number | null],
    });
  }

  get title(): string {
    const isLandscape = (this.row?.category ?? '').toLowerCase() === 'landscape';
    return isLandscape ? '景觀物件參數設定' : '基礎物件參數設定';
  }

  get colorPreview(): string {
    return normalizeObstacleColorHex(this.form.get('color')?.value);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['visible'] && !this.visible) {
      this.unbindFormListeners();
      return;
    }

    if ((changes['visible'] || changes['row']) && this.visible && this.row) {
      this.patchFormFromRow(this.row);
      this.loadMaterialOptions();
      this.bindFormListeners();
    }
  }

  ngOnDestroy(): void {
    this.unbindFormListeners();
  }

  private patchFormFromRow(row: ObstacleSettingsRow): void {
    const { values, material } = readObstacleSettingsForm(row);
    this.selectedMaterialDecay = material.materialDecay;
    this.selectedMaterialName = material.materialName;
    this.suppressLiveEmit = true;
    this.form.patchValue(values, { emitEvent: false });
    this.suppressLiveEmit = false;
  }

  onBackdropClick(): void {
    this.close.emit();
  }

  onCancel(): void {
    this.close.emit();
  }

  onMaterialChange(materialId: unknown): void {
    const id = materialId == null || materialId === '' ? null : Number(materialId);
    if (id == null || !Number.isFinite(id) || id <= 0) {
      this.selectedMaterialDecay = null;
      this.selectedMaterialName = '';
      return;
    }

    const obstacle =
      this.obstacleMasterService.getObstacleById(id) ??
      this.materialOptions.find((opt) => opt.id === id) ??
      null;

    if (obstacle) {
      this.selectedMaterialDecay = Number(
        (obstacle as any).decayCoefficient ?? (obstacle as any).decay ?? 0
      );
      this.selectedMaterialName = String((obstacle as any).name ?? '');
      return;
    }

    this.selectedMaterialDecay = null;
    this.selectedMaterialName = '';
  }

  onConfirm(): void {
    const payload = this.buildPayloadFromForm();
    if (!payload) return;
    this.confirm.emit(payload);
  }

  private buildPayloadFromForm(): ObstacleSettingsChange | null {
    if (!this.row) return null;
    return readObstacleSettingsChange(this.row.id, this.form.getRawValue(), {
      materialName: this.selectedMaterialName,
      materialDecay: this.selectedMaterialDecay,
    });
  }

  private emitLiveChange(): void {
    if (this.suppressLiveEmit || !this.visible || !this.row) return;
    const payload = this.buildPayloadFromForm();
    if (!payload) return;
    this.liveChange.emit(payload);
  }

  private bindFormListeners(): void {
    this.unbindFormListeners();

    const materialCtrl = this.form.get('materialId');
    if (materialCtrl) {
      this.materialIdSub = materialCtrl.valueChanges.subscribe((id) => {
        this.onMaterialChange(id);
        this.emitLiveChange();
      });
    }

    this.formSub = this.form.valueChanges.pipe(debounceTime(120)).subscribe(() => {
      this.emitLiveChange();
    });
  }

  private unbindFormListeners(): void {
    this.formSub?.unsubscribe();
    this.materialIdSub?.unsubscribe();
    this.formSub = undefined;
    this.materialIdSub = undefined;
  }

  private loadMaterialOptions(): void {
    this.loadingMaterials = true;
    this.materialLoadError = '';

    this.obstacleMasterService.getObstacles().subscribe({
      next: (list) => {
        this.materialOptions = (list ?? []).map((o) => ({
          id: o.id,
          value: o.id,
          name: o.name,
          label: o.name,
          decay: o.decayCoefficient,
        }));

        this.loadingMaterials = false;

        const currentId = this.form.get('materialId')?.value ?? null;
        const resolvedId = resolveObstacleMaterialFields({
          materialId: currentId,
          material: this.row?.materialName ?? this.row?.material,
          materialName: this.row?.materialName ?? this.row?.material,
        }).materialId;
        const first = (list ?? [])[0] ?? null;
        const nextId =
          resolvedId > 0
            ? resolvedId
            : first?.id ?? null;

        if (nextId != null && nextId !== currentId) {
          this.suppressLiveEmit = true;
          this.form.patchValue({ materialId: nextId }, { emitEvent: false });
          this.suppressLiveEmit = false;
        }

        this.onMaterialChange(this.form.get('materialId')?.value ?? nextId);
      },
      error: (err) => {
        this.loadingMaterials = false;
        this.materialLoadError = '載入障礙物材質失敗';
        console.error('[ObjectSettings][loadMaterials]', err);
      },
    });
  }
}

