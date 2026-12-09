import { Component, EventEmitter, Input, Output } from '@angular/core';
import { RisProfileXlsxService } from '../../../services/ris-profile-xlsx.service';
import { AlertService } from 'src/app/services/alert.service';
import { RisMaterialOption } from '../../../models/ris.model';
import { sha256HexFromArrayBuffer } from '../../../utils/sha256.util';
import { plannerErrorText } from '../../../utils/planner-error-text';

export interface RisAddDraft {
  name: string;
  type: '主動' | '被動';
  freqStartMHz: string;
  freqEndMHz: string;
  vendor: string;
  materialId: string;

  elemCountX: string;
  elemCountY: string;
  elemSizeX: string;
  elemSizeY: string;

  profileName: string;  // Step2 配置名稱
  incAzRange: string;
  incElRange: string;
  refAz: string;
  refEl: string;
  reflGainDb: string;  // 反射係數大小(dB)

  avgPower: number;
  price: number;

  // 檔案（前端暫存）
  fileName?: string;
  file?: File | null;
}

// 最終送出給 ManageModal 的 payload：同時包含 RIS 與 Profile
export interface RisAddSubmitPayload {
  ris: {
    risName: string;
    type: 'Active' | 'Passive';
    frequency: [number, number];
    materialId: number;
    manufacturer: string;
    elementNumber: [number, number];
    elementSize: [number, number];
    property: 'customized';
    risEnergy: number;
    risCost: number;
  };
  profile: {
    profileName: string;
    incHorizontal: [number, number];
    incVertical: [number, number];
    refHorizontal: number;
    refVertical: number;
    refCoefficient: number;
    file: File;
    sha256sum: string;
  };
}

@Component({
  selector: 'app-ris-add-modal',
  templateUrl: './ris-add-modal.component.html',
  styleUrls: ['./ris-add-modal.component.scss'],
})
export class RisAddModalComponent {
  @Input() zIndexBase = 3020;
  @Input() existingRisNames: string[] = [];
  @Input() materialOptions: RisMaterialOption[] = [];
  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<RisAddSubmitPayload>();

  // 兩步驟：1=表單、2=上傳檔案
  step: 1 | 2 = 1;

  draft: RisAddDraft = {
    name: '',
    type: '主動',
    freqStartMHz: '',
    freqEndMHz: '',
    vendor: '',
    materialId: '',
    elemCountX: '',
    elemCountY: '',
    elemSizeX: '',
    elemSizeY: '',
    avgPower: 0,
    price: 0,
    fileName: '',
    file: null,
    profileName: '',
    incAzRange: '',
    incElRange: '',
    refAz: '',
    refEl: '',
    reflGainDb: '',
  };

  // 顯示用檔名
  selectedFileName = '';
  
  angleHelpOpen = false;

  // 暫存 File 物件（不需要後端）
  private selectedFile: File | null = null;

  private importVersion = 0;
  isParsing = false;

  constructor(private alertService: AlertService, private risProfileXlsx: RisProfileXlsxService) {}

  ngOnDestroy(): void { this.importVersion++; }

  ngOnInit(): void {}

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

  private readonly nameVendorRe = /^[A-Za-z0-9_\-一-龥]+$/;

  private get materialIdWhitelist(): Set<number> {
    return new Set(
      (this.materialOptions ?? [])
        .map((opt) => Number(opt?.id))
        .filter((id) => Number.isFinite(id) && id > 0)
    );
  }

  private toTrimmedString(value: unknown): string {
    return String(value ?? '').trim();
  }

  private isDupName(name: string): boolean {
    const key = name.trim().toLowerCase();
    return (this.existingRisNames || []).some(n => (n || '').trim().toLowerCase() === key);
  }

  private isPosIntStr(s: string): boolean {
    if (!s) return false;
    const n = Number(s);
    return Number.isInteger(n) && n > 0;
  }

  private isNumberUpTo2DecimalsStr(s: string): boolean {
    if (!s) return false;
    return /^(\d+)(\.\d{1,2})?$/.test(s.trim());
  }

