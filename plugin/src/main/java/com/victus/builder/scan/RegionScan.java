package com.victus.builder.scan;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.Vec3;

import java.util.List;

/**
 * A compact, serializable description of a built region: a palette-indexed voxel grid (run-length
 * encoded per Y layer), the semantic features detected in it, and the positions of unsupported
 * ("floating") blocks.
 *
 * <p>This is the payload the plugin sends to the gateway so the Editor and Critic can reason about
 * the real world without ever shipping a full block list. All coordinates are <b>relative to
 * {@link #origin}</b> (the absolute world minimum of the scanned box), matching the Build DSL's
 * anchor-relative convention; {@code origin} itself is absolute.</p>
 *
 * <p>Paper-free: it is produced from a {@link com.victus.builder.exec.WorldView}, so it unit-tests
 * with no server.</p>
 */
public record RegionScan(
        Vec3 origin,
        Vec3 size,
        List<ScanPaletteEntry> palette,
        List<Layer> layers,
        List<Feature> features,
        List<Vec3> overhangs,
        Stats stats) {

    public RegionScan {
        palette = palette == null ? List.of() : List.copyOf(palette);
        layers = layers == null ? List.of() : List.copyOf(layers);
        features = features == null ? List.of() : List.copyOf(features);
        overhangs = overhangs == null ? List.of() : List.copyOf(overhangs);
    }

    /** Palette index 0 is always air; later entries are keyed short names for the blocks found. */
    public record ScanPaletteEntry(String key, String block) {
    }

    /** One Y layer, as run-length encoded palette indices over the x-z plane (x fastest, then z). */
    public record Layer(int y, String rle) {
    }

    /**
     * A detected semantic feature. {@code kind} is one of {@code wall, floor, roof, windows, door,
     * pillars, symmetry, missing_lighting}; {@code face} is {@code north|south|east|west} when the
     * feature lies on a boundary; {@code bounds} is relative to the scan origin.
     */
    public record Feature(String kind, String id, String face, Bounds bounds, Integer height, String detail) {
    }

    public record Stats(int solidBlocks, String dominantKey, int height, Integer floorY, int unloadedColumns) {
    }

    /** The absolute box this scan covers. */
    public Bounds absoluteBounds() {
        return new Bounds(origin, origin.add(size.x() - 1, size.y() - 1, size.z() - 1));
    }

    /** Files the two halves of an edit context: the relative region plus palette keys. */
    public Bounds relativeBounds() {
        return new Bounds(Vec3.ZERO, new Vec3(size.x() - 1, size.y() - 1, size.z() - 1));
    }
}
