package com.victus.builder.scan;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.Vec3;

import java.util.ArrayList;
import java.util.List;

/**
 * Detects coarse semantic features in a palette-indexed grid: floor, roof, the four perimeter walls,
 * window/door openings in a facade, pillars, a mirror symmetry axis, and missing interior lighting.
 *
 * <p>These are heuristics built from cheap per-layer coverage counts and boundary-plane scans — good
 * enough to give the Editor a vocabulary ("the roof", "the north wall", "the windows") and the
 * Critic real things to check, without pretending to be a full geometric parser.</p>
 */
final class FeatureDetector {

    private static final String[] FACES = {"north", "south", "west", "east"};

    private FeatureDetector() {
    }

    static List<RegionScan.Feature> detect(
            Grid g,
            List<RegionScan.ScanPaletteEntry> palette,
            int[] coverage,
            int minY,
            int maxY) {
        List<RegionScan.Feature> out = new ArrayList<>();
        if (maxY < 0 || minY > maxY) {
            return out;
        }
        int sx = g.sx();
        int sz = g.sz();
        long area = (long) sx * sz;

        Integer floorY = null;
        for (int y = minY; y <= maxY; y++) {
            if (coverage[y] * 2 >= area) {
                floorY = y;
                break;
            }
        }
        int frameMinY = floorY != null ? floorY : minY;
        boolean vertical = maxY - frameMinY >= 2;

        if (floorY != null) {
            out.add(new RegionScan.Feature("floor", "floor", null,
                    box(0, floorY, 0, sx - 1, floorY, sz - 1), null, null));
        }

        // Roof: highest broad layer above the floor.
        Integer roofY = null;
        if (vertical) {
            for (int y = maxY; y > frameMinY; y--) {
                if (coverage[y] * 2 >= area) {
                    roofY = y;
                    break;
                }
            }
            if (roofY != null) {
                out.add(new RegionScan.Feature("roof", "roof", null,
                        box(0, roofY, 0, sx - 1, roofY, sz - 1),
                        maxY - roofY + 1, null));
            }
        }

        if (vertical) {
            for (String face : FACES) {
                wallFeature(g, face, frameMinY, roofY == null ? maxY : roofY, out);
                openingFeatures(g, face, frameMinY, roofY == null ? maxY : roofY, out);
            }
            pillarFeature(g, frameMinY, maxY, out);
        }

        symmetryFeature(g, frameMinY, maxY, out);
        lightingFeature(g, palette, coverage, floorY, roofY, area, out);

        return out;
    }

    // ------------------------------------------------------------------ walls / openings

    private static void wallFeature(Grid g, String face, int yMin, int yMax, List<RegionScan.Feature> out) {
        if (yMax - yMin < 2) {
            return;
        }
        int along = alongLength(g, face);
        int total = along * (yMax - yMin + 1);
        int solid = 0;
        for (int y = yMin; y <= yMax; y++) {
            for (int a = 0; a < along; a++) {
                if (g.solid(faceX(g, face, a), y, faceZ(g, face, a))) {
                    solid++;
                }
            }
        }
        if (total > 0 && solid * 10 >= total * 4) {
            out.add(new RegionScan.Feature("wall", "wall_" + face, face,
                    faceBounds(g, face, yMin, yMax), yMax - yMin + 1, null));
        }
    }

    private static void openingFeatures(Grid g, String face, int yMin, int yMax, List<RegionScan.Feature> out) {
        if (yMax - yMin < 3) {
            return;
        }
        int along = alongLength(g, face);
        int windows = 0;
        int doors = 0;
        for (int a = 0; a < along; a++) {
            int x = faceX(g, face, a);
            int z = faceZ(g, face, a);
            // A window is an air cell in the facade with solid above and below on the same plane.
            for (int y = yMin + 2; y <= yMax - 1; y++) {
                if (!g.solid(x, y, z) && g.solid(x, y - 1, z) && g.solid(x, y + 1, z)) {
                    windows++;
                }
            }
            // A door is a ground-level opening: two stacked air cells directly above the floor row.
            for (int y = yMin + 1; y <= yMax - 1; y++) {
                if (!g.solid(x, y, z) && !g.solid(x, y + 1, z) && g.solid(x, y - 1, z)) {
                    doors++;
                    break;
                }
            }
        }
        if (windows > 0) {
            out.add(new RegionScan.Feature("windows", "windows_" + face, face,
                    faceBounds(g, face, yMin + 1, yMax - 1), null, windows + " opening(s)"));
        }
        if (doors > 0) {
            out.add(new RegionScan.Feature("door", "door_" + face, face,
                    faceBounds(g, face, yMin, yMin + 1), 2, doors + " ground opening(s)"));
        }
    }

    // ------------------------------------------------------------------ pillars

