import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, firstValueFrom, from, map } from 'rxjs';
import { AuthService } from './auth.service';
import { environment } from 'src/environments/environment';

export type PathlossProperty = 'default' | 'customized';

export interface PathlossApiDto {
  id: number;
  name: string;
  distancePowerLoss: number;
  floorPenetrationLoss: number;
  property: PathlossProperty;
}

export interface PathlossUpsertDraft {
  id?: number;
  name: string;
  distancePowerLoss: number;
  floorPenetrationLoss: number;
  property?: PathlossProperty;
}

type PathlossUpsertLike = Omit<PathlossUpsertDraft, 'property'> & {
  property?: string;
};

export interface PathlossDeleteDraft {
  id: number;
  name: string;
}

export interface PathlossRow {
  id: number;
  name: string;
  distancePowerLoss: number;
  floorPenetrationLoss: number;
  property: PathlossProperty;
  formula: string;
  __uiKey: string;
  __uiStatus: 'idle' | 'uploading' | 'error';
}

@Injectable({ providedIn: 'root' })
export class PathLossModelService {
  private readonly baseUrl = `${environment.apiUrl}/api`;

  constructor(private http: HttpClient, private auth: AuthService) {}

  private getSession(): string {
    return this.auth.getSessionInfo();
  }

  private extractArray(res: any): any[] {
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.result)) return res.result;
    if (Array.isArray(res?.rows)) return res.rows;
    return [];
  }

  private normalizeAnyToDto(raw: any): PathlossApiDto {
    if (!raw) {
      return this.normalizeDto({});
    }

    const propertyRaw = String(
      raw.property ?? raw.Property ?? raw.modelProperty ?? 'customized'
    ).toLowerCase();

    const property: PathlossProperty = propertyRaw === 'default' ? 'default' : 'customized';

    const candidate = {
      id: raw.id ?? raw.ID ?? raw.pathlossID ?? raw.pathLossModelID ?? raw.pathLossModelId,
      name: raw.name ?? raw.Name ?? raw.modelName,
      distancePowerLoss:
        raw.distancePowerLoss ??
        raw.DistancePowerLoss ??
        raw.distance_power_loss ??
        raw.pathLossExponent,
      floorPenetrationLoss:
        raw.floorPenetrationLoss ??
        raw.FloorPenetrationLoss ??
        raw.fieldLoss ??
        raw.FieldLoss ??
        raw.field_loss ??
        raw.shadowLoss,
      property,
    };

    return this.normalizeDto(candidate);
  }

  private normalizeDto(dto: Partial<PathlossApiDto>): PathlossApiDto {
    const propertyRaw = String(dto.property ?? 'customized').toLowerCase();
    const property: PathlossProperty = propertyRaw === 'default' ? 'default' : 'customized';

    const id = Number(dto.id ?? 0);
    const distancePowerLoss = Number(dto.distancePowerLoss ?? 0);
    const floorPenetrationLoss = Number(dto.floorPenetrationLoss ?? 0);

    return {
      id: Number.isFinite(id) ? id : 0,
      name: String(dto.name ?? '-'),
      distancePowerLoss: Number.isFinite(distancePowerLoss) ? distancePowerLoss : 0,
      floorPenetrationLoss: Number.isFinite(floorPenetrationLoss) ? floorPenetrationLoss : 0,
      property,
    };
  }

  mapDtoToRow(dto: PathlossApiDto): PathlossRow {
    return {
      id: dto.id,
      name: dto.name,
      distancePowerLoss: dto.distancePowerLoss,
      floorPenetrationLoss: dto.floorPenetrationLoss,
      property: dto.property,
      formula: `Ltotal = 20 log10 f + ${dto.distancePowerLoss} log10 d + ${dto.floorPenetrationLoss} - 28`,
      __uiKey: `pathloss_${dto.id}`,
      __uiStatus: 'idle',
    };
  }

  private safeParseJsonText(text: unknown): any | null {
    if (typeof text !== 'string') return null;
    const trimmed = text.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
      return null;
    }
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }

  private buildError(action: string, err: any): Error {
    const status = err?.status != null ? ` status=${err.status}` : '';
    const message = err?.error?.msg ?? err?.message ?? 'Unknown error';
    const rawError = err?.error;
    const detail =
      typeof rawError === 'string'
        ? rawError
        : rawError && typeof rawError === 'object'
          ? JSON.stringify(rawError)
          : '';
    const detailText = detail ? ` detail=${detail}` : '';
    return new Error(`[PathlossModelService] ${action} failed.${status} msg=${message}${detailText}`);
  }

  formatError(err: any): string {
    if (typeof err === 'string') return err;
    const hasHttpErrorPayload = !!(err as any)?.error;
    if (err instanceof Error && !hasHttpErrorPayload) return err.message;
    return this.buildError('request', err).message;
  }

  requestCatalog(session: string): Observable<unknown> {
    return this.http.get(`${this.baseUrl}/getPathLossModel/${session}`);
  }

  async getList(sessionOverride?: string): Promise<PathlossApiDto[]> {
    const session = sessionOverride ?? this.getSession();
    try {
      const res = await firstValueFrom(this.requestCatalog(session));
      const list = this.extractArray(res);
      return list
        .map(raw => this.normalizeAnyToDto(raw))
        .map(dto => this.normalizeDto(dto));
    } catch (err) {
      throw this.buildError('getPathLossModel', err);
    }
  }

  async getPathLossModelList(sessionOverride?: string): Promise<PathlossRow[]> {
    const list = await this.getList(sessionOverride);
    return list.map(dto => this.mapDtoToRow(dto));
  }

  async addPathLossModel(
    draft: PathlossUpsertDraft,
    sessionOverride?: string
  ): Promise<{ insertId: number; msg: string }> {
    const session = sessionOverride ?? this.getSession();
    const url = `${this.baseUrl}/addPathLossModel/${session}`;
    const normalized = this.normalizeDto({ ...draft, property: draft.property ?? 'customized' });

    const payload = {
      name: normalized.name,
      distancePowerLoss: normalized.distancePowerLoss,
      floorPenetrationLoss: normalized.floorPenetrationLoss,
      property: normalized.property,
    };
    const body = JSON.stringify(payload);
    const headers = new HttpHeaders({ 'Content-Type': 'application/json' });

    try {
      const res = await firstValueFrom(
        this.http.post(url, body, { headers }) as any
      );
      const parsed = this.safeParseJsonText(res);
      return {
        insertId: parsed?.insertId ?? 0,
        msg: parsed?.msg ?? String(res ?? 'OK'),
      };
    } catch (err) {
      throw this.buildError('addPathLossModel', err);
    }
  }

  async updatePathLossModel(
    draft: PathlossUpsertDraft,
    sessionOverride?: string
  ): Promise<{ msg: string }> {
    const session = sessionOverride ?? this.getSession();
    const url = `${this.baseUrl}/updatePathLossModel/${session}`;
    const normalized = this.normalizeDto({ ...draft, property: draft.property ?? 'customized' });

    const payload = {
      id: Number(draft.id ?? 0),
      name: normalized.name,
      distancePowerLoss: normalized.distancePowerLoss,
      floorPenetrationLoss: normalized.floorPenetrationLoss,
    };
    const body = JSON.stringify(payload);
    const headers = new HttpHeaders({ 'Content-Type': 'application/json' });

    try {
      const res = await firstValueFrom(
        this.http.put(url, body, { headers, responseType: 'text' as const }) as any
      );
      const parsed = this.safeParseJsonText(res);
      return {
        msg: parsed?.msg ?? String(res ?? 'OK'),
      };
    } catch (err) {
      throw this.buildError('updatePathLossModel', err);
    }
  }

  async deletePathLossModel(
    draft: PathlossDeleteDraft,
    sessionOverride?: string
  ): Promise<{ msg: string }> {
    const sessionId = sessionOverride ?? this.getSession();
    const url = `${this.baseUrl}/deletePathLossModel/${draft.id}/${sessionId}`;

    try {
      const res = await firstValueFrom(this.http.delete(url));
      return {
        msg: String(res ?? 'OK'),
      };
    } catch (err) {
      if ((err as { status?: number })?.status === 409) throw err;
      throw this.buildError('deletePathLossModel', err);
    }
  }

  getPathLossModels(): Observable<PathlossRow[]> {
    return from(this.getPathLossModelList());
  }

  add(payload: PathlossUpsertLike): Observable<void> {
    return from(this.addPathLossModel(payload as PathlossUpsertDraft)).pipe(map(() => undefined));
  }

  update(payload: PathlossUpsertLike): Observable<void> {
    return from(this.updatePathLossModel(payload as PathlossUpsertDraft)).pipe(map(() => undefined));
  }

  delete(id: number, name = ''): Observable<void> {
    return from(this.deletePathLossModel({ id, name })).pipe(map(() => undefined));
  }

  async calculateFromFile(
    session: string,
    args: { id?: number; file: File; name: string; sha256sum: string; property: 'customized' }
  ): Promise<{ id: number; msg: string }> {
    const sessionId = session || this.getSession();
    const url = `${this.baseUrl}/calculatePathLossModel/${sessionId}`;

    const formData = new FormData();
    // Omitting id creates a model. Never turn an invalid replacement into an import.
    if ('id' in args) {
      const id = args.id;
      if (id == null || !Number.isSafeInteger(id) || id <= 0) {
        throw new RangeError('Invalid path loss model id');
      }
      formData.append('id', String(id));
    }
    formData.append('file', args.file);
    formData.append('name', args.name);
    formData.append('sha256sum', args.sha256sum);
    formData.append('property', args.property);

    // Preserve the HTTP status and the server's validation code/message for the upload dialog.
    const res = await firstValueFrom(this.http.post<{ id: number; msg: string }>(url, formData));
    return { id: Number(res?.id), msg: res?.msg ?? '' };
  }
}
