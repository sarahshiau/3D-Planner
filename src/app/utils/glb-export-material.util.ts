import {
  AbstractMesh,
  Color3,
  Geometry,
  HemisphericLight,
  Material,
  Matrix,
  Mesh,
  MultiMaterial,
  PBRMaterial,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
  VertexBuffer,
} from '@babylonjs/core';
import type { FloatArray } from '@babylonjs/core/types';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';

type MeshSnapshot = {
  mesh: AbstractMesh;
  material: Material | null;
};

type VertexColorSnapshot = {
  mesh: AbstractMesh;
  hadColors: boolean;
  previous: FloatArray | null;
  previousUseVertexColors: boolean;
  originalGeometry?: Geometry | null;
};

type DisposeSnapshot = {
  material: Material;
  textures?: BaseTexture[];
};

/**
 * Babylon 將 StandardMaterial 轉 glTF 時會對 diffuse 乘 0.5（見 glTFMaterialExporter），
 * 且 GLB 不含 HemisphericLight。匯出前改為 unlit PBR，把編輯器中的受光外觀烘焙進 albedo。
 */
export function prepareSceneMaterialsForGlbExport(scene: Scene): () => void {
  const meshSnapshots: MeshSnapshot[] = [];
  const vertexColorSnapshots: VertexColorSnapshot[] = [];
  const disposeList: DisposeSnapshot[] = [];
  const cache = new Map<Material, Material>();

  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    for (const snap of vertexColorSnapshots) {
      restoreVertexColors(snap);
    }
    for (const snap of meshSnapshots) {
      if (!snap.mesh.isDisposed()) snap.mesh.material = snap.material;
    }

    const unique = [...new Set(disposeList.map((entry) => entry.material))];
    for (const material of unique) {
      if (isSubMaterialOfMulti(material, unique)) {
        continue;
      }
      detachSharedTextures(material);
      // 不可 disposeTextures：匯出材質與場景共用同一張貼圖（地圖底圖）
      material.dispose(false, false);
    }
    for (const texture of new Set(disposeList.flatMap(entry => entry.textures ?? []))) texture.dispose();
    cache.clear();
  };

  try {
    for (const mesh of scene.meshes) {
      const source = mesh.material;
      if (!source || source.getScene() !== scene) continue;
      meshSnapshots.push({ mesh, material: source });
      if (isBuildingMesh(mesh) && source instanceof StandardMaterial && !pickColorTexture(source)) {
        vertexColorSnapshots.push(applyBuildingVertexColors(mesh, source, scene));
        const material = standardToExportMaterial(source, scene, mesh);
        disposeList.push({ material });
        mesh.material = material;
      } else {
        mesh.material = resolveExportMaterial(source, scene, cache, disposeList, mesh);
      }
    }
    return restore;
  } catch (error) {
    restore();
    throw error;
  }
}

function isSubMaterialOfMulti(material: Material, materials: Material[]): boolean {
  for (const candidate of materials) {
    if (!(candidate instanceof MultiMaterial)) {
      continue;
    }
    if (candidate.subMaterials.includes(material)) {
      return true;
    }
  }
  return false;
}

function detachSharedTextures(material: Material): void {
  if (material instanceof StandardMaterial) {
    material.diffuseTexture = null;
    material.emissiveTexture = null;
    material.opacityTexture = null;
    material.bumpTexture = null;
    return;
  }
  if (material instanceof PBRMaterial) {
    material.albedoTexture = null;
    material.emissiveTexture = null;
    material.opacityTexture = null;
    material.bumpTexture = null;
    return;
  }
  if (material instanceof MultiMaterial) {
    for (const sub of material.subMaterials) {
      if (sub) {
        detachSharedTextures(sub);
      }
    }
  }
}

