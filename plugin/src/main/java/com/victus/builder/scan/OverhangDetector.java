package com.victus.builder.scan;

import com.victus.builder.dsl.Vec3;

import java.util.ArrayList;
import java.util.List;

/**
 * Finds unsupported ("floating") blocks: a solid cell that has air above <em>and</em> below it
 * <em>and</em> no solid neighbour on any of its four sides. Those are the blocks that visibly hang in
 * mid-air with nothing around them — the real sign of a build with a hole in it.
 *
 * <p>It deliberately does <b>not</b> flag the interior cells of a flat ceiling or a bridge deck:
 * those have solid neighbours to the side and read as part of the structure, not as orphans.
 * Paper-free; operates purely on the palette-indexed {@link Grid}.</p>
 */
final class OverhangDetector {

    private OverhangDetector() {
    }

    static List<Vec3> detect(Grid g) {
        List<Vec3> out = new ArrayList<>();
        for (int y = 1; y < g.sy() - 1; y++) {
            for (int z = 0; z < g.sz(); z++) {
                for (int x = 0; x < g.sx(); x++) {
                    if (!g.solid(x, y, z)) {
                        continue;
                    }
                    // Must be fully enclosed in air vertically and isolated laterally.
                    if (g.solid(x, y - 1, z) || g.solid(x, y + 1, z)) {
                        continue;
                    }
                    if (g.solid(x - 1, y, z) || g.solid(x + 1, y, z)
                            || g.solid(x, y, z - 1) || g.solid(x, y, z + 1)) {
                        continue;
                    }
                    out.add(new Vec3(x, y, z));
                }
            }
        }
        return out;
    }
}
