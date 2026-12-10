package com.victus.builder.scan;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.Vec3;
import com.victus.builder.exec.WorldView;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Reads a real region out of a {@link WorldView} into a compact {@link RegionScan}: a
 * palette-indexed grid, per-layer run-length slices, detected semantic features and unsupported
 * blocks. Paper-free, so the whole scan path unit-tests against an in-memory world.
 *
 * <p>The scan is deliberately bounded: a full block list would be far too large to send, so the grid
 * is palette-indexed and run-length encoded, and the region volume is capped.</p>
 */
public final class RegionScanner {

    /** Refuse to scan boxes larger than this many blocks (≈ 1M) unless the caller raises the cap. */
    public static final long DEFAULT_MAX_VOLUME = 1_048_576L;

    private RegionScanner() {
    }

    public static RegionScan scan(WorldView world, Bounds region, Palette seedPalette) {
        return scan(world, region, seedPalette, DEFAULT_MAX_VOLUME);
    }

    public static RegionScan scan(WorldView world, Bounds region, Palette seedPalette, long maxVolume) {
        if (region == null) {
            throw new IllegalArgumentException("region is required");
        }
        long volume = region.volume();
        if (volume > maxVolume) {
            throw new IllegalArgumentException("region is too large to scan: " + volume + " blocks (max " + maxVolume + ")");
        }

        Vec3 size = region.size();
        int sx = size.x();
        int sy = size.y();
        int sz = size.z();
        Grid grid = new Grid(sx, sy, sz);

        // Palette index 0 is air. Seed with the build's own palette keys first so the editor keeps
        // the same vocabulary the plan used; unknown blocks get their namespaced id as the key.
        List<RegionScan.ScanPaletteEntry> palette = new ArrayList<>();
        palette.add(new RegionScan.ScanPaletteEntry("_air", "minecraft:air"));
        Map<String, Integer> indexByBlock = new HashMap<>();

        if (seedPalette != null) {
            for (Palette.Entry entry : seedPalette.entries()) {
                if (entry.block() != null && !indexByBlock.containsKey(entry.block())) {
                    indexByBlock.put(entry.block(), palette.size());
                    palette.add(new RegionScan.ScanPaletteEntry(entry.id(), entry.block()));
                }
            }
        }

        int solid = 0;
        int minSolidY = Integer.MAX_VALUE;
        int maxSolidY = Integer.MIN_VALUE;
        int[] coverage = new int[sy];
        Map<Integer, Integer> countByIndex = new HashMap<>();
        Set<Long> unloadedColumns = new HashSet<>();

        for (int y = 0; y < sy; y++) {
            int cy = region.min().y() + y;
            for (int z = 0; z < sz; z++) {
                int cz = region.min().z() + z;
                for (int x = 0; x < sx; x++) {
                    int cx = region.min().x() + x;
                    if (!world.isLoaded(cx, cz)) {
                        unloadedColumns.add(columnKey(cx, cz));
                        continue;
                    }
                    var ref = world.refAt(cx, cy, cz);
                    String id = ref == null ? null : ref.block();
                    if (isEmptyId(id)) {
                        continue;
                    }
                    int idx = indexByBlock.computeIfAbsent(id, key -> {
                        palette.add(new RegionScan.ScanPaletteEntry(key, key));
                        return palette.size() - 1;
                    });
                    grid.set(x, y, z, idx);
                    solid++;
                    coverage[y]++;
                    countByIndex.merge(idx, 1, Integer::sum);
                    if (y < minSolidY) {
                        minSolidY = y;
                    }
                    if (y > maxSolidY) {
                        maxSolidY = y;
                    }
                }
            }
        }

        List<RegionScan.Layer> layers = new ArrayList<>();
        if (solid > 0) {
            for (int y = minSolidY; y <= maxSolidY; y++) {
                layers.add(new RegionScan.Layer(y, encodeLayer(grid, y)));
            }
        }

        List<RegionScan.Feature> features = FeatureDetector.detect(grid, palette, coverage, minSolidY, maxSolidY);
        List<Vec3> overhangs = OverhangDetector.detect(grid);

        String dominantKey = "_air";
        int best = -1;
        for (Map.Entry<Integer, Integer> e : countByIndex.entrySet()) {
            if (e.getValue() > best) {
                best = e.getValue();
                dominantKey = palette.get(e.getKey()).key();
            }
        }
        if (solid == 0) {
            minSolidY = -1;
            maxSolidY = -1;
        }

        RegionScan.Stats stats = new RegionScan.Stats(
                solid,
                dominantKey,
                solid == 0 ? 0 : (maxSolidY - minSolidY + 1),
                solid == 0 ? null : minSolidY,
                unloadedColumns.size());

        return new RegionScan(region.min(), size, palette, layers, features, overhangs, stats);
    }

    /** Run-length encode one Y layer as {@code count:index,...} over the x-z plane (x fastest, then z). */
    static String encodeLayer(Grid grid, int y) {
        StringBuilder sb = new StringBuilder();
        int runValue = grid.at(0, y, 0);
        int runCount = 1;
        int sz = grid.sz();
        int sx = grid.sx();
        for (int z = 0; z < sz; z++) {
            for (int x = 0; x < sx; x++) {
                if (z == 0 && x == 0) {
                    continue; // counted in runCount
                }
                int v = grid.at(x, y, z);
                if (v == runValue) {
                    runCount++;
                } else {
                    appendRun(sb, runCount, runValue);
                    runValue = v;
                    runCount = 1;
                }
            }
        }
        appendRun(sb, runCount, runValue);
        return sb.toString();
    }

    private static void appendRun(StringBuilder sb, int count, int value) {
        if (sb.length() > 0) {
            sb.append(',');
        }
        sb.append(count).append(':').append(value);
    }

    private static long columnKey(int x, int z) {
        return (((long) x) << 32) ^ (z & 0xFFFFFFFFL);
    }

    /** Air and fluids/plants are treated as empty for structural scanning (mirrors WorldView#isPassable). */
    static boolean isEmptyId(String id) {
        if (id == null) {
            return true;
        }
        return id.equals("minecraft:air") || id.equals("minecraft:cave_air") || id.equals("minecraft:void_air")
                || id.equals("minecraft:water") || id.equals("minecraft:lava")
                || id.endsWith("_sapling") || id.equals("minecraft:snow")
                || id.equals("minecraft:short_grass") || id.equals("minecraft:grass")
                || id.equals("minecraft:tall_grass") || id.endsWith("_flower");
    }

    /** Block ids that act as light sources for the "missing lighting" heuristic. */
    static boolean isLightSource(String id) {
        if (id == null) {
            return false;
        }
        String bare = id.contains(":") ? id.substring(id.indexOf(':') + 1) : id;
        return bare.contains("torch") || bare.contains("lantern") || bare.equals("glowstone")
                || bare.equals("shroomlight") || bare.equals("sea_lantern") || bare.equals("light")
                || bare.contains("froglight") || bare.equals("end_rod") || bare.contains("campfire")
                || bare.equals("redstone_lamp") || bare.contains("candle");
    }
}