function resolveExportMaterial(
  source: Material,
  scene: Scene,
  cache: Map<Material, Material>,
  disposeList: DisposeSnapshot[],
  mesh?: AbstractMesh,
): Material {
  const cached = cache.get(source);
  if (cached) {
    return cached;
  }

  let created: Material;
  if (source instanceof MultiMaterial) {
    created = cloneMultiMaterialForExport(source, scene, cache, disposeList, mesh);
  } else if (source instanceof StandardMaterial) {
    created = standardToExportMaterial(source, scene, mesh);
    disposeList.push({ material: created });
  } else if (source instanceof PBRMaterial) {
    const sourceTextures = new Set(source.getActiveTextures());
    const clone = source.clone(`${source.name}__glb_export`) as PBRMaterial;
    const textures = clone.getActiveTextures().filter(texture => !sourceTextures.has(texture));
    created = boostPbrForExport(clone);
    disposeList.push({ material: created, textures });
  } else {
    created = source;
  }

  cache.set(source, created);
  return created;
}

function cloneMultiMaterialForExport(
  source: MultiMaterial,
  scene: Scene,
  cache: Map<Material, Material>,
  disposeList: DisposeSnapshot[],
  mesh?: AbstractMesh,
): MultiMaterial {
  const mm = new MultiMaterial(`${source.name}__glb_export`, scene);
  disposeList.push({ material: mm });
  mm.subMaterials = source.subMaterials.map((sub) =>
    sub ? resolveExportMaterial(sub, scene, cache, disposeList, mesh) : null,
  );
  return mm;
}

function standardToExportMaterial(std: StandardMaterial, scene: Scene, mesh?: AbstractMesh): Material {
  const isBuilding = mesh ? isBuildingMesh(mesh) : isBuildingMaterialName(std.name);
  const hasBakedVertexColors = isBuilding && !!mesh?.getVerticesData(VertexBuffer.ColorKind);

  if (hasBakedVertexColors) {
    return standardToExportUnlitVertexColor(std, scene);
  }

  return standardToExportPbr(std, scene);
}

/**
 * 建築：頂點色已烘焙（linear 空間），改用 PBR unlit + COLOR_0 匯出。
 * 使用 PBR 而非 StandardMaterial 的原因：
 *   StandardMaterial 匯出時 _ConvertToGLTFPBRMetallicRoughness 會對 diffuse 乘 0.5，
 *   造成 baseColorFactor=0.5；再乘以匯出器自動做的 gamma→linear 轉換，亮度砍半。
 *   PBR 路徑直接用 albedoColor 當 baseColorFactor，無 0.5 係數。
 */
function standardToExportUnlitVertexColor(std: StandardMaterial, scene: Scene): PBRMaterial {
  const mat = new PBRMaterial(`${std.name}__glb_export_vc`, scene);
  mat.unlit = true;
  mat.metallic = 0;
  mat.roughness = 1;
  mat.environmentIntensity = 0;
  mat.specularIntensity = 0;
  // baseColorFactor=white；實際顏色完全由頂點色 (COLOR_0, linear) 決定
  mat.albedoColor = Color3.White();
  mat.emissiveColor = Color3.Black();
  mat.alpha = std.alpha;
  mat.alphaMode = std.alphaMode;
  mat.backFaceCulling = std.backFaceCulling;
  mat.twoSidedLighting = std.twoSidedLighting;
  mat.transparencyMode = std.transparencyMode;
  return mat;
}

function standardToExportPbr(std: StandardMaterial, scene: Scene): PBRMaterial {
  const pbr = new PBRMaterial(`${std.name}__glb_export`, scene);
  copyMeshMaterialState(std, pbr);

  const colorTexture = pickColorTexture(std);
  pbr.unlit = true;
  pbr.metallic = 0;
  pbr.roughness = 1;
  pbr.environmentIntensity = 0;
  pbr.specularIntensity = 0;

  if (colorTexture) {
    pbr.albedoTexture = colorTexture;
    pbr.albedoColor = Color3.White();
  } else {
    pbr.albedoColor = bakeStandardMaterialColor(std, scene);
  }

  return pbr;
}

