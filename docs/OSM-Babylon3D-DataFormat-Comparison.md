# OSM vs Babylon.js 数据格式对比

## 🔄 数据流转过程（代码实例）

### 第 1 步：Overpass API 返回的 OSM 数据

```json
{
  "elements": [
    {
      "type": "way",
      "id": 456789123,
      "tags": {
        "building": "apartments",
        "height": "32.5",
        "building:levels": "11",
        "name": "翡翠公寓",
        "material": "concrete",
        "roof:material": "tile"
      },
      "geometry": [
        {
          "lat": 25.033245,
          "lon": 121.543182
        },
        {
          "lat": 25.033421,
          "lon": 121.543182
        },
        {
          "lat": 25.033421,
          "lon": 121.543658
        },
        {
          "lat": 25.033245,
          "lon": 121.543658
        }
      ]
    }
  ]
}
```

**关键信息**:
- ✅ **位置**: `geometry[].{lat, lon}` (WGS84 坐标)
- ✅ **高度**: `tags.height = "32.5"` 或 `tags.building:levels = "11"`
- ✅ **属性**: 完整的 OSM 标签（材料、名称、建筑类型等）
- ✅ **形状**: 多边形顶点列表（通常 4 个角点）

---

### 第 2 步：代码处理逻辑

#### 2.1 提取高度

```typescript
// 源代码位置: map-generator.service.ts line 75-85

const baseHeightM = this.extractHeightMeters(tags);
// ↓
private extractHeightMeters(tags: Record<string, any>): number {
  // 优先级 1: 直接读 height 标签
  const h = tags?.height;
  if (typeof h === 'string') {
    const n = parseFloat(h);
    if (!isNaN(n)) return n;  // ✅ 返回 32.5
  }

  // 优先级 2: 用 building:levels * 3 估算
  const levels = tags?.['building:levels'];
  if (typeof levels === 'string') {
    const n = parseFloat(levels);
    if (!isNaN(n)) return Math.max(3, n * 3);  // 11 * 3 = 33
  }

  // 优先级 3: 默认值
  return 12;  // 都没有就返回 12
}

// 结果: baseHeightM = 32.5
```

**转换关系**:
| 输入 | 处理 | 输出 |
|------|------|------|
| `height: "32.5"` | parseFloat() | `32.5` |
| `height: 32.5` | 直接使用 | `32.5` |
| `building:levels: "11"` | 11 × 3 | `33` |
| （无）| 默认 | `12` |

---

#### 2.2 坐标转换

```typescript
// 源代码位置: map-generator.service.ts line 103-110

const shape = (w.geometry as any[])
  .map((p) => this.coord.convertToVector3(p.lat, p.lon))
  .map((v) => new Vector3(v.x, 0, v.z));

// 转换过程:
// 输入: { lat: 25.033245, lon: 121.543182 }
//   ↓
// MapCoordinateService.convertToVector3()
//   (使用参考点 refPoint，Mercator 投影)
//   ↓
// 输出: Vector3 { x: -22.5, y: 0, z: 15.3 }
//   ↑
//   └─── y 始终为 0，高度稍后通过 ExtrudePolygon 处理
```

**转换数学**:
```
参考点 refPoint = { lat: 25.033333, lon: 121.543400 }
当前点 p = { lat: 25.033245, lon: 121.543182 }

Δ lat = 25.033245 - 25.033333 = -0.000088
Δ lon = 121.543182 - 121.543400 = -0.000218

墨卡托投影（米制）:
  x = Δ lon × cos(lat) × 111111 ≈ -22.5
  z = Δ lat × 111111 ≈ -9.8

(注: 负数处理因项目坐标规约而异)
```

**结果**: 所有 geometry 点转换为 local XZ 坐标
```typescript
shape = [
  Vector3 { x: -22.5, y: 0, z: -9.8 },
  Vector3 { x: -12.3, y: 0, z: -9.8 },
  Vector3 { x: -12.3, y: 0, z: 8.2 },
  Vector3 { x: -22.5, y: 0, z: 8.2 }
]
```

---

#### 2.3 多边形清理

```typescript
// 源代码位置: map-generator.service.ts line 1000-1010

const cleaned = this.removeDuplicateClosingPoint(shape);

private removeDuplicateClosingPoint(points: Vector3[]): Vector3[] {
  if (points.length < 4) return points;
  
  const first = points[0];
  const last = points[points.length - 1];
  
  // 移除末尾重复的闭合点
  if (Vector3.Distance(first, last) < 0.001) {
    return points.slice(0, -1);
  }
  return points;
}

// Overpass 返回:  [p0, p1, p2, p3, p0]  ← 首尾重复
// 清理后:         [p0, p1, p2, p3]     ← 移除最后一个
```

**为什么清理**:
- OSM/GIS 标准：多边形首尾相同表示闭合
- Babylon.js ExtrudePolygon：不需要显式闭合点，会自动处理

---

### 第 3 步：Babylon.js Mesh 生成

