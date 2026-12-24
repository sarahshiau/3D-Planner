import { TranslationService } from '../../../services/translation.service';
import { inject,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
} from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { AuthService } from 'src/app/services/auth.service';
import { positiveResourceId } from 'src/app/utils/resource-catalog.util';
import { environment } from 'src/environments/environment';
import type { IntelligentPanelSettingsConfirmPayload } from 'src/app/features/planner/field/device-settings';

export interface IntelligentPanelSettingsRowLike {
  id: string;
  seq?: number;

  risId?: number | null;
  risID?: number | null;
  profileId?: number | null;
  profileID?: number | null;

  installHorizontalAngle?: number;
  installVerticalAngle?: number;
  insHorizontal?: number;
  insVertical?: number;
  installation?: string;
}

export interface RisSelectOption {
  value: number;
  label: string;
  frequency: number[];
  manufacturer: string;
  material: string;
  elementNumber: number[];
  risEnergy: number;
  risCost: number;
}

export interface RisProfileSelectOption {
  value: number;
  label: string;
  incHorizontal: number[];
  incVertical: number[];
  refHorizontal: number;
  refVertical: number;
  refCoefficient: number;
}

@Component({
  selector: 'app-intelligent-panel-settings-modal',
  host: { class: 'planner-object-settings' },
  templateUrl: './intelligent-panel-settings-modal.component.html',
})
export class IntelligentPanelSettingsModalComponent implements OnChanges {
  private readonly language = inject(TranslationService);
  @Input() visible = false;
  @Input() row: IntelligentPanelSettingsRowLike | null = null;
  @Input() variant: 'full' | 'placeable' = 'full';
  @Input() zIndexBase = 4200;

  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<IntelligentPanelSettingsConfirmPayload>();

  form: FormGroup;

  risOptions: RisSelectOption[] = [];
  profileOptions: RisProfileSelectOption[] = [];
  loadingRisOptions = false;
  loadingProfileOptions = false;
  private profileRequest = 0;
  private readonly verticalRules = [Validators.required, Validators.min(-90), Validators.max(90)];

  selectedRisFrequencyText = '';
  selectedRisManufacturer = '';
  selectedRisMaterial = '';
  selectedRisElementNumberText = '';
  selectedRisEnergy: number | null = null;
  selectedRisCost: number | null = null;

  selectedProfileIncHorizontalText = '';
  selectedProfileIncVerticalText = '';
  selectedProfileRefHorizontal: number | null = null;
  selectedProfileRefVertical: number | null = null;

