import { Matrix } from '@babylonjs/core';
import {
  AbstractMesh,
  Color3,
  MeshBuilder,
  PointerDragBehavior,
  StandardMaterial,
  TransformNode,
  Vector3,
  type Scene,
} from '@babylonjs/core';
import earcut from 'earcut';
import type { FieldDomainState, FieldRow, FieldRowBase } from '../../../models/field-domain.model';
import { isLegacyCategoryFieldRowId, isNameBasedFieldRowId } from '../../../utils/field-object-id.util';
import { fieldRows } from '../../../utils/field-scene-identity.util';
import type { ViewFilters } from '../editing/editor-events';

export type RegistryCategory = FieldRow['category'];

export type GisFieldViewFilters = Omit<ViewFilters, 'showSuggestedBsInstalls' | 'showSuggestedRisInstalls'>;

export interface SceneObjectRegistryEntry {
  rowId: string;
  category: RegistryCategory;
  ownerNode: TransformNode;
  rootMesh: AbstractMesh | null;
  childMeshIds: number[];
  metadataType?: string | null;
  itemId?: string | number | null;
}

const radioNames = new Set([
  'antenna',
  'das_antenna',
  'antenna_placeable',
  'ris',
  'ris_panel',
  'ris_placeable',
  'phone',
  'ue',
]);

export function collectGisAntennaOwners(scene: Scene): TransformNode[] {
  const owners = new Map<number, TransformNode>();
  for (const mesh of scene.meshes) {
    let typedNode = mesh as TransformNode;
    while (!typedNode.metadata?.type && typedNode.parent instanceof TransformNode) {
      typedNode = typedNode.parent;
    }
    if (typedNode.metadata?.type !== 'antenna') continue;
    let root = mesh as TransformNode;
    while (root.parent instanceof TransformNode) root = root.parent;
    owners.set(root.uniqueId, root);
  }
  return [...owners.values()];
}

function isStandaloneGeometryRow(rowId: string, category: unknown): boolean {
  if (category === 'obstacle' || category === 'observe' || category === 'zone' || category === 'landscape')
    return true;
  if (isLegacyCategoryFieldRowId(rowId, 'obs') || isLegacyCategoryFieldRowId(rowId, 'obv')) return true;
  if (isNameBasedFieldRowId(rowId)) return !radioNames.has(rowId.replace(/_\d{3}$/i, ''));
  return rowId.startsWith('obstacle_') || rowId.startsWith('observe_') || rowId.startsWith('zone_');
}

export class GisSceneObjects {
  private readonly rows = new Map<string, SceneObjectRegistryEntry>();

  constructor(private readonly canShow = (_entry: SceneObjectRegistryEntry) => true) {}

  get size(): number {
    return this.rows.size;
  }
  get(id: string): SceneObjectRegistryEntry | undefined {
    return this.rows.get(id);
  }
  has(id: string): boolean {
    return this.rows.has(id);
  }
  hasCategory(category: RegistryCategory): boolean {
    for (const entry of this.rows.values()) {
      if (entry.category === category && this.canShow(entry)) return true;
    }
    return false;
  }
  values() {
    return this.rows.values();
  }
  entries() {
    return this.rows.entries();
  }
  clear(): void {
    this.rows.clear();
  }

  applyViewFilters(filters: GisFieldViewFilters): void {
    this.setVisibility({
      ue: filters.showTerminals,
      existingBs: filters.showAntennas,
      obstacle: filters.showObstacles,
      observe: filters.showObserveZones,
      zone: filters.showCustomRegions,
    });
  }

  setVisibility(byCategory: Partial<Record<RegistryCategory, boolean>>): void {
    for (const entry of this.rows.values()) {
      const enabled = byCategory[entry.category];
      if (enabled === undefined) continue;
      try {
        entry.ownerNode.setEnabled(enabled && this.canShow(entry));
      } catch {}
    }
  }

  findOwnerNear(scene: Scene | null, point: Vector3, types: string[]): TransformNode | null {
    if (!scene || !point) return null;
    const wanted = new Set(types);
    let closestDistance = 2.5;
    let closest: TransformNode | null = null;
    for (const node of [...scene.transformNodes, ...scene.meshes]) {
      if (!wanted.has(node.metadata?.type) || node.metadata?.isSceneObjectOwner !== true) continue;
      const position = node.getAbsolutePosition();
      const distance = Math.hypot(position.x - point.x, position.z - point.z);
      if (distance < closestDistance) {
        closest = node;
        closestDistance = distance;
      }
    }
    return closest ? (this.resolveOwner(scene, closest) ?? closest) : null;
  }

