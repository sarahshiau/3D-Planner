# OSM → Babylon.js 核心 API 参考

## 📌 MapGeneratorService 核心方法

**位置**: [src/app/services/map-generator.service.ts](src/app/services/map-generator.service.ts)

---

## 1. getOSMData(bbox: BBox) ⟶ Promise<any>

### 功能
从 Overpass API 查询 OSM 建筑数据

### 签名
```typescript
async getOSMData(bbox: BBox): Promise<any>
```

### 参数
```typescript
interface BBox {
  south: number;  // 南纬
  west: number;   // 西经
  north: number;  // 北纬
  east: number;   // 东经
}
```

**约束条件**：
- 经纬度范围应该 < 0.02（约 1km）
- 否则 Overpass 容易超时 (504 Gateway Timeout)

### 返回值
```typescript
{
  "elements": [
    {
      "type": "way",
      "id": number,
      "tags": Record<string, any>,
      "geometry": Array<{ lat: number; lon: number }>
    },
    // ... more elements
  ]
}
```

### 使用示例
```typescript
const bbox: BBox = {
  south: 25.030000,
  west: 121.540000,
  north: 25.040000,
  east: 121.550000
};

try {
  const data = await mapGeneratorService.getOSMData(bbox);
  console.log(`获取 ${data.elements.length} 个要素`);
} catch (error) {
  console.error('查询失败:', error);
  // 错误可能是 504 (Overpass 超时) 或网络错误
}
```

### 故障排除
| 症状 | 原因 | 解决方案 |
|------|------|--------|
| HTTP 504 | Overpass 服务器过载 | 缩小 BBox 范围；稍后重试 |
| HTTP 429 | 请求频率过高 | 增加请求间隔 |
| 返回 0 个建筑 | 该区域没有 building 标签 | 换个地点；检查 OSM 数据 |

---

## 2. generateBuildings(scene, data, bbox?) ⟶ Mesh[]

### 功能
将 Overpass JSON 数据转换为 Babylon.js 3D 建筑 Mesh 数组

### 签名
```typescript
generateBuildings(
  scene: Scene,
  data: any,
  bbox?: BBox
): Mesh[]
```

### 参数
| 参数 | 类型 | 说明 |
|------|------|------|
| `scene` | babylon.js Scene | 目标 3D 场景 |
| `data` | any | Overpass API 返回的 JSON |
| `bbox` | BBox | (可选) 用于调试日志 |

### 返回值
Babylon.js `Mesh` 对象数组，每个 Mesh 代表一栋建筑

### Mesh 属性
```typescript
mesh: Mesh = {
  // 基本信息
  name: string;              // 例: "building_way/12345678"
  metadata: {
    osmId: string;           // 例: "way/12345678"
    tags: Record<string, any>;  // OSM 标签
    baseHeightM: number;     // 建筑高度（米）
    attenuation: number;     // 穿透衰减（dB）
    finalLocalForMesh: { x: number; z: number }; // 建筑中心
    width: number;           // 建筑宽度
    length: number;          // 建筑长度
    angle: number;           // 旋转角度
  };
  
  // 3D 变换
  position: Vector3;         // 本地坐标系中的位置
  scaling: Vector3;          // 缩放因子
  rotation: Vector3;         // 旋转
  
  // 几何与材质
  material: Material;        // StandardMaterial（灰色）
  vertices: Float32Array;    // GPU 顶点数据
  
  // 交互
  isPickable: boolean;       // 支持鼠标点击
}
```

### 使用示例
```typescript
// 获取数据（步骤 1）
const osmData = await mapGeneratorService.getOSMData(bbox);

// 生成建筑（步骤 2）
const buildings = mapGeneratorService.generateBuildings(
  babylonScene,
  osmData,
  bbox
);

console.log(`✅ 生成 ${buildings.length} 栋建筑`);

// 遍历建筑（步骤 3）
buildings.forEach((mesh, index) => {
  console.log(`建筑 ${index}:`, {
    name: mesh.name,
    osmId: mesh.metadata.osmId,
    height: mesh.metadata.baseHeightM,
    position: { x: mesh.position.x, z: mesh.position.z }
  });
});

// 建筑交互（步骤 4）
babylonScene.onPointerDown = () => {
  const hit = babylonScene.pick(
    babylonScene.pointerX,
    babylonScene.pointerY
  );
  
  if (hit?.hit?.metadata?.type === 'osm_building') {
    const clickedBuilding = hit.hit;
    console.log('你点击了:', clickedBuilding.metadata.osmId);
  }
};
```

