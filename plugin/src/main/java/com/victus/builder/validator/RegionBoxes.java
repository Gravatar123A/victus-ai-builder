package com.victus.builder.validator;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.Vec3;

import java.util.ArrayList;
import java.util.List;

/**
 * Parses and stores the built-in protected boxes used when no external protection provider
 * (WorldGuard / claims) is installed. Kept Paper-free so both the plugin and the gateway can use it,
 * and so the parsing is unit-testable without a server.
 *
 * <p>Spec format: {@code world:minX,minY,minZ:maxX,maxY,maxZ}, e.g.
 * {@code world:0,60,0:100,80,100}. Corners may be given in any order. Invalid specs are skipped.</p>
 */
public final class RegionBoxes {

    private RegionBoxes() {
    }

    /** One inclusive protected box scoped to a world name. */
    public record Box(String world, int minX, int minY, int minZ, int maxX, int maxY, int maxZ) {

        public Bounds bounds() {
            return new Bounds(new Vec3(minX, minY, minZ), new Vec3(maxX, maxY, maxZ));
        }

        /** True when this box is in {@code worldName} and overlaps {@code box}. */
        public boolean intersects(String worldName, Bounds box) {
            if (worldName == null || world == null || !world.equalsIgnoreCase(worldName)) {
                return false;
            }
            return bounds().intersects(box);
        }

        /**
         * Parse a single spec. Throws {@link IllegalArgumentException} on malformed input so callers
         * can choose to skip or fail loudly.
         */
        public static Box parse(String spec) {
            if (spec == null) {
                throw new IllegalArgumentException("null spec");
            }
            String[] parts = spec.trim().split(":");
            if (parts.length != 3) {
                throw new IllegalArgumentException("expected world:min:max, got '" + spec + "'");
            }
            String world = parts[0].trim();
            if (world.isEmpty()) {
                throw new IllegalArgumentException("empty world in '" + spec + "'");
            }
            int[] min = parseTriplet(parts[1]);
            int[] max = parseTriplet(parts[2]);
            return new Box(world,
                    Math.min(min[0], max[0]), Math.min(min[1], max[1]), Math.min(min[2], max[2]),
                    Math.max(min[0], max[0]), Math.max(min[1], max[1]), Math.max(min[2], max[2]));
        }

        private static int[] parseTriplet(String s) {
            String[] xs = s.trim().split(",");
            if (xs.length != 3) {
                throw new IllegalArgumentException("expected x,y,z, got '" + s + "'");
            }
            int[] out = new int[3];
            for (int i = 0; i < 3; i++) {
                out[i] = Integer.parseInt(xs[i].trim());
            }
            return out;
        }
    }

    /** Parse every spec, skipping (and not failing on) malformed ones. */
    public static List<Box> parseAll(List<String> specs) {
        List<Box> out = new ArrayList<>();
        if (specs == null) {
            return out;
        }
        for (String spec : specs) {
            try {
                out.add(Box.parse(spec));
            } catch (IllegalArgumentException ignored) {
                // A malformed admin entry must not take the whole build down; it is simply ignored.
            }
        }
        return out;
    }

    /** True when the box overlaps any protected box in {@code worldName}. */
    public static boolean anyIntersects(List<Box> boxes, String worldName, Bounds box) {
        if (boxes == null || box == null) {
            return false;
        }
        for (Box b : boxes) {
            if (b.intersects(worldName, box)) {
                return true;
            }
        }
        return false;
    }
}
