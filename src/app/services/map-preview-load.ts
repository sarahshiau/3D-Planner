import type * as L from 'leaflet';
import type { Scene } from '@babylonjs/core';
import type { GeneratedSceneAssets, MapPreviewService } from './map-preview.service';
/** Owns the currently requested map and disposes an abandoned preview. */
export class MapPreviewLoad {
    private request: AbortController | null = null;
    private assets: GeneratedSceneAssets | null = null;
    private preview: MapPreviewService | null = null;
    clear(): void {
        this.request?.abort();
        this.request = null;
        if (this.assets)
            this.preview?.disposeAssets(this.assets);
        this.assets = null;
    }
    async load(preview: MapPreviewService, scene: Scene, bounds: L.LatLngBounds, zoom: number): Promise<GeneratedSceneAssets | null> {
        this.clear();
        const request = new AbortController();
        this.request = request;
        this.preview = preview;
        try {
            const assets = await preview.generate(scene, bounds, zoom, { signal: request.signal });
            if (this.request !== request) {
                preview.disposeAssets(assets);
                return null;
            }
            this.assets = assets;
            return assets;
        }
        catch (error) {
            if (this.request === request && !request.signal.aborted)
                throw error;
            return null;
        }
    }
}
