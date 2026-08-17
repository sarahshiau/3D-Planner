import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import {
  MaterialApiDto,
  MaterialRow,
  AddMaterialPayload,
  UpdateMaterialPayload,
  MaterialCoefficientFields,
} from '../models/material.model';
import { AuthService } from './auth.service';
import { environment } from 'src/environments/environment';

@Injectable({
  providedIn: 'root',
})
export class MaterialService {
  private apiBase = `${environment.apiUrl}/api`;

  constructor(private http: HttpClient, private authService: AuthService) {}

  /**
   * 取得材質列表（不去重）
   * - 納入所有材質，不管是 property === 'default' 或 'customized'
   * - 前端 UI 需要顯示全部可選項
   */
  getMaterials(): Observable<MaterialRow[]> {
    const sessionToken = this.authService.getSessionInfo();

    return this.http.get<MaterialApiDto[]>(
      `${this.apiBase}/getObstacle/${sessionToken}`
    ).pipe(
      map((list) => this.normalizeAndMapToRows(list))
    );
  }

  /**
   * 新增材質
   */
  addMaterial(payload: AddMaterialPayload): Observable<void> {
    const sessionToken = this.authService.getSessionInfo();
    const url = `${this.apiBase}/addObstacle/${sessionToken}`;
    
    return this.postTextJson(url, payload).pipe(map(() => void 0));
  }

  /**
   * 更新材質
   */
  updateMaterial(payload: UpdateMaterialPayload): Observable<void> {
    const sessionToken = this.authService.getSessionInfo();
    const url = `${this.apiBase}/updateObstacle/${sessionToken}`;
    return this.http.put(url, payload).pipe(map(() => void 0));
  }

  /**
   * 刪除材質
   */
  deleteMaterial(id: number, name: string): Observable<void> {
    const sessionToken = this.authService.getSessionInfo();
    const url = `${this.apiBase}/deleteObstacle/${id}/${sessionToken}`;

    return this.http.delete(url).pipe(map(() => void 0));
  }

  /**
   * Legacy-compatible POST helper
   * - Content-Type: application/json
   * - Body: JSON.stringify(payload)
   * - responseType: 'text'
   * 避免後端多餘 JSON.parse 導致 "Unexpected token o in JSON at position 1"
   */
  private postTextJson(url: string, payload: any): Observable<string> {
    const headers = {
      'Content-Type': 'application/json',
    };
    const body = JSON.stringify(payload);
    
    return this.http.post(url, body, {
      headers,
      responseType: 'text',
    });
  }

  private normalizeAndMapToRows(list: MaterialApiDto[]): MaterialRow[] {
    return (list ?? []).map((dto) => this.mapDtoToRow(this.normalizeDto(dto)));
  }

  private normalizeNullableNumber(raw: unknown): number | null {
    if (raw === null || raw === undefined || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }

  private normalizeCoefficients(dto: MaterialApiDto | Record<string, any>): MaterialCoefficientFields {
    return {
      relativePermittivityA: this.normalizeNullableNumber(dto?.relativePermittivityA),
      relativePermittivityB: this.normalizeNullableNumber(dto?.relativePermittivityB),
      conductivityC: this.normalizeNullableNumber(dto?.conductivityC),
      conductivityD: this.normalizeNullableNumber(dto?.conductivityD),
      frequencyMinGhz: this.normalizeNullableNumber(dto?.frequencyMinGhz),
      frequencyMaxGhz: this.normalizeNullableNumber(dto?.frequencyMaxGhz),
    };
  }

  private normalizeIsOutdoor(raw: unknown): boolean {
    return raw === true || raw === 1 || raw === '1' || raw === 'true';
  }

  private normalizeDto(dto: MaterialApiDto): MaterialApiDto {
    const decayRaw = (dto as any)?.decayCoefficient;
    const decayNumber = Number(decayRaw);

    return {
      ...dto,
      ...this.normalizeCoefficients(dto),
      decayCoefficient: Number.isFinite(decayNumber) ? decayNumber : 0,
      property: dto?.property === 'default' ? 'default' : 'customized',
      isOutdoor: this.normalizeIsOutdoor(dto?.isOutdoor),
    };
  }

  /**
   * DTO → UI Row 轉換
   */
  private mapDtoToRow(dto: MaterialApiDto): MaterialRow {
    return {
      id: dto.id,
      name: dto.name,
      decay: dto.decayCoefficient,
      property: dto.property,
      isOutdoor: !!dto.isOutdoor,
      ...this.normalizeCoefficients(dto),
    };
  }
}
