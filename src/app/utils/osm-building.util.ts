import { clipPolygonToAxisAlignedRect, polygonXZAreaAbs, type AxisAlignedRect, type PolygonXZPoint } from './polygon-clip.util';
import type { CommittedMapData } from '../models/committed-map-data.model';
type BBox = CommittedMapData['bbox'];
export interface OsmBuilding {
    osmId: string;
    tags: Record<string, any>;
    baseHeightM: number;
    attenuation: number;
    footprintVertices: PolygonXZPoint[];
    footprintBBox: ReturnType<OsmBuildingParser['computeFootprintBBox']>;
    finalLocalForMesh: {
        x: number;
        z: number;
    };
    footprintLatLonBBox: {
        minLat: number;
        maxLat: number;
        minLon: number;
        maxLon: number;
    };
    width: number | null;
    length: number | null;
    angle: number | null;
}
/** Converts OSM ways with a fixed projection before any Babylon meshes are created. */
export class OsmBuildingParser {
    constructor(private readonly toScene: (lat: number, lon: number) => PolygonXZPoint) { }
    parse(data: any, bbox?: BBox): OsmBuilding[] {
        const clipRect = bbox ? this.buildSceneClipRectFromBBox(bbox) : null;
        const buildings: OsmBuilding[] = [];
        const seen = new Set<string>();
        const elements = Array.isArray(data?.elements) ? data.elements : [];
        for (const way of elements) {
            if (way?.type !== 'way' || !way.tags?.building || !Array.isArray(way.geometry))
                continue;
            const osmId = 'way/' + way.id;
            if (seen.has(osmId))
                continue;
            const geometry: Array<{
                lat: number;
                lon: number;
            }> = way.geometry;
            if (geometry.length < 3 || geometry.some(p => !Number.isFinite(p?.lat) || !Number.isFinite(p?.lon)))
                continue;
            let points: PolygonXZPoint[] = [];
            for (const p of geometry) {
                const next = this.toScene(p.lat, p.lon);
                const previous = points.at(-1);
                if (!previous || Math.hypot(next.x - previous.x, next.z - previous.z) >= 0.001)
                    points.push(next);
            }
            if (points.length > 1 && Math.hypot(points[0].x - points.at(-1)!.x, points[0].z - points.at(-1)!.z) < 0.001)
                points.pop();
            if (clipRect)
                points = clipPolygonToAxisAlignedRect(points, clipRect);
            if (points.length < 3 || polygonXZAreaAbs(points) < 0.5)
                continue;
            const footprintVertices = points.map(p => ({ x: Number(p.x.toFixed(4)), z: Number(p.z.toFixed(4)) }));
            const footprintBBox = this.computeFootprintBBox(footprintVertices);
            if (!footprintBBox)
                continue;
            const rect = this.computeBuildingRectFromFootprint(points);
            buildings.push({
                osmId, tags: { ...way.tags },
                baseHeightM: this.heightMeters(way.tags),
                attenuation: this.estimateAttenuation(way.tags),
                footprintVertices, footprintBBox,
                finalLocalForMesh: { x: (footprintBBox.minX + footprintBBox.maxX) / 2, z: (footprintBBox.minZ + footprintBBox.maxZ) / 2 },
                footprintLatLonBBox: {
                    minLat: Math.min(...geometry.map(p => p.lat)), maxLat: Math.max(...geometry.map(p => p.lat)),
                    minLon: Math.min(...geometry.map(p => p.lon)), maxLon: Math.max(...geometry.map(p => p.lon)),
                },
                width: rect?.width ?? null, length: rect?.length ?? null, angle: rect?.angle ?? null,
            });
            seen.add(osmId);
        }
        return buildings;
    }
    private heightMeters(tags: Record<string, unknown>): number {
        const height = Number.parseFloat(String(tags['height'] ?? ''));
        if (Number.isFinite(height) && height > 0)
            return Math.max(1, height);
        const levels = Number.parseFloat(String(tags['building:levels'] ?? ''));
        return Number.isFinite(levels) && levels > 0 ? Math.max(3, levels * 3) : 12;
    }
    private estimateAttenuation(tags: Record<string, any>): number {
        // 入門版：先用固定值或依 building/material 做粗分類
        // 你後續可改成：玻璃、混凝土、金屬等不同衰減
        const material = (tags?.material ?? tags?.building?.material ?? '').toString().toLowerCase();
        if (material.includes('glass'))
            return 2.0;
        if (material.includes('concrete'))
            return 8.0;
        if (material.includes('metal'))
            return 12.0;
        return 6.0; // 預設衰減
    }
    private buildSceneClipRectFromBBox(bbox: BBox): AxisAlignedRect {
        const sw = this.toScene(bbox.south, bbox.west);
        const se = this.toScene(bbox.south, bbox.east);
        const ne = this.toScene(bbox.north, bbox.east);
        const nw = this.toScene(bbox.north, bbox.west);
        const width = Math.abs(se.x - sw.x);
        const depth = Math.abs(nw.z - sw.z);
        const centerX = (sw.x + ne.x) / 2;
        const centerZ = (sw.z + ne.z) / 2;
        return {
            minX: centerX - width / 2,
            maxX: centerX + width / 2,
            minZ: centerZ - depth / 2,
            maxZ: centerZ + depth / 2,
        };
    }
    private computeFootprintBBox(vertices: Array<{
        x: number;
        z: number;
    }>): {
        minX: number;
        maxX: number;
        minZ: number;
        maxZ: number;
        width: number;
        length: number;
    } | null {
        if (!Array.isArray(vertices) || vertices.length < 3)
            return null;
        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minZ = Number.POSITIVE_INFINITY;
        let maxZ = Number.NEGATIVE_INFINITY;
        for (const v of vertices) {
            const x = v?.x ?? 0;
            const z = v?.z ?? 0;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minZ = Math.min(minZ, z);
            maxZ = Math.max(maxZ, z);
        }
        const width = maxX - minX;
        const length = maxZ - minZ;
        if (!(Number.isFinite(width) && Number.isFinite(length)) || width <= 0 || length <= 0) {
            return null;
        }
        return {
            minX: Number(minX.toFixed(4)),
            maxX: Number(maxX.toFixed(4)),
            minZ: Number(minZ.toFixed(4)),
            maxZ: Number(maxZ.toFixed(4)),
            width: Number(width.toFixed(4)),
            length: Number(length.toFixed(4)),
        };
    }
    private computeBuildingRectFromFootprint(points: PolygonXZPoint[]): {
        width: number;
        length: number;
        angle: number;
    } | null {
        if (!Array.isArray(points) || points.length < 3)
            return null;
        let longest = { dx: 0, dz: 0, lenSq: 0 };
        for (let i = 0; i < points.length; i++) {
            const p1 = points[i];
            const p2 = points[(i + 1) % points.length];
            const dx = (p2?.x ?? 0) - (p1?.x ?? 0);
            const dz = (p2?.z ?? 0) - (p1?.z ?? 0);
            const lenSq = dx * dx + dz * dz;
            if (lenSq > longest.lenSq) {
                longest = { dx, dz, lenSq };
            }
        }
        if (!(longest.lenSq > 1e-8))
            return null;
        const axisLen = Math.sqrt(longest.lenSq);
        const axisX = longest.dx / axisLen;
        const axisZ = longest.dz / axisLen;
        const perpX = -axisZ;
        const perpZ = axisX;
        let minAxis = Number.POSITIVE_INFINITY;
        let maxAxis = Number.NEGATIVE_INFINITY;
        let minPerp = Number.POSITIVE_INFINITY;
        let maxPerp = Number.NEGATIVE_INFINITY;
        for (const p of points) {
            const x = p?.x ?? 0;
            const z = p?.z ?? 0;
            const axisProj = x * axisX + z * axisZ;
            const perpProj = x * perpX + z * perpZ;
            minAxis = Math.min(minAxis, axisProj);
            maxAxis = Math.max(maxAxis, axisProj);
            minPerp = Math.min(minPerp, perpProj);
            maxPerp = Math.max(maxPerp, perpProj);
        }
        let length = maxAxis - minAxis;
        let width = maxPerp - minPerp;
        if (!(Number.isFinite(length) && Number.isFinite(width)) || length <= 0 || width <= 0) {
            return null;
        }
        let angle = (Math.atan2(axisZ, axisX) * 180) / Math.PI;
        if (width > length) {
            const temp = length;
            length = width;
            width = temp;
            angle += 90;
        }
        angle = ((angle % 180) + 180) % 180;
        return {
            width: Number(width.toFixed(4)),
            length: Number(length.toFixed(4)),
            angle: Number(angle.toFixed(2)),
        };
    }
}
