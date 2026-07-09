/** 2D polygon point on scene XZ plane. */
export type PolygonXZPoint = { x: number; z: number };

export type AxisAlignedRect = {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
};

function intersectWithVertical(
  a: PolygonXZPoint,
  b: PolygonXZPoint,
  x: number
): PolygonXZPoint {
  const dx = b.x - a.x;
  if (Math.abs(dx) < 1e-12) {
    return { x, z: a.z };
  }
  const t = (x - a.x) / dx;
  return { x, z: a.z + t * (b.z - a.z) };
}

function intersectWithHorizontal(
  a: PolygonXZPoint,
  b: PolygonXZPoint,
  z: number
): PolygonXZPoint {
  const dz = b.z - a.z;
  if (Math.abs(dz) < 1e-12) {
    return { x: a.x, z };
  }
  const t = (z - a.z) / dz;
  return { x: a.x + t * (b.x - a.x), z };
}

function clipPolygonByEdge(
  polygon: PolygonXZPoint[],
  inside: (p: PolygonXZPoint) => boolean,
  intersect: (a: PolygonXZPoint, b: PolygonXZPoint) => PolygonXZPoint
): PolygonXZPoint[] {
  if (polygon.length === 0) return [];

  const output: PolygonXZPoint[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const current = polygon[i];
    const previous = polygon[(i - 1 + polygon.length) % polygon.length];
    const currInside = inside(current);
    const prevInside = inside(previous);

    if (currInside) {
      if (!prevInside) {
        output.push(intersect(previous, current));
      }
      output.push(current);
    } else if (prevInside) {
      output.push(intersect(previous, current));
    }
  }
  return output;
}

/** Sutherland–Hodgman clip of a polygon to an axis-aligned rectangle on XZ. */
export function clipPolygonToAxisAlignedRect(
  polygon: PolygonXZPoint[],
  rect: AxisAlignedRect
): PolygonXZPoint[] {
  if (polygon.length < 3) return [];

  const minX = Math.min(rect.minX, rect.maxX);
  const maxX = Math.max(rect.minX, rect.maxX);
  const minZ = Math.min(rect.minZ, rect.maxZ);
  const maxZ = Math.max(rect.minZ, rect.maxZ);

  let clipped = polygon;
  clipped = clipPolygonByEdge(
    clipped,
    (p) => p.x >= minX,
    (a, b) => intersectWithVertical(a, b, minX)
  );
  clipped = clipPolygonByEdge(
    clipped,
    (p) => p.x <= maxX,
    (a, b) => intersectWithVertical(a, b, maxX)
  );
  clipped = clipPolygonByEdge(
    clipped,
    (p) => p.z >= minZ,
    (a, b) => intersectWithHorizontal(a, b, minZ)
  );
  clipped = clipPolygonByEdge(
    clipped,
    (p) => p.z <= maxZ,
    (a, b) => intersectWithHorizontal(a, b, maxZ)
  );

  return clipped.length >= 3 ? clipped : [];
}

export function polygonXZSignedArea(polygon: PolygonXZPoint[]): number {
  if (polygon.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum / 2;
}

export function polygonXZAreaAbs(polygon: PolygonXZPoint[]): number {
  return Math.abs(polygonXZSignedArea(polygon));
}
