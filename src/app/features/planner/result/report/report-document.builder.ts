import { sourceText, type UiText } from '../../../../utils/ui-text';
import { reportLabel } from './report-label';
import type { ResultProtocolKey } from 'src/app/utils/result-payload.util';
import type {
  ReportBlock,
  ReportCell,
  ReportChapter,
  ReportDocument,
  ReportFieldObjectsData,
  ReportFigureItem,
  ReportHeatmapSet,
  ReportInfoCard,
  ReportKeyValueRow,
  ReportPanelSnapshot,
  ReportProgressFn,
  ReportProtocolPanelData,
  ReportSection,
} from './report.model';
import { buildHeatmapReportFigure, resolveHeatmapFigureSize } from './report-heatmap-figure.util';
import type { ReportPdfService } from './report-pdf.service';

export interface ReportDocumentInput {
  projectName: string;
  generatedAt: Date;
  snapshot: ReportPanelSnapshot;
  heatmapSets: ReportHeatmapSet[];
  fieldObjects: ReportFieldObjectsData;
}

const STATS_FIGURE_SIZE = { width: 640, height: 420 };
const RAY_CHART_SIZE = { width: 1000, height: 400 };

/** Figures are rendered here; the PDF service only paginates finished images. */
export async function buildReportDocument(
  input: ReportDocumentInput,
  renderer: ReportPdfService,
  onProgress?: ReportProgressFn,
  localize: UiText = sourceText,
): Promise<ReportDocument> {
  const { snapshot, heatmapSets, fieldObjects } = input;
  const label = (key: string) => reportLabel(key, localize);
  const protocols = snapshot.protocols.map((p) => p.protocol);

  const figureJobs = countFigureJobs(snapshot, heatmapSets);
  let figuresDone = 0;
  const tick = (label: string) => {
    figuresDone += 1;
    onProgress?.(figureJobs > 0 ? figuresDone / figureJobs : 1, label);
  };

  const chapters: ReportChapter[] = [];
  chapters.push(buildSettingChapter(snapshot));

  if (!snapshot.isSimulation) {
    chapters.push(buildPlanningChapter(snapshot));
  }

  chapters.push(buildFieldObjectChapter(snapshot, fieldObjects));

  for (const panel of snapshot.protocols) {
    const set = heatmapSets.find((s) => s.protocol === panel.protocol && s.engine === 'pathLoss');
    chapters.push(await buildPathLossChapter(panel, set ?? null, renderer, tick, localize));
  }

  const raySet = heatmapSets.find((s) => s.engine === 'rayTracing') ?? null;
  if (snapshot.ray || raySet) {
    chapters.push(await buildRayTracingChapter(snapshot, raySet, renderer, tick, localize));
  }

  const engines = raySet || snapshot.ray ? '衰減模型運算、射線追蹤運算' : '衰減模型運算';
  const coverRows: ReportKeyValueRow[] = [
    { label: '專案名稱', value: input.projectName || '—' },
    { label: '報告產生時間', value: formatDateTime(input.generatedAt) },
    { label: '執行模式', value: snapshot.isSimulation ? '模擬' : '規劃' },
    { label: '網路種類', value: protocols.join('、') || '—' },
    { label: '運算模型', value: engines },
  ];
  const fieldSize = snapshot.setting.summary.find((row) => /尺寸|大小|長.*寬/.test(row.label));
  if (fieldSize) coverRows.push({ label: fieldSize.label, value: fieldSize.value });

  if (localize !== sourceText) {
    for (const chapter of chapters) {
      chapter.title = label(chapter.title);
      for (const section of chapter.sections) {
        section.title = label(section.title);
        for (const block of section.blocks) {
          if ('title' in block && block.title) block.title = label(block.title);
          switch (block.kind) {
            case 'note':
              block.text = label(block.text);
              break;
            case 'keyValue':
              if (block.headers) block.headers = [label(block.headers[0]), label(block.headers[1])];
              block.rows = block.rows.map((row) => ({ ...row, label: label(row.label) }));
              break;
            case 'table':
              block.columns = block.columns.map(label);
              break;
            case 'cardGrid':
              block.cards = block.cards.map((card) => ({
                title: label(card.title),
                items: card.items.map((row) => ({ ...row, label: label(row.label) })),
              }));
              break;
            case 'figure':
              if (block.item.caption) block.item.caption = label(block.item.caption);
              break;
            case 'figureGrid':
              block.items = block.items.map((item) => ({
                ...item,
                caption: item.caption && label(item.caption),
              }));
          }
        }
      }
    }
  }
  return {
    title: localize('無線網路規劃分析報告'),
    fileName: buildFileName(input.projectName, input.generatedAt),
    coverRows: coverRows.map((row) => ({
      label: label(row.label),
      value: row.label === '執行模式' || row.label === '運算模型' ? label(row.value) : row.value,
    })),
    chapters,
  };
}

