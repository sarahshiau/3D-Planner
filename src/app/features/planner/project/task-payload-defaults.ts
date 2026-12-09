import { createDefaultPublicSolverConfig } from '../../../utils/solver-config.util';

const legacyEvaluationDefaults = {
  subfield: [],
  field: {
    coverage: { activate: true, ratio: 0.95 },
    rsrp: { activate: true, ratio: [{ areaRatio: 0.95, compliance: 'moreThan', value: -110 }] },
    sinr: { activate: true, ratio: [{ areaRatio: 0.95, compliance: 'moreThan', value: 15 }] },
    throughput: {
      activate: true,
      ratio: [{ areaRatio: 0.95, compliance: 'moreThan', ULValue: 150, DLValue: 200 }],
    },
    subfield: [],
  },
  ue: {
    coverage: { activate: true, ratio: 0.95 },
    sinr: { activate: false, ratio: [] },
    throughput: { activate: false, ratio: [] },
    throughputByDistance: { activate: false, ratio: [] },
    throughputByRsrp: { activate: false, ratio: [] },
  },
};

// These defaults preserve fields used by the legacy task builder and the outgoing request serializers.
export const TASK_REQUEST_DEFAULTS = {
  taskid: '',
  sessionid: '',
  taskName: '78館304_期末',
  mapName: '78館3F_new.png',
  mapProtocol: '5G',
  addFixedBsNumber: 0,
  availableNewBsNumber: 2,
  availableNewRisNumber: 0,
  isBsNumberOptimization: false,
  isRisNumberOptimization: false,
  isSimulation: false,
  maxConnectionNum: 75,
  lteBand: 'n79',
  wifiBand: '',
  geographicalNorth: 0,
  resolution: 1,
  obstacleInfo: '',
  rsrpThreshold: -90,
  rssiThreshold: -70,
  sinrThreshold: 15,
  snrThreshold: 20,
  evaluationFunc: legacyEvaluationDefaults,
  field: { defaultPathLossModel: { '5g': 12, wifi: -1 } },
  solverConfig: createDefaultPublicSolverConfig(),
} as const;

// Preserve the matching timestamp and equipment list on the existing legacy simulation fallback.
export const LEGACY_SIMULATION_REQUEST_DEFAULTS = {
  ...TASK_REQUEST_DEFAULTS,
  createTime: '2026-03-10 10:44:48',
  bsList: {
    defaultBs: [
      {
        ID: 1,
        color: ['hsl(100,98%,68%)', 'hsl(100,98%,48%)'],
        position: [8.8, 19.6, 3],
        protocol: '5G',
        params: {
          txPower: 24,
          powerUnit: 'dbm',
          noiseFigure: 0,
          band: 'n79',
          duplex: {
            isTdd: true,
            isFdd: false,
            tddParam: {
              dl: {
                frameRatio: 70,
                frequency: 4850,
                bandwidth: '100',
                scs: '30',
                mcsTable: '256QAM-table',
                mimo: 1,
              },
              ul: {
                frameRatio: 70,
                frequency: 4850,
                bandwidth: '100',
                scs: '30',
                mcsTable: '64QAM-table',
                mimo: 1,
              },
            },
            fddParam: {},
          },
        },
        antenna: [
          {
            ID: 2,
            position: { coordinate: [8.8, 19.6, 3], installation: 'Customized' },
            gain: 0,
            ulFrequency: 47500,
            dlFrequency: 47500,
            angle: { theta: 0, phi: 0, fixed: false },
          },
        ],
      },
      {
        ID: 2,
        color: ['hsl(200,73%,54%)', 'hsl(200,73%,34%)'],
        position: [25.6, 1.5, 3],
        protocol: '5G',
        params: {
          txPower: 24,
          powerUnit: 'dbm',
          noiseFigure: 0,
          band: 'n79',
          duplex: {
            isTdd: true,
            isFdd: false,
            tddParam: {
              dl: {
                frameRatio: 70,
                frequency: 4850,
                bandwidth: '100',
                scs: '30',
                mcsTable: '256QAM-table',
                mimo: 1,
              },
              ul: {
                frameRatio: 70,
                frequency: 4850,
                bandwidth: '100',
                scs: '30',
                mcsTable: '64QAM-table',
                mimo: 1,
              },
            },
            fddParam: {},
          },
        },
        antenna: [
          {
            ID: 1,
            position: { coordinate: [25.6, 1.5, 3], installation: 'Customized' },
            gain: 0,
            ulFrequency: 3800,
            dlFrequency: 3800,
            angle: { theta: 0, phi: 0, fixed: false },
          },
        ],
      },
    ],
    candidateBs: [],
  },
} as const;

export const GIS_SIMULATION_DEFAULTS = {
  objectiveIndex: 1,
  coverageRatio: 0.95,
  ueCoverageRatio: 0.95,
  sinrRatio: 5,
  throughputRatio: 5,
  ueAvgSinrRatio: 16,
  ueAvgThroughputRatio: 100,
  ueTpByDistanceRatio: 100,
  ueTpByRsrpRatio: 100,
  rsrpThreshold: -90,
  sinrThreshold: 15,
  rssiThreshold: -70,
  snrThreshold: 20,
  maxConnectionNum: 75,
  powerMinRange: 10,
  powerMaxRange: 24,
  tddFrameRatio: 70,
  mctsC: 1.2,
  mctsMimo: 2,
  mctsTemperature: 300,
  mctsTestTime: 300,
  mctsTime: 30,
  mctsTotalTime: 500,
  lteBand: 'n79',
  duplex: 'tdd',
  pathLossModelId: 12,
  useUeCoordinate: 1,
  resolution: 1,
};
