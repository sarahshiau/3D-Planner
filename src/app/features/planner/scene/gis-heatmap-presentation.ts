import {
  Color3,
  Material,
  MeshBuilder,
  PointerEventTypes,
  StandardMaterial,
  Texture,
  type AbstractMesh,
  type Mesh,
  type PointerInfo,
  type Scene,
  type Vector3,
} from '@babylonjs/core';
import { loadPlotly } from '../result/load-plotly';
import { DIST_MODE_META, type DistributionMode } from '../result/result-heatmap-data';
import type { ResultProtocolKey } from '../../../utils/result-payload.util';
import {
  renderGisBackendHeatmapFrame,
  type BackendHeatmapFrameRequest,
  type HeatmapRasterExtent,
} from './gis-backend-heatmap-frame';
import { readLocalGisHeatmap, type LocalGisHeatmapResolution } from './gis-local-heatmap';

export interface HeatmapHoverExtent {
  min: Vector3;
  max: Vector3;
  nx: number;
  nz: number;
  cellSize: number;
  cellSizeX: number;
  cellSizeZ: number;
  sliceY: number;
  plotlyReverseY?: boolean;
  textureFlipV?: boolean;
}

export interface HeatmapColorbar {
  mode: DistributionMode;
  min: number;
  max: number;
  title: string;
  unit: string;
  colorscale?: any;
}

export interface HeatmapFrame {
  imageBase64: string;
  hoverZ: (number | null)[][];
  hoverMeta: HeatmapHoverExtent;
  unit: 'dBm' | 'dB' | 'Mbps' | '';
  mode: DistributionMode;
  cellSize: number;
  sliceY: number;
  coverageThreshold?: string;
  dynamicRange?: { min: number; max: number };
  coverageUsesBsId?: boolean;
  strongest?: Vector3;
  antennaCell?: Vector3;
}

interface PlotlyRange {
  zmin: number;
  zmax: number;
  colorscale: any;
  showscale?: boolean;
  zsmooth?: any;
}

type SceneHeatmapFrameRequest = Omit<BackendHeatmapFrameRequest, 'min' | 'max' | 'draw' | 'exportPng'> & {
  floor: AbstractMesh;
  host?: HTMLElement;
};

interface LocalFrameRequest {
  floor: AbstractMesh;
  host?: HTMLElement;
  mode: DistributionMode;
  sliceY: number;
  resolution: LocalGisHeatmapResolution;
  range: { min: number; max: number };
  current(): boolean;
}

export class GisHeatmapPresentation {
  private readonly frames = new Map<string, HeatmapFrame>();
  private readonly plotSize = new WeakMap<HTMLElement, { width: number; height: number }>();
  private colorbarHost: HTMLElement | null = null;
  private colorbarPlot: HTMLElement | null = null;
  private purgeColorbar: (() => void) | null = null;
  private stopTracking: (() => void) | null = null;
  strongestMarker?: Mesh;
  private antennaCellMarker?: Mesh;
  plane: Mesh | null = null;
  material: StandardMaterial | null = null;
  hoverMeta: HeatmapHoverExtent | null = null;
  hoverZ: (number | null)[][] | null = null;
  hoverUnit: HeatmapFrame['unit'] = 'dBm';
  displayedCellSize = 1;
  displayedSlice = 1.5;
  coverageUsesBsId = false;
  colorbar: HeatmapColorbar | null = null;

  get size(): number {
    return this.frames.size;
  }

  clearFrame(): void {
    this.clearHover();
    this.colorbar = null;
  }

  clearHover(): void {
    this.hoverMeta = null;
    this.hoverZ = null;
    this.coverageUsesBsId = false;
  }

  private showFrame(frame: HeatmapFrame): void {
    this.displayedCellSize = frame.cellSize;
    this.displayedSlice = frame.sliceY;
    this.hoverMeta = frame.hoverMeta;
    this.hoverZ = frame.hoverZ;
    this.hoverUnit = frame.unit;
    this.coverageUsesBsId = frame.mode === 'coverage' && !!frame.coverageUsesBsId;
  }

  presentFrame(floor: AbstractMesh, frame: HeatmapFrame, markStrongest: boolean): void {
    this.showFrame(frame);
    this.showImage(floor, frame.sliceY, frame.imageBase64);
    if (markStrongest && frame.strongest) this.markStrongest(floor.getScene(), frame.strongest);
    if (markStrongest && frame.antennaCell) this.markAntennaCell(floor.getScene(), frame.antennaCell);
  }

