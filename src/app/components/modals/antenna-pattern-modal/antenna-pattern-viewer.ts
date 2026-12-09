// antenna-pattern-viewer.ts
// Purpose: Encapsulate Babylon.js 3D antenna pattern visualization logic
// Separates rendering concerns from Angular component lifecycle

import {
  Engine,
  Scene,
  ArcRotateCamera,
  HemisphericLight,
  Vector3,
  MeshBuilder,
  Mesh,
  StandardMaterial,
  Color3,
  VertexBuffer,
  TransformNode,
  AbstractMesh,
  DynamicTexture,
} from '@babylonjs/core';
import { scaleLinear } from 'd3-scale';
import { interpolateRdYlBu } from 'd3-scale-chromatic';
import type { PatternSheet } from '../../../services/antenna-pattern/antenna-pattern.types';
import type { PatternStats } from '../../../services/antenna-pattern/antenna-pattern-model.service';

// Theta mapping mode for angle transformation
type ThetaMapMode = 'identity' | 'flip180' | 'shift90minus' | 'shift90plus';

export class AntennaPatternViewer {
  private engine: Engine | null = null;
  private scene: Scene | null = null;
  private camera: ArcRotateCamera | null = null;
  private mesh: Mesh | null = null;

  // Phase 5A: Reference rings from Excel data
  private patternSheet: PatternSheet | null = null;
  private patternStats: PatternStats | null = null;
  private patternModel: any = null; // PatternModel instance for mode switching
  private ringRoot: TransformNode | null = null;
  private ringMarkers: AbstractMesh[] = [];
  private tooltipLabel: Mesh | null = null;
  private hoverHandlersInstalled = false;

  // Phase 5A-3: Theta mapping mode persistence
  private thetaMapMode: ThetaMapMode = 'identity';
  private currentGetGain: ((theta: number, phi: number) => number) | null = null;
  private currentStats: { gMin: number; gMax: number } | null = null;

  // Viewer rendering constants (must match buildFromGainFn)
  private readonly rMin = 0.3;
  private readonly rMax = 2.0;

  /**
   * Unified spherical to Cartesian conversion (pure transformation)
   * 
   * Does NOT modify angles - performs direct conversion
   * Babylon: Y-up coordinate system
   * 
   * @param thetaDeg - Theta angle in degrees (used as-is)
   * @param phiDeg - Phi angle in degrees (used as-is)
   * @param r - Radius
   * @returns Vector3 position in Cartesian space
   */
  private sphericalToCartesian(thetaDeg: number, phiDeg: number, r: number): Vector3 {
    const th = (thetaDeg * Math.PI) / 180;
    const ph = (phiDeg * Math.PI) / 180;

    const sinT = Math.sin(th);
    const x = sinT * Math.cos(ph) * r;
    const y = Math.cos(th) * r;
    const z = sinT * Math.sin(ph) * r;
    return new Vector3(x, y, z);
  }

  /**
   * Initialize Babylon engine, scene, camera, and lighting
   * @param canvas - HTMLCanvasElement to render into
   */
  init(canvas: HTMLCanvasElement): void {
    if (this.engine) {
      console.warn('[AntennaPatternViewer] already initialized');
      return;
    }

    // Phase 5A-3: Load theta mapping mode from global persistence
    const globalMode = (window as any).__apThetaMapMode;
    if (globalMode && typeof globalMode === 'string') {
      const validModes: ThetaMapMode[] = ['identity', 'flip180', 'shift90minus', 'shift90plus'];
      if (validModes.includes(globalMode as ThetaMapMode)) {
        this.thetaMapMode = globalMode as ThetaMapMode;
              }
    }

    // Create engine
    this.engine = new Engine(canvas, true, {
      preserveDrawingBuffer: true,
      stencil: true
    });

    // Create scene
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color3(0.05, 0.05, 0.08).toColor4();

    // Create camera
    this.camera = new ArcRotateCamera(
      'patternCamera',
      Math.PI / 4,
      Math.PI / 3,
      5,
      Vector3.Zero(),
      this.scene
    );
    this.camera.attachControl(canvas, true);
    this.camera.lowerRadiusLimit = 2;
    this.camera.upperRadiusLimit = 10;

    // Create light
    const light = new HemisphericLight('patternLight', new Vector3(0, 1, 0), this.scene);
    light.intensity = 0.7;

    // Start render loop
    this.engine.runRenderLoop(() => {
      if (this.scene) {
        this.scene.render();
      }
    });

      }

