import type { ResultApiResponse } from '../../../services/result-data.service';
import type {
  ReportInfoCard,
  ReportPanelSnapshot,
  ReportPlotlyFigure,
  ReportProtocolPanelData,
  ReportRayAnalysisData,
  ReportSettingData,
} from './report/report.model';
import type { ResultProtocolKey } from '../../../utils/result-payload.util';
import type { ResultPanelData } from './result-panel-data';
import type { ResultPanelDataSource } from './result-panel-data-source';
import type { ResultPanelSelection } from './result-panel-input';
import { buildResultBsCard, buildResultRisCard } from './result-sidebar-cards';
import {
  buildFieldBarTraces,
  buildFieldCdfTraces,
  buildFieldChartData,
  buildUeBarTraces,
  buildUeCdfTraces,
  buildUeChartData,
  getStatsChartTextConfig,
  hasUeStatsData,
} from './result-sidebar-charts';

export function buildGisReportSnapshot(
  source: ResultPanelDataSource,
  selection: ResultPanelSelection,
  result: ResultApiResponse,
  protocols: readonly ResultProtocolKey[],
): ReportPanelSnapshot {
  const data = source.forSelection(
    () => selection,
    () => result,
  );
  const protocolData = protocols.map((protocol) =>
    collectReportProtocolData(
      protocol === selection.protocol
        ? data
        : source.forSelection(
            () => ({ ...selection, protocol }),
            () => result,
          ),
      protocol,
    ),
  );

  return {
    isSimulation: data.isSimulationModeEffective(),
    setting: collectReportSettingData(data),
    protocols: protocolData,
    ray: collectReportRayData(data, selection.rayTracingOutput),
  };
}

function toReportCards(
  cards: Array<{ title: string; items: Array<{ label: string; value: string }> }>,
): ReportInfoCard[] {
  return cards.map((card) => ({
    title: card.title,
    items: card.items.map((item) => ({ label: item.label, value: item.value })),
  }));
}

function collectReportProtocolData(
  data: ResultPanelData,
  protocol: ResultProtocolKey,
): ReportProtocolPanelData {
  const isSimulation = data.isSimulationModeEffective();
  const planningResult = isSimulation
    ? null
    : data.resultPanelVm.groups.map((group) => ({
        title: group.title,
        cards: group.cards.map((card) => ({
          order: card.order,
          targetText: card.targetText,
          statusText: card.statusText,
          status: card.status,
          resultText:
            card.resultText ||
            [card.messagePrefix, card.actualValueText, card.messageSuffix]
              .filter((part) => part != null && String(part).trim() !== '')
              .join(' '),
        })),
      }));

  return {
    protocol,
    planningResult,
    fieldCards: data.hasFieldAnalysisData()
      ? toReportCards([...data.fieldSummaryCards(), ...data.fieldDetailCards()])
      : [],
    bsCards: toReportCards([...data.bsSummaryCards(), ...data.bsDetailCards()]),
    ueCards: toReportCards(data.ueAnalysisCards()),
    hasUe: data.hasUe(),
    observeCards: toReportCards(data.subfieldObservationCards()),
    hasObserveAreas: data.observeHasSubfields(),
    statsFigures: buildReportStatsFigures(data),
    existingBsCards: toReportCards(data.existingBsObjectRows().map((row) => buildResultBsCard(row))),
    plannedBsCards: isSimulation
      ? []
      : toReportCards(data.suggestBsObjectRows().map((row) => buildResultBsCard(row))),
    existingRisCards: toReportCards(data.existingRisObjectRows().map((row) => buildResultRisCard(row))),
    plannedRisCards: toReportCards(data.suggestRisObjectRows().map((row) => buildResultRisCard(row))),
  };
}

function collectReportSettingData(data: ResultPanelData): ReportSettingData {
  const summary = data.settingSummaryVm();
  const pathLoss = data.settingPathLossSectionVm();
  const bsAp = data.settingBsApVm();
  const goalItems = data.settingPlanningGoals().flatMap((goal) => [
    { label: '規劃目標', value: `${goal.title} (${goal.statusText})` },
    { label: '設定條件', value: goal.condition },
    { label: '規劃結果', value: goal.result },
  ]);
  return {
    summary: [...summary.items.map((item) => ({ label: item.label, value: item.value })), ...goalItems],
    pathLossTitle: pathLoss.title,
    pathLossEntries: pathLoss.entries.map((entry) => ({
      protocolLabel: entry.protocolLabel,
      modelName: entry.modelName,
      formulaText: `Ltotal = 20 log10 f + ${entry.distanceTerm} log10 d + ${entry.floorTerm} - 28`,
    })),
    bsApTitle: bsAp.title,
    bsApItems: bsAp.items.map((item) => ({ label: item.label, value: item.value })),
  };
}

