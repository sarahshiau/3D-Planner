export type AntennaExcelMetadata = {
  portNames: string[];
  freqStartMHz: number;
  freqEndMHz: number;
};

export type AntennaExcelParseResult =
  | { ok: true; metadata: AntennaExcelMetadata }
  | { ok: false; reason: string; sheetNames: string[] };

const ITTRI_SHEET_NAME_PATTERN = /^port(\d+)[_-](\d+)$/i;
const ANT_SHEET_NAME_PATTERN = /^ANT(\d+)_(\d+)$/i;
const GENERIC_SHEET_NAME_PATTERN = /^(.+?)_(\d+)$/i;

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function readCellRaw(ws: any, addr: string): unknown {
  return ws?.[addr]?.v ?? ws?.[addr]?.w ?? null;
}

function readCellText(ws: any, addr: string): string {
  return String(readCellRaw(ws, addr) ?? '').trim();
}

function readFrequency(ws: any): number | null {
  const freq = Number(readCellRaw(ws, 'B2'));
  return Number.isFinite(freq) && freq > 0 ? freq : null;
}

function isItriTemplateSheet(ws: any): boolean {
  return (
    normalizeHeader(readCellRaw(ws, 'A1')) === 'name' &&
    normalizeHeader(readCellRaw(ws, 'A2')) === 'frequency (mhz)' &&
    normalizeHeader(readCellRaw(ws, 'A3')) === 'gain (dbi)' &&
    normalizeHeader(readCellRaw(ws, 'A4')) === 'planename' &&
    normalizeHeader(readCellRaw(ws, 'B5')) === 'phi (deg)' &&
    normalizeHeader(readCellRaw(ws, 'C5')) === 'gain(db)' &&
    normalizeHeader(readCellRaw(ws, 'E5')) === 'theta(deg)' &&
    normalizeHeader(readCellRaw(ws, 'F5')) === 'gain(db)'
  );
}

function isLooseTemplateSheet(ws: any): boolean {
  return (
    normalizeHeader(readCellRaw(ws, 'A1')) === 'name' &&
    normalizeHeader(readCellRaw(ws, 'A2')) === 'frequency (mhz)' &&
    normalizeHeader(readCellRaw(ws, 'A3')) === 'gain (dbi)' &&
    normalizeHeader(readCellRaw(ws, 'A4')) === 'planename'
  );
}

function parsePortIndexFromName(name: string): number | null {
  const portMatch = /port\s*(\d+)/i.exec(name);
  if (portMatch) {
    const port = Number(portMatch[1]);
    return Number.isInteger(port) && port > 0 ? port : null;
  }

  const antMatch = /^ANT(\d+)/i.exec(name);
  if (antMatch) {
    const port = Number(antMatch[1]);
    return Number.isInteger(port) && port > 0 ? port : null;
  }

  return null;
}

function parseSheetNameMeta(sheetName: string): { portIndex: number | null; frequency: number | null } {
  const antMatch = ANT_SHEET_NAME_PATTERN.exec(sheetName);
  if (antMatch) {
    return {
      portIndex: Number(antMatch[1]),
      frequency: Number(antMatch[2]),
    };
  }

  const portMatch = ITTRI_SHEET_NAME_PATTERN.exec(sheetName);
  if (portMatch) {
    return {
      portIndex: Number(portMatch[1]),
      frequency: Number(portMatch[2]),
    };
  }

  const genericMatch = GENERIC_SHEET_NAME_PATTERN.exec(sheetName);
  if (genericMatch) {
    const frequency = Number(genericMatch[2]);
    return {
      portIndex: null,
      frequency: Number.isFinite(frequency) && frequency > 0 ? frequency : null,
    };
  }

  return { portIndex: null, frequency: null };
}

function extractSheetEntry(
  ws: any,
  sheetName: string
): { portName: string; frequency: number } | null {
  if (!ws) return null;

  const contentName = readCellText(ws, 'B1');
  const contentFreq = readFrequency(ws);
  const sheetMeta = parseSheetNameMeta(sheetName);
  const frequency =
    contentFreq ??
    (sheetMeta.frequency != null && sheetMeta.frequency > 0 ? sheetMeta.frequency : null);

  if (frequency == null) return null;

  const portFromName = contentName ? parsePortIndexFromName(contentName) : null;
  const portIndex =
    portFromName ??
    (Number.isInteger(sheetMeta.portIndex) && sheetMeta.portIndex! > 0
      ? sheetMeta.portIndex
      : null);

  let portName = contentName;
  if (!portName && portIndex != null) {
    portName = ANT_SHEET_NAME_PATTERN.test(sheetName) ? `ANT${portIndex}` : `Port-${portIndex}`;
  }
  if (!portName) {
    portName = sheetName;
  }

  return { portName, frequency };
}

function isParseableAntennaSheet(ws: any, sheetName: string): boolean {
  if (isItriTemplateSheet(ws) || isLooseTemplateSheet(ws)) {
    return extractSheetEntry(ws, sheetName) != null;
  }

  return extractSheetEntry(ws, sheetName) != null;
}

export function parseAntennaWorkbookMetadata(wb: any): AntennaExcelParseResult {
  const sheetNames: string[] = wb?.SheetNames ?? [];
  if (!Array.isArray(sheetNames) || sheetNames.length === 0) {
    return { ok: false, reason: 'workbook has no sheets', sheetNames: [] };
  }

  let hasRecognizedSheet = false;
  const portNames: string[] = [];
  const seenPortNames = new Set<string>();
  const frequencies: number[] = [];

  for (const sheetName of sheetNames) {
    const ws = wb.Sheets?.[sheetName];
    if (!ws || !isParseableAntennaSheet(ws, sheetName)) continue;

    hasRecognizedSheet = true;
    const entry = extractSheetEntry(ws, sheetName);
    if (!entry) continue;

    frequencies.push(entry.frequency);
    if (!seenPortNames.has(entry.portName)) {
      seenPortNames.add(entry.portName);
      portNames.push(entry.portName);
    }
  }

  if (!hasRecognizedSheet) {
    return {
      ok: false,
      reason: 'missing template headers',
      sheetNames: sheetNames.slice(0, 10),
    };
  }

  if (portNames.length === 0 || frequencies.length === 0) {
    return {
      ok: false,
      reason: 'missing name/frequency values',
      sheetNames: sheetNames.slice(0, 10),
    };
  }

  return {
    ok: true,
    metadata: {
      portNames,
      freqStartMHz: Math.min(...frequencies),
      freqEndMHz: Math.max(...frequencies),
    },
  };
}