  /**
   * Set pattern sheet data and model for reference rings
   * Call this after creating the model
   * 
   * @param sheet - Pattern sheet from Excel (original angles and gains)
   * @param stats - Pattern statistics (gMin, gMax for radius mapping)
   * @param model - Pattern model instance (optional, for mode switching)
   */
  setPatternSheet(sheet: PatternSheet, stats: PatternStats, model?: any): void {
    this.patternSheet = sheet;
    this.patternStats = stats;
    this.patternModel = model || null;
      }

  /**
   * Set theta mapping mode and rebuild mesh immediately
   * 
   * Usage in console:
   *   window.__apViewer.setThetaMapMode('flip180')
   *   // Mesh rebuilds automatically
   * 
   * @param mode - Theta mapping mode
   */
  setThetaMapMode(mode: string): void {
    if (!this.patternModel) {
      console.error('[AntennaPatternViewer] No pattern model available. Call setPatternSheet() with model first.');
      return;
    }

    if (!this.patternModel.setThetaMapMode) {
      console.error('[AntennaPatternViewer] Pattern model does not support setThetaMapMode()');
      return;
    }

    const validModes: ThetaMapMode[] = ['identity', 'flip180', 'shift90minus', 'shift90plus'];
    if (!validModes.includes(mode as ThetaMapMode)) {
      console.error(`[AntennaPatternViewer] Invalid mode: ${mode}. Valid modes: ${validModes.join(', ')}`);
      return;
    }

    // Update model
    this.patternModel.setThetaMapMode(mode as ThetaMapMode);
    
    // Update viewer internal state
    this.thetaMapMode = mode as ThetaMapMode;
    
    // Persist to window for cross-modal consistency
    (window as any).__apThetaMapMode = mode;
    
            
    // Rebuild mesh immediately
    this.rebuildMeshWithCurrentMode();
  }

  /**
   * Get current theta mapping mode
   * @returns Current theta mapping mode
   */
  getThetaMapMode(): ThetaMapMode {
    return this.thetaMapMode;
  }

  /**
   * Rebuild mesh and reference rings with current mode
   * Uses stored getGain function and stats
   */
  rebuildMeshWithCurrentMode(): void {
    if (!this.currentGetGain) {
      console.error('[AntennaPatternViewer] No getGain function available. Cannot rebuild.');
      return;
    }

    
    // Dispose old reference rings
    this.disposeReferenceRings();

    // Rebuild mesh using stored function
    this.buildFromGainFn(this.currentGetGain, this.currentStats || undefined);

    // Rebuild reference rings
    if (this.patternSheet && this.patternStats) {
      this.drawReferenceRingsFromSheet();
    }

      }

  /**
   * Dispose reference rings (markers and root)
   */
  private disposeReferenceRings(): void {
    // Dispose markers
    this.ringMarkers.forEach(marker => {
      if (marker && !marker.isDisposed()) {
        marker.dispose();
      }
    });
    this.ringMarkers = [];

    // Dispose tooltip
    if (this.tooltipLabel && !this.tooltipLabel.isDisposed()) {
      this.tooltipLabel.dispose();
      this.tooltipLabel = null;
    }

    // Dispose ring root
    if (this.ringRoot && !this.ringRoot.isDisposed()) {
      this.ringRoot.dispose();
      this.ringRoot = null;
    }

    // Reset hover handlers flag
    this.hoverHandlersInstalled = false;
  }

