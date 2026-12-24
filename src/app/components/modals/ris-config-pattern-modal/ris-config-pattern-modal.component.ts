import {
  Component,
  EventEmitter,
  Input,
  Output,
  OnDestroy,
  OnChanges,
  SimpleChanges,
  AfterViewInit,
  ViewChild,
  ElementRef,
} from '@angular/core';
import { RisService } from '../../../services/ris.service';
import { RisRawDataApi } from '../../../models/ris.model';
import type { RisPatternViewer } from './ris-pattern-viewer';
import { firstValueFrom } from 'rxjs';

@Component({
  selector: 'app-ris-config-pattern-modal',
  templateUrl: './ris-config-pattern-modal.component.html',
  styleUrls: ['./ris-config-pattern-modal.component.scss'],
})
export class RisConfigPatternModalComponent implements AfterViewInit, OnDestroy, OnChanges {
  @ViewChild('patternCanvas', { static: false }) patternCanvasRef!: ElementRef<HTMLCanvasElement>;

  @Input() visible = false;
  @Input() zIndexBase = 3020;
  @Input() risID = 0;
  @Input() profileID = 0;
  @Input() configName = '';
  @Output() close = new EventEmitter<void>();

  patternTitle = 'RIS 場型';
  rawData: RisRawDataApi | null = null;
  isLoading = false;
  errorMsg: string | null = null;

  private viewer: RisPatternViewer | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private resizeHandler: (() => void) | null = null;
  private loadSeq = 0;
  private viewerReady = false;
  private destroyed = false;

  constructor(private readonly risService: RisService) {}

  ngOnChanges(changes: SimpleChanges): void {
    const idChanged = !!changes['profileID'] || !!changes['risID'];
    const becameVisible = !!changes['visible'] && this.visible;

    if (this.viewerReady && this.visible && (idChanged || becameVisible)) {
      void this.loadAndRender();
    }
  }

  ngAfterViewInit(): void {
    requestAnimationFrame(() => {
      void this.setupViewerAndLoad().catch(error => {
        if (this.destroyed) return;
        this.errorMsg = '無法載入 3D 場型';
        console.error('[RisConfigPatternModal] viewer setup failed', error);
      });
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    ++this.loadSeq;
    try {
      this.resizeObserver?.disconnect();
      this.resizeObserver = null;
    } catch (e) {
      console.error('[RisConfigPatternModal] resizeObserver cleanup error', e);
    }

    if (this.resizeHandler) {
      window.removeEventListener('resize', this.resizeHandler);
      this.resizeHandler = null;
    }

    try {
      this.viewer?.dispose();
      this.viewer = null;
    } catch (e) {
      console.error('[RisConfigPatternModal] viewer cleanup error', e);
    }
  }

  private async setupViewerAndLoad(): Promise<void> {
    if (this.destroyed) return;
    const canvas = this.patternCanvasRef?.nativeElement;
    if (!canvas) {
      console.warn('[RisConfigPatternModal] canvas not found');
      return;
    }

    if (!this.viewer) {
      const { RisPatternViewer } = await import('./ris-pattern-viewer');
      if (this.destroyed) return;
      this.viewer = new RisPatternViewer();
      this.viewer.init(canvas);

      const host = canvas.parentElement ?? canvas;
      this.resizeObserver = new ResizeObserver(() => this.viewer?.resize());
      this.resizeObserver.observe(host);

      this.resizeHandler = () => this.viewer?.resize();
      window.addEventListener('resize', this.resizeHandler);
    }

    this.viewerReady = true;

    if (this.visible) {
      await this.loadAndRender();
    }
  }

  private async loadAndRender(): Promise<void> {
    if (!this.viewer) return;

    const seq = ++this.loadSeq;
    this.rawData = null;
    this.isLoading = false;
    const risID = Number(this.risID);
    const profileID = Number(this.profileID);

    if (!Number.isFinite(risID) || risID <= 0 || !Number.isFinite(profileID) || profileID <= 0) {
      this.errorMsg = '反射面板或配置編號無效。';
      return;
    }

    this.isLoading = true;
    this.errorMsg = null;

    try {
      const raw = await firstValueFrom(this.risService.getRisRawDataOnApi(risID, profileID));
      if (seq !== this.loadSeq) return;

      
      if (!raw.radiationGrid && !raw.radiationRaw?.length && !Object.values(raw.patternRaw ?? {}).some(row => row.length)) {
        throw new Error('Missing RIS pattern');
      }
      this.renderRawData(raw);
      this.rawData = raw;
    } catch (e) {
      console.error('[RisConfigPatternModal] load rawData failed');
      if (seq !== this.loadSeq) return;

      this.errorMsg = '讀取場型失敗，顯示示範圖';
      this.renderRawData(this.buildDummyRawData());
    } finally {
      if (seq === this.loadSeq) {
        this.isLoading = false;
      }
    }
  }

  private renderRawData(raw: RisRawDataApi): void {
    if (!this.viewer) return;

    const source = this.viewer.buildFromRawData(raw);
    this.patternTitle = source === 'grid' ? 'RIS 3D 輻射格點'
      : source === 'cuts' ? 'RIS 3D 近似圖（由水平與垂直切面合成）' : 'RIS 元件矩陣示意圖';

    requestAnimationFrame(() => {
      this.viewer?.resize();
      requestAnimationFrame(() => this.viewer?.resize());
    });
  }

  private buildDummyRawData(): RisRawDataApi {
    const radiationRaw: [number, number, number][] = [];
    for (let deg = 0; deg < 360; deg++) {
      const az = 50 + 45 * Math.pow(Math.cos((deg * Math.PI) / 180), 2);
      const el = deg <= 180 ? 50 + 45 * Math.pow(Math.cos(((deg - 90) * Math.PI) / 180), 2) : 0;
      radiationRaw.push([deg, az, el]);
    }
    return {
      rowElement: 0,
      columnElement: 0,
      patternRaw: {},
      radiationRaw,
    };
  }

  onBackdropClick(): void {}

  onClose(): void {
    this.close.emit();
  }

  onExport(): void {
    if (this.isLoading || this.errorMsg || !this.rawData) return;
    const rows: string[] = ['angle,azimuthCut,elevationCut'];
    for (const sample of this.rawData.radiationRaw ?? []) {
      if (sample.length !== 3 || !sample.every(Number.isFinite)) return;
      rows.push(sample.join(','));
    }
    rows.push('', 'row,column,value');
    for (const [row, values] of Object.entries(this.rawData.patternRaw ?? {})) {
      if (!/^\d+$/.test(row) || !values.every(Number.isFinite)) return;
      values.forEach((value, col) => rows.push([row, col, value].join(',')));
    }
    const csv = rows.join('\r\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${this.configName}_pattern_export.csv`;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
}
