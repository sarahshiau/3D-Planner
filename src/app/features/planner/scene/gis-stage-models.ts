import {
  Color3,
  MeshBuilder,
  PBRMaterial,
  SceneLoader,
  StandardMaterial,
  TransformNode,
  Vector3,
  type AssetContainer,
  type Scene,
} from '@babylonjs/core';

type Model = 'antenna' | 'das' | 'terminal' | 'tree';
const MODELS: Record<Model, { folder: string; file: string; root?: string }> = {
  antenna: { folder: 'assets/models/', file: 'antenna.glb', root: 'antenna_template_root' },
  das: { folder: 'assets/models/antenna/', file: 'basestation.glb' },
  terminal: { folder: 'assets/models/', file: 'phone.glb', root: 'terminal_template_root' },
  tree: { folder: 'assets/models/', file: 'jungle_tree.glb', root: 'maple_tree_template_root' },
};

export class GisStageModels {
  private readonly loads = new Map<Model, Promise<void>>();
  private readonly models = new Map<Model, { assets: AssetContainer; root?: TransformNode }>();
  private disposed = false;

  constructor(private readonly scene: Scene) {}

  root(model: Model): TransformNode | null {
    return this.models.get(model)?.root ?? null;
  }
  container(model: Model): AssetContainer | null {
    return this.models.get(model)?.assets ?? null;
  }

  ensure(model: Model): Promise<void> {
    if (this.disposed || this.models.has(model)) return Promise.resolve();
    const current = this.loads.get(model);
    if (current) return current;
    const load = this.load(model).finally(() => this.loads.delete(model));
    this.loads.set(model, load);
    return load;
  }

  dispose(): void {
    this.disposed = true;
    for (const { assets, root } of this.models.values()) {
      assets.dispose();
      root?.dispose();
    }
    this.models.clear();
    this.loads.clear();
  }

  private async load(model: Model): Promise<void> {
    const definition = MODELS[model];
    let assets: AssetContainer | undefined;
    let root: TransformNode | undefined;
    try {
      assets = await SceneLoader.LoadAssetContainerAsync(definition.folder, definition.file, this.scene);
      if (this.disposed || this.scene.isDisposed) {
        assets.dispose();
        return;
      }
      if (definition.root) {
        assets.addAllToScene();
        root = new TransformNode(definition.root, this.scene);
        for (const mesh of assets.meshes) {
          mesh.setEnabled(false);
          mesh.isPickable = false;
          mesh.parent = root;
        }
        if (model === 'tree') root.setEnabled(false);
      }
      this.models.set(model, { assets, root });
    } catch (error) {
      assets?.dispose();
      root?.dispose();
      if (!this.disposed && !this.scene.isDisposed)
        console.error(`GIS could not load ${definition.file}`, error);
    }
  }
}

