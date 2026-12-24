import { readCandidatePoolRows } from '../project/gis-project-history';
import { sourceText, type UiText } from '../../../utils/ui-text';

type ResultAntenna = { id?: number; candidateId?: number; position?: unknown };
type ResultStation = {
  id?: number;
  bsId?: number;
  txPower?: number;
  antenna?: ResultAntenna[];
  position?: unknown;
  candidateId?: number;
};
type ChosenStations = { plannedBs?: ResultStation[]; defaultBs?: ResultStation[]; candidateBs?: unknown };

export interface StationInstall {
  kind: 'bs' | 'das';
  stationId: number;
  station: ResultStation;
  antennas: ResultAntenna[];
}

// One new station can have several antenna locations. Each addition to an
// existing station is a separate installation. Original antennas stay out.
export function stationInstalls(chosen?: ChosenStations | null): StationInstall[] {
  if (!chosen) return [];
  const planned: ResultStation[] = Array.isArray(chosen.plannedBs)
    ? chosen.plannedBs
    : readCandidatePoolRows(chosen.candidateBs);
  const result: StationInstall[] = planned.map((station, index) => ({
    kind: 'bs',
    stationId: station.id ?? station.bsId ?? index + 1,
    station,
    antennas: Array.isArray(station.antenna) ? station.antenna : [],
  }));
  for (const [index, station] of (chosen.defaultBs ?? []).entries()) {
    for (const [i, antenna] of (station.antenna ?? []).entries()) {
      if (antenna.candidateId == null) continue;
      result.push({
        kind: 'das',
        stationId: station.id ?? station.bsId ?? index + 1,
        station,
        antennas: [{ ...antenna, id: antenna.id ?? i + 1 }],
      });
    }
  }
  return result;
}

export function installTitle(install: StationInstall, localize: UiText = sourceText): string {
  return install.kind === 'das'
    ? localize('基站 {{id}} 加裝天線 {{antenna}}', { id: install.stationId, antenna: install.antennas[0].id })
    : localize('建議基站 {{id}}', { id: install.stationId });
}

export function stationInstallPoints(chosen?: ChosenStations | null, localize: UiText = sourceText) {
  return stationInstalls(chosen).flatMap((install) => {
    const { station, antennas, stationId, kind } = install;
    const locations = antennas.length ? antennas : [station];
    return locations.map((location, i) => ({
      ...location,
      position: location.position ?? station.position,
      stationId,
      antennaId: antennas.length ? (location.id ?? i + 1) : undefined,
      candidateId: location.candidateId ?? station.candidateId,
      txPower: station.txPower,
      kind,
      title: installTitle(install, localize),
    }));
  });
}