function applyBuildingVertexColors(
  mesh: AbstractMesh,
  std: StandardMaterial,
  scene: Scene,
): VertexColorSnapshot {
  const previous = mesh.getVerticesData(VertexBuffer.ColorKind) ?? null;
  const normals = mesh.getVerticesData(VertexBuffer.NormalKind);

  const previousUseVertexColors = mesh.useVertexColors;

  if (!normals || normals.length === 0) {
    return { mesh, hadColors: previous !== null, previous, previousUseVertexColors };
  }

  const vertexCount = normals.length / 3;
  const colors = new Float32Array(vertexCount * 4);
  const worldMatrix = mesh.getWorldMatrix();
  const normalMatrix = Matrix.Invert(worldMatrix).transpose();
  const localNormal = new Vector3();
  const worldNormal = new Vector3();

  for (let i = 0; i < vertexCount; i++) {
    localNormal.set(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]);
    Vector3.TransformNormalToRef(localNormal, normalMatrix, worldNormal);
    if (worldNormal.lengthSquared() > 1e-12) {
      worldNormal.normalize();
    }

    // computeBuildingLitColor 回傳 sRGB（Babylon 色彩空間）
    // PBR 路徑不做自動 gamma 轉換，glTF COLOR_0 需為 linear；手動轉換
    const litSrgb = computeBuildingLitColor(std, scene, worldNormal.y);
    const litLinear = litSrgb.toLinearSpace();
    colors[i * 4] = litLinear.r;
    colors[i * 4 + 1] = litLinear.g;
    colors[i * 4 + 2] = litLinear.b;
    colors[i * 4 + 3] = 1;
  }

  const originalGeometry = mesh instanceof Mesh && (mesh.geometry?.meshes.length ?? 0) > 1 ? mesh.geometry : null;
  const snapshot = { mesh, hadColors: previous !== null, previous, previousUseVertexColors, originalGeometry };
  try {
    if (originalGeometry) (mesh as Mesh).makeGeometryUnique();
    mesh.setVerticesData(VertexBuffer.ColorKind, colors, true);
    mesh.useVertexColors = true;
    return snapshot;
  } catch (error) {
    restoreVertexColors(snapshot);
    throw error;
  }
}

function restoreVertexColors(snap: VertexColorSnapshot): void {
  const mesh = snap.mesh as Mesh;
  if (mesh.isDisposed()) return;
  mesh.useVertexColors = snap.previousUseVertexColors;
  if (snap.originalGeometry) {
    const temporary = mesh.geometry;
    snap.originalGeometry.applyToMesh(mesh);
    if (temporary && temporary !== snap.originalGeometry) temporary.dispose();
    return;
  }
  if (!snap.hadColors) {
    mesh.removeVerticesData(VertexBuffer.ColorKind);
    return;
  }
  if (snap.previous) {
    mesh.setVerticesData(VertexBuffer.ColorKind, snap.previous, true);
  }
}

function computeBuildingLitColor(std: StandardMaterial, scene: Scene, normalY: number): Color3 {
  const hemi = sampleHemisphericForNormalY(scene, normalY);
  const lightContribution = hemi.add(std.ambientColor).add(scene.ambientColor ?? Color3.Black());
  return clampColor(std.emissiveColor.add(std.diffuseColor.multiply(lightContribution)));
}

function boostPbrForExport(source: PBRMaterial): PBRMaterial {
  const tex = source.albedoTexture ?? source.emissiveTexture;
  const wasLit = !source.unlit;
  const snapshotAlbedo = source.albedoColor.clone();
  const snapshotEmissive = source.emissiveColor.clone();
  const snapshotEmissiveIntensity = source.emissiveIntensity;

  source.unlit = true;
  source.metallic = 0;
  source.roughness = 1;
  source.environmentIntensity = 0;
  source.specularIntensity = 0;
  source.emissiveIntensity = 0;
  source.emissiveColor = Color3.Black();

  if (tex) {
    source.albedoTexture = tex;
    source.albedoColor = Color3.White();
  } else if (wasLit) {
    source.albedoColor = bakePbrAlbedoFromSnapshot(snapshotAlbedo, snapshotEmissive, snapshotEmissiveIntensity);
  } else {
    source.albedoColor = clampColor(snapshotAlbedo.scale(1.1));
  }

  return source;
}