export function createGisRisModel(scene: Scene, name: string): TransformNode {
  const ris = new TransformNode(name, scene);

  // ===== [RIS:PANEL] Main panel body =====
  // Dimension: 6 (X) × 4 (Y) × 0.5 (Z) - reduced thickness by another 1/2, adjusted aspect ratio to 6:4
  const panel = MeshBuilder.CreateBox(`${name}_panel`, { width: 6, height: 4, depth: 0.5 }, scene);
  panel.parent = ris;

  // ===== [RIS:MATERIAL] PBR Glass Material =====
  const pbr = new PBRMaterial(`${name}_pbr`, scene);

  // Glass effect parameters with yellow base
  pbr.albedoColor = new Color3(1.0, 1.0, 0.0); // Bright yellow
  pbr.alpha = 0.5; // Transparency
  pbr.transparencyMode = 2; // MATERIAL_ALPHABLEND

  // PBR metallic & roughness for glass-like reflection
  pbr.metallic = 0.1;
  pbr.roughness = 0.3;

  // Refractive effect (simulating glass refraction)
  pbr.directIntensity = 1.2; // Increase edge highlight for depth perception
  pbr.environmentIntensity = 0.8;

  // Emissive: subtle glow to simulate operational state
  pbr.emissiveColor = new Color3(0.0, 1.0, 0.0); // Green glow
  pbr.emissiveIntensity = 0.15;

  panel.material = pbr;
  panel.isPickable = true;
  panel.metadata = {
    ...(panel.metadata ?? {}),
    type: 'ris',
    risComponent: 'main_panel',
  };

  // ===== [RIS:GRID_TEXTURE] Grid detail on front face =====
  // We'll use a simple approach: create a thin plane with grid-like lines
  const gridPlane = MeshBuilder.CreatePlane(`${name}_grid`, { width: 6, height: 4 }, scene);
  gridPlane.parent = panel;
  gridPlane.position.z = 0.3; // Slightly offset in front of main panel (thickness/2 + 0.05)
  gridPlane.isPickable = false;

  // Grid-like material using StandardMaterial with custom emissive
  const gridMat = new StandardMaterial(`${name}_grid_mat`, scene);
  gridMat.emissiveColor = new Color3(0.0, 1.0, 0.0); // Green lines
  gridMat.backFaceCulling = false;
  gridMat.alpha = 0.4; // Semi-transparent grid overlay

  gridPlane.material = gridMat;

  // Create visual grid lines using thin cylinders to simulate micro-unit grid
  const gridCellSize = 2; // 2m x 2m grid cells
  const gridColor = new Color3(0.0, 1.0, 0.0); // Green

  // Vertical lines (X-axis division)
  for (let x = -3; x <= 3; x += gridCellSize) {
    const vLine = MeshBuilder.CreateTube(
      `${name}_vline_${x}`,
      {
        path: [new Vector3(x, -2, 0.3), new Vector3(x, 2, 0.3)],
        radius: 0.06,
        updatable: false,
      },
      scene,
    );
    vLine.parent = panel;
    vLine.isPickable = false;

    const lineMat = new StandardMaterial(`${name}_vline_mat_${x}`, scene);
    lineMat.emissiveColor = gridColor;
    lineMat.alpha = 0.6;
    vLine.material = lineMat;
  }

  // Horizontal lines (Y-axis division)
  for (let y = -2; y <= 2; y += 1) {
    const hLine = MeshBuilder.CreateTube(
      `${name}_hline_${y}`,
      {
        path: [new Vector3(-3, y, 0.3), new Vector3(3, y, 0.3)],
        radius: 0.06,
        updatable: false,
      },
      scene,
    );
    hLine.parent = panel;
    hLine.isPickable = false;

    const lineMat = new StandardMaterial(`${name}_hline_mat_${y}`, scene);
    lineMat.emissiveColor = gridColor;
    lineMat.alpha = 0.6;
    hLine.material = lineMat;
  }

  // ===== [RIS:EMISSIVE_LINES] Emissive glow lines on front =====
  // Create subtle horizontal lines to simulate operational state
  for (let i = 0; i < 5; i++) {
    const yOffset = -2 + i * 1; // Distribute 5 lines vertically
    const line = MeshBuilder.CreateTube(
      `${name}_emissive_line_${i}`,
      {
        path: [new Vector3(-3, yOffset, 0.3), new Vector3(3, yOffset, 0.3)],
        radius: 0.08,
        updatable: false,
      },
      scene,
    );
    line.parent = panel;
    line.isPickable = false;

    // Emissive line material (glowing green)
    const emissiveMat = new StandardMaterial(`${name}_emissive_line_mat_${i}`, scene);
    emissiveMat.emissiveColor = new Color3(0.0, 1.0, 0.0); // Bright green
    emissiveMat.alpha = 0.7;
    line.material = emissiveMat;
  }

  // ===== [RIS:FRAME] Dark border/frame around edges =====
  // Top frame
  const frameTop = MeshBuilder.CreateBox(
    `${name}_frame_top`,
    { width: 6.5, height: 0.2, depth: 0.65 },
    scene,
  );
  frameTop.parent = panel;
  frameTop.position.y = 2.1;
  frameTop.isPickable = false;

  // Bottom frame
  const frameBottom = MeshBuilder.CreateBox(
    `${name}_frame_bottom`,
    { width: 6.5, height: 0.2, depth: 0.65 },
    scene,
  );
  frameBottom.parent = panel;
  frameBottom.position.y = -2.1;
  frameBottom.isPickable = false;

  // Frame material: dark gray/silver
  const frameMat = new StandardMaterial(`${name}_frame_mat`, scene);
  frameMat.emissiveColor = new Color3(0.3, 0.3, 0.35); // Dark gray
  frameMat.specularColor = new Color3(0.6, 0.6, 0.6); // Silver specular
  frameTop.material = frameMat;
  frameBottom.material = frameMat.clone(`${name}_frame_mat_bottom`);

  // ===== [RIS:SUPPORT] Base stand (cylindrical support) =====
  const support = MeshBuilder.CreateCylinder(`${name}_support`, { height: 0.5, diameter: 1.2 }, scene);
  support.parent = ris;
  support.position.y = -2.25; // Below the panel
  support.isPickable = false;

  // Support material: metallic gray
  const supportMat = new StandardMaterial(`${name}_support_mat`, scene);
  supportMat.emissiveColor = new Color3(0.4, 0.4, 0.4);
  supportMat.specularColor = new Color3(0.8, 0.8, 0.8);
  supportMat.specularPower = 32;
  support.material = supportMat;

  // Small base footprint
  const basePlate = MeshBuilder.CreateCylinder(`${name}_base_plate`, { height: 0.1, diameter: 1.5 }, scene);
  basePlate.parent = ris;
  basePlate.position.y = -2.55;
  basePlate.isPickable = false;
  basePlate.material = supportMat.clone(`${name}_base_mat`);

  // ===== [RIS:METADATA] =====
  ris.metadata = {
    type: 'ris',
    risType: 'panel_assembly',
    blocksSignal: true, // RIS acts as potential blocker depending on configuration
  };

  return ris;
}
