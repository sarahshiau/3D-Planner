# 🚀 OSM → Babylon.js 快速参考卡片

## 核心流程（一张图）

```
┌─────────────────────────────────────────────────────────────┐
│  用户选择 BBox 框（经纬度坐标）                              │
└────────────────────┬────────────────────────────────────────┘
                     ▼
┌─────────────────────────────────────────────────────────────┐
│  Overpass API 查询                                          │
│  https://overpass-api.de/api/interpreter                    │
│  查询: way["building"](south,west,north,east)               │
│  返回: JSON 数组                                             │
└────────────────────┬────────────────────────────────────────┘
                     ▼
      ┌──────────────────────────────────────┐
      │     Overpass JSON 数据               │
      ├──────────────────────────────────────┤
      │ {                                    │
      │   "elements": [                      │
      │     {                                │
      │       "type": "way",                 │
      │       "id": 12345678,                │
      │       "tags": {                      │
      │         "building": "yes",           │
      │         "height": "25.5",            │
      │         "material": "concrete"       │
      │       },                             │
      │       "geometry": [                  │
      │         {lat: 25.033, lon: 121.543},│
      │         {lat: 25.034, lon: 121.543},│
      │         ...                          │
      │       ]                              │
      │     }                                │
      │   ]                                  │
      │ }                                    │
      └──────────────────────────────────────┘
                     ▼
              ┌──────────────┐
              │ 提取高度      │ ← height | levels*3 | default(12)
              ├──────────────┤
              │ 转换坐标      │ ← (lat,lon) → Vector3(x,z)
              ├──────────────┤
              │ 清理多边形    │ ← 移除首尾重复点
              ├──────────────┤
              │ 估算衰减      │ ← material → 穿透 dB 值
              └──────────────┘
                     ▼
┌─────────────────────────────────────────────────────────────┐
│  MeshBuilder.ExtrudePolygon(shape, depth)                   │
│  • shape: 2D 多边形顶点 (XZ 平面)                            │
│  • depth: 高度 (沿 +Y 轴)                                    │
│  结果: 3D 多边形柱体 Mesh                                    │
└────────────────────┬────────────────────────────────────────┘
                     ▼
      ┌──────────────────────────────────────┐
      │  Babylon.js Mesh                     │
      ├──────────────────────────────────────┤
      │ ✅ 几何数据（vertices, indices）     │
      │ ✅ 材质（灰色混凝土外观）             │
      │ ✅ 元数据（OSM 信息）                │
      │ ✅ Pivot（底部固定）                 │
      │ ✅ 可交互（可点击、可选中）           │
      └──────────────────────────────────────┘
                     ▼
        ┌────────────────────────────┐
        │   3D 场景中渲染             │
        │   (用户可见、可交互)        │
        └────────────────────────────┘
```

---

## 数据格式对比（一页纸）

### OSM 数据（输入）

| 字段 | 类型 | 示例 | 含义 |
|------|------|------|------|
| `type` | string | `"way"` | OSM 对象类型 |
| `id` | number | `456789123` | 唯一编号 |
| `tags.building` | string | `"yes"` | 建筑标记 |
| `tags.height` | string | `"32.5"` | 高度（米） |
| `tags.building:levels` | string | `"11"` | 楼层数 |
| `tags.material` | string | `"concrete"` | 建筑材料 |
| `geometry[].lat` | number | `25.033245` | 纬度（WGS84） |
| `geometry[].lon` | number | `121.543182` | 经度（WGS84） |

### Babylon.js Mesh（输出）

| 属性 | 类型 | 示例 | 含义 |
|------|------|------|------|
| `name` | string | `"building_way/456789123"` | Mesh 名称 |
| `position` | Vector3 | `{x: -17.4, y: 0, z: -0.8}` | 场景坐标 |
| `material.diffuseColor` | Color3 | `{r: 0.75, g: 0.75, b: 0.78}` | 基础颜色 |
| `metadata.osmId` | string | `"way/456789123"` | OSM ID |
| `metadata.baseHeightM` | number | `32.5` | 高度（米） |
| `metadata.attenuation` | number | `8.0` | 穿透衰减（dB） |
| `metadata.tags` | object | `{...}` | 完整 OSM 标签 |
| `metadata.finalLocalForMesh` | Vector3 | `{x, z}` | 建筑中心 |
| `metadata.width` | number | `10.2` | 宽度（米） |
| `metadata.length` | number | `18.0` | 长度（米） |
| `metadata.angle` | number | `0` | 旋转角度（°） |

