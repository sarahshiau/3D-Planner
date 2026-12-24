import type { BarSeriesOption, EChartsOption, LineSeriesOption } from 'echarts';
import type { ResultMvpChart, ResultMvpData } from '../../../services/result-data.service';

export function buildGlbBaseStationStats(result: ResultMvpData | null) {
  const rows = (result?.analysis?.bsPerformance ?? []).map((row) => ({
    ...row,
    totalDlMbps:
      row.servedUe === undefined || row.avgThroughputMbps === undefined
        ? null
        : row.servedUe * row.avgThroughputMbps,
  }));
  const totalUe = rows.reduce((sum, row) => sum + (row.servedUe ?? 0), 0);
  const totalDlMbps = rows.reduce((sum, row) => sum + (row.totalDlMbps ?? 0), 0);
  return {
    rows,
    totalUe,
    totalDlMbps: rows.length ? totalDlMbps : null,
    weightedAvgDlMbps: totalUe ? totalDlMbps / totalUe : null,
  };
}

export function buildGlbStatsCharts(result: ResultMvpData | null) {
  const charts = result?.analysis?.sampleCharts ?? result?.analysis?.charts ?? [];
  const modulationHistogram = charts.find((chart) => chart.id === 'modulation_hist');
  const modulationCdf = charts.find((chart) => chart.id === 'modulation_cdf');
  const strengthHistogram = charts.find((chart) => chart.id === 'strength_hist');
  const strengthCdf = charts.find((chart) => chart.id === 'strength_cdf');
  if (!modulationHistogram || !modulationCdf || !strengthHistogram || !strengthCdf) return null;
  return {
    modulationHistogram: chartOption(modulationHistogram, 'bar'),
    modulationCdf: chartOption(modulationCdf, 'line'),
    strengthHistogram: chartOption(strengthHistogram, 'bar'),
    strengthCdf: chartOption(strengthCdf, 'line'),
  };
}

function chartOption(chart: ResultMvpChart, type: 'bar' | 'line'): EChartsOption {
  const data = chart.data.map((point) => point.value);
  const label = {
    show: true,
    position: 'top' as const,
    color: '#fff',
    formatter: ({ value }: { value: unknown }) => `${Number(value).toFixed(2)}%`,
  };
  const series: BarSeriesOption | LineSeriesOption =
    type === 'bar'
      ? { type, data, label, barMaxWidth: 90 }
      : { type, data, label, smooth: false, symbol: 'circle', symbolSize: 6 };
  return {
    backgroundColor: 'transparent',
    title: { text: chart.title, left: 'center', textStyle: { color: '#fff', fontSize: 14 } },
    grid: { left: 40, right: 20, top: 50, bottom: 40 },
    xAxis: {
      type: 'category',
      data: chart.data.map((point) => point.label),
      axisLabel: { color: '#fff' },
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.25)' } },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      axisLabel: { color: '#fff', formatter: '{value}%' },
      splitLine: { lineStyle: { color: 'rgba(255,255,255,0.12)' } },
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.25)' } },
    },
    series: [series],
  };
}
