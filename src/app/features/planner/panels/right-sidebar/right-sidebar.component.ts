import { TranslateModule } from '@ngx-translate/core';
import { TranslationService } from '../../../../services/translation.service';
import { getStatsChartTextConfig, hasUeStatsData } from '../../result/result-sidebar-charts';
// src/app/features/planner/panels/right-sidebar/right-sidebar.component.ts
import {
  Component,
  ContentChild,
  EventEmitter,
  Input,
  Output,
  computed,
  effect,
  inject,
  signal,
  OnChanges,
  OnInit,
  SimpleChanges,
  TemplateRef,
} from '@angular/core';
import {
  buildResultBsCard,
  buildResultRisCard,
  type BsObjectRowVm,
  type ObjectCardSelectPayload,
  type ObjectInfoItemVm,
  type ObjectPanelCardVm,
  type RisObjectRowVm,
  type TerminalObjectRowVm,
} from 'src/app/features/planner/result/result-sidebar-cards';
import { ResultPanelDataSource } from 'src/app/features/planner/result/result-panel-data-source';
import { ResultStatsChartsComponent } from '../../result/stats-charts/result-stats-charts.component';
import type { RightPanelType } from 'src/app/models/editor-panel.model';

// Import ResultDataService and related types
import { CommonModule } from '@angular/common';
import { MatExpansionModule } from '@angular/material/expansion';
import { NgxEchartsModule } from 'ngx-echarts';
import { ResultDataService } from 'src/app/services/result-data.service';
import { SubfieldRow, SuggestedInstallPick } from 'src/app/models/field-domain.model';
import { type ComputeEngineMode, type ResultProtocolKey } from 'src/app/utils/result-payload.util';
import type { ProjectNetworkType } from 'src/app/utils/default-path-loss-model.util';
import type { CoordInputMode } from 'src/app/components/coord-input/coord-input.component';

type ResultNavId = 'result' | 'analysis' | 'object' | 'setting';
type AnalysisTabId = 'field' | 'bs' | 'ue' | 'stats' | 'observe';

type ObjectPanelSummaryVm = {
  title: string;
  items: ObjectInfoItemVm[];
};

@Component({
  selector: 'app-right-sidebar',
  standalone: true,
  imports: [TranslateModule, CommonModule, MatExpansionModule, NgxEchartsModule, ResultStatsChartsComponent],
  templateUrl: './right-sidebar.component.html',
  styleUrls: ['./right-sidebar.component.scss'],
})
export class RightSidebarComponent implements OnInit, OnChanges {
  private readonly language = inject(TranslationService);
  @Input() editPanelType?: RightPanelType;
  @ContentChild('editPanel') protected editPanel?: TemplateRef<{
    $implicit: Exclude<RightPanelType, null>;
  }>;
  @Input() showCustomZoneAnalysisTab = false;
  @Input() showObserveAnalysisTab = false;
  /** Phase 4-1: store subfields — single source for observation-area cards. */
  @Input() analysisSubfields: SubfieldRow[] = [];
  @Input() executionMode: 'planning' | 'simulation' | null = null;
  @Input() resultProtocol: ResultProtocolKey = '5G';
  private readonly network = signal<ProjectNetworkType | null>(null);
  @Input() set projectNetwork(value: ProjectNetworkType) {
    this.network.set(value);
  }
  @Input() computeEngineMode: ComputeEngineMode = 'pathLoss';
  @Input() rayTracingOutput: Record<string, unknown> | null = null;
  @Input() reportGenerating = false;
  @Input() reportProgressText = '';
  /** 與座標輸入、結果頁 hover 相同：relative 為相對座標；gps 為經緯度，高度為公尺。 */
  @Input() coordInputMode: CoordInputMode = 'relative';
  @Input() gpsOriginLat: number | null = null;
  @Input() gpsOriginLon: number | null = null;
  @Input() gpsOriginAlt = 0;
  /** 結果頁隨機（或日後 API）選定的可放置位置。 */
  @Input()
  set suggestedInstalls(value: SuggestedInstallPick[] | null) {
    this.suggestedInstallsSignal.set(value ?? []);
  }
  /** 編輯時設定的規劃門檻，供結果頁比對實際運算指標。 */
  @Input()
  set planningSnapshot(value: any | null) {
    this.planningSnapshotSignal.set(value ?? null);
  }
  private readonly planningSnapshotSignal = signal<any | null>(null);
  @Output() downloadReport = new EventEmitter<void>();
  @Output() panelChange = new EventEmitter<RightPanelType>();
  // ===== [RESULT:A-FEATURE] save/export triggers =====
  @Output() saveProject = new EventEmitter<void>();
  @Output() exportProject = new EventEmitter<void>();
  @Output() openAnalysis = new EventEmitter<string>();
  @Output() objectCardSelect = new EventEmitter<ObjectCardSelectPayload>();
  @Output() overlayPanelPointerEnter = new EventEmitter<void>();

