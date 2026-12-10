import { describe, expect, it } from 'vitest';
import {
  decodeLayer,
  editContextFromScan,
  featureSummary,
  isRegionScan,
  layerSlicesText,
  relativeBounds,
  scanBounds,
  scanPalette,
  type RegionScan,
} from '../src/dsl/scan.js';

/** A tiny 3x2x3 scan: palette [_air, stone], one solid layer with a hole. */
function sampleScan(): RegionScan {
  return {
    origin: { x: 100, y: 64, z: 200 },
    size: { x: 3, y: 2, z: 3 },
    palette: [
      { key: '_air', block: 'minecraft:air' },
      { key: 'stone', block: 'minecraft:stone' },
    ],
    // x fastest then z: 3 stone, 1 air, then 5 stone = 9 cells
    layers: [{ y: 0, rle: '3:1,1:0,5:1' }],
    features: [
      { kind: 'floor', id: 'floor', bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 2, y: 0, z: 2 } } },
    ],
    overhangs: [{ x: 1, y: 1, z: 1 }],
    stats: { solidBlocks: 8, dominantKey: 'stone', height: 1, floorY: 0, unloadedColumns: 0 },
  };
}

describe('region scan helpers', () => {
  it('validates and derives absolute + relative bounds', () => {
    const scan = sampleScan();
    expect(isRegionScan(scan)).toBe(true);
    expect(scanBounds(scan)).toEqual({
      min: { x: 100, y: 64, z: 200 },
      max: { x: 102, y: 65, z: 202 },
    });
    expect(relativeBounds(scan)).toEqual({
      min: { x: 0, y: 0, z: 0 },
      max: { x: 2, y: 1, z: 2 },
    });
  });

  it('rejects non-scans', () => {
    expect(isRegionScan(null)).toBe(false);
    expect(isRegionScan({ origin: { x: 0, y: 0, z: 0 } })).toBe(false);
    expect(isRegionScan('nope')).toBe(false);
  });

  it('decodes RLE layers and renders layer slices', () => {
    expect(decodeLayer('3:1,1:0,5:1')).toEqual([1, 1, 1, 0, 1, 1, 1, 1, 1]);
    const text = layerSlicesText(sampleScan());
    expect(text).toContain('y=0');
    expect(text).toContain('stone×8');
  });

  it('builds a palette without air and an editor context', () => {
    const palette = scanPalette(sampleScan());
    expect(palette.entries).toEqual([{ id: 'stone', block: 'minecraft:stone' }]);
    const ctx = editContextFromScan(sampleScan());
    expect(ctx.region.max).toEqual({ x: 2, y: 1, z: 2 });
    expect(ctx.paletteKeys).toEqual(['stone']);
    expect(ctx.features[0]?.kind).toBe('floor');
  });

  it('summarises features', () => {
    expect(featureSummary(sampleScan())).toBe('floor');
    expect(featureSummary({ ...sampleScan(), features: [] })).toContain('no semantic');
  });
});