```typescript
// 源代码位置: map-generator.service.ts line 112-116

const mesh = MeshBuilder.ExtrudePolygon(
  `building_way/456789123`,
  {
    shape: cleaned,                      // 2D 多边形 (XZ 平面)
    depth: Math.max(1, baseHeightM)      // 高度: 32.5
  },
  scene
);

// ExtrudePolygon 做什么:
// 输入多边形:
//   [(-22.5,-9.8), (-12.3,-9.8), (-12.3,8.2), (-22.5,8.2)]
//   在 XZ 平面上

// 沿 +Y 方向挤出 32.5 米:
//
//   顶面 (Y=32.5)
//    +-------+
//   /|      /|
//  / |     / |
// +-------+  |
// |  +----+--+  底面 (Y=0)
// | /     | /
// |/      |/
// +-------+
//
// 结果: 一个 3D 柱体 (底面 4 个点 × 顶面 4 个点 = 8 个顶点)
```

---

### 第 4 步：材质与外观

```typescript
// 源代码位置: map-generator.service.ts line 118-127

const mat = new StandardMaterial(`mat_way/456789123`, scene);
mat.diffuseColor = new Color3(0.75, 0.75, 0.78);      // 灰色
mat.emissiveColor = new Color3(0.12, 0.12, 0.12);     // 轻微发光
mat.specularColor = Color3.Black();                   // 无镜面反射
mat.specularPower = 16;

mesh.material = mat;

// 视觉效果:
// ┌────────────────────┐
// │  灰色混凝土外观      │
// │  (半亚光，可读性强)  │
// │  diffuse: 0.75,0.75,0.78
// │  emissive: 0.12      │
// └────────────────────┘
```

---

### 第 5 步：元数据存储

```typescript
// 源代码位置: map-generator.service.ts line 129-150

mesh.metadata = {
  type: 'osm_building',
  osmId: `way/456789123`,                    // OSM ID
  tags,                                       // 完整 OSM 标签
  baseHeightM: 32.5,                         // 原始高度
  attenuation: 8.0,                          // 穿透衰减 (混凝土)
  createdAtISO: "2026-05-18T10:30:45.123Z", // 创建时间
  
  // 建筑位置与尺寸
  finalLocalForMesh: { x: -17.4, z: -0.8 }, // 建筑中心
  width: 10.2,                               // 建筑宽度
  length: 18.0,                              // 建筑长度
  angle: 0                                   // 旋转角度
};

// 元数据用途:
mesh.metadata.tags.height              // ← UI 显示高度
mesh.metadata.tags.material            // ← 计算衰减
mesh.metadata.attenuation              // ← 信号穿透计算
mesh.metadata.finalLocalForMesh        // ← 碰撞检测、仿真
mesh.metadata.osmId                    // ← 建筑唯一标识
```

---

### 第 6 步：设置 Pivot 点（保证底部固定）

```typescript
// 源代码位置: map-generator.service.ts line 244-248

const bi = mesh.getBoundingInfo();
const localMinY = bi.boundingBox.minimum.y;  // 底部 Y = 0
mesh.setPivotPoint(new Vector3(0, localMinY, 0));
mesh.position.y -= localMinY;

// Pivot 效果对比:
//
// ❌ Pivot 在中心（默认）：
//    scale.y = 0.5
//         原                缩放后
//    +-------+          +-----+
//    |       | 10m      |     | 5m
//    |       |          |     |
//    +-------+          +-----+
//    Y=0  Y=10          Y=2.5  Y=7.5
//         ↑                  ↑
//      地面               建筑下沉了 2.5m ❌
//
// ✅ Pivot 在底部（设置后）：
//    scale.y = 0.5
//         原                缩放后
//    +-------+          +-----+
//    |       | 10m      |     | 5m
//    |       |          |     |
//    +-------+          +-----+
//    Y=0  Y=10          Y=0  Y=5
//    ↑ pivot              ↑ pivot
//  地面              建筑贴地，只变高 ✅
```

---

## 📊 最终输出对比

### OSM 数据（输入）

```typescript
{
  "type": "way",
  "id": 456789123,
  "tags": {
    "building": "apartments",
    "height": "32.5",
    "building:levels": "11",
    "material": "concrete"
  },
  "geometry": [
    { "lat": 25.033245, "lon": 121.543182 },
    { "lat": 25.033421, "lon": 121.543182 },
    { "lat": 25.033421, "lon": 121.543658 },
    { "lat": 25.033245, "lon": 121.543658 }
  ]
}
```

**特点**:
- 全球 WGS84 坐标系
- 信息完整但分散
- 多语言标签支持

---

### Babylon.js Mesh（输出）

