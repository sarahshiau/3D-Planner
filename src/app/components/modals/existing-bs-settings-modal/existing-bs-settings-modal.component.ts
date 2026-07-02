// [Step3][SettingsModal] Existing BS / Wi-Fi AP Settings Modal
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
} from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { take } from 'rxjs/operators';
import {
  ExistingBsSettingsConfirmPayload,
  readExistingBsSettingsFromRow,
} from 'src/app/models/existing-bs-settings.helper';
import { ExistingBsFieldRow } from 'src/app/models/field-domain.model';
import { isWifiExistingBsProtocol } from 'src/app/models/existing-bs-defaults.helper';
import { AntennaService } from 'src/app/services/antenna.service';
import {
  getWifiChannelOptions,
  resolveWifiFrequency,
  wifiFrequencyToChannel,
} from 'src/app/utils/wifi-channel.util';

export type { ExistingBsSettingsConfirmPayload };

export interface ExistingBsSettingsRowLike extends ExistingBsFieldRow {}

export interface AntennaSelectOption {
  id: number;
  name: string;
  type: string;
  manufacturer: string;
  typeLabel: string;
}

@Component({
  selector: 'app-existing-bs-settings-modal',
  templateUrl: './existing-bs-settings-modal.component.html',
  styleUrls: ['./existing-bs-settings-modal.component.scss'],
})
export class ExistingBsSettingsModalComponent implements OnChanges {
  @Input() visible = false;
  @Input() row: ExistingBsSettingsRowLike | null = null;
  @Input() zIndexBase = 4000;

  @Input() antennaOptions: AntennaSelectOption[] = [];
  @Input() loadingAntennaOptions = false;

  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<ExistingBsSettingsConfirmPayload>();

  form!: FormGroup;
  isWifiMode = false;
  wifiChannelOptions: Array<{ value: number; label: string }> = [];

  readonly subcarrierSpacingOptions = [
    { value: 15, label: '15' },
    { value: 30, label: '30' },
    { value: 60, label: '60' },
  ];

  readonly bandwidthOptions = [
    { value: 5, label: '5' },
    { value: 10, label: '10' },
    { value: 15, label: '15' },
    { value: 20, label: '20' },
    { value: 25, label: '25' },
    { value: 30, label: '30' },
    { value: 40, label: '40' },
    { value: 50, label: '50' },
    { value: 60, label: '60' },
    { value: 70, label: '70' },
    { value: 80, label: '80' },
    { value: 90, label: '90' },
    { value: 100, label: '100' },
  ];

  readonly layerOptions = [
    { value: 1, label: '1' },
    { value: 2, label: '2' },
    { value: 3, label: '3' },
    { value: 4, label: '4' },
    { value: 5, label: '5' },
    { value: 6, label: '6' },
    { value: 7, label: '7' },
    { value: 8, label: '8' },
  ];

  readonly modulationOptions = [
    { value: '64QAM-table', label: '64QAM-table' },
    { value: '256QAM-table', label: '256QAM-table' },
  ];

  readonly wifiProtocolOptions = [
    { value: 'Wi-Fi 4', label: 'Wi-Fi 4' },
    { value: 'Wi-Fi 5', label: 'Wi-Fi 5' },
    { value: 'Wi-Fi 6', label: 'Wi-Fi 6' },
    { value: 'Wi-Fi 6E', label: 'Wi-Fi 6E' },
    { value: 'Wi-Fi 7', label: 'Wi-Fi 7' },
    { value: 'HaLow', label: 'HaLow' },
  ];

  readonly wifiBandwidthOptions = [
    { value: 20, label: '20' },
    { value: 40, label: '40' },
    { value: 80, label: '80' },
    { value: 160, label: '160' },
  ];

  readonly wifiMimoOptions = [
    { value: 1, label: '1' },
    { value: 2, label: '2' },
    { value: 3, label: '3' },
    { value: 4, label: '4' },
    { value: 5, label: '5' },
    { value: 6, label: '6' },
    { value: 7, label: '7' },
    { value: 8, label: '8' },
  ];

  readonly guardIntervalOptions = [
    { value: '400ns', label: '400' },
    { value: '800ns', label: '800' },
    { value: '1600ns', label: '1600' },
    { value: '3200ns', label: '3200' },
  ];

  readonly wifiModulationOptions = [
    { value: 'BPSK', label: 'BPSK' },
    { value: 'QPSK', label: 'QPSK' },
    { value: '16-QAM', label: '16-QAM' },
    { value: '64-QAM', label: '64-QAM' },
    { value: '256-QAM', label: '256-QAM' },
    { value: '1024-QAM', label: '1024-QAM' },
  ];

  readonly bandwidthByScs: Record<number, number[]> = {
    15: [5, 10, 15, 20, 25, 30, 40, 50],
    30: [5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100],
    60: [10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100],
  };

