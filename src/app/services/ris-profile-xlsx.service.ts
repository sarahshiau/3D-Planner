import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class RisProfileXlsxService {
  async parse(file: File) {
    if (!/\.(xlsx|xls)$/i.test(file.name)) throw new Error('僅支援 .xlsx/.xls 檔案');
    const buffer = await file.arrayBuffer();
    const { parseRisWorkbookBuffer } = await import('../utils/ris-excel.util');
    return parseRisWorkbookBuffer(buffer);
  }
}
