import {
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  Color3,
} from '@babylonjs/core';

/** 與 EditScene 場景內 5G 程序化基站相同的外觀幾何（供放置與工具列縮圖共用） */
export function buildOutdoorStandardAntennaMesh(
  scene: Scene,
  parent: TransformNode,
  ownerUniqueId: number
): void {
  const poleMat = new StandardMaterial('antenna_std_pole_mat', scene);
  poleMat.diffuseColor = new Color3(0.25, 0.25, 0.25);

  const frameMat = new StandardMaterial('antenna_std_frame_mat', scene);
  frameMat.diffuseColor = new Color3(0.2, 0.2, 0.2);

  const panelMat = new StandardMaterial('antenna_std_panel_mat', scene);
  panelMat.diffuseColor = new Color3(0.95, 0.95, 0.95);

  const poleHeight0 = 6.5;
  const poleHeight = poleHeight0 * (2 / 3);
  const pole = MeshBuilder.CreateCylinder('antenna_std_pole', { height: poleHeight, diameter: 0.12 }, scene);
  pole.parent = parent;
  pole.position = new Vector3(0, poleHeight / 2, 0);
  pole.material = poleMat;
  pole.isPickable = true;
  pole.metadata = { ...(pole.metadata ?? {}), ownerMeshUniqueId: ownerUniqueId, role: 'pole' };

  const top = new TransformNode('antenna_std_top', scene);
  top.parent = parent;
  top.position.set(0, poleHeight, 0);

  const R = 0.38;
  const y0 = -0.55;
  const y1 = 0.55;
  const tubeRadius = 0.018;
  const sqrt3 = Math.sqrt(3);

  const V0 = new Vector3(R, y0, 0);
  const V1 = new Vector3(-R / 2, y0, (R * sqrt3) / 2);
  const V2 = new Vector3(-R / 2, y0, -(R * sqrt3) / 2);

  const T0 = V0.add(new Vector3(0, y1 - y0, 0));
  const T1 = V1.add(new Vector3(0, y1 - y0, 0));
  const T2 = V2.add(new Vector3(0, y1 - y0, 0));

  const createTube = (name: string, path: Vector3[]) => {
    const tube = MeshBuilder.CreateTube(name, { path, radius: tubeRadius, updatable: false }, scene);
    tube.parent = top;
    tube.material = frameMat;
    tube.isPickable = true;
    tube.metadata = { ...(tube.metadata ?? {}), ownerMeshUniqueId: ownerUniqueId, role: 'frame' };
    return tube;
  };

  createTube('antenna_std_frame_v0v1', [V0, V1]);
  createTube('antenna_std_frame_v1v2', [V1, V2]);
  createTube('antenna_std_frame_v2v0', [V2, V0]);

  createTube('antenna_std_frame_t0t1', [T0, T1]);
  createTube('antenna_std_frame_t1t2', [T1, T2]);
  createTube('antenna_std_frame_t2t0', [T2, T0]);

  createTube('antenna_std_frame_v0t0', [V0, T0]);
  createTube('antenna_std_frame_v1t1', [V1, T1]);
  createTube('antenna_std_frame_v2t2', [V2, T2]);

  const panelW = 0.22;
  const panelH = 1.05;
  const panelD = 0.06;
  const yPanel = 0;
  const offset = 0.20;
  const offsetVertex = 0.25;
  const edgeMargin = 0.18;
  const edgeGap = 0.18;
  const centerXZ = new Vector3(0, 0, 0);

  const computeEdgeOutwardNormal = (A: Vector3, B: Vector3, center: Vector3): Vector3 => {
    const e = B.subtract(A);
    e.y = 0;
    if (e.length() < 1e-6) return Vector3.Zero();
    e.normalize();
    let n = Vector3.Cross(Vector3.Up(), e).normalize();
    const M = A.add(B).scale(0.5);
    if (Vector3.Dot(n, M.subtract(center)) < 0) {
      n = n.scale(-1);
    }
    return n.normalize();
  };

  const createPanelAt = (name: string, pos: Vector3, normal: Vector3) => {
    const panel = MeshBuilder.CreateBox(name, { width: panelW, height: panelH, depth: panelD }, scene);
    panel.parent = top;
    panel.position = pos;
    panel.material = panelMat;
    panel.isPickable = true;
    panel.metadata = { ...(panel.metadata ?? {}), ownerMeshUniqueId: ownerUniqueId, role: 'panel' };

    panel.lookAt(pos.add(normal));
    panel.rotation.x = 0;
    panel.rotation.z = 0;

    return panel;
  };

  const n01 = computeEdgeOutwardNormal(V0, V1, centerXZ);
  const n12 = computeEdgeOutwardNormal(V1, V2, centerXZ);
  const n20 = computeEdgeOutwardNormal(V2, V0, centerXZ);

  const mid = 0.5;
  const halfSpan = Math.min(0.5 - edgeMargin, 0.5 - edgeGap * 0.5);
  const t1 = mid - halfSpan * 0.55;
  const t2 = mid + halfSpan * 0.55;

  const edgeTs = [t1, t2];

  for (const t of edgeTs) {
    const p01 = Vector3.Lerp(V0, V1, t);
    p01.y = yPanel;
    createPanelAt(`antenna_std_panel_v0v1_${t}`, p01.add(n01.scale(offset)), n01);

    const p12 = Vector3.Lerp(V1, V2, t);
    p12.y = yPanel;
    createPanelAt(`antenna_std_panel_v1v2_${t}`, p12.add(n12.scale(offset)), n12);

    const p20 = Vector3.Lerp(V2, V0, t);
    p20.y = yPanel;
    createPanelAt(`antenna_std_panel_v2v0_${t}`, p20.add(n20.scale(offset)), n20);
  }

  const nb0 = n01.add(n20).normalize();
  const nb1 = n01.add(n12).normalize();

  const pT0 = T0.add(nb0.scale(offsetVertex));
  pT0.y = yPanel;
  createPanelAt('antenna_std_panel_T0', pT0, nb0);

  const pT1 = T1.add(nb1.scale(offsetVertex));
  pT1.y = yPanel;
  createPanelAt('antenna_std_panel_T1', pT1, nb1);

  const topAntennaHeight = 1.2;
  const topAntennaDiameter = 0.02;
  const topY = y1 + 0.25;

  const antenna1 = MeshBuilder.CreateCylinder(
    'antenna_std_top_1',
    { height: topAntennaHeight, diameter: topAntennaDiameter },
    scene
  );
  antenna1.parent = top;
  antenna1.position = T0.add(nb0.scale(0.06));
  antenna1.position.y = topY;
  antenna1.material = frameMat;
  antenna1.isPickable = true;
  antenna1.metadata = {
    ...(antenna1.metadata ?? {}),
    ownerMeshUniqueId: ownerUniqueId,
    role: 'rod',
    anchorRole: 'antennaTop',
  };

  const antenna2 = MeshBuilder.CreateCylinder(
    'antenna_std_top_2',
    { height: topAntennaHeight, diameter: topAntennaDiameter },
    scene
  );
  antenna2.parent = top;
  antenna2.position = T1.add(nb1.scale(0.06));
  antenna2.position.y = topY;
  antenna2.material = frameMat;
  antenna2.isPickable = true;
  antenna2.metadata = { ...(antenna2.metadata ?? {}), ownerMeshUniqueId: ownerUniqueId, role: 'rod' };
}
