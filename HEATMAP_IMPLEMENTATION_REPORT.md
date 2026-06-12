# 3D Planner 热力图（Heatmap）实现代码分析

## 📋 概述

本项目的热力图实现跨越多个Angular组件和服务，主要涉及**Babylon.js 3D场景**和**Plotly可视化**。实现了5G/Wi-Fi双网络支持、多种信号指标显示、hover交互和动态范围调整功能。

---

## 📁 核心文件清单

| 文件路径 | 说明 |
|---------|------|
| `src/app/pages/EditScene/EditScene.component.ts` | 主要热力图逻辑、hover交互处理 |
| `src/app/pages/EditScene/components/banner/banner.component.ts` | 热力图模式/协议切换UI控制器 |
| `src/app/pages/EditScene/components/banner/banner.component.html` | 热力图工具栏UI |
| `src/app/pages/EditScene/components/panels/edit-field-panel/edit-field-panel.component.ts` | 网络类型切换事件 |
| `src/app/pages/GLBmap/glbmap.component.ts` | GLB场景中的热力图模式切换 |
| `src/app/utils/result-payload.util.ts` | 协议输出映射（5G/Wi-Fi）、Heatmap Payload转换 |
| `src/app/builders/result-panel.builder.ts` | 结果面板构建（信号品质、RSRP等） |
| `src/app/extractors/subfield-result.extractor.ts` | 分区统计提取（覆盖率、平均SINR/RSRP） |
| `src/app/models/result-panel.model.ts` | 结果面板数据模型 |
| `src/app/pages/ComputeResult/compute-result.component.ts` | 计算结果页面（简单展示） |

---

## 🎯 一、结果页面（ComputeResult）

