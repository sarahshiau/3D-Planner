import { TranslationService } from '../../../services/translation.service';
import { inject, Component, EventEmitter, Input, Output } from '@angular/core';
import { FormBuilder, FormGroup, Validators, AbstractControl, ValidationErrors } from '@angular/forms';
import { AntennaUpsertDraft } from '../../../models/antenna/antenna.draft';
import { AlertService } from 'src/app/services/alert.service';
import { parseAntennaFileMetadata } from '../../../utils/antenna-excel.util';
import { sha256HexFromArrayBuffer } from '../../../utils/sha256.util';

/** NOTE: sha256sum is computed from the uploaded file via WebCrypto and sent to backend */
export interface AntennaAddConfirmPayload {
  draft: AntennaUpsertDraft;
  file: File;
  sha256sum: string;
}

export interface AntennaExcelDetectResult {
  detectedPort: number | null;
  detectedBandStart: number | null;
  detectedBandEnd: number | null;
  portNames: string[];
  source: 'sheetName' | 'cellB2' | 'none';
  sheetNamesSample: string[];
  reason?: string;
}

export interface AntennaAddDraft {
  name: string;
  type: '全向' | '指向';
  network: '5G' | 'Wi-Fi';
  freqStartMHz: string;
  freqEndMHz: string;
  count: number;
  vendor: string;
  model: string;

  // 檔案（先暫存，不上傳）
  patternFileName?: string;
  patternFile?: File | null;
}

@Component({
  selector: 'app-antenna-add-modal',
  templateUrl: './antenna-add-modal.component.html',
  styleUrls: ['./antenna-add-modal.component.scss'],
})
export class AntennaAddModalComponent {
  private readonly language = inject(TranslationService);
  readonly nameMaxLength = 16;
  @Input() zIndexBase = 3020; // 預設比 antenna-manage 再高一層
  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<AntennaAddConfirmPayload>();

  // Step2 才會把這些欄位串起來；Step1 先保留骨架
  draft: AntennaAddDraft = {
    name: '',
    type: '指向',
    network: '5G',
    freqStartMHz: '',
    freqEndMHz: '',
    count: 1,
    vendor: '',
    model: '',
    patternFileName: '',
    patternFile: null,
  };

  // 顯示用：目前選到的檔名
  selectedFileName = '';

  // 暫存：實際 File 物件 (WP5: public for template access)
  public selectedFile: File | null = null;

  // WP7: Cache file buffer and SHA256 to avoid recalc in onConfirm
  private selectedFileBuffer: ArrayBuffer | null = null;
  private selectedFileSha256sum: string | null = null;

  form!: FormGroup;
  submitting = false;

  errors: Record<string, string> = {};


  // WP3+WP4: Excel detection and mismatch tracking
  private __excelDetect: AntennaExcelDetectResult | null = null;

  public fileMismatch: {
    portMismatch: boolean;
    bandMismatch: boolean;
    details?: {
      inputPort: number | null;
      detectedPort: number | null;
      inputBand: [number | null, number | null];
      detectedBand: [number | null, number | null];
    };
  } | null = null;

  public get hasFileMismatch(): boolean {
    return !!this.fileMismatch && (this.fileMismatch.portMismatch || this.fileMismatch.bandMismatch);
  }

  // WP5: File validation state
  public fileValidated: boolean = false;

  // WP6: Touched-based validation
  public touched: Record<string, boolean> = {};
  public submitAttempted: boolean = false;

  get hasErrors(): boolean {
    return !!this.form && this.form.invalid;
  }

  private markExcelFormatInvalid(input?: HTMLInputElement): void {
    this.alertService.error('上傳的檔案內容不正確，請更正後重新上傳');

    this.selectedFile = null;
    this.selectedFileName = '未選擇檔案';
    this.fileValidated = false;
    this.selectedFileBuffer = null;
    this.selectedFileSha256sum = null;
    this.__excelDetect = null;
    this.fileMismatch = null;
    this.draft.patternFileName = '';
    this.draft.patternFile = null;

    if (input) {
      input.value = '';
    }

    if (this.form) {
      this.form.markAsDirty();
      this.form.updateValueAndValidity();
    }
  }

  private importVersion = 0;
  isParsing = false;
  ngOnDestroy(): void { this.importVersion++; }

