package com.victus.builder.exec;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.Selector;
import com.victus.builder.dsl.Vec3;

import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Evaluates a {@link Selector} against a single position. Every non-null clause is AND-ed; an
 * empty selector matches everything. Reads prefer in-flight {@link VoxelBuffer} writes over the live
 * world so a plan's own earlier ops are visible to later {@code replace}/{@code erase} ops.
 */
public final class SelectorMatcher {

    private SelectorMatcher() {
    }

    public static boolean matches(Selector s, Pos p, VoxelBuffer buffer, WorldView world, Palette palette) {
        if (s == null || s.isEmpty()) {
            return true;
        }
        BlockRef ref = current(p, buffer, world);
        String id = ref == null ? null : ref.block();

        if (s.paletteKey() != null) {
            String target = paletteBlock(id, palette, s.paletteKey());
            if (target == null || !target.equals(s.paletteKey())) {
                return false;
            }
        }
        if (s.blocks() != null && !s.blocks().isEmpty()) {
            if (id == null || !matchesAnyBlock(id, s.blocks())) {
                return false;
            }
        }
        if (s.tag() != null && !matchesTag(id, s.tag())) {
            return false;
        }
        if (s.region() != null && !inside(s.region(), p)) {
            return false;
        }
        if (s.heightRange() != null && !s.heightRange().contains(p.y())) {
            return false;
        }
        if (s.facing() != null && !s.facing().equals(stateOf(ref, "facing"))) {
            return false;
        }
        if (s.half() != null && !s.half().equals(stateOf(ref, "half"))) {
            return false;
        }
        if (s.matchState() != null && !s.matchState().isEmpty()) {
            for (Map.Entry<String, Object> e : s.matchState().entrySet()) {
                Object actual = ref == null ? null : ref.stateOrEmpty().get(e.getKey());
                if (actual == null || !String.valueOf(actual).equals(String.valueOf(e.getValue()))) {
                    return false;
                }
            }
        }
        if (Boolean.TRUE.equals(s.outerLayer()) || Boolean.TRUE.equals(s.interior())) {
            boolean outer = isOuterLayer(p, buffer, world);
            if (Boolean.TRUE.equals(s.outerLayer()) && !outer) {
                return false;
            }
            if (Boolean.TRUE.equals(s.interior()) && outer) {
                return false;
            }
        }
        return true;
    }

    /** The current block at a position: pending write if any, else the live world. */
    public static BlockRef current(Pos p, VoxelBuffer buffer, WorldView world) {
        BlockRef pending = buffer.get(p.x(), p.y(), p.z());
        if (pending != null) {
            return pending;
        }
        return world.refAt(p.x(), p.y(), p.z());
    }

    private static String stateOf(BlockRef ref, String key) {
        if (ref == null || ref.stateOrEmpty().isEmpty()) {
            return null;
        }
        Object v = ref.stateOrEmpty().get(key);
        return v == null ? null : String.valueOf(v);
    }

    private static boolean inside(Bounds b, Pos p) {
        Vec3 v = new Vec3(p.x(), p.y(), p.z());
        return v.isWithin(b.min(), b.max());
    }

    /** True when at least one horizontal neighbor is passable (so this block is on a face). */
    private static boolean isOuterLayer(Pos p, VoxelBuffer buffer, WorldView world) {
        for (int[] d : new int[][]{{1, 0, 0}, {-1, 0, 0}, {0, 0, 1}, {0, 0, -1}, {0, 1, 0}, {0, -1, 0}}) {
            Pos n = p.offset(d[0], d[1], d[2]);
            BlockRef nb = current(n, buffer, world);
            if (nb == null || isAirLike(nb.block())) {
                return true;
            }
        }
        return false;
    }

    private static boolean isAirLike(String id) {
        return id == null || id.equals("minecraft:air") || id.equals("minecraft:cave_air")
                || id.equals("minecraft:void_air") || id.equals("minecraft:water")
                || id.equals("minecraft:lava");
    }

    private static boolean matchesAnyBlock(String id, List<String> wanted) {
        for (String w : wanted) {
            if (w.startsWith("#")) {
                if (matchesTag(id, w.substring(1))) {
                    return true;
                }
            } else if (w.endsWith("*")) {
                if (id.startsWith(w.substring(0, w.length() - 1))) {
                    return true;
                }
            } else if (w.equals(id)) {
                return true;
            }
        }
        return false;
    }

    /** Very small tag matcher: recognises the vanilla tags the builder emits, otherwise substring. */
    private static boolean matchesTag(String id, String tag) {
        if (id == null) {
            return false;
        }
        String path = tag.contains(":") ? tag.substring(tag.indexOf(':') + 1) : tag;
        String bare = id.contains(":") ? id.substring(id.indexOf(':') + 1) : id;
        switch (path) {
            case "logs":
                return bare.endsWith("_log") || bare.endsWith("_wood") || bare.endsWith("_stem")
                        || bare.endsWith("_hyphae");
            case "planks":
                return bare.endsWith("_planks");
            case "leaves":
                return bare.endsWith("_leaves");
            case "stairs":
                return bare.endsWith("_stairs");
            case "slabs":
                return bare.endsWith("_slab");
            case "walls":
                return bare.endsWith("_wall");
            case "fence_gates":
                return bare.endsWith("_fence_gate");
            case "fences":
                return bare.endsWith("_fence");
            case "wool":
                return bare.endsWith("_wool");
            case "glass":
                return bare.endsWith("_glass") || bare.endsWith("_glass_pane");
            case "stone_bricks":
                return bare.equals("stone_bricks") || bare.endsWith("_stone_bricks");
            case "impermeable":
            case "air":
                return isAirLike(id);
            default:
                return bare.contains(path);
        }
    }

    /** Given a block id and the palette, return the palette key whose block matches, or null. */
    private static String paletteBlock(String id, Palette palette, String wantedKey) {
        if (id == null || palette == null) {
            return null;
        }
        Palette.Entry e = palette.find(wantedKey);
        if (e == null) {
            return null;
        }
        // Normalise: palette blocks have no state; compare the id only.
        return e.block().equals(id) ? wantedKey : null;
    }

    /** Convenience for callers that only have a set of allowed ids. */
    public static Set<String> names(List<String> ids) {
        return ids == null ? Set.of() : Set.copyOf(ids);
    }
}
