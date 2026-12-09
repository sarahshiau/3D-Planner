import { TranslateModule } from '@ngx-translate/core';
import { AfterViewInit, Component, ElementRef, Input, OnChanges, OnDestroy, ViewChild } from '@angular/core';
import type { Data, Layout } from 'plotly.js';
import { LatestResultRender } from '../latest-result-render';
import { loadPlotly } from '../load-plotly';
import {
  buildFieldBarTraces,
  buildFieldCdfTraces,
  buildFieldChartData,
  buildUeBarTraces,
  buildUeCdfTraces,
  buildUeChartData,
  type StatsChartTextConfig,
  ResultChartScheduler,
} from '../result-sidebar-charts';

const darkLayout = {
  paper_bgcolor: 'rgba(0,0,0,0)',
  plot_bgcolor: 'rgba(255,255,255,0.05)',
  font: { color: '#e6e6e6', size: 11 },
  xaxis: { gridcolor: 'rgba(255,255,255,0.1)', zerolinecolor: 'rgba(255,255,255,0.2)' },
  yaxis: { gridcolor: 'rgba(255,255,255,0.1)', zerolinecolor: 'rgba(255,255,255,0.2)', range: [0, 100] },
  margin: { t: 24, r: 24, b: 40, l: 48 },
  showlegend: true,
};

@Component({
  selector: 'app-result-stats-charts',
  standalone: true,
  imports: [TranslateModule],
  templateUrl: './result-stats-charts.component.html',
  styleUrls: ['./result-stats-charts.component.scss'],
})
export class ResultStatsChartsComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input({ required: true }) group!: 'field' | 'ue';
  @Input({ required: true }) metric!: 'modulation' | 'sinr';
  @Input({ required: true }) source!: Record<string, unknown> | null;
  @Input({ required: true }) text!: StatsChartTextConfig;
  @ViewChild('bar') private barHost?: ElementRef<HTMLElement>;
  @ViewChild('cdf') private cdfHost?: ElementRef<HTMLElement>;

  private readonly scheduler = new ResultChartScheduler();
  private readonly renderer = new LatestResultRender();
  private clearPlots?: () => void;

  ngAfterViewInit(): void {
    this.schedule();
  }

  ngOnChanges(): void {
    this.schedule();
  }

  ngOnDestroy(): void {
    this.scheduler.cancel();
    this.renderer.invalidate();
    void this.renderer.whenIdle().then(() => this.clearPlots?.());
  }

  private schedule(): void {
    this.renderer.invalidate();
    const bar = this.barHost?.nativeElement;
    const cdf = this.cdfHost?.nativeElement;
    if (bar && cdf)
      this.scheduler.schedule(
        () => bar.isConnected && cdf.isConnected,
        () => this.draw(bar, cdf),
      );
  }

  private draw(bar: HTMLElement, cdf: HTMLElement): void {
    const { group, metric, source, text } = this;
    void this.renderer
      .render(async (current) => {
        if (!source) {
          this.clearPlots?.();
          return false;
        }
        const plotly = await loadPlotly();
        if (!current()) return false;
        const [barTraces, cdfTraces] = this.traces(group, metric, source);
        this.clearPlots = () => {
          plotly.purge(bar);
          plotly.purge(cdf);
        };
        const options = { responsive: true, displayModeBar: false };
        await Promise.all([
          plotly.react(
            bar,
            barTraces,
            this.layout(barTraces, text.barTitle, text.xAxisTitle, text.barYAxisTitle),
            options,
          ),
          plotly.react(
            cdf,
            cdfTraces,
            this.layout(cdfTraces, text.cdfTitle, text.xAxisTitle, text.cdfYAxisTitle),
            options,
          ),
        ]);
        return current();
      })
      .catch((error: unknown) => console.error('[ResultStatsCharts] render failed', error));
  }

  private traces(
    group: this['group'],
    metric: this['metric'],
    source: Record<string, unknown>,
  ): [Data[], Data[]] {
    if (group === 'field') {
      const { bar, cdf } = buildFieldChartData(source, metric);
      return [buildFieldBarTraces(bar), buildFieldCdfTraces(cdf)];
    }
    const { bar, cdf } = buildUeChartData(source, metric);
    return [buildUeBarTraces(bar), buildUeCdfTraces(cdf)];
  }

  private layout(traces: Data[], title: string, xTitle: string, yTitle: string): Partial<Layout> {
    const x = (traces[0] as { x?: unknown } | undefined)?.x;
    const labels = Array.isArray(x) && x.length ? x.map(String) : undefined;
    return {
      ...darkLayout,
      title: { text: title, font: { size: 12 } },
      xaxis: {
        ...darkLayout.xaxis,
        title: { text: xTitle },
        type: 'category',
        tickmode: labels ? 'array' : undefined,
        tickvals: labels,
        ticktext: labels,
      },
      yaxis: { ...darkLayout.yaxis, title: { text: yTitle }, ticksuffix: '%' },
    };
  }
}