  register(
    rowId: string,
    category: RegistryCategory,
    ownerNode: TransformNode,
    root: TransformNode | null,
    metadataType?: string | null,
    itemId?: string | number | null,
  ): void {
    if (!rowId) return;
    const rootMesh = root instanceof AbstractMesh ? root : null;
    const descendants = new Set([
      ...ownerNode.getChildMeshes(false),
      ...(rootMesh?.getChildMeshes(false) ?? []),
    ]);
    const entry = {
      rowId,
      category,
      ownerNode,
      rootMesh,
      metadataType,
      itemId,
      childMeshIds: [...descendants].map((mesh) => mesh.uniqueId),
    };
    this.rows.set(rowId, entry);
    if (!this.canShow(entry)) ownerNode.setEnabled(false);
    this.bindIdentity(ownerNode, rowId, category, undefined, rootMesh);
  }

  bindIdentity(
    owner: TransformNode,
    rowId: string,
    category: string,
    type?: string,
    root?: TransformNode | null,
  ): void {
    const nodes = new Set([
      owner,
      ...owner.getDescendants(false),
      ...(root ? [root, ...root.getDescendants(false)] : []),
    ]);
    for (const node of nodes) {
      node.metadata = {
        ...node.metadata,
        ...(type ? { type } : {}),
        category,
        fieldRowId: rowId,
        ownerMeshUniqueId: owner.uniqueId,
        isSceneObjectOwner: node === owner,
      };
    }
  }

  rename(previousId: string, rowId: string): void {
    const entry = this.rows.get(previousId);
    if (!entry || previousId === rowId) return;
    this.rows.delete(previousId);
    this.rows.set(rowId, { ...entry, rowId });
    this.bindIdentity(entry.ownerNode, rowId, entry.category, undefined, entry.rootMesh);
  }

  take(rowId: string): SceneObjectRegistryEntry | undefined {
    const entry = this.rows.get(rowId);
    this.rows.delete(rowId);
    return entry;
  }

  getByOwnerId(id: number): SceneObjectRegistryEntry | null {
    for (const entry of this.rows.values()) {
      if (!entry.ownerNode.isDisposed() && entry.ownerNode.uniqueId === id) return entry;
    }
    return null;
  }

  getByTarget(target: TransformNode | null | undefined): SceneObjectRegistryEntry | null {
    if (!target || target.isDisposed()) return null;
    // Prefer the actual hierarchy, including detached roots, over stale field-row hints.
    let registeredChild: SceneObjectRegistryEntry | null = null;
    for (const entry of this.rows.values()) {
      if (entry.ownerNode.isDisposed()) continue;
      if (
        target === entry.ownerNode ||
        target === entry.rootMesh ||
        target.isDescendantOf(entry.ownerNode) ||
        (entry.rootMesh && target.isDescendantOf(entry.rootMesh))
      )
        return entry;
      if (entry.childMeshIds.includes(target.uniqueId)) registeredChild = entry;
    }
    if (registeredChild) return registeredChild;
    const ownerId = target.metadata?.ownerMeshUniqueId;
    return typeof ownerId === 'number' ? this.getByOwnerId(ownerId) : null;
  }

  resolveOwner(scene: Scene | null, target: TransformNode | null | undefined): TransformNode | null {
    if (!scene || !target || target.isDisposed() || target.getScene() !== scene) return null;
    for (let node = target; node instanceof TransformNode; node = node.parent as TransformNode) {
      const { isSceneObjectOwner, ownerMeshUniqueId } = node.metadata ?? {};
      if (isSceneObjectOwner && (ownerMeshUniqueId == null || ownerMeshUniqueId === node.uniqueId))
        return node;
    }
    const linked = this.getByTarget(target);
    if (linked) return linked.ownerNode;
    const owner = target.metadata?.ownerMeshUniqueId;
    return typeof owner === 'number'
      ? (scene.getMeshByUniqueId(owner) ?? scene.getTransformNodeByUniqueId(owner) ?? target)
      : target;
  }

  findByMetadata(scene: Scene | null, rowId: string): TransformNode | null {
    if (!scene) return null;
    const matches = scene.meshes.filter((mesh) => mesh.metadata?.fieldRowId === rowId);
    return (
      matches.find((mesh) => mesh.metadata?.isGizmoAnchor !== true) ??
      matches.find(
        (mesh) => mesh.metadata?.isBuildingObstacle === true || mesh.metadata?.type === 'building',
      ) ??
      matches[0] ??
      scene.transformNodes.find(
        (node) => node.metadata?.fieldRowId === rowId && node.metadata?.isGizmoAnchor !== true,
      ) ??
      null
    );
  }

