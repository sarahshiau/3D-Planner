import type { ComputeEngineMode, ResultProtocolKey } from '../../../../utils/result-payload.util';
import {
  ResultHeatmapData,
  FIXED_RANGE_BY_MODE,
  HM_COLORSCALE_COVERAGE_BINARY,
  DIST_MODE_META,
  MAX_PLOTLY_HEATMAP_CELLS,
  type DistributionMode,
} from '../result-heatmap-data';
import {
  resolveRayTracingHeatmapLegacyRaw,
  resolveRayTracingSliceIndex,
} from '../../../../utils/result-payload.util';
import type {
  ReportHeatmapSet,
  ReportHeatmapOverlay,
  ReportHeatmapLayer,
  ReportHeatmapModeGroup,
} from './report.model';
type CoverageFilter = 'rsrp_minus_120' | 'rsrp_minus_90' | 'sinr_15';
/** Builds report layers without changing the editor's protocol, engine or height. */
export class ReportHeatmapBuilder {
  private readonly REPORT_MODE_LABELS: Record<DistributionMode, string> = {
    sinr: '訊號品質',
    coverage: '訊號覆蓋',
    rsrp: '訊號強度',
    ul_rate: '上行傳輸速率',
    dl_rate: '下行傳輸速率',
  };
  constructor(
    private readonly defaults: {
      length: number;
      width: number;
      sliceHeight: number;
    },
  ) {}
  build(
    result: any,
    protocols: ResultProtocolKey[],
    includeRay: boolean,
    overlay: (protocol: ResultProtocolKey) => ReportHeatmapOverlay,
  ): ReportHeatmapSet[] {
    const sets = protocols.map((protocol) =>
      this.buildReportHeatmapSet(result, protocol, 'pathLoss', overlay(protocol)),
    );
    if (includeRay && protocols.length) {
      const protocol = protocols.includes('5G') ? '5G' : protocols[0];
      sets.push(this.buildReportHeatmapSet(result, protocol, 'rayTracing', overlay(protocol)));
    }
    return sets.filter((set): set is ReportHeatmapSet => set !== null);
  }
  buildReportHeatmapSet(
    result: any,
    protocol: ResultProtocolKey,
    engine: ComputeEngineMode,
    overlay: ReportHeatmapOverlay,
  ): ReportHeatmapSet | null {
    const parsedSlices = new ResultHeatmapData({
      protocol,
      engine,
      sliceHeight: this.defaults.sliceHeight,
    }).parseSliceHeightOptionsFromCompleteCalcResult(result);
    const slices = parsedSlices.length > 0 ? parsedSlices : [this.defaults.sliceHeight];
    const modes: DistributionMode[] =
      engine === 'rayTracing' ? ['sinr', 'rsrp'] : ['sinr', 'coverage', 'rsrp', 'ul_rate', 'dl_rate'];
    const dims = { width: 0, height: 0 };
    const groups: ReportHeatmapModeGroup[] = modes.map((mode) => {
      const layers: ReportHeatmapLayer[] = [];
      for (const slice of slices) {
        layers.push(
          ...this.buildReportHeatmapLayers(result, protocol, engine, mode, slice, overlay.bsLabel, dims),
        );
      }
      return { mode, label: this.REPORT_MODE_LABELS[mode], layers };
    });
    if (groups.every((g) => g.layers.length === 0)) return null;
    const input = result?.input ?? {};
    return {
      protocol,
      engine,
      fieldWidth: dims.width || Number(input.width) || this.defaults.length || 1,
      fieldHeight: dims.height || Number(input.height) || this.defaults.width || 1,
      overlay,
      groups,
    };
  }
  buildReportHeatmapLayers(
    result: any,
    protocol: ResultProtocolKey,
    engine: ComputeEngineMode,
    mode: DistributionMode,
    sliceHeight: number,
    bsLabel: string,
    dims: {
      width: number;
      height: number;
    },
  ): ReportHeatmapLayer[] {
    const data = new ResultHeatmapData({ protocol, engine, sliceHeight });
    const isWifi = protocol === 'Wi-Fi';
    const trackDims = (m: { width: number; height: number }) => {
      if (!dims.width && m.width > 0) dims.width = m.width;
      if (!dims.height && m.height > 0) dims.height = m.height;
    };
    const display = (z: (number | null)[][]) =>
      data.downsampleHeatmapMatrixForDisplay(z, MAX_PLOTLY_HEATMAP_CELLS).displayMatrix;
    if (mode === 'coverage') {
      const fromMap = data.buildCoverageHeatmapFromCoverageMap(result);
      if (fromMap) {
        trackDims(fromMap);
        const bsIds = data.collectCoverageBsIds(fromMap.z);
        if (bsIds) {
          return [
            {
              sliceHeight,
              z: display(fromMap.z),
              zmin: -0.5,
              zmax: bsIds.maxId + 0.5,
              colorscale: data.buildDiscreteCoverageBsColorscale(bsIds.maxId, bsIds.uniqueIds),
              smooth: false,
              colorbarTitle: '覆蓋來源',
              discreteTicks: {
                values: [0, ...bsIds.uniqueIds],
                labels: ['無訊號', ...bsIds.uniqueIds.map((id) => `${bsLabel} ${id}`)],
              },
            },
          ];
        }
        return [this.buildReportBinaryCoverageLayer(display(fromMap.z), sliceHeight)];
      }
      const thresholds: Array<[CoverageFilter, string]> = [
        ['rsrp_minus_120', isWifi ? 'RSSI ≥ -120 dBm' : 'RSRP ≥ -120 dBm'],
        ['rsrp_minus_90', isWifi ? 'RSSI ≥ -90 dBm' : 'RSRP ≥ -90 dBm'],
        ['sinr_15', isWifi ? 'SNR ≥ 15 dB' : 'SINR ≥ 15 dB'],
      ];
      const layers: ReportHeatmapLayer[] = [];
      for (const [threshold, label] of thresholds) {
        const cov = data.buildCoverageHeatmapMatrix(result, threshold);
        if (!cov) continue;
        trackDims(cov);
        layers.push({
          ...this.buildReportBinaryCoverageLayer(display(cov.z), sliceHeight),
          variantLabel: `覆蓋門檻 ${label}`,
          coverageThreshold: threshold,
        });
      }
      return layers;
    }
    const metricMode = mode as 'sinr' | 'rsrp' | 'ul_rate' | 'dl_rate';
    let raw: any[][] | null = null;
    let colorbarTitle: string = DIST_MODE_META[metricMode].title;
    if (isWifi && metricMode === 'sinr') colorbarTitle = 'SNR (dB)';
    if (isWifi && metricMode === 'rsrp') colorbarTitle = 'RSSI (dBm)';
    if (engine === 'rayTracing') {
      const section = resolveRayTracingHeatmapLegacyRaw(
        result,
        metricMode,
        resolveRayTracingSliceIndex(result, sliceHeight),
      );
      raw = section?.raw ?? null;
      if (section?.title) {
        colorbarTitle = section.unit ? `${section.title} (${section.unit})` : section.title;
      }
    } else {
      raw = data.getBackendHeatmapSourceByMode(result, metricMode, protocol);
      if (metricMode === 'sinr' && !(Array.isArray(raw) && raw.length > 0)) {
        raw = data.pickLegacySinrRawMapFromResult(result);
      }
    }
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const extracted = data.extractBackendHeatmapMatrix(raw, result, engine === 'rayTracing');
    if (!extracted) return [];
    trackDims(extracted);
    const range = FIXED_RANGE_BY_MODE[metricMode];
    return [
      {
        sliceHeight,
        z: display(extracted.z),
        zmin: range.min,
        zmax: range.max,
        colorscale: DIST_MODE_META[metricMode].colorscale,
        smooth: true,
        colorbarTitle,
      },
    ];
  }
  private buildReportBinaryCoverageLayer(z: (number | null)[][], sliceHeight: number): ReportHeatmapLayer {
    return {
      sliceHeight,
      z,
      zmin: 0,
      zmax: 1,
      colorscale: HM_COLORSCALE_COVERAGE_BINARY,
      smooth: false,
      colorbarTitle: '覆蓋狀態',
      discreteTicks: { values: [0, 1], labels: ['未覆蓋', '覆蓋'] },
    };
  }
}