  constructor(
    private readonly fb: FormBuilder,
    private readonly http: HttpClient,
    private readonly authService: AuthService,
  ) {
    this.form = this.fb.group({
      risId: [null, [Validators.required]],
      profileId: [null, [Validators.required]],
      installHorizontalAngle: [0, [Validators.required]],
      installVerticalAngle: [0, this.verticalRules],
      installation: ['wall'],
    });

    this.form.get('risId')?.valueChanges.subscribe((risId: number | null) => {
      this.applySelectedRis(risId);
      this.form.patchValue(
        { profileId: null },
        { emitEvent: false },
      );
      this.loadProfileOptions(risId);
    });

    this.form.get('installation')?.valueChanges.subscribe(() => this.applyVariantValidators());
    this.form.get('profileId')?.valueChanges.subscribe((profileId: number | null) => {
      this.applySelectedProfile(profileId);
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['variant'] || changes['visible']) {
      this.applyVariantValidators();
    }
    if ((changes['visible'] || changes['row']) && this.visible && this.row) {
      this.patchFormFromRow(this.row);
    }

    if (changes['visible'] && this.visible && this.risOptions.length === 0) {
      this.loadRisOptions();
    }
  }

  get title(): string {
    const seq = this.row?.seq;
    if (this.variant === 'placeable') {
      return seq != null ? this.language.instant('可安裝智慧反射面板位置【No.{{id}}】參數設定', { id: seq }) : '可安裝智慧反射面板位置 參數設定';
    }
    return seq != null ? this.language.instant('智慧反射面板【No.{{id}}】參數設定', { id: seq }) : '智慧反射面板參數設定';
  }

  onBackdropClick(): void {
    this.close.emit();
  }

  onCancel(): void {
    this.close.emit();
  }

  get validProfile(): boolean {
    return !this.loadingProfileOptions && this.profileOptions.some(option =>
      option.value > 0 && option.value === Number(this.form.get('profileId')?.value));
  }

  onConfirm(): void {
    if (!this.row || this.form.invalid || !this.validProfile) {
      this.form.markAllAsTouched();
      return;
    }

    const raw = this.form.getRawValue();

    const payload: IntelligentPanelSettingsConfirmPayload = {
      rowId: this.row.id,
      risId: raw.risId != null ? Number(raw.risId) : null,
      profileId: raw.profileId != null ? Number(raw.profileId) : null,
      installHorizontalAngle: Number(raw.installHorizontalAngle),
      installVerticalAngle: Number(raw.installVerticalAngle),
      installation: raw.installation,
    };

            this.confirm.emit(payload);
  }

  patchFormFromRow(row: IntelligentPanelSettingsRowLike): void {
    this.form.patchValue(
      {
        risId: positiveResourceId(row.risId ?? row.risID),
        profileId: row.profileId ?? row.profileID ?? null,
        installHorizontalAngle: row.installHorizontalAngle ?? row.insHorizontal ?? 0,
        installVerticalAngle: row.installVerticalAngle ?? row.insVertical ?? 0,
        installation: this.toInstallationOption(row.installation, 'wall'),
      },
      { emitEvent: false },
    );

    this.applyVariantValidators();
    this.applySelectedRis(this.form.get('risId')?.value ?? null);
    this.applySelectedProfile(this.form.get('profileId')?.value ?? null);

    const risId = this.form.get('risId')?.value;
    this.loadProfileOptions(risId);
  }

  loadRisOptions(): void {
    this.loadingRisOptions = true;
    const session = this.authService.getSessionInfo();

    this.http
      .get<any[]>(`${environment.apiUrl}/api/getRis/${session}`)
      .subscribe({
        next: (rows) => {
          this.risOptions = (rows ?? []).flatMap(row => {
            const value = positiveResourceId(row?.id);
            if (value === null) {
              console.error('[IntelligentPanelSettingsModal] Ignoring getRis entry without a valid id');
              return [];
            }
            return [{
              value,
              label: row.risName,
              frequency: row.frequency ?? [],
              manufacturer: row.manufacturer ?? row.vendor ?? '',
              material: row.materialName?.trim() || row.material || '',
              elementNumber: row.elementNumber ?? [],
              risEnergy: row.risEnergy ?? null,
              risCost: row.risCost ?? null,
            }];
          });

          this.loadingRisOptions = false;

          const currentRisId = this.form.get('risId')?.value;
          if (currentRisId == null && this.risOptions.length > 0) {
            const first = this.risOptions[0];

            this.form.patchValue(
              { risId: first.value },
              { emitEvent: true },
            );

            return;
          }

          if (currentRisId != null) {
            this.applySelectedRis(currentRisId);
            this.loadProfileOptions(currentRisId);
          }
        },
        error: (err) => {
          console.error('[IntelligentPanelSettingsModal] failed to load RIS options');
          this.loadingRisOptions = false;
        },
      });
  }

  loadProfileOptions(risId: number | null): void {
    const request = ++this.profileRequest;
    this.loadingProfileOptions = false;
    this.profileOptions = [];
    this.clearProfileSelection();
    if (positiveResourceId(risId) === null) return;

    this.loadingProfileOptions = true;
    const session = this.authService.getSessionInfo();

    this.http
      .get<any[]>(`${environment.apiUrl}/api/getRisProfiles/${risId}/${session}`)
      .subscribe({
        next: (rows) => {
          if (request !== this.profileRequest) return;
          this.profileOptions = (rows || []).map((row: any) => ({
            value: Number(row.profileID ?? row.profileId ?? 0),
            label: row.profileName,
            incHorizontal: row.incHorizontal ?? [],
            incVertical: row.incVertical ?? [],
            refHorizontal: row.refHorizontal ?? 0,
            refVertical: row.refVertical ?? 0,
            refCoefficient: row.refCoefficient ?? 0,
          }));

          this.loadingProfileOptions = false;

          const currentProfileId = this.form.get('profileId')?.value;
          if ((currentProfileId == null || (this.variant === 'placeable' && !this.validProfile)) && this.profileOptions.length > 0) {
            const first = this.profileOptions[0];

            this.form.patchValue(
              { profileId: first.value },
              { emitEvent: true },
            );

            return;
          }

          if (currentProfileId != null) {
            this.applySelectedProfile(currentProfileId);
          } else {
            this.clearProfileSelection();
          }
        },
        error: (err) => {
          if (request !== this.profileRequest) return;
          console.error('[IntelligentPanelSettingsModal] failed to load RIS profiles');
          this.loadingProfileOptions = false;
          this.profileOptions = [];
          this.clearProfileSelection();
        },
      });
  }

  applySelectedRis(risId: number | null): void {
    if (risId == null) {
      this.selectedRisFrequencyText = '';
      this.selectedRisManufacturer = '';
      this.selectedRisMaterial = '';
      this.selectedRisElementNumberText = '';
      this.selectedRisEnergy = null;
      this.selectedRisCost = null;
      return;
    }

    const selected = this.risOptions.find((opt) => opt.value === Number(risId));
    if (!selected) {
      return;
    }

    this.selectedRisFrequencyText = this.formatSpecList(selected.frequency, ' ~ ');
    this.selectedRisManufacturer = selected.manufacturer ?? '';
    this.selectedRisMaterial = selected.material ?? '';
    this.selectedRisElementNumberText = this.formatSpecList(selected.elementNumber, ' X ');
    this.selectedRisEnergy = selected.risEnergy ?? null;
    this.selectedRisCost = selected.risCost ?? null;
  }

  applySelectedProfile(profileId: number | null): void {
    if (profileId == null) {
      this.clearProfileSelection();
      return;
    }

    const selected = this.profileOptions.find((opt) => opt.value === Number(profileId));
    if (!selected) {
      return;
    }

    this.selectedProfileIncHorizontalText = (selected.incHorizontal ?? []).join(', ');
    this.selectedProfileIncVerticalText = (selected.incVertical ?? []).join(', ');
    this.selectedProfileRefHorizontal = selected.refHorizontal ?? null;
    this.selectedProfileRefVertical = selected.refVertical ?? null;
  }

  private clearProfileSelection(): void {
    this.selectedProfileIncHorizontalText = '';
    this.selectedProfileIncVerticalText = '';
    this.selectedProfileRefHorizontal = null;
    this.selectedProfileRefVertical = null;
  }

  private applyVariantValidators(): void {
    const profile = this.form.get('profileId');
    const horizontal = this.form.get('installHorizontalAngle');
    const vertical = this.form.get('installVerticalAngle');
    if (this.variant === 'placeable' && this.form.get('installation')?.value !== 'custom') {
      profile?.clearValidators();
      horizontal?.clearValidators();
      vertical?.clearValidators();
    } else {
      profile?.setValidators([Validators.required]);
      horizontal?.setValidators([Validators.required]);
      vertical?.setValidators(this.verticalRules);
    }
    profile?.updateValueAndValidity({ emitEvent: false });
    horizontal?.updateValueAndValidity({ emitEvent: false });
    vertical?.updateValueAndValidity({ emitEvent: false });
  }

  private toInstallationOption(value: unknown, fallback: 'custom' | 'ceiling' | 'wall'): 'custom' | 'ceiling' | 'wall' {
    const raw = String(value ?? '').trim().toLowerCase();
    if (raw === 'ceiling' || raw === '吸頂') return 'ceiling';
    if (raw === 'wall' || raw === 'hanging' || raw === '壁掛') return 'wall';
    if (raw === 'custom' || raw === 'customized' || raw === '自訂') return 'custom';
    return fallback;
  }

  private formatSpecList(values: Array<number | string> | null | undefined, separator: string): string {
    const items = (values ?? []).map((value) => String(value).trim()).filter((value) => value.length > 0);
    if (this.variant === 'placeable' && items.length >= 2) {
      return `${items[0]}${separator}${items[items.length - 1]}`;
    }
    return items.join(', ');
  }
}
