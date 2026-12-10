package com.victus.builder.exec;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.FillSource;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.RoofSpec;
import com.victus.builder.dsl.Selector;
import com.victus.builder.dsl.Vec3;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Turns a flattened list of absolute {@link BuildOp}s into a concrete {@link VoxelBuffer} by applying
 * real-world semantics: block resolution through the palette, replace/erase selectors, replace
 * policies, gradients, noise, weathering, and all the geometric primitives.
 *
 * <p>This is the "executor core" and is deliberately Paper-free: it reads through {@link WorldView}
 * and writes through {@link VoxelBuffer}, so it is fully unit-testable offline.</p>
 */
public final class OpExpander {

    /** Tunables mirroring the plugin config. */
    public record Options(int maxBlocks, int seed, boolean immediateLighting, String replacePolicy) {

        public static Options defaults() {
            return new Options(2_000_000, 0, false, "keep-natural");
        }

        public Options withMaxBlocks(int max) {
            return new Options(max, seed, immediateLighting, replacePolicy);
        }
    }

    @FunctionalInterface
    private interface BlockSink {
        void set(int x, int y, int z, BlockRef ref);
    }

    private final WorldView world;
    private final Palette palette;
    private final VoxelBuffer buffer;
    private final Options options;
    private final List<String> warnings = new ArrayList<>();
    private final Map<Pos, List<String>> signs = new LinkedHashMap<>();
    private final Map<Pos, String> containers = new LinkedHashMap<>();
    private final Map<Pos, BlockRef> lights = new LinkedHashMap<>();
    private boolean truncated;

    private OpExpander(WorldView world, Palette palette, Options options) {
        this.world = world;
        this.palette = palette == null ? new Palette(null, List.of(), Map.of()) : palette;
        this.options = options == null ? Options.defaults() : options;
        this.buffer = new VoxelBuffer();
    }

    public static ExpansionResult expand(List<BuildOp> ops, WorldView world, Palette palette, Options options) {
        OpExpander ex = new OpExpander(world, palette, options);
        for (BuildOp op : ops) {
            if (ex.truncated) {
                ex.warnings.add("stopped early: maxBlocks (" + ex.options.maxBlocks() + ") reached");
                break;
            }
            ex.expand(op);
        }
        return new ExpansionResult(ex.buffer, ex.warnings, ex.signs, ex.containers, ex.lights, ex.truncated);
    }

    // ------------------------------------------------------------------ dispatch

    private void expand(BuildOp op) {
        switch (op) {
            case BuildOp.Set o -> place(o.at().x(), o.at().y(), o.at().z(), resolve(o.block(), o.at(), null), null);
            case BuildOp.Fill o -> fill(o.region(), o.block(), o.replace());
            case BuildOp.HollowBox o -> hollowBox(o.region(), o.block(), o.floor(), o.ceiling(), o.thickness());
            case BuildOp.Walls o -> walls(o.region(), o.block(), o.sides(), o.thickness(), o.height());
            case BuildOp.Line o -> line(o.from(), o.to(), o.block(), null);
            case BuildOp.Polyline o -> {
                List<Vec3> pts = o.points();
                for (int i = 0; i + 1 < pts.size(); i++) {
                    line(pts.get(i), pts.get(i + 1), o.block(), null);
                }
                if (Boolean.TRUE.equals(o.closed()) && pts.size() > 2) {
                    line(pts.get(pts.size() - 1), pts.get(0), o.block(), null);
                }
            }
            case BuildOp.Circle o -> circle(o.center(), Math.abs(o.radius()), o.axis(), o.block(), null);
            case BuildOp.Ring o -> ring(o.center(), Math.abs(o.radius()), o.thickness() == null ? 1 : o.thickness(),
                    o.axis(), o.block(), null);
            case BuildOp.Sphere o -> sphere(o.center(), Math.abs(o.radius()), Boolean.TRUE.equals(o.hollow()),
                    o.block(), null);
            case BuildOp.Ellipsoid o -> ellipsoid(o.center(), o.radii(), Boolean.TRUE.equals(o.hollow()),
                    o.block(), null);
            case BuildOp.Cylinder o -> cylinder(o.center(), Math.abs(o.radius()), o.height(),
                    Boolean.TRUE.equals(o.hollow()), o.axis(), o.block(), null);
            case BuildOp.Cone o -> cone(o.center(), Math.abs(o.radius()), o.height(), o.block(), null);
            case BuildOp.Pyramid o -> pyramid(o.region(), Boolean.TRUE.equals(o.hollow()), o.block(), null);
            case BuildOp.Dome o -> dome(o.center(), Math.abs(o.radius()),
                    o.height() == null ? Math.abs(o.radius()) : o.height(), Boolean.TRUE.equals(o.hollow()),
                    o.block(), null);
            case BuildOp.Torus o -> torus(o.center(), Math.abs(o.major()), Math.abs(o.minor()), o.axis(),
                    o.block(), null);
            case BuildOp.Arch o -> arch(o.center(), Math.abs(o.radius()), o.width(), o.depth(), o.axis(),
                    o.block(), null);
            case BuildOp.Stairs o -> stairs(o.from(), o.to(), o.block(), o.stepBlock());
            case BuildOp.SpiralStairs o -> spiralStairs(o.center(), Math.abs(o.radius()), o.height(),
                    o.block(), o.stepBlock());
            case BuildOp.Columns o -> columns(o.positions(), o.height(), o.thickness() == null ? 1 : o.thickness(),
                    o.block(), o.capital(), o.base());
            case BuildOp.Roof o -> roof(o.roof(), o.region(), o.block(), o.trim());
            case BuildOp.Replace o -> replace(o.selector(), o.with(), o.region());
            case BuildOp.Gradient o -> gradient(o.region(), o.keys(), o.axis(), o.replace());
            case BuildOp.Noise o -> noise(o.region(), o.keys(), o.scale(), o.seed(), o.replace());
            case BuildOp.WeightedRandom o -> weighted(o.region(), o.entries(), o.seed(), o.replace());
            case BuildOp.Repeat o -> repeat(o.ops(), o.count(), o.step());
            case BuildOp.Mirror o -> mirror(o.ops(), o.axis(), o.origin(), Boolean.TRUE.equals(o.copy()));
            case BuildOp.Rotate o -> rotate(o.ops(), o.degrees(), o.origin());
            case BuildOp.Stamp o -> stamp(o);
            case BuildOp.Sign o -> sign(o);
            case BuildOp.Banner o -> place(o.at().x(), o.at().y(), o.at().z(),
                    resolve(FillSource.of("minecraft:" + colorOrDefault(o.color()) + "_banner"), o.at(), null),
                    null);
            case BuildOp.ItemFrame o -> place(o.at().x(), o.at().y(), o.at().z(),
                    resolve(FillSource.of(Boolean.TRUE.equals(o.glowing())
                            ? "minecraft:glow_item_frame" : "minecraft:item_frame"), o.at(), null), null);
            case BuildOp.Container o -> container(o);
            case BuildOp.Light o -> light(o.region(), o.spacing() == null ? 8 : o.spacing(), o.block());
            case BuildOp.Terraform o -> terraform(o.region(), o.mode(), o.target(), o.layers());
            case BuildOp.Erase o -> erase(o.region(), o.selector());
            case BuildOp.Group o -> o.ops().forEach(this::expand);
        }
    }