function pickColorTexture(std: StandardMaterial): Texture | null {
  if (std.emissiveTexture instanceof Texture) {
    return std.emissiveTexture;
  }
  if (std.diffuseTexture instanceof Texture) {
    return std.diffuseTexture;
  }
  return null;
}

function isBuildingMesh(mesh: AbstractMesh): boolean {
  const meta = mesh.metadata ?? {};
  const type = String(meta.type ?? '').toLowerCase();
  if (type === 'building' || type === 'osm_building') {
    return true;
  }
  return /^building_/i.test(mesh.name);
}

function isBuildingMaterialName(name: string): boolean {
  return /^mat_\d+$/i.test(name) || /^building_/i.test(name);
}

function bakeStandardMaterialColor(std: StandardMaterial, scene: Scene): Color3 {
  if (std.disableLighting) {
    return clampColor(maxColor3(std.emissiveColor, std.diffuseColor));
  }

  const diffuse = std.diffuseColor;
  const emissive = std.emissiveColor;
  const ambient = std.ambientColor;
  const hemi = sampleSceneHemispheric(scene);
  const lit = diffuse.multiply(hemi).add(emissive).add(ambient.scale(0.35));
  return clampColor(lit.scale(1.15));
}

/** 與 Babylon HemisphericLight 一致：ground/sky 依法線 Y 混合後乘強度 */
function sampleHemisphericForNormalY(scene: Scene, normalY: number): Color3 {
  const t = Math.max(0, Math.min(1, normalY * 0.5 + 0.5));
  let total = Color3.Black();

  for (const light of scene.lights) {
    if (!(light instanceof HemisphericLight)) {
      continue;
    }
    const hemi = Color3.Lerp(light.groundColor, light.diffuse, t).scale(light.intensity);
    total = total.add(hemi);
  }

  if (total.r + total.g + total.b < 1e-6) {
    return new Color3(0.9, 0.9, 0.9);
  }

  return total;
}

function bakePbrAlbedoFromSnapshot(
  albedo: Color3,
  emissive: Color3,
  emissiveIntensity: number,
): Color3 {
  const lit = albedo.add(emissive.scale(Math.max(0, emissiveIntensity)));
  return clampColor(lit.scale(1.2));
}

function maxColor3(a: Color3, b: Color3): Color3 {
  return new Color3(Math.max(a.r, b.r), Math.max(a.g, b.g), Math.max(a.b, b.b));
}

function sampleSceneHemispheric(scene: Scene): Color3 {
  let total = Color3.Black();
  let weight = 0;

  for (const light of scene.lights) {
    if (!(light instanceof HemisphericLight)) {
      continue;
    }

    const sky = light.diffuse;
    const ground = light.groundColor;
    // 建築以垂直立面為主，略偏天空色；地面貼圖以水平面為主
    const facade = sky.scale(0.58).add(ground.scale(0.42));
    const horizontal = sky.scale(0.42).add(ground.scale(0.58));
    const blended = facade.scale(0.68).add(horizontal.scale(0.32));
    total = total.add(blended.scale(light.intensity));
    weight += light.intensity;
  }

  if (weight <= 0) {
    return new Color3(1, 1, 1);
  }

  return total.scale(1 / weight);
}

function clampColor(color: Color3): Color3 {
  return new Color3(
    Math.min(1, Math.max(0, color.r)),
    Math.min(1, Math.max(0, color.g)),
    Math.min(1, Math.max(0, color.b)),
  );
}

function copyMeshMaterialState(from: StandardMaterial, to: PBRMaterial): void {
  to.alpha = from.alpha;
  to.alphaMode = from.alphaMode;
  to.backFaceCulling = from.backFaceCulling;
  to.twoSidedLighting = from.twoSidedLighting;
  to.transparencyMode = from.transparencyMode;
  if (from.diffuseTexture instanceof Texture && from.diffuseTexture.hasAlpha) {
    to.useAlphaFromAlbedoTexture = true;
  }
}