  private localActive: RightPanelType = null;

  get active(): RightPanelType {
    return this.editPanelType === undefined ? this.localActive : this.editPanelType;
  }
  // ===== [RESULT:A-FEATURE] local success modal (no MatDialog) =====
  showExportSuccess = false;

  buttons = [
    { id: 'file' as RightPanelType, icon: 'assets/icons/file.svg', title: '檔案' },
    { id: 'task' as RightPanelType, icon: 'assets/icons/target.svg', title: '規劃目標' },
    { id: 'field' as RightPanelType, icon: 'assets/icons/building.svg', title: '場域設定' },
  ];

  activeResult = signal<ResultNavId | null>(null);
  private readonly executionModeSignal = signal<'planning' | 'simulation' | null>(null);
  readonly resultProtocolSignal = signal<ResultProtocolKey>('5G');
  readonly computeEngineModeSignal = signal<ComputeEngineMode>('pathLoss');
  readonly rayTracingOutputSignal = signal<Record<string, unknown> | null>(null);
  readonly isRayTracingAnalysis = computed(() => this.computeEngineModeSignal() === 'rayTracing');
  readonly rayCharts = computed(() => this.data.buildRayChannelChartOptions('dark'));
  readonly isSimulationMode = computed(() => this.executionModeSignal() === 'simulation');
  private readonly analysisSubfieldsSignal = signal<SubfieldRow[]>([]);
  activeAnalysisItem = signal<AnalysisTabId>('field');
  statsMetric = signal<'modulation' | 'sinr'>('modulation');

  bsAnalysisRows = [
    {
      siteLabel: '既有基地2',
      ueCount: 11,
      totalDl: '38.48 Mbps',
      totalUl: '11.94 Mbps',
      avgDl: '3.50 Mbps',
      avgUl: '1.09 Mbps',
    },
    {
      siteLabel: '既有基地1',
      ueCount: 63,
      totalDl: '38.67 Mbps',
      totalUl: '12.15 Mbps',
      avgDl: '0.61 Mbps',
      avgUl: '0.19 Mbps',
    },
  ];

  bsAnalysisSummary = {
    siteLabel: '場域總和',
    ueCount: 74,
    totalDl: '77.15 Mbps',
    totalUl: '24.09 Mbps',
    avgDl: '-',
    avgUl: '-',
  };

  ueAnalysisSummary = {
    coverage: '100%',
    signalQuality: '29.14 dB',
    signalStrength: '-78.94 dBm',
  };

