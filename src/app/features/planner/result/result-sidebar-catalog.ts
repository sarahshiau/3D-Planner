import { EMPTY, catchError, map, of, switchMap, type Observable } from 'rxjs';

export interface ResultPathlossModel {
  pathLossModelId?: unknown;
  modelId?: unknown;
  id?: unknown;
  name?: unknown;
  distancePowerLoss?: unknown;
  floorPenetrationLoss?: unknown;
  fieldLoss?: unknown;
}

export function observeResultPathlossModels(
  sessions: Observable<string | null | undefined>,
  request: (session: string) => Observable<unknown>,
): Observable<ResultPathlossModel[]> {
  return sessions.pipe(
    switchMap((session) =>
      session
        ? request(session).pipe(
            map((response) => (Array.isArray(response) ? response : [])),
            catchError((error) => {
              console.error('[PathLoss] error:', error);
              return of([]);
            }),
          )
        : EMPTY,
    ),
  );
}

function readId(value: unknown): number | null {
  if (typeof value === 'string' && value.trim()) value = Number(value);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function resolveResultPathlossModel(
  models: readonly ResultPathlossModel[],
  modelId: number | null,
): ResultPathlossModel | null {
  if (modelId === null || modelId <= 0) return null;
  return (
    models.find(
      (model) => (readId(model?.pathLossModelId) ?? readId(model?.modelId) ?? readId(model?.id)) === modelId,
    ) ?? null
  );
}

export function risProfileCacheKey(risId: number, profileId: number): string {
  return `${risId}:${profileId}`;
}