    // ------------------------------------------------------------------ block resolution

    private BlockRef resolve(FillSource src, Vec3 at, Bounds region) {
        if (src == null) {
            return null;
        }
        if (src.isSingle()) {
            return src.block();
        }
        List<Palette.Entry> candidates = blendCandidates(src.from());
        if (candidates.isEmpty()) {
            return new BlockRef(src.from());
        }
        String mode = src.mode() == null ? "weighted" : src.mode();
        int idx;
        switch (mode) {
            case "vertical" -> idx = fractionIndex(at.y(), region, true, candidates.size());
            case "horizontal" -> idx = fractionIndex(at.x(), region, false, candidates.size());
            case "noise" -> idx = clampIndex((int) (DeterministicRandom.valueNoise2D(at.x(), at.z(),
                    src.scale() == null ? 16 : src.scale(), options.seed()) * candidates.size()), candidates.size());
            case "random", "weighted" -> idx = weightedPick(candidates, DeterministicRandom.hash(at.x(), at.y(),
                    at.z(), options.seed() + (src.seed() == null ? 0 : src.seed())));
            default -> idx = weightedPick(candidates, DeterministicRandom.hash(at.x(), at.y(), at.z(),
                    options.seed() + (src.seed() == null ? 0 : src.seed())));
        }
        Palette.Entry e = candidates.get(idx);
        return new BlockRef(e.block(), e.stateOrEmpty().isEmpty() ? null : e.stateOrEmpty());
    }

    private List<Palette.Entry> blendCandidates(String from) {
        if (from == null) {
            return List.of();
        }
        List<Palette.Entry> group = palette.group(from);
        if (!group.isEmpty()) {
            return group;
        }
        Palette.Entry single = palette.find(from);
        if (single != null) {
            return List.of(single);
        }
        return List.of();
    }

    private static int fractionIndex(int value, Bounds region, boolean vertical, int count) {
        if (region == null || count <= 0) {
            return 0;
        }
        int min = vertical ? region.min().y() : region.min().x();
        int max = vertical ? region.max().y() : region.max().x();
        double t = max <= min ? 0 : (double) (value - min) / (max - min);
        return clampIndex((int) Math.floor(t * count), count);
    }

    private static int clampIndex(int i, int count) {
        return Math.max(0, Math.min(count - 1, i));
    }

    private static int weightedPick(List<Palette.Entry> entries, double r) {
        double total = 0;
        for (Palette.Entry e : entries) {
            total += Math.max(0.0001, e.weightOr(1));
        }
        double target = r * total;
        double acc = 0;
        for (int i = 0; i < entries.size(); i++) {
            acc += Math.max(0.0001, entries.get(i).weightOr(1));
            if (target <= acc) {
                return i;
            }
        }
        return entries.size() - 1;
    }

