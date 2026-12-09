/**
 * Coordinate conversion utility between:
 * - MathCoord3D (canonical/backend-facing, left-bottom origin)
 * - SceneCoord3D (Babylon-facing, center origin on x-z plane)
 *
 * We keep two coordinate systems because backend math/domain data and
 * Babylon rendering use different origins and axes conventions.
 */

export type MathCoord3D = {
  x: number; // x: right
  y: number; // y: forward on the field plane
  z: number; // z: height
};

export type SceneCoord3D = {
  x: number; // x: right
  y: number; // y: height in Babylon
  z: number; // z: forward/back on x-z ground plane
};

/** Babylon world and field positions share a horizontal origin and use different height axes. */
export function sceneToFieldPosition(
  scene: SceneCoord3D,
  origin: Pick<SceneCoord3D, 'x' | 'z'> = { x: 0, z: 0 },
): MathCoord3D {
  return { x: scene.x - origin.x, y: scene.z - origin.z, z: scene.y };
}

export function fieldToScenePosition(
  field: MathCoord3D,
  origin: Pick<SceneCoord3D, 'x' | 'z'> = { x: 0, z: 0 },
): SceneCoord3D {
  return { x: field.x + origin.x, y: field.z, z: field.y + origin.z };
}

/**
 * Scene -> Math
 * Fixed rules:
 * math.x = scene.x + width / 2
 * math.y = scene.z + height / 2
 * math.z = scene.y
 */
export function sceneToMath(
  scene: SceneCoord3D,
  width: number,
  height: number
): MathCoord3D {
  return sceneToFieldPosition(scene, { x: -width / 2, z: -height / 2 });
}

/**
 * Math -> Scene
 * Fixed rules:
 * scene.x = math.x - width / 2
 * scene.z = math.y - height / 2
 * scene.y = math.z
 */
export function mathToScene(
  math: MathCoord3D,
  width: number,
  height: number
): SceneCoord3D {
  return fieldToScenePosition(math, { x: -width / 2, z: -height / 2 });
}