---

## 关键代码片段

### 1️⃣ 查询 OSM

```typescript
const data = await mapGeneratorService.getOSMData({
  south: 25.030,
  west: 121.540,
  north: 25.045,
  east: 121.555
});
```

**限制**: 经纬度范围 < 0.02（约 1km），否则 Overpass 超时

---

### 2️⃣ 生成建筑

```typescript
const buildings = mapGeneratorService.generateBuildings(
  scene,      // babylon Scene
  data,       // Overpass 返回的 JSON
  bbox        // (可选) 用于调试
);
```

**返回**: Mesh 数组，每个代表一栋建筑

---

### 3️⃣ 访问建筑信息

```typescript
building.metadata.osmId          // "way/456789123"
building.metadata.baseHeightM    // 32.5
building.metadata.tags.material  // "concrete"
building.metadata.attenuation    // 8.0
building.position                // {x, y, z} 在场景中的位置
```

---

### 4️⃣ 建筑 → Obstacle（用于仿真）

```typescript
const obstacle = {
  x: building.metadata.finalLocalForMesh.x,
  y: building.metadata.finalLocalForMesh.z,  // 注意：y ← z
  width: building.metadata.width,
  length: building.metadata.length,
  height: building.metadata.baseHeightM,
  angle: building.metadata.angle,
  attenuation_db: building.metadata.attenuation
};
```

---

## 坐标系统速查

### 输入坐标系：WGS84（全球）

```
北
│  纬度 (latitude)
│  25.033245
│
└─────── 东
  经度 (longitude)
  121.543182
```

### 输出坐标系：本地米制

```
       北 (+Z)
       │
   ┌───┼───┐
   │   │   │ ┌──→ 东 (+X)
东 │  ◯ │   │
   └───┼───┘
       │
   上 (+Y) 方向垂直纸面
```

**转换公式**:
```
Δ lat = 纬度差 × 111,111 米/度
Δ lon = 经度差 × cos(lat) × 111,111 米/度

x = Δ lon
z = Δ lat  (可能取反，取决于实现)
y = 0      (坐标系水平)
```

---

## 高度计算表

| 场景 | OSM 数据 | 计算 | 结果 |
|------|---------|------|------|
| 标准 | `height: "25.5"` | parseFloat() | **25.5 m** |
| 标准 | `height: 25.5` | 直接使用 | **25.5 m** |
| 仅楼层 | `building:levels: "8"` | 8 × 3 | **24 m** |
| 仅楼层 | `building:levels: "1"` | max(3, 1 × 3) | **3 m** |
| 缺失 | （无） | 默认值 | **12 m** |

---

## 穿透衰减表

| 材料 | 衰减 (dB) | 信号穿透性 |
|------|----------|----------|
| 玻璃 (glass) | 2.0 | 强 ✅ |
| 默认 | 6.0 | 中等 |
| 混凝土 (concrete) | 8.0 | 弱 ❌ |
| 金属 (metal) | 12.0 | 很弱 ❌❌ |

---

## ExtrudePolygon 速查

```typescript
MeshBuilder.ExtrudePolygon(
  name,           // "building_123"
  {
    shape: [      // Vector3[] on XZ plane (y=0)
      Vector3(-5, 0, -5),
      Vector3(5, 0, -5),
      Vector3(5, 0, 5),
      Vector3(-5, 0, 5)
    ],
    depth: 25     // 拉伸高度 (沿 +Y)
  },
  scene
);

// 结果: 底面为 shape，高度为 depth 的 3D 柱体
// 底部 Y=0, 顶部 Y=depth
```

---

## 常见错误速查