    private BlockRef resolveKey(String key) {
        if (key == null) {
            return null;
        }
        Palette.Entry e = palette.find(key);
        if (e != null) {
            return new BlockRef(e.block(), e.stateOrEmpty().isEmpty() ? null : e.stateOrEmpty());
        }
        return new BlockRef(key);
    }

    /**
     * Normalise a block reference: a bare name is a palette key and is resolved to its concrete
     * namespaced id (plus palette state when the reference carries none). Namespaced ids pass
     * through unchanged, so this is safe to call on every write.
     */
    private BlockRef resolveRef(BlockRef ref) {
        if (ref == null || !ref.isPaletteKey()) {
            return ref;
        }
        Palette.Entry e = palette.find(ref.block());
        if (e == null) {
            return ref;
        }
        Map<String, Object> st = ref.stateOrEmpty().isEmpty() ? e.stateOrEmpty() : ref.stateOrEmpty();
        return new BlockRef(e.block(), st.isEmpty() ? null : st);
    }

    // ------------------------------------------------------------------ placement

    private void place(int x, int y, int z, BlockRef ref, Selector replace) {
        if (truncated || y < world.minY() || y > world.maxY()) {
            return;
        }
        ref = resolveRef(ref);
        if (replace != null && !replace.isEmpty()) {
            if (!SelectorMatcher.matches(replace, new Pos(x, y, z), buffer, world, palette)) {
                return;
            }
        } else if (!policyAllows(x, y, z)) {
            return;
        }
        if (ref == null) {
            buffer.erase(x, y, z);
            return;
        }
        buffer.put(x, y, z, ref);
        if (buffer.size() >= options.maxBlocks()) {
            truncated = true;
        }
    }

    private boolean policyAllows(int x, int y, int z) {
        String policy = options.replacePolicy() == null ? "keep-natural" : options.replacePolicy();
        BlockRef pending = buffer.get(x, y, z);
        String current = pending != null ? pending.block() : world.blockIdAt(x, y, z);
        switch (policy) {
            case "air-only":
                return pending != null || isAirLike(current);
            case "above-surface":
                return y >= world.surfaceY(x, z, Math.min(y, world.maxY()));
            case "replace-all":
            case "keep-natural":
            default:
                return true;
        }
    }

    private static boolean isAirLike(String id) {
        return id == null || id.equals("minecraft:air") || id.equals("minecraft:cave_air")
                || id.equals("minecraft:void_air") || id.equals("minecraft:water")
                || id.equals("minecraft:lava") || id.equals("minecraft:short_grass")
                || id.equals("minecraft:tall_grass") || id.endsWith("_sapling") || id.endsWith("_flower");
    }

    // ------------------------------------------------------------------ fills & volumes

    private void fill(Bounds r, FillSource block, Selector replace) {
        forEach(r, (x, y, z) -> place(x, y, z, resolve(block, new Vec3(x, y, z), r), replace));
    }

    private void hollowBox(Bounds r, FillSource block, Boolean floor, Boolean ceiling, Integer thickness) {
        int t = thickness == null ? 1 : Math.max(1, thickness);
        forEach(r, (x, y, z) -> {
            boolean isWall = x <= r.min().x() + t - 1 || x >= r.max().x() - t + 1
                    || z <= r.min().z() + t - 1 || z >= r.max().z() - t + 1;
            boolean isFloorLayer = y <= r.min().y() + t - 1;
            boolean isCeilingLayer = y >= r.max().y() - t + 1;
            boolean want = isWall
                    || (isFloorLayer && !Boolean.FALSE.equals(floor))
                    || (isCeilingLayer && Boolean.TRUE.equals(ceiling));
            if (want) {
                place(x, y, z, resolve(block, new Vec3(x, y, z), r), null);
            }
        });
    }

    private void walls(Bounds r, FillSource block, List<String> sides, Integer thickness, Integer height) {
        int t = thickness == null ? 1 : Math.max(1, thickness);
        int top = height == null ? r.max().y() : Math.min(r.max().y(), r.min().y() + height - 1);
        List<String> wanted = sides == null || sides.isEmpty()
                ? List.of("north", "south", "east", "west") : sides;
        forEach(new Bounds(r.min(), new Vec3(r.max().x(), top, r.max().z())), (x, y, z) -> {
            boolean north = z <= r.min().z() + t - 1;
            boolean south = z >= r.max().z() - t + 1;
            boolean west = x <= r.min().x() + t - 1;
            boolean east = x >= r.max().x() - t + 1;
            boolean hit = (north && wanted.contains("north")) || (south && wanted.contains("south"))
                    || (west && wanted.contains("west")) || (east && wanted.contains("east"));
            if (hit) {
                place(x, y, z, resolve(block, new Vec3(x, y, z), r), null);
            }
        });
    }

    private void line(Vec3 a, Vec3 b, FillSource block, Selector replace) {
        int steps = Math.max(Math.abs(b.x() - a.x()), Math.max(Math.abs(b.y() - a.y()), Math.abs(b.z() - a.z())));
        for (int i = 0; i <= steps; i++) {
            double t = steps == 0 ? 0 : (double) i / steps;
            int x = (int) Math.round(a.x() + (b.x() - a.x()) * t);
            int y = (int) Math.round(a.y() + (b.y() - a.y()) * t);
            int z = (int) Math.round(a.z() + (b.z() - a.z()) * t);
            place(x, y, z, resolve(block, new Vec3(x, y, z), null), replace);
        }
    }

