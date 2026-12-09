# OSM 建筑物数据到 Babylon.js 3D 模型的处理流程

## 📋 概述

EditScene 组件通过以下流程将 OpenStreetMap 的建筑物数据转换为 3D babylon.js 模型：

```
用户画框 (BBox) 
  ↓
Overpass API 查询 OSM 建筑数据
  ↓
解析 JSON 数据，提取建筑 geometry 和高度信息
  ↓
坐标转换 (lat/lon → local meters)
  ↓
创建 ExtrudePolygon Mesh
  ↓
设置材质、元数据、Pivot 点
  ↓
在 Babylon.js Scene 中渲染 3D 建筑
```

---

## 1️⃣ OSM 数据获取：Overpass API 查询

### 工作流程
**文件**: [src/app/services/map-generator.service.ts](src/app/services/map-generator.service.ts#L50-L85)

#### Overpass 查询语句
```javascript
// 构建查询 (buildOverpassQuery)
const query = `
  [out:json][timeout:12];
  (
    way["building"](${south},${west},${north},${east});
  );
  out geom 200;
`;
```

**参数说明**：
- `way["building"]` - 查询所有标记为 building 的 way 对象
- `(south,west,north,east)` - BBox 范围（WGS84 坐标）
- `out geom` - 返回几何点坐标
- `200` - 限制最多返回 200 个结果

#### 防守机制
```javascript
// BBox 防护：太大的范围会导致 Overpass 超时
if (dLat > 0.02 || dLon > 0.02) {
  throw new Error('BBox 太大，建议 < 0.02（约 1km）');
}

// 多个 Overpass 端点轮询（容错）
const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',        // 德国主站
  'https://overpass.kumi.systems/api/interpreter',   // 奥地利
  'https://overpass.nchc.org.tw/api/interpreter',    // 台湾
];
```

### 返回数据格式

```json
{
  "elements": [
    {
      "type": "way",
      "id": 12345678,
      "tags": {
        "building": "yes",
        "height": "25.5",
        "building:levels": "8",
        "material": "concrete",
        "name": "办公楼"
      },
      "geometry": [
        { "lat": 25.0332, "lon": 121.5432 },
        { "lat": 25.0335, "lon": 121.5432 },
        { "lat": 25.0335, "lon": 121.5438 },
        { "lat": 25.0332, "lon": 121.5438 }
      ]
    },
    // ... 更多建筑
  ]
}
```

**关键字段**：
- `type: "way"` - OSM way 对象（多个点组成的线性对象）
- `id` - 唯一标识符
- `tags` - 建筑属性：
  - `building` - 建筑类型标记
  - `height` - 高度（米）
  - `building:levels` - 楼层数（如果没有 height，用此计算）
  - `material` - 建筑材料（用于穿透衰减）
- `geometry` - 建筑足迹的多边形顶点（WGS84 坐标）

---

## 2️⃣ 数据解析与坐标转换

### 工作流程
**文件**: [src/app/services/map-generator.service.ts](src/app/services/map-generator.service.ts#L95-L290)

### 步骤 1：高度提取 (extractHeightMeters)

```typescript
private extractHeightMeters(tags: Record<string, any>): number {
  // 优先级：height > building:levels*3 > 默认值

  // 1. 直接读 height 标签
  const h = tags?.height;
  if (typeof h === 'string') {
    const n = parseFloat(h);
    if (!isNaN(n)) return n;  // ✅ 返回高度（米）
  }
  if (typeof h === 'number') return h;

  // 2. 根据楼层数估算
  const levels = tags?.['building:levels'];
  if (typeof levels === 'string') {
    const n = parseFloat(levels);
    if (!isNaN(n)) return Math.max(3, n * 3);  // 每层约 3 米
  }

  // 3. 默认值
  return 12;  // 默认 12 米高度
}
```

**高度推导逻辑**：
| 场景 | 计算方式 | 示例 |
|------|--------|------|
| height 标签存在 | 直接使用 | `height: "25.5"` → 25.5 m |
| 仅有 building:levels | `levels × 3` | `building:levels: "8"` → 24 m |
| 都没有 | 默认值 | → 12 m |

### 步骤 2：坐标转换 (lat/lon → local XZ)

```typescript
// MapCoordinateService 提供转换
const shape = (w.geometry as any[])
  .map((p) => this.coord.convertToVector3(p.lat, p.lon))
  .map((v) => new Vector3(v.x, 0, v.z));
```

**转换原理**：
- Overpass 返回的是全球 WGS84 坐标 (lat, lon)
- 需要转换为以选中 BBox 中心为原点的**相对坐标系**
- MapCoordinateService 存储了参考点 (refPoint)，使用 Mercator 投影
- 返回 Vector3：x 和 z 是水平坐标，y 暂置 0（高度由 ExtrudePolygon 处理）

**示例**：
```typescript
// 输入：OSM 坐标
{ lat: 25.0332, lon: 121.5432 }

// 转换：相对于中心的米制坐标
{ x: -15.2, z: 8.7 } (Vector3)
```

### 步骤 3：多边形清理 (removeDuplicateClosingPoint)

```typescript
private removeDuplicateClosingPoint(points: Vector3[]): Vector3[] {
  if (points.length < 4) return points;
  
  // Overpass 返回的多边形通常首尾点重复（闭合）
  const first = points[0];
  const last = points[points.length - 1];
  
  // 移除末尾重复点
  if (Vector3.Distance(first, last) < 0.001) {
    return points.slice(0, -1);
  }
  return points;
}
```

**为什么需要清理**？
- Overpass/GIS 标准返回的多边形首尾点相同（表示闭合）
- Babylon.js ExtrudePolygon 不需要重复的闭合点，它会自动闭合

---

## 3️⃣ Babylon.js 建筑物创建

### 工作流程
**文件**: [src/app/services/map-generator.service.ts](src/app/services/map-generator.service.ts#L290-L400)

### 步骤 1：生成 Mesh (ExtrudePolygon)

```typescript
// 使用 babylon.js 的 ExtrudePolygon 创建 3D 建筑
const mesh = MeshBuilder.ExtrudePolygon(
  `building_way/${w.id}`,
  {
    shape: cleaned,           // 多边形顶点 (Vector3[])
    depth: Math.max(1, baseHeightM)  // 高度（沿 +Y 方向）
  },
  scene
);
```

**参数说明**：
- `shape` - 2D 多边形顶点数组（x-z 平面）
- `depth` - 沿 Y 轴的挤出高度
- 结果：一个 3D 多边形柱体

**Babylon.js ExtrudePolygon 的原理**：
```
输入多边形（XZ 平面）:
  (-10, 5)  (10, 5)
    +-------+
    |       |
    |       |
    +-------+
  (-10,-5) (10,-5)

挤出 depth=20：
  变成 3D 柱体
    高度 = 20 米
    底面 = XZ 平面
    顶面 = Y = 20 的平面
```

### 步骤 2：材质设置 (StandardMaterial)

```typescript
const mat = new StandardMaterial(`mat_way/${w.id}`, scene);

// 基础颜色：灰色混凝土
mat.diffuseColor = new Color3(0.75, 0.75, 0.78);

// 轻微发光（增强可读性）
mat.emissiveColor = new Color3(0.12, 0.12, 0.12);

// 反射（黑色 = 无镜面反射）
mat.specularColor = Color3.Black();
mat.specularPower = 16;

mesh.material = mat;
```

**渲染效果**：
- 看起来像真实的混凝土建筑
- 没有过度光泽感

### 步骤 3：设置 Pivot 点（关键！）

```typescript
// 获取建筑的底部Y坐标
const bi = mesh.getBoundingInfo();
const localMinY = bi.boundingBox.minimum.y;

// 🔑 Pivot 设在底部
mesh.setPivotPoint(new Vector3(0, localMinY, 0));
mesh.position.y -= localMinY;
```

**为什么 Pivot 在底部重要**？

| Pivot 位置 | 缩放行为 | 用途 |
|-----------|--------|------|
| 中心（默认） | 上下同时变 | ❌ 建筑会漂浮 |
| **底部**（设置后） | 只往上变 | ✅ 建筑贴地 |

**示例**：
```
缩放 0.5 倍

默认 Pivot（中心）：
  原高 10m → 新高 5m
  建筑下沉 2.5m ❌

Pivot 在底部：
  原高 10m → 新高 5m
  底部不动，只往上缩小 ✅
```

### 步骤 4：存储元数据

```typescript
mesh.metadata = {
  type: 'osm_building',
  osmId: `way/${w.id}`,
  tags,                    // ✅ 完整的 OSM tags
  baseHeightM,             // ✅ 原始高度
  attenuation,             // ✅ 穿透衰减参数
  createdAtISO: new Date().toISOString(),
  
  // 用于生成 obstacle 对象
  finalLocalForMesh: { x, z },  // 建筑底面中心
  width, length, angle          // 建筑的外接矩形参数
};
```

**元数据用途**：
- 用户点击建筑时读取这些信息
- 生成 Obstacle 对象用于仿真
- 计算穿透衰减、信号遮挡

---

## 4️⃣ 完整数据对比表

### OSM 输出格式 (Overpass JSON)

```json
{
  "elements": [
    {
      "type": "way",
      "id": 12345678,
      "tags": {
        "building": "yes",
        "height": "25.5",
        "building:levels": "8",
        "material": "concrete",
        "roof:material": "tile"
      },
      "geometry": [
        { "lat": 25.0332, "lon": 121.5432 },
        { "lat": 25.0335, "lon": 121.5432 },
        { "lat": 25.0335, "lon": 121.5438 },
        { "lat": 25.0332, "lon": 121.5438 }
      ]
    }
  ]
}
```

### Babylon.js 输出格式 (Mesh 对象)

```typescript
{
  // babylon.js Mesh 基本属性
  name: "building_way/12345678",
  position: { x: -15.2, y: 0, z: 8.7 },           // 建筑在场景中的位置
  
  // 几何数据
  vertices: Float32Array [                         // 顶点位置
    -10, 0, -5,   -10, 0, 5,   10, 0, 5,
    10, 0, -5,    -10, 25.5, -5, ...
  ],
  normals: Float32Array [...],                     // 法线（用于光照）
  indices: Uint32Array [...],                      // 面索引
  
  // 材质
  material: {
    diffuseColor: { r: 0.75, g: 0.75, b: 0.78 },
    emissiveColor: { r: 0.12, g: 0.12, b: 0.12 },
  },
  
  // 元数据（自定义）
  metadata: {
    osmId: "way/12345678",
    tags: { building: "yes", height: "25.5", ... },
    baseHeightM: 25.5,
    attenuation: 8.0,
    finalLocalForMesh: { x: -15.2, z: 8.7 },
    width: 20.0,
    length: 15.5,
    angle: 45.2
  },
  
  // 其他属性
  scaling: { x: 1, y: 1, z: 1 },
  pivotPoint: { x: 0, y: 0, z: 0 },  // 已设为底部
  isPickable: true,                   // 可交互
}
```

---

## 5️⃣ 关键转换要点

### 坐标系统映射

```
┌─────────────────────────────────────┐
│  全球坐标系 (WGS84)                  │
│  ┌───────────────────────────────┐  │
│  │ Overpass API 返回             │  │
│  │ {lat: 25.0332, lon: 121.5432} │  │
│  └───────────────────────────────┘  │
└────────────────┬────────────────────┘
                 │ MapCoordinateService
                 │ .convertToVector3()
                 ↓
        ┌─────────────────────┐
        │ 本地坐标系          │
        │ (参考点为原点)      │
        │ {x: -15.2, z: 8.7}  │
        └─────────────────────┘
                 │
                 │ ExtrudePolygon
                 │ (沿 Y 轴，高度)
                 ↓
        ┌─────────────────────────┐
        │ Babylon.js 3D Mesh      │
        │ position: (x, y, z)     │
        │ vertices: Float32Array  │
        └─────────────────────────┘
```

### 高度来源优先级

```
┌─────────────────────────────────────┐
│ OSM Tags -> 高度值                   │
├─────────────────────────────────────┤
│ 1. height = "25.5" ──────► 25.5 m   │
│ 2. building:levels = "8" ► 24 m     │
│    (8 × 3 m/level)                  │
│ 3. 无标签 ──────────────► 12 m      │
│    (默认)                           │
└─────────────────────────────────────┘
```

### 材质衰减估算 (estimateAttenuation)

```typescript
private estimateAttenuation(tags: Record<string, any>): number {
  const material = (tags?.material ?? '').toLowerCase();
  
  if (material.includes('glass'))     return 2.0;   // 玻璃最弱
  if (material.includes('concrete'))  return 8.0;   // 混凝土
  if (material.includes('metal'))     return 12.0;  // 金属最强
  
  return 6.0;  // 默认穿透衰减 6 dB
}
```

**衰减值含义**：信号通过建筑材料的衰减（dB）

---

## 6️⃣ 使用示例

### 地图生成服务调用示例

地圖選取由 `MapPickerComponent` 處理，`GisProjectOpen` 透過 `MapPreviewService` 載入 GIS 場景。以下範例示範底層的建物產生服務。

```typescript
// 1. 用户画 BBox 框
const bbox: BBox = {
  south: 25.0330,
  west: 121.5430,
  north: 25.0340,
  east: 121.5440
};

// 2. 抓取 OSM 数据
const data = await this.mapGen.getOSMData(bbox);

// 3. 生成 Babylon.js 建筑
this.buildingMeshes = this.mapGen.generateBuildings(
  this.scene,  // babylon.js 场景
  data,        // Overpass API 返回的数据
  bbox         // BBox（用于调试）
);

// 4. 建筑现在已在 3D 场景中渲染
console.log(`生成了 ${this.buildingMeshes.length} 栋建筑`);
```

### 访问建筑元数据

```typescript
// 用户点击建筑
const clickedMesh = this.buildingMeshes[0];

// 读取 OSM 信息
const osmId = clickedMesh.metadata.osmId;        // "way/12345678"
const height = clickedMesh.metadata.baseHeightM; // 25.5
const material = clickedMesh.metadata.tags.material; // "concrete"
const attenuation = clickedMesh.metadata.attenuation; // 8.0

// 用于仿真的 Obstacle 参数
const obstacle = {
  x: clickedMesh.metadata.finalLocalForMesh.x,
  y: clickedMesh.metadata.finalLocalForMesh.z, // 注意：y <- z
  width: clickedMesh.metadata.width,
  length: clickedMesh.metadata.length,
  angle: clickedMesh.metadata.angle,
  height: clickedMesh.metadata.baseHeightM,
  attenuation: clickedMesh.metadata.attenuation
};
```

---

## 7️⃣ 常见问题排查

### 问题 1: 建筑高度不对

**原因**: OSM 数据缺乏 height 信息

**检查**:
```typescript
// 查看是否有 height 标签
console.log(mesh.metadata.tags);

// 查看最终使用的高度
console.log(mesh.metadata.baseHeightM);

// 如果都是默认值，说明 OSM 数据不完整
```

### 问题 2: 建筑位置不对齐

**原因**: 坐标转换错误或参考点 (refPoint) 设置错误

**检查**:
```typescript
// 在控制台查看调试信息
// [2D2U4WJ6][Stage2-D][LocalXZExtents]

// 验证参考点
console.log(this.mapGen['coord'].refPoint);

// 检查 BBox 中心是否等于参考点
const bboxCenter = {
  lat: (bbox.north + bbox.south) / 2,
  lon: (bbox.east + bbox.west) / 2
};
```

### 问题 3: 建筑看起来镜射了

**原因**: 地理北方与场景 Z 轴方向不匹配

**调试**:
```typescript
// 开启调试 flag（禁用镜射）
(window as any).__dbgDisableBuildingMirror = true;

// 重新加载建筑
// 查看对齐情况

// 日志：[DBG][BuildingPointAlign]
```

---

## 📚 相关文件

| 文件 | 用途 |
|------|------|
| [map-generator.service.ts](src/app/services/map-generator.service.ts) | Overpass 查询 + 坐标转换 + 建筑生成 |
| [map-picker.component.ts](../src/app/components/map-picker/map-picker.component.ts) | 選取並預覽地圖範圍 |
| [gis-project-open.ts](../src/app/features/planner/project/gis-project-open.ts) | 開啟 GIS 專案並載入場景 |
| [map-coordinate.service.ts](src/app/services/map-coordinate.service.ts) | 坐标系统转换 |
| [EditScene.component.ts](src/app/pages/EditScene/EditScene.component.ts) | 主页面逻辑 |

---

## 🔗 参考资源

- **Overpass API**: https://wiki.openstreetmap.org/wiki/Overpass_API
- **OSM Building Tags**: https://wiki.openstreetmap.org/wiki/Key:building
- **Babylon.js Extrude**: https://doc.babylonjs.com/features/featuresDeepDive/Meshes/MeshBuilder/ExtrudeShapes
- **WGS84 坐标系**: https://en.wikipedia.org/wiki/World_Geodetic_System

