import { TranslationService } from '../../../services/translation.service';
import { inject, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import type { ExistingBsFieldRow } from '../../../models/field-domain.model';
import { antennaChoices, type AntennaSettingsConfirmPayload } from 'src/app/features/planner/field/device-settings';

export interface AntennaSettingsRowLike {
  id: string;
  seq?: number;

  addingAntenna?: boolean;
  category?: string;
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
export class AntennaSettingsModalComponent implements OnChanges {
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

  constructor(private readonly fb: FormBuilder) {
    this.form = this.fb.group({
      installation: ['custom', [Validators.required]],
      angleMode: ['system', [Validators.required]],
      theta: [0, [Validators.required]],
      phi: [0, [Validators.required]],
      gain: [0, [Validators.required]],
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if ((changes['visible'] || changes['row']) && this.visible && this.row) {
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
    const no = this.selectedNumber;
    if (this.row?.addingAntenna) return this.language.instant('新增天線') + ' #' + no;
    return seq != null ? this.language.instant('天線【No.{{station}}.{{antenna}}】參數設定', { station: seq, antenna: no }) : '天線參數設定';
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