  private showImage(floor: AbstractMesh, sliceY: number, imageBase64: string): void {
    const flags = globalThis as typeof globalThis & {
      __hmFlipV?: boolean;
      __hmPlotlyReverseY?: boolean;
      __hmAlpha?: number;
    };
    const scene = floor.getScene();
    this.createPlane(scene, floor, sliceY);
    const flipV = flags.__hmFlipV ?? false;
    if (this.hoverMeta) {
      this.hoverMeta.textureFlipV = flipV;
      this.hoverMeta.plotlyReverseY ??= flags.__hmPlotlyReverseY ?? true;
    }
    this.applyImage(scene, imageBase64, flipV, typeof flags.__hmAlpha === 'number' ? flags.__hmAlpha : 0.45);
  }

  get(key: string): HeatmapFrame | undefined {
    const frame = this.frames.get(key);
    if (frame) return this.copyFrame(frame);
  }

  cache(key: string, frame: HeatmapFrame): void {
    this.frames.set(key, this.copyFrame(frame));
  }

  clearCache(): void {
    this.frames.clear();
  }

  reset(colorbarHost?: HTMLElement): void {
    this.untrackPointer();
    this.hideColorbar(colorbarHost);
    this.clearFrame();
    this.clearCache();
    this.disposeSurface();
    this.clearStrongest();
  }

  hideFrame(colorbarHost?: HTMLElement): void {
    this.clearFrame();
    this.hideColorbar(colorbarHost);
    this.plane?.setEnabled(false);
    this.clearStrongest();
  }

  showSurface(scene: Scene | null, colorbarHost?: HTMLElement): void {
    this.plane ??= (scene?.getMeshByName('plotly_heatmap_plane') as Mesh | undefined) ?? null;
    this.plane?.setEnabled(true);
    if (colorbarHost) colorbarHost.style.display = 'block';
  }

  clearStrongest(scene?: Scene | null): void {
    const marker = this.strongestMarker ?? scene?.getMeshByName('heatmap_dbg_strongest');
    if (marker && !marker.isDisposed()) marker.dispose(false, true);
    this.strongestMarker = undefined;
    this.antennaCellMarker?.dispose(false, true);
    this.antennaCellMarker = undefined;
  }

  private markStrongest(scene: Scene, position: Vector3): void {
    if (!this.strongestMarker || this.strongestMarker.isDisposed()) {
      const marker = MeshBuilder.CreateSphere('heatmap_dbg_strongest', { diameter: 1 }, scene);
      marker.isPickable = false;
      marker.renderingGroupId = 3;
      const material = new StandardMaterial('heatmap_dbg_strongest_mat', scene);
      material.disableLighting = true;
      material.emissiveColor = new Color3(1, 0, 1);
      marker.material = material;
      this.strongestMarker = marker;
    }
    this.strongestMarker.position.copyFrom(position);
    this.strongestMarker.position.y += 0.25;
  }

  private markAntennaCell(scene: Scene, position: Vector3): void {
    if (!this.antennaCellMarker || this.antennaCellMarker.isDisposed()) {
      const marker = MeshBuilder.CreateSphere('heatmap_dbg_antenna_cell', { diameter: 1 }, scene);
      marker.isPickable = false;
      marker.renderingGroupId = 3;
      const material = new StandardMaterial('heatmap_dbg_antenna_cell_mat', scene);
      material.disableLighting = true;
      material.emissiveColor = new Color3(1, 0.4, 0);
      marker.material = material;
      this.antennaCellMarker = marker;
    }
    this.antennaCellMarker.position.copyFrom(position);
    this.antennaCellMarker.position.y += 0.25;
  }

  disposeSurface(): void {
    this.plane?.dispose(false, true);
    this.plane = null;
    this.material = null;
  }

  private copyFrame(frame: HeatmapFrame): HeatmapFrame {
    const { hoverMeta } = frame;
    return {
      ...frame,
      hoverZ: frame.hoverZ.map((row) => row.slice()),
      hoverMeta: { ...hoverMeta, min: hoverMeta.min.clone(), max: hoverMeta.max.clone() },
      strongest: frame.strongest?.clone(),
      antennaCell: frame.antennaCell?.clone(),
    };
  }

  async prepareBackendFrame({
    floor,
    host,
    ...selection
  }: SceneHeatmapFrameRequest): Promise<HeatmapFrame | null> {
    const { minimumWorld, maximumWorld } = floor.getBoundingInfo().boundingBox;
    return renderGisBackendHeatmapFrame({
      ...selection,
      min: minimumWorld.clone(),
      max: maximumWorld.clone(),
      draw: (z, nx, nz, range, raster) =>
        this.drawRaster(host, selection.mode, z, nx, nz, range, selection.isCurrent, raster),
      exportPng: () => this.exportImage(host),
    });
  }