  private validateStep1AndAlert(): boolean {
    const name = (this.draft.name || '').trim();
    if (!name) {
      this.alertService.info('請輸入名稱');
      return false;
    }
    if (name.length > 16) {
      this.alertService.info('名稱不可含空白或特殊字元，且須在16字以內!');
      return false;
    }
    if (!this.nameVendorRe.test(name)) {
      this.alertService.info('名稱不可含空白或特殊字元，且須在16字以內!');
      return false;
    }
    if (this.isDupName(name)) {
      this.alertService.info('名稱不可重複，請更換名稱');
      return false;
    }

    const f1 = (this.draft.freqStartMHz || '').trim();
    const f2 = (this.draft.freqEndMHz || '').trim();
    if (!this.isPosIntStr(f1) || !this.isPosIntStr(f2)) {
      this.alertService.info('運作頻段應為正整數，且後面的數字應大於等於前面的數字!');
      return false;
    }
    if (Number(f2) < Number(f1)) {
      this.alertService.info('運作頻段應為正整數，且後面的數字應大於等於前面的數字!');
      return false;
    }

    const vendor = (this.draft.vendor || '').trim();
    if (!vendor || vendor.length > 16 || !this.nameVendorRe.test(vendor)) {
      this.alertService.info('製造商不可含空白或特殊字元，且須在16字以內!');
      return false;
    }

    const materialId = Number(this.toTrimmedString(this.draft.materialId));
    if (!Number.isFinite(materialId) || materialId <= 0) {
      this.alertService.info('請選擇材質');
      return false;
    }
    if (!this.materialIdWhitelist.has(materialId)) {
      this.alertService.info('材質必須從清單選擇');
      return false;
    }
    this.draft.materialId = String(materialId);

    if (!this.isPosIntStr(this.draft.elemCountX) || !this.isPosIntStr(this.draft.elemCountY)) {
      this.alertService.info('元件數量應為正整數');
      return false;
    }

    if (!this.isNumberUpTo2DecimalsStr(this.draft.elemSizeX) || !this.isNumberUpTo2DecimalsStr(this.draft.elemSizeY)) {
      this.alertService.info('元件尺寸最多可輸至小數後二位');
      return false;
    }

    return true;
  }

  goNext(): void {
    if (!this.validateStep1AndAlert()) return;
        this.step = 2;
  }

  goPrev(): void {
        this.step = 1;
  }

  downloadTemplate(): void {
    // 依你需求：assets/templates/ITRI_RIS_Profile_template.xlsx
    const url = 'assets/templates/ITRI_RIS_Profile_template.xlsx';
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ITRI_RIS_Profile_template.xlsx';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();

      }

  private withExcelMime(file: File): File {
    const name = file.name || 'ris-profile.xlsx';
    const lower = name.toLowerCase();
    const type =
      lower.endsWith('.xls') && !lower.endsWith('.xlsx')
        ? 'application/vnd.ms-excel'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (file.type === type) {
      return file;
    }
    return new File([file], name, { type });
  }