### 调试日志
函数会输出多个 console.log 用于调试：

```typescript
// [2D2U4WJ6][Stage2-D0][GenerateEnter]
console.log('生成开始', { refPointNow, elementCount });

// [2D2U4WJ6][Stage2-C][RawLatLonExtents]
console.log('原始 lat/lon 范围', { osmId, raw: {...} });

// [2D2U4WJ6][Stage2-D][LocalXZExtents]
console.log('本地坐标范围', { osmId, local: {...} });

// [BuildingRect][FootprintRect]
console.log('建筑矩形参数', { osmId, width, length, angle });

// [NS_PROBE][BUILD_PLACE_VERTEX]
console.log('顶点对齐检查 (第一栋)', { osmId, ... });

// [BuildingRect][Source]
console.log('建筑尺寸对比', { osmId, bboxWorldSize, ... });
```

---

## 3. 私有方法（工具函数）

### extractHeightMeters(tags) ⟶ number

```typescript
private extractHeightMeters(tags: Record<string, any>): number
```

**功能**: 从 OSM tags 中提取建筑高度

**优先级**:
1. `tags.height` → parseFloat()
2. `tags.building:levels` → n × 3 (米/层)
3. 默认值 → 12

**示例**:
```typescript
extractHeightMeters({
  height: "25.5"
})  // ⟹ 25.5

extractHeightMeters({
  "building:levels": "8"
})  // ⟹ 24

extractHeightMeters({})  // ⟹ 12
```

---

### estimateAttenuation(tags) ⟶ number

```typescript
private estimateAttenuation(tags: Record<string, any>): number
```

**功能**: 估算建筑材料的信号穿透衰减

**逻辑**:
```typescript
const material = tags?.material?.toLowerCase() ?? '';

if (material.includes('glass'))     return 2.0;   // 玻璃最弱
if (material.includes('concrete'))  return 8.0;   // 混凝土
if (material.includes('metal'))     return 12.0;  // 金属最强

return 6.0;  // 默认值
```

**衰减值** (单位: dB):
| 材料 | 衰减 (dB) | 特性 |
|------|----------|------|
| 玻璃 (glass) | 2.0 | 信号穿透强 |
| （默认） | 6.0 | 标准建筑 |
| 混凝土 (concrete) | 8.0 | 信号穿透弱 |
| 金属 (metal) | 12.0 | 信号严重衰减 |

---

### removeDuplicateClosingPoint(points) ⟶ Vector3[]

```typescript
private removeDuplicateClosingPoint(points: Vector3[]): Vector3[]
```

**功能**: 移除多边形首尾重复的闭合点

**逻辑**:
```typescript
const first = points[0];
const last = points[points.length - 1];

if (Vector3.Distance(first, last) < 0.001) {
  return points.slice(0, -1);  // 移除最后一个
}
return points;
```

**为什么**:
- Overpass/GIS 标准返回的多边形首尾相同（表示闭合）
- Babylon.js ExtrudePolygon 不需要显式闭合点

---

### computeBuildingRectFromFootprint(points) ⟶ { width, length, angle } | null

```typescript
private computeBuildingRectFromFootprint(
  points: Vector3[]
): { width: number; length: number; angle: number } | null
```

**功能**: 从建筑足迹计算最小外接矩形

**返回值**:
```typescript
{
  width: number;   // 短边（米）
  length: number;  // 长边（米）
  angle: number;   // 旋转角度（°，范围 0-180）
}
```

**示例**:
```typescript
// 输入: 不规则建筑轮廓
const points = [
  Vector3(-10, 0, -5),
  Vector3(-5, 0, -10),
  Vector3(10, 0, -5),
  Vector3(10, 0, 5),
  Vector3(5, 0, 10),
  Vector3(-5, 0, 10)
];

const rect = computeBuildingRectFromFootprint(points);
// ⟹ { width: 10.0, length: 20.0, angle: 30.5 }
```

---

## 📡 Babylon.js ExtrudePolygon 细节

### 什么是 ExtrudePolygon

Babylon.js 的标准网格生成器方法，用于将 2D 多边形拉伸成 3D 柱体

### 签名
```typescript
const mesh = MeshBuilder.ExtrudePolygon(
  name: string,
  {
    shape: Vector3[],        // 2D 多边形顶点 (XZ 平面)
    depth: number,           // 拉伸高度 (沿 +Y 方向)
    sideOrientation?: number // (可选) 法线方向
  },
  scene: Scene
);
```