  async prepareLocalFrame({
    host,
    range,
    current,
    ...geometry
  }: LocalFrameRequest): Promise<HeatmapFrame | null> {
    if (!current()) return null;
    const frame = readLocalGisHeatmap(geometry);
    if (!frame) return null;
    const { nx, nz } = frame.hoverMeta;
    const plotlyReverseY = await this.drawRaster(
      host,
      frame.mode,
      frame.hoverZ,
      nx,
      nz,
      {
        zmin: range.min,
        zmax: range.max,
        zsmooth: 'best',
      },
      current,
    );
    if (!current()) return null;
    const imageBase64 = await this.exportImage(host);
    if (!current() || !imageBase64) return null;
    return { ...frame, imageBase64, hoverMeta: { ...frame.hoverMeta, plotlyReverseY } };
  }

  async drawRaster(
    host: HTMLElement | undefined,
    mode: DistributionMode,
    z: (number | null)[][],
    nx: number,
    nz: number,
    range: Omit<PlotlyRange, 'colorscale'> & { colorscale?: unknown },
    current: () => boolean,
    raster?: HeatmapRasterExtent,
  ): Promise<boolean | undefined> {
    if (!host || !current()) return;
    const flags = globalThis as typeof globalThis & { __hmPlotlyReverseY?: boolean };
    const reverseY = (flags.__hmPlotlyReverseY ?? true) === true;
    const width = raster && raster.worldWidth > 0 ? raster.worldWidth : (raster?.rawNx ?? nx);
    const depth = raster && raster.worldDepth > 0 ? raster.worldDepth : (raster?.rawNz ?? nz);
    const colorscale = range.colorscale ?? DIST_MODE_META[mode === 'coverage' ? 'rsrp' : mode].colorscale;
    await this.renderPlot(host, z, width, depth, { ...range, colorscale }, reverseY);
    return current() ? reverseY : undefined;
  }

  async exportImage(host?: HTMLElement): Promise<string | null> {
    if (!host) return null;
    try {
      return await this.exportPng(host);
    } catch (error) {
      console.error('[Heatmap][PNG] export failed', error);
      return null;
    }
  }

  async renderPlot(
    host: HTMLElement,
    z: (number | null)[][],
    extentX: number,
    extentZ: number,
    range: PlotlyRange,
    reverseY: boolean,
  ): Promise<void> {
    const scale = extentX > 0 && extentZ > 0 ? Math.max(1, 256 / extentX, 256 / extentZ) : 1;
    const width = extentX > 0 && extentZ > 0 ? Math.max(256, Math.round(extentX * scale)) : 256;
    const height = extentX > 0 && extentZ > 0 ? Math.max(256, Math.round(extentZ * scale)) : 256;
    const plotly = await loadPlotly();
    await (plotly as any).newPlot(
      host,
      [
        {
          type: 'heatmap',
          z,
          zmin: range.zmin,
          zmax: range.zmax,
          colorscale: range.colorscale,
          reversescale: false,
          showscale: range.showscale ?? false,
          hoverinfo: 'skip',
          zsmooth: range.zsmooth ?? 'best',
        },
      ],
      {
        margin: { l: 0, r: 0, t: 0, b: 0 },
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        showlegend: false,
        autosize: false,
        width,
        height,
        xaxis: { visible: false, showgrid: false, zeroline: false, showticklabels: false },
        yaxis: {
          visible: false,
          showgrid: false,
          zeroline: false,
          showticklabels: false,
          autorange: reverseY ? 'reversed' : true,
        },
      },
      { staticPlot: true, displayModeBar: false, responsive: false },
    );
    this.plotSize.set(host, { width, height });
  }

  async exportPng(host: HTMLElement): Promise<string> {
    const { width, height } = this.plotSize.get(host) ?? { width: 800, height: 600 };
    const plotly = await loadPlotly();
    return plotly.toImage(host, { format: 'png', width, height, scale: 2 });
  }

  hideColorbar(host = this.colorbarHost): void {
    const plot = this.colorbarPlot;
    this.colorbarHost = null;
    this.colorbarPlot = null;
    this.purgeColorbar?.();
    this.purgeColorbar = null;
    plot?.remove();
    if (host) host.style.display = 'none';
  }

  commitColorbar(
    mode: DistributionMode,
    protocol: ResultProtocolKey,
    host: HTMLElement | undefined,
    range: { min: number; max: number } | undefined,
    style: Pick<HeatmapColorbar, 'title' | 'unit' | 'colorscale'> | undefined,
  ): HeatmapColorbar | null {
    if (mode === 'coverage') {
      this.colorbar = null;
      this.hideColorbar(host);
      return null;
    }
    if (!range || !style || range.min >= range.max) return null;
    let title = style.title;
    if (protocol === 'Wi-Fi' && mode === 'sinr') title = 'SNR (dB)';
    if (protocol === 'Wi-Fi' && mode === 'rsrp') title = 'RSSI (dBm)';
    const colorbar = { ...style, ...range, mode, title };
    this.colorbar = colorbar;
    if (host) this.renderColorbar(host, colorbar);
    return colorbar;
  }

