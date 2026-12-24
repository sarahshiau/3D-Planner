import type { RisRawDataApi } from '../models/ris.model';

/** The catalog stores [columns, rows]. A sheet reports each independently. */
export function checkRisDimensions(data: RisRawDataApi, dimensions?: readonly number[] | null): void {
  // Older catalog entries do not declare an expected array size.
  const [columns, rows] = dimensions ?? [0, 0];
  const errors: string[] = [];
  if (rows > 0 && data.rowElement !== rows) {
    errors.push('列數不符，預期 ' + rows + ' 列，實際 ' + data.rowElement + ' 列');
  }
  if (columns > 0 && data.columnElement !== columns) {
    errors.push('欄數不符，預期 ' + columns + ' 欄，實際 ' + data.columnElement + ' 欄');
  }
  if (errors.length) throw new Error(errors.join('。'));
}
