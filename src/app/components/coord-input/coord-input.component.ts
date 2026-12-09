import { TranslateModule } from '@ngx-translate/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { GpsAnchor, gpsToRelative, relativeToGps, RelativeMeters } from 'src/app/utils/gps-coordinate.util';

export type CoordInputMode = 'relative' | 'gps';

@Component({
  standalone: true,
  imports: [TranslateModule, CommonModule, FormsModule],
  selector: 'app-coord-input',
  templateUrl: './coord-input.component.html',
  styleUrls: ['./coord-input.component.scss'],
})
export class CoordInputComponent implements OnChanges {
  @Input() label = '位置';
  @Input() variant: 'field' | 'menu' = 'field';
  /** 換物件時重設輸入模式，避免沿用上一個物件的 GPS 草稿。 */
  @Input() objectKey = '';
  @Input() x = 0;
  @Input() y = 0;
  @Input() z = 0;
  @Input() showZ = true;
  @Input() zLabel = 'Z';
  @Input() originLat: number | null = null;
  @Input() originLon: number | null = null;
  @Input() originAlt = 0;

  @Input() mode: CoordInputMode = 'relative';

  @Output() relativeChange = new EventEmitter<RelativeMeters>();
  @Output() modeChange = new EventEmitter<CoordInputMode>();
  gpsLat = '';
  gpsLon = '';
  gpsAlt = '';

  get anchorReady(): boolean {
    return Number.isFinite(Number(this.originLat)) && Number.isFinite(Number(this.originLon));
  }

  setMode(mode: CoordInputMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.modeChange.emit(mode);
    if (mode === 'gps') {
      this.writeDraftFromRelative();
    }
  }

  onRelativeAxis(axis: 'x' | 'y' | 'z', value: number | string | null): void {
    const next = this.currentRelative();
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    next[axis] = parsed;
    this.relativeChange.emit(next);
  }

  onGpsField(key: 'lat' | 'lon' | 'alt', value: number | string | null): void {
    const text = value == null || value === '' ? '' : String(value);
    if (key === 'lat') this.gpsLat = text;
    if (key === 'lon') this.gpsLon = text;
    if (key === 'alt') this.gpsAlt = text;
    if (!this.anchorReady) return;

    const lat = Number(this.gpsLat);
    const lon = Number(this.gpsLon);
    const alt = Number(this.gpsAlt);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return;

    const anchor = this.anchor;
    if (!anchor) return;
    const relative = gpsToRelative(
      { lat, lon, alt: Number.isFinite(alt) ? alt : 0 },
      anchor
    );
    const current = this.currentRelative();
    this.relativeChange.emit({
      x: relative.x,
      y: relative.y,
      z: this.showZ ? relative.z : current.z,
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['objectKey'] && !changes['objectKey'].firstChange) {
      this.gpsLat = '';
      this.gpsLon = '';
      this.gpsAlt = '';
    }
    if (changes['mode'] && this.mode === 'gps') {
      this.writeDraftFromRelative();
    }
    this.refreshGpsDraftIfNeeded();
  }

  private get anchor(): GpsAnchor | null {
    const originLat = Number(this.originLat);
    const originLon = Number(this.originLon);
    if (!Number.isFinite(originLat) || !Number.isFinite(originLon)) return null;
    const originAlt = Number(this.originAlt);
    return {
      originLat,
      originLon,
      originAlt: Number.isFinite(originAlt) ? originAlt : 0,
    };
  }

  private currentRelative(): RelativeMeters {
    return {
      x: Number(this.x) || 0,
      y: Number(this.y) || 0,
      z: Number(this.z) || 0,
    };
  }

  private refreshGpsDraftIfNeeded(): void {
    if (this.mode !== 'gps' || !this.anchor) return;
    const next = relativeToGps(this.currentRelative(), this.anchor);
    const draftLat = Number(this.gpsLat);
    const draftLon = Number(this.gpsLon);
    const draftAlt = Number(this.gpsAlt);
    const close =
      Number.isFinite(draftLat) &&
      Math.abs(draftLat - next.lat) < 1e-6 &&
      Number.isFinite(draftLon) &&
      Math.abs(draftLon - next.lon) < 1e-6 &&
      (!this.showZ || (Number.isFinite(draftAlt) && Math.abs(draftAlt - next.alt) < 0.05));
    if (!close) {
      this.writeDraft(next.lat, next.lon, next.alt);
    }
  }

  private writeDraftFromRelative(): void {
    const anchor = this.anchor;
    if (!anchor) {
      this.gpsLat = '';
      this.gpsLon = '';
      this.gpsAlt = '';
      return;
    }
    const gps = relativeToGps(this.currentRelative(), anchor);
    this.writeDraft(gps.lat, gps.lon, gps.alt);
  }

  private writeDraft(lat: number, lon: number, alt: number): void {
    this.gpsLat = Number.isFinite(lat) ? lat.toFixed(7) : '';
    this.gpsLon = Number.isFinite(lon) ? lon.toFixed(7) : '';
    this.gpsAlt = Number.isFinite(alt) ? alt.toFixed(2) : '';
  }
}