function collectReportRayData(
  data: ResultPanelData,
  rayTracingOutput: ResultPanelSelection['rayTracingOutput'],
): ReportRayAnalysisData | null {
  if (!rayTracingOutput) return null;
  const { cir, cfr } = data.buildRayChannelChartOptions('light');
  return {
    paths: data.rayPathRows().map((row) => ({
      index: row.index,
      tx: row.tx,
      rx: row.rx,
      reflectionCount: row.reflectionCount,
      delayText: data.formatRayDelayNs(row.delayNs),
    })),
    cirOption: cir,
    cfrOption: cfr,
  };
}

function buildReportStatsFigures(panel: ResultPanelData): ReportPlotlyFigure[] {
  const data = panel.getActiveStatsSource();
  if (!data) return [];

  const figures: ReportPlotlyFigure[] = [];

  for (const metric of ['modulation', 'sinr'] as const) {
    const fieldCfg = getStatsChartTextConfig(metric, 'field');
    const field = buildFieldChartData(data, metric);
    if (field.bar.rows.length > 0) {
      const barTraces = buildFieldBarTraces(field.bar);
      const cdfTraces = buildFieldCdfTraces(field.cdf);
      figures.push({
        title: fieldCfg.barTitle,
        data: barTraces,
        layout: buildReportStatsLayout(
          fieldCfg.barTitle,
          fieldCfg.xAxisTitle,
          fieldCfg.barYAxisTitle,
          barTraces,
        ),
      });
      figures.push({
        title: fieldCfg.cdfTitle,
        data: cdfTraces,
        layout: buildReportStatsLayout(
          fieldCfg.cdfTitle,
          fieldCfg.xAxisTitle,
          fieldCfg.cdfYAxisTitle,
          cdfTraces,
        ),
      });
    }

    if (hasUeStatsData(data)) {
      const ueCfg = getStatsChartTextConfig(metric, 'ue');
      const ue = buildUeChartData(data, metric);
      if (ue.bar.values.length > 0) {
        const barTraces = buildUeBarTraces(ue.bar);
        const cdfTraces = buildUeCdfTraces(ue.cdf);
        figures.push({
          title: ueCfg.barTitle,
          data: barTraces,
          layout: buildReportStatsLayout(ueCfg.barTitle, ueCfg.xAxisTitle, ueCfg.barYAxisTitle, barTraces),
        });
        figures.push({
          title: ueCfg.cdfTitle,
          data: cdfTraces,
          layout: buildReportStatsLayout(ueCfg.cdfTitle, ueCfg.xAxisTitle, ueCfg.cdfYAxisTitle, cdfTraces),
        });
      }
    }
  }
  return figures;
}

function buildReportStatsLayout(title: string, xTitle: string, yTitle: string, traces: any[]): any {
  const labels = Array.isArray(traces?.[0]?.x) ? traces[0].x.map((v: any) => String(v)) : [];
  return {
    paper_bgcolor: '#ffffff',
    plot_bgcolor: '#ffffff',
    font: { family: 'Noto Sans TC, Microsoft JhengHei, sans-serif', color: '#1f2937', size: 12 },
    title: { text: title, font: { size: 15 } },
    margin: { t: 52, r: 24, b: 88, l: 70 },
    showlegend: true,
    legend: { orientation: 'h', x: 0, y: -0.24, yanchor: 'top' },
    xaxis: {
      title: { text: xTitle },
      type: 'category',
      tickmode: labels.length > 0 ? 'array' : undefined,
      tickvals: labels.length > 0 ? labels : undefined,
      ticktext: labels.length > 0 ? labels : undefined,
      linecolor: '#9ca3af',
      gridcolor: '#e5e7eb',
    },
    yaxis: {
      title: { text: yTitle },
      range: [0, 112],
      ticksuffix: '%',
      gridcolor: '#e5e7eb',
      zerolinecolor: '#d1d5db',
      linecolor: '#9ca3af',
    },
  };
}