  filteredBandwidthOptions: Array<{ value: number; label: string }> = [];

  constructor(
    private readonly fb: FormBuilder,
    private readonly antennaService: AntennaService
  ) {
    this.form = this.fb.group({
      txPower: [24, [Validators.required, Validators.min(0)]],
      txPowerUnit: ['dBm', [Validators.required]],

      centerFrequency: [3600, [Validators.required, Validators.min(1)]],
      subcarrierSpacing: [30, [Validators.required]],
      bandwidth: [100, [Validators.required]],

      ulLayers: [1, [Validators.required]],
      dlLayers: [1, [Validators.required]],

      ulModulation: ['64QAM-table', [Validators.required]],
      dlModulation: ['256QAM-table', [Validators.required]],

      wifiProtocol: ['Wi-Fi 4', [Validators.required]],
      wifiBandwidth: [20, [Validators.required]],
      wifiChannel: [36, [Validators.required]],
      wifiMimo: [1, [Validators.required]],
      guardInterval: ['800ns', [Validators.required]],
      wifiModulation: ['64-QAM', [Validators.required]],

      noiseFigure: [0, [Validators.required, Validators.min(0)]],

      antennaMode: ['default', [Validators.required]],

      antennaId: [null, [Validators.required]],
      antennaName: [''],
      antennaTypeLabel: [''],
      manufacturer: [''],
    });

    this.form.get('antennaId')?.valueChanges.subscribe((antennaId: number | null) => {
      this.applySelectedAntenna(antennaId);
    });

    this.form.get('subcarrierSpacing')?.valueChanges.subscribe((scs: number | null) => {
      this.updateFilteredBandwidthOptions(scs);
    });

    this.form.get('wifiProtocol')?.valueChanges.subscribe((protocol: string | null) => {
      this.updateWifiChannelOptions(protocol);
    });

    this.updateFilteredBandwidthOptions(this.form.get('subcarrierSpacing')?.value);
    this.updateWifiChannelOptions(this.form.get('wifiProtocol')?.value);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if ((changes['visible'] || changes['row']) && this.visible && this.row) {
      this.isWifiMode = isWifiExistingBsProtocol(this.row.protocol);
      this.patchFormFromRow(this.row);
    }

    if (changes['visible'] && this.visible && this.antennaOptions.length === 0) {
      this.loadAntennaOptions();
    }

    if (changes['antennaOptions'] && this.visible) {
      const antennaId = this.form.get('antennaId')?.value ?? null;
      this.applySelectedAntenna(antennaId);
    }
  }

  get title(): string {
    const seq = this.row?.seq ?? '-';
    return this.isWifiMode ? `AP 【No.${seq}】 參數設定` : `基站【No.${seq}】 參數設定`;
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
    const payload: ExistingBsSettingsConfirmPayload = {
      rowId: this.row.id,
      isWifi: this.isWifiMode,
      txPower: Number(raw.txPower),
      txPowerUnit: raw.txPowerUnit,
      noiseFigure: Number(raw.noiseFigure),
      antennaMode: raw.antennaMode,
      antennaId: raw.antennaId != null ? Number(raw.antennaId) : null,
      antennaName: raw.antennaName ?? '',
      antennaTypeLabel: raw.antennaTypeLabel ?? '',
      manufacturer: raw.manufacturer ?? '',
    };

    if (this.isWifiMode) {
      payload.wifiProtocol = raw.wifiProtocol;
      payload.wifiBandwidth = Number(raw.wifiBandwidth);
      payload.wifiChannel = Number(raw.wifiChannel);
      payload.wifiMimo = Number(raw.wifiMimo);
      payload.guardInterval = raw.guardInterval;
      payload.wifiModulation = raw.wifiModulation;
    } else {
      payload.centerFrequency = Number(raw.centerFrequency);
      payload.subcarrierSpacing = Number(raw.subcarrierSpacing);
      payload.bandwidth = Number(raw.bandwidth);
      payload.ulLayers = Number(raw.ulLayers);
      payload.dlLayers = Number(raw.dlLayers);
      payload.ulModulation = raw.ulModulation;
      payload.dlModulation = raw.dlModulation;
    }

    this.confirm.emit(payload);
  }

  private loadAntennaOptions(): void {
    this.loadingAntennaOptions = true;

    this.antennaService
      .getAntennas()
      .pipe(take(1))
      .subscribe({
        next: (rows) => {
          this.antennaOptions = rows.map((row) => ({
            id: Number(row.id),
            name: row.name,
            type: row.type,
            manufacturer: row.vendor,
            typeLabel: this.mapAntennaTypeLabel(row.type),
          }));

          this.loadingAntennaOptions = false;

          const currentAntennaId = this.form.get('antennaId')?.value;
          if ((currentAntennaId == null || currentAntennaId === '') && this.antennaOptions.length > 0) {
            const first = this.antennaOptions[0];
            this.form.patchValue(
              {
                antennaId: first.id,
                antennaName: first.name,
                antennaTypeLabel: first.typeLabel,
                manufacturer: first.manufacturer,
              },
              { emitEvent: false }
            );
          }
        },
        error: (err) => {
          console.error('[ExistingBsSettings] failed to load antenna options', err);
          this.loadingAntennaOptions = false;
        },
      });
  }