### 参数说明

**shape**: 多边形顶点数组
- 必须在 **XZ 平面**（y = 0）
- 最少 3 个顶点（三角形）
- 可以是凹多边形、复杂轮廓
- 顶点顺序决定法线方向

**depth**: 拉伸高度
- 始终沿 **+Y 方向**（向上）
- 单位与坐标系一致（本项目为米）
- 建筑高度就是这个值

### 生成的顶点示例

**输入**（4 点矩形，深度 10）:
```typescript
const shape = [
  Vector3(-5, 0, -5),   // p0
  Vector3(5, 0, -5),    // p1
  Vector3(5, 0, 5),     // p2
  Vector3(-5, 0, 5)     // p3
];

const mesh = MeshBuilder.ExtrudePolygon(
  'building',
  { shape, depth: 10 },
  scene
);
```

**生成的顶点** (8 个):
```
底面（Y=0）:
  0: (-5, 0, -5)    ← p0
  1: (5, 0, -5)     ← p1
  2: (5, 0, 5)      ← p2
  3: (-5, 0, 5)     ← p3

顶面（Y=10）:
  4: (-5, 10, -5)   ← p0 + (0, 10, 0)
  5: (5, 10, -5)    ← p1 + (0, 10, 0)
  6: (5, 10, 5)     ← p2 + (0, 10, 0)
  7: (-5, 10, 5)    ← p3 + (0, 10, 0)
```

**生成的面** (6 个):
```
底面:    [0, 1, 2, 3]
顶面:    [4, 7, 6, 5]  （法线相反）
前面:    [0, 4, 5, 1]
右面:    [1, 5, 6, 2]
后面:    [2, 6, 7, 3]
左面:    [3, 7, 4, 0]
```

---

## 🎯 MapCoordinateService（坐标转换）

**位置**: [src/app/services/map-coordinate.service.ts](src/app/services/map-coordinate.service.ts)

### convertToVector3(lat, lon) ⟶ Vector3

```typescript
convertToVector3(lat: number, lon: number): Vector3
```

**功能**: 将全球 WGS84 坐标转换为相对本地坐标系的 Vector3

**参数**:
- `lat`: 纬度 (例: 25.033)
- `lon`: 经度 (例: 121.543)

**返回**: 本地坐标 Vector3
```typescript
// 示例
convertToVector3(25.033245, 121.543182)  // ⟹ Vector3 { x: -22.5, y: 0, z: 8.7 }
```

**坐标系规约**:
- **参考点**: 初始化时设定的 refPoint (lat, lon)
- **原点**: 参考点对应的位置 (0, 0, 0)
- **X 轴**: 东向
- **Z 轴**: 北向（可能取决于实现）
- **Y 轴**: 上向（高度）

**Mercator 投影公式**:
```typescript
const dLat = lat - refPoint.lat;
const dLon = lon - refPoint.lon;

const x = dLon * Math.cos(refPoint.lat * Math.PI / 180) * 111111;  // 米
const z = dLat * 111111;  // 米
```

---

## 🔧 完整工作流示例代码

### 场景 1：加载一个地区的建筑

```typescript
// MapSceneComponent.ts

import { MapGeneratorService, BBox } from '...';
import { Scene } from '@babylonjs/core';

export class MapSceneComponent {
  buildingMeshes: Mesh[] = [];
  
  constructor(private mapGen: MapGeneratorService) {}
  
  async loadBuildingsForBBox(bbox: BBox): Promise<void> {
    // 1️⃣ 获取 OSM 数据
    let osmData: any;
    try {
      osmData = await this.mapGen.getOSMData(bbox);
      console.log(`✅ 查询成功：${osmData.elements.length} 个要素`);
    } catch (error) {
      console.error('❌ Overpass 查询失败:', error);
      return;
    }
    
    // 2️⃣ 生成建筑 Mesh
    this.buildingMeshes = this.mapGen.generateBuildings(
      this.babylonScene,
      osmData,
      bbox
    );
    
    // 3️⃣ 统计
    console.log(`✅ 生成 ${this.buildingMeshes.length} 栋建筑`);
    
    // 4️⃣ 计算总建筑高度
    const totalHeight = this.buildingMeshes.reduce(
      (sum, mesh) => sum + mesh.metadata.baseHeightM,
      0
    );
    const avgHeight = totalHeight / this.buildingMeshes.length;
    console.log(`平均高度: ${avgHeight.toFixed(1)} 米`);
  }
}
```