    private void circle(Vec3 c, int radius, String axis, FillSource block, Selector replace) {
        iterateDisc(c, radius, axis, (x, y, z) -> place(x, y, z, resolve(block, new Vec3(x, y, z), null), replace));
    }

    private void ring(Vec3 c, int radius, int thickness, String axis, FillSource block, Selector replace) {
        int inner = Math.max(0, radius - thickness);
        iterateDisc(c, radius, axis, (x, y, z) -> {
            if (distSq(c, x, y, z, axis) > (double) inner * inner) {
                place(x, y, z, resolve(block, new Vec3(x, y, z), null), replace);
            }
        });
    }

    private void sphere(Vec3 c, int radius, boolean hollow, FillSource block, Selector replace) {
        forEachBox(c.add(-radius, -radius, -radius), c.add(radius, radius, radius), (x, y, z) -> {
            double d = sq(x - c.x()) + sq(y - c.y()) + sq(z - c.z());
            if (d <= (double) radius * radius
                    && (!hollow || d >= (double) Math.max(0, radius - 1) * Math.max(0, radius - 1))) {
                place(x, y, z, resolve(block, new Vec3(x, y, z), null), replace);
            }
        });
    }

    private void ellipsoid(Vec3 c, Vec3 radii, boolean hollow, FillSource block, Selector replace) {
        int rx = Math.max(1, Math.abs(radii.x()));
        int ry = Math.max(1, Math.abs(radii.y()));
        int rz = Math.max(1, Math.abs(radii.z()));
        Bounds box = new Bounds(c.add(-rx, -ry, -rz), c.add(rx, ry, rz));
        forEach(box, (x, y, z) -> {
            double nx = (x - c.x()) / (double) rx;
            double ny = (y - c.y()) / (double) ry;
            double nz = (z - c.z()) / (double) rz;
            double d = nx * nx + ny * ny + nz * nz;
            if (d <= 1.0 && (!hollow || d >= 0.55)) {
                place(x, y, z, resolve(block, new Vec3(x, y, z), null), replace);
            }
        });
    }

    private void cylinder(Vec3 c, int radius, int height, boolean hollow, String axis, FillSource block,
                          Selector replace) {
        boolean xAxis = "x".equals(axis);
        boolean zAxis = "z".equals(axis);
        int inner = Math.max(0, radius - 1);
        for (int h = 0; h < height; h++) {
            Vec3 center = xAxis ? new Vec3(c.x() + h, c.y(), c.z())
                    : zAxis ? new Vec3(c.x(), c.y(), c.z() + h)
                    : new Vec3(c.x(), c.y() + h, c.z());
            iterateDisc(center, radius, axis, (x, y, z) -> {
                if (hollow && distSq(center, x, y, z, axis) <= (double) inner * inner) {
                    return;
                }
                place(x, y, z, resolve(block, new Vec3(x, y, z), null), replace);
            });
        }
    }

    private void cone(Vec3 c, int radius, int height, FillSource block, Selector replace) {
        for (int h = 0; h < height; h++) {
            double t = 1.0 - (double) h / Math.max(1, height);
            int r = Math.max(0, (int) Math.round(radius * t));
            final int y = c.y() + h;
            iterateDisc(new Vec3(c.x(), y, c.z()), r, "y",
                    (x, yy, z) -> place(x, yy, z, resolve(block, new Vec3(x, yy, z), null), replace));
        }
    }

    private void pyramid(Bounds r, boolean hollow, FillSource block, Selector replace) {
        forEach(r, (x, y, z) -> {
            int layer = y - r.min().y();
            int rx = Math.max(0, r.size().x() / 2 - layer);
            int rz = Math.max(0, r.size().z() / 2 - layer);
            int cx = r.min().x() + r.size().x() / 2;
            int cz = r.min().z() + r.size().z() / 2;
            boolean onShell = Math.abs(x - cx) == rx || Math.abs(z - cz) == rz
                    || rx == 0 || rz == 0;
            if (!hollow || onShell) {
                if (Math.abs(x - cx) <= rx && Math.abs(z - cz) <= rz) {
                    place(x, y, z, resolve(block, new Vec3(x, y, z), null), replace);
                }
            }
        });
    }

    private void dome(Vec3 c, int radius, int height, boolean hollow, FillSource block, Selector replace) {
        for (int y = 0; y <= height; y++) {
            double t = (double) y / Math.max(1, height);
            int r = (int) Math.round(radius * Math.sqrt(Math.max(0, 1 - t * t)));
            final int yy = c.y() + y;
            final int layer = y;
            boolean shellOnly = hollow && layer != 0;
            iterateDisc(new Vec3(c.x(), yy, c.z()), r, "y", (x, y2, z) -> {
                if (!shellOnly || r <= Math.max(0, radius - 1)) {
                    place(x, y2, z, resolve(block, new Vec3(x, y2, z), null), replace);
                }
            });
        }
    }

