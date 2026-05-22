# EditScene.component.ts - 方法调用参数分析

## 详细调用清单

### 1. addCandidateBs 调用

#### 行号 4897：spawnPlaceablePinMarkerAt - antenna_placeable
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`x, y, z, ownerMeshId`
- **调用上下文**：
```typescript
const candidateBsRow = this.fieldDomainStore.addCandidateBs({
  x: mathPos.x,
  y: mathPos.y,
  z: mathPos.z,
  ownerMeshId: root.uniqueId,
});
```
- **建议值**：
  - `name`: `'可放置基站位置 ' + seq` (从 __placeableSeq 生成)
  - `shape`: `'antenna_placeable'`

---

#### 行号 5748：finishDuplicateCandidateBs
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`...payload, x, y, z, ownerMeshId`
- **调用上下文**：
```typescript
const newRow = this.fieldDomainStore.addCandidateBs({
  ...(payload as any),
  x: mathPos.x,
  y: mathPos.y,
  z: mathPos.z,
  ownerMeshId: clone.uniqueId,
});
```
- **建议值**：从 oldRow 继承或使用 `'可放置基站位置'` + seq

---

### 2. addCandidateRis 调用

#### 行号 4937：spawnPlaceablePinMarkerAt - ris_placeable
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`x, y, z, ownerMeshId`
- **调用上下文**：
```typescript
const candidateRisRow = this.fieldDomainStore.addCandidateRis({
  x: mathPos.x,
  y: mathPos.y,
  z: mathPos.z,
  ownerMeshId: root.uniqueId,
});
```
- **建议值**：
  - `name`: `'可放置RIS位置 ' + seq`
  - `shape`: `'ris_placeable'`

---

#### 行号 5779：finishDuplicateCandidateRis
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`...payload, x, y, z, ownerMeshId`
- **调用上下文**：
```typescript
const newRow = this.fieldDomainStore.addCandidateRis({
  ...(payload as any),
  x: mathPos.x,
  y: mathPos.y,
  z: mathPos.z,
  ownerMeshId: clone.uniqueId,
});
```
- **建议值**：从 oldRow 继承或使用 `'可放置RIS位置'` + seq

---

### 3. addObstacle 调用

#### 行号 5600：finishDuplicateObstacle
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：✅ 是 (`...payload` 从旧行继承)
- **是否有 type 字段**：❌ 否
- **传递的字段**：`...payload, x, y, startHeight, height, length, width, angle, position, meshId, ownerMeshId`
- **调用上下文**：
```typescript
const newRow = this.fieldDomainStore.addObstacle({
  ...(payload as any),
  x: fieldX,
  y: fieldY,
  startHeight: fieldZ,
  height: this.roundFieldNum(bounds.sizeY),
  length: this.roundFieldNum(bounds.sizeX),
  width: this.roundFieldNum(bounds.sizeZ),
  angle: angleDeg,
  position: { x: fieldX, y: fieldY, z: fieldZ },
  meshId: clone.uniqueId,
  ownerMeshId: clone.uniqueId,
});
```
- **建议值**：从 payload (oldRow) 继承 name/shape

---

#### 行号 11153：spawnPrimitiveShapeAt - box/sphere/cylinder
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：✅ 是 (参数 `k`: 'box', 'sphere', 等)
- **是否有 type 字段**：❌ 否
- **传递的字段**：`x, y, startHeight, height, length, width, angle, material, shape, color, position, meshId`
- **调用上下文**：
```typescript
const obstacleRow = this.fieldDomainStore.addObstacle({
  x: fieldX,
  y: fieldY,
  startHeight,
  height: obstacleHeight,
  length: obstacleLength,
  width: obstacleWidth,
  angle: angleDeg,
  material,
  shape: k,
  color,
  position: { x: fieldX, y: fieldY, z: startHeight },
  meshId: mesh.uniqueId,
});
```
- **建议值**：
  - `name`: `'障礙物 ' + seq` (从数据库自动生成)

---

#### 行号 11323：spawnLandscapeAt - landscape/tree
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：✅ 是 (参数 `id`: 'landscape', 'tree' 等)
- **是否有 type 字段**：❌ 否
- **传递的字段**：`x, y, startHeight, height, length, width, angle, material, shape, color, position, ownerMeshId`
- **调用上下文**：
```typescript
const obstacleRow = this.fieldDomainStore.addObstacle({
  x: fieldX,
  y: fieldY,
  startHeight,
  height: obstacleHeight,
  length: obstacleLength,
  width: obstacleWidth,
  angle: angleDeg,
  material,
  shape,
  color,
  position: { x: fieldX, y: fieldY, z: startHeight },
  ownerMeshId: owner.uniqueId,
});
```
- **建议值**：
  - `name`: `'景觀物件 ' + seq` 或 `'樹木 ' + seq`

