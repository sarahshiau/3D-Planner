import type { ObstacleFieldRow } from '../../../models/field-domain.model';
import { buildReportFieldObjects } from './report/report-field-objects.util';
import type { ReportExportService } from './report/report-export.service';
import { ReportHeatmapBuilder } from './report/report-heatmap.builder';
import type { ReportOverlayObstacle, ReportOverlayPoint } from './report/report.model';
import { ResultHeatmapData } from './result-heatmap-data';
import { readRelativeMeters, readRelativePoint2D } from '../../../utils/api-coordinate.util';
import type { GpsAnchor } from '../../../utils/gps-coordinate.util';
import {
  isRayTracingOutputAvailable,
  type normalizeCompleteCalcResultResponse,
  type ResultProtocolKey,
} from '../../../utils/result-payload.util';
import { readCandidatePoolRows } from '../project/gis-project-history';
import { serializeGisTaskObstacle, type GisTaskObstacleMeasurement } from '../project/gis-task-obstacle';
import type { createGisReportSceneContext, ReportSceneCapture } from '../scene/report-scene-capture';
import { stationInstallPoints } from './station-installs';
import { readGisResultPoint } from './gis-result-point';
import { buildGisReportSnapshot } from './gis-report-snapshot';
import type { ResultPanelDataSource } from './result-panel-data-source';
import type { ResultPanelSelection } from './result-panel-input';

type Result = ReturnType<typeof normalizeCompleteCalcResultResponse>;
type Obstacle = { row: ObstacleFieldRow; entity: ReturnType<typeof serializeGisTaskObstacle> };

interface GisReportInput {
  result: Result;
  protocols: ResultProtocolKey[];
  includeRay: boolean;
  dimensions: { length: number; width: number; sliceHeight: number };
  obstacles: readonly ObstacleFieldRow[];
  measureObstacle(row: ObstacleFieldRow): GisTaskObstacleMeasurement;
  gpsAnchor: GpsAnchor | null;
}

interface GisReportExportRequest extends Omit<GisReportInput, 'includeRay'> {
  projectName: string;
  rayTracingAllowed: boolean;
  panelDataSource: ResultPanelDataSource;
  selection: ResultPanelSelection;
  scene: Omit<Parameters<typeof createGisReportSceneContext>[0], 'width' | 'height' | 'obstacles'>;
}

export function exportGisProjectReport(
  exporter: ReportExportService,
  loadCamera: () => Promise<ReportSceneCapture>,
  request: GisReportExportRequest,
  progress: (ratio: number) => void,
): Promise<void> {
  return exporter.run(async (signal) => {
    const protocols = [...request.protocols];
    const includeRay = request.rayTracingAllowed && isRayTracingOutputAvailable(request.result);
    const { ray, ...panel } = buildGisReportSnapshot(
      request.panelDataSource,
      request.selection,
      request.result,
      protocols,
    );
    // Ray chart options are built for this export and contain ECharts formatter functions.
    // Keep them outside structuredClone, which only accepts serializable values.
    const snapshot = { ...structuredClone(panel), ray: includeRay ? ray : null };
    const report = {
      projectName: request.projectName,
      generatedAt: new Date(),
      snapshot,
      ...prepareGisReportData({ ...request, protocols, includeRay }),
    };
    await exporter.export(
      report,
      async (sets, updateProgress) => {
        if (!request.scene.scene || !request.scene.floor) return;
        const [{ createGisReportSceneContext }, camera] = await Promise.all([
          import('../scene/report-scene-capture'),
          loadCamera(),
        ]);
        signal.throwIfAborted();
        const capture = createGisReportSceneContext({
          ...request.scene,
          obstacles: request.obstacles,
          width: Number(request.dimensions.length),
          height: Number(request.dimensions.width),
        });
        if (capture) await camera.capture(capture, sets, updateProgress, signal);
      },
      progress,
      signal,
    );
  });
}