    private void torus(Vec3 c, int major, int minor, String axis, FillSource block, Selector replace) {
        int r = major + minor;
        boolean xAxis = "x".equals(axis);
        boolean zAxis = "z".equals(axis);
        forEachBox(c.add(-r, -r, -r), c.add(r, r, r), (x, y, z) -> {
            double a, b, ringDist;
            if (xAxis) {
                a = Math.sqrt(sq(y - c.y()) + sq(z - c.z()));
                b = x - c.x();
            } else if (zAxis) {
                a = Math.sqrt(sq(x - c.x()) + sq(y - c.y()));
                b = z - c.z();
            } else {
                a = Math.sqrt(sq(x - c.x()) + sq(z - c.z()));
                b = y - c.y();
            }
            ringDist = sq(a - major) + sq(b);
            if (ringDist <= (double) minor * minor) {
                place(x, y, z, resolve(block, new Vec3(x, y, z), null), replace);
            }
        });
    }

    private void arch(Vec3 c, int radius, Integer width, Integer depth, String axis, FillSource block,
                      Selector replace) {
        int w = width == null ? radius : Math.max(1, Math.abs(width));
        int d = depth == null ? 2 : Math.max(1, Math.abs(depth));
        boolean alongX = "x".equals(axis);
        for (int i = -w; i <= w; i++) {
            double t = (double) i / w;
            int h = (int) Math.round(radius * Math.sqrt(Math.max(0, 1 - t * t)));
            for (int k = 0; k < d; k++) {
                int x, z;
                if (alongX) {
                    x = c.x() + i;
                    z = c.z() + k;
                } else {
                    z = c.z() + i;
                    x = c.x() + k;
                }
                place(x, c.y() + h, z, resolve(block, new Vec3(x, c.y() + h, z), null), replace);
                for (int y = 0; y <= h; y++) {
                    if (Math.abs(i) == w) {
                        place(x, c.y() + y, z, resolve(block, new Vec3(x, c.y() + y, z), null), replace);
                    }
                }
            }
        }
    }

    private void stairs(Vec3 from, Vec3 to, FillSource block, BlockRef stepBlock) {
        int steps = Math.max(1, Math.abs(to.y() - from.y()));
        for (int i = 0; i <= steps; i++) {
            double t = (double) i / steps;
            int x = (int) Math.round(from.x() + (to.x() - from.x()) * t);
            int y = (int) Math.round(from.y() + (to.y() - from.y()) * t);
            int z = (int) Math.round(from.z() + (to.z() - from.z()) * t);
            place(x, y, z, resolve(block, new Vec3(x, y, z), null), null);
            if (stepBlock != null) {
                place(x, y + 1, z, stepBlock, null);
            }
        }
    }

    private void spiralStairs(Vec3 c, int radius, int height, FillSource block, BlockRef stepBlock) {
        double angle = 0;
        for (int y = 0; y < height; y++) {
            angle += 0.6;
            int x = c.x() + (int) Math.round(Math.cos(angle) * radius);
            int z = c.z() + (int) Math.round(Math.sin(angle) * radius);
            place(x, c.y() + y, z, resolve(block, new Vec3(x, c.y() + y, z), null), null);
            if (stepBlock != null) {
                place(x, c.y() + y + 1, z, stepBlock, null);
            }
        }
    }

    private void columns(List<Vec3> positions, int height, int thickness, FillSource block, BlockRef capital,
                         BlockRef base) {
        for (Vec3 p : positions) {
            for (int h = 0; h < height; h++) {
                for (int dx = 0; dx < thickness; dx++) {
                    for (int dz = 0; dz < thickness; dz++) {
                        int x = p.x() + dx;
                        int z = p.z() + dz;
                        int y = p.y() + h;
                        place(x, y, z, resolve(block, new Vec3(x, y, z), null), null);
                    }
                }
            }
            if (base != null) {
                for (int dx = 0; dx < thickness; dx++) {
                    for (int dz = 0; dz < thickness; dz++) {
                        place(p.x() + dx, p.y(), p.z() + dz, base, null);
                    }
                }
            }
            if (capital != null && height > 1) {
                for (int dx = 0; dx < thickness; dx++) {
                    for (int dz = 0; dz < thickness; dz++) {
                        place(p.x() + dx, p.y() + height - 1, p.z() + dz, capital, null);
                    }
                }
            }
        }
    }

    // ------------------------------------------------------------------ roofs

    private void roof(RoofSpec spec, Bounds region, FillSource block, BlockRef trim) {
        if (region == null) {
            return;
        }
        String type = spec == null || spec.type() == null ? "gable" : spec.type();
        double pitch = spec == null ? 1.5 : spec.pitchOr(1.5);
        switch (type) {
            case "flat" -> flatRoof(region, block);
            case "shed" -> shedRoof(region, pitch, block);
            case "hip" -> hipRoof(region, pitch, block, trim);
            case "mansard" -> mansardRoof(region, pitch, block, trim);
            case "pyramid" -> pyramidRoof(region, pitch, block, trim);
            case "dome" -> domeRoof(region, block, trim);
            default -> gableRoof(region, pitch,
                    spec == null ? "x" : spec.ridgeAxisOr("x"), block, trim);
        }
    }

