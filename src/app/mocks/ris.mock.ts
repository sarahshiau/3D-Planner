import {
  RisApi,
  RisMaterialApi,
  RisProfileApi,
  RisRawDataApi,
  RisPatternRaw,
  RisRadiationRawRow,
} from '../models/ris.model';

export const MOCK_RIS_LIST: RisApi[] = [
  {
    risID: 2,
    risName: 'protorype',
    type: 'Active',
    frequency: [25800, 26700],
    materialId: 2,
    materialName: 'Crystal-Liquid',
    manufacturer: 'prototype',
    elementNumber: [242, 137],
    elementSize: [2, 2],
    property: 'default',
    risEnergy: 0,
    risCost: 0,
  },
  {
    risID: 8,
    risName: 'New_RIS',
    type: 'passive',
    frequency: [27000, 285000],
    materialId: 4,
    materialName: 'Glass Epoxy',
    manufacturer: 'AATest_ITRI',
    elementNumber: [15, 10],
    elementSize: [30, 30],
    property: 'customized',
    risEnergy: 20,
    risCost: 20,
  },
  {
    risID: 16,
    risName: 'FR4_RIS2',
    type: 'Passive',
    frequency: [27000, 29000],
    materialId: 4,
    materialName: 'Glass Epoxy',
    manufacturer: 'AU',
    elementNumber: [64, 64],
    elementSize: [10, 10],
    property: 'customized',
    risEnergy: 50,
    risCost: 18000,
  },
  {
    risID: 23,
    risName: '5545',
    type: 'Passive',
    frequency: [25000, 28000],
    materialId: 1,
    materialName: 'PIN-diode',
    manufacturer: '4864',
    elementNumber: [242, 137],
    elementSize: [10, 10],
    property: 'customized',
    risEnergy: 0,
    risCost: 0,
  },
];

export const MOCK_RIS_MATERIALS: RisMaterialApi[] = [
  { id: 1, name: 'PIN-diode' },
  { id: 2, name: 'Crystal-Liquid' },
  { id: 3, name: 'CMOS' },
  { id: 4, name: 'Glass Epoxy' },
];

export const MOCK_RIS_PROFILES_BY_RISID: Record<number, RisProfileApi[]> = {
  2: [
    {
      profileID: 2,
      profileName: 'P001001',
      incHorizontal: [0, 0],
      incVertical: [90, 90],
      refHorizontal: 0,
      refVertical: 90,
      refCoefficient: 1.1,
    },
    {
      profileID: 3,
      profileName: 'P001002',
      incHorizontal: [0, 0],
      incVertical: [90, 90],
      refHorizontal: 0,
      refVertical: 60,
      refCoefficient: 7.61,
    },
  ],
  8: [
    {
      profileID: 5,
      profileName: 'pattern_RIS',
      incHorizontal: [0, 360],
      incVertical: [0, 180],
      refHorizontal: 45,
      refVertical: 0,
      refCoefficient: -15,
    },
  ],
};

export function makeRisKey(risID: number, profileID: number): string {
  return `${risID}:${profileID}`;
}

// Minimal demo rawdata for UI wiring (pattern table / preview).
// In Phase B we will replace this with xlsx parsing or API call.
function buildDemoPatternRaw(rows: number, cols: number): RisPatternRaw {
  const out: RisPatternRaw = {};
  for (let r = 0; r < rows; r++) {
    const row: number[] = [];
    for (let c = 0; c < cols; c++) {
      // simple checkerboard-ish pattern for demo
      row.push((r + c) % 3 === 0 ? 1 : 0);
    }
    out[String(r)] = row;
  }
  return out;
}

function buildDemoRadiationRaw(n: number): RisRadiationRawRow[] {
  const out: RisRadiationRawRow[] = [];
  for (let i = 0; i < n; i++) {
    const azAngle = i;
    const elAngle = i <= 180 ? i : 0;
    const az =
      40 +
      55 * Math.pow(Math.cos(((azAngle - 180) * Math.PI) / 180), 2) +
      18 * Math.pow(Math.cos(((azAngle - 60) * Math.PI) / 180), 4);
    const el =
      elAngle <= 180
        ? 40 +
          55 * Math.pow(Math.cos(((elAngle - 28) * Math.PI) / 180), 2) +
          15 * Math.pow(Math.cos(((elAngle - 75) * Math.PI) / 180), 4)
        : 0;
    out.push([i, az, el]);
  }
  return out;
}

export const MOCK_RIS_RAWDATA_BY_KEY: Record<string, RisRawDataApi> = {
  [makeRisKey(2, 2)]: {
    rowElement: 10,
    columnElement: 15,
    patternRaw: buildDemoPatternRaw(10, 15),
    radiationRaw: buildDemoRadiationRaw(360),
  },
  [makeRisKey(2, 3)]: {
    rowElement: 10,
    columnElement: 15,
    patternRaw: buildDemoPatternRaw(10, 15),
    radiationRaw: buildDemoRadiationRaw(360),
  },
  [makeRisKey(8, 5)]: {
    rowElement: 10,
    columnElement: 15,
    patternRaw: buildDemoPatternRaw(10, 15),
    radiationRaw: buildDemoRadiationRaw(360),
  },
};