/* ================== Chapters ================== */

function buildSettingChapter(snapshot: ReportPanelSnapshot): ReportChapter {
  const { setting } = snapshot;
  const sections: ReportSection[] = [];

  sections.push({
    title: '場域設定資訊',
    blocks: setting.summary.length
      ? [{ kind: 'keyValue', headers: ['項目', '設定值'], rows: setting.summary }]
      : [note('尚無場域設定資料')],
  });

  sections.push({
    title: setting.pathLossTitle || '場域內無線訊號衰減模型',
    blocks: setting.pathLossEntries.length
      ? [
          {
            kind: 'table',
            columns: ['網路種類', '衰減模型', '模型公式'],
            columnWidths: [16, 24, 60],
            rows: setting.pathLossEntries.map((e) => [
              { text: e.protocolLabel, tone: 'strong' },
              e.modelName,
              e.formulaText,
            ]),
          },
        ]
      : [note('尚無衰減模型設定')],
  });

  sections.push({
    title: setting.bsApTitle || '基站資訊',
    blocks: setting.bsApItems.length
      ? [{ kind: 'keyValue', headers: ['項目', '設定值'], rows: setting.bsApItems }]
      : [note('尚無基站設定資料')],
  });

  return { title: '場域設定', sections };
}

function buildPlanningChapter(snapshot: ReportPanelSnapshot): ReportChapter {
  const sections: ReportSection[] = snapshot.protocols.map((panel) => {
    const groups = panel.planningResult ?? [];
    const rows: ReportCell[][] = [];
    for (const group of groups) {
      for (const card of group.cards) {
        rows.push([
          String(card.order),
          group.title,
          card.targetText,
          {
            text: card.statusText,
            tone: card.status === 'passed' ? 'pass' : card.status === 'failed' ? 'fail' : 'muted',
          },
          card.resultText,
        ]);
      }
    }
    return {
      title: `${panel.protocol} 規劃目標達成情形`,
      blocks: rows.length
        ? [
            {
              kind: 'table',
              columns: ['#', '類別', '規劃目標', '狀態', '規劃結果'],
              columnWidths: [6, 16, 34, 12, 32],
              rows,
            },
          ]
        : [note('未設定規劃目標')],
    };
  });
  return { title: '規劃結果', sections };
}