---

### 4. addZone 调用

#### 行号 5631：finishDuplicateZone
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`...payload, x, y, length, width, meshId`
- **调用上下文**：
```typescript
const newRow = this.fieldDomainStore.addZone({
  ...(payload as any),
  x: this.roundFieldNum(local.x),
  y: this.roundFieldNum(local.y),
  meshId: clone.uniqueId,
});
```
- **建议值**：从 payload (oldRow) 继承

---

#### 行号 11434：spawnRegionBoxAt - customZone
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`x, y, length, width, angle, meshId`
- **调用上下文**：
```typescript
const zoneRow = this.fieldDomainStore.addZone({
  x: this.roundFieldNum(local.x),
  y: this.roundFieldNum(local.y),
  length: 50,
  width: 50,
  angle: this.degFromRad(box.rotation?.y ?? 0),
  meshId: box.uniqueId,
});
```
- **建议值**：
  - `name`: `'自訂分區 ' + seq`
  - `shape`: `'rectangle'`

---

### 5. addObserve 调用

#### 行号 5649：finishDuplicateObserve
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`x, y, z, meshId`
- **调用上下文**：
```typescript
const observeRow = this.fieldDomainStore.addObserve({
  x: this.roundFieldNum(local.x),
  y: this.roundFieldNum(local.y),
  z: this.roundFieldNum(scenePos.y),
  meshId: clone.uniqueId,
});
```
- **建议值**：
  - `name`: `'觀測區域 ' + seq` (在后续代码中已使用)
  - `shape`: `'rectangle'`

---

#### 行号 11449：spawnRegionBoxAt - observeZone
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`x, y, z, meshId`
- **调用上下文**：
```typescript
const observeRow = this.fieldDomainStore.addObserve({
  x: this.roundFieldNum(local.x),
  y: this.roundFieldNum(local.y),
  z: this.roundFieldNum(scenePos.y),
  meshId: box.uniqueId,
});
```
- **建议值**：
  - `name`: `'觀測區域 ' + seq` (由 addSubfield 补充)
  - `shape`: `'rectangle'`

---

### 6. addExistingBs 调用

#### 行号 5684：finishDuplicateExistingBs
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`...payload, x, y, z, ownerMeshId`
- **调用上下文**：
```typescript
const newRow = this.fieldDomainStore.addExistingBs({
  ...(payload as any),
  x: localX,
  y: localY,
  z: absPos.y,
  ownerMeshId: clone.uniqueId,
});
```
- **建议值**：从 payload (oldRow) 继承

---

#### 行号 9251：spawnStandardAntennaProceduralAt
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`x, y, z, rxGain, ownerMeshId, antenna, ...defaults`
- **调用上下文**：
```typescript
const existingBsRow = this.fieldDomainStore.addExistingBs({
  x: bsRowX,
  y: bsRowY,
  z: bsRowZ,
  rxGain: 0,
  ownerMeshId: owner.uniqueId,
  antenna: antennaForBs,
  ...defaults,
});
```
- **建议值**：
  - `name`: `'基地台 ' + seq`
  - `shape`: `'antenna'`

---

#### 行号 9554：spawnDasAntennaAt
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`x, y, z, rxGain, ownerMeshId, antenna, ...defaults`
- **调用上下文**：
```typescript
const existingBsRow = this.fieldDomainStore.addExistingBs({
  x: bsRowX,
  y: bsRowY,
  z: bsRowZ,
  rxGain: 0,
  ownerMeshId: owner.uniqueId,
  antenna: antennaForBs,
  ...defaults,
});
```
- **建议值**：
  - `name`: `'基地台(DAS) ' + seq`
  - `shape`: `'antenna'` 或 `'das_antenna'`

---

### 7. addIntelligentPanel 调用

#### 行号 5715：finishDuplicateRis
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`...payload, x, y, z, position, ownerMeshId`
- **调用上下文**：
```typescript
const newRow = this.fieldDomainStore.addIntelligentPanel({
  ...(payload as any),
  x: local.x,
  y: local.y,
  z: absPos.y,
  position: { x: local.x, y: local.y, z: absPos.y },
  ownerMeshId: clone.uniqueId,
});
```
- **建议值**：从 payload (oldRow) 继承

---

#### 行号 11810：spawnRisAt
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：❌ 否
- **传递的字段**：`x, y, z, position, risID, risId, profileID, profileId, insHorizontal, installHorizontalAngle, insVertical, installVerticalAngle, rxGain, ownerMeshId`
- **调用上下文**：
```typescript
const risRow = this.fieldDomainStore.addIntelligentPanel({
  x: local.x,
  y: local.y,
  z: scenePos.y,
  position: { x: local.x, y: local.y, z: scenePos.y },
  risID: defaultRisInit.risID,
  risId: defaultRisInit.risID,
  profileID: defaultRisInit.profileID,
  profileId: defaultRisInit.profileID,
  insHorizontal: 0,
  installHorizontalAngle: 0,
  insVertical: 0,
  installVerticalAngle: 0,
  rxGain: 0,
  ownerMeshId: owner.uniqueId,
});
```
- **建议值**：
  - `name`: `'智慧反射面板 ' + seq`
  - `shape`: `'ris_panel'` 或 `'rectangle'`

