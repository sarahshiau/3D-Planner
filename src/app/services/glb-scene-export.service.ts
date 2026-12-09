import { Injectable } from '@angular/core';
import type { Node, Scene } from '@babylonjs/core';
import { GLTF2Export } from '@babylonjs/serializers/glTF';
import { prepareSceneMaterialsForGlbExport } from '../utils/glb-export-material.util';

interface GlbExportFile {
    blob: Blob;
    fileName: string;
}

/** Restores the live scene before handing an exported file back to the page. */
@Injectable({ providedIn: 'root' })
export class GlbSceneExportService {
    private readonly exporting = new WeakSet<Scene>();

    exportProject(scene: Scene, source: 'gis' | 'glb', projectName?: string | null): Promise<GlbExportFile> {
        const fallback = source === 'gis' ? 'project' : 'glb-project';
        const name = String(projectName || fallback);
        const stem = source === 'glb' ? name.replace(/\.glb$/i, '') : name;
        const baseName = stem.replace(/\s+/g, '_').replace(/[\\/:*?"<>|]/g, '_').trim() || fallback;

        return this.export(scene, baseName, node => {
            const name = node.name ?? '';
            if (name.includes('signal_heat_ray') || name.toLowerCase().includes('gizmo')) return false;
            return source === 'gis' || (name !== 'glbmap_ground_picker' && !name.startsWith('glbmap_hl_'));
        });
    }

    download({ blob, fileName }: GlbExportFile): void {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        try {
            anchor.href = url;
            anchor.download = fileName;
            document.body.appendChild(anchor);
            anchor.click();
        } finally {
            anchor.remove();
            URL.revokeObjectURL(url);
        }
    }

    async export(scene: Scene, baseName: string, shouldExportNode: (node: Node) => boolean): Promise<GlbExportFile> {
        if (this.exporting.has(scene))
            throw new Error('GLB export already in progress');
        this.exporting.add(scene);
        let restore: (() => void) | undefined;
        try {
            await scene.whenReadyAsync();
            if (scene.isDisposed)
                throw new Error('Scene disposed during GLB export');
            restore = prepareSceneMaterialsForGlbExport(scene);
            const data = await this.serialize(scene, baseName, shouldExportNode);
            if (scene.isDisposed)
                throw new Error('Scene disposed during GLB export');
            const fileName = baseName + '.glb';
            const blob = data.glTFFiles[fileName] as Blob | undefined;
            if (!blob)
                throw new Error('GLB blob missing for ' + fileName);
            return { blob, fileName };
        }
        finally {
            try {
                restore?.();
            }
            finally {
                this.exporting.delete(scene);
            }
        }
    }
    private serialize(scene: Scene, name: string, shouldExportNode: (node: Node) => boolean) {
        return GLTF2Export.GLBAsync(scene, name, { shouldExportNode });
    }
}