function buildFieldObjectChapter(
  snapshot: ReportPanelSnapshot,
  fieldObjects: ReportFieldObjectsData,
): ReportChapter {
  const sections: ReportSection[] = [];
  const panels = snapshot.protocols;

  for (const group of dedupeByContent(panels, (p) => [p.existingBsCards, p.plannedBsCards])) {
    const bsLabel = bsLabelFor(group.protocols);
    const prefix = panels.length > 1 && group.protocols.length === 1 ? `${group.protocols[0]} ` : '';
    const blocks: ReportBlock[] = [];
    blocks.push(
      ...cardsToBlocks(
        group.sample.existingBsCards,
        bsLabel,
        snapshot.isSimulation ? undefined : `既有${bsLabel}`,
      ),
    );
    if (!snapshot.isSimulation) {
      // 5G suggestions can add an antenna to an existing station. Each card already names its installation.
      const planned = group.sample.plannedBsCards;
      blocks.push(
        ...(group.protocols.includes('5G')
          ? cardsToBlocks(planned, '安裝項目')
          : cardsToBlocks(planned, bsLabel, `建議${bsLabel}`)),
      );
    }
    sections.push({
      title: `${prefix}${bsLabel}資訊`,
      blocks: blocks.length ? blocks : [note(`目前沒有${bsLabel}資料`)],
    });
  }

  for (const group of dedupeByContent(panels, (p) => [p.existingRisCards, p.plannedRisCards])) {
    const prefix = panels.length > 1 && group.protocols.length === 1 ? `${group.protocols[0]} ` : '';
    const blocks: ReportBlock[] = [];
    if (group.sample.existingRisCards.length) {
      blocks.push({
        kind: 'cardGrid',
        title: snapshot.isSimulation ? undefined : '既有 RIS',
        cards: group.sample.existingRisCards,
      });
    }
    if (!snapshot.isSimulation && group.sample.plannedRisCards.length) {
      blocks.push({ kind: 'cardGrid', title: '建議 RIS', cards: group.sample.plannedRisCards });
    }
    sections.push({
      title: `${prefix}RIS 資訊`,
      blocks: blocks.length ? blocks : [note('目前沒有 RIS 資料')],
    });
  }

  sections.push({
    title: '行動終端',
    blocks: fieldObjects.ueRows.length
      ? [
          {
            kind: 'table',
            columns: ['編號', 'X (m)', 'Y (m)', 'Z (m)'],
            rows: fieldObjects.ueRows,
          },
        ]
      : [note('場域內未放置行動終端')],
  });

  sections.push({
    title: '障礙物',
    blocks: fieldObjects.obstacleRows.length
      ? [
          {
            kind: 'table',
            columns: [
              '編號',
              '類型',
              'X (m)',
              'Y (m)',
              '起始高度 (m)',
              '高度 (m)',
              '長 (m)',
              '寬 (m)',
              '角度 (°)',
              '材質',
            ],
            columnWidths: [7, 9, 9, 9, 11, 9, 9, 9, 9, 19],
            compact: true,
            rows: fieldObjects.obstacleRows,
          },
        ]
      : [note('場域內未放置障礙物')],
  });

  return { title: '場域物件', sections };
}

async function buildPathLossChapter(
  panel: ReportProtocolPanelData,
  set: ReportHeatmapSet | null,
  renderer: ReportPdfService,
  tick: (label: string) => void,
  localize: UiText,
): Promise<ReportChapter> {
  const p = panel.protocol;
  const bsLabel = p === 'Wi-Fi' ? 'AP' : '基站';
  const sections: ReportSection[] = [];

  sections.push({
    title: '場域分析',
    blocks: orNote(cardsToBlocks(panel.fieldCards, '切面'), '尚無場域分析資料'),
  });

  sections.push({
    title: `${bsLabel}分析`,
    blocks: orNote(cardsToBlocks(panel.bsCards, bsLabel), `尚無${bsLabel}分析資料`),
  });

  sections.push({
    title: '終端分析',
    blocks: panel.hasUe
      ? orNote(cardsToBlocks(panel.ueCards, '終端'), '尚無終端分析資料')
      : [note('場域內未放置行動終端')],
  });

  const statsItems: ReportFigureItem[] = [];
  for (const fig of panel.statsFigures) {
    const url = await renderer.renderPlotlyFigure(
      { data: fig.data, layout: fig.layout },
      STATS_FIGURE_SIZE.width,
      STATS_FIGURE_SIZE.height,
    );
    tick(`${p} 統計圖表`);
    if (url) {
      statsItems.push({
        caption: fig.title,
        imageDataUrl: url,
        aspect: STATS_FIGURE_SIZE.height / STATS_FIGURE_SIZE.width,
      });
    }
  }
  sections.push({
    title: '統計資訊',
    blocks: statsItems.length
      ? [{ kind: 'figureGrid', columns: 2, items: statsItems }]
      : [note('尚無統計資料')],
  });

  if (panel.hasObserveAreas) {
    sections.push({
      title: '觀測區域分析',
      blocks: orNote(cardsToBlocks(panel.observeCards, '觀測區域'), '尚無觀測區域分析資料'),
    });
  }

  if (set) {
    sections.push(...(await buildDistributionSections(set, renderer, tick, localize)));
  } else {
    sections.push({ title: '分布圖', blocks: [note('尚無分布圖資料')], pageBreakBefore: true });
  }

  return { title: `${p} 衰減模型運算結果`, sections };
}

