export type ObstacleMaterialEntry = {
  id: number;
  name: string;
  decayCoefficient: number;
};

export const OBSTACLE_MATERIAL_DEFAULT_ID_BASIC = 2;
export const OBSTACLE_MATERIAL_DEFAULT_ID_LANDSCAPE = 1;

export type ObstacleMaterialCatalog = {
  byId: Map<number, ObstacleMaterialEntry>;
  byName: Map<string, ObstacleMaterialEntry>;
};

let cachedCatalog: ObstacleMaterialCatalog | null = null;

function normalizeMaterialName(name: unknown): string {
  return String(name ?? '').trim();
}

export function buildObstacleMaterialCatalog(entries: ObstacleMaterialEntry[]): ObstacleMaterialCatalog {
  const byId = new Map<number, ObstacleMaterialEntry>();
  const byName = new Map<string, ObstacleMaterialEntry>();

  for (const entry of entries ?? []) {
    const id = Number(entry?.id);
    if (!Number.isFinite(id) || id <= 0) continue;

    const normalized: ObstacleMaterialEntry = {
      id,
      name: String(entry.name ?? ''),
      decayCoefficient: Number.isFinite(Number(entry.decayCoefficient))
        ? Number(entry.decayCoefficient)
        : 0,
    };

    byId.set(id, normalized);
    const nameKey = normalizeMaterialName(normalized.name);
    if (nameKey && !byName.has(nameKey)) {
      byName.set(nameKey, normalized);
    }
  }

  return { byId, byName };
}

export function setObstacleMaterialCatalog(entries: ObstacleMaterialEntry[]): void {
  cachedCatalog = buildObstacleMaterialCatalog(entries);
}

export function getObstacleMaterialCatalog(): ObstacleMaterialCatalog | null {
  return cachedCatalog;
}

export function resolveObstacleMaterialId(
  source: {
    materialId?: number | null;
    material?: string | null;
    materialName?: string | null;
  },
  options?: {
    catalog?: ObstacleMaterialCatalog | null;
    fallbackId?: number;
  }
): number {
  const fallbackId = options?.fallbackId ?? OBSTACLE_MATERIAL_DEFAULT_ID_BASIC;
  const catalog = options?.catalog ?? cachedCatalog;
  const name = normalizeMaterialName(source.materialName ?? source.material);
  const idRaw = source.materialId;
  const id = idRaw == null ? null : Number(idRaw);

  if (catalog) {
    if (name) {
      const byName = catalog.byName.get(name);
      if (byName) return byName.id;
    }

    if (id != null && Number.isFinite(id) && id > 0) {
      const byId = catalog.byId.get(id);
      if (byId) return byId.id;
      return id;
    }
  } else if (id != null && Number.isFinite(id) && id > 0) {
    return id;
  }

  return fallbackId;
}

export function resolveObstacleMaterialFields(
  source: {
    materialId?: number | null;
    material?: string | null;
    materialName?: string | null;
    materialDecay?: number | null;
  },
  options?: {
    catalog?: ObstacleMaterialCatalog | null;
    fallbackId?: number;
  }
): {
  materialId: number;
  material: string;
  materialName: string;
  materialDecay: number | null;
} {
  const catalog = options?.catalog ?? cachedCatalog;
  const materialId = resolveObstacleMaterialId(source, options);
  const catalogEntry = catalog?.byId.get(materialId) ?? null;
  const materialName =
    catalogEntry?.name ||
    normalizeMaterialName(source.materialName ?? source.material) ||
    '';
  const materialDecay =
    catalogEntry?.decayCoefficient ??
    (source.materialDecay == null ? null : Number(source.materialDecay));

  return {
    materialId,
    material: materialName,
    materialName,
    materialDecay: Number.isFinite(materialDecay as number) ? (materialDecay as number) : null,
  };
}

export function normalizeObstacleColorHex(color: unknown, fallback = '#73805c'): string {
  let raw = String(color ?? '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '');
  if (!raw) return fallback;
  if (!raw.startsWith('#')) raw = `#${raw}`;
  const short = raw.match(/^#([0-9a-fA-F]{3})$/);
  if (short) {
    const [r, g, b] = short[1].split('');
    raw = `#${r}${r}${g}${g}${b}${b}`;
  }
  const long = raw.match(/^#([0-9a-fA-F]{6})/);
  return long ? `#${long[1].toLowerCase()}` : fallback;
}