```typescript
{
  // babylon 对象基本信息
  name: "building_way/456789123",
  id: "mesh_12345",
  isVisible: true,
  isPickable: true,
  
  // 3D 位置与变换
  position: { x: -17.4, y: 0, z: -0.8 },
  rotation: { x: 0, y: 0, z: 0 },
  scaling: { x: 1, y: 1, z: 1 },
  pivotPoint: { x: 0, y: 0, z: 0 },
  
  // 几何数据（gpu 内存中）
  vertices: Float32Array [
    -22.5, 0, -9.8,    // 底面顶点
    -12.3, 0, -9.8,    // ...
    -12.3, 0, 8.2,
    -22.5, 0, 8.2,
    -22.5, 32.5, -9.8, // 顶面顶点
    -12.3, 32.5, -9.8, // ...
    -12.3, 32.5, 8.2,
    -22.5, 32.5, 8.2
  ],
  
  normals: Float32Array [
    /* 光照计算用 */
    0.0, 0.0, -1.0,
    ...
  ],
  
  indices: Uint32Array [
    /* 面索引，用于 GPU 渲染 */
    0, 1, 5, 0, 5, 4,  // 前面
    ...
  ],
  
  // 材质
  material: {
    name: "mat_way/456789123",
    diffuseColor: { r: 0.75, g: 0.75, b: 0.78 },
    emissiveColor: { r: 0.12, g: 0.12, b: 0.12 },
    specularColor: { r: 0, g: 0, b: 0 },
    specularPower: 16
  },
  
  // 自定义元数据（业务数据）
  metadata: {
    type: 'osm_building',
    osmId: 'way/456789123',
    tags: {
      building: 'apartments',
      height: '32.5',
      building:levels: '11',
      material: 'concrete'
    },
    baseHeightM: 32.5,
    attenuation: 8.0,
    finalLocalForMesh: { x: -17.4, z: -0.8 },
    width: 10.2,
    length: 18.0,
    angle: 0
  },
  
  // babylon 运行时属性
  instanceCount: 1,
  totalVertices: 8,
  _currentLODLevel: 0
}
```

**特点**:
- 本地坐标系（参考点为原点）
- 3D 空间已实现（顶点数据，索引，法线）
- 渲染就绪（材质，几何，可交互）

---

## 🔍 字段映射表

| OSM 字段 | 含义 | Babylon.js 映射 | 处理方式 |
|---------|------|-----------------|--------|
| `geometry[].{lat,lon}` | 建筑足迹顶点 | `mesh.vertices` | 坐标转换 → ExtrudePolygon |
| `tags.height` | 建筑高度 | `mesh.scaling.y` 或顶点 Y | 存储在 depth 参数 |
| `tags.building:levels` | 楼层数 | 用于估算高度 | `levels × 3` |
| `tags.material` | 建筑材料 | `mesh.metadata.attenuation` | 衰减参数估算 |
| `tags.*` | 其他属性 | `mesh.metadata.tags` | 完整保存 |
| `id` | 唯一 ID | `mesh.metadata.osmId` | 作为标识符 |

---

## ⚡ 代码调用示例

### 完整流程

```typescript
// EditScene.component.ts 或 MapScene.component.ts

// 1️⃣ 用户选择区域，得到 BBox
const bbox: BBox = {
  south: 25.0330,
  west: 121.5430,
  north: 25.0340,
  east: 121.5440
};

// 2️⃣ 查询 Overpass
try {
  const osmData = await mapGeneratorService.getOSMData(bbox);
  
  // 日志输出
  console.log('Overpass 返回元素数:', osmData.elements.length);
  osmData.elements.slice(0, 1).forEach(e => {
    console.log('样本建筑:', {
      osmId: `way/${e.id}`,
      height: e.tags?.height,
      levels: e.tags?.['building:levels'],
      geometry_count: e.geometry?.length
    });
  });
  
} catch (error) {
  console.error('Overpass 查询失败:', error);
  return;
}

// 3️⃣ 生成 Babylon.js 建筑
const buildings = mapGeneratorService.generateBuildings(
  babylonScene,
  osmData,
  bbox
);

console.log(`✅ 生成了 ${buildings.length} 栋建筑`);

// 4️⃣ 建筑现已在场景中渲染

// 5️⃣ 交互：用户点击建筑
babylon_scene.onPointerDown = () => {
  const hit = scene.pick(pointerX, pointerY);
  if (hit?.hit?.metadata?.type === 'osm_building') {
    const building = hit.hit;
    
    console.log('点击了建筑:', {
      name: building.name,
      osmId: building.metadata.osmId,
      height: building.metadata.baseHeightM,
      position: building.position,
      material: building.metadata.tags.material
    });
  }
};
```

---

## 📝 总结

| 步骤 | 输入 | 处理 | 输出 |
|------|------|------|------|
| 1️⃣ Overpass 查询 | BBox (WGS84) | HTTP POST | JSON elements |
| 2️⃣ 高度提取 | OSM tags | height / levels*3 / 默认 | 高度数值 (m) |
| 3️⃣ 坐标转换 | geometry (WGS84) | Mercator 投影 | Vector3 (local XZ) |
| 4️⃣ 多边形清理 | Vector3[] | 移除闭合点 | 干净的顶点数组 |
| 5️⃣ Mesh 生成 | shape + depth | ExtrudePolygon | 3D 多边形柱体 |
| 6️⃣ 材质设置 | tags + attenuation | StandardMaterial | 可见外观 |
| 7️⃣ 元数据存储 | 所有信息 | mesh.metadata | 业务数据挂载 |
| 8️⃣ Pivot 设置 | bounding box | setPivotPoint | 底部固定 |

