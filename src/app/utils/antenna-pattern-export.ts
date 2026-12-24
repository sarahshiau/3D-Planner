import * as XLSX from 'xlsx';
import type { AntennaRawDataResponseDto } from '../services/antenna.service';

// One sheet per physical port and frequency, matching ITRI_antenna_template.xlsx.
export function antennaPatternWorkbook(data: AntennaRawDataResponseDto): Blob {
  const book = XLSX.utils.book_new();
  const ports = new Set<string>();
  if (!data?.rawData?.length) throw new Error('Missing antenna data');
  for (const { portName, frequency, portGain, pattern } of data.rawData) {
    if (!portName?.trim() || !Number.isFinite(frequency) || frequency <= 0 ||
        !Number.isFinite(portGain) || !pattern?.length) throw new Error('Incomplete port');
    ports.add(portName);
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Name', portName],
      ['Frequency (MHz)', frequency],
      ['Gain (dBi)', portGain],
      ['PlaneName', 'Horizontal', null, null, 'Vertical'],
      [null, 'Phi (deg)', 'Gain(dB)', null, 'Theta(deg)', 'Gain(dB)'],
      ...pattern.map(([angle, horizontal, vertical]) => {
        if (![angle, horizontal, vertical].every(Number.isFinite)) throw new Error('Invalid gain sample');
        return [null, angle, horizontal, null, angle, vertical];
      }),
    ]);
    const index = Array.from(ports).indexOf(portName) + 1;
    XLSX.utils.book_append_sheet(book, sheet, 'Port' + index + '_' + frequency + 'MHz');
  }
  return new Blob([XLSX.write(book, { bookType: 'xlsx', type: 'array' })], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
