import { Injectable } from '@angular/core';
import { buildReportDocument, type ReportDocumentInput } from './report-document.builder';
import { ReportPdfService } from './report-pdf.service';
import type { ReportHeatmapSet } from './report.model';
@Injectable({ providedIn: 'root' })
export class ReportExportService {
  private current: AbortController | null = null;

  constructor(private readonly pdf: ReportPdfService) {}

  async run(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    const controller = new AbortController();
    this.cancel();
    this.current = controller;
    try {
      await work(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      if (this.current === controller) this.current = null;
    }
  }

  cancel(): void {
    this.current?.abort();
  }

  async export(
    input: ReportDocumentInput,
    capture: (sets: ReportHeatmapSet[], progress: (ratio: number) => void) => Promise<void>,
    progress: (ratio: number) => void,
    signal: AbortSignal,
  ): Promise<void> {
    if (signal.aborted) return;
    try {
      progress(0.03);
      await capture(input.heatmapSets, (ratio) => {
        signal.throwIfAborted();
        progress(0.03 + ratio * 0.47);
      });
      if (signal.aborted) return;
      const document = await buildReportDocument(input, this.pdf, (ratio) => {
        signal.throwIfAborted();
        progress(0.5 + ratio * 0.15);
      });
      if (signal.aborted) return;
      await this.pdf.generatePdf(
        document,
        (ratio) => {
          signal.throwIfAborted();
          progress(0.65 + ratio * 0.35);
        },
        signal,
      );
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}
