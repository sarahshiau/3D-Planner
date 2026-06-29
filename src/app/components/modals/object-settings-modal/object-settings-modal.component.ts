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
import { resolveObstacleMaterialFields } from 'src/app/utils/obstacle-material.util';

export interface ObjectSettingsRowLike {
  id: string;
  seq?: number;
  category?: string;

  startHeight?: number;
  /** 與 ObstacleFieldRow.height 一致（唯一高度來源） */
  height?: number;
  width?: number;
  length?: number;
  angle?: number;
  shape?: string;
  color?: string;
  material?: string;

  materialId?: number | null;
  materialName?: string;
  // 材質衰減係數（如由後端/資料來源提供）
  materialDecay?: number | null;
  metadata?: Record<string, unknown>;
  baseHeightM?: number | null;
  meshHeight?: number | null;
  isBuildingObstacle?: boolean;
}

export interface ObjectSettingsConfirmPayload {
  rowId: string;
  startHeight: number;
  /** 對應 ObstacleFieldRow.height（表單 obstacleHeight 控制項的值） */
  height: number;
  width: number;
  length: number;
  angle: number;
  shape: string;
  color: string;

  materialId: number | null;
  materialName: string;
  materialDecay: number | null;
}

type MaterialOption = {
  id: number;
  value: number;
  name: string;
  label: string;
  decay: number;
};

@Component({
  selector: 'app-object-settings-modal',
  templateUrl: './object-settings-modal.component.html',
  styleUrls: ['./object-settings-modal.component.scss'],
})
export class ObjectSettingsModalComponent implements OnChanges, OnDestroy {
  @Input() visible = false;
  @Input() row: ObjectSettingsRowLike | null = null;
  @Input() zIndexBase = 4400;

  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<ObjectSettingsConfirmPayload>();
  /** 表單數值變更時即時同步至場景／store（不需等到按確定） */
  @Output() liveChange = new EventEmitter<ObjectSettingsConfirmPayload>();

  form: FormGroup;

  materialOptions: MaterialOption[] = [];
  loadingMaterials = false;
  materialLoadError = '';