function obstacleOverlays(obstacles: Obstacle[], anchor: GpsAnchor | null): ReportOverlayObstacle[] {
  const shapes: ReportOverlayObstacle[] = [];
  for (const { row, entity } of obstacles) {
    const relative = readRelativeMeters(entity.position, anchor);
    const cx = relative?.x ?? Number(row.x);
    const cy = relative?.y ?? Number(row.y);
    const sx = Number(row.length) || 0;
    const sy = Number(row.width) || 0;
    const footprint = Array.isArray(entity.footprintPoints) ? entity.footprintPoints : [];
    if (entity.shape === 4 && footprint.length >= 3) {
      shapes.push({
        kind: 'polygon',
        points: footprint.flatMap((point) => {
          const local = readRelativePoint2D(point, anchor);
          return local ? [[local.x, local.y] as [number, number]] : [];
        }),
      });
    } else if (entity.shape === 1 || entity.shape === 2) {
      shapes.push({ kind: 'circle', cx, cy, r: Math.max(sx, sy) / 2 });
    } else if (sx > 0 && sy > 0 && Number.isFinite(cx) && Number.isFinite(cy)) {
      shapes.push({ kind: 'rect', cx, cy, sx, sy, angleDeg: Number(row.angle) || 0 });
    }
  }
  return shapes;
}

export function prepareGisReportData(input: GisReportInput) {
  const { result, protocols, includeRay, dimensions, gpsAnchor } = input;
  const obstacles: Obstacle[] = [];
  for (const row of input.obstacles) {
    try {
      obstacles.push({ row, entity: serializeGisTaskObstacle(input.measureObstacle(row)) });
    } catch (error) {
      console.warn('[Report] skip obstacle', row.id, error);
    }
  }
  const obstacleShapes = obstacleOverlays(obstacles, gpsAnchor);
  const resultInput = result?.input ?? {};
  const toPoints = (rows: unknown, prefix: string): ReportOverlayPoint[] =>
    (Array.isArray(rows) ? rows : [])
      .map((row, index) => readGisResultPoint(row, gpsAnchor, prefix, index))
      .filter((point): point is ReportOverlayPoint => !!point);
  const heatmapSets = new ReportHeatmapBuilder(dimensions).build(
    result,
    protocols,
    includeRay,
    (protocol) => {
      const isWifi = protocol === 'Wi-Fi';
      const output =
        new ResultHeatmapData({
          protocol,
          engine: 'pathLoss',
          sliceHeight: dimensions.sliceHeight,
        }).getActiveProtocolOutput(result) ?? {};
      const chosen = isWifi ? (output.chosenApList ?? output.chosenBsList) : output.chosenBsList;
      const existing = (isWifi ? (chosen?.defaultAp ?? chosen?.defaultBs) : chosen?.defaultBs) ?? [];
      const candidates = isWifi
        ? (chosen?.plannedAp ?? chosen?.candidateAp ?? chosen?.candidateBs)
        : stationInstallPoints(chosen);
      const inputExisting = (isWifi ? resultInput.apList?.defaultAp : resultInput.bsList?.defaultBs) ?? [];
      const prefix = isWifi ? 'AP' : 'BS';
      return {
        obstacles: obstacleShapes,
        existingBs: toPoints(existing.length > 0 ? existing : inputExisting, prefix),
        suggestedBs: toPoints(
          Array.isArray(candidates) ? candidates : readCandidatePoolRows(candidates),
          prefix,
        ),
        ris: toPoints(
          [
            ...(resultInput.risList?.defaultRis ?? []),
            ...(output.chosenRisList?.plannedRis ?? output.chosenRisList?.candidateRis ?? []),
          ],
          'RIS',
        ),
        ue: toPoints(resultInput.ueList, 'UE'),
        bsLabel: isWifi ? 'AP' : '基站',
      };
    },
  );
  return { heatmapSets, fieldObjects: buildReportFieldObjects(result, obstacles, gpsAnchor) };
}