  findFieldTarget(
    scene: Scene | null,
    row: Partial<Pick<FieldRowBase, 'id' | 'meshId' | 'ownerMeshId'>>,
  ): TransformNode | null {
    if (!scene) return null;
    const registered = row.id ? this.get(row.id)?.ownerNode : undefined;
    if (registered && !registered.isDisposed()) return registered;
    for (const id of [row.ownerMeshId, row.meshId]) {
      const mesh = id == null ? null : scene.getMeshByUniqueId(id);
      if (mesh && !mesh.isDisposed()) return mesh;
    }
    return (
      (row.id && this.findByMetadata(scene, row.id)) ||
      (row.ownerMeshId == null ? null : scene.getTransformNodeByUniqueId(row.ownerMeshId))
    );
  }

  remove(owner: TransformNode, root: AbstractMesh | null = null): void {
    if (root && root !== owner && !root.isDescendantOf(owner) && !root.isDisposed())
      root.dispose(false, false);
    if (!owner.isDisposed()) owner.dispose(false, false);
  }

  reconcile(
    scene: Scene,
    state: FieldDomainState,
    beforeRemove: (owner: TransformNode, root: TransformNode | null) => void,
  ): void {
    const activeIds = new Set(Array.from(fieldRows(state), (row) => row.id));
    for (const [id, entry] of this.rows) {
      if (activeIds.has(id)) continue;
      this.rows.delete(id);
      beforeRemove(entry.ownerNode, entry.rootMesh);
      this.remove(entry.ownerNode, entry.rootMesh);
    }

    // Legacy geometry may only carry metadata while the project is being restored.
    if (
      !state.obstacles.length &&
      !state.existingBs.length &&
      !state.intelligentPanels.length &&
      !state.ueList.length
    )
      return;
    const geometryIds = new Set([...state.obstacles, ...state.observes, ...state.zones].map((row) => row.id));
    const removed = new Set<string>();
    for (const node of [...scene.meshes, ...scene.transformNodes]) {
      const { fieldRowId, category } = node.metadata ?? {};
      if (
        typeof fieldRowId === 'string' &&
        !geometryIds.has(fieldRowId) &&
        isStandaloneGeometryRow(fieldRowId, category)
      ) {
        removed.add(fieldRowId);
      }
    }
    for (const id of removed) {
      const target = this.findByMetadata(scene, id);
      if (!target) continue;
      const staleOwner = target.metadata?.ownerMeshUniqueId;
      const owner =
        staleOwner == null
          ? target
          : (scene.getMeshByUniqueId(staleOwner) ?? scene.getTransformNodeByUniqueId(staleOwner) ?? target);
      beforeRemove(owner, target);
      for (const child of owner.getChildMeshes(false)) if (!child.isDisposed()) child.dispose(false, true);
      for (const child of owner.getChildTransformNodes(false)) if (!child.isDisposed()) child.dispose(false);
      if (!owner.isDisposed()) owner.dispose(false, owner instanceof AbstractMesh);
    }
  }

  clone(owner: TransformNode, spacing: number, cameraYaw: number): TransformNode | null {
    const parent = owner.parent?.metadata?.isGizmoAnchor ? null : owner.parent;
    const clone = owner.clone(`${owner.name}_dup_${Date.now()}`, parent);
    if (!clone) return null;
    clone.parent = parent;
    clone.setEnabled(true);
    const root = this.getByOwnerId(owner.uniqueId)?.rootMesh;
    if (root && root !== owner && !root.isDescendantOf(owner) && !owner.isDescendantOf(root)) {
      const rootClone = root.clone(`${root.name}_dup`, root.parent);
      if (!rootClone) {
        clone.dispose(false, false);
        return null;
      }
      rootClone.setParent(clone, true);
    }
    for (const node of new Set([clone, ...clone.getDescendants(false)])) {
      if (!(node instanceof TransformNode)) continue;
      for (const behavior of [...node.behaviors]) {
        if (behavior instanceof PointerDragBehavior) node.removeBehavior(behavior);
      }
      const metadata = node.metadata ?? {};
      let copy: Record<string, unknown>;
      try {
        copy = JSON.parse(JSON.stringify(metadata));
      } catch {
        copy = { ...metadata };
      }
      for (const key of [
        'fieldRowId',
        '__gizmoAnchorUid',
        'isGizmoAnchor',
        '__buildingMeshUid',
        'fieldSyncRefBounds',
        'fieldSyncBaseScale',
      ])
        delete copy[key];
      node.metadata = { ...copy, ownerMeshUniqueId: clone.uniqueId, isSceneObjectOwner: node === clone };
    }
    owner.computeWorldMatrix(true);
    const offset = new Vector3(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw)).scale(spacing);
    clone.setAbsolutePosition(owner.getAbsolutePosition().add(offset));
    clone.computeWorldMatrix(true);
    for (const mesh of clone.getChildMeshes(false)) mesh.computeWorldMatrix(true);
    return clone;
  }
}

