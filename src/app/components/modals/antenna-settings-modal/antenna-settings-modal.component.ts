import { TranslationService } from '../../../services/translation.service';
import { inject, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import { Subscription } from 'rxjs';
import { AntennaService } from '../../../services/antenna.service';
import { isWifiExistingBsProtocol } from '../../../models/existing-bs-defaults.helper';
import { matchesAntennaNetworkKind } from '../../../utils/radio-band-options.util';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import type { ExistingBsFieldRow } from '../../../models/field-domain.model';
import { antennaChoices, type AntennaSettingsConfirmPayload } from 'src/app/features/planner/field/device-settings';

export interface AntennaSettingsRowLike {
  id: string;
  seq?: number;

  addingAntenna?: boolean;
  category?: string;
  protocol?: string;
  objectName?: string;
  antennaId?: number | null;
  modelId?: number;
  antennaInstallation?: 'custom' | 'ceiling' | 'wall';
  installation?: string;
  antennaTheta?: number;
  antennaPhi?: number;
  antennaGain?: number;
  antennaAngleMode?: 'system' | 'custom';
}

@Component({
  selector: 'app-antenna-settings-modal',
  host: { class: 'planner-object-settings' },
  templateUrl: './antenna-settings-modal.component.html',
  styleUrls: ['./antenna-settings-modal.component.scss'],
})
export class AntennaSettingsModalComponent implements OnChanges, OnDestroy {
  private readonly language = inject(TranslationService);
  @Input() visible = false;
  @Input() row: AntennaSettingsRowLike | null = null;
  @Input() variant: 'full' | 'placeable' = 'full';
  /** 一般基站天線序號，標題顯示為 No.{基站}.{天線}。 */
  @Input() antennaNo = 1;
  @Input() zIndexBase = 4100;

  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<AntennaSettingsConfirmPayload>();

  form: FormGroup;
  choices: ReturnType<typeof antennaChoices> = [];
  selectedNumber = 1;
  models: { id: number; name: string }[] = [];
  modelLoadFailed = false;
  private modelRequest?: Subscription;

  get savedModel(): number | null {
    const id = this.form.get('modelId')?.value;
    return id > 0 && !this.models.some(item => item.id === id) ? id : null;
  }

  private loadModels(): void {
    this.models = [];
    this.modelLoadFailed = false;
    const wifi = isWifiExistingBsProtocol(this.row?.protocol);
    this.modelRequest = this.antennaService.getAntennas().subscribe({
      next: rows => {
        this.models = rows
          .filter(item => matchesAntennaNetworkKind(item.name, wifi, item.network))
          .map(item => ({ id: Number(item.id), name: item.name }));
      },
      error: () => { this.modelLoadFailed = true; },
    });
  }

  ngOnDestroy(): void {
    this.modelRequest?.unsubscribe();
  }

  selectAntenna(id: number): void {
    const entry = this.choices.find(item => item.number === id);
    if (!this.row || !entry) return;
    this.selectedNumber = id;
    this.patchFormFromRow({ ...this.row, ...entry });
  }

  readonly installationOptions: Array<{ value: 'custom' | 'ceiling' | 'wall'; label: string }> = [
    { value: 'custom', label: '自訂' },
    { value: 'ceiling', label: '吸頂' },
    { value: 'wall', label: '壁掛' },
  ];

  constructor(private readonly fb: FormBuilder, private readonly antennaService: AntennaService) {
    this.form = this.fb.group({
      modelId: [null],
      installation: ['custom', [Validators.required]],
      angleMode: ['system', [Validators.required]],
      theta: [0, [Validators.required]],
      phi: [0, [Validators.required]],
      gain: [0, [Validators.required]],
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['visible'] && !changes['row'] && !changes['antennaNo']) return;
    this.modelRequest?.unsubscribe();
    if (this.visible && this.row) {
      if (this.variant === 'full') this.loadModels();
      this.choices = this.row.category === 'existingBs' && !this.row.addingAntenna
        ? antennaChoices(this.row as ExistingBsFieldRow) : [];
      this.selectedNumber = this.choices.find(item => item.number === this.antennaNo)?.number
        ?? this.choices[0]?.number ?? this.antennaNo;
      if (this.choices.length) this.selectAntenna(this.selectedNumber);
      else this.patchFormFromRow(this.row);
    }
  }

  get title(): string {
    const seq = this.row?.seq;
    if (this.variant === 'placeable') {
      return seq != null ? this.language.instant('可安裝無線基站位置【No.{{id}}】天線參數設定', { id: seq }) : '可安裝無線基站位置 天線參數設定';
    }
    const device = this.language.instant(isWifiExistingBsProtocol(this.row?.protocol) ? 'AP' : '基站');
    const antenna = this.language.instant(this.row?.objectName === 'das_antenna' ? 'DAS 天線' : '天線');
    const key = this.row?.addingAntenna
      ? '為{{device}} {{station}} 新增{{antenna}} {{number}}'
      : '編輯{{device}} {{station}} 的{{antenna}} {{number}}';
    return this.language.instant(key, { device, station: seq ?? '-', antenna, number: this.selectedNumber });
  }

  onBackdropClick(): void {
    this.close.emit();
  }

  onCancel(): void {
    this.close.emit();
  }

  onConfirm(): void {
    if (this.form.invalid || !this.row) {
      this.form.markAllAsTouched();
      return;
    }

    const raw = this.form.getRawValue();

    const payload: AntennaSettingsConfirmPayload = {
      rowId: this.row.id,
      antennaNo: this.selectedNumber,
      ...(raw.modelId > 0 && { modelId: Number(raw.modelId) }),
      installation: raw.installation,
      angleMode: raw.angleMode === 'custom' ? 'custom' : 'system',
      theta: Number(raw.theta),
      phi: Number(raw.phi),
      gain: Number(raw.gain),
    };

    this.confirm.emit(payload);
  }

  patchFormFromRow(row: AntennaSettingsRowLike): void {
    this.form.patchValue(
      {
        modelId: (row.modelId ?? row.antennaId ?? 0) > 0 ? (row.modelId ?? row.antennaId) : null,
        installation: this.toInstallationOption(row.antennaInstallation ?? row.installation),
        angleMode: row.antennaAngleMode === 'custom' ? 'custom' : 'system',
        theta: row.antennaTheta ?? 0,
        phi: row.antennaPhi ?? 0,
        gain: row.antennaGain ?? 0,
      },
      { emitEvent: false }
    );
  }

  private toInstallationOption(value: unknown): 'custom' | 'ceiling' | 'wall' {
    const raw = String(value ?? '').trim().toLowerCase();
    if (raw === 'ceiling' || raw === '吸頂') return 'ceiling';
    if (raw === 'wall' || raw === 'hanging' || raw === '壁掛') return 'wall';
    return 'custom';
  }
}