| 问题 | 症状 | 原因 | 解决方案 |
|------|------|------|--------|
| Overpass 超时 | HTTP 504 | BBox 太大 | 缩小范围 < 0.02° |
| 无建筑 | 返回 0 | 区域无数据 | 换地点，检查 OSM |
| 位置错位 | 建筑在奇怪位置 | 坐标转换错 | 检查 refPoint |
| 高度都是 12m | 大部分建筑都 12m | 无 height 标签 | 正常，OSM 数据缺失 |
| 建筑漂浮 | 缩放时上下 | Pivot 在中心 | 代码已修复（底部） |

---

## 工作流速查表

```
用户操作       →  代码调用          →  发生了什么         →  输出
─────────────────────────────────────────────────────────────────
选择 BBox     →  getOSMData()      →  查询 Overpass      →  JSON
─────────────────────────────────────────────────────────────────
             →  generateBuildings()  →  转换 + 渲染         →  Mesh[]
─────────────────────────────────────────────────────────────────
点击建筑      →  scene.pick()      →  获取 Mesh          →  metadata
─────────────────────────────────────────────────────────────────
生成仿真      →  convertToObstacle()→  转换格式            →  Obstacle
─────────────────────────────────────────────────────────────────
```

---

## 调试技巧

### 查看 OSM 原始数据

```typescript
// 在浏览器控制台
osmData.elements.forEach(e => {
  if (e.type === 'way' && e.tags?.building) {
    console.table({
      ID: e.id,
      Height: e.tags.height || '-',
      Levels: e.tags['building:levels'] || '-',
      Material: e.tags.material || '-',
      Name: e.tags.name || '-',
      Link: `https://www.openstreetmap.org/way/${e.id}`
    });
  }
});
```

### 查看建筑属性

```typescript
buildings.forEach(mesh => {
  const m = mesh.metadata;
  console.log(`${m.osmId}: ${m.baseHeightM}m (${m.tags.material})`);
});
```

### 启用镜射调试

```typescript
// 测试坐标对齐
(window as any).__dbgDisableBuildingMirror = true;
// 重新加载建筑，查看是否对齐
```

---

## 文件位置速查

| 功能 | 文件 | 关键方法 |
|------|------|--------|
| OSM 查询 | `map-generator.service.ts` | `getOSMData()` |
| 建筑生成 | `map-generator.service.ts` | `generateBuildings()` |
| 地圖選取與預覽 | `map-picker.component.ts` | `onConfirm()` |
| GIS 專案開啟 | `gis-project-open.ts` | `openEditor()` |
| 坐标转换 | `map-coordinate.service.ts` | `convertToVector3()` |

---

## API 速查（方法签名）

```typescript
// 查询 OSM 数据
getOSMData(bbox: BBox): Promise<any>
  ↳ 返回 { elements: [...] }

// 生成 Babylon.js 建筑
generateBuildings(scene, data, bbox?): Mesh[]
  ↳ 返回 Mesh 数组

// 坐标转换
convertToVector3(lat: number, lon: number): Vector3
  ↳ 返回 local 坐标

// 提取高度
extractHeightMeters(tags): number
  ↳ 返回高度（米）

// 估算衰减
estimateAttenuation(tags): number
  ↳ 返回衰减（dB）

// 计算矩形
computeBuildingRectFromFootprint(points): { width, length, angle }
  ↳ 返回建筑矩形参数
```

---

## 🎯 快速开始（复制粘贴）

```typescript
// 1. 定义区域
const bbox = {
  south: 25.030,
  west: 121.540,
  north: 25.045,
  east: 121.555
};

// 2. 获取数据
const data = await mapGeneratorService.getOSMData(bbox);

// 3. 生成建筑
const buildings = mapGeneratorService.generateBuildings(scene, data, bbox);

// 4. 完成
console.log(`✅ 生成了 ${buildings.length} 栋建筑`);

// 5. 点击交互
scene.onPointerDown = () => {
  const hit = scene.pick(scene.pointerX, scene.pointerY);
  if (hit?.hit?.metadata?.type === 'osm_building') {
    console.log('🏢', hit.hit.metadata.osmId);
  }
};
```

