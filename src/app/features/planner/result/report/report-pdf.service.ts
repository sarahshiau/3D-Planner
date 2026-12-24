import { sourceText, type UiText } from '../../../../utils/ui-text';
import { Injectable } from '@angular/core';
import type { ECharts } from 'echarts';
import { loadPlotly } from '../load-plotly';
import type {
  ReportBlock,
  ReportCardGridBlock,
  ReportCell,
  ReportDocument,
  ReportFigureGridBlock,
  ReportFigureItem,
  ReportKeyValueBlock,
  ReportProgressFn,
  ReportTableBlock,
} from './report.model';

/** A4 at 96 dpi. */
const PAGE_W = 794;
const PAGE_H = 1123;
const PAD_X = 56;
const PAD_TOP = 52;
const PAD_BOTTOM = 70;
const CONTENT_W = PAGE_W - PAD_X * 2;
const CONTENT_H = PAGE_H - PAD_TOP - PAD_BOTTOM;
const MAX_FIGURE_H = 860;

const REPORT_CSS = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #ffffff; }
body {
  font-family: "Noto Sans TC", "Noto Sans CJK TC", "Microsoft JhengHei", "PingFang TC",
    "Heiti TC", "Source Han Sans TC", sans-serif;
  color: #1f2937;
}
.page { width: ${PAGE_W}px; height: ${PAGE_H}px; position: relative; overflow: hidden; background: #ffffff; }
.page-band { position: absolute; left: 0; top: 0; width: ${PAGE_W}px; height: 6px; background: #25395f; }
.page-running {
  position: absolute; left: ${PAD_X}px; top: 20px; width: ${CONTENT_W}px;
  font-size: 10px; color: #6b7280; border-bottom: 1px solid #e5e7eb; padding-bottom: 4px;
}
.page-running span { float: right; }
.page-content {
  position: absolute; left: ${PAD_X}px; top: ${PAD_TOP}px;
  width: ${CONTENT_W}px; height: ${CONTENT_H}px; overflow: hidden;
}
.page-footer { position: absolute; right: ${PAD_X}px; bottom: 30px; font-size: 11px; color: #374151; }
.chapter-title { font-size: 24px; font-weight: 700; color: #111827; margin: 6px 0 16px; padding-bottom: 8px; border-bottom: 2px solid #25395f; }
.section-title { font-size: 17px; font-weight: 700; color: #1f2d4d; margin: 14px 0 10px; padding-left: 10px; border-left: 4px solid #25395f; line-height: 1.3; }
.block-title { font-size: 13px; font-weight: 700; color: #25395f; margin: 10px 0 6px; }
table.rt { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 11px; margin: 0 0 12px; }
table.rt.compact { font-size: 9.5px; }
table.rt th {
  background: #25395f; color: #ffffff; font-weight: 500; padding: 6px 5px;
  border: 1px solid #25395f; text-align: center; line-height: 1.35; word-break: break-all;
}
table.rt td {
  border: 1px solid #d1d5db; padding: 5px 5px; text-align: center; line-height: 1.4;
  word-break: break-all; color: #1f2937;
}
table.rt tr.even td { background: #f6f8fb; }
table.rt td.k { text-align: center; background: #f9fafb; }
table.rt td.v { text-align: left; }
.tone-pass { color: #15803d; font-weight: 700; }
.tone-fail { color: #b91c1c; font-weight: 700; }
.tone-muted { color: #6b7280; }
.tone-strong { font-weight: 700; }
.figure { margin: 4px 0 14px; }
.figure-caption { font-size: 13px; font-weight: 600; text-align: center; color: #111827; margin-bottom: 4px; }
.figure img { display: block; margin: 0 auto; }
.fig-row { display: flex; margin: 0 0 12px; }
.fig-row .figure { margin: 0; }
.card-row { display: flex; margin: 0 0 10px; }
.card { border: 1px solid #d1d5db; border-radius: 4px; overflow: hidden; }
.card-head { background: #25395f; color: #ffffff; font-size: 11.5px; padding: 6px 8px; font-weight: 600; }
.card-item { font-size: 10.5px; padding: 4px 8px; border-top: 1px solid #e5e7eb; overflow: hidden; }
.card-item .l { float: left; width: 48%; color: #4b5563; }
.card-item .r { float: right; width: 52%; text-align: right; color: #111827; word-break: break-all; }
.note { font-size: 12px; color: #4b5563; background: #f3f4f6; border-left: 3px solid #9ca3af; padding: 9px 12px; margin: 4px 0 12px; }
.cover { position: absolute; left: 0; top: 0; width: ${PAGE_W}px; height: ${PAGE_H}px; }
.cover-band { position: absolute; left: 0; top: 0; width: ${PAGE_W}px; height: 340px; background: #25395f; }
.cover-kicker { position: absolute; left: ${PAD_X + 10}px; top: 150px; font-size: 14px; color: #c7d2fe; letter-spacing: 4px; }
.cover-title { position: absolute; left: ${PAD_X + 10}px; top: 180px; font-size: 38px; font-weight: 700; color: #ffffff; }
.cover-sub { position: absolute; left: ${PAD_X + 10}px; top: 248px; font-size: 18px; color: #e5e7eb; }
.cover-table { position: absolute; left: ${PAD_X + 10}px; top: 420px; width: ${CONTENT_W - 20}px; }
.toc-row { font-size: 13px; line-height: 1; padding: 7px 0; overflow: hidden; }
.toc-row.l1 { font-weight: 700; color: #111827; margin-top: 6px; }
.toc-row.l2 { padding-left: 22px; color: #374151; font-size: 12px; }
.toc-row .t { float: left; background: #ffffff; padding-right: 6px; position: relative; z-index: 1; }
.toc-row .p { float: right; background: #ffffff; padding-left: 6px; position: relative; z-index: 1; }
.toc-row .dots { overflow: hidden; border-bottom: 1px dotted #9ca3af; height: 10px; }
`;

type TocEntry = { title: string; level: 1 | 2; contentPage: number };

@Injectable({ providedIn: 'root' })
export class ReportPdfService {
  /* ================== Figure helpers ================== */

  async renderPlotlyFigure(
    figure: { data: any[]; layout: any },
    width: number,
    height: number,
  ): Promise<string | null> {
    try {
      const plotly = await loadPlotly();
      return await (plotly as any).toImage(
        {
          data: figure.data,
          layout: { ...figure.layout, width, height },
          config: { staticPlot: true, displayModeBar: false },
        },
        { format: 'png', width, height, scale: 2 },
      );
    } catch (err) {
      console.error('[Report] Plotly toImage failed', err);
      return null;
    }
  }

  async renderEchartsOption(
    option: Record<string, unknown>,
    width: number,
    height: number,
  ): Promise<string | null> {
    const host = document.createElement('div');
    host.style.cssText = `position:fixed;left:-20000px;top:0;width:${width}px;height:${height}px;`;
    document.body.appendChild(host);
    let chart: ECharts | null = null;
    try {
      const echarts = await import('echarts');
      chart = echarts.init(host, undefined, { renderer: 'canvas', width, height });
      chart.setOption({ ...option, animation: false, backgroundColor: '#ffffff' });
      return chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
    } catch (err) {
      console.error('[Report] ECharts render failed', err);
      return null;
    } finally {
      chart?.dispose();
      host.remove();
    }
  }

  /* ================== PDF generation ================== */

  async generatePdf(
    doc: ReportDocument,
    onProgress?: ReportProgressFn,
    signal?: AbortSignal,
    localize: UiText = sourceText,
  ): Promise<void> {
    signal?.throwIfAborted();
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
    signal?.throwIfAborted();
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = `position:fixed;left:-20000px;top:0;width:${PAGE_W + 40}px;height:${PAGE_H}px;border:0;`;
    document.body.appendChild(iframe);

    try {
      const idoc = iframe.contentDocument!;
      idoc.open();
      idoc.write(
        `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${REPORT_CSS}</style></head><body></body></html>`,
      );
      idoc.close();
      await (idoc as any).fonts?.ready;

      onProgress?.(0.02, '排版中');
      const layout = new PageLayouter(idoc, doc.title, localize);
      await layout.layoutContent(doc);
      const tocPages = layout.buildTocPages();
      const coverPage = layout.buildCoverPage(doc);

      const allPages = [coverPage, ...tocPages, ...layout.contentPages];
      const total = allPages.length;
      allPages.forEach((page, idx) => {
        if (idx === 0) return;
        const footer = idoc.createElement('div');
        footer.className = 'page-footer';
        footer.textContent = `Page ${idx + 1} of ${total}`;
        page.appendChild(footer);
      });
      layout.fillTocPageNumbers(1 + tocPages.length);

      await waitImages(idoc);

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      pdf.setProperties({ title: doc.title });

      // html2canvas offsets elements outside the viewport, so mount one page at a time at the top.
      allPages.forEach((page) => page.remove());

      for (let i = 0; i < allPages.length; i++) {
        signal?.throwIfAborted();
        onProgress?.(0.05 + (0.93 * i) / total, `輸出第 ${i + 1}/${total} 頁`);
        idoc.body.appendChild(allPages[i]);
        await nextFrame();
        const canvas = await html2canvas(allPages[i], {
          scale: 2,
          backgroundColor: '#ffffff',
          logging: false,
          useCORS: true,
          width: PAGE_W,
          height: PAGE_H,
          windowWidth: PAGE_W + 40,
        });
        const img = canvas.toDataURL('image/jpeg', 0.9);
        if (i > 0) pdf.addPage();
        pdf.addImage(img, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
        canvas.width = 0;
        canvas.height = 0;
        allPages[i].remove();
      }

      onProgress?.(1, '完成');
      signal?.throwIfAborted();
      pdf.save(doc.fileName);
    } finally {
      iframe.remove();
    }
  }
}

/* ================== Layout engine ================== */

class PageLayouter {
  readonly contentPages: HTMLElement[] = [];
  private readonly toc: TocEntry[] = [];
  private tocPageNumberEls: Array<{ el: HTMLElement; entry: TocEntry }> = [];
  private content: HTMLElement | null = null;

  constructor(
    private readonly doc: Document,
    private readonly runningTitle: string,
    private readonly localize: UiText,
  ) {}

  async layoutContent(report: ReportDocument): Promise<void> {
    for (const chapter of report.chapters) {
      this.newPage();
      const h1 = this.el('div', 'chapter-title', chapter.title);
      this.toc.push({ title: chapter.title, level: 1, contentPage: this.contentPages.length - 1 });
      this.content!.appendChild(h1);

      chapter.sections.forEach((section, sIdx) => {
        if (section.pageBreakBefore && sIdx > 0 && !this.isPageEmptyAfterHeading(h1)) {
          this.newPage();
        }
        const h2 = this.el('div', 'section-title', section.title);
        const firstUnitHeight = this.measureFirstUnit(section.blocks);
        this.placeKeepWithNext(h2, firstUnitHeight);
        this.toc.push({ title: section.title, level: 2, contentPage: this.contentPages.length - 1 });
        for (const block of section.blocks) {
          this.placeBlock(block);
        }
      });
    }
  }

  buildCoverPage(report: ReportDocument): HTMLElement {
    const page = this.el('div', 'page');
    const cover = this.el('div', 'cover');
    cover.appendChild(this.el('div', 'cover-band'));
    cover.appendChild(this.el('div', 'cover-kicker', 'WIRELESS NETWORK PLANNING REPORT'));
    cover.appendChild(this.el('div', 'cover-title', report.title));
    const projectRow = report.coverRows.find((r) => r.label === this.localize('專案名稱'));
    if (projectRow) cover.appendChild(this.el('div', 'cover-sub', projectRow.value));
    const tableWrap = this.el('div', 'cover-table');
    tableWrap.appendChild(
      this.buildKeyValueTable({
        kind: 'keyValue',
        headers: [this.localize('項目'), this.localize('內容')],
        rows: report.coverRows,
      }),
    );
    cover.appendChild(tableWrap);
    page.appendChild(cover);
    this.doc.body.insertBefore(page, this.doc.body.firstChild);
    return page;
  }

  buildTocPages(): HTMLElement[] {
    const pages: HTMLElement[] = [];
    let content: HTMLElement | null = null;
    const startPage = (): void => {
      const page = this.buildPageShell();
      content = page.querySelector('.page-content') as HTMLElement;
      pages.push(page);
    };
    startPage();
    content!.appendChild(this.el('div', 'chapter-title', this.localize('目錄')));

    for (const entry of this.toc) {
      const row = this.el('div', `toc-row l${entry.level}`);
      row.appendChild(this.el('span', 't', entry.title));
      const pageEl = this.el('span', 'p', '');
      row.appendChild(pageEl);
      row.appendChild(this.el('div', 'dots'));
      content!.appendChild(row);
      if (overflows(content!)) {
        row.remove();
        startPage();
        content!.appendChild(row);
      }
      this.tocPageNumberEls.push({ el: pageEl, entry });
    }

    const firstContent = this.contentPages[0] ?? null;
    for (const page of pages) {
      this.doc.body.insertBefore(page, firstContent);
    }
    return pages;
  }

  fillTocPageNumbers(pagesBeforeContent: number): void {
    for (const { el, entry } of this.tocPageNumberEls) {
      el.textContent = String(pagesBeforeContent + entry.contentPage + 1);
    }
  }

  /* ---------- placement ---------- */

  private newPage(): void {
    const page = this.buildPageShell();
    this.doc.body.appendChild(page);
    this.contentPages.push(page);
    this.content = page.querySelector('.page-content') as HTMLElement;
  }

  private buildPageShell(): HTMLElement {
    const page = this.el('div', 'page');
    page.appendChild(this.el('div', 'page-band'));
    const running = this.el('div', 'page-running', this.runningTitle);
    running.appendChild(this.el('span', '', this.localize('無線網路規劃報告')));
    page.appendChild(running);
    page.appendChild(this.el('div', 'page-content'));
    this.doc.body.appendChild(page);
    return page;
  }

  private isPageEmptyAfterHeading(heading: HTMLElement): boolean {
    const children = Array.from(this.content!.children);
    return children.length === 1 && children[0] === heading;
  }

  /** Place an atomic unit; move to a new page when it does not fit. */
  private placeUnit(unit: HTMLElement): void {
    this.content!.appendChild(unit);
    if (overflows(this.content!) && this.content!.children.length > 1) {
      unit.remove();
      this.newPage();
      this.content!.appendChild(unit);
    }
  }

  private placeKeepWithNext(heading: HTMLElement, nextHeight: number): void {
    this.content!.appendChild(heading);
    const used = usedHeight(this.content!);
    const fits = used + nextHeight <= CONTENT_H && !overflows(this.content!);
    if (!fits && this.content!.children.length > 1) {
      heading.remove();
      this.newPage();
      this.content!.appendChild(heading);
    }
  }

  private measureFirstUnit(blocks: ReportBlock[]): number {
    const first = blocks[0];
    if (!first) return 0;
    const probe = this.el('div');
    probe.style.cssText = `position:absolute;left:0;top:0;width:${CONTENT_W}px;visibility:hidden;`;
    switch (first.kind) {
      case 'table':
      case 'keyValue': {
        const table =
          first.kind === 'table'
            ? this.buildTableShell(first)
            : this.buildKeyValueTable({ ...first, rows: first.rows.slice(0, 1) });
        if (first.kind === 'table' && first.rows[0]) {
          table.querySelector('tbody')!.appendChild(this.buildTableRow(first.rows[0], 0));
        }
        if (first.title) probe.appendChild(this.el('div', 'block-title', first.title));
        probe.appendChild(table);
        break;
      }
      case 'figure':
        probe.appendChild(this.buildFigure(first.item, CONTENT_W * (first.widthRatio ?? 1)));
        break;
      case 'figureGrid':
        probe.appendChild(this.buildFigureRow(first, first.items.slice(0, first.columns)));
        break;
      case 'cardGrid':
        probe.appendChild(this.buildCardRow(first.cards.slice(0, 2)));
        break;
      case 'note':
        probe.appendChild(this.el('div', 'note', first.text));
        break;
    }
    this.doc.body.appendChild(probe);
    const h = probe.getBoundingClientRect().height;
    probe.remove();
    return Math.min(h, CONTENT_H * 0.6);
  }

  private placeBlock(block: ReportBlock): void {
    switch (block.kind) {
      case 'note':
        this.placeUnit(this.el('div', 'note', block.text));
        return;
      case 'figure':
        this.placeUnit(this.buildFigure(block.item, CONTENT_W * (block.widthRatio ?? 1)));
        return;
      case 'figureGrid':
        this.placeFigureGrid(block);
        return;
      case 'cardGrid':
        this.placeCardGrid(block);
        return;
      case 'keyValue':
        this.placeTable(
          block.title,
          () => this.buildKeyValueTable({ ...block, rows: [] }),
          block.rows.map((row, i) => this.buildKeyValueRow(row, i)),
        );
        return;
      case 'table':
        this.placeTable(
          block.title,
          () => this.buildTableShell(block),
          block.rows.map((row, i) => this.buildTableRow(row, i)),
        );
        return;
    }
  }

  /** Flow table rows across pages, repeating the header on each page. */
  private placeTable(title: string | undefined, shell: () => HTMLTableElement, rows: HTMLElement[]): void {
    let titleEl: HTMLElement | null = title ? this.el('div', 'block-title', title) : null;
    let table = shell();
    let tbody = table.querySelector('tbody')!;

    const mount = (): void => {
      if (titleEl) this.content!.appendChild(titleEl);
      this.content!.appendChild(table);
    };
    mount();

    if (rows.length === 0) {
      if (overflows(this.content!) && this.content!.children.length > 2) {
        titleEl?.remove();
        table.remove();
        this.newPage();
        mount();
      }
      return;
    }

    let rowsOnThisPage = 0;
    for (const row of rows) {
      tbody.appendChild(row);
      if (!overflows(this.content!)) {
        rowsOnThisPage++;
        continue;
      }
      row.remove();
      if (rowsOnThisPage === 0) {
        // header (and title) alone at the bottom of a page: move everything to the next page
        titleEl?.remove();
        table.remove();
        this.newPage();
        mount();
      } else {
        this.newPage();
        titleEl = title ? this.el('div', 'block-title', `${title}${this.localize('（續）')}`) : null;
        table = shell();
        tbody = table.querySelector('tbody')!;
        mount();
      }
      tbody.appendChild(row);
      rowsOnThisPage = 1;
    }
  }

  private placeFigureGrid(block: ReportFigureGridBlock): void {
    if (block.title) {
      const firstRow = this.buildFigureRow(block, block.items.slice(0, block.columns));
      this.placeKeepWithNext(this.el('div', 'block-title', block.title), estimateHeight(this.doc, firstRow));
    }
    for (let i = 0; i < block.items.length; i += block.columns) {
      this.placeUnit(this.buildFigureRow(block, block.items.slice(i, i + block.columns)));
    }
  }

  private placeCardGrid(block: ReportCardGridBlock): void {
    if (block.title) {
      const firstRow = this.buildCardRow(block.cards.slice(0, 2));
      this.placeKeepWithNext(this.el('div', 'block-title', block.title), estimateHeight(this.doc, firstRow));
    }
    for (let i = 0; i < block.cards.length; i += 2) {
      this.placeUnit(this.buildCardRow(block.cards.slice(i, i + 2)));
    }
  }

  /* ---------- element builders ---------- */

  private el(tag: string, className = '', text?: string): HTMLElement {
    const node = this.doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) setMultilineText(this.doc, node, text);
    return node;
  }

  private buildTableShell(block: ReportTableBlock): HTMLTableElement {
    const table = this.doc.createElement('table');
    table.className = block.compact ? 'rt compact' : 'rt';
    const widths = normalizeWidths(block.columns.length, block.columnWidths);
    const colgroup = this.doc.createElement('colgroup');
    widths.forEach((w) => {
      const col = this.doc.createElement('col');
      col.style.width = `${w}%`;
      colgroup.appendChild(col);
    });
    table.appendChild(colgroup);
    const thead = this.doc.createElement('thead');
    const tr = this.doc.createElement('tr');
    block.columns.forEach((c) => tr.appendChild(this.el('th', '', c)));
    thead.appendChild(tr);
    table.appendChild(thead);
    table.appendChild(this.doc.createElement('tbody'));
    return table;
  }

  private buildTableRow(cells: ReportCell[], index: number): HTMLElement {
    const tr = this.doc.createElement('tr');
    if (index % 2 === 1) tr.className = 'even';
    for (const cell of cells) {
      const text = typeof cell === 'string' ? cell : (cell?.text ?? '');
      const tone = typeof cell === 'string' ? null : (cell?.tone ?? null);
      tr.appendChild(this.el('td', tone ? `tone-${tone}` : '', text || '—'));
    }
    return tr;
  }

  private buildKeyValueTable(block: ReportKeyValueBlock): HTMLTableElement {
    const table = this.buildTableShell({
      kind: 'table',
      columns: block.headers ?? [this.localize('項目'), this.localize('內容')],
      rows: [],
      columnWidths: [34, 66],
    });
    const tbody = table.querySelector('tbody')!;
    block.rows.forEach((row, i) => tbody.appendChild(this.buildKeyValueRow(row, i)));
    return table;
  }

  private buildKeyValueRow(row: { label: string; value: string }, index: number): HTMLElement {
    const tr = this.doc.createElement('tr');
    if (index % 2 === 1) tr.className = 'even';
    tr.appendChild(this.el('td', 'k', row.label));
    tr.appendChild(this.el('td', 'v', row.value || '—'));
    return tr;
  }

  private buildFigure(item: ReportFigureItem, maxWidth: number): HTMLElement {
    const fig = this.el('div', 'figure');
    if (item.caption) fig.appendChild(this.el('div', 'figure-caption', item.caption));
    let w = maxWidth;
    let h = w * item.aspect;
    if (h > MAX_FIGURE_H) {
      h = MAX_FIGURE_H;
      w = h / item.aspect;
    }
    const img = this.doc.createElement('img');
    img.src = item.imageDataUrl;
    img.style.width = `${Math.round(w)}px`;
    img.style.height = `${Math.round(h)}px`;
    fig.appendChild(img);
    return fig;
  }

  private buildFigureRow(block: ReportFigureGridBlock, items: ReportFigureItem[]): HTMLElement {
    const gap = 12;
    const cellW = (CONTENT_W - gap * (block.columns - 1)) / block.columns;
    const row = this.el('div', 'fig-row');
    items.forEach((item, i) => {
      const fig = this.buildFigure(item, cellW);
      fig.style.width = `${cellW}px`;
      if (i > 0) fig.style.marginLeft = `${gap}px`;
      row.appendChild(fig);
    });
    return row;
  }

  private buildCardRow(cards: ReportCardGridBlock['cards']): HTMLElement {
    const gap = 12;
    const cellW = (CONTENT_W - gap) / 2;
    const row = this.el('div', 'card-row');
    cards.forEach((card, i) => {
      const box = this.el('div', 'card');
      box.style.width = `${cellW}px`;
      if (i > 0) box.style.marginLeft = `${gap}px`;
      box.appendChild(this.el('div', 'card-head', card.title));
      for (const item of card.items) {
        const line = this.el('div', 'card-item');
        line.appendChild(this.el('span', 'l', item.label));
        line.appendChild(this.el('span', 'r', item.value || '—'));
        box.appendChild(line);
      }
      row.appendChild(box);
    });
    return row;
  }
}

/* ================== DOM utils ================== */

function setMultilineText(doc: Document, node: HTMLElement, text: string): void {
  const lines = String(text).split('\n');
  lines.forEach((line, i) => {
    if (i > 0) node.appendChild(doc.createElement('br'));
    node.appendChild(doc.createTextNode(line));
  });
}

function overflows(content: HTMLElement): boolean {
  return content.scrollHeight > CONTENT_H + 0.5;
}

function usedHeight(content: HTMLElement): number {
  const last = content.lastElementChild as HTMLElement | null;
  if (!last) return 0;
  const style = last.ownerDocument.defaultView?.getComputedStyle(last);
  const marginBottom = style ? parseFloat(style.marginBottom) || 0 : 0;
  return last.offsetTop + last.offsetHeight + marginBottom;
}

function estimateHeight(doc: Document, node: HTMLElement): number {
  const probe = doc.createElement('div');
  probe.style.cssText = `position:absolute;left:0;top:0;width:${CONTENT_W}px;visibility:hidden;`;
  probe.appendChild(node);
  doc.body.appendChild(probe);
  const h = probe.getBoundingClientRect().height;
  probe.remove();
  return h;
}

function normalizeWidths(count: number, widths?: number[]): number[] {
  if (!widths || widths.length !== count) {
    return new Array(count).fill(100 / Math.max(1, count));
  }
  const sum = widths.reduce((a, b) => a + b, 0) || 1;
  return widths.map((w) => (w / sum) * 100);
}

async function waitImages(doc: Document): Promise<void> {
  const imgs = Array.from(doc.images);
  await Promise.all(
    imgs.map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined))),
  );
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
