import * as XLSX from 'xlsx';
import { RisRawDataApi, RisRawDataMeta } from '../models/ris.model';

export function parseRisWorkbookBuffer(buffer: ArrayBuffer): RisRawDataApi & { meta: RisRawDataMeta } {
  return parseRisWorkbook(XLSX.read(buffer, { type: 'array' }));
}

function text(sheet: XLSX.WorkSheet, addr: string): string {
  return String(sheet[addr]?.v ?? '').trim();
}

function numeric(sheet: XLSX.WorkSheet, row: number, col: number): number | null {
  const cell = sheet[XLSX.utils.encode_cell({ r: row, c: col })];
  if (!cell || cell.t === 'e' || !['number', 'string'].includes(typeof cell.v)) return null;
  if (String(cell.v).trim() === '') return null;
  const n = Number(cell.v);
  return Number.isFinite(n) ? n : null;
}

export function parseRisWorkbook(workbook: XLSX.WorkBook): RisRawDataApi & { meta: RisRawDataMeta } {
  const labels = ['配置名稱', '水平入射角', '垂直入射角', '水平反射角', '垂直反射角', '反射係數'];
  for (const name of workbook.SheetNames ?? []) {
    const sheet = workbook.Sheets[name];
    if (!sheet || !labels.every((label, i) => text(sheet, `A${i + 2}`).includes(label))) continue;
    const required = [[2, 1], [2, 2], [3, 1], [3, 2], [4, 1], [5, 1], [6, 1]];
    const values = required.map(([r, c]) => numeric(sheet, r, c));
    if (!text(sheet, 'B2') || values.some(v => v === null)) throw new Error('RIS 配置名稱或角度資料不完整');
    const [phiMin, phiMax, thetaMin, thetaMax, phiRefDeg, thetaRefDeg, refCoefficientDb] = values as number[];
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    // Blank cells terminate an index run; zero is valid. Scans stay within the worksheet.
    let header = -1;
    for (let row = 7; row <= Math.min(range.e.r, 50000); row++) {
      if (text(sheet, `A${row + 1}`).includes('輻射場型')) { header = row; break; }
    }
    if (header < 0) throw new Error('RIS 缺少輻射場型表頭');
    let cols = 0, rows = 0;
    while (cols < 5000 && cols + 2 <= range.e.c && numeric(sheet, header, cols + 2) !== null) cols++;
    while (rows < 50000 && rows + header + 1 <= range.e.r && numeric(sheet, rows + header + 1, 1) !== null) rows++;
    if ((cols === 5000 && numeric(sheet, header, cols + 2) !== null) ||
        (rows === 50000 && numeric(sheet, rows + header + 1, 1) !== null)) throw new Error('RIS 場型矩陣索引超過支援範圍');
    if (!cols || !rows || rows * cols > 1000000) throw new Error('RIS 場型矩陣大小無效或超過 1000000 個元件');
    const patternRaw: Record<string, number[]> = {};
    for (let r = 0; r < rows; r++) {
      const row: number[] = [];
      for (let c = 0; c < cols; c++) {
        const value = numeric(sheet, header + 1 + r, 2 + c);
        if (value === null) throw new Error('RIS 場型矩陣含空白或無效數值');
        row.push(value);
      }
      patternRaw[String(r)] = row;
    }
    return {
      rowElement: rows, columnElement: cols, patternRaw,
      radiationRaw: Array.from({ length: 360 }, (_, degree) => [degree, 0, 0]),
      meta: { profileName: text(sheet, 'B2'), phiIncDeg: [phiMin, phiMax], thetaIncDeg: [thetaMin, thetaMax], phiRefDeg, thetaRefDeg, refCoefficientDb },
    };
  }
  throw new Error('找不到 RIS 配置範本工作表');
}