    private void flatRoof(Bounds r, FillSource block) {
        forEach(new Bounds(new Vec3(r.min().x(), r.max().y(), r.min().z()), r.max()),
                (x, y, z) -> place(x, y, z, resolve(block, new Vec3(x, y, z), r), null));
    }

    private void shedRoof(Bounds r, double pitch, FillSource block) {
        int span = r.size().z();
        forEach(r, (x, y, z) -> {
            int want = r.min().y() + (int) Math.round(((z - r.min().z()) / (double) Math.max(1, span)) * (pitch));
            if (y == Math.min(r.max().y(), want)) {
                place(x, y, z, resolve(block, new Vec3(x, y, z), r), null);
            }
        });
    }

    private void gableRoof(Bounds r, double pitch, String ridgeAxis, FillSource block, BlockRef trim) {
        boolean alongZ = "z".equals(ridgeAxis);
        forEach(r, (x, y, z) -> {
            int dist = alongZ ? Math.min(z - r.min().z(), r.max().z() - z)
                    : Math.min(x - r.min().x(), r.max().x() - x);
            int want = r.min().y() + (int) Math.round(dist * pitch);
            if (y == Math.min(r.max().y(), want)) {
                boolean ridge = alongZ ? (x == r.min().x() + r.size().x() / 2 || x == r.min().x() + (r.size().x() - 1) / 2)
                        : (z == r.min().z() + r.size().z() / 2 || z == r.min().z() + (r.size().z() - 1) / 2);
                place(x, y, z, ridge && trim != null ? trim : resolve(block, new Vec3(x, y, z), r), null);
            }
        });
    }

    private void hipRoof(Bounds r, double pitch, FillSource block, BlockRef trim) {
        int cx = r.min().x() + r.size().x() / 2;
        int cz = r.min().z() + r.size().z() / 2;
        forEach(r, (x, y, z) -> {
            int dist = Math.min(Math.min(x - r.min().x(), r.max().x() - x),
                    Math.min(z - r.min().z(), r.max().z() - z));
            int want = r.min().y() + (int) Math.round(dist * pitch);
            if (y == Math.min(r.max().y(), want)) {
                boolean ridge = Math.abs(x - cx) <= 0 || Math.abs(z - cz) <= 0;
                place(x, y, z, ridge && trim != null ? trim : resolve(block, new Vec3(x, y, z), r), null);
            }
        });
    }

    private void mansardRoof(Bounds r, double pitch, FillSource block, BlockRef trim) {
        forEach(r, (x, y, z) -> {
            int dist = Math.min(Math.min(x - r.min().x(), r.max().x() - x),
                    Math.min(z - r.min().z(), r.max().z() - z));
            double localPitch = dist * 2 < r.size().x() ? pitch * 1.6 : pitch * 0.5;
            int want = r.min().y() + (int) Math.round(dist * localPitch);
            if (y == Math.min(r.max().y(), want)) {
                place(x, y, z, resolve(block, new Vec3(x, y, z), r), null);
            }
        });
    }

    private void pyramidRoof(Bounds r, double pitch, FillSource block, BlockRef trim) {
        int cx = r.min().x() + r.size().x() / 2;
        int cz = r.min().z() + r.size().z() / 2;
        forEach(r, (x, y, z) -> {
            int dist = Math.min(Math.min(Math.abs(x - cx), Math.abs(z - cz)),
                    Math.min(r.size().x() / 2, r.size().z() / 2));
            int want = r.min().y() + (int) Math.round(dist * pitch);
            if (y == Math.min(r.max().y(), want)) {
                place(x, y, z, x == cx && z == cz && trim != null ? trim
                        : resolve(block, new Vec3(x, y, z), r), null);
            }
        });
    }

    private void domeRoof(Bounds r, FillSource block, BlockRef trim) {
        int cx = r.min().x() + r.size().x() / 2;
        int cz = r.min().z() + r.size().z() / 2;
        int radius = Math.min(r.size().x(), r.size().z()) / 2;
        int height = r.size().y() - 1;
        for (int y = 0; y <= height; y++) {
            double t = (double) y / Math.max(1, height);
            int rr = (int) Math.round(radius * Math.sqrt(Math.max(0, 1 - t * t)));
            final int yy = r.min().y() + y;
            iterateDisc(new Vec3(cx, yy, cz), rr, "y",
                    (x, y2, z) -> place(x, y2, z, resolve(block, new Vec3(x, y2, z), r), null));
        }
        if (trim != null) {
            place(cx, r.max().y(), cz, trim, null);
        }
    }

    // ------------------------------------------------------------------ palette ops

    private void replace(Selector selector, FillSource with, Bounds region) {
        Selector eff = selector == null ? Selector.empty() : selector;
        Bounds scope = region != null ? region : eff.region();
        if (scope == null) {
            warnings.add("replace skipped: no region and no selector region");
            return;
        }
        forEach(scope, (x, y, z) -> {
            if (SelectorMatcher.matches(eff, new Pos(x, y, z), buffer, world, palette)) {
                place(x, y, z, resolve(with, new Vec3(x, y, z), scope), null);
            }
        });
    }

