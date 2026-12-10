package com.victus.builder.exec;

import com.victus.builder.dsl.BlockRef;

/**
 * A deduplicated set of block writes in absolute world coordinates. Last write to a position wins,
 * but the first-inserted order is retained (LinkedHashMap) so iteration is stable and bottom-up
 * sorting is cheap when the placer wants it.
 *
 * <p>Paper-free on purpose: the {@code OpExpander} fills this and the Paper-side placer drains it.</p>
 */
public final class VoxelBuffer {

    private final java.util.LinkedHashMap<Pos, BlockRef> blocks = new java.util.LinkedHashMap<>();

    /** Place a block; overwrites an earlier placement at the same position. */
    public void put(int x, int y, int z, BlockRef block) {
        blocks.put(new Pos(x, y, z), block);
    }

    public void put(Pos pos, BlockRef block) {
        blocks.put(pos, block);
    }

    /** Remove any placement at this position (used by {@code erase}). */
    public void erase(int x, int y, int z) {
        blocks.remove(new Pos(x, y, z));
    }

    public BlockRef get(int x, int y, int z) {
        return blocks.get(new Pos(x, y, z));
    }

    public boolean contains(int x, int y, int z) {
        return blocks.containsKey(new Pos(x, y, z));
    }

    public int size() {
        return blocks.size();
    }

    public boolean isEmpty() {
        return blocks.isEmpty();
    }

    /** Deterministic, bottom-up view: sorted by y, then z, then x. */
    public java.util.List<java.util.Map.Entry<Pos, BlockRef>> orderedEntries() {
        java.util.List<java.util.Map.Entry<Pos, BlockRef>> list = new java.util.ArrayList<>(blocks.entrySet());
        list.sort(java.util.Comparator
                .comparingInt((java.util.Map.Entry<Pos, BlockRef> e) -> e.getKey().y())
                .thenComparingInt(e -> e.getKey().z())
                .thenComparingInt(e -> e.getKey().x()));
        return list;
    }

    public java.util.Map<Pos, BlockRef> asMap() {
        return java.util.Collections.unmodifiableMap(blocks);
    }

    /** Approximate resident size in bytes (key + ref + boxing), for the memory cap. */
    public long estimatedBytes() {
        return blocks.size() * 120L;
    }
}