async function buildRayTracingChapter(
  snapshot: ReportPanelSnapshot,
  set: ReportHeatmapSet | null,
  renderer: ReportPdfService,
  tick: (label: string) => void,
  localize: UiText,
): Promise<ReportChapter> {
  const sections: ReportSection[] = [];
  const ray = snapshot.ray;
  const protocol = set?.protocol ?? snapshot.protocols[0]?.protocol ?? '5G';

  if (ray) {
    sections.push({
      title: '射線路徑',
      blocks: ray.paths.length
        ? [
            {
              kind: 'table',
              columns: ['#', '發射端', '接收端', '反射次數', '延遲'],
              columnWidths: [8, 26, 26, 16, 24],
              rows: ray.paths.map((row) => [
                String(row.index),
                row.tx,
                row.rx,
                String(row.reflectionCount),
                row.delayText,
              ]),
            },
          ]
        : [note('尚無射線路徑資料')],
    });

    const channelBlocks: ReportBlock[] = [];
    const charts: Array<[string, Record<string, unknown> | null]> = [
      ['通道脈衝響應 (CIR)', ray.cirOption],
      ['通道頻率響應 (CFR)', ray.cfrOption],
    ];
    for (const [caption, option] of charts) {
      if (!option) continue;
      const url = await renderer.renderEchartsOption(option, RAY_CHART_SIZE.width, RAY_CHART_SIZE.height);
      tick('射線通道響應圖');
      if (url) {
        channelBlocks.push({
          kind: 'figure',
          item: { caption, imageDataUrl: url, aspect: RAY_CHART_SIZE.height / RAY_CHART_SIZE.width },
        });
      }
    }
    sections.push({
      title: '通道響應',
      blocks: channelBlocks.length ? channelBlocks : [note('尚無通道響應資料')],
    });
  }

  if (set) {
    sections.push(...(await buildDistributionSections(set, renderer, tick, localize)));
  }

  return { title: `${protocol} 射線追蹤運算結果`, sections };
}

async function buildDistributionSections(
  set: ReportHeatmapSet,
  renderer: ReportPdfService,
  tick: (label: string) => void,
  localize: UiText,
): Promise<ReportSection[]> {
  const sections: ReportSection[] = [];
  const size = resolveHeatmapFigureSize(set.fieldWidth, set.fieldHeight);

  for (const group of set.groups) {
    const blocks: ReportBlock[] = [];
    for (const layer of group.layers) {
      let url: string | null = null;
      let aspect = 1;
      if (layer.sceneImageDataUrl) {
        url = layer.sceneImageDataUrl;
        aspect = layer.sceneImageAspect ?? 0.55;
      } else {
        const figure = buildHeatmapReportFigure(
          layer,
          set.overlay,
          set.fieldWidth,
          set.fieldHeight,
          localize,
        );
        const width = Number(figure.layout.width) || size.width;
        const height = Number(figure.layout.height) || size.height;
        url = await renderer.renderPlotlyFigure(figure, width, height);
        aspect = height / width;
      }
      tick(`${set.protocol} ${group.label}分布圖`);
      if (!url) continue;
      const caption = [
        `${group.label}分布圖`,
        `切面高度 ${formatHeight(layer.sliceHeight)} m`,
        layer.variantLabel ?? '',
      ]
        .filter(Boolean)
        .join('　');
      blocks.push({ kind: 'figure', item: { caption, imageDataUrl: url, aspect } });
    }
    sections.push({
      title: `${group.label}分布圖`,
      pageBreakBefore: true,
      blocks: blocks.length ? blocks : [note(`尚無${group.label}分布圖資料`)],
    });
  }
  return sections;
}

