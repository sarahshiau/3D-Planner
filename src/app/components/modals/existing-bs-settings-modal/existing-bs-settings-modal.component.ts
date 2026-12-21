import { TranslationService } from '../../../services/translation.service';
// [Step3][SettingsModal] Existing BS / Wi-Fi AP Settings Modal
import { inject,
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
  resolveAntennaTypeLabel,
} from 'src/app/models/existing-bs-settings.helper';
import { ExistingBsFieldRow } from 'src/app/models/field-domain.model';
import { isWifiExistingBsProtocol } from 'src/app/models/existing-bs-defaults.helper';
import { AntennaService } from 'src/app/services/antenna.service';
import {
  resolveWifiFrequency,
  wifiFrequencyToChannel,
} from 'src/app/utils/wifi-channel.util';
import {
  antennaModeToProperty,
  ensureOptionValue,
  getNrBandFormOptions,
  nrFrequencyRange,
  getWifiBandFormOptions,
  matchesAntennaNetworkKind,
  normalizeFiveGFieldBand,
  normalizeWifiFieldBand,
  type SelectOptionNumber,
  type SelectOptionString,
} from 'src/app/utils/radio-band-options.util';

export type { ExistingBsSettingsConfirmPayload };

export interface ExistingBsSettingsRowLike extends ExistingBsFieldRow {}

export interface AntennaSelectOption {
  id: number;
  name: string;
  type: string;
  manufacturer: string;
  typeLabel: string;
  property?: string;
  network?: string;
}

@Component({
  selector: 'app-existing-bs-settings-modal',
  host: { class: 'planner-object-settings' },
  templateUrl: './existing-bs-settings-modal.component.html',
  styleUrls: ['./existing-bs-settings-modal.component.scss'],
})
export class ExistingBsSettingsModalComponent implements OnChanges {
  private readonly language = inject(TranslationService);
  @Input() visible = false;
  @Input() row: ExistingBsSettingsRowLike | null = null;
  @Input() zIndexBase = 4000;

  /** 場域設定 Wi-Fi 頻段：2.4GHz / 5GHz / 6GHz / 900MHz */
  @Input() wifiBand = '5GHz';
  get activeWifiBand() { return normalizeWifiFieldBand(this.row?.radioConfig?.band || this.wifiBand); }
  get activeBand() { return normalizeFiveGFieldBand(this.row?.radioConfig?.band || this.fiveGBand); }
  get isFdd() { return this.activeBand === 'n1'; }
  get dlRange() { return nrFrequencyRange(this.activeBand); }
  get ulRange() { return nrFrequencyRange(this.activeBand, true); }
  ulBandwidthOptions: SelectOptionNumber[] = [];
  get carrierError(): string {
    if (this.isWifiMode) return '';
    const raw = this.form.getRawValue();
    for (const up of this.isFdd ? [false, true] : [false]) {
      const [min, max] = up ? this.ulRange : this.dlRange;
      const frequency = Number(up ? raw.ulFrequency : raw.centerFrequency);
      const label = this.isFdd ? (up ? '上行' : '下行') : '';
      if (!(frequency >= min && frequency <= max)) return this.activeBand + ' ' + label + '中心頻率須介於 ' + min + '–' + max + ' MHz';
      const options = up ? this.ulBandwidthOptions : this.filteredBandwidthOptions;
      if (!options.some(o => o.value === Number(up ? raw.ulBandwidth : raw.bandwidth))) return label + '請選擇有效的子載波間距與頻寬';
    }
    return '';
  }

  @Input() fiveGBand = 'n78';

  @Input() antennaOptions: AntennaSelectOption[] = [];
  @Input() loadingAntennaOptions = false;

  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<ExistingBsSettingsConfirmPayload>();

  form!: FormGroup;
  isWifiMode = false;

  private allAntennaOptions: AntennaSelectOption[] = [];

  wifiProtocolOptions: SelectOptionString[] = [];
  wifiBandwidthOptions: SelectOptionNumber[] = [];
  wifiChannelOptions: SelectOptionNumber[] = [];
  wifiMimoOptions: SelectOptionNumber[] = [];
  guardIntervalOptions: SelectOptionNumber[] = [];
  wifiModulationOptions: SelectOptionString[] = [];

  subcarrierSpacingOptions: SelectOptionNumber[] = [];
  filteredBandwidthOptions: SelectOptionNumber[] = [];
  layerOptions: SelectOptionNumber[] = [];
  modulationOptions: SelectOptionString[] = [];

