package com.victus.builder.exec;

import com.victus.builder.dsl.BlockRef;

import java.util.HashMap;
import java.util.Map;

/** In-memory {@link WorldView} for tests: air by default, a settable map of solid blocks. */
public final class FakeWorld implements WorldView {

    private final Map<Pos, String> blocks = new HashMap<>();
    private final Map<Pos, Map<String, Object>> states = new HashMap<>();
    private int minY = -64;
    private int maxY = 320;

    public FakeWorld set(int x, int y, int z, String id) {
        blocks.put(new Pos(x, y, z), id);
        return this;
    }

    public FakeWorld setState(int x, int y, int z, String key, Object value) {
        states.computeIfAbsent(new Pos(x, y, z), k -> new HashMap<>()).put(key, value);
        return this;
    }

    /** Fill a flat ground plane of stone at y=0. */
    public FakeWorld withGround(int radius) {
        for (int x = -radius; x <= radius; x++) {
            for (int z = -radius; z <= radius; z++) {
                set(x, 0, z, "minecraft:stone");
            }
        }
        return this;
    }

    public FakeWorld range(int minY, int maxY) {
        this.minY = minY;
        this.maxY = maxY;
        return this;
    }

    @Override
    public boolean isLoaded(int x, int z) {
        return true;
    }

    @Override
    public String blockIdAt(int x, int y, int z) {
        if (y < minY || y > maxY) {
            return null;
        }
        return blocks.getOrDefault(new Pos(x, y, z), "minecraft:air");
    }

    @Override
    public BlockRef refAt(int x, int y, int z) {
        String id = blockIdAt(x, y, z);
        if (id == null) {
            return null;
        }
        Map<String, Object> st = states.get(new Pos(x, y, z));
        return new BlockRef(id, st == null ? null : st);
    }

    @Override
    public int minY() {
        return minY;
    }

    @Override
    public int maxY() {
        return maxY;
    }
}
