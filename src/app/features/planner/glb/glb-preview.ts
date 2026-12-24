import type { FieldDomainState } from '../../../models/field-domain.model';
import { buildCoverageGoal, type ResultMvpData } from '../../../services/result-data.service';
import type { FieldSettings } from '../field/field-settings';
import { gpsAnchorFromSettings } from '../../../utils/gps-coordinate.util';
import { stationGpsLocations } from '../../../utils/api-coordinate.util';
import { isWifiExistingBsProtocol } from '../../../models/existing-bs-defaults.helper';

interface GlbPreviewInput {
  state: FieldDomainState;
  settings: FieldSettings;
  sliceHeight: number;
}

export class GlbPreview {
  private operation: AbortController | null = null;

  hasBaseStation(state: FieldDomainState): boolean {
    return state.existingBs.length > 0 || state.candidateBs.length > 0;
  }

  async run(
    isCurrentModel: () => boolean,
    readInput: () => GlbPreviewInput,
    publish: (result: ResultMvpData) => void,
  ): Promise<void> {
    this.cancel();
    const operation = (this.operation = new AbortController());
    const { signal } = operation;
    try {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 600);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
      if (!signal.aborted && isCurrentModel()) {
        const { state, settings, sliceHeight } = readInput();
        publish(buildGlbPreviewResult(state, settings, sliceHeight));
      }
    } finally {
      if (this.operation === operation) this.operation = null;
    }
  }

  cancel(): void {
    this.operation?.abort();
    this.operation = null;
  }
}

export function buildGlbPreviewResult(
  state: FieldDomainState,
  settings: FieldSettings,
  sliceHeight: number,
): ResultMvpData {
  const totalUe = state.ueList.length;
  const fieldCoveragePct = totalUe > 0 ? 94.5 : 0;
  const coveredUe = totalUe > 0 ? Math.max(1, Math.round(totalUe * 0.945)) : 0;
  const anchor = gpsAnchorFromSettings(settings);
  const existing = state.existingBs.filter((row) => !isWifiExistingBsProtocol(row.protocol));
  const bsRows = [...existing, ...state.candidateBs].map((row) => ({
    bsId: (row.category === 'candidateBs' ? 'Candidate-' : 'BS-') + row.seq,
    seq: row.seq,
    rowId: row.id,
    locations: stationGpsLocations(row, anchor),
    bsName: row.category === 'candidateBs' ? '候選基站' : '既有基站',
    servedUe: totalUe,
    avgThroughputMbps: 44.3,
    ulAvgRateMbps: 12.89,
    ulTotalRateMbps: 180.5,
    txPowerDbm: 'txPower' in row ? row.txPower : undefined,
    centerFreqMhz: 'centerFrequency' in row ? row.centerFrequency : undefined,
    scsKhz: 'subcarrierSpacing' in row ? row.subcarrierSpacing : undefined,
    bandwidthMhz: 'bandwidth' in row ? row.bandwidth : undefined,
  }));

  return {
    meta: {
      previewOnly: true,
      projectName: settings.projectName,
      createdAt: new Date().toISOString(),
      siteSizeM: {
        length: settings.length,
        width: settings.width,
        height: settings.height,
      },
      sliceHeightM: sliceHeight,
      maxUePerTx: 75,
      gridM: { x: 1, y: 1 },
      pathLoss: { name: 'GLB 場域預設模型', formula: '匯入的 GLB 模型幾何' },
      goal: buildCoverageGoal('GLB 匯入場域結果預覽', fieldCoveragePct, 95),
    },
    bsSubmission: {
      networkType: settings.networkType,
      band: settings.band,
      wifiBand: settings.wifiBand,
      duplex: 'TDD',
      installableCount: state.candidateBs.length,
      existingCount: existing.length,
      powerRangeDbm: { min: 10, max: 24 },
    },
    risSubmission: {
      existingCount: state.intelligentPanels.length,
    },
    existingComponents: {
      bs: existing.map((row, index) => ({
        id: row.id,
        seq: row.seq,
        name: `基站 ${row.seq}`,
        locations: bsRows[index].locations,
      })),
      ris: state.intelligentPanels.map((row) => ({ id: row.id, name: `RIS ${row.seq}` })),
    },
    analysis: {
      overallCoverage: {
        coveragePct: fieldCoveragePct,
        avgRsrpDbm: -82,
        avgSinrDb: 16,
        coverageRsrp90Pct: 1.36,
        coverageSinr15Pct: 100,
      },
      bsPerformance: bsRows,
      ueAnalysis: {
        totalUe,
        coveredUe,
        coveragePct: totalUe ? (coveredUe / totalUe) * 100 : 0,
        avgThroughputMbps: 95.4,
      },
      sampleCharts: [
        {
          id: 'modulation_hist',
          title: '場域調變統計',
          type: 'bar',
          unit: '%',
          data: [
            { label: 'QPSK', value: 0 },
            { label: '16-QAM', value: 0 },
            { label: '64-QAM', value: 0 },
            { label: '256-QAM', value: 100 },
          ],
        },
        {
          id: 'modulation_cdf',
          title: '場域調變累積分布圖',
          type: 'line',
          unit: '%',
          data: [
            { label: 'QPSK', value: 0 },
            { label: '16-QAM', value: 0 },
            { label: '64-QAM', value: 0 },
            { label: '256-QAM', value: 100 },
          ],
        },
        {
          id: 'strength_hist',
          title: '場域訊號強度統計',
          type: 'bar',
          unit: '%',
          data: [
            { label: '0', value: 0 },
            { label: '1', value: 0 },
            { label: '2', value: 0 },
            { label: '3', value: 21.67 },
            { label: '4', value: 76.97 },
            { label: '5', value: 1.36 },
          ],
        },
        {
          id: 'strength_cdf',
          title: '場域訊號強度CDF圖',
          type: 'line',
          unit: '%',
          data: [
            { label: '0', value: 0 },
            { label: '1', value: 0 },
            { label: '2', value: 0 },
            { label: '3', value: 21.67 },
            { label: '4', value: 98.64 },
            { label: '5', value: 100 },
          ],
        },
      ],
      charts: [
        {
          id: 'objects',
          title: '物件數量',
          type: 'bar',
          unit: '',
          data: [
            { label: '基站', value: existing.length },
            { label: '候選基站', value: state.candidateBs.length },
            { label: 'RIS', value: state.intelligentPanels.length + state.candidateRis.length },
            { label: '終端', value: state.ueList.length },
            { label: '障礙物', value: state.obstacles.length },
            { label: '區域', value: state.zones.length + state.observes.length },
          ],
        },
      ],
    },
  };
}
