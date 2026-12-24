import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { catchError, from, map, Observable, switchMap, throwError } from 'rxjs';
import { environment } from 'src/environments/environment';
import { AuthService } from './auth.service';
import { AntennaApiDto } from '../models/antenna/antenna.api.dto';
import { AntennaRow } from '../models/antenna/antenna.ui.model';
import { AntennaUpsertDraft } from '../models/antenna/antenna.draft';
import { parseAntennaFileMetadata } from '../utils/antenna-excel.util';
import { resolveAntennaTypeLabel } from '../models/existing-bs-settings.helper';

export type AntennaUploadDomainError =
  | { kind: 'band_invalid'; code: string; messageKey: string }
  | { kind: 'port_invalid'; code: string; messageKey: string }
  | { kind: 'band_and_port_invalid'; code: string; messageKey: string }
  | { kind: 'unknown'; code?: string; messageKey: string };

// ===== [AP][WP-A1][DTO] getAntennaRawData =====
export interface AntennaRawDataPortDto {
  portName: string;
  portGain: number;
  frequency: number;
  pattern: number[][];
}

export interface AntennaRawDataResponseDto {
  antennaType: string;
  antennaName: string;
  model?: string;
  manufacturer?: string;
  band?: number[];
  rawData: AntennaRawDataPortDto[];
}

@Injectable({ providedIn: 'root' })
export class AntennaService {
  private readonly apiUrl = `${environment.apiUrl}/api`;
  constructor(private http: HttpClient, private auth: AuthService) {}

  private getSession(): string {
    return this.auth.getSessionInfo();
  }

  private buildSessionPath(pathAfterApi: string, sessionOverride?: string): string {
    const sessionId = sessionOverride ?? this.getSession();
    return `${this.apiUrl}/${pathAfterApi}/${sessionId}`;
  }

  /** 取得天線列表 (GET) */
  getAntennas(sessionOverride?: string): Observable<AntennaRow[]> {
    const url = this.buildSessionPath('getAntenna', sessionOverride);

    return this.http.get<any>(url).pipe(
      map(res => this.extractArray(res)),
      map(list => list.map(raw => this.normalizeAnyToDto(raw))),
      map(list => list.map(dto => this.mapDtoToRow(this.normalizeDto(dto))))
    );
  }