  filteredAntennaOptions: AntennaSelectOption[] = [];
  get selectedAntennaName(): string | null {
    const selectedId = this.form.get('antennaId')?.value;
    if (selectedId == null) return null;
    return this.filteredAntennaOptions.find((option) => option.id === Number(selectedId))?.name ?? null;
  }

  constructor(
    private readonly fb: FormBuilder,
    private readonly antennaService: AntennaService
  ) {
    this.form = this.fb.group({
      txPower: [24, [Validators.required, Validators.min(0)]],
      txPowerUnit: ['dBm', [Validators.required]],

      ulFrequency: [1950],
      ulSubcarrierSpacing: [30],
      ulBandwidth: [50],
      centerFrequency: [3600, [Validators.required, Validators.min(1)]],
      subcarrierSpacing: [30, [Validators.required]],
      bandwidth: [50, [Validators.required]],

      ulLayers: [1, [Validators.required]],
      dlLayers: [1, [Validators.required]],

      ulModulation: ['64QAM-table', [Validators.required]],
      dlModulation: ['256QAM-table', [Validators.required]],

      wifiProtocol: ['Wi-Fi 6', [Validators.required]],
      wifiBandwidth: [20, [Validators.required]],
      wifiChannel: [36, [Validators.required]],
      wifiMimo: [1, [Validators.required]],
      guardInterval: [800, [Validators.required]],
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

    this.form.get('antennaMode')?.valueChanges.subscribe(() => {
      this.refreshFilteredAntennaOptions(true);
    });

    for (const key of ['subcarrierSpacing', 'ulSubcarrierSpacing']) {
      this.form.get(key)?.valueChanges.subscribe(() => this.refreshBandDependentOptions(true));
    }
    this.form.get('wifiProtocol')?.valueChanges.subscribe(() => {
      if (!this.isWifiMode) return;
      this.refreshWifiProtocolDependentOptions(true);
    });

    this.refreshBandDependentOptions(false);
  }

  ngOnChanges(changes: SimpleChanges): void {
    const bandInputsChanged = !!(changes['wifiBand'] || changes['fiveGBand']);
    const rowOrVisibleChanged = !!(changes['visible'] || changes['row']);

    if ((rowOrVisibleChanged || bandInputsChanged) && this.visible && this.row) {
      this.isWifiMode = isWifiExistingBsProtocol(this.row.protocol);
      this.patchFormFromRow(this.row);
    } else if (bandInputsChanged && this.visible) {
      this.refreshBandDependentOptions(true);
    }

    if (changes['visible'] && this.visible) {
      // 每次開啟都確保選項就緒；已快取則重套用選中項，避免時序造成類型／製造商空白
      if (this.allAntennaOptions.length === 0) {
        this.loadAntennaOptions();
      } else {
        this.refreshFilteredAntennaOptions(false);
        this.applySelectedAntenna(this.form.get('antennaId')?.value ?? null);
      }
    }

    if (changes['antennaOptions'] && this.visible) {
      if (this.antennaOptions.length > 0) {
        this.allAntennaOptions = [...this.antennaOptions];
      }
      this.restoreAntennaSelection();
      this.applySelectedAntenna(this.form.get('antennaId')?.value ?? null);
    }
  }

  get title(): string {
    const seq = this.row?.seq ?? '-';
    return this.isWifiMode ? this.language.instant('AP 【No.{{id}}】 參數設定', { id: seq }) : this.language.instant('基站【No.{{id}}】 參數設定', { id: seq });
  }

  onBackdropClick(): void {
    this.close.emit();
  }

  onCancel(): void {
    this.close.emit();
  }

  onConfirm(): void {
    if (this.form.invalid || !this.row || this.carrierError) {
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
      wifiBand: this.activeWifiBand,
      fiveGBand: this.activeBand,
    };

    if (this.isWifiMode) {
      payload.wifiProtocol = raw.wifiProtocol;
      payload.wifiBandwidth = Number(raw.wifiBandwidth);
      payload.wifiChannel = Number(raw.wifiChannel);
      payload.wifiMimo = Number(raw.wifiMimo);
      payload.guardInterval = Number(raw.guardInterval);
      payload.wifiModulation = raw.wifiModulation;
    } else {
      if (this.isFdd) {
        payload.ulFrequency = Number(raw.ulFrequency);
        payload.ulSubcarrierSpacing = Number(raw.ulSubcarrierSpacing);
        payload.ulBandwidth = Number(raw.ulBandwidth);
      }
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
    const preferredId = this.form.get('antennaId')?.value ?? null;

    this.antennaService
      .getAntennas()
      .pipe(take(1))
      .subscribe({
        next: (rows) => {
          this.allAntennaOptions = rows.map((row) => ({
            id: Number(row.id),
            name: row.name,
            type: row.type,
            manufacturer: String(row.vendor ?? (row as any).manufacturer ?? ''),
            typeLabel: resolveAntennaTypeLabel(row.type),
            property: row.property,
          network: row.network,
          }));
          this.antennaOptions = this.allAntennaOptions;
          this.loadingAntennaOptions = false;
          // 選項剛到時優先保留表單／row 既有 antennaId；無效才回退第一筆
          this.restoreAntennaSelection();
          const idAfter = this.form.get('antennaId')?.value ?? preferredId;
          this.applySelectedAntenna(idAfter != null ? Number(idAfter) : null);
        },
        error: (err) => {
          console.error('[ExistingBsSettings] failed to load antenna options', err);
          this.loadingAntennaOptions = false;
        },
      });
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
        ulFrequency: values.ulFrequency ?? 1950,
        ulSubcarrierSpacing: values.ulSubcarrierSpacing ?? 30,
        ulBandwidth: values.ulBandwidth ?? 50,
        centerFrequency: values.centerFrequency ?? 3600,
        subcarrierSpacing: values.subcarrierSpacing ?? 30,
        bandwidth: values.bandwidth ?? 50,
        ulLayers: values.ulLayers ?? 1,
        dlLayers: values.dlLayers ?? 1,
        ulModulation: values.ulModulation ?? '64QAM-table',
        dlModulation: values.dlModulation ?? '256QAM-table',
        wifiProtocol: values.wifiProtocol ?? 'Wi-Fi 6',
        wifiBandwidth: values.wifiBandwidth ?? 20,
        wifiChannel: values.wifiChannel ?? 36,
        wifiMimo: values.wifiMimo ?? 1,
        guardInterval: values.guardInterval ?? 800,
        wifiModulation: values.wifiModulation ?? '64-QAM',
      },
      { emitEvent: false }
    );

    this.refreshBandDependentOptions(this.isWifiMode);

    const currentChannel = Number(this.form.get('wifiChannel')?.value);
    if (
      this.isWifiMode &&
      this.wifiChannelOptions.length > 0 &&
      !this.wifiChannelOptions.some((opt) => opt.value === currentChannel)
    ) {
      const freq = resolveWifiFrequency(currentChannel, 5180, this.activeWifiBand);
      const fallback =
        wifiFrequencyToChannel(freq, this.activeWifiBand) ?? this.wifiChannelOptions[0].value;
      this.form.patchValue({ wifiChannel: fallback }, { emitEvent: false });
    }

    this.restoreAntennaSelection();
  }

  private restoreAntennaSelection(): void {
    const id = this.form.get('antennaId')?.value;
    const selected = this.allAntennaOptions.find(option => option.id === id);
    if (selected) {
      const mode = selected.property?.toLowerCase() === 'default' ? 'default' : 'custom';
      this.form.patchValue({ antennaMode: mode }, { emitEvent: false });
    }
    // A saved model can be absent from the current catalog. Only choose a
    // default for a new station, never silently change a restored model.
    this.refreshFilteredAntennaOptions(id == null || !this.row?.restoredAntennas?.length);
  }

  private refreshBandDependentOptions(clampCurrentValues: boolean): void {
    if (this.isWifiMode) {
      const protocol = this.form.get('wifiProtocol')?.value;
      const wifiOpts = getWifiBandFormOptions(this.activeWifiBand, protocol);
      this.wifiProtocolOptions = wifiOpts.protocols;
      this.applyWifiDependentOptionLists(wifiOpts);

      if (clampCurrentValues) {
        this.form.patchValue(
          {
            wifiProtocol: ensureOptionValue(
              this.form.get('wifiProtocol')?.value,
              this.wifiProtocolOptions
            ),
          },
          { emitEvent: false }
        );
        // 協定校正後再依最終協定刷新相依選項
        this.refreshWifiProtocolDependentOptions(true);
      }
      return;
    }

    const nrOpts = getNrBandFormOptions(this.activeBand, Number(this.form.get('subcarrierSpacing')?.value));
    this.ulBandwidthOptions = getNrBandFormOptions(this.activeBand, Number(this.form.get('ulSubcarrierSpacing')?.value)).bandwidths;
    this.subcarrierSpacingOptions = nrOpts.subcarrierSpacings;
    this.filteredBandwidthOptions = nrOpts.bandwidths;
    this.layerOptions = nrOpts.layers;
    this.modulationOptions = nrOpts.modulations;

    if (clampCurrentValues) {
      this.form.patchValue(
        {
          ulBandwidth: ensureOptionValue(Number(this.form.get('ulBandwidth')?.value), this.ulBandwidthOptions),
          subcarrierSpacing: ensureOptionValue(
            Number(this.form.get('subcarrierSpacing')?.value),
            this.subcarrierSpacingOptions
          ),
          bandwidth: ensureOptionValue(
            Number(this.form.get('bandwidth')?.value),
            this.filteredBandwidthOptions
          ),
          ulLayers: ensureOptionValue(
            Number(this.form.get('ulLayers')?.value),
            this.layerOptions
          ),
          dlLayers: ensureOptionValue(
            Number(this.form.get('dlLayers')?.value),
            this.layerOptions
          ),
          ulModulation: ensureOptionValue(
            this.form.get('ulModulation')?.value,
            this.modulationOptions
          ),
          dlModulation: ensureOptionValue(
            this.form.get('dlModulation')?.value,
            this.modulationOptions
          ),
        },
        { emitEvent: false }
      );
    }
  }

  private refreshWifiProtocolDependentOptions(clampCurrentValues: boolean): void {
    const wifiOpts = getWifiBandFormOptions(
      this.activeWifiBand,
      this.form.get('wifiProtocol')?.value
    );
    this.applyWifiDependentOptionLists(wifiOpts);

    if (!clampCurrentValues) return;

    this.form.patchValue(
      {
        wifiBandwidth: ensureOptionValue(
          Number(this.form.get('wifiBandwidth')?.value),
          this.wifiBandwidthOptions
        ),
        wifiChannel: ensureOptionValue(
          Number(this.form.get('wifiChannel')?.value),
          this.wifiChannelOptions
        ),
        wifiMimo: ensureOptionValue(
          Number(this.form.get('wifiMimo')?.value),
          this.wifiMimoOptions
        ),
        guardInterval: ensureOptionValue(
          Number(this.form.get('guardInterval')?.value),
          this.guardIntervalOptions
        ),
        wifiModulation: ensureOptionValue(
          this.form.get('wifiModulation')?.value,
          this.wifiModulationOptions
        ),
      },
      { emitEvent: false }
    );
  }

  private applyWifiDependentOptionLists(
    wifiOpts: ReturnType<typeof getWifiBandFormOptions>
  ): void {
    this.wifiBandwidthOptions = wifiOpts.bandwidths;
    this.wifiChannelOptions = wifiOpts.channels;
    this.wifiMimoOptions = wifiOpts.spatialStreams;
    this.guardIntervalOptions = wifiOpts.guardIntervals;
    this.wifiModulationOptions = wifiOpts.modulations;
  }

  private refreshFilteredAntennaOptions(resetIfInvalid: boolean): void {
    // 選項尚未載入時不要 reset，否則會清掉 row 帶來的類型／製造商
    if (this.allAntennaOptions.length === 0) {
      return;
    }

    const mode = String(this.form.get('antennaMode')?.value ?? 'default');
    const targetProperty = antennaModeToProperty(mode);

    this.filteredAntennaOptions = this.allAntennaOptions.filter((opt) => {
      const property = String(opt.property ?? 'customized').trim().toLowerCase();
      if (property !== targetProperty) return false;
      return matchesAntennaNetworkKind(opt.name, this.isWifiMode, opt.network);
    });

    const currentId = this.form.get('antennaId')?.value;
    const stillValid = this.filteredAntennaOptions.some(
      (opt) => Number(opt.id) === Number(currentId)
    );

    if (stillValid) {
      this.applySelectedAntenna(Number(currentId));
      return;
    }

    if (!resetIfInvalid) {
      this.applySelectedAntenna(currentId ?? null);
      return;
    }

    const first = this.filteredAntennaOptions[0] ?? null;
    if (!first) {
      // 過濾後無選項時保留既有顯示欄位，避免畫面被清空
      return;
    }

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

  private applySelectedAntenna(antennaId: number | null): void {
    if (antennaId == null) {
      return;
    }

    const selected =
      this.filteredAntennaOptions.find((item) => item.id === Number(antennaId)) ??
      this.allAntennaOptions.find((item) => item.id === Number(antennaId));
    if (!selected) return;

    this.form.patchValue(
      {
        antennaName: selected.name,
        antennaTypeLabel: selected.typeLabel || resolveAntennaTypeLabel(selected.type),
        manufacturer: selected.manufacturer,
      },
      { emitEvent: false }
    );
  }
}
