import { planningWidths } from '../../../../utils/radio-band-options.util';
import {
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  Output,
  OnInit,
  OnChanges,
  SimpleChanges,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import {
  AreaPlanningGoalListDialogComponent,
  AreaPlanningGoalListResult,
} from 'src/app/components/modals/area-planning-goal-list-dialog/area-planning-goal-list-dialog.component';
import { ObserveAreaGoalRow } from 'src/app/components/modals/observe-area-goal-dialog/observe-area-goal-dialog.component';
import { OverallAreaPlanningDialogComponent } from 'src/app/components/modals/overall-area-planning-dialog/overall-area-planning-dialog.component';
import {
  OverallQualityRow,
  OverallQualityTargetDialogComponent,
} from 'src/app/components/modals/overall-quality-target-dialog/overall-quality-target-dialog.component';
import {
  OverallStrengthRow,
  OverallStrengthTargetDialogComponent,
} from 'src/app/components/modals/overall-strength-target-dialog/overall-strength-target-dialog.component';
import {
  OverallThroughputRow,
  OverallThroughputTargetDialogComponent,
} from 'src/app/components/modals/overall-throughput-target-dialog/overall-throughput-target-dialog.component';
import {
  UeDelayTargetDialogComponent,
  UeDelayTargetResult,
} from 'src/app/components/modals/ue-delay-target-dialog/ue-delay-target-dialog.component';
import { AlertService } from 'src/app/services/alert.service';
import { buildPlanningPowerSetting, planningPowerRangeError } from 'src/app/builders/planning-algorithm';
import { FieldDomainStoreService } from 'src/app/services/field-domain-store.service';
import type {
  GoalMode,
  PlanningModeCommittedEvent,
  PlanningModeType,
} from 'src/app/features/planner/editing/editor-events';

import {
  defaultWholeObjectives,
  defaultUeObjectives,
  defaultTddConfig,
  defaultFddConfig,
  type ObjectiveTargetState,
  type WholeObjectivesState,
  type UeObjectivesState,
} from 'src/app/models/planning-settings';

@Component({
  selector: 'app-edit-task-panel',
  templateUrl: './edit-task-panel.component.html',
  styleUrls: ['./edit-task-panel.component.scss'],
})
export class EditTaskPanelComponent implements OnInit, OnChanges {
  private readonly panelLifetime = new AbortController();
  /* -------------------- 規劃目標（task panel） -------------------- */
  constructor(
    private dialog: MatDialog,
    private alertService: AlertService,
    private fieldDomainStore: FieldDomainStoreService,
    destroyRef: DestroyRef,
  ) {
    this.lastCommittedPlanningMode = this.selectedPlanningMode;
    destroyRef.onDestroy(() => this.panelLifetime.abort());
  }

  @Input() initialPlanningSnapshot: Record<string, unknown> | null = null;
  @Input() planningAvailable = true;
  @Input() goalMode: GoalMode = 'simulation';
  @Input() catalogAntennas?: { value: string; label: string }[];
  @Output() planningModeCommitted = new EventEmitter<PlanningModeCommittedEvent>();
  @Output() planningSnapshotChange = new EventEmitter<Record<string, unknown>>();

  planningModes: { id: PlanningModeType; label: string }[] = [
    { id: 'current', label: '進行現有場域訊號模擬' },
    { id: 'whole', label: '以整體場域為主進行規劃' },
    { id: 'ue', label: '以行動終端為主進行規劃' },
    { id: 'area', label: '以觀測區域為主進行規劃' },
  ];

  selectedPlanningMode: PlanningModeType = this.planningModes[0].id;
  private lastCommittedPlanningMode: PlanningModeType = 'current';
  activeConfigTab: 'planning' | 'radio' = 'planning';

  maxUePerTx: number = 75;

  wholeAreaSettings = {
    cov: { enabled: true },
    qos: { enabled: false },
    power: { enabled: false },
    throughput: { enabled: false },
    txCountMode: 'manual' as 'auto' | 'manual',
    txCountManual: 0,
    risCountMode: 'manual' as 'auto' | 'manual',
    risCountManual: 0,
  };

  wholeObjectives = defaultWholeObjectives();

  ueObjectives = defaultUeObjectives();

  areaObjectives = defaultWholeObjectives();

  observeAreaPlans: Record<string, ObserveAreaGoalRow[]> = {};

  openFieldSections = {
    target: true,
  };

  toggleFieldSection(section: keyof typeof this.openFieldSections) {
    this.openFieldSections[section] = !this.openFieldSections[section];
  }

  get planningContextTitle(): string {
    switch (this.selectedPlanningMode) {
      case 'whole':
        return '以整體場域為主的詳細設定';
      case 'ue':
        return '以行動終端為主的詳細設定';
      case 'area':
        return '以觀測區域為主的詳細設定';
      default:
        return '';
    }
  }

  get currentObjectives(): WholeObjectivesState | UeObjectivesState {
    if (this.selectedPlanningMode === 'ue') {
      return this.ueObjectives;
    }

    if (this.selectedPlanningMode === 'area') {
      return this.areaObjectives;
    }

    return this.wholeObjectives;
  }

  getPlanningPayloadSnapshot() {
    return {
      selectedPlanningMode: this.selectedPlanningMode,
      maxUePerTx: this.maxUePerTx,
      txCountMode: this.wholeAreaSettings.txCountMode,
      txCountManual: this.wholeAreaSettings.txCountManual,
      risCountMode: this.wholeAreaSettings.risCountMode,
      risCountManual: this.wholeAreaSettings.risCountManual,
      wholeObjectives: structuredClone(this.wholeObjectives),
      ueObjectives: structuredClone(this.ueObjectives),
      areaObjectives: structuredClone(this.areaObjectives),
      observeAreaPlans: structuredClone(this.observeAreaPlans),
      duplexMode: this.tddConfig.duplexMode,
      tddConfig: structuredClone(this.tddConfig),
      fddConfig: { ...this.fddConfig },
    };
  }

  private emitPlanningSnapshot(): void {
    const snapshot = this.getPlanningPayloadSnapshot();
    this.planningSnapshotChange.emit(snapshot);
  }

  private emitSnapshotAfterInputCheck(): void {
    // The parent also binds this snapshot to the result sidebar in the current check.
    queueMicrotask(() => {
      if (!this.panelLifetime.signal.aborted) this.emitPlanningSnapshot();
    });
  }

  private restoreFromSnapshot(snapshot: any | null | undefined): void {
    if (!snapshot || typeof snapshot !== 'object') return;

    const clone = JSON.parse(JSON.stringify(snapshot));

    if (clone.selectedPlanningMode) {
      this.selectedPlanningMode = clone.selectedPlanningMode;
      this.lastCommittedPlanningMode = clone.selectedPlanningMode;
    }

    if (clone.maxUePerTx != null) {
      this.maxUePerTx = Number(clone.maxUePerTx);
    }

    this.wholeAreaSettings = {
      ...this.wholeAreaSettings,
      txCountMode: clone.txCountMode ?? this.wholeAreaSettings.txCountMode,
      txCountManual: clone.txCountManual ?? this.wholeAreaSettings.txCountManual,
      risCountMode: clone.risCountMode ?? this.wholeAreaSettings.risCountMode,
      risCountManual: clone.risCountManual ?? this.wholeAreaSettings.risCountManual,
    };

    if (clone.wholeObjectives) {
      this.wholeObjectives = {
        ...this.wholeObjectives,
        ...clone.wholeObjectives,
      };
    }

    if (clone.ueObjectives) {
      this.ueObjectives = {
        ...this.ueObjectives,
        ...clone.ueObjectives,
        delay: {
          ...this.ueObjectives.delay,
          ...(clone.ueObjectives.delay ?? {}),
        },
      };
    }

    if (clone.areaObjectives) {
      this.areaObjectives = {
        ...this.areaObjectives,
        ...clone.areaObjectives,
      };
    }

    if (clone.observeAreaPlans && typeof clone.observeAreaPlans === 'object') {
      this.observeAreaPlans = clone.observeAreaPlans;
      if (this.selectedPlanningMode === 'area') this.syncAreaObjectivesFromPlans();
    }

    if (clone.tddConfig) {
      this.tddConfig = {
        ...this.tddConfig,
        ...clone.tddConfig,
      };
    }

    if (clone.fddConfig) {
      this.fddConfig = {
        ...this.fddConfig,
        ...clone.fddConfig,
      };
    }

    if (clone.duplexMode) {
      this.tddConfig.duplexMode = clone.duplexMode;
    }

    if (this.selectedPlanningMode !== 'current' && !this.activeConfigTab) {
      this.activeConfigTab = 'planning';
    }

    // restore 後，重新同步 SCS 對應的頻寬候選
    this.onDuplexModeChange(this.tddConfig.duplexMode);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['initialPlanningSnapshot'] && this.initialPlanningSnapshot) {
      this.restoreFromSnapshot(this.initialPlanningSnapshot);
    }
    if (
      this.catalogAntennas &&
      changes['catalogAntennas'] &&
      !this.catalogAntennas.some((a) => a.value === this.tddConfig.antenna)
    ) {
      this.tddConfig.antenna = this.catalogAntennas[0]?.value ?? '';
      if (!changes['catalogAntennas'].firstChange) this.emitSnapshotAfterInputCheck();
    }
  }

  private toGoalMode(mode: PlanningModeType): GoalMode {
    return mode === 'current' ? 'simulation' : 'planning';
  }

  onPlanningModeChange(mode: PlanningModeType) {
    const prev = this.lastCommittedPlanningMode;
    const fromGoalMode = this.toGoalMode(prev);
    const toGoalMode = this.toGoalMode(mode);

    if (fromGoalMode === 'planning' && toGoalMode === 'simulation') {
      const signal = this.panelLifetime.signal;
      this.alertService
        .question(
          '這個目標設定的改變，會刪除掉場域上所有的可安裝無線基站及可安裝智慧反射面板位置!是否繼續執行?',
          signal,
        )
        .subscribe((ok) => {
          if (signal.aborted) return;
          if (!ok) {
            this.selectedPlanningMode = prev;
            return;
          }
          this.selectedPlanningMode = mode;
          this.lastCommittedPlanningMode = mode;

          if (mode !== 'current') {
            this.activeConfigTab = 'planning';
          }

          this.planningModeCommitted.emit({
            fromPlanningMode: prev,
            toPlanningMode: mode,
            fromGoalMode,
            toGoalMode,
          });
          this.emitPlanningSnapshot();
        });
      return;
    }

    this.selectedPlanningMode = mode;
    this.lastCommittedPlanningMode = mode;

    if (mode !== 'current') {
      this.activeConfigTab = 'planning';
    }

    this.planningModeCommitted.emit({
      fromPlanningMode: prev,
      toPlanningMode: mode,
      fromGoalMode,
      toGoalMode,
    });
    this.emitPlanningSnapshot();
  }

  setTxCountMode(mode: 'auto' | 'manual') {
    this.wholeAreaSettings.txCountMode = mode;
    this.emitPlanningSnapshot();
  }

  setRisCountMode(mode: 'auto' | 'manual') {
    this.wholeAreaSettings.risCountMode = mode;
    this.emitPlanningSnapshot();
  }

  onPlanningFieldChanged(): void {
    this.emitPlanningSnapshot();
  }

  get powerRangeError(): string | null {
    return this.goalMode === 'planning'
      ? planningPowerRangeError(buildPlanningPowerSetting(this.tddConfig))
      : null;
  }

  /* -------------------- 5G TDD 基站參數設定 -------------------- */

  tddConfig = defaultTddConfig();

  fddConfig = defaultFddConfig();

  antennaOptions = [
    { value: 'ITRI_omni_FR1', label: '工研院 FR1 全向天線' },
    { value: 'ITRI_omni_FR2', label: '工研院 FR2 全向天線' },
    { value: 'ITRI_panel', label: '工研院面板天線' },
  ];

  get selectedAntennaName(): string | undefined {
    return (this.catalogAntennas ?? this.antennaOptions).find(
      (option) => option.value === this.tddConfig.antenna,
    )?.label;
  }

  scsKHzOptions: number[] = [];
  ulScsKHzOptions: number[] = [];
  dlScsKHzOptions: number[] = [];

  bandwidthMHzOptionsFiltered: number[] = [];
  ulBandwidthMHzOptionsFiltered: number[] = [];
  dlBandwidthMHzOptionsFiltered: number[] = [];

  // bandwidthMHzOptions = [10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100];

  ulDlRatioOptions = [
    { value: 'D:U=7:3', label: 'DDDDDDSUUU(D:U=7:3)' },
    { value: 'D:U=6:4', label: 'DDDDSUUUU(D:U=6:4)' },
  ];

  layerOptions = [1, 2, 3, 4, 5, 6, 7, 8];

  mcsTableOptions = [
    { value: '64QAM-table', label: '64QAM-table' },
    { value: '256QAM-table', label: '256QAM-table' },
    { value: '64QAM-table-lowSE', label: '64QAM-table-lowSE' },
  ];

  ngOnInit(): void {
    if (
      !this.initialPlanningSnapshot &&
      this.goalMode === 'planning' &&
      this.selectedPlanningMode === 'current'
    ) {
      this.selectedPlanningMode = 'whole';
      this.lastCommittedPlanningMode = 'whole';
      this.activeConfigTab = 'planning';
    }
    this.onDuplexModeChange(this.tddConfig.duplexMode);
    this.emitSnapshotAfterInputCheck();
  }

  onDuplexModeChange(mode: 'TDD' | 'FDD'): void {
    if (mode === 'TDD') {
      this.refreshCarrier('tdd');
      if (this.tddConfig.uplink) this.refreshCarrier('ul');
    } else {
      this.refreshCarrier('ul');
      this.refreshCarrier('dl');
    }
  }

  get independentUplink() {
    return this.tddConfig.duplexMode === 'TDD' ? this.tddConfig.uplink : this.fddConfig;
  }

  refreshCarrier(direction: 'tdd' | 'ul' | 'dl'): void {
    const tdd = this.tddConfig;
    const fdd = this.fddConfig;
    const ul = this.independentUplink ?? fdd;
    const freq =
      direction === 'tdd' ? tdd.centerFreqMHz : direction === 'ul' ? ul.ulCenterFreqMHz : fdd.dlCenterFreqMHz;
    const table = planningWidths(Number(freq));
    const spacings = Object.keys(table).map(Number);
    const current = Number(
      direction === 'tdd' ? tdd.scsKHz : direction === 'ul' ? ul.ulScsKHz : fdd.dlScsKHz,
    );
    const scs = spacings.includes(current) ? current : (spacings[0] ?? current);
    const options = table[scs] ?? [];
    const bw = Number(
      direction === 'tdd' ? tdd.bandwidthMHz : direction === 'ul' ? ul.ulBandwidthMHz : fdd.dlBandwidthMHz,
    );
    const width = options.includes(bw) ? bw : (options[0] ?? bw);
    if (direction === 'tdd') {
      this.scsKHzOptions = spacings;
      this.bandwidthMHzOptionsFiltered = options;
      tdd.scsKHz = scs;
      tdd.bandwidthMHz = width;
    } else {
      this[`${direction}ScsKHzOptions`] = spacings;
      this[`${direction}BandwidthMHzOptionsFiltered`] = options;
      if (direction === 'ul') {
        ul.ulScsKHz = scs;
        ul.ulBandwidthMHz = width;
      } else {
        fdd.dlScsKHz = scs;
        fdd.dlBandwidthMHz = width;
      }
    }
  }

  openOverallAreaPlanningDialog(): void {
    this.openCoverageDialog(this.wholeObjectives.coverage, '整體場域訊號覆蓋目標函數設定');
  }

  openUeCoverageDialog(): void {
    this.openCoverageDialog(this.ueObjectives.coverage, '行動終端訊號覆蓋目標函數設定');
  }

  openUeDelayDialog(): void {
    const ref = this.dialog.open(
      UeDelayTargetDialogComponent,
      this.dialogConfig('560px', {
        countPct: Number(((Number(this.ueObjectives.delay.ratio) || 0) * 100).toPrecision(15)),
        delayMs: Number(this.ueObjectives.delay.threshold ?? 5),
      }),
    );

    ref.afterClosed().subscribe((result: UeDelayTargetResult | null) => {
      if (!result) return;
      this.ueObjectives.delay.ratio = Number(result.countPct) / 100;
      this.ueObjectives.delay.threshold = Number(result.delayMs);
      this.emitPlanningSnapshot();
    });
  }

  openOverallQualityDialog(): void {
    this.openQualityDialog(this.wholeObjectives.sinr, '整體場域訊號品質目標函數設定');
  }

  openOverallStrengthDialog(): void {
    this.openStrengthDialog(this.wholeObjectives.rsrp, '整體場域訊號強度目標函數設定');
  }

  openOverallThroughputDialog(): void {
    this.openThroughputDialog(this.wholeObjectives.throughput, '整體場域訊號傳輸速率目標函數設定');
  }

  openUeThroughputDialog(): void {
    this.openThroughputDialog(this.ueObjectives.throughput, '行動終端訊號傳輸速率目標函數設定', {
      countLabel: '目標數量比(%)',
      defaultUlMbps: 5,
      defaultDlMbps: 5,
      defaultRows: [
        { areaPct: 95, ulDl: 'DL', op: '>=', mbps: 5 },
        { areaPct: 95, ulDl: 'UL', op: '>=', mbps: 5 },
      ],
    });
  }

  openAreaGoalListDialog(): void {
    const areas = [...this.fieldDomainStore.snapshot.observes]
      .sort((a, b) => a.seq - b.seq)
      .map((row) => ({
        id: row.id,
        seq: row.seq,
        name: `觀測區域${row.seq}`,
      }));

    const ref = this.dialog.open(
      AreaPlanningGoalListDialogComponent,
      this.dialogConfig('640px', {
        areas,
        plans: JSON.parse(JSON.stringify(this.observeAreaPlans)),
      }),
    );

    ref.afterClosed().subscribe((result: AreaPlanningGoalListResult | null) => {
      if (!result) return;
      for (const id of result.removedIds) {
        this.fieldDomainStore.removeObserve(id);
        delete this.observeAreaPlans[id];
      }
      const nextPlans: Record<string, ObserveAreaGoalRow[]> = {};
      for (const plan of result.plans) {
        nextPlans[plan.id] = plan.goals;
      }
      this.observeAreaPlans = nextPlans;
      this.syncAreaObjectivesFromPlans();
      this.emitPlanningSnapshot();
    });
  }

  private dialogConfig(width: string, data: unknown) {
    return {
      width,
      maxWidth: '96vw',
      disableClose: true,
      autoFocus: false,
      panelClass: 'dt-mat-dialog-panel',
      data,
    };
  }

  private openCoverageDialog(target: ObjectiveTargetState, title: string): void {
    const ref = this.dialog.open(
      OverallAreaPlanningDialogComponent,
      this.dialogConfig('480px', {
        title,
        coveragePct: Number(((Number(target.ratio) || 0) * 100).toPrecision(15)),
      }),
    );

    ref.afterClosed().subscribe((result: { coveragePct?: number } | null) => {
      if (!result || result.coveragePct == null) return;
      target.ratio = Number(result.coveragePct) / 100;
      this.emitPlanningSnapshot();
    });
  }

  private openQualityDialog(target: ObjectiveTargetState, title: string): void {
    const rows = (target.rows as OverallQualityRow[] | undefined)?.length
      ? target.rows
      : [
          {
            areaPct: Number(((Number(target.ratio) || 0) * 100).toPrecision(15)),
            op: '>=',
            qualityDb: Number(target.threshold ?? 15),
          },
        ];

    const ref = this.dialog.open(
      OverallQualityTargetDialogComponent,
      this.dialogConfig('760px', {
        title,
        rows: JSON.parse(JSON.stringify(rows)),
      }),
    );

    ref.afterClosed().subscribe((result: OverallQualityRow[] | null) => {
      if (!result?.length) return;
      target.rows = result;
      target.ratio = Number(result[0].areaPct) / 100;
      target.threshold = Number(result[0].qualityDb);
      this.emitPlanningSnapshot();
    });
  }

  private openStrengthDialog(target: ObjectiveTargetState, title: string): void {
    const rows = (target.rows as OverallStrengthRow[] | undefined)?.length
      ? target.rows
      : [
          {
            areaPct: Number(((Number(target.ratio) || 0) * 100).toPrecision(15)),
            op: '>=',
            strengthDbm: Number(target.threshold ?? -110),
          },
        ];

    const ref = this.dialog.open(
      OverallStrengthTargetDialogComponent,
      this.dialogConfig('760px', {
        title,
        rows: JSON.parse(JSON.stringify(rows)),
      }),
    );

    ref.afterClosed().subscribe((result: OverallStrengthRow[] | null) => {
      if (!result?.length) return;
      target.rows = result;
      target.ratio = Number(result[0].areaPct) / 100;
      target.threshold = Number(result[0].strengthDbm);
      this.emitPlanningSnapshot();
    });
  }

  private openThroughputDialog(
    target: ObjectiveTargetState,
    title: string,
    options?: {
      countLabel?: string;
      defaultUlMbps?: number;
      defaultDlMbps?: number;
      defaultRows?: OverallThroughputRow[];
    },
  ): void {
    const rows = (target.rows as OverallThroughputRow[] | undefined)?.length
      ? target.rows
      : (options?.defaultRows ?? [
          {
            areaPct: Number(((Number(target.ratio) || 0) * 100).toPrecision(15)),
            ulDl: 'UL' as const,
            op: '>=' as const,
            mbps: Number(target.ulMbps ?? 250),
          },
          {
            areaPct: Number(((Number(target.ratio) || 0) * 100).toPrecision(15)),
            ulDl: 'DL' as const,
            op: '>=' as const,
            mbps: Number(target.dlMbps ?? 350),
          },
        ]);

    const ref = this.dialog.open(
      OverallThroughputTargetDialogComponent,
      this.dialogConfig('960px', {
        title,
        countLabel: options?.countLabel,
        defaultUlMbps: options?.defaultUlMbps,
        defaultDlMbps: options?.defaultDlMbps,
        rows: JSON.parse(JSON.stringify(rows)),
      }),
    );

    ref.afterClosed().subscribe((result: OverallThroughputRow[] | null) => {
      if (!result?.length) return;
      target.rows = result;
      target.ratio = Number(result[0].areaPct) / 100;
      const ul = result.find((row) => row.ulDl === 'UL');
      const dl = result.find((row) => row.ulDl === 'DL');
      if (ul) target.ulMbps = Number(ul.mbps);
      if (dl) target.dlMbps = Number(dl.mbps);
      this.emitPlanningSnapshot();
    });
  }

  private syncAreaObjectivesFromPlans(): void {
    const goals = Object.values(this.observeAreaPlans).flat();
    const first = (goal: ObserveAreaGoalRow['goal']) => goals.find((row) => row.goal === goal);
    const coverage = first('coverage');
    const quality = first('quality');
    const strength = first('strength');
    const throughput = first('throughput');

    this.areaObjectives.coverage.enabled = !!coverage;
    if (coverage) {
      this.areaObjectives.coverage.ratio = Number(coverage.value) / 100;
    }

    this.areaObjectives.sinr.enabled = !!quality;
    if (quality) {
      this.areaObjectives.sinr.threshold = Number(quality.value);
    }

    this.areaObjectives.rsrp.enabled = !!strength;
    if (strength) {
      this.areaObjectives.rsrp.threshold = Number(strength.value);
    }

    this.areaObjectives.throughput.enabled = !!throughput;
    if (throughput) {
      this.areaObjectives.throughput.dlMbps = Number(throughput.value);
    }
  }
}