  async onFileSelected(evt: Event): Promise<void> {
    const version = ++this.importVersion;
    this.isParsing = false;
    this.fileValidated = false;
    this.selectedFileBuffer = null;
    this.selectedFileSha256sum = null;
    const input = evt.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;

    // 只允許 Excel（前端先擋）
    const ok = !!file && /\.(xlsx|xls)$/i.test(file.name);
    if (!ok) {
      this.selectedFile = null;
      this.selectedFileName = '未選擇檔案';
      this.fileValidated = false;
      this.selectedFileBuffer = null;
      this.selectedFileSha256sum = null;
      if (this.form) {
        this.form.markAsDirty();
        this.form.updateValueAndValidity();
      }
      // 清空 input，避免同一檔案重選不觸發 change
      input.value = '';
            return;
    }

    this.selectedFile = file;
    this.selectedFileName = file.name;

    this.draft.patternFileName = this.selectedFileName;
    this.draft.patternFile = this.selectedFile;

    
    this.isParsing = true;
    try {
    // WP7: Cache file buffer and SHA256 to avoid recalc in onConfirm
    try {
      const buffer = await file.arrayBuffer();
      const hash = await this.computeSha256Hex(buffer);
      if (version !== this.importVersion) return;
      this.selectedFileBuffer = buffer;
      this.selectedFileSha256sum = hash;
          } catch (err) {
      if (version !== this.importVersion) return;
      console.error('[AntennaAddModal] failed to cache file buffer/sha256', err);
      this.selectedFileBuffer = null;
      this.selectedFileSha256sum = null;
    }

    // WP2+WP3+WP4+WP5: Parse Excel structure and detect mismatch
    const detect = await this.__dbgParseSelectedExcel(file, this.selectedFileBuffer || undefined);
    if (version !== this.importVersion) return;

    if (
      detect.source === 'none' ||
      detect.detectedPort == null ||
      detect.detectedBandStart == null ||
      detect.detectedBandEnd == null
    ) {
      this.markExcelFormatInvalid(input);
      return;
    }

    this.__excelDetect = detect;
    this.__computeFileMismatch(detect);

    // WP5: Set fileValidated based on mismatch result
    if (this.hasFileMismatch) {
  const before = this.fileMismatch?.details;

  this.__applyAutofixFromDetect(detect);
  this.__computeFileMismatch(detect);

  this.alertService.info(
    '系統已依據檔案內容自動修正埠數與運作頻段。\n\n' +
    (before
      ? this.language.instant('原輸入：埠數={{ports}}，頻段={{low}}~{{high}}\n', { ports: before.inputPort ?? '-', low: before.inputBand?.[0] ?? '-', high: before.inputBand?.[1] ?? '-' })
      : '') +
    this.language.instant('檔案偵測：埠數={{ports}}，頻段={{low}}~{{high}}', { ports: detect.detectedPort ?? '-', low: detect.detectedBandStart ?? '-', high: detect.detectedBandEnd ?? '-' })
    );
  }

    this.fileValidated = !this.hasFileMismatch;

    
    this.syncDraftFromForm();
    this.form.markAsDirty();
    this.form.updateValueAndValidity();
    } finally {
      if (version === this.importVersion) this.isParsing = false;
    }
  }

  onDraftChanged(): void {
    if (!this.form) this.initForm();

    this.form.patchValue(
      {
        name: this.draft.name,
        type: this.draft.type,
        network: this.draft.network,
        freqStartMHz: this.draft.freqStartMHz,
        freqEndMHz: this.draft.freqEndMHz,
        count: this.draft.count,
        vendor: this.draft.vendor,
        model: this.draft.model,
      },
      { emitEvent: false }
    );
    this.form.updateValueAndValidity({ emitEvent: false });

    if (this.__excelDetect) {
      this.__computeFileMismatch(this.__excelDetect);
      this.fileValidated = !this.hasFileMismatch;
    }
  }

  /**
   * WP6: Mark field as touched for validation display
   */
  public markTouched(field: string): void {
    this.touched[field] = true;
  }

  /**
   * WP6: Determine if error should be shown (touched or submitted)
   */
  public showError(field: string, invalid: boolean): boolean {
    return (this.touched[field] || this.submitAttempted) && invalid;
  }