  /** 取得天線列表（完整 DTO，供 EditScene 預載） */
  getAntennasAsDto(sessionOverride?: string): Observable<AntennaApiDto[]> {
    const url = this.buildSessionPath('getAntenna', sessionOverride);

    return this.http.get<any>(url).pipe(
      map(res => this.extractArray(res)),
      map(list => list.map((raw: any) => this.normalizeAnyToDto(raw))),
      map(list => list.map((dto: Partial<AntennaApiDto>) => this.normalizeDto(dto)))
    );
  }

  
  /** 允許後端回傳多種包裝格式：[] / {data:[]} / {result:[]} */
  private extractArray(res: any): any[] {
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.result)) return res.result;
    if (Array.isArray(res?.rows)) return res.rows;
    return [];
  }

  private normalizeProperty(raw: any): 'default' | 'customized' {
    const property = String(raw?.property ?? '').trim().toLowerCase();
    if (property === 'default' || property === 'customized') return property;

    const isCustom = raw?.is_custom ?? raw?.isCustom;
    if (isCustom != null) {
      const flag = String(isCustom).trim().toLowerCase();
      if (flag === '1' || flag === 'true') return 'customized';
      if (flag === '0' || flag === 'false') return 'default';
    }

    const user = String(raw?.user ?? '').trim().toLowerCase();
    if (user === 'default' || user === 'system') return 'default';

    return 'customized';
  }

  /**
   * 允許後端字段命名不一致（legacy / camelCase 混用），先轉成 AntennaApiDto
   * - antennaID / antennaId
   * - antennaName / name
   * - antennaType / type
   * - manufacturer / vendor
   * - availableFrequency / availableFrequencies
   * - portID / portId
   */
  private normalizeAnyToDto(raw: any): AntennaApiDto {
    if (!raw) {
      return this.normalizeDto({});
    }

    const antennaID =
      raw.antennaID ?? raw.antennaId ?? raw.id ?? 0;

    const antennaName =
      raw.antennaName ?? raw.name ?? '(unnamed)';

    const antennaType =
      raw.antennaType ?? raw.type ?? 'Unknown';

    const manufacturer =
      raw.manufacturer ?? raw.vendor ?? '-';

    const model =
      raw.model ?? '-';

    const protocol =
      raw.protocol ?? raw.network ?? '';

    // band: prefer raw.band ([start,end]) else derive from freqStart/freqEnd
    let band: any = raw.band;
    if (!Array.isArray(band) || band.length !== 2) {
      const s = Number(raw.freqStartMHz ?? raw.freqStart ?? raw.bandStart ?? 0);
      const e = Number(raw.freqEndMHz ?? raw.freqEnd ?? raw.bandEnd ?? 0);
      band = [s, e];
    }

    const af = raw.availableFrequencies ?? raw.availableFrequency ?? [];
    const availableFrequencies = Array.isArray(af)
      ? af.map((x: any) => ({
          frequency: x.frequency ?? null,
          frequencyId: x.frequencyId ?? x.frequencyID ?? x.frequency_id ?? null,
          ports: Array.isArray(x.ports)
            ? x.ports.map((p: any) => ({
                portId: Number(p.portId ?? p.portID ?? p.id ?? 0),
                portName: String(p.portName ?? p.name ?? ''),
                portGain: Number(p.portGain ?? p.gain ?? 0),
              }))
            : [],
        }))
      : [];

    return {
      antennaID: Number(antennaID),
      antennaName: String(antennaName),
      antennaType: String(antennaType),
      manufacturer: String(manufacturer),
      model: String(model),
      band: [Number(band[0] ?? 0), Number(band[1] ?? 0)],
      protocol: String(protocol),
      property: this.normalizeProperty(raw),
      user: String(raw.user ?? 'unknown'),
      availableFrequencies,
    };
  }

  private normalizeDto(dto: Partial<AntennaApiDto>): AntennaApiDto {
    const bandValue = Array.isArray(dto.band) && dto.band.length === 2 ? dto.band : [0, 0];

    return {
      antennaID: dto.antennaID ?? 0,
      antennaType: dto.antennaType ?? 'Unknown',
      antennaName: dto.antennaName ?? '(unnamed)',
      model: dto.model ?? '-',
      manufacturer: dto.manufacturer ?? '-',
      band: [bandValue[0], bandValue[1]],
      protocol: dto.protocol ?? '5G',
      property: this.normalizeProperty(dto),
      user: dto.user ?? 'unknown',
      availableFrequencies: dto.availableFrequencies ?? [],
    };
  }

  private mapDtoToRow(dto: AntennaApiDto): AntennaRow {
    const typeLabel = resolveAntennaTypeLabel(dto.antennaType) || '未知';

    return {
      id: dto.antennaID,
      name: dto.antennaName,
      type: typeLabel,
      freqMHz: `${dto.band[0]} ~ ${dto.band[1]}`,
      network: dto.protocol,
      count: this.countPorts(dto),
      model: dto.model,
      vendor: dto.manufacturer,
      property: dto.property,
    };
  }

  private countPorts(dto: AntennaApiDto): number {
    const ports = new Set<string>();
    for (const frequency of dto.availableFrequencies ?? []) {
      for (const [index, port] of (frequency.ports ?? []).entries()) {
        const name = port.portName?.trim();
        ports.add(name ? 'name:' + name : 'id:' + (port.portId ?? index));
      }
    }
    return ports.size;
  }

  // ===== [AP][WP-A1][API] getAntennaRawData =====
  getAntennaRawData(antennaId: number, sessionOverride?: string): Observable<AntennaRawDataResponseDto> {
    const sessionId = sessionOverride ?? this.auth.getSessionInfo();
    return this.http.get<AntennaRawDataResponseDto>(
      `${this.apiUrl}/getAntennaRawData/${antennaId}/${sessionId}`
    );
  }

  private normalizeProtocol(protocol: string): string {
    const raw = String(protocol ?? '').trim();
    if (raw === 'Wi-Fi' || raw.toLowerCase() === 'wifi') {
      return 'Wi-Fi';
    }
    return raw;
  }

  private normalizeAntennaType(antennaType: string): string {
    const raw = String(antennaType ?? '').trim();
    if (raw === 'Omnidirectional' || raw === '全向') return '全向';
    if (raw === 'Directional' || raw === '指向') return '指向';
    return raw;
  }

  /** Parse upload metadata from antenna pattern Excel (B1 port names, B2 frequencies). */
  private async extractAntennaUploadMetadataFromFile(file: File): Promise<{
    portNames: string[];
    freqStartMHz: number;
    freqEndMHz: number;
  }> {
    const parsed = await parseAntennaFileMetadata(file);

    if (parsed.ok === false) {
      throw new Error(`[AntennaService] invalid antenna Excel: ${parsed.reason}`);
    }

    return parsed.metadata;
  }

  private mergeDraftWithFileMetadata(
    draft: AntennaUpsertDraft,
    metadata: { portNames: string[]; freqStartMHz: number; freqEndMHz: number }
  ): AntennaUpsertDraft {
    return {
      ...draft,
      freqStartMHz: metadata.freqStartMHz,
      freqEndMHz: metadata.freqEndMHz,
      ports: metadata.portNames.length,
    };
  }

  private buildUploadFormData(
    draft: AntennaUpsertDraft,
    file: File,
    sha256sum: string
  ): FormData {
    const formData = new FormData();

    const stringifyForUpload = (value: unknown): string => {
      if (Array.isArray(value) || (value !== null && typeof value === 'object')) {
        return JSON.stringify(value);
      }
      return String(value ?? '');
    };

    formData.append('file', file, file.name);
    formData.append('antennaName', String(draft.antennaName ?? ''));
    formData.append('sha256sum', String(sha256sum ?? ''));
    formData.append('antennaType', this.normalizeAntennaType(draft.antennaType));
    formData.append(
      'band',
      JSON.stringify([Number(draft.freqStartMHz), Number(draft.freqEndMHz)])
    );
    formData.append('protocol', this.normalizeProtocol(draft.protocol));
    formData.append('ports', String(Math.max(Number(draft.ports ?? 0), 1)));
    formData.append('model', String(draft.model ?? ''));
    formData.append('manufacturer', String(draft.manufacturer ?? ''));

    if (draft.antennaID != null) {
      // YAML: required field name is antennaId (not antennaID)
      formData.append('antennaId', stringifyForUpload(Number(draft.antennaID)));
    }

    return formData;
  }

  private buildUpdateMetadataFormData(draft: AntennaUpsertDraft): FormData {
    const formData = new FormData();
    formData.append('antennaId', String(Number(draft.antennaID ?? 0)));
    formData.append('antennaName', String(draft.antennaName ?? ''));
    formData.append('antennaType', this.normalizeAntennaType(draft.antennaType));
    formData.append('model', String(draft.model ?? ''));
    formData.append('manufacturer', String(draft.manufacturer ?? ''));
    if (draft.protocol != null && String(draft.protocol).trim() !== '') {
      formData.append('protocol', this.normalizeProtocol(draft.protocol));
    }
    return formData;
  }

  private mapUploadErrorToDomainError(err: any): AntennaUploadDomainError {
    const code = String(err?.error?.statusCode ?? '');
    const msg = String(err?.error?.msg ?? err?.message ?? '');

    if (code === '400_007' || code === '422_005') {
      return { kind: 'band_invalid', code, messageKey: 'antenna.add.band_invalid' };
    }
    if (code === '400_008' || code === '422_006') {
      return { kind: 'port_invalid', code, messageKey: 'antenna.add.port_invalid' };
    }
    if (code === '400_009') {
      return { kind: 'unknown', code, messageKey: 'antenna.add.protocol_invalid' };
    }
    if (code === '400_010') {
      return { kind: 'unknown', code, messageKey: 'antenna.add.sha256_mismatch' };
    }
    if (code === '422_007') {
      return {
        kind: 'band_and_port_invalid',
        code,
        messageKey: 'antenna.add.band_and_port_invalid',
      };
    }

    console.error('[AntennaService] upload failed', { status: Number(err?.status) });

    return { kind: 'unknown', code: code || undefined, messageKey: 'antenna.add.failed' };
  }

  public uploadAntenna(session: string, draft: AntennaUpsertDraft, file: File, sha256sum: string): Observable<any> {
    const url = this.buildSessionPath('uploadAntenna', session);

    return from(this.extractAntennaUploadMetadataFromFile(file)).pipe(
      switchMap((metadata) => {
        const mergedDraft = this.mergeDraftWithFileMetadata(draft, metadata);
        const formData = this.buildUploadFormData(mergedDraft, file, sha256sum);
                return this.http.post(url, formData);
      }),
      catchError((err: any) => {
        if (err instanceof Error && err.message.startsWith('[AntennaService]')) {
          return throwError(() => err);
        }
        const domainError = this.mapUploadErrorToDomainError(err);
        return throwError(() => domainError);
      })
    );
  }

  updateAntenna(
    draft: AntennaUpsertDraft,
    file?: File,
    sha256sum?: string
  ): Observable<any> {
    const url = this.buildSessionPath('updateAntenna');

    if (draft.antennaID == null) {
      return throwError(() => new Error('[AntennaService] updateAntenna requires draft.antennaID'));
    }

    if (!file) {
      const formData = this.buildUpdateMetadataFormData(draft);
      return this.http.put(url, formData);
    }

    if (!sha256sum) {
      return throwError(() => new Error('[AntennaService] updateAntenna requires sha256sum when file is provided'));
    }

    return from(this.extractAntennaUploadMetadataFromFile(file)).pipe(
      switchMap((metadata) => {
        const mergedDraft = this.mergeDraftWithFileMetadata(draft, metadata);
        const formData = this.buildUploadFormData(mergedDraft, file, sha256sum);
        return this.http.put(url, formData);
      })
    );
  }

  // ===== [Antenna][Delete][API][FIX] =====
  deleteAntenna(antennaId: number) {
    const sessionId = this.auth.getSessionInfo();
    const url = `${this.apiUrl}/deleteAntenna/${antennaId}/${sessionId}`;
        return this.http.delete(url);
  }
}