### 1.1 结果页面组件
**文件**: [src/app/pages/ComputeResult/compute-result.component.ts](src/app/pages/ComputeResult/compute-result.component.ts#L1-L30)

```typescript
export class ComputeResultComponent implements OnInit {
  resultData: any = null;
  loading = false;

  constructor(
    private router: Router,
    private resultDataService: ResultDataService
  ) {}

  ngOnInit(): void {
    // 訂閱結果數據
    const mvpData = this.resultDataService.resultMvp();
    if (mvpData) {
      this.resultData = mvpData;
    }
  }

  onBackClick(): void {
    this.router.navigate(['/editscene']);
  }
}
```

**关键点**:
- 简单的包装组件，通过 `ResultDataService` 获取运算结果
- 暂不包含热力图渲染逻辑（热力图实现在EditScene中）
- HTML模板仅显示JSON格式的原始结果数据

---

## 🎨 二、热力图核心实现（EditScene）

### 2.1 热力图信号（Signal）与数据状态

**文件**: [src/app/pages/EditScene/EditScene.component.ts](src/app/pages/EditScene/EditScene.component.ts#L4390-L4410)

```typescript
// ===== [HEATMAP:TOOLTIP_STATE] =====
// Purpose: Interactive tooltip display (signal-backed for reliable CD on pointer moves)
readonly heatmapTooltip = signal({
  visible: false,
  screenX: 0,
  screenY: 0,
  positionX: 0,
  positionZ: 0,
  value: 0,
  unit: 'dB',
  valueLabel: '訊號強度',
  connectionTarget: '',
});

// ===== [PLOTLY_HEATMAP:STATE] =====
private plotlyHeatmapPlane: Mesh | null = null;
private plotlyHeatmapTexture: DynamicTexture | null = null;
private plotlyHeatmapImageBase64: string | null = null;
private plotlyHeatmapCellSize = 1.0;
private plotlyHeatmapSliceHeight = 1.5;

// ===== [PLOTLY_HEATMAP:HOVER_STATE] =====
private plotlyHoverMeta: {
  min: Vector3;
  max: Vector3;
  nx: number;
  nz: number;
  cellSize: number;
  cellSizeX: number;
  cellSizeZ: number;
  sliceY: number;
} | null = null;

private plotlyHoverZ: number[][] | null = null;
private plotlyHoverUnit: 'dBm' | 'dB' | 'Mbps' | '' = 'dBm';
```

---

## 🖱️ 三、Hover事件处理逻辑

### 3.1 Hover指针追踪设置

**文件**: [src/app/pages/EditScene/EditScene.component.ts](src/app/pages/EditScene/EditScene.component.ts#L14650-L14710)

```typescript
private setupPlotlyHeatmapPointerTracking(): void {
  const scene = this.scene;
  if (!scene) return;

  this.removeHeatmapPointerTracking();

  (this as any).__plotlyHeatmapPointerObserver = scene.onPointerObservable.add((pointerInfo) => {
    if (pointerInfo.type !== PointerEventTypes.POINTERMOVE) return;

    const meta = this.plotlyHoverMeta;
    const zmat = this.plotlyHoverZ;
    if (!meta || !zmat) {
      this.hideHeatmapTooltip();
      return;
    }

    // 交点检测：鼠标位置 -> 热力图平面XZ坐标
    const world = this.intersectHeatmapPlaneXZ(scene);
    if (!world) {
      this.hideHeatmapTooltip();
      this.plotlyLastHoverGridIndex = -1;
      return;
    }

    // 双线性插值采样热力图值
    const sample = this.sampleHeatmapValueAtWorld(meta, zmat, world.x, world.z);
    if (!sample) {
      if (this.distMode === 'coverage') {
        this.clearHoverTimer();
      }
      this.hideHeatmapTooltip();
      this.plotlyLastHoverGridIndex = -1;
      return;
    }

    const { value } = sample;
    this.plotlyLastHoverGridIndex = sample.linearIndex;

    const ev = pointerInfo.event as PointerEvent;
    const screen = this.buildHeatmapTooltipScreenPos(ev.clientX, ev.clientY);
    const valueLabel = this.getTooltipValueLabelByMode(this.distMode);

    // Coverage模式特殊处理
    let connectionTarget = '';
    if (this.distMode === 'coverage') {
      const th = this.coverageThreshold;
      connectionTarget =
        value >= 1
          ? `已覆蓋 (${th})`
          : value <= 0
            ? `未覆蓋 (${th})`
            : '';
    }

    this.pushHeatmapTooltip({
      visible: true,
      screenX: screen.x,
      screenY: screen.y,
      positionX: Math.round(world.x * 100) / 100,
      positionZ: Math.round(world.z * 100) / 100,
      value: Math.round(value * 100) / 100,
      unit: this.plotlyHoverUnit,
      valueLabel,
      connectionTarget,
    });
  });

  console.log('[PlotlyHeatmapPointer] enabled ✓');
}
```

**关键方法详解**：

#### 3.1.1 热力图平面XZ交点检测
```typescript
private intersectHeatmapPlaneXZ(scene: Scene): Vector3 | null {
  // 计算鼠标射线与热力图所在平面的交点
  // 返回世界坐标 {x, z}
}
```

#### 3.1.2 双线性插值采样
**文件**: [src/app/pages/EditScene/EditScene.component.ts](src/app/pages/EditScene/EditScene.component.ts#L14580-L14640)

```typescript
private sampleHeatmapValueAtWorld(
  meta: NonNullable<typeof this.plotlyHoverMeta>,
  zmat: number[][],
  worldX: number,
  worldZ: number
): { i: number; j: number; value: number; linearIndex: number } | null {
  const cellSizeX = (meta as any).cellSizeX ?? meta.cellSize;
  const cellSizeZ = (meta as any).cellSizeZ ?? meta.cellSize;
  if (!cellSizeX || !cellSizeZ) return null;

  // 将世界坐标转换为网格相对坐标
  const relX = (worldX - meta.min.x) / cellSizeX;
  const relZ = (worldZ - meta.min.z) / cellSizeZ;

  const rawI = Math.floor(relX);
  const rawJ = Math.floor(relZ);

  // 处理Y轴反转
  const toGridJ = (rj: number): number => {
    let j = Math.max(0, Math.min(meta.nz - 1, rj));
    const reverseY = (window as any).__hmPlotlyReverseY ?? true;
    if (!reverseY) {
      j = (meta.nz - 1) - j;
    }
    return j;
  };

  const i = Math.max(0, Math.min(meta.nx - 1, rawI));
  const j = toGridJ(rawJ);

  // 读取四个邻近网格点的值
  const readCell = (ii: number, rj: number): number | null => {
    const iiClamped = Math.max(0, Math.min(meta.nx - 1, ii));
    const jj = toGridJ(rj);
    const v = zmat[jj]?.[iiClamped];
    return typeof v === 'number' && !Number.isNaN(v) ? v : null;
  };

  const v00 = readCell(rawI, rawJ);
  if (v00 === null) return null;

  // 计算分数位置（用于插值）
  const fx = Math.max(0, Math.min(1, relX - rawI));
  const fz = Math.max(0, Math.min(1, relZ - rawJ));

  // 双线性插值计算最终值
  const v10 = readCell(rawI + 1, rawJ) ?? v00;
  const v01 = readCell(rawI, rawJ + 1) ?? v00;
  const v11 = readCell(rawI + 1, rawJ + 1) ?? v00;

  const value =
    (1 - fx) * (1 - fz) * v00 +
    fx * (1 - fz) * v10 +
    (1 - fx) * fz * v01 +
    fx * fz * v11;

  return {
    i,
    j,
    value,
    linearIndex: j * meta.nx + i,
  };
}
```

#### 3.1.3 Tooltip位置计算与更新
**文件**: [src/app/pages/EditScene/EditScene.component.ts](src/app/pages/EditScene/EditScene.component.ts#L14530-L14580)

```typescript
private buildHeatmapTooltipScreenPos(clientX: number, clientY: number): { x: number; y: number } {
  const offset = 12;
  return {
    x: Math.min(clientX + offset, window.innerWidth - 260),
    y: Math.min(clientY + offset, window.innerHeight - 160),
  };
}

private pushHeatmapTooltip(patch: {
  visible: boolean;
  screenX?: number;
  screenY?: number;
  positionX?: number;
  positionZ?: number;
  value?: number;
  unit?: string;
  valueLabel?: string;
  connectionTarget?: string;
}): void {
  this.ngZone.run(() => {
    const prev = this.heatmapTooltip();
    const next = {
      visible: patch.visible,
      screenX: patch.screenX ?? prev.screenX,
      screenY: patch.screenY ?? prev.screenY,
      positionX: patch.positionX ?? prev.positionX,
      positionZ: patch.positionZ ?? prev.positionZ,
      value: patch.value ?? prev.value,
      unit: patch.unit ?? prev.unit,
      valueLabel: patch.valueLabel ?? prev.valueLabel,
      connectionTarget: patch.connectionTarget ?? prev.connectionTarget,
    };
    this.heatmapTooltip.set(next);
    this.cdr.detectChanges();
  });
}

private hideHeatmapTooltip(): void {
  this.pushHeatmapTooltip({ visible: false });
}
```

#### 3.1.4 Tooltip值标签映射
**文件**: [src/app/pages/EditScene/EditScene.component.ts](src/app/pages/EditScene/EditScene.component.ts#L14731-L14738)

```typescript
private getTooltipValueLabelByMode(mode: string): string {
  if (mode === 'sinr') return '訊號品質';
  if (mode === 'coverage') return '覆蓋狀態';
  if (mode === 'ul_rate' || mode === 'dl_rate') return '傳輸速率';
  return '訊號強度';
}
```

---

## 🔄 四、网络种类切换处理

### 4.1 Banner组件中的协议切换

**文件**: [src/app/pages/EditScene/components/banner/banner.component.ts](src/app/pages/EditScene/components/banner/banner.component.ts#L1-L150)

```typescript
@Input() resultProtocol: '5G' | 'Wi-Fi' = '5G';
@Input() resultProtocolOptions: Array<'5G' | 'Wi-Fi'> = ['5G'];
@Output() resultProtocolChange = new EventEmitter<'5G' | 'Wi-Fi'>();

onResultProtocolChange(protocol: '5G' | 'Wi-Fi'): void {
  this.resultProtocol = protocol;
  this.resultProtocolChange.emit(protocol);
}
```

**模板UI**: [src/app/pages/EditScene/components/banner/banner.component.html](src/app/pages/EditScene/components/banner/banner.component.html#L18-L28)

```html
<!-- 显示网络切换（5G / Wi-Fi） -->
<div class="control-group protocol-switch" *ngIf="resultProtocolOptions.length > 0">
  <label class="control-label">网络种类</label>
  <select
    class="control-select"
    [ngModel]="resultProtocol"
    (ngModelChange)="onResultProtocolChange($event)"
  >
    <option *ngFor="let p of resultProtocolOptions" [ngValue]="p">{{ p }}</option>
  </select>
</div>
```

### 4.2 EditScene中的协议切换处理

**文件**: [src/app/pages/EditScene/EditScene.component.ts](src/app/pages/EditScene/EditScene.component.ts#L4284-L4300)

```typescript
onResultProtocolChange(protocol: string): void {
  if (protocol !== '5G' && protocol !== 'Wi-Fi') return;
  if (this.resultProtocol === protocol) return;

  // 切換協定：允許抽取範圍同步（讓熱力圖/欄位呈現該協定的實際結果）
  this.allowHeatmapExtractedRangeSync = true;
  this.resultProtocol = protocol;
  this.clearHeatmapRenderCache();  // 清空旧数据缓存
  this.resetCommittedRangesToDefaults();  // 重置范围
  this.syncBannerDynamicRangeFromMode(this.distMode);  // 同步Banner动态范围
  void this.rerenderHeatmapByCurrentControls();  // 重新渲染热力图
}
```

### 4.3 活跃协议输出获取

**文件**: [src/app/pages/EditScene/EditScene.component.ts](src/app/pages/EditScene/EditScene.component.ts#L4238-L4250)

```typescript
private getActiveResultOutputKey(): '5GOutput' | 'WiFiOutput' {
  return resolveResultOutputKey(this.resultProtocol);
}

private getActiveProtocolOutput(result?: any): any {
  const res = result ?? this.lastCompleteCalcResult ?? this.completeCalcResult;
  if (!res) return null;
  const key = this.getActiveResultOutputKey();
  return res[key] ?? res?.output?.[this.resultProtocol] ?? null;
}
```

### 4.4 编辑字段面板中的网络类型切换

**文件**: [src/app/pages/EditScene/components/panels/edit-field-panel/edit-field-panel.component.ts](src/app/pages/EditScene/components/panels/edit-field-panel/edit-field-panel.component.ts#L212-L220)

```typescript
@Output() networkTypeChange = new EventEmitter<ProjectNetworkType>();

onNetworkTypeChange(raw: ProjectNetworkType): void {
  const network = normalizeProjectNetworkType(raw);
  this.fieldSettingsState.networkType = network;
  this.fieldSettingsState.defaultPathLossModel = 
    buildDefaultPathLossModelForNetwork(network);
  this.networkTypeChange.emit(network);
}
```

**EditScene响应**:
```typescript
onFieldNetworkTypeChange(_network: ProjectNetworkType): void {
  this.cancelBsPlacementIfNotAllowedForNetwork();
}
```

---

## 📊 五、热力图模式切换

### 5.1 热力图模式定义

**类型**:
```typescript
type DistributionMode = 'sinr' | 'rsrp' | 'ul_rate' | 'dl_rate' | 'coverage';
```

**支持的模式**:
| 模式 | 标签 | 单位 | 说明 |
|------|------|------|------|
| `sinr` | 訊號品質 | dB | SINR（信号干噪比） |
| `rsrp` | 訊號強度 | dBm | RSRP（参考信号接收功率） |
| `ul_rate` | 上行傳輸速率 | Mbps | 上行吞吐量 |
| `dl_rate` | 下行傳輸速率 | Mbps | 下行吞吐量 |
| `coverage` | 覆蓋狀態 | state | 二元覆盖/未覆盖 |

### 5.2 模式切换处理

**文件**: [src/app/pages/EditScene/EditScene.component.ts](src/app/pages/EditScene/EditScene.component.ts#L13407-L13440)

```typescript
onHeatmapModeChange(mode: string): void {
  // 切換分布圖模式：回到預設值（上方欄位 + 色階範圍）
  this.allowHeatmapExtractedRangeSync = false;
  
  const normalizedMode: DistributionMode =
    mode === 'rsrp' ||
    mode === 'sinr' ||
    mode === 'ul_rate' ||
    mode === 'dl_rate' ||
    mode === 'coverage'
      ? mode
      : 'rsrp';

  this.distMode = normalizedMode;
  this.heatmapMode = normalizedMode;
  this.heatmapCurrentMode = normalizedMode;
  
  // 重置范围到默认值
  this.resetCommittedRangesToDefaults();
  this.syncBannerDynamicRangeFromMode(normalizedMode);

  if (this.distMode === 'coverage') {
    this.showPlotlyHeatmapPlaneAndColorbar();
    this.hidePlotlyColorbarOnly();
    this.rerenderHeatmapByCurrentControls();
    return;
  }

  this.showPlotlyHeatmapPlaneAndColorbar();
  this.showPlotlyColorbarHost();
  this.disposeCoverageOverlay();
  this.rerenderHeatmapByCurrentControls();
}
```

### 5.3 Banner中的模式选择UI

**文件**: [src/app/pages/EditScene/components/banner/banner.component.html](src/app/pages/EditScene/components/banner/banner.component.html#L30-L50)

```html
<!-- 分布圖模式（整段一起框：label + select） -->
<div class="dist-toolbar" role="group" aria-label="分布圖模式控制列">
  <div class="dist-toolbar__left">
    <label class="control-label">分布圖模式</label>
    <select
      [(ngModel)]="activeHeatmapMode"
      (change)="onHeatmapModeChange()"
      class="control-select"
    >
      <option value="sinr">訊號品質</option>
      <option value="coverage">訊號覆蓋圖</option>
      <option value="rsrp">訊號強度</option>
      <option value="ul_rate">上行傳輸速率</option>
      <option value="dl_rate">下行傳輸速率</option>
    </select>
  </div>
</div>
```

---

## 📈 六、信号品质更新逻辑

### 6.1 分区统计提取

**文件**: [src/app/extractors/subfield-result.extractor.ts](src/app/extractors/subfield-result.extractor.ts#L1-L100)

```typescript
export interface SubfieldMetricsExtracted {
  coverage: number | null;
  avgSinr: number | null;        // 平均信号品质（SINR）
  avgRsrp: number | null;        // 平均信号强度（RSRP）
  avgDlThroughput: number | null;
  avgUlThroughput: number | null;
}

export function extractSubfieldMetricsFromStat(stat: any): SubfieldMetricsExtracted {
  // 覆盖率归一化（0~1 -> 0~100）
  const coverage = normalizeSubfieldCoverage(
    stat?.coverage ?? stat?.coverageRatio,
  );

  // 平均SINR（信号品质）- 支持多种字段名
  const avgSinr = firstFinite(
    stat?.signalQualityAvg,
    stat?.averageSinr,
    stat?.avgSinr,
  );

  // 平均RSRP（信号强度）
  const avgRsrp = firstFinite(
    stat?.signalStrengthAvg,
    stat?.averageRsrp,
    stat?.avgRsrp,
    stat?.rsrpAvg,
  );

  // 平均DL吞吐量
  const avgDlThroughput = firstFinite(
    stat?.dlTptAvg,
    stat?.averageDlThroughput,
    stat?.dlThroughput,
    stat?.dlTpt,
    stat?.dltpt,
  );

  // 平均UL吞吐量
  const avgUlThroughput = firstFinite(
    stat?.ulTptAvg,
    stat?.averageUlThroughput,
    stat?.ulThroughput,
    stat?.ulTpt,
    stat?.ultpt,
  );

  return {
    coverage,
    avgSinr,
    avgRsrp,
    avgDlThroughput,
    avgUlThroughput,
  };
}
```

### 6.2 结果面板构建（包含信号品质）

**文件**: [src/app/builders/result-panel.builder.ts](src/app/builders/result-panel.builder.ts#L1-L100)

```typescript
export function buildResultPanelVm(evaluationFunc: any, resultOutput: any): ResultPanelVm {
  if (!evaluationFunc) {
    return {
      counts: { all: 0, passed: 0, failed: 0 },
      groups: [],
      emptyText: '尚未設定規劃目標',
    };
  }

  const field = evaluationFunc.field;
  const groups: ResultGroupVm[] = [];
  const subfield0 = getPrimarySubfield(resultOutput);

  // 处理SINR阈值目标（信号品质）
  if (field?.sinr?.activate === true) {
    const group = buildThresholdAreaSingleGroup({
      key: 'field-sinr',
      title: '強化整體場域訊號品質',
      unit: 'dB',
      ratios: Array.isArray(field?.sinr?.ratio) ? field.sinr.ratio : [],
      resolveActualRatio: (index: number) => {
        const sinrNode = resultOutput?.evaluationResult?.field?.sinr;
        return normalizeRatio01(
          safeNumber(
            firstDefined(
              Array.isArray(sinrNode?.ratio) ? sinrNode?.ratio?.[index] : undefined,
              subfield0?.coverageQuality,
            ),
          ),
        );
      },
    });

    if (group) groups.push(group);
  }

  // 处理RSRP阈值目标（信号强度）
  if (field?.rsrp?.activate === true) {
    const group = buildThresholdAreaSingleGroup({
      key: 'field-rsrp',
      title: '強化整體場域訊號強度',
      unit: 'dB',
      ratios: Array.isArray(field?.rsrp?.ratio) ? field.rsrp.ratio : [],
      resolveActualRatio: (index: number) => {
        const rsrpNode = resultOutput?.evaluationResult?.field?.rsrp;
        return normalizeRatio01(
          safeNumber(
            firstDefined(
              Array.isArray(rsrpNode?.ratio) ? rsrpNode?.ratio?.[index] : undefined,
            ),
          ),
        );
      },
    });

    if (group) groups.push(group);
  }

  groups.forEach(group => {
    group.status = resolveGroupStatus(group.cards);
  });

  return {
    counts: {
      all: groups.reduce((sum, g) => sum + g.cards.length, 0),
      passed: groups.reduce((sum, g) => sum + g.cards.filter(c => c.status === 'pass').length, 0),
      failed: groups.reduce((sum, g) => sum + g.cards.filter(c => c.status === 'fail').length, 0),
    },
    groups,
    emptyText: evaluationFunc ? '所有目標已達成 ✓' : '尚未設定規劃目標',
  };
}
```

### 6.3 RightSideBar中的信号品质显示

**在右侧面板中显示UE的信号品质（SINR）**：

```typescript
// 文件引用：src/app/pages/EditScene/components/right-sidebar/right-sidebar.component.ts

'Signal Quality': this.objectPanelLabels.ue.signalQuality,
```

---

## 📦 七、协议输出映射与Heatmap转换

### 7.1 协议输出键解析

**文件**: [src/app/utils/result-payload.util.ts](src/app/utils/result-payload.util.ts#L55-L75)

```typescript
export type ResultProtocolKey = '5G' | 'Wi-Fi';

/**
 * 将结果协议映射到后端响应中的字段名
 * 5G -> '5GOutput'
 * Wi-Fi -> 'WiFiOutput'
 */
export function resolveResultOutputKey(protocol: ResultProtocolKey): '5GOutput' | 'WiFiOutput' {
  return protocol === 'Wi-Fi' ? 'WiFiOutput' : '5GOutput';
}

/**
 * 检测响应中的可用协议
 */
export function resolveAvailableResultProtocols(completeRes: unknown): ResultProtocolKey[] {
  if (!completeRes || typeof completeRes !== 'object') return ['5G'];
  const src = completeRes as Record<string, unknown>;
  const protocols = new Set<ResultProtocolKey>();

  if (src['5GOutput']) protocols.add('5G');
  if (src['WiFiOutput']) protocols.add('Wi-Fi');

  const output =
    src['output'] && typeof src['output'] === 'object'
      ? (src['output'] as Record<string, unknown>)
      : null;
  if (output?.['5G']) protocols.add('5G');
  if (output?.['Wi-Fi']) protocols.add('Wi-Fi');

  return protocols.size > 0 ? Array.from(protocols) : ['5G'];
}
```

### 7.2 v2 Heatmap Payload转换

**文件**: [src/app/utils/result-payload.util.ts](src/app/utils/result-payload.util.ts#L1-L50)

```typescript
/** v2 getHeatmap per-floor `[sliceHeight][x][y]` → legacy `raw[x][z]` */
export function convertV2PerFloorHeatmapToLegacyRaw(
  perFloorMap: PerFloorV2Heatmap | any[][],
  preferredFloorId = '1'
): any[][] | null {
  if (perFloorMap == null) return null;

  if (Array.isArray(perFloorMap)) {
    return perFloorMap.length > 0 ? (perFloorMap as any[][]) : null;
  }

  if (typeof perFloorMap !== 'object') return null;

  // 查找目标楼层数据
  const floorKey =
    perFloorMap[preferredFloorId] != null
      ? preferredFloorId
      : Object.keys(perFloorMap).find((k) => Array.isArray(perFloorMap[k])) ?? null;
  if (!floorKey) return null;

  const floorData = perFloorMap[floorKey];
  if (!Array.isArray(floorData) || floorData.length === 0) return null;

  // 从多个切面高度合并到单一矩阵
  const sliceCount = floorData.length;
  const nx = floorData[0]?.length ?? 0;
  if (nx <= 0) return null;
  const nz = floorData[0]?.[0]?.length ?? 0;
  if (nz <= 0) return null;

  const raw: any[][] = new Array(nx);
  for (let x = 0; x < nx; x++) {
    raw[x] = new Array(nz);
    for (let z = 0; z < nz; z++) {
      if (sliceCount === 1) {
        const v = floorData[0]?.[x]?.[z];
        raw[x][z] = v == null ? null : Number(v);
      } else {
        // 多切面：存储为数组
        const heights: (number | null)[] = [];
        for (let s = 0; s < sliceCount; s++) {
          const v = floorData[s]?.[x]?.[z];
          heights.push(v == null ? null : Number(v));
        }
        raw[x][z] = heights;
      }
    }
  }
  return raw;
}
```

---

## 🔗 八、GLBmap组件中的热力图支持

### 8.1 热力图网格配置

**文件**: [src/app/pages/GLBmap/glbmap.component.ts](src/app/pages/GLBmap/glbmap.component.ts#L165-L180)

```typescript
public fieldSettingsState = {
  projectName: 'GLB 匯入場域',
  length: 0,
  width: 0,
  height: 0,
  networkType: '5G' as '4G' | '5G',
  band: 'n79',
  fieldMapSource: 'glb' as 'gis' | 'glb',
  cutHeights: ['0.5', '1.5', '3'] as [string, string, string],
  heatmapGrid: '1x1',  // 热力图网格分辨率
  rsrpThreshold: -90,
  sinrThreshold: 15,
};
```

### 8.2 热力图模式切换处理

**文件**: [src/app/pages/GLBmap/glbmap.component.ts](src/app/pages/GLBmap/glbmap.component.ts#L1208-L1212)

```typescript
public onHeatmapModeChange(mode: string): void {
  console.log('[GLBmap] heatmap mode change (preview only)', mode);
  // GLBmap 中的热力图模式切换为预览模式
  // 实际渲染逻辑在 EditScene 中处理
}
```

### 8.3 网络类型切换处理

**文件**: [src/app/pages/GLBmap/glbmap.component.ts](src/app/pages/GLBmap/glbmap.component.ts#L415-L420)

```typescript
const networkType = meta?.networkType;
if (networkType === '4G') {
  this.fieldSettingsState.networkType = '4G';
} else if (networkType) {
  this.fieldSettingsState.networkType = '5G';
}
```

---

## 📋 九、API规范（OpenAPI）

### 9.1 热力图获取API

**文件**: [self-planning-3D_api_20260604.yaml](self-planning-3D_api_20260604.yaml#L1062-L1090)

```yaml
/api/getHeatmap/{taskId}/{sessionId}:
  get:
    tags:
      - Heatmap
    summary: 取得 heatmap（獨立 API，從 completeCalcResult & historyDetail 拆出）
    operationId: getHeatmap
    description: 完整 spec 詳見 `api-heatmap-payload.md`。
    parameters:
      - name: taskId
        in: path
        required: true
        schema: { type: string }
      - name: sessionId
        in: path
        required: true
        schema: { type: string }
    responses:
      '200':
        description: Heatmap 資料
        content:
          application/json:
            schema:
              $ref: "#/components/schemas/HeatmapPayload"
```

### 9.2 热力图Payload结构

**文件**: [self-planning-3D_api_20260604.yaml](self-planning-3D_api_20260604.yaml#L7353-L7375)

```yaml
HeatmapPayload:
  type: object
  description: |
    v2 heatmap 獨立 API 回應。外層以 protocol 為 key（`5G` / `Wi-Fi`），
    未使用的 protocol 為 null。詳見 `api-heatmap-payload.md`。
  properties:
    '5G':
      description: 5G heatmap 資料（Wi-Fi only 時為 null）
      $ref: "#/components/schemas/HeatmapProtocolPayload"
    'Wi-Fi':
      description: Wi-Fi heatmap 資料（5G only 時為 null）
      $ref: "#/components/schemas/HeatmapProtocolPayload"

HeatmapProtocolPayload:
  type: object
  description: |
    單一 protocol 的 heatmap 資料。
    UE hover 資訊放在 `ue` 物件下（當 output_heatmap_ue 無資料時整個 `ue` 欄位不存在）。
  properties:
    sinrMap: { type: array }
    rsrpMap: { type: array }
    ulThroughputMap: { type: array }
    dlThroughputMap: { type: array }
    ue:
      description: UE hover 資訊（per-UE）。陣列 index 對應 ueList 順序。
      type: array
```

---

## 🎯 十、关键实现要点总结

### 10.1 热力图数据流

```
后端计算结果 (completeCalcResult / getHeatmap API)
    ↓
v2 Payload 转换 (convertV2PerFloorHeatmapToLegacyRaw)
    ↓
协议输出映射 (getActiveProtocolOutput)
    ↓
Plotly 渲染 (PNG图像 + Base64)
    ↓
Babylon.js 平面贴图 (plotlyHeatmapPlane + Material)
    ↓
Hover 交互 (setupPlotlyHeatmapPointerTracking)
    ↓
Tooltip 显示 (heatmapTooltip Signal)
```

### 10.2 协议切换流程

```
Banner Select (resultProtocol)
    ↓
onResultProtocolChange()
    ↓
clearHeatmapRenderCache()
resetCommittedRangesToDefaults()
    ↓
getActiveProtocolOutput() 获取对应协议数据
    ↓
rerenderHeatmapByCurrentControls()
    ↓
更新 Plotly 图表 + 更新 Tooltip 单位
```

### 10.3 模式切换流程

```
Banner Dropdown (activeHeatmapMode)
    ↓
onHeatmapModeChange()
    ↓
normalizeMode() 验证模式
resetCommittedRangesToDefaults()
    ↓
Coverage 模式特殊处理:
  - showPlotlyHeatmapPlaneAndColorbar()
  - hidePlotlyColorbarOnly()
  - 显示覆盖/未覆盖状态

非Coverage模式:
  - showPlotlyHeatmapPlaneAndColorbar()
  - showPlotlyColorbarHost()
  - disposeCoverageOverlay()
    ↓
rerenderHeatmapByCurrentControls()
    ↓
Tooltip 显示对应模式的值标签
```

### 10.4 Hover交互流程

```
POINTERMOVE 事件
    ↓
scene.onPointerObservable 捕获
    ↓
intersectHeatmapPlaneXZ() 获取鼠标在热力图上的位置
    ↓
sampleHeatmapValueAtWorld() 双线性插值采样
    ↓
buildHeatmapTooltipScreenPos() 计算Tooltip屏幕位置
    ↓
pushHeatmapTooltip() 更新 Signal
    ↓
模板渲染 heatmapTooltip() Signal 数据到DOM
```

---

## 📚 文件关系图

```
EditScene.component.ts (主核心)
├── 热力图信号与状态管理
├── Hover交互处理
├── 协议切换处理 (onResultProtocolChange)
├── 热力图模式切换 (onHeatmapModeChange)
│
├── → banner.component.ts (UI控制器)
│   ├── resultProtocol 选择
│   ├── activeHeatmapMode 选择
│   ├── 发出事件到 EditScene
│   └── → banner.component.html (UI模板)
│
├── → result-payload.util.ts (数据转换)
│   ├── resolveResultOutputKey() [协议映射]
│   ├── convertV2PerFloorHeatmapToLegacyRaw() [Payload转换]
│   └── resolveAvailableResultProtocols() [可用协议检测]
│
├── → subfield-result.extractor.ts (统计提取)
│   ├── extractSubfieldMetricsFromStat()
│   └── SubfieldMetricsExtracted (avgSinr, avgRsrp等)
│
├── → result-panel.builder.ts (结果面板)
│   ├── SINR/RSRP 目标评估
│   └── 信号品质显示
│
└── → edit-field-panel.component.ts (网络类型)
    └── onNetworkTypeChange()
```

---

## 🔍 调试技巧

### 启用热力图调试日志
```typescript
this.DEBUG_HEATMAP = true;
```

将输出以下日志：
- `[HEATMAP][PIPELINE]` - 渲染流程追踪
- `[HEATMAP][TRACE]` - 详细执行步骤
- `[HEATMAP][MODE_SOURCE]` - 模式数据源信息
- `[HEATMAP][RANGE]` - 色阶范围信息
- `[SINR_DEBUG][5GOutput keys]` - 协议输出字段调查

---

## 📝 相关文档

- `docs/API-Reference-OSM-Babylon3D.md` - API参考
- `docs/OSM-to-Babylon3D-Pipeline.md` - 流程说明
- `docs/handover/05-api-and-payload-source.md` - API源数据说明
- `docs/handover/console-log-audit.md` - 控制台日志审计

---

**报告生成时间**: 2026-06-08  
**项目**: 3D Planner  
**版本**: v1.0
