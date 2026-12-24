export type ObjectiveTargetState = {
  enabled: boolean;
  ratio: number;
  threshold?: number;
  ulMbps?: number;
  dlMbps?: number;
  rows?: unknown[];
};

export type WholeObjectivesState = {
  coverage: ObjectiveTargetState;
  sinr: ObjectiveTargetState;
  rsrp: ObjectiveTargetState;
  throughput: ObjectiveTargetState;
};

export type UeObjectivesState = {
  coverage: ObjectiveTargetState;
  sinr: ObjectiveTargetState;
  throughput: ObjectiveTargetState;
  delay: ObjectiveTargetState;
};

export function defaultWholeObjectives(): WholeObjectivesState {
  return {
    coverage: { enabled: true, ratio: 0.95 },
    sinr: { enabled: false, ratio: 0.95, threshold: 15 },
    rsrp: { enabled: false, ratio: 0.95, threshold: -90 },
    throughput: { enabled: false, ratio: 0.95, ulMbps: 250, dlMbps: 350 },
  };
}

export function defaultUeObjectives(): UeObjectivesState {
  return {
    coverage: { enabled: false, ratio: 0.95 },
    sinr: { enabled: false, ratio: 0.95, threshold: 15 },
    throughput: { enabled: false, ratio: 0.95, ulMbps: 5, dlMbps: 5 },
    delay: { enabled: false, ratio: 0.95, threshold: 5 },
  };
}

export function defaultTddConfig() {
  return {
    duplexMode: 'TDD' as 'TDD' | 'FDD',
    bsTypeDistributed: true,
    antenna: 'ITRI_omni_FR1',
    ulDlRatio: 'D:U=7:3',
    txPowerMin: 10,
    txPowerMax: 24,
    txPowerUnit: 'dBm' as 'dBm' | 'mW',
    centerFreqMHz: 3600,
    // Old TDD projects can carry an independent uplink. New symmetric
    // configurations continue to use their shared set of controls.
    uplink: undefined as { ulCenterFreqMHz: number; ulScsKHz: number; ulBandwidthMHz: number } | undefined,
    spreadFactor: 1,
    scsKHz: 30,
    bandwidthMHz: 100,
    ulLayers: 1,
    dlLayers: 1,
    ulMcsTable: '64QAM-table',
    dlMcsTable: '256QAM-table',
    noiseFigure: 0,
    txGain: 0,
    avgPowerW: 0,
    bsCost: 0,
  };
}

export function defaultFddConfig() {
  return {
    duplexMode: 'FDD' as 'TDD' | 'FDD',

    // 上下行中心頻率
    ulCenterFreqMHz: 3500,
    dlCenterFreqMHz: 3700,

    // 上下行各自的 SCS / BW
    ulScsKHz: 30,
    dlScsKHz: 30,
    ulBandwidthMHz: 100,
    dlBandwidthMHz: 100,

    // 其餘共用欄位
    antenna: 'ITRI_omni_FR1',
    txPowerMin: 10,
    txPowerMax: 24,
    txPowerUnit: 'dBm' as 'dBm' | 'mW',
    spreadFactor: 1,
    ulLayers: 1,
    dlLayers: 1,
    ulMcsTable: '64QAM-table',
    dlMcsTable: '256QAM-table',
    noiseFigure: 0,
    txGain: 0,
    avgPowerW: 0,
    bsCost: 0,
  };
}