  observeAnalysisRows = [
    {
      title: '地圖切面高度 1.05 公尺｜觀測區域 1',
      coverage120: '100%',
      coverage90: '100%',
      coverageSinr: '100%',
      signalQuality: '29.14 dB',
      signalStrength: '-78.94 dBm',
      dlThroughput: '200 Mbps',
      ulThroughput: '150 Mbps',
    },
    {
      title: '地圖切面高度 1.05 公尺｜觀測區域 2',
      coverage120: '100%',
      coverage90: '100%',
      coverageSinr: '100%',
      signalQuality: '29.14 dB',
      signalStrength: '-78.94 dBm',
      dlThroughput: '200 Mbps',
      ulThroughput: '150 Mbps',
    },
    {
      title: '地圖切面高度 1.25 公尺｜觀測區域 1',
      coverage120: '100%',
      coverage90: '100%',
      coverageSinr: '100%',
      signalQuality: '29.14 dB',
      signalStrength: '-78.94 dBm',
      dlThroughput: '200 Mbps',
      ulThroughput: '150 Mbps',
    },
    {
      title: '地圖切面高度 1.25 公尺｜觀測區域 2',
      coverage120: '100%',
      coverage90: '100%',
      coverageSinr: '100%',
      signalQuality: '29.14 dB',
      signalStrength: '-78.94 dBm',
      dlThroughput: '200 Mbps',
      ulThroughput: '150 Mbps',
    },
    {
      title: '地圖切面高度 2 公尺｜觀測區域 1',
      coverage120: '100%',
      coverage90: '100%',
      coverageSinr: '100%',
      signalQuality: '29.14 dB',
      signalStrength: '-78.94 dBm',
      dlThroughput: '200 Mbps',
      ulThroughput: '150 Mbps',
    },
    {
      title: '地圖切面高度 2 公尺｜觀測區域 2',
      coverage120: '100%',
      coverage90: '100%',
      coverageSinr: '100%',
      signalQuality: '29.14 dB',
      signalStrength: '-78.94 dBm',
      dlThroughput: '200 Mbps',
      ulThroughput: '150 Mbps',
    },
  ];

  // Object panel：先分既有／建議，再分基站／RIS
  readonly objectSourceMode = signal<'existing' | 'planned'>('existing');
  activeObjectTab = signal<'bs' | 'ris'>('bs');
  readonly terminalViewMode = signal<'existing' | 'suggest'>('existing');
  private readonly suggestedInstallsSignal = signal<SuggestedInstallPick[]>([]);

  private readonly resultButtonsBase = [
    { id: 'result' as ResultNavId, icon: 'assets/icons/resultbtn.png', title: '規劃結果' },
    { id: 'analysis' as ResultNavId, icon: 'assets/icons/analysisbtn.png', title: '深入分析' },
    { id: 'object' as ResultNavId, icon: 'assets/icons/objectbtn.png', title: '場域物件' },
    { id: 'setting' as ResultNavId, icon: 'assets/icons/settingbtn.png', title: '場域設定' },
  ];

  private readonly hasPlanningResult = computed(
    () => this.executionModeSignal() === 'planning' && !!this.data.objectInput()?.algorithm?.evaluationFunc,
  );

  readonly visibleResultButtons = computed(() => {
    return this.resultButtonsBase
      .filter((btn) => btn.id !== 'result' || this.hasPlanningResult())
      .map((btn) => {
        if (btn.id !== 'analysis') return btn;
        return {
          ...btn,
          title: this.isRayTracingAnalysis() ? '射線分析' : '深入分析',
        };
      });
  });

  readonly data = inject(ResultPanelDataSource).forSelection(
    () => ({
      protocol: this.resultProtocolSignal(),
      network: this.network(),
      executionMode: this.executionModeSignal(),
      analysisSubfields: this.analysisSubfieldsSignal(),
      planningSnapshot: this.planningSnapshotSignal(),
      suggestedInstalls: this.suggestedInstallsSignal(),
      coordInputMode: this.coordInputMode,
      gpsOriginLat: this.gpsOriginLat,
      gpsOriginLon: this.gpsOriginLon,
      gpsOriginAlt: this.gpsOriginAlt,
      rayTracingOutput: this.rayTracingOutputSignal(),
    }),
    undefined,
    this.language.instant,
  );

  readonly statsSource = computed(() => this.data.getActiveStatsSource());
  readonly statsHasUe = computed(() => hasUeStatsData(this.statsSource()));
  readonly fieldStatsText = computed(() =>
    getStatsChartTextConfig(this.statsMetric(), 'field', this.language.instant),
  );
  readonly ueStatsText = computed(() =>
    getStatsChartTextConfig(this.statsMetric(), 'ue', this.language.instant),
  );

