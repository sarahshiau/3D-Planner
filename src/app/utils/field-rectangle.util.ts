export function buildRectangleVertices(
  x: number,
  y: number,
  width: number,
  length: number,
  angleDeg: number,
): [number, number][] {
  const halfWidth = width / 2;
  const halfLength = length / 2;
  const radians = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const corners = [
    [-halfWidth, -halfLength],
    [halfWidth, -halfLength],
    [halfWidth, halfLength],
    [-halfWidth, halfLength],
  ];
  return corners.map(([dx, dy]) => [
    Number((x + dx * cos - dy * sin).toFixed(4)),
    Number((y + dx * sin + dy * cos).toFixed(4)),
  ]);
}