  /**
   * WP2+WP3: Parse Excel file to detect port count and frequency range from sheet names
   * Strategy A: Parse sheet names like "port1_4850" or "port1-4850"
   * Strategy B (fallback): Read cell B2 from each sheet
   */
  private async __dbgParseSelectedExcel(file: File, buf?: ArrayBuffer): Promise<AntennaExcelDetectResult> {
    try {
      const parsed = await parseAntennaFileMetadata(file, buf);
      if (parsed.ok === false) {
        return {
          detectedPort: null,
          detectedBandStart: null,
          detectedBandEnd: null,
          portNames: [],
          source: 'none',
          sheetNamesSample: parsed.sheetNames,
          reason: parsed.reason,
        };
      }

      const { portNames, freqStartMHz, freqEndMHz } = parsed.metadata;
      const result: AntennaExcelDetectResult = {
        detectedPort: portNames.length,
        detectedBandStart: freqStartMHz,
        detectedBandEnd: freqEndMHz,
        portNames,
        source: 'cellB2',
        sheetNamesSample: parsed.sheetNames.slice(0, 10),
      };

            return result;

    } catch (err) {
      console.warn('[AntennaAddModal][WP2] excel parse failed', err);
      return {
        detectedPort: null,
        detectedBandStart: null,
        detectedBandEnd: null,
        portNames: [],
        source: 'none',
        sheetNamesSample: [],
        reason: 'workbook parse failed',
      };
    }
  }

  /**
   * WP3: Compute mismatch between user input and detected Excel data
   */
  private __computeFileMismatch(detect: AntennaExcelDetectResult): void {
    const inputPort = this.__coerceInt(this.form?.get('count')?.value ?? (this.draft as any).count ?? (this.draft as any).port ?? null);
    const inputStart = this.__coerceInt(this.form?.get('freqStartMHz')?.value ?? (this.draft as any).freqStartMHz ?? null);
    const inputEnd = this.__coerceInt(this.form?.get('freqEndMHz')?.value ?? (this.draft as any).freqEndMHz ?? null);

    const detectedPort = detect.detectedPort;
    const detectedStart = detect.detectedBandStart;
    const detectedEnd = detect.detectedBandEnd;

    const portMismatch =
      detectedPort != null && inputPort != null && inputPort !== detectedPort;

    const bandMismatch =
      detectedStart != null && detectedEnd != null &&
      inputStart != null && inputEnd != null &&
      (inputStart !== detectedStart || inputEnd !== detectedEnd);

    this.fileMismatch = {
      portMismatch,
      bandMismatch,
      details: {
        inputPort,
        detectedPort,
        inputBand: [inputStart, inputEnd],
        detectedBand: [detectedStart, detectedEnd],
      }
    };

      }

  /**
   * WP4: Apply auto-fix from detected Excel data to draft
   */
  private __applyAutofixFromDetect(detect: AntennaExcelDetectResult): void {
    if (!this.form) this.initForm();

    this.form.patchValue({
      count: detect.detectedPort ?? this.form.get('count')?.value,
      freqStartMHz: String(detect.detectedBandStart ?? this.form.get('freqStartMHz')?.value ?? ''),
      freqEndMHz: String(detect.detectedBandEnd ?? this.form.get('freqEndMHz')?.value ?? ''),
    }, { emitEvent: true });

    this.form.updateValueAndValidity();
    this.syncDraftFromForm();
  }

  private __coerceInt(v: any): number | null {
    const n = Number(v);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  }

  private async computeSha256Hex(buf: ArrayBuffer): Promise<string> {
    return sha256HexFromArrayBuffer(buf);
  }

  private snapshotDraftFromForm(): AntennaAddDraft {
    const v = this.form.getRawValue();
    return {
      name: String(v.name ?? '').trim(),
      type: String(v.type ?? '指向') as '全向' | '指向',
      network: String(v.network ?? '5G') as '5G' | 'Wi-Fi',
      freqStartMHz: String(v.freqStartMHz ?? ''),
      freqEndMHz: String(v.freqEndMHz ?? ''),
      count: Number(v.count ?? 1),
      vendor: String(v.vendor ?? '').trim(),
      model: String(v.model ?? '').trim(),
      patternFileName: this.selectedFileName || '',
      patternFile: this.selectedFile ?? null,
    };
  }

  private syncDraftFromForm(): void {
    if (!this.form) return;
    this.draft = this.snapshotDraftFromForm();
  }

// 在 confirm 時能把 File 一起帶出去
private buildPayload(): AntennaUpsertDraft {
  const d = this.snapshotDraftFromForm();
  const portNames = this.__excelDetect?.portNames ?? [];

  return {
    antennaName: d.name,
    antennaType: d.type,
    freqStartMHz: Number(d.freqStartMHz || 0),
    freqEndMHz: Number(d.freqEndMHz || 0),
    protocol: d.network,
    ports: portNames.length > 0 ? portNames.length : Number(d.count || 0),
    portNames,
    model: d.model,
    manufacturer: d.vendor,
    property: 'customized',
    sha256sum: undefined,
  };
}

  constructor(private fb: FormBuilder, private alertService: AlertService) {}

  ngOnInit(): void {
    this.initForm();
  }