  renderColorbar(host: HTMLElement, state: HeatmapColorbar | null): void {
    this.hideColorbar(host);
    if (
      !state ||
      state.mode === 'coverage' ||
      !Number.isFinite(state.min) ||
      !Number.isFinite(state.max) ||
      state.min >= state.max
    )
      return;
    const plot = host.ownerDocument.createElement('div');
    plot.style.width = plot.style.height = '100%';
    host.appendChild(plot);
    host.style.display = 'block';
    this.colorbarHost = host;
    this.colorbarPlot = plot;
    void loadPlotly()
      .then(async (library) => {
        if (this.colorbarPlot !== plot) return;
        const plotly = library as any;
        this.purgeColorbar = () => plotly.purge(plot);
        await plotly.newPlot(
          plot,
          [
            {
              type: 'scatter',
              mode: 'markers',
              x: [0],
              y: [0],
              hoverinfo: 'skip',
              marker: {
                size: 0.001,
                color: [state.min],
                cmin: state.min,
                cmax: state.max,
                colorscale: state.colorscale,
                showscale: true,
                colorbar: {
                  thickness: 18,
                  len: 0.6,
                  x: 0.55,
                  xanchor: 'center',
                  y: 0.5,
                  yanchor: 'middle',
                  outlinewidth: 0,
                  title: { text: state.title, font: { size: 10, color: '#ffffff' }, side: 'right' },
                  tickfont: { size: 8, color: '#ffffff' },
                },
              },
            },
          ],
          {
            margin: { l: 8, r: 8, t: 8, b: 8 },
            paper_bgcolor: 'rgba(0,0,0,0)',
            plot_bgcolor: 'rgba(0,0,0,0)',
            xaxis: { visible: false, fixedrange: true },
            yaxis: { visible: false, fixedrange: true },
            showlegend: false,
          },
          { staticPlot: true, displayModeBar: false, responsive: true },
        );
        if (this.colorbarPlot !== plot) {
          plotly.purge(plot);
          return;
        }
        requestAnimationFrame(() => {
          if (this.colorbarPlot === plot && plot.isConnected && plot.getBoundingClientRect().height > 0) {
            void Promise.resolve(plotly.Plots?.resize(plot)).catch(() => undefined);
          }
        });
      })
      .catch(() => {
        if (this.colorbarPlot === plot) this.hideColorbar();
      });
  }

  private createPlane(scene: Scene, floor: AbstractMesh, sliceY: number): Mesh {
    this.disposeSurface();
    const { minimumWorld: min, maximumWorld: max } = floor.getBoundingInfo().boundingBox;
    const plane = MeshBuilder.CreateGround(
      'plotly_heatmap_plane',
      { width: max.x - min.x, height: max.z - min.z, subdivisions: 1 },
      scene,
    );
    const material = new StandardMaterial('plotly_heatmap_mat', scene);
    material.backFaceCulling = false;
    material.disableLighting = true;
    material.zOffset = 1;
    material.disableDepthWrite = true;
    plane.material = material;
    plane.position.set((min.x + max.x) * 0.5, sliceY + 0.03, (min.z + max.z) * 0.5);
    plane.computeWorldMatrix(true);
    this.plane = plane;
    this.material = material;
    return plane;
  }

  private applyImage(scene: Scene, data: string, flipV: boolean, alpha: number): void {
    const material = this.material;
    if (!material) return;
    material.emissiveTexture?.dispose();
    const texture = new Texture(data, scene, true, false);
    texture.hasAlpha = true;
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    texture.vScale = flipV ? -1 : 1;
    texture.vOffset = flipV ? 1 : 0;
    material.emissiveTexture = material.opacityTexture = texture;
    material.transparencyMode = Material.MATERIAL_ALPHABLEND;
    material.separateCullingPass = true;
    material.useAlphaFromDiffuseTexture = true;
    material.alpha = Math.max(0, Math.min(1, alpha));
  }

  trackPointer(scene: Scene, move: (info: PointerInfo) => void, leave: () => void): void {
    this.untrackPointer();
    const canvas = scene.getEngine().getRenderingCanvas();
    const observer = scene.onPointerObservable.add(move, PointerEventTypes.POINTERMOVE);
    canvas?.addEventListener('mouseleave', leave);
    this.stopTracking = () => {
      scene.onPointerObservable.remove(observer);
      canvas?.removeEventListener('mouseleave', leave);
    };
  }

  untrackPointer(): void {
    this.stopTracking?.();
    this.stopTracking = null;
  }
}