/* ================== Helpers ================== */

function countFigureJobs(snapshot: ReportPanelSnapshot, sets: ReportHeatmapSet[]): number {
  let n = 0;
  for (const panel of snapshot.protocols) n += panel.statsFigures.length;
  if (snapshot.ray) n += (snapshot.ray.cirOption ? 1 : 0) + (snapshot.ray.cfrOption ? 1 : 0);
  for (const set of sets) {
    for (const group of set.groups) n += group.layers.length;
  }
  return n;
}

/**
 * Cards sharing the same label list become one table (row = card);
 * cards with unique label sets fall back to a card grid.
 */
function cardsToBlocks(cards: ReportInfoCard[], firstColumn: string, title?: string): ReportBlock[] {
  if (!cards.length) return [];
  const groups = new Map<string, ReportInfoCard[]>();
  for (const card of cards) {
    const key = card.items.map((i) => i.label).join('\u0001');
    const list = groups.get(key) ?? [];
    list.push(card);
    groups.set(key, list);
  }

  const blocks: ReportBlock[] = [];
  let first = true;
  for (const list of groups.values()) {
    const labels = list[0].items.map((i) => i.label);
    const blockTitle = first ? title : undefined;
    first = false;
    if (labels.length === 0 || labels.length > 9) {
      blocks.push({ kind: 'cardGrid', title: blockTitle, cards: list });
      continue;
    }
    if (list.length === 1 && labels.length > 4) {
      // Key-value tables have no station column. Keep the individual
      // installation title even on the first table of a group.
      const cardTitle = list[0].title;
      blocks.push({
        kind: 'keyValue',
        title: blockTitle && !cardTitle.startsWith(blockTitle) ? `${blockTitle} · ${cardTitle}` : cardTitle,
        headers: ['項目', '數值'],
        rows: list[0].items,
      });
      continue;
    }
    blocks.push({
      kind: 'table',
      title: blockTitle,
      columns: [firstColumn, ...labels],
      columnWidths: [labels.length > 5 ? 16 : 22, ...labels.map(() => 10)],
      compact: labels.length > 5,
      rows: list.map((card) => [{ text: card.title, tone: 'strong' }, ...card.items.map((i) => i.value)]),
    });
  }
  return blocks;
}

function dedupeByContent(
  panels: ReportProtocolPanelData[],
  pick: (p: ReportProtocolPanelData) => unknown,
): Array<{ protocols: ResultProtocolKey[]; sample: ReportProtocolPanelData }> {
  const out: Array<{ key: string; protocols: ResultProtocolKey[]; sample: ReportProtocolPanelData }> = [];
  for (const panel of panels) {
    const key = JSON.stringify(pick(panel));
    const hit = out.find((g) => g.key === key);
    if (hit) hit.protocols.push(panel.protocol);
    else out.push({ key, protocols: [panel.protocol], sample: panel });
  }
  return out;
}

function bsLabelFor(protocols: ResultProtocolKey[]): string {
  if (protocols.length === 1) return protocols[0] === 'Wi-Fi' ? 'AP' : '基站';
  return '基站 / AP';
}

function orNote(blocks: ReportBlock[], text: string): ReportBlock[] {
  return blocks.length ? blocks : [note(text)];
}

function note(text: string): ReportBlock {
  return { kind: 'note', text };
}

function formatHeight(h: number): string {
  return Number.isFinite(h) ? String(Math.round(h * 100) / 100) : '—';
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateTime(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function buildFileName(projectName: string, d: Date): string {
  const safe = (projectName || 'project').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
  const stamp = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}`;
  return `${safe}_分析報告_${stamp}.pdf`;
}
