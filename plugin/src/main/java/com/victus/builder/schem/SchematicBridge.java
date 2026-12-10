package com.victus.builder.schem;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.FillSource;
import com.victus.builder.dsl.Vec3;
import com.victus.builder.exec.Pos;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Bridges between the builder's in-memory block sets and Sponge schematics: export a placement
 * result to a {@code .schem}, and import a {@code .schem} back as a stream of DSL {@code set} ops
 * (so an imported schematic flows through the same validator/compiler/executor as AI output).
 */
public final class SchematicBridge {

    private SchematicBridge() {
    }

    /** Build a schematic covering exactly the given blocks (air elsewhere). */
    public static Schematic fromBlocks(Map<Pos, BlockRef> blocks, int dataVersion) {
        if (blocks == null || blocks.isEmpty()) {
            return new Schematic(1, 1, 1, Vec3.ZERO, List.of(new BlockRef("minecraft:air")),
                    new int[]{0}, List.of(), dataVersion);
        }
        int minX = Integer.MAX_VALUE;
        int minY = Integer.MAX_VALUE;
        int minZ = Integer.MAX_VALUE;
        int maxX = Integer.MIN_VALUE;
        int maxY = Integer.MIN_VALUE;
        int maxZ = Integer.MIN_VALUE;
        for (Pos p : blocks.keySet()) {
            minX = Math.min(minX, p.x());
            minY = Math.min(minY, p.y());
            minZ = Math.min(minZ, p.z());
            maxX = Math.max(maxX, p.x());
            maxY = Math.max(maxY, p.y());
            maxZ = Math.max(maxZ, p.z());
        }
        int width = maxX - minX + 1;
        int height = maxY - minY + 1;
        int length = maxZ - minZ + 1;

        Map<String, Integer> paletteIds = new LinkedHashMap<>();
        List<BlockRef> palette = new ArrayList<>();
        paletteIds.put("minecraft:air", 0);
        palette.add(new BlockRef("minecraft:air"));

        int[] out = new int[width * height * length];
        for (Map.Entry<Pos, BlockRef> e : blocks.entrySet()) {
            Pos p = e.getKey();
            BlockRef ref = e.getValue();
            if (ref == null || ref.block() == null || ref.block().equals("minecraft:air")) {
                continue; // default 0
            }
            String key = BlockStateString.format(ref);
            Integer id = paletteIds.get(key);
            if (id == null) {
                id = palette.size();
                paletteIds.put(key, id);
                palette.add(ref);
            }
            int lx = p.x() - minX;
            int ly = p.y() - minY;
            int lz = p.z() - minZ;
            out[(ly * length + lz) * width + lx] = id;
        }
        return new Schematic(width, height, length, new Vec3(minX, minY, minZ), palette, out, List.of(), dataVersion);
    }

    /** Convert a schematic into absolute-origin {@code set} ops, skipping air. */
    public static List<BuildOp> toOps(Schematic s, Vec3 origin) {
        Vec3 o = origin == null ? Vec3.ZERO : origin;
        List<BuildOp> ops = new ArrayList<>();
        for (int y = 0; y < s.height(); y++) {
            for (int z = 0; z < s.length(); z++) {
                for (int x = 0; x < s.width(); x++) {
                    BlockRef ref = s.at(x, y, z);
                    if (ref == null || ref.block() == null || ref.block().equals("minecraft:air")) {
                        continue;
                    }
                    ops.add(new BuildOp.Set(o.add(x, y, z), FillSource.of(ref)));
                }
            }
        }
        return ops;
    }
}