  private mapAntennaTypeLabel(type: string): string {
    const normalized = (type || '').toLowerCase();
    if (normalized === 'omnidirectional') return '全向';
    if (normalized === 'directional') return '指向';
    return type || '-';
  }

  private patchFormFromRow(row: ExistingBsSettingsRowLike): void {
    const values = readExistingBsSettingsFromRow(row);

    this.form.patchValue(
      {
        txPower: values.txPower,
        txPowerUnit: values.txPowerUnit,
        noiseFigure: values.noiseFigure,
        antennaMode: values.antennaMode,
        antennaId: values.antennaId,
        antennaName: values.antennaName,
        antennaTypeLabel: values.antennaTypeLabel,
        manufacturer: values.manufacturer,
        centerFrequency: values.centerFrequency ?? 3600,
        subcarrierSpacing: values.subcarrierSpacing ?? 30,
        bandwidth: values.bandwidth ?? 100,
        ulLayers: values.ulLayers ?? 1,
        dlLayers: values.dlLayers ?? 1,
        ulModulation: values.ulModulation ?? '64QAM-table',
        dlModulation: values.dlModulation ?? '256QAM-table',
        wifiProtocol: values.wifiProtocol ?? 'Wi-Fi 4',
        wifiBandwidth: values.wifiBandwidth ?? 20,
        wifiChannel: values.wifiChannel ?? 36,
        wifiMimo: values.wifiMimo ?? 1,
        guardInterval: values.guardInterval ?? '800ns',
        wifiModulation: values.wifiModulation ?? '64-QAM',
      },
      { emitEvent: false }
    );

    this.updateFilteredBandwidthOptions(this.form.get('subcarrierSpacing')?.value);
    this.updateWifiChannelOptions(this.form.get('wifiProtocol')?.value);

    const currentChannel = Number(this.form.get('wifiChannel')?.value);
    if (
      this.isWifiMode &&
      this.wifiChannelOptions.length > 0 &&
      !this.wifiChannelOptions.some((opt) => opt.value === currentChannel)
    ) {
      const freq = resolveWifiFrequency(currentChannel);
      const fallback = wifiFrequencyToChannel(freq) ?? this.wifiChannelOptions[0].value;
      this.form.patchValue({ wifiChannel: fallback }, { emitEvent: false });
    }

    this.applySelectedAntenna(this.form.get('antennaId')?.value ?? null);

    const antennaId = this.form.get('antennaId')?.value;
    if ((antennaId == null || antennaId === '') && this.antennaOptions.length > 0) {
      const first = this.antennaOptions[0];
      this.form.patchValue(
        {
          antennaId: first.id,
          antennaName: first.name,
          antennaTypeLabel: first.typeLabel,
          manufacturer: first.manufacturer,
        },
        { emitEvent: false }
      );
    }
  }

  private applySelectedAntenna(antennaId: number | null): void {
    if (antennaId == null) {
      this.form.patchValue(
        {
          antennaName: '',
          antennaTypeLabel: '',
          manufacturer: '',
        },
        { emitEvent: false }
      );
      return;
    }

    const selected = this.antennaOptions.find((item) => item.id === Number(antennaId));
    if (!selected) return;

    this.form.patchValue(
      {
        antennaName: selected.name,
        antennaTypeLabel: selected.typeLabel,
        manufacturer: selected.manufacturer,
      },
      { emitEvent: false }
    );
  }

  private updateFilteredBandwidthOptions(scs: number | null | undefined): void {
    const allowed = this.bandwidthByScs[Number(scs)] ?? [];
    this.filteredBandwidthOptions = allowed.map((v) => ({ value: v, label: String(v) }));

    const currentBw = Number(this.form.get('bandwidth')?.value);
    const isValid = allowed.includes(currentBw);

    if (!isValid && allowed.length > 0) {
      this.form.patchValue({ bandwidth: allowed[0] }, { emitEvent: false });
    }
  }

  private updateWifiChannelOptions(protocol: string | null | undefined): void {
    this.wifiChannelOptions = getWifiChannelOptions(protocol ?? undefined);
    const current = Number(this.form.get('wifiChannel')?.value);
    if (
      this.wifiChannelOptions.length > 0 &&
      !this.wifiChannelOptions.some((opt) => opt.value === current)
    ) {
      this.form.patchValue(
        { wifiChannel: this.wifiChannelOptions[0].value },
        { emitEvent: false }
      );
    }
  }
}