    private static void pillarFeature(Grid g, int yMin, int yMax, List<RegionScan.Feature> out) {
        int height = yMax - yMin + 1;
        if (height < 4) {
            return;
        }
        int required = (int) Math.ceil(height * 0.75);
        int pillars = 0;
        Bounds box = null;
        for (int x = 1; x < g.sx() - 1; x++) {
            for (int z = 1; z < g.sz() - 1; z++) {
                int run = 0;
                for (int y = yMin; y <= yMax; y++) {
                    if (g.solid(x, y, z)) {
                        run++;
                    }
                }
                if (run >= required) {
                    pillars++;
                    Bounds cell = new Bounds(new Vec3(x, yMin, z), new Vec3(x, yMax, z));
                    box = box == null ? cell : box.include(cell);
                }
            }
        }
        if (pillars >= 4 && box != null) {
            out.add(new RegionScan.Feature("pillars", "pillars", null, box, height, pillars + " column(s)"));
        }
    }

    // ------------------------------------------------------------------ symmetry

    private static void symmetryFeature(Grid g, int yMin, int yMax, List<RegionScan.Feature> out) {
        double xScore = mirrorScore(g, yMin, yMax, true);
        double zScore = mirrorScore(g, yMin, yMax, false);
        if (xScore >= 0.9 || zScore >= 0.9) {
            boolean onX = xScore >= zScore;
            out.add(new RegionScan.Feature("symmetry", "symmetry_" + (onX ? "x" : "z"), null,
                    box(0, yMin, 0, g.sx() - 1, yMax, g.sz() - 1), null,
                    String.format("mirror %.2f", onX ? xScore : zScore)));
        }
    }

    private static double mirrorScore(Grid g, int yMin, int yMax, boolean acrossX) {
        int sx = g.sx();
        int sz = g.sz();
        long total = 0;
        long match = 0;
        for (int y = yMin; y <= yMax; y++) {
            for (int z = 0; z < sz; z++) {
                for (int x = 0; x < sx; x++) {
                    int mx = acrossX ? sx - 1 - x : x;
                    int mz = acrossX ? z : sz - 1 - z;
                    total++;
                    if (g.solid(x, y, z) == g.solid(mx, y, mz)) {
                        match++;
                    }
                }
            }
        }
        return total == 0 ? 0 : (double) match / total;
    }

    // ------------------------------------------------------------------ lighting

    private static void lightingFeature(
            Grid g,
            List<RegionScan.ScanPaletteEntry> palette,
            int[] coverage,
            Integer floorY,
            Integer roofY,
            long area,
            List<RegionScan.Feature> out) {
        if (floorY == null || roofY == null || roofY - floorY < 2) {
            return;
        }
        boolean hasLight = palette.stream().anyMatch(e -> RegionScanner.isLightSource(e.block()));
        if (hasLight) {
            return;
        }
        long interiorAir = 0;
        for (int y = floorY + 1; y < roofY; y++) {
            for (int z = 1; z < g.sz() - 1; z++) {
                for (int x = 1; x < g.sx() - 1; x++) {
                    if (!g.solid(x, y, z)) {
                        interiorAir++;
                    }
                }
            }
        }
        if (interiorAir > area / 4) {
            out.add(new RegionScan.Feature("missing_lighting", "missing_lighting", null,
                    box(0, floorY + 1, 0, g.sx() - 1, roofY - 1, g.sz() - 1), null,
                    interiorAir + " unlit interior cell(s)"));
        }
    }

    // ------------------------------------------------------------------ helpers

    private static int alongLength(Grid g, String face) {
        return (face.equals("north") || face.equals("south")) ? g.sx() : g.sz();
    }

    private static int faceX(Grid g, String face, int along) {
        return switch (face) {
            case "west" -> 0;
            case "east" -> g.sx() - 1;
            case "north", "south" -> along;
            default -> along;
        };
    }

    private static int faceZ(Grid g, String face, int along) {
        return switch (face) {
            case "north" -> 0;
            case "south" -> g.sz() - 1;
            case "west", "east" -> along;
            default -> along;
        };
    }

    private static Bounds faceBounds(Grid g, String face, int yMin, int yMax) {
        return switch (face) {
            case "north" -> box(0, yMin, 0, g.sx() - 1, yMax, 0);
            case "south" -> box(0, yMin, g.sz() - 1, g.sx() - 1, yMax, g.sz() - 1);
            case "west" -> box(0, yMin, 0, 0, yMax, g.sz() - 1);
            default -> box(g.sx() - 1, yMin, 0, g.sx() - 1, yMax, g.sz() - 1);
        };
    }

    private static Bounds box(int x0, int y0, int z0, int x1, int y1, int z1) {
        return Bounds.of(new Vec3(x0, y0, z0), new Vec3(x1, y1, z1));
    }
}
