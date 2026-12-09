import type { CandidateBsFieldRow, ExistingBsFieldRow } from '../../../models/field-domain.model';
import {
  buildExistingBsSettingsPatch,
  type ExistingBsSettingsConfirmPayload,
} from '../../../models/existing-bs-settings.helper';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import {
  normalizeDefaultPathLossModel,
  normalizeProjectNetworkType,
  primaryPathLossModelId,
} from '../../../utils/default-path-loss-model.util';
import type { FieldSettings } from './field-settings';

type Installation = 'custom' | 'ceiling' | 'wall';
const installationNames = { custom: 'Customized', ceiling: 'Ceiling', wall: 'Hanging' };

export interface AntennaSettingsConfirmPayload {
  rowId: string;
  installation: Installation;
  theta: number;
  phi: number;
  gain: number;
  angleMode: 'system' | 'custom';
}

export interface IntelligentPanelSettingsConfirmPayload {
  rowId: string;
  risId: number | null;
  profileId: number | null;
  installHorizontalAngle: number;
  installVerticalAngle: number;
  installation?: Installation;
}

export interface ZonePathlossConfirmPayload {
  rowId: string;
  pathLossModelId: number | null;
}

export function applyExistingBsSettings(
  field: FieldDomainStoreService,
  change: ExistingBsSettingsConfirmPayload,
): void {
  const row = field.snapshot.existingBs.find((item) => item.id === change.rowId) ?? null;
  field.updateExistingBs(change.rowId, buildExistingBsSettingsPatch(change, row));
}

export function applyFieldAntennaSettings(
  field: FieldDomainStoreService,
  change: AntennaSettingsConfirmPayload,
): void {
  const row = field.snapshot.existingBs.find((item) => item.id === change.rowId);
  field.updateExistingBs(change.rowId, {
    placementConfig: {
      installation:
        installationNames[change.installation] ?? row?.placementConfig?.installation ?? 'Customized',
      angle: {
        theta: Number(change.theta),
        phi: Number(change.phi),
        fixed: row?.placementConfig?.angle?.fixed ?? false,
      },
    },
    antennaRuntime: {
      ...(row?.antennaRuntime ?? {
        selectedFrequency: null,
        selectedFrequencyId: null,
        selectedPortId: null,
        selectedPortName: '',
      }),
      selectedPortGain: Number(change.gain),
    },
  });
}

function risConfiguration(change: IntelligentPanelSettingsConfirmPayload) {
  const risId = change.risId == null ? null : Number(change.risId);
  const profileId = change.profileId == null ? null : Number(change.profileId);
  return { risId, risID: risId, profileId, profileID: profileId };
}

export function applyExistingRisSettings(
  field: FieldDomainStoreService,
  change: IntelligentPanelSettingsConfirmPayload,
): void {
  const insHorizontal = Number(change.installHorizontalAngle ?? 0);
  const insVertical = Number(change.installVerticalAngle ?? 0);
  field.updateIntelligentPanel(change.rowId, {
    ...risConfiguration(change),
    insHorizontal,
    installHorizontalAngle: insHorizontal,
    insVertical,
    installVerticalAngle: insVertical,
  });
}

export function applySceneRisSettings(
  field: FieldDomainStoreService,
  change: IntelligentPanelSettingsConfirmPayload,
): void {
  const candidate = field.snapshot.candidateRis.find((row) => row.id === change.rowId);
  if (!candidate) {
    applyExistingRisSettings(field, change);
    return;
  }
  const installation = change.installation && installationNames[change.installation];
  field.updateCandidateRis(change.rowId, {
    ...risConfiguration(change),
    installation: installation ?? candidate.installation ?? 'Hanging',
  });
}

export function readZonePathLossSettings(
  field: FieldDomainStoreService,
  settings: FieldSettings,
  rowId: string | null,
) {
  const zones = field.snapshot.zones;
  const selected = zones.find((row) => row.id === rowId);
  const network = normalizeProjectNetworkType(settings.networkType);
  const model = normalizeDefaultPathLossModel(settings.defaultPathLossModel, network);
  const primary = primaryPathLossModelId(model);
  return {
    rows: selected ? [selected] : [...zones],
    defaultModelId: Number.isFinite(primary) && primary > 0 ? primary : 1,
  };
}

export function applyZonePathLossSettings(
  field: FieldDomainStoreService,
  changes: readonly ZonePathlossConfirmPayload[],
): void {
  for (const { rowId, pathLossModelId } of changes) field.updateZone(rowId, { pathLossModelId });
}

type AntennaDraft = Pick<AntennaSettingsConfirmPayload, 'installation' | 'angleMode' | 'gain'>;

export class SceneAntennaSettings {
  private readonly drafts = new Map<string, { nextNo: number; entries: Record<number, AntennaDraft> }>();

  constructor(private readonly field: FieldDomainStoreService) {}

  read(row: ExistingBsFieldRow | CandidateBsFieldRow, antennaNo: number) {
    const number = Number.isFinite(antennaNo) && antennaNo > 0 ? Math.floor(antennaNo) : 1;
    const draft = this.drafts.get(row.id)?.entries[number];
    return {
      number,
      row: draft
        ? {
            ...row,
            antennaInstallation: draft.installation,
            antennaGain: draft.gain,
            antennaAngleMode: draft.angleMode,
          }
        : row,
      variant: this.field.snapshot.candidateBs.some((item) => item.id === row.id)
        ? ('placeable' as const)
        : ('full' as const),
    };
  }

  reserveNumber(rowId: string): number {
    const state = this.drafts.get(rowId) ?? { nextNo: 1, entries: {} };
    state.nextNo++;
    this.drafts.set(rowId, state);
    return state.nextNo;
  }

  apply(change: AntennaSettingsConfirmPayload, antennaNo: number): void {
    if (this.field.snapshot.candidateBs.some((row) => row.id === change.rowId)) {
      this.field.updateCandidateBs(change.rowId, {
        installation: installationNames[change.installation] ?? 'Customized',
      });
      return;
    }
    const state = this.drafts.get(change.rowId) ?? { nextNo: 1, entries: {} as Record<number, AntennaDraft> };
    state.entries[antennaNo] = {
      installation:
        change.installation === 'ceiling' || change.installation === 'wall' ? change.installation : 'custom',
      angleMode: change.angleMode === 'custom' ? 'custom' : 'system',
      gain: Number(change.gain) || 0,
    };
    if (antennaNo > state.nextNo) state.nextNo = antennaNo;
    this.drafts.set(change.rowId, state);
  }
}