---

### 场景 2：交互（点击建筑获取信息）

```typescript
// MapSceneComponent.ts

onPointerDown(evt: PointerEvent): void {
  const hit = this.babylonScene.pick(evt.clientX, evt.clientY);
  
  if (hit?.hit?.metadata?.type === 'osm_building') {
    const building = hit.hit as Mesh;
    const info = building.metadata;
    
    console.log('🏢 点击了建筑:', {
      OSM ID: info.osmId,
      名称: info.tags.name || '(未命名)',
      高度: `${info.baseHeightM} 米`,
      楼层: info.tags['building:levels'] || '?',
      材料: info.tags.material || '?',
      衰减: `${info.attenuation} dB`,
      位置: { x: building.position.x, z: building.position.z },
      尺寸: { width: info.width, length: info.length }
    });
  }
}
```

---

### 场景 3：将建筑转换为 Obstacle 对象（用于仿真）

```typescript
// 建筑 → Obstacle 的转换

function buildingMeshToObstacle(mesh: Mesh): Obstacle {
  const info = mesh.metadata;
  
  return {
    id: info.osmId,
    type: 'building',
    
    // 位置（相对坐标）
    x: info.finalLocalForMesh.x,
    y: info.finalLocalForMesh.z,  // 注意：y <- z
    z: 0,  // 2D 场景，Z = 0
    
    // 尺寸
    width: info.width,     // 短边（米）
    length: info.length,   // 长边（米）
    height: info.baseHeightM,  // 高度（米）
    angle: info.angle,     // 旋转角度（°）
    
    // 电磁参数
    material: info.tags.material,
    attenuation_db: info.attenuation,
    
    // 源数据
    source: 'osm',
    osmId: info.osmId,
    osmTags: info.tags
  };
}

// 使用
const buildings = this.buildingMeshes;
const obstacles = buildings.map(mesh => buildingMeshToObstacle(mesh));

// 发送给仿真 API
simulationAPI.submitObstacles(obstacles);
```

---

## ⚠️ 常见错误与调试

### 问题 1: "BBox 太大，Overpass 容易超时"

```typescript
// ❌ 错误：经纬度范围太大
const bbox = {
  south: 20,
  west: 100,
  north: 30,    // 范围 10° × 10° ❌
  east: 110
};

// ✅ 正确：范围小于 0.02
const bbox = {
  south: 25.030,
  west: 121.540,
  north: 25.045,  // 范围 0.015° × 0.015° ✅
  east: 121.555
};
```

### 问题 2: 建筑位置不对齐

**检查清单**:
```typescript
// 1. 确认参考点已设置
console.log('refPoint:', this.mapGen['coord'].refPoint);

// 2. 检查 BBox 中心是否等于参考点
const bboxCenter = {
  lat: (bbox.north + bbox.south) / 2,
  lon: (bbox.east + bbox.west) / 2
};
console.log('BBox 中心:', bboxCenter);

// 3. 如果不匹配，需要重新设置参考点
// this.mapGen['coord'].refPoint = bboxCenter;

// 4. 重新生成建筑
```

### 问题 3: 建筑高度都是默认值 (12 m)

**调试**:
```typescript
// 查看 OSM 数据中是否有 height 标签
if (osmData && osmData.elements) {
  osmData.elements.forEach(e => {
    if (e.type === 'way' && e.tags?.building) {
      console.log({
        id: e.id,
        height: e.tags.height || '(无)',
        levels: e.tags['building:levels'] || '(无)',
        url: `https://www.openstreetmap.org/way/${e.id}`  // 查看原始数据
      });
    }
  });
}
```

---

## 📚 参考链接

| 资源 | 链接 |
|------|------|
| Overpass API 文档 | https://wiki.openstreetmap.org/wiki/Overpass_API |
| OSM Building 标签 | https://wiki.openstreetmap.org/wiki/Key:building |
| OSM Height 标签 | https://wiki.openstreetmap.org/wiki/Key:height |
| Babylon.js ExtrudePolygon | https://doc.babylonjs.com/features/featuresDeepDive/Meshes/MeshBuilder/ExtrudeShapes |
| WGS84 坐标系 | https://en.wikipedia.org/wiki/World_Geodetic_System |
| Mercator 投影 | https://en.wikipedia.org/wiki/Mercator_projection |