    private void gradient(Bounds r, List<String> keys, String axis, Selector replace) {
        if (keys == null || keys.isEmpty()) {
            return;
        }
        boolean vertical = "y".equals(axis) || axis == null;
        boolean alongX = "x".equals(axis);
        forEach(r, (x, y, z) -> {
            int v = vertical ? y : (alongX ? x : z);
            int min = vertical ? r.min().y() : (alongX ? r.min().x() : r.min().z());
            int max = vertical ? r.max().y() : (alongX ? r.max().x() : r.max().z());
            double t = max <= min ? 0 : (double) (v - min) / (max - min);
            int idx = clampIndex((int) Math.floor(t * keys.size()), keys.size());
            place(x, y, z, resolveKey(keys.get(idx)), replace);
        });
    }

    private void noise(Bounds r, List<String> keys, Double scale, Integer seed, Selector replace) {
        if (keys == null || keys.isEmpty()) {
            return;
        }
        double s = scale == null ? 12 : Math.max(1, scale);
        long sd = options.seed() + (seed == null ? 0 : seed);
        forEach(r, (x, y, z) -> {
            double n = DeterministicRandom.valueNoise3D(x, y, z, s, sd);
            int idx = clampIndex((int) (n * keys.size()), keys.size());
            place(x, y, z, resolveKey(keys.get(idx)), replace);
        });
    }

    private void weighted(Bounds r, List<Palette.Entry> entries, Integer seed, Selector replace) {
        if (entries == null || entries.isEmpty()) {
            return;
        }
        long sd = options.seed() + (seed == null ? 0 : seed);
        forEach(r, (x, y, z) -> {
            int idx = weightedPick(entries, DeterministicRandom.hash(x, y, z, sd));
            Palette.Entry e = entries.get(idx);
            place(x, y, z, new BlockRef(e.block(), e.stateOrEmpty().isEmpty() ? null : e.stateOrEmpty()), replace);
        });
    }

    // ------------------------------------------------------------------ combinators

    private void repeat(List<BuildOp> ops, int count, Vec3 step) {
        for (int i = 0; i < count; i++) {
            Vec3 d = step.mul(i);
            for (BuildOp child : ops) {
                expand(offset(child, d));
            }
        }
    }

    private void mirror(List<BuildOp> ops, String axis, Vec3 origin, boolean copy) {
        for (BuildOp child : ops) {
            expand(child);
            if (copy) {
                expand(reflect(child, axis, origin));
            }
        }
    }

    private void rotate(List<BuildOp> ops, int degrees, Vec3 origin) {
        for (BuildOp child : ops) {
            expand(rotateOp(child, degrees, origin));
        }
    }

    private BuildOp offset(BuildOp op, Vec3 d) {
        return com.victus.builder.compiler.OpMapper.map(op, new com.victus.builder.compiler.Mapper()
                .inner(new com.victus.builder.compiler.Frame(0, "none", d)));
    }

    private BuildOp reflect(BuildOp op, String axis, Vec3 origin) {
        Vec3 o = origin == null ? Vec3.ZERO : origin;
        Vec3 delta = switch (axis == null ? "none" : axis) {
            case "x" -> new Vec3(2 * o.x(), 0, 0);
            case "z" -> new Vec3(0, 0, 2 * o.z());
            default -> Vec3.ZERO;
        };
        return com.victus.builder.compiler.OpMapper.map(op, new com.victus.builder.compiler.Mapper()
                .inner(new com.victus.builder.compiler.Frame(0, axis, delta)));
    }

    private BuildOp rotateOp(BuildOp op, int degrees, Vec3 origin) {
        Vec3 o = origin == null ? Vec3.ZERO : origin;
        Vec3 offset = o.subtract(o.rotateY(degrees));
        return com.victus.builder.compiler.OpMapper.map(op, new com.victus.builder.compiler.Mapper()
                .inner(new com.victus.builder.compiler.Frame(degrees, "none", offset)));
    }

    // ------------------------------------------------------------------ extras

    private void stamp(BuildOp.Stamp o) {
        // Named stamps are resolved by the plugin's stamp registry before expansion; unknown names
        // fall back to a single marker block so nothing is silently lost.
        warnings.add("stamp '" + o.name() + "' was not pre-resolved; placing a marker block");
        place(o.at().x(), o.at().y(), o.at().z(), new BlockRef("minecraft:stone"), null);
    }

    private void sign(BuildOp.Sign o) {
        BlockRef ref = o.block() == null ? new BlockRef("minecraft:oak_sign") : o.block();
        place(o.at().x(), o.at().y(), o.at().z(), ref, null);
        if (o.lines() != null && !o.lines().isEmpty()) {
            signs.put(new Pos(o.at().x(), o.at().y(), o.at().z()), List.copyOf(o.lines()));
        }
    }

    private void container(BuildOp.Container o) {
        String id = "minecraft:" + (o.kind() == null ? "chest" : o.kind());
        place(o.at().x(), o.at().y(), o.at().z(), new BlockRef(id), null);
        containers.put(new Pos(o.at().x(), o.at().y(), o.at().z()), o.kind() == null ? "chest" : o.kind());
    }