export function createGisPrimitive(
  scene: Scene,
  kind: string,
  point: Vector3,
  placedOn: 'ground' | 'building',
) {
  const size = 20;
  const stamp = Date.now();
  const mesh =
    kind === 'sphere'
      ? MeshBuilder.CreateSphere(`obstacle_sphere_${stamp}`, { diameter: size }, scene)
      : kind === 'cylinder'
        ? MeshBuilder.CreateCylinder(`obstacle_cylinder_${stamp}`, { height: size, diameter: size }, scene)
        : kind === 'trapezoid'
          ? MeshBuilder.ExtrudePolygon(
              `obstacle_trapezoid_${stamp}`,
              {
                // The shape is a trapezoid in plan view. The API supplies the
                // bounding dimensions only, so centre a half-width short edge.
                shape: [
                  new Vector3(-size / 2, 0, -size / 2),
                  new Vector3(size / 2, 0, -size / 2),
                  new Vector3(size / 4, 0, size / 2),
                  new Vector3(-size / 4, 0, size / 2),
                ],
                depth: size,
              },
              scene,
              earcut,
            )
          : MeshBuilder.CreateBox(`obstacle_box_${stamp}`, { size }, scene);
  if (kind === 'trapezoid') mesh.bakeTransformIntoVertices(Matrix.Translation(0, size / 2, 0));
  mesh.position.set(point.x, point.y + size / 2, point.z);
  mesh.isPickable = true;
  mesh.metadata = { ...mesh.metadata, type: 'obstacle', obstacleKind: kind, placedOn };
  return mesh;
}

export function createGisObjectOwner(
  scene: Scene,
  name: string,
  size: number,
  point: Pick<Vector3, 'x' | 'y' | 'z'>,
  pickable: boolean,
) {
  const owner = MeshBuilder.CreateBox(name, { size }, scene);
  owner.isVisible = false;
  owner.isPickable = pickable;
  owner.position.set(point.x, point.y, point.z);
  return owner;
}

export function createGisRegionBox(
  scene: Scene,
  name: string,
  type: 'customZone' | 'observeZone',
  center: Pick<Vector3, 'x' | 'y' | 'z'>,
  options: {
    width?: number;
    depth?: number;
    angle?: number;
    color?: Color3;
    placedOn: 'ground' | 'building';
    restored?: boolean;
    outline?: [number, number][];
    radius?: number;
  },
) {
  const height = 15;
  let box;
  if (options.radius !== undefined) {
    box = MeshBuilder.CreateCylinder(name, { height, diameter: 2 * options.radius, tessellation: 64 }, scene);
  } else if (options.outline) {
    const shape = options.outline.map(([x, y]) => new Vector3(x, 0, y));
    box = MeshBuilder.ExtrudePolygon(name, { shape, depth: height }, scene, earcut);
  } else {
    box = MeshBuilder.CreateBox(
      name,
      { width: options.width ?? 50, depth: options.depth ?? 50, height },
      scene,
    );
  }
  // Babylon extrudes down from y=0, while the box and cylinder are centred on y=0.
  box.position.set(center.x, center.y + (options.outline ? height / 2 : 0), center.z);
  box.rotation.y = (-(options.angle ?? 0) * Math.PI) / 180;
  const material = new StandardMaterial(`${name}_mat`, scene);
  material.backFaceCulling = false;
  material.alpha = type === 'observeZone' ? 0.25 : 0.3;
  if (type === 'observeZone') material.diffuseColor = new Color3(1, 0.6, 0.2);
  else if (options.color) material.diffuseColor = options.color;
  box.material = material;
  box.renderingGroupId = 3;
  const engine = scene.getEngine() as ReturnType<Scene['getEngine']> & { setDepthFunctionToAlways?(): void };
  box.onBeforeRenderObservable.add(() => engine.setDepthFunctionToAlways?.());
  box.onAfterRenderObservable.add(() => engine.setDepthFunctionToLessOrEqual());
  box.isPickable = true;
  box.metadata = {
    type,
    regionKind: type,
    placedOn: options.placedOn,
    blocksSignal: false,
    ...(options.restored ? { restoredFromApi: true } : {}),
  };
  return box;
}