  /**
   * Build antenna pattern mesh from gain function using ribbon geometry
   * with vertex color heatmap (red=strong, blue=weak)
   * 
   * @param getGain - Function to get gain in dBi at (thetaDeg, phiDeg)
   * @param stats - Optional statistics with gMin/gMax (will scan if not provided)
   */
  buildFromGainFn(
    getGain: (thetaDeg: number, phiDeg: number) => number,
    stats?: { gMin: number; gMax: number }
  ): void {
    if (!this.scene) {
      console.warn('[AntennaPatternViewer] cannot build pattern: scene not initialized');
      return;
    }

    // Phase 5A-3: Store getGain and stats for rebuild
    this.currentGetGain = getGain;
    this.currentStats = stats || null;

    // Clean up existing mesh if any
    if (this.mesh) {
      this.mesh.dispose();
      this.mesh = null;
    }

    // Standard parametrization: theta [0, 180], phi [0, 360]
    const thetaSteps = 60;
    const phiSteps = 120;
    const rMin = 0.3;
    const rMax = 2.0;

    // Scan for min/max gain if not provided
    let gMin = stats?.gMin ?? Infinity;
    let gMax = stats?.gMax ?? -Infinity;

    if (!stats) {
      for (let i = 0; i <= thetaSteps; i++) {
        const thetaDeg = (i / thetaSteps) * 180;
        for (let j = 0; j <= phiSteps; j++) {
          const phiDeg = (j / phiSteps) * 360;
          const g = getGain(thetaDeg, phiDeg);
          if (g < gMin) gMin = g;
          if (g > gMax) gMax = g;
        }
      }
    }

    const gRange = gMax - gMin;

    // PASS A: Build base grid without closure
    const paths: Vector3[][] = [];
    const gainGrid: number[][] = [];

    for (let i = 0; i <= thetaSteps; i++) {
      const thetaDeg = (i / thetaSteps) * 180; // 0 to 180 degrees
      const rowPts: Vector3[] = [];
      const rowG: number[] = [];

      for (let j = 0; j <= phiSteps; j++) {
        const phiDeg = (j / phiSteps) * 360; // 0 to 360 degrees

        // Get gain and normalize to radius
        const g = getGain(thetaDeg, phiDeg);
        const t = gRange > 0 ? (g - gMin) / gRange : 0.5;
        const r = rMin + t * (rMax - rMin);

        // Spherical to Cartesian (pure conversion, no fold)
        const thetaRad = (thetaDeg * Math.PI) / 180;
        const phiRad = (phiDeg * Math.PI) / 180;
        const x = r * Math.sin(thetaRad) * Math.cos(phiRad);
        const y = r * Math.cos(thetaRad);
        const z = r * Math.sin(thetaRad) * Math.sin(phiRad);

        rowPts.push(new Vector3(x, y, z));
        rowG.push(g);
      }

      paths.push(rowPts);
      gainGrid.push(rowG);
    }

    // Compute gainMin/gainMax from sampled grid
    let gainMin = Infinity;
    let gainMax = -Infinity;
    for (const row of gainGrid) {
      for (const g of row) {
        if (g < gainMin) gainMin = g;
        if (g > gainMax) gainMax = g;
      }
    }

    // Create color scale: range [1,0] makes maxGain->red, minGain->blue
    const gainRange = gainMax - gainMin;
    const edgeCase = Math.abs(gainRange) < 1e-9;
    const tScale = edgeCase ? null : scaleLinear().domain([gainMin, gainMax]).range([1, 0]).clamp(true);

    // Manual closure: duplicate seam and ring (MUST do for both points and gains)
    // A) closePath seam (phi direction)
    for (let i = 0; i < paths.length; i++) {
      paths[i].push(paths[i][0]);
      gainGrid[i].push(gainGrid[i][0]);
    }

    // B) closeArray ring (theta direction) - REMOVED
    // theta [0..180] is pole-to-pole, NOT cyclic - do not duplicate

    // Create ribbon mesh with NO auto-closure
    this.mesh = MeshBuilder.CreateRibbon('patternRibbon', {
      pathArray: paths,
      closeArray: false,  // theta [0..180] is NOT cyclic
      closePath: false,   // phi seam already manually closed
      sideOrientation: 2  // Mesh.DOUBLESIDE
    }, this.scene);

    // Flatten gainGrid to row-major array
    const gainFlat: number[] = [];
    for (const row of gainGrid) {
      gainFlat.push(...row);
    }

    // Get TRUE vertex count from mesh position buffer
    const pos = this.mesh.getVerticesData(VertexBuffer.PositionKind);
    const vtx = (pos?.length ?? 0) / 3;

    // Build colors for vtx vertices (repeat gainFlat for expanded vertices)
    const colors: number[] = new Array(vtx * 4);
    for (let k = 0; k < vtx; k++) {
      const g = gainFlat[k % gainFlat.length]; // Repeat for expanded vertices
      const t = edgeCase ? 0.5 : tScale!(g);
      const css = interpolateRdYlBu(t);
      
            
      const [r, gc, b] = cssToRgb01(css);
      
            
      const base = k * 4;
      colors[base + 0] = r;
      colors[base + 1] = gc;
      colors[base + 2] = b;
      colors[base + 3] = 1.0;
    }

    // Validate
    
    // Apply vertex colors
    this.mesh.setVerticesData(VertexBuffer.ColorKind, colors, true);

    // Apply material configured to show vertex colors
    const mat = new StandardMaterial('patternMat', this.scene);
    mat.disableLighting = true; // Show raw vertex colors
    mat.emissiveColor = new Color3(1.0, 1.0, 1.0); // Emit vertex colors
    mat.diffuseColor = new Color3(1.0, 1.0, 1.0); // Avoid tinting vertex colors
    mat.specularColor = new Color3(0, 0, 0); // Remove highlights
    mat.backFaceCulling = false;
    mat.alpha = 1.0;
    this.mesh.material = mat;

      }