  private initForm(): void {
    this.form = this.fb.group(
      {
        name: ['', [Validators.required, Validators.maxLength(this.nameMaxLength), Validators.pattern(this.NAME_RE)]],
        type: ['指向', [Validators.required]],
        network: ['5G', [Validators.required]],
        freqStartMHz: ['', [Validators.required, Validators.pattern(/^\d+$/)]],
        freqEndMHz: ['', [Validators.required, Validators.pattern(/^\d+$/)]],
        count: [1, [Validators.required, Validators.min(1), Validators.pattern(/^\d+$/)]],
        vendor: ['', [Validators.required, Validators.maxLength(16), Validators.pattern(this.NAME_RE)]],
        model: ['', [Validators.required, Validators.maxLength(16), Validators.pattern(this.NAME_RE)]],
      },
      { validators: [this.bandRangeValidator] }
    );

    this.syncDraftFromForm();
  }

  private bandRangeValidator(group: AbstractControl): ValidationErrors | null {
    const s = Number(group.get('freqStartMHz')?.value);
    const e = Number(group.get('freqEndMHz')?.value);
    const isPosInt = (n: number) => Number.isInteger(n) && n > 0;
    if (!isPosInt(s) || !isPosInt(e) || e < s) return { bandRange: true };
    return null;
  }

  get f() { return this.form.controls; }

  onBackdropClick(): void {
        // 依你規格：不允許點背景關閉
  }

  onClose(): void {
    this.importVersion++;
        this.close.emit();
  }

  onCancel(): void {
    this.importVersion++;
        this.close.emit();
  }

  async onConfirm(): Promise<void> {
    if (this.isParsing) return;
    const version = this.importVersion;
    console.time('[Add] total');
    
    try {
      console.timeLog('[Add] total', 'step: enter');

      // WP6: Mark submit attempted
      this.submitAttempted = true;
      console.timeLog('[Add] total', 'step: submitAttempted set');

      if (!this.form) {
        this.initForm();
      }
      console.timeLog('[Add] total', 'step: form ensured');

      if (this.form.invalid) {
        this.form.markAllAsTouched();
        console.warn('[AntennaAddModal] form invalid', { errors: this.form.errors, value: this.form.value });
        console.timeLog('[Add] total', 'step: form invalid early-return');
        return;
      }

      // WP5: Check file validation state
      if (!this.fileValidated) {
        this.alertService.info('檔案內容與輸入數值不一致，請先修正後再送出。');
        console.timeLog('[Add] total', 'step: fileValidated false early-return');
        return;
      }

      if (this.hasFileMismatch) {
        this.alertService.info('請先解決檔案與輸入數值不一致的問題。');
        console.timeLog('[Add] total', 'step: fileMismatch true early-return');
        return;
      }

      if (!this.selectedFile) {
        this.form.markAllAsTouched();
        this.alertService.info('新增天線時，必須上傳場型數據檔案!');
        console.timeLog('[Add] total', 'step: no file early-return');
        return;
      }

      this.syncDraftFromForm();
      console.timeLog('[Add] total', 'step: draft snapshot done');

      // WP7: Prefer cached SHA256; fallback to recalc (same as pathloss import flow)
      let sha256sum = this.selectedFileSha256sum;
      if (!sha256sum) {
        try {
          const buf = this.selectedFileBuffer ?? (await this.selectedFile.arrayBuffer());
          this.selectedFileBuffer = buf;
          sha256sum = await this.computeSha256Hex(buf);
          if (version !== this.importVersion) return;
          this.selectedFileSha256sum = sha256sum;
          console.timeLog('[Add] total', 'step: sha256 recalculated on confirm');
        } catch (err) {
          console.error('[AntennaAddModal] failed to compute sha256 on confirm', err);
          this.alertService.error('檔案校驗碼計算失敗，請重新選擇檔案。');
          console.timeLog('[Add] total', 'step: sha256 compute failed early-return');
          return;
        }
      } else {
        console.timeLog('[Add] total', 'step: sha256 from cache');
      }

      const draft = this.buildPayload();
      const file = this.selectedFile;
            this.confirm.emit({ draft, file, sha256sum });
      console.timeLog('[Add] total', 'step: confirm emitted');
    } finally {
      console.timeEnd('[Add] total');
    }
  }

  downloadTemplate(): void {
    // 從 assets 下載，並強制另存檔名
    const url = 'assets/templates/ITRI_antenna_template.xlsx';

    const a = document.createElement('a');
    a.href = url;
    a.download = 'ITRI_antenna_template.xlsx';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();

      }

  private readonly NAME_RE = /^[A-Za-z0-9_]+$/;


}
