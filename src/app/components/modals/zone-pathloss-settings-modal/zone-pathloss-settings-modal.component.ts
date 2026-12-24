import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
} from '@angular/core';
import { take } from 'rxjs/operators';
import type { ZonePathlossConfirmPayload } from 'src/app/features/planner/field/device-settings';
import {
  PathLossModelService,
  PathlossApiDto,
} from 'src/app/services/pathloss-model.service';

type PathLossModel = Pick<
  PathlossApiDto,
  'id' | 'name' | 'distancePowerLoss' | 'floorPenetrationLoss'
>;

export interface ZonePathlossRowLike {
  id: string;
  seq?: number;
  pathLossModelId?: number | null;
  pathLossModelName?: string;
  pathLossFormula?: string;
}

@Component({
  selector: 'app-zone-pathloss-settings-modal',
  host: { class: 'planner-object-settings' },
  templateUrl: './zone-pathloss-settings-modal.component.html',
  styleUrls: ['./zone-pathloss-settings-modal.component.scss'],
})
export class ZonePathlossSettingsModalComponent implements OnChanges {
  @Input() visible = false;
  @Input() rows: ZonePathlossRowLike[] = [];
  @Input() defaultPathLossModelId: number | null = null;
  @Input() zIndexBase = 4300;

  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<ZonePathlossConfirmPayload[]>();

  models: PathLossModel[] = [];
  selectedModel: PathLossModel | null = null;
  isLoadingModels = false;
  modelLoadError = '';
  formRows: Array<{
    rowId: string;
    seq?: number;
    model: PathLossModel | null;
    modelId: number | null;
    modelName: string;
  }> = [];

  constructor(private readonly pathlossModelService: PathLossModelService) {}

  private getModelById(modelId: number | null): PathLossModel | null {
    if (modelId == null) return null;
    return this.models.find((m) => m.id === modelId) ?? null;
  }

  buildPathLossFormula(model: PathLossModel | null): string {
    if (!model || model.id === -1 || model.name === '#' + model.id) return '—';
    return `L_total = 20 log10 f + ${model.distancePowerLoss} log10 d + (${model.floorPenetrationLoss}) - 28`;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['visible'] && this.visible) {
      const parsedDefaultModelId = Number(this.defaultPathLossModelId);
      const fallbackModelId = Number.isFinite(parsedDefaultModelId)
        ? parsedDefaultModelId
        : null;

      // 先把 rows 複製到表單狀態（modelName/formula 待 API 回傳後依 modelId 回填）
      const rowsToProcess = [...(this.rows ?? [])];
      
      // 若無 rows，建立預留位置行 (placeholder) 以便顯示下拉選單及公式
      if (rowsToProcess.length === 0) {
        rowsToProcess.push({
          id: '__placeholder__',
          seq: 1,
          pathLossModelId: fallbackModelId,
          pathLossModelName: '',
        } as ZonePathlossRowLike);
      }

      this.formRows = rowsToProcess.map((row) => {
        const parsedRowModelId = row.pathLossModelId == null ? NaN : Number(row.pathLossModelId);
        const rowModelId = parsedRowModelId > 0 || parsedRowModelId === -1 ? parsedRowModelId : null;

        return {
          rowId: row.id,
          seq: row.seq,
          model: null,
          modelId: rowModelId ?? fallbackModelId,
          modelName: row.pathLossModelName ?? '',
        };
      });

      this.isLoadingModels = true;
      this.modelLoadError = '';

      this.pathlossModelService
        .getPathLossModels()
        .pipe(take(1))
        .subscribe({
          next: (models) => {
            this.models = (models ?? []).map((m) => ({
              id: Number(m.id ?? 0),
              name: String(m.name ?? ''),
              distancePowerLoss: Number(m.distancePowerLoss ?? 0),
              floorPenetrationLoss: Number(m.floorPenetrationLoss ?? 0),
            }));
            this.isLoadingModels = false;
            this.selectedModel = null;
            // -1 must remain a live reference even if the field model changes.
            this.models = this.models.filter(m => m.id !== -1);
            this.models.push({ id: -1, name: '沿用場域模型', distancePowerLoss: 0, floorPenetrationLoss: 0 });
            this.formRows.forEach((row) => {
              // A model can be absent from the current catalogue. Do not
              // silently replace an explicit historical ID on confirmation.
              if (row.modelId != null && row.modelId > 0 && !this.getModelById(row.modelId)) {
                this.models.push({ id: row.modelId, name: row.modelName || '#' + row.modelId,
                  distancePowerLoss: 0, floorPenetrationLoss: 0 });
              }
              const model = this.getModelById(row.modelId) ?? this.models[0];
              row.model = model;
              row.modelId = model?.id ?? null;
              row.modelName = model?.name ?? '';
            });

            this.selectedModel = this.formRows.find((row) => !!row.model)?.model ?? this.models[0];
          },
          error: (err) => {
            this.isLoadingModels = false;
            this.models = [];
            this.selectedModel = null;
            this.modelLoadError = '載入衰減模型失敗';
            this.formRows.forEach((row) => {
              row.model = null;
            });
            console.error('[ZonePathLossSettingsModal] failed to load models');
          },
        });
    }
  }

  onBackdropClick(): void {
    this.close.emit();
  }

  onCancel(): void {
    this.close.emit();
  }

  onConfirm(): void {
    if (this.isLoadingModels || this.modelLoadError) return;
    const payload: ZonePathlossConfirmPayload[] = this.formRows.map((row) => {
      return {
        rowId: row.rowId,
        pathLossModelId: row.model?.id ?? null,
      };
    });

    this.confirm.emit(payload);
  }

  onModelChange(
    row: {
      rowId: string;
      seq?: number;
      model: PathLossModel | null;
      modelId: number | null;
      modelName: string;
    },
    model: PathLossModel | null,
  ): void {
    row.model = model;
    this.selectedModel = model;
    row.modelId = model?.id ?? null;

    if (!model) {
      row.modelName = '';
      return;
    }

    row.modelName = model.name ?? '';
  }
}