  /**
   * Build fake antenna pattern mesh for fallback/testing
   * Generates a simple cosine-based pattern with main lobe toward +Z
   */
  buildFakePattern(): void {
    // Fake gain function: cosine main lobe with side attenuation
    const fakeGainDb = (thetaDeg: number, phiDeg: number): number => {
      const thetaRad = (thetaDeg * Math.PI) / 180;
      const phiRad = (phiDeg * Math.PI) / 180;
      
      const mainLobe = Math.cos(thetaRad);
      const sideAttenuation = 1 - 0.3 * Math.abs(Math.sin(phiRad * 2));
      const gain = mainLobe * sideAttenuation;
      
      // Map to -30..0 dB range
      return -30 + 30 * Math.max(0, gain);
    };

    this.buildFromGainFn(fakeGainDb, { gMin: -30, gMax: 0 });
      }

  /**
   * Phase 5A-1: Draw reference rings from Excel pattern data
   * Creates two rings:
   * - Phi ring: horizontal circle at theta=90° using horizontal pattern data
   * - Theta ring: vertical half-circle at phi=phi_peak using vertical pattern data
   */
  drawReferenceRingsFromSheet(): void {
    if (!this.scene || !this.patternSheet || !this.patternStats) {
      console.warn('[ReferenceRings] Cannot draw: missing scene, sheet, or stats');
      return;
    }

    // Dispose existing rings and markers
    if (this.ringRoot) {
      this.ringRoot.dispose();
      this.ringRoot = null;
    }
    this.ringMarkers.forEach(m => m.dispose());
    this.ringMarkers = [];

    // Create ring root at origin
    this.ringRoot = new TransformNode('ringRoot', this.scene);

    const sheet = this.patternSheet;
    const stats = this.patternStats;

    // Helper: convert Excel gainDb (relative attenuation) to absolute gain G
    const gainDbToAbsoluteG = (gainDb: number): number => {
      const aMax = 30; // Default max attenuation
      const att = Math.max(0, Math.min(aMax, -gainDb));
      return stats.gMax - att;
    };

    // Helper: normalize gain to radius [rMin, rMax]
    const normalizeToRadius = (G: number): number => {
      const gRange = stats.gMax - stats.gMin;
      if (gRange <= 0) return (this.rMin + this.rMax) / 2;
      const t = (G - stats.gMin) / gRange;
      return this.rMin + t * (this.rMax - this.rMin);
    };

    // Helper: spherical to Cartesian - USE CLASS METHOD for consistency
    const sphericalToCartesian = (thetaDeg: number, phiDeg: number, r: number): Vector3 => {
      return this.sphericalToCartesian(thetaDeg, phiDeg, r);
    };

    // ===== A) Phi Ring (horizontal at theta=90°) =====
    // Sort by phiDeg ascending to avoid wrap issues
    const phiData = sheet.horizontal.phiDeg.map((phi, i) => ({
      phiDeg: phi,
      gainDb: sheet.horizontal.gainDb[i]
    })).sort((a, b) => a.phiDeg - b.phiDeg);

    const phiPoints: Vector3[] = [];
    const markerStepDeg = 10; // Place marker every 10 degrees

    for (const { phiDeg, gainDb } of phiData) {
      const G = gainDbToAbsoluteG(gainDb);
      const r = normalizeToRadius(G);
      const pos = sphericalToCartesian(90, phiDeg, r); // theta=90 (horizontal)
      phiPoints.push(pos);

      // Place marker every markerStepDeg
      if (Math.abs(phiDeg % markerStepDeg) < 0.5) {
        this.createRingMarker('phiRing', pos, { phiDeg, thetaDeg: 90, gainDb });
      }
    }

    // Close the phi ring
    if (phiPoints.length > 0) {
      phiPoints.push(phiPoints[0]);
    }

    // Create phi ring line
    const phiRing = MeshBuilder.CreateLines('phiRingLine', {
      points: phiPoints
    }, this.scene);
    phiRing.color = new Color3(1, 1, 1); // White
    phiRing.isPickable = false;
    phiRing.parent = this.ringRoot;

    // ===== B) Theta Ring (vertical half-circle at phi=phi_peak) =====
    // Find phi_peak (phi with max horizontal gain)
    let phiPeakIdx = 0;
    let maxGain = -Infinity;
    for (let i = 0; i < sheet.horizontal.gainDb.length; i++) {
      if (sheet.horizontal.gainDb[i] > maxGain) {
        maxGain = sheet.horizontal.gainDb[i];
        phiPeakIdx = i;
      }
    }
    const phiPeak = sheet.horizontal.phiDeg[phiPeakIdx];

    // Sort by thetaDeg ascending
    const thetaData = sheet.vertical.thetaDeg.map((theta, i) => ({
      thetaDeg: theta,
      gainDb: sheet.vertical.gainDb[i]
    })).sort((a, b) => a.thetaDeg - b.thetaDeg);

    const thetaPoints: Vector3[] = [];

    for (const { thetaDeg, gainDb } of thetaData) {
      const G = gainDbToAbsoluteG(gainDb);
      const r = normalizeToRadius(G);
      const pos = sphericalToCartesian(thetaDeg, phiPeak, r);
      thetaPoints.push(pos);

      // Place marker every markerStepDeg
      if (Math.abs(thetaDeg % markerStepDeg) < 0.5) {
        this.createRingMarker('thetaRing', pos, { phiDeg: phiPeak, thetaDeg, gainDb });
      }
    }

    // Create theta ring line (no closure)
    const thetaRing = MeshBuilder.CreateLines('thetaRingLine', {
      points: thetaPoints
    }, this.scene);
    thetaRing.color = new Color3(0.5, 0.8, 1); // Light blue
    thetaRing.isPickable = false;
    thetaRing.parent = this.ringRoot;

    
    // Phase 5A-2: Install hover handlers (only once)
    if (!this.hoverHandlersInstalled) {
      this.installRingHoverHandlers();
      this.hoverHandlersInstalled = true;
    }
  }

