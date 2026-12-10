import type { Bounds, Palette, Vec3 } from './types.js';

/**
 * TypeScript mirror of the plugin's compact `RegionScan` (see
 * `plugin/.../scan/RegionScan.java`). The plugin sends this payload inside `region.result` and
 * `job.result`; the gateway never re-reads the world. All coordinates in `layers`/`features`/
 * `overhangs` are relative to {@link RegionScan.origin}; `origin` itself is absolute.
 */
export interface ScanPaletteEntry {
  key: string;
  block: string;
}

export interface ScanLayer {
  y: number;
  /** Run-length encoded palette indices over the x-z plane: `"count:index,count:index,..."`. */
  rle: string;
}

export interface ScanFeature {
  kind: string;
  id: string;
  face?: string | null;
  bounds: Bounds;
  height?: number | null;
  detail?: string | null;
}

export interface ScanStats {
  solidBlocks: number;
  dominantKey: string;
  height: number;
  floorY: number | null;
  unloadedColumns: number;
}

export interface RegionScan {
  origin: Vec3;
  size: Vec3;
  palette: ScanPaletteEntry[];
  layers: ScanLayer[];
  features: ScanFeature[];
  overhangs: Vec3[];
  stats: ScanStats;
}

const isVec3 = (v: unknown): v is Vec3 =>
  typeof v === 'object' && v !== null &&
  typeof (v as Vec3).x === 'number' && typeof (v as Vec3).y === 'number' && typeof (v as Vec3).z === 'number';

const isBounds = (b: unknown): b is Bounds =>
  typeof b === 'object' && b !== null && isVec3((b as Bounds).min) && isVec3((b as Bounds).max);

/** Loose structural check: enough to trust a scan before feeding it to the agents. */
export function isRegionScan(value: unknown): value is RegionScan {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const s = value as RegionScan;
  return (
    isVec3(s.origin) &&
    isVec3(s.size) &&
    Array.isArray(s.palette) &&
    Array.isArray(s.layers) &&
    Array.isArray(s.features) &&
    Array.isArray(s.overhangs) &&
    typeof s.stats === 'object' &&
    s.stats !== null
  );
}

/** The absolute box the scan covers. */
export function scanBounds(scan: RegionScan): Bounds {
  return {
    min: { ...scan.origin },
    max: {
      x: scan.origin.x + scan.size.x - 1,
      y: scan.origin.y + scan.size.y - 1,
      z: scan.origin.z + scan.size.z - 1,
    },
  };
}

/** The scan's own coordinate frame, `[0, size-1]` on every axis — what the editor's ops use. */
export function relativeBounds(scan: RegionScan): Bounds {
  return {
    min: { x: 0, y: 0, z: 0 },
    max: { x: scan.size.x - 1, y: scan.size.y - 1, z: scan.size.z - 1 },
  };
}

/** Convert the scan palette into a Build DSL palette so editor ops can reuse the same keys. */
export function scanPalette(scan: RegionScan): Palette {
  return {
    name: 'scan',
    entries: scan.palette
      .filter((e) => e.key !== '_air' && e.block !== 'minecraft:air')
      .map((e) => ({ id: e.key, block: e.block })),
  };
}

/** Expand one RLE layer back into palette indices (x fastest, then z). Exported for tests. */
export function decodeLayer(rle: string): number[] {
  const out: number[] = [];
  for (const run of rle.split(',')) {
    const [countStr, indexStr] = run.split(':');
    const count = Number(countStr);
    const index = Number(indexStr);
    if (!Number.isFinite(count) || !Number.isFinite(index)) {
      continue;
    }
    for (let i = 0; i < count; i++) {
      out.push(index);
    }
  }
  return out;
}

/** Per-layer block-key histogram (non-air only), top layer first. */
function layerHistograms(scan: RegionScan): { y: number; counts: Map<string, number> }[] {
  const keyOf = new Map<number, string>();
  scan.palette.forEach((e, i) => keyOf.set(i, e.key));
  return scan.layers
    .map((layer) => {
      const counts = new Map<string, number>();
      for (const index of decodeLayer(layer.rle)) {
        if (index === 0) {
          continue;
        }
        const key = keyOf.get(index) ?? `#${index}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      return { y: layer.y, counts };
    })
    .filter((l) => l.counts.size > 0)
    .sort((a, b) => b.y - a.y);
}

/**
 * A compact, token-cheap textual slice of the region: one line per non-empty layer with the block
 * keys and how many of each. This is what the Editor prompt sees as `LAYER_SLICES`. Capped so a tall
 * build cannot blow the context budget.
 */
export function layerSlicesText(scan: RegionScan, maxLayers = 40): string {
  const layers = layerHistograms(scan);
  const shown = layers.slice(0, maxLayers);
  const lines = shown.map((l) => {
    const parts = [...l.counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([key, n]) => `${key}×${n}`);
    return `y=${l.y}: ${parts.join(', ')}`;
  });
  if (layers.length > shown.length) {
    lines.push(`... ${layers.length - shown.length} more layer(s) omitted`);
  }
  return lines.length ? lines.join('\n') : '(empty region)';
}

/** A one-line summary of detected features, for logs/stage details. */
export function featureSummary(scan: RegionScan): string {
  if (!scan.features.length) {
    return 'no semantic features detected';
  }
  return scan.features.map((f) => f.id).join(', ');
}

/** Everything the editor agent needs, derived from one scan. */
export interface EditContext {
  region: Bounds;
  palette: Palette;
  features: ScanFeature[];
  layerSlices: string;
  paletteKeys: string[];
}

export function editContextFromScan(scan: RegionScan): EditContext {
  const palette = scanPalette(scan);
  return {
    region: relativeBounds(scan),
    palette,
    features: scan.features,
    layerSlices: layerSlicesText(scan),
    paletteKeys: palette.entries.map((e) => e.id),
  };
}