  constructor(public readonly resultService: ResultDataService) {
    effect(() => {
      const active = this.activeAnalysisItem();
      const allIds: AnalysisTabId[] = ['field', 'bs', 'ue', 'stats', 'observe'];

      if (!allIds.includes(active)) {
        this.activeAnalysisItem.set('field');
      }
    });

    effect(
      () => {
        if (this.activeResult() === 'result' && !this.hasPlanningResult()) {
          this.activeResult.set(null);
        }
      },
      { allowSignalWrites: true },
    );

    // DEBUG: API_ONLY 資料血統驗證
    effect(() => {});
    effect(() => {});
    effect(() => {});
    effect(() => {});
  }

  ngOnInit(): void {
    this.analysisSubfieldsSignal.set(this.analysisSubfields ?? []);
    this.resultProtocolSignal.set(this.resultProtocol);
    this.computeEngineModeSignal.set(this.computeEngineMode);
    this.rayTracingOutputSignal.set(this.rayTracingOutput);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['executionMode']) {
      this.executionModeSignal.set(this.executionMode);
    }
    if (changes['resultProtocol']) {
      this.resultProtocolSignal.set(this.resultProtocol);
    }
    if (changes['computeEngineMode']) {
      this.computeEngineModeSignal.set(this.computeEngineMode);
    }
    if (changes['rayTracingOutput'] || changes['computeEngineMode']) {
      this.rayTracingOutputSignal.set(this.rayTracingOutput);
    }
    if (changes['analysisSubfields']) {
      this.analysisSubfieldsSignal.set(this.analysisSubfields ?? []);
    }
  }

  onAnalysisItemClick(type: AnalysisTabId) {
    this.activeAnalysisItem.set(type);
  }

  // ===== [RESULT_PANEL][LEGACY_BS_FILTER_STATE] =====
  readonly BS_POWER_THRESHOLD = 20;
  readonly pageSize = 10;
  readonly currentFilter = signal<'all' | 'passed' | 'failed'>('all');
  readonly currentPage = signal<number>(1);

  readonly allFilteredRows = computed(() => {
    return [];
  });

  readonly pagedBsRows = computed(() => {
    const start = (this.currentPage() - 1) * this.pageSize;
    return this.allFilteredRows().slice(start, start + this.pageSize);
  });

  readonly totalPages = computed(() => {
    const total = Math.ceil(this.allFilteredRows().length / this.pageSize);
    return total > 0 ? total : 1;
  });

  get viewMode() {
    return this.resultService.viewMode;
  }

  get result() {
    return this.resultService.result;
  }

  select(id: RightPanelType) {
    const next = this.active === id ? null : id;
    if (this.editPanelType === undefined) this.localActive = next;
    this.panelChange.emit(next);
  }

  selectResult(id: ResultNavId) {
    if (id === 'result' && !this.hasPlanningResult()) {
      return;
    }

    const cur = this.activeResult();
    this.activeResult.set(cur === id ? null : id);
  }

  closeResultPanel(): void {
    this.activeResult.set(null);
  }

  selectedObjectCardKey: string | null = null;

  onObjectCardClick(card: ObjectPanelCardVm): void {
    if (!card.selectPayload) return;

    const key = card.cardKey ?? card.title;

    if (this.selectedObjectCardKey === key) {
      this.selectedObjectCardKey = null;
    } else {
      this.selectedObjectCardKey = key;
    }

    this.objectCardSelect.emit(card.selectPayload);
  }

  setFilter(status: 'all' | 'passed' | 'failed'): void {
    this.currentFilter.set(status);
    this.currentPage.set(1);
  }

  changePage(delta: number): void {
    const next = this.currentPage() + delta;
    if (next >= 1 && next <= this.totalPages()) {
      this.currentPage.set(next);
    }
  }

  getResultPanelTitle(id: ResultNavId): string {
    switch (id) {
      case 'result':
        return '規劃結果';
      case 'analysis':
        return this.isRayTracingAnalysis() ? '射線分析' : '深入分析';
      case 'object':
        return '場域物件';
      case 'setting':
        return '場域設定';
      default:
        return '';
    }
  }

  onDownloadReportClick(): void {
    if (this.reportGenerating) return;
    this.downloadReport.emit();
  }

  // ===== [RESULT:A-FEATURE] Save / Export buttons =====
  onSaveProject(): void {
    this.saveProject.emit();
  }

  onExportProject(): void {
    // 觸發父層執行 Babylon 匯出（RightSidebar 本身拿不到 scene）
    this.exportProject.emit();

    // MVP：顯示匯出成功提示
    this.showExportSuccess = true;
  }

  closeExportSuccess(): void {
    this.showExportSuccess = false;
  }

  readonly activeBsObjectRows = computed<BsObjectRowVm[]>(() => {
    return this.objectSourceMode() === 'planned'
      ? this.data.suggestBsObjectRows()
      : this.data.existingBsObjectRows();
  });

  readonly hasActiveBsObjectRows = computed<boolean>(() => {
    return this.activeBsObjectRows().length > 0;
  });

  readonly bsObjectEmptyText = computed<string>(() => {
    if (this.objectSourceMode() === 'planned') {
      return this.resultProtocolSignal() === 'Wi-Fi' ? '目前沒有建議 AP' : '目前沒有建議規劃基站';
    }
    if (this.resultProtocolSignal() === 'Wi-Fi') {
      return '目前沒有 AP 資料';
    }
    return '目前沒有既有基站資料';
  });

  readonly activeRisObjectRows = computed<RisObjectRowVm[]>(() => {
    return this.objectSourceMode() === 'planned'
      ? this.data.suggestRisObjectRows()
      : this.data.existingRisObjectRows();
  });

  readonly hasActiveRisObjectRows = computed<boolean>(() => {
    return this.activeRisObjectRows().length > 0;
  });

  readonly risObjectEmptyText = computed<string>(() => {
    return this.objectSourceMode() === 'planned' ? '目前沒有建議規劃 RIS' : '目前沒有既有 RIS 資料';
  });

  readonly activeTerminalObjectRows = computed<TerminalObjectRowVm[]>(() => {
    return this.terminalViewMode() === 'suggest'
      ? this.data.suggestTerminalObjectRows()
      : this.data.existingTerminalObjectRows();
  });

  readonly hasActiveTerminalObjectRows = computed<boolean>(() => {
    return this.activeTerminalObjectRows().length > 0;
  });

  readonly terminalObjectEmptyText = computed<string>(() => {
    return this.terminalViewMode() === 'suggest' ? '目前沒有建議規劃終端資料' : '目前沒有既有終端資料';
  });

  readonly hasPerUeTerminalMetrics = computed<boolean>(() => {
    const rows = this.activeTerminalObjectRows();
    return rows.some((row: any) =>
      row?.items?.some((item: any) => item?.value != null && item.value !== '—'),
    );
  });

  // ===== build helpers (no template parsing) =====

  readonly currentObjectSummaryVm = computed<ObjectPanelSummaryVm | null>(() => {
    const tab = this.activeObjectTab();
    if (tab === 'bs') return this.data.bsSummaryVm();
    if (tab === 'ris') return this.data.risSummaryVm();
    return null;
  });

  shouldShowObjectSummaryCard(): boolean {
    const tab = this.activeObjectTab();

    // BS / RIS 的 summary 在結果頁一律隱藏
    if (tab === 'bs' || tab === 'ris') {
      return false;
    }

    return true;
  }

  readonly currentObjectCards = computed<ObjectPanelCardVm[]>(() => {
    if (this.activeObjectTab() === 'bs') {
      return this.activeBsObjectRows().map(buildResultBsCard);
    }

    if (this.activeObjectTab() === 'ris') {
      const rows = this.activeRisObjectRows();
      if (!rows.length) return [];
      return rows.map((row) => buildResultRisCard(row));
    }

    return [];
  });

  readonly currentObjectEmptyText = computed<string>(() => {
    if (this.activeObjectTab() === 'bs') return this.bsObjectEmptyText();
    if (this.activeObjectTab() === 'ris') return this.risObjectEmptyText();
    return '';
  });

  readonly fieldAnalysisEmptyText = '尚無場域分析資料';

  hasUeCoordinate(data: any): boolean {
    if (!data) return false;
    const uc = data.ueCoordinate;
    if (Array.isArray(uc)) return true;
    if (typeof uc === 'string' && uc.trim() !== '') return true;
    return false;
  }
}
