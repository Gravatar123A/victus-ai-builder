package com.victus.builder.exec;

import com.victus.builder.dsl.BlockRef;

import java.util.Map;

/**
 * Read access to the live world, abstracted so the {@link OpExpander} stays Paper-free and testable.
 * The Paper implementation wraps a loaded {@code World}; tests use an in-memory fake.
 */
public interface WorldView {

    /** Is the chunk containing this column currently loaded? */
    boolean isLoaded(int x, int z);

    /** The namespaced id at this position, or {@code null} if unloaded / out of range. */
    String blockIdAt(int x, int y, int z);

    /** Block id + state at this position, or {@code null} if unloaded. */
    BlockRef refAt(int x, int y, int z);

    int minY();

    int maxY();

    /** Convenience: is this position passable (air, water, lava, plants, snow layer, ...)? */
    default boolean isPassable(int x, int y, int z) {
        String id = blockIdAt(x, y, z);
        if (id == null) {
            return false;
        }
        return id.equals("minecraft:air") || id.equals("minecraft:cave_air") || id.equals("minecraft:void_air")
                || id.equals("minecraft:water") || id.equals("minecraft:lava")
                || id.endsWith("_sapling") || id.equals("minecraft:snow")
                || id.equals("minecraft:short_grass") || id.equals("minecraft:grass")
                || id.equals("minecraft:tall_grass") || id.endsWith("_flower");
    }

    /** Convenience: is this position a solid, buildable surface? */
    default boolean isSolid(int x, int y, int z) {
        String id = blockIdAt(x, y, z);
        return id != null && !isPassable(x, y, z);
    }

    /** Y of the topmost solid block in this column at or below {@code from}, or {@link #minY()}-1. */
    default int surfaceY(int x, int z, int from) {
        for (int y = Math.min(from, maxY()); y >= minY(); y--) {
            if (isSolid(x, y, z)) {
                return y;
            }
        }
        return minY() - 1;
    }

    /** Build an immutable snapshot view of a set of positions (used by tests and undo verification). */
    static WorldView of(Map<Pos, String> blocks, int minY, int maxY) {
        return new WorldView() {
            @Override
            public boolean isLoaded(int x, int z) {
                return true;
            }

            @Override
            public String blockIdAt(int x, int y, int z) {
                return blocks.getOrDefault(new Pos(x, y, z), "minecraft:air");
            }

            @Override
            public BlockRef refAt(int x, int y, int z) {
                return new BlockRef(blockIdAt(x, y, z));
            }

            @Override
            public int minY() {
                return minY;
            }

            @Override
            public int maxY() {
                return maxY;
            }
        };
    }
}