  /**
   * Phase 5A-2: Create a pickable marker sphere on the ring
   */
  private createRingMarker(
    kind: 'phiRing' | 'thetaRing',
    pos: Vector3,
    angleData: { phiDeg: number; thetaDeg: number; gainDb: number }
  ): void {
    if (!this.scene || !this.ringRoot) return;

    const marker = MeshBuilder.CreateSphere(`marker_${kind}_${this.ringMarkers.length}`, {
      diameter: 0.05
    }, this.scene);

    marker.position.copyFrom(pos);
    marker.isPickable = true;
    marker.parent = this.ringRoot;

    // Store metadata for tooltip
    marker.metadata = {
      kind,
      phiDeg: angleData.phiDeg,
      thetaDeg: angleData.thetaDeg,
      gainDb: angleData.gainDb,
      pos: { x: pos.x, y: pos.y, z: pos.z }
    };

    // Make marker semi-transparent
    const mat = new StandardMaterial(`markerMat_${this.ringMarkers.length}`, this.scene);
    mat.emissiveColor = kind === 'phiRing' ? new Color3(1, 1, 1) : new Color3(0.5, 0.8, 1);
    mat.alpha = 0.6;
    marker.material = mat;

    this.ringMarkers.push(marker);
  }

  /**
   * Phase 5A-2: Install pointer move handlers for hover tooltips
   */
  private installRingHoverHandlers(): void {
    if (!this.scene) return;

    this.scene.onPointerMove = () => {
      if (!this.scene) return;

      const pickResult = this.scene.pick(this.scene.pointerX, this.scene.pointerY);

      if (pickResult?.hit && pickResult.pickedMesh?.metadata?.kind) {
        const meta = pickResult.pickedMesh.metadata;
        this.updateRingTooltip(meta);
      } else {
        this.hideRingTooltip();
      }
    };

      }

