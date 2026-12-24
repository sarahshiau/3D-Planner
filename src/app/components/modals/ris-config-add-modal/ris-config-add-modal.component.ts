import { checkRisDimensions } from '../../../utils/ris-dimensions';
import { sha256HexFromArrayBuffer } from '../../../utils/sha256.util';
import { Component, EventEmitter, Input, Output, OnInit } from '@angular/core';
import { AddRisProfilePayload, RisRawDataApi } from '../../../models/ris.model';
import { AlertService } from 'src/app/services/alert.service';
import { RisProfileXlsxService } from '../../../services/ris-profile-xlsx.service';
import { plannerErrorText } from '../../../utils/planner-error-text';

@Component({
  selector: 'app-ris-config-add-modal',
  templateUrl: './ris-config-add-modal.component.html',
  styleUrls: ['./ris-config-add-modal.component.scss'],
})
export class RisConfigAddModalComponent implements OnInit {
  @Input() zIndexBase = 3030;
  @Input() elementNumber: [number, number] = [0, 0];
  @Input() risID = 0; // RIS ID for profile creation
  @Input() existingProfileNames: string[] = [];

  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<AddRisProfilePayload>();

  isLoading = false;
  errorMsg: string | null = null;

  // Excel parsing state
  pendingRawData: RisRawDataApi | null = null;
  pendingFileName: string | null = null;
  isParsing = false;
  parseError: string | null = null;

  draft: { name: string; incAzRange: string; incElRange: string; refAz: number | null; refEl: number | null; reflGainDb: number | null } = {
    name: '',
    incAzRange: '',
    incElRange: '',
    refAz: null,
    refEl: null,
    reflGainDb: null,
  };

  selectedFileName = '';
  private selectedFile: File | null = null;

  helpOpen = false;
  helpTitle = '';

  constructor(
    private readonly alertService: AlertService,
    private readonly risProfileXlsx: RisProfileXlsxService
  ) {}

  private importVersion = 0;
  ngOnDestroy(): void { this.importVersion++; }

  ngOnInit(): void {
    this.draft = {
      name: '',
      incAzRange: '',
      incElRange: '',
      refAz: null,
      refEl: null,
      reflGainDb: null,
    };

    this.selectedFileName = '';
    this.pendingRawData = null;
    this.pendingFileName = null;
    this.isParsing = false;
    this.parseError = null;
    this.selectedFile = null;
  }

  onBackdropClick(): void {
      }

  onClose(): void {
    this.importVersion++;
        this.close.emit();
  }

  onCancel(): void {
    this.importVersion++;
        this.close.emit();
  }

  openHelp(title: string): void {
    this.helpTitle = title;
    this.helpOpen = true;
      }

  closeHelp(): void {
        this.helpOpen = false;
    this.helpTitle = '';
  }

  private resetImportState(input?: HTMLInputElement): void {
    this.selectedFile = null;
    this.selectedFileName = '';
    this.pendingRawData = null;
    this.pendingFileName = null;
    this.parseError = null;
    if (input) input.value = '';
    this.draft = {
      ...this.draft,
      name: '',
      incAzRange: '',
      incElRange: '',
      refAz: null,
      refEl: null,
      reflGainDb: null,
    };
  }

  /**
   * Calculate SHA-256 hash of a file as hex string.
   */
  private async sha256OfFile(file: File): Promise<string> {
    const buf = await file.arrayBuffer();
    return sha256HexFromArrayBuffer(buf);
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
      }

  async onFileSelected(evt: Event): Promise<void> {
    const version = ++this.importVersion;
    const input = evt.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.resetImportState();
    this.isParsing = false;
    if (!file || !/\.(xlsx|xls)$/i.test(file.name)) {
      this.alertService.info('僅支援 .xlsx/.xls 檔案');
      input.value = '';
      return;
    }
    this.isParsing = true;
    try {
      const parsed = await this.risProfileXlsx.parse(file);
      checkRisDimensions(parsed, this.elementNumber);
      if (version !== this.importVersion) return;
      const meta = parsed.meta;
      this.draft = {
        ...this.draft, name: meta.profileName,
        incAzRange: meta.phiIncDeg.join(' ~ '), incElRange: meta.thetaIncDeg.join(' ~ '),
        refAz: meta.phiRefDeg, refEl: meta.thetaRefDeg, reflGainDb: meta.refCoefficientDb,
      };
      this.selectedFile = file;
      this.selectedFileName = file.name;
      this.pendingFileName = file.name;
      this.pendingRawData = parsed;
    } catch (error) {
      if (version !== this.importVersion) return;
      this.resetImportState(input);
      this.parseError = plannerErrorText(error, 'Excel 解析失敗，請確認檔案格式。');
      this.alertService.error(this.parseError);
    } finally {
      if (version === this.importVersion) this.isParsing = false;
    }
  }

  async onConfirm(): Promise<void> {
    if (this.isParsing) return;
    const version = this.importVersion;
    // Validate name
    const name = (this.draft.name ?? '').trim();
    if (!name) {
      this.alertService.info('請輸入配置名稱');
      return;
    }

    // Check for duplicates
    const exists = (this.existingProfileNames ?? []).some(n => n.trim() === name);
    if (exists) {
      this.alertService.error('新增失敗：配置名稱重複');
      return;
    }

    if (!this.selectedFile) {
      this.alertService.error('新增失敗：請選擇 Excel 檔');
      return;
    }

    // Parse range strings like "0 ~ 360" to [0, 360]
    const parseRange = (rangeStr: string): [number, number] => {
      const parts = rangeStr.split('~').map(s => Number(s.trim()));
      return [parts[0] || 0, parts[1] || 0];
    };

    const incHorizontal = parseRange(this.draft.incAzRange);
    const incVertical = parseRange(this.draft.incElRange);

    const sha256sum = await this.sha256OfFile(this.selectedFile);
    if (version !== this.importVersion) return;

    const payload = {
      profileName: name,
      incHorizontal,
      incVertical,
      refHorizontal: Number(this.draft.refAz),
      refVertical: Number(this.draft.refEl),
      refCoefficient: Number(this.draft.reflGainDb),
      file: this.selectedFile,
      sha256sum,
    };

        this.confirm.emit(payload);
  }
}
