import { buildStoreTaskAntennaInBsFromRow } from '../../../builders/bs-legacy-serializer';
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
  antennaNo?: number;
  modelId?: number;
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
  const patch = buildExistingBsSettingsPatch(change, row);
  if (
    row &&
    change.antennaId != null &&
    change.antennaId > 0 &&
    (row.restoredAntennas?.length === 0 ||
      (Array.isArray(row.restoredAp?.['antenna']) && !row.restoredAp['antenna'].length))
  ) {
    patch.restoredAntennas = [
      {
        ...buildStoreTaskAntennaInBsFromRow({ ...row, ...patch }),
        id: 1,
        modelId: change.antennaId,
      },
    ];
  }
  field.updateExistingBs(change.rowId, patch);
}

// In legacy rows id was the catalog model. Public payloads carry a separate
// antenna id, scoped to the transmitter. Never renumber a restored antenna.
function stationAntennas(row: ExistingBsFieldRow) {
  const saved = row.restoredAntennas ?? row.restoredAp?.['antenna'];
  const entries: Record<string, unknown>[] =
    Array.isArray(saved) && saved.length ? saved : [buildStoreTaskAntennaInBsFromRow(row)];
  return entries.map((entry, index) => ({
    ...entry,
    id: Number(entry['modelId'] == null ? index + 1 : (entry['id'] ?? index + 1)),
    modelId: Number(entry['modelId'] ?? entry['id'] ?? row.antennaId),
  }));
}

export function antennaChoices(row: ExistingBsFieldRow) {
  return stationAntennas(row).map((entry: Record<string, unknown>) => {
    const angle = entry['angle'] as Record<string, unknown> | undefined;
    const position = entry['position'] as Record<string, unknown> | undefined;
    return {
      number: Number(entry['id']),
      modelId: Number(entry['modelId']),
      installation: String(entry['installation'] ?? position?.['installation'] ?? 'Customized'),
      antennaGain: Number(entry['gain'] ?? 0),
      antennaTheta: Number(angle?.['thetaDeg'] ?? angle?.['theta'] ?? 0),
      antennaPhi: Number(angle?.['phiDeg'] ?? angle?.['phi'] ?? 0),
      antennaAngleMode: angle?.['fixed'] ? ('custom' as const) : ('system' as const),
    };
  });
}

export function applyFieldAntennaSettings(
  field: FieldDomainStoreService,
  change: AntennaSettingsConfirmPayload,
): void {
  const row = field.snapshot.existingBs.find((item) => item.id === change.rowId);
  if (!row) return;
  const items = stationAntennas(row);
  const id = change.antennaNo ?? items[0].id;
  const index = items.findIndex((item) => item.id === id);
  const installation = installationNames[change.installation];
  const angle = {
    theta: Number(change.theta),
    phi: Number(change.phi),
    fixed: change.angleMode === 'custom',
  };
  const gain = Number(change.gain);
  const antenna = {
    ...(index >= 0 ? items[index] : buildStoreTaskAntennaInBsFromRow(row)),
    id,
    modelId: change.modelId ?? (items[index] ?? items[0]).modelId,
    installation,
    angle,
    gain,
  };
  if (index >= 0) items[index] = antenna;
  else items.push(antenna);
  field.updateExistingBs(row.id, {
    restoredAntennas: items,
    ...(row.restoredAp && { restoredAp: { ...row.restoredAp, antenna: items } }),
    ...(index === 0 && {
      antennaId: antenna.modelId,
      placementConfig: { installation, angle },
      antennaRuntime: {
        selectedFrequency: null,
        selectedFrequencyId: null,
        selectedPortId: null,
        selectedPortName: '',
        ...row.antennaRuntime,
        selectedPortGain: gain,
      },
    }),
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
    insHorizontal:
      change.installation === 'custom'
        ? change.installHorizontalAngle
        : (candidate.angle ?? candidate.insHorizontal ?? 0),
    insVertical:
      change.installation === 'ceiling'
        ? 90
        : change.installation === 'wall'
          ? 0
          : change.installVerticalAngle,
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

export class SceneAntennaSettings {
  constructor(private readonly field: FieldDomainStoreService) {}

  read(row: ExistingBsFieldRow | CandidateBsFieldRow, antennaNo = 0) {
    if (row.category === 'candidateBs') return { number: 1, row, variant: 'placeable' as const };
    const choices = antennaChoices(row);
    const number = antennaNo || choices[0].number;
    const selected = choices.find((item) => item.number === number);
    return { number, row: { ...row, ...selected, addingAntenna: !selected }, variant: 'full' as const };
  }

  reserveNumber(rowId: string): number {
    const row = this.field.snapshot.existingBs.find((item) => item.id === rowId);
    const ids = new Set(row ? stationAntennas(row).map((item) => item.id) : []);
    let next = Math.max(0, ...ids) + 1;
    if (next > 2147483647) {
      next = 1;
      while (ids.has(next)) next++;
    }
    return next;
  }

  apply(change: AntennaSettingsConfirmPayload, antennaNo: number): void {
    if (this.field.snapshot.candidateBs.some((row) => row.id === change.rowId)) {
      this.field.updateCandidateBs(change.rowId, { installation: installationNames[change.installation] });
      return;
    }
    applyFieldAntennaSettings(this.field, { ...change, antennaNo: change.antennaNo ?? antennaNo });
  }
}