  private resetImportState(input?: HTMLInputElement): void {
    this.selectedFile = null;
    this.selectedFileName = '';
    if (input) input.value = '';
    // 清空 Step2 欄位
    this.draft.profileName = '';
    this.draft.incAzRange = '';
    this.draft.incElRange = '';
    this.draft.refAz = '';
    this.draft.refEl = '';
    this.draft.reflGainDb = '';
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
      if (version !== this.importVersion) return;
      const x = Number(this.draft.elemCountX), y = Number(this.draft.elemCountY);
      if ((x > 0 && parsed.columnElement !== x) || (y > 0 && parsed.rowElement !== y)) {
        throw new Error('場型數據與智慧反射面板元件數不符，請重新檢查');
      }
      const meta = parsed.meta;
      Object.assign(this.draft, {
        profileName: meta.profileName,
        incAzRange: meta.phiIncDeg.join(' ~ '), incElRange: meta.thetaIncDeg.join(' ~ '),
        refAz: String(meta.phiRefDeg), refEl: String(meta.thetaRefDeg), reflGainDb: String(meta.refCoefficientDb),
      });
      this.selectedFile = this.withExcelMime(file);
      this.selectedFileName = file.name;
    } catch (error) {
      if (version !== this.importVersion) return;
      this.resetImportState(input);
      this.alertService.error(plannerErrorText(error, '上傳的檔案內容不正確，請更正後重新上傳'));
    } finally {
      if (version === this.importVersion) this.isParsing = false;
    }
  }

  // Helper: 解析範圍字串成 tuple
  private parseRangeToTuple(text: string): [number, number] | null {
    if (!text) return null;
    const match = text.match(/^(-?\d+(\.\d+)?)\s*[~, ]\s*(-?\d+(\.\d+)?)$/);
    if (!match) return null;
    const n1 = Number(match[1]);
    const n2 = Number(match[3]);
    if (!Number.isFinite(n1) || !Number.isFinite(n2)) return null;
    return [n1, n2];
  }

  // Helper: 計算檔案 SHA-256
  async sha256OfFile(file: File): Promise<string> {
    const buf = await file.arrayBuffer();
    return sha256HexFromArrayBuffer(buf);
  }

  async onConfirm(): Promise<void> {
    if (this.step !== 2 || this.isParsing) return;
    const version = this.importVersion;

    if (!this.validateStep1AndAlert()) return;

    if (!this.selectedFile) {
      this.alertService.info('請上傳檔案');
      return;
    }
    if (!/\.(xlsx|xls)$/i.test(this.selectedFile.name)) {
      this.alertService.info('請選擇正確的 Excel 檔案 (.xlsx/.xls)');
      return;
    }
    if (!this.toTrimmedString(this.draft.profileName)) {
      this.alertService.info('請輸入配置名稱');
      return;
    }
    const incHorizontal = this.parseRangeToTuple(this.draft.incAzRange);
    const incVertical = this.parseRangeToTuple(this.draft.incElRange);
    if (!incHorizontal || !incVertical) {
      this.alertService.info('入射角範圍格式不正確，請輸入例如：0 ~ 360');
      return;
    }
    const refHorizontal = Number(this.draft.refAz);
    const refVertical = Number(this.draft.refEl);
    const refCoefficient = Number(this.draft.reflGainDb);
    if ([refHorizontal, refVertical, refCoefficient].some(v => isNaN(v))) {
      this.alertService.info('反射角或反射係數格式不正確');
      return;
    }

    let sha256sum: string;
    try {
      sha256sum = await this.sha256OfFile(this.selectedFile);
      if (version !== this.importVersion) return;
    } catch (err) {
      console.error('[RisAddModal] sha256 compute failed', err);
      this.alertService.error('檔案校驗碼計算失敗，請重新選擇檔案。');
      return;
    }

    const risSubmit = {
      risName: this.toTrimmedString(this.draft.name),
      type: (this.draft.type === '主動' ? 'Active' : 'Passive') as 'Active' | 'Passive',
      frequency: [Number(this.draft.freqStartMHz), Number(this.draft.freqEndMHz)] as [number, number],
      materialId: Number(this.draft.materialId) || 0,
      manufacturer: this.toTrimmedString(this.draft.vendor),
      elementNumber: [Number(this.draft.elemCountX), Number(this.draft.elemCountY)] as [number, number],
      elementSize: [Number(this.draft.elemSizeX), Number(this.draft.elemSizeY)] as [number, number],
      property: 'customized' as const,
      risEnergy: Number(this.draft.avgPower) || 0,
      risCost: Number(this.draft.price) || 0,
    };

    const profileSubmit = {
      profileName: this.toTrimmedString(this.draft.profileName),
      incHorizontal,
      incVertical,
      refHorizontal,
      refVertical,
      refCoefficient,
      file: this.selectedFile,
      sha256sum,
    };

    const payload: RisAddSubmitPayload = {
      ris: risSubmit,
      profile: profileSubmit,
    };

            this.confirm.emit(payload);
  }

  openAngleHelp(): void {
    this.angleHelpOpen = true;
      }

  closeAngleHelp(): void {
    this.angleHelpOpen = false;
      }

  openHelp(_topic?: string): void { this.openAngleHelp(); }

}
