import { TranslateModule } from '@ngx-translate/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import {
  CoordInputComponent,
  type CoordInputMode,
} from '../../../../components/coord-input/coord-input.component';
import type { ObstacleFieldRow } from '../../../../models/field-domain.model';
import type { RelativeMeters } from '../../../../utils/gps-coordinate.util';
import type { ManualGisTransform } from '../../scene/gis-scene-editing';
import type { ContextMenuKind } from '../../scene/gis-scene-targets';

export type ObstacleMenuMetric = 'height' | 'length' | 'width' | 'angle';
export type GisPropertyChange =
  | { kind: 'position'; position: RelativeMeters }
  | { kind: 'metric'; metric: ObstacleMenuMetric; value: number }
  | { kind: 'transform'; property: ManualGisTransform; value: number }
  | { kind: 'yaw'; value: number };

export interface GisContextMenuView {
  apCandidate?: boolean;
  kind: ContextMenuKind | null;
  subtitle: string | null;
  accessPoint?: boolean;
  properties: {
    obstacle: ObstacleFieldRow | null;
    omitsSize: boolean;
    omitsRotation: boolean;
    position: RelativeMeters & { key: string; showZ: boolean; zLabel: string };
    scale: RelativeMeters;
    rotation: RelativeMeters;
    yaw: number;
    originLat: number | null;
    originLon: number | null;
    originAlt: number;
    coordinateMode: CoordInputMode;
  } | null;
}

type ContextMenuItem = { id: string; label: string };
type Point = { x: number; y: number };

@Component({
  standalone: true,
  imports: [TranslateModule, CommonModule, FormsModule, CoordInputComponent],
  selector: 'app-gis-context-menu',
  templateUrl: './gis-context-menu.component.html',
  styleUrls: ['./gis-context-menu.component.scss'],
})
export class GisContextMenuComponent implements OnInit, OnDestroy {
  @Input({ required: true }) readView!: () => GisContextMenuView;
  @Input() sceneHost?: HTMLElement;
  @Input() sceneCanvas?: HTMLCanvasElement;
  @Input() editingStage = false;
  @Output() readonly action = new EventEmitter<string>();
  @Output() readonly headerClosed = new EventEmitter<void>();
  @Output() readonly confirmed = new EventEmitter<void>();
  @Output() readonly cancelled = new EventEmitter<void>();
  @Output() readonly coordinateModeChange = new EventEmitter<CoordInputMode>();
  @Output() readonly propertyChange = new EventEmitter<GisPropertyChange>();
  @ViewChild('floatingMenu') private menuElement?: ElementRef<HTMLDivElement>;