---

### 8. addUe 调用

#### 行号 5806：finishDuplicateUe
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：✅ 是 (值: `'terminal'`)
- **传递的字段**：`...payload, x, y, z, ownerMeshId`
- **调用上下文**：
```typescript
const newRow = this.fieldDomainStore.addUe({
  ...(payload as any),
  x: local.x,
  y: local.y,
  z: absPos.y,
  ownerMeshId: clone.uniqueId,
});
```
- **建议值**：从 payload (oldRow) 继承

---

#### 行号 10069：spawnTerminalAt
- **是否有 name 字段**：❌ 否
- **是否有 shape 字段**：❌ 否
- **是否有 type 字段**：✅ 是 (值: `'terminal'`)
- **传递的字段**：`x, y, z, type, rxGain, ownerMeshId`
- **调用上下文**：
```typescript
const ueRow = this.fieldDomainStore.addUe({
  x: local.x,
  y: local.y,
  z: scenePos.y,
  type: 'terminal',
  rxGain: 0,
  ownerMeshId: owner.uniqueId,
});
```
- **建议值**：
  - `name`: `'行動終端 ' + seq`
  - `shape`: `'phone'` 或 `'terminal'`

---

## 总结表格

| 行号 | 方法名 | 是否有name | 是否有shape | 是否有type | 建议需要添加 |
|------|--------|-----------|-----------|-----------|------------|
| 4897 | addCandidateBs | ❌ | ❌ | ❌ | ✅ name, shape |
| 4937 | addCandidateRis | ❌ | ❌ | ❌ | ✅ name, shape |
| 5600 | addObstacle | ❌ | ✅ | ❌ | ✅ name |
| 5631 | addZone | ❌ | ❌ | ❌ | ✅ name, shape |
| 5649 | addObserve | ❌ | ❌ | ❌ | ✅ name, shape |
| 5684 | addExistingBs | ❌ | ❌ | ❌ | ✅ name, shape |
| 5715 | addIntelligentPanel | ❌ | ❌ | ❌ | ✅ name, shape |
| 5748 | addCandidateBs | ❌ | ❌ | ❌ | ✅ name, shape |
| 5779 | addCandidateRis | ❌ | ❌ | ❌ | ✅ name, shape |
| 5806 | addUe | ❌ | ❌ | ✅ | ✅ name, shape |
| 9251 | addExistingBs | ❌ | ❌ | ❌ | ✅ name, shape |
| 9554 | addExistingBs | ❌ | ❌ | ❌ | ✅ name, shape |
| 10069 | addUe | ❌ | ❌ | ✅ | ✅ name, shape |
| 11153 | addObstacle | ❌ | ✅ | ❌ | ✅ name |
| 11323 | addObstacle | ❌ | ✅ | ❌ | ✅ name |
| 11434 | addZone | ❌ | ❌ | ❌ | ✅ name, shape |
| 11449 | addObserve | ❌ | ❌ | ❌ | ✅ name, shape |
| 11810 | addIntelligentPanel | ❌ | ❌ | ❌ | ✅ name, shape |

## 统计

- **总调用数**: 18
- **缺少 name 的调用**: 18 (100%)
- **缺少 shape 的调用**: 12 (67%)
- **缺少 type 的调用**: 16 (89%)
- **需要修复的调用**: 18 (100%)

## 关键发现

### 1. name 字段（全部缺失 100%）
所有调用都没有传递 `name` 字段。建议添加：
- addObstacle/addZone/addObserve: 使用自动生成的 seq 组合名称
- addExistingBs/addIntelligentPanel: 基地台/RIS 反射面板编号
- addUe: 行动终端编号
- addCandidateBs/addCandidateRis: 可放置位置编号

### 2. shape 字段缺失（67% 缺失）
- ✅ 已有: addObstacle (3次) 
- ❌ 缺失: addZone, addObserve, addExistingBs, addIntelligentPanel, addUe, addCandidateBs, addCandidateRis

### 3. type 字段
- ✅ 已有: addUe (2次，值为 'terminal')
- ❌ 缺失: 其他所有调用

### 4. 优先级修复建议
1. **高优先级**: 添加 `shape` 字段到所有缺失的调用
2. **中优先级**: 添加 `name` 字段（支持 UI 显示和调试）
3. **低优先级**: 添加 `type` 字段（某些调用已有）