  /**
   * Phase 5A-2: Update tooltip with ring marker info
   */
  private updateRingTooltip(meta: any): void {
    if (!this.scene) return;

    // Create tooltip label if not exists
    if (!this.tooltipLabel) {
      this.tooltipLabel = MeshBuilder.CreatePlane('tooltipLabel', { size: 0.6 }, this.scene);
      this.tooltipLabel.billboardMode = Mesh.BILLBOARDMODE_ALL;
      this.tooltipLabel.isPickable = false;

      const dt = new DynamicTexture('tooltipTexture', { width: 512, height: 256 }, this.scene, false);
      dt.hasAlpha = true;

      const mat = new StandardMaterial('tooltipMat', this.scene);
      mat.diffuseTexture = dt;
      mat.emissiveColor = new Color3(1, 1, 1);
      mat.backFaceCulling = false;
      mat.useAlphaFromDiffuseTexture = true;

      this.tooltipLabel.material = mat;
    }

    // Update tooltip text
    const dt = (this.tooltipLabel.material as StandardMaterial).diffuseTexture as DynamicTexture;
    const ctx = dt.getContext() as CanvasRenderingContext2D;

    ctx.clearRect(0, 0, 512, 256);

    // Background
    ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
    ctx.fillRect(10, 10, 492, 236);

    // Text
    ctx.font = 'bold 28px Arial';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    const lines = [
      `Ring: ${meta.kind === 'phiRing' ? 'Phi@Theta90' : 'Theta@PhiPeak'}`,
      `?=${meta.phiDeg.toFixed(1)}°, θ=${meta.thetaDeg.toFixed(1)}°`,
      `Gain=${meta.gainDb.toFixed(2)}dB`,
      `XYZ=(${meta.pos.x.toFixed(2)}, ${meta.pos.y.toFixed(2)}, ${meta.pos.z.toFixed(2)})`
    ];

    lines.forEach((line, i) => {
      ctx.fillText(line, 20, 20 + i * 40);
    });

    dt.update();

    // Position tooltip slightly above the marker
    const worldPos = new Vector3(meta.pos.x, meta.pos.y, meta.pos.z);
    this.tooltipLabel.position.copyFrom(worldPos.add(new Vector3(0, 0.3, 0)));
    this.tooltipLabel.setEnabled(true);
  }

  /**
   * Phase 5A-2: Hide tooltip
   */
  private hideRingTooltip(): void {
    if (this.tooltipLabel) {
      this.tooltipLabel.setEnabled(false);
    }
  }

  /**
   * Resize engine to match canvas dimensions
   * Call this when canvas size changes
   */
  resize(): void {
    if (this.engine) {
      this.engine.resize();
    }
  }

  /**
   * Clean up all Babylon resources
   * Must be called before viewer is destroyed
   */
  dispose(): void {
    try {
      // Dispose reference rings
      if (this.ringRoot) {
        this.ringRoot.dispose();
        this.ringRoot = null;
      }
      this.ringMarkers.forEach(m => m.dispose());
      this.ringMarkers = [];
      if (this.tooltipLabel) {
        this.tooltipLabel.dispose();
        this.tooltipLabel = null;
      }

      if (this.mesh) {
        this.mesh.dispose();
        this.mesh = null;
      }

      if (this.scene) {
        this.scene.dispose();
        this.scene = null;
      }

      if (this.engine) {
        this.engine.dispose();
        this.engine = null;
      }

      this.camera = null;

          } catch (err) {
      console.error('[AntennaPatternViewer] dispose error', err);
    }
  }
}

/**
 * Parse CSS color string to normalized RGB values [0, 1]
 * Supports "#rrggbb" and "rgb(r, g, b)" formats
 */
function cssToRgb01(css: string): [number, number, number] {
  let r = 255, g = 255, b = 255;

  if (css.startsWith('#')) {
    // Parse "#rrggbb" format
    r = parseInt(css.substring(1, 3), 16);
    g = parseInt(css.substring(3, 5), 16);
    b = parseInt(css.substring(5, 7), 16);
  } else if (css.startsWith('rgb')) {
    // Parse "rgb(r, g, b)" format
    const match = css.match(/\d+/g);
    if (match && match.length >= 3) {
      r = parseInt(match[0], 10);
      g = parseInt(match[1], 10);
      b = parseInt(match[2], 10);
    }
  }

  return [r / 255, g / 255, b / 255];
}