  private readonly itemsByKind: Record<ContextMenuKind, ContextMenuItem[]> = {
    obstacle: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
      { id: 'material', label: '材質設定' },
    ],
    existingBs: [
      { id: 'delete', label: '刪除' },
      { id: 'properties', label: '位置設定' },
      { id: 'duplicate', label: '複製' },
      { id: 'bsParams', label: '基站參數' },
      { id: 'antennaParams', label: '天線參數' },
      { id: 'addAntenna', label: '新增天線' },
    ],
    ris: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
      { id: 'risParams', label: 'RIS參數' },
    ],
    candidateBs: [
      { id: 'delete', label: '刪除' },
      { id: 'properties', label: '位置設定' },
      { id: 'antennaParams', label: '天線參數' },
    ],
    candidateRis: [
      { id: 'delete', label: '刪除' },
      { id: 'properties', label: '位置設定' },
      { id: 'risParams', label: '參數設定' },
    ],
    ue: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
      { id: 'rxPower', label: '接收功率' },
    ],
    observe: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
    ],
    zone: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
      { id: 'zonePathLossModel', label: '分區衰減模型設定' },
    ],
  };

  private readonly cdr = inject(ChangeDetectorRef);
  private mode: 'closed' | 'actions' | 'properties' = 'closed';
  private dragOffset: Point | null = null;
  private reclampFrame?: number;
  position: Point = { x: 0, y: 0 };

  get visible(): boolean {
    return this.mode !== 'closed';
  }

  get propertiesMode(): boolean {
    return this.mode === 'properties';
  }

  ngOnInit(): void {
    window.addEventListener('contextmenu', this.onBrowserContextMenu, true);
  }

  ngOnDestroy(): void {
    this.close();
    window.removeEventListener('contextmenu', this.onBrowserContextMenu, true);
  }

  openAtScenePointer(pointerX: number, pointerY: number): void {
    this.mode = 'actions';
    const rect = this.sceneHost?.getBoundingClientRect();
    this.position = this.clamp(rect ? rect.left + pointerX + 10 : 10, rect ? rect.top + pointerY : 0);
    this.scheduleReclamp();
  }

  openProperties(): void {
    this.mode = 'properties';
    this.position = this.clamp(this.position.x, window.innerHeight / 2 - 150);
    this.scheduleReclamp();
  }

  close(): void {
    this.mode = 'closed';
    this.endDrag();
    if (this.reclampFrame !== undefined) {
      window.cancelAnimationFrame(this.reclampFrame);
      this.reclampFrame = undefined;
    }
  }

  startDrag(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.dragOffset = { x: event.clientX - this.position.x, y: event.clientY - this.position.y };
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('mouseup', this.onMouseUp);
  }

  closeFromHeader(event: MouseEvent): void {
    event.stopPropagation();
    this.headerClosed.emit();
  }

  title(kind: ContextMenuKind | null): string {
    return this.propertiesMode && (kind === 'candidateBs' || kind === 'candidateRis')
      ? '位置設定'
      : '物件參數調整';
  }

  items(kind: ContextMenuKind | null, apCandidate = false): readonly ContextMenuItem[] {
    if (apCandidate) return this.itemsByKind.candidateBs.filter((item) => item.id !== 'antennaParams');
    return kind ? this.itemsByKind[kind] : this.itemsByKind.obstacle.slice(0, 4);
  }

  toNum(value: string): number {
    return parseFloat(value) || 0;
  }

  isCylinder(row: ObstacleFieldRow): boolean {
    return String(row.shape ?? '').toLowerCase() === 'cylinder';
  }

  private readonly onBrowserContextMenu = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable) return;

    const menu = this.menuElement?.nativeElement;
    const path = event.composedPath?.() ?? [];
    if (
      path.some((node) => node === this.sceneHost || node === this.sceneCanvas || node === menu) ||
      this.sceneHost?.contains(target) ||
      menu?.contains(target) ||
      target.closest('.scene-container, .babylon-mount, .floating-menu') ||
      (this.editingStage && this.visible)
    ) {
      event.preventDefault();
    }
  };

  private readonly onMouseMove = (event: MouseEvent): void => {
    if (!this.dragOffset) return;
    event.preventDefault();
    this.position = this.clamp(event.clientX - this.dragOffset.x, event.clientY - this.dragOffset.y);
  };

  private readonly onMouseUp = (event: MouseEvent): void => {
    if (!this.dragOffset) return;
    event.preventDefault();
    this.endDrag();
  };

  private endDrag(): void {
    this.dragOffset = null;
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('mouseup', this.onMouseUp);
  }

  private clamp(x: number, y: number): Point {
    const element = this.menuElement?.nativeElement;
    const width = Math.max(element?.offsetWidth || 0, this.propertiesMode ? 420 : 220);
    const height = Math.max(element?.offsetHeight || 0, this.propertiesMode ? 680 : 260);
    const padding = 12;
    let left = padding;
    let right = window.innerWidth - padding;
    for (const selector of ['app-left-sidebar', '.left-panel']) {
      const rect = document.querySelector(selector)?.getBoundingClientRect();
      if (rect && rect.width > 1 && rect.height > 1) left = Math.max(left, rect.right + padding);
    }
    for (const selector of [
      'app-right-sidebar',
      '.right-panel',
      '.rs-result-panel',
      '.rs-result-shell .rs-result-panel',
    ]) {
      const rect = document.querySelector(selector)?.getBoundingClientRect();
      if (rect && rect.width > 1 && rect.height > 1) right = Math.min(right, rect.left - padding);
    }
    if (right - left < width) {
      left = padding;
      right = window.innerWidth - padding;
    }
    return {
      x: Math.min(Math.max(left, x), Math.max(left, right - width)),
      y: Math.min(Math.max(padding, y), Math.max(padding, window.innerHeight - height - padding)),
    };
  }

  private scheduleReclamp(): void {
    const reclamp = () => {
      if (!this.visible) return;
      this.position = this.clamp(this.position.x, this.position.y);
      this.cdr.detectChanges();
    };
    queueMicrotask(reclamp);
    if (this.reclampFrame !== undefined) window.cancelAnimationFrame(this.reclampFrame);
    this.reclampFrame = window.requestAnimationFrame(() => {
      this.reclampFrame = undefined;
      reclamp();
    });
  }
}