  selectedMaterialDecay: number | null = null;
  selectedMaterialName = '';
  isBuildingMode = false;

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
      shape: [''],
      color: ['#73805c'],
      materialId: [null as number | null],
    });
  }

  get title(): string {
    const isLandscape = (this.row?.category ?? '').toLowerCase() === 'landscape';
    return isLandscape ? '景觀物件參數設定' : '基礎物件參數設定';
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['visible'] && !this.visible) {
      this.unbindFormListeners();
      return;
    }

    if ((changes['visible'] || changes['row']) && this.visible && this.row) {
      // OSM / 建築物與手動障礙物使用同一套完整參數表單
      this.isBuildingMode = false;
      this.patchFormFromRow(this.row);
      this.loadMaterialOptions();
      this.bindFormListeners();
    }
  }

  ngOnDestroy(): void {
    this.unbindFormListeners();
  }

  patchFormFromRow(row: ObjectSettingsRowLike): void {
    const materialFields = resolveObstacleMaterialFields({
      materialId: row.materialId,
      material: row.materialName ?? row.material,
      materialName: row.materialName ?? row.material,
      materialDecay: row.materialDecay,
    });
    this.selectedMaterialDecay = materialFields.materialDecay;
    this.selectedMaterialName = materialFields.materialName;

    const heightVal = row.height ?? 0.8;
    const patchedAngleY = row.angle ?? 0;
    const baseHeightM = Number((row.metadata as any)?.baseHeightM ?? row.baseHeightM);
    const meshHeight = Number(row.meshHeight);
    const buildingDraftHeight = Number.isFinite(Number(row.height))
      ? Number(row.height)
      : Number.isFinite(baseHeightM)
        ? baseHeightM
        : Number.isFinite(meshHeight)
          ? meshHeight
          : 15;

    this.suppressLiveEmit = true;
    this.form.patchValue(
      {
        startHeight: row.startHeight ?? 0,
        obstacleHeight: this.isBuildingMode ? buildingDraftHeight : heightVal,
        width: row.width ?? 1,
        length: row.length ?? 1,
        angle: patchedAngleY,
        shape: row.shape ?? '',
        color: row.color ?? '#73805c',
        materialId: materialFields.materialId,
      },
      { emitEvent: false }
    );
    this.suppressLiveEmit = false;

    if (this.isBuildingMode) {
      console.log('[BuildingHeight][Init]', {
        rowId: row.id,
        rowHeight: row.height ?? null,
        baseHeightM: Number.isFinite(baseHeightM) ? baseHeightM : null,
        meshHeight: Number.isFinite(meshHeight) ? meshHeight : null,
        draftHeight: buildingDraftHeight,
      });
    }
    console.log('[BuildingConsume][ModalInput]', {
      rowId: row.id,
      rowIsBuildingObstacle: row.isBuildingObstacle === true,
      rowShape: row.shape ?? null,
      isBuildingMode: this.isBuildingMode,
    });
    console.log('[DEBUG][ModalInput]', {
      rowId: row?.id ?? null,
      shape: row?.shape ?? null,
      isBuildingObstacle: row?.isBuildingObstacle === true,
      isBuildingMode: this.isBuildingMode,
    });

    console.log('[ObstacleAngle][ModalInit]', {
      rowId: row.id,
      rowAngle: row.angle ?? 0,
      patchedAngleY,
    });

    console.log('[ObstacleSettings][Patch]', {
      rowHeight: row.height,
      formHeight: this.form.get('obstacleHeight')?.value,
      rowWidth: row.width,
      rowLength: row.length,
      rowAngle: row.angle,
      rowShape: row.shape,
      rowColor: row.color,
    });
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

  private buildPayloadFromForm(): ObjectSettingsConfirmPayload | null {
    if (!this.row) return null;

    const raw = this.form.getRawValue() as {
      startHeight: unknown;
      obstacleHeight: unknown;
      width: unknown;
      length: unknown;
      angle: unknown;
      shape: unknown;
      color: unknown;
      materialId: number | null;
    };

    if (this.isBuildingMode) {
      const inputHeight = Number(raw.obstacleHeight);
      const finalHeight = Number.isFinite(inputHeight) ? inputHeight : Number(this.row.height ?? 15);
      const materialFields = resolveObstacleMaterialFields({
        materialId: raw.materialId ?? this.row.materialId,
        material: this.selectedMaterialName || this.row.materialName || this.row.material,
        materialName: this.selectedMaterialName || this.row.materialName || this.row.material,
        materialDecay: this.selectedMaterialDecay ?? this.row.materialDecay,
      });

      return {
        rowId: this.row.id,
        startHeight: Number(this.row.startHeight ?? 0),
        height: finalHeight,
        width: Number(this.row.width ?? 0),
        length: Number(this.row.length ?? 0),
        angle: Number(this.row.angle ?? 0),
        shape: String(this.row.shape ?? 'building'),
        color: String(this.row.color ?? '#73805c'),
        materialId: materialFields.materialId,
        materialName: materialFields.materialName,
        materialDecay: materialFields.materialDecay,
      };
    }

    const materialFields = resolveObstacleMaterialFields({
      materialId: raw.materialId,
      material: this.selectedMaterialName,
      materialName: this.selectedMaterialName,
      materialDecay: this.selectedMaterialDecay,
    });

    return {
      rowId: this.row.id,
      startHeight: Number(raw.startHeight),
      height: Number(raw.obstacleHeight),
      width: Number(raw.width),
      length: Number(raw.length),
      angle: Number(raw.angle),
      shape: String(raw.shape ?? ''),
      color: String(raw.color ?? '#73805c'),
      materialId: materialFields.materialId,
      materialName: materialFields.materialName,
      materialDecay: materialFields.materialDecay,
    };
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

  private isBuildingObstacle(row: ObjectSettingsRowLike): boolean {
    const meta = (row as any)?.metadata ?? {};
    return (
      row.isBuildingObstacle === true ||
      String(row.shape ?? '').toLowerCase() === 'building' ||
      meta?.osmId != null ||
      meta?.tags?.building != null
    );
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