    private void light(Bounds r, int spacing, BlockRef block) {
        BlockRef ref = block == null ? new BlockRef("minecraft:lantern") : block;
        int y = r.min().y();
        for (int x = r.min().x(); x <= r.max().x(); x += Math.max(1, spacing)) {
            for (int z = r.min().z(); z <= r.max().z(); z += Math.max(1, spacing)) {
                place(x, y, z, ref, null);
                lights.put(new Pos(x, y, z), ref);
                if (r.size().y() > 4) {
                    int cy = r.max().y();
                    place(x, cy, z, ref, null);
                    lights.put(new Pos(x, cy, z), ref);
                }
            }
        }
    }

    private void terraform(Bounds r, String mode, Integer target, List<BlockRef> layers) {
        String m = mode == null ? "blend" : mode;
        int t = target == null ? r.min().y() : target;
        String surface = layers == null || layers.isEmpty() ? "minecraft:grass_block" : layers.get(0).block();
        String sub = layers != null && layers.size() > 1 ? layers.get(1).block() : "minecraft:dirt";
        forEach(r, (x, y, z) -> {
            int surfaceY = world.surfaceY(x, z, r.max().y());
            switch (m) {
                case "flatten" -> {
                    if (y > t) {
                        place(x, y, z, new BlockRef("minecraft:air"), null);
                    } else if (y == t) {
                        place(x, y, z, new BlockRef(surface), null);
                    } else if (y == t - 1 || y == t - 2) {
                        place(x, y, z, new BlockRef(sub), null);
                    }
                }
                case "raise", "lower" -> {
                    int delta = m.equals("raise") ? Math.abs(t) : -Math.abs(t);
                    if (y == surfaceY + delta) {
                        place(x, y, z, new BlockRef(surface), null);
                    }
                }
                case "carve" -> {
                    if (y > t && world.isSolid(x, y, z)) {
                        place(x, y, z, new BlockRef("minecraft:air"), null);
                    }
                }
                case "fill" -> place(x, y, z, new BlockRef(y == r.max().y() ? surface : sub), null);
                case "vegetate" -> {
                    if (y == surfaceY + 1 && DeterministicRandom.hash(x, y, z, options.seed()) < 0.05) {
                        place(x, y, z, new BlockRef("minecraft:short_grass"), null);
                    }
                }
                default -> { // blend: soften the join by exposing surface material in a thin shell
                    if (Math.abs(y - surfaceY) <= 1 && world.isSolid(x, y, z)) {
                        place(x, y, z, new BlockRef(y >= surfaceY ? surface : sub), null);
                    }
                }
            }
        });
    }

    private void erase(Bounds region, Selector selector) {
        Selector eff = selector == null ? Selector.empty() : selector;
        Bounds scope = region != null ? region : eff.region();
        if (scope == null) {
            return;
        }
        forEach(scope, (x, y, z) -> {
            if (SelectorMatcher.matches(eff, new Pos(x, y, z), buffer, world, palette)) {
                place(x, y, z, new BlockRef("minecraft:air"), null);
            }
        });
    }

    // ------------------------------------------------------------------ iteration helpers

    private interface Cell {
        void at(int x, int y, int z);
    }

    private void forEach(Bounds r, Cell cell) {
        if (r == null) {
            return;
        }
        for (int y = r.min().y(); y <= r.max().y(); y++) {
            for (int z = r.min().z(); z <= r.max().z(); z++) {
                for (int x = r.min().x(); x <= r.max().x(); x++) {
                    cell.at(x, y, z);
                }
            }
        }
    }

    private void forEachBox(Vec3 min, Vec3 max, Cell cell) {
        forEach(new Bounds(min, max), cell);
    }

    /** Iterate the disc/plane perpendicular to {@code axis} centred at {@code c} with {@code radius}. */
    private void iterateDisc(Vec3 c, int radius, String axis, Cell cell) {
        boolean xAxis = "x".equals(axis);
        boolean zAxis = "z".equals(axis);
        for (int a = -radius; a <= radius; a++) {
            for (int b = -radius; b <= radius; b++) {
                if (a * a + b * b > radius * radius) {
                    continue;
                }
                if (xAxis) {
                    cell.at(c.x(), c.y() + a, c.z() + b);
                } else if (zAxis) {
                    cell.at(c.x() + a, c.y() + b, c.z());
                } else {
                    cell.at(c.x() + a, c.y(), c.z() + b);
                }
            }
        }
    }

    private static double distSq(Vec3 c, int x, int y, int z, String axis) {
        boolean xAxis = "x".equals(axis);
        boolean zAxis = "z".equals(axis);
        if (xAxis) {
            return sq(y - c.y()) + sq(z - c.z());
        }
        if (zAxis) {
            return sq(x - c.x()) + sq(y - c.y());
        }
        return sq(x - c.x()) + sq(z - c.z());
    }

    private static double sq(double v) {
        return v * v;
    }

    private static String colorOrDefault(String color) {
        return color == null || color.isBlank() ? "white" : color;
    }
}
