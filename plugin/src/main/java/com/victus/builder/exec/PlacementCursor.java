package com.victus.builder.exec;

import java.util.List;
import java.util.Map;

/**
 * A resumable cursor over the ordered block writes of a single job. The Paper-side placer calls
 * {@link #nextBatch(int)} once per server tick with a tick budget; the returned slice is applied to
 * the world and, if the server restarts mid-job, {@link #seek(int)} fast-forwards to the last
 * checkpoint so the job continues instead of restarting.
 *
 * <p>Paper-free and deterministic: the entry list comes from {@link VoxelBuffer#orderedEntries()},
 * whose order is stable across runs, so a checkpoint index always addresses the same blocks.</p>
 */
public final class PlacementCursor {

    private final List<Map.Entry<Pos, com.victus.builder.dsl.BlockRef>> entries;
    private int index;

    public PlacementCursor(List<Map.Entry<Pos, com.victus.builder.dsl.BlockRef>> entries) {
        this.entries = entries == null ? List.of() : entries;
    }

    public int total() {
        return entries.size();
    }

    public int applied() {
        return index;
    }

    public int remaining() {
        return entries.size() - index;
    }

    public boolean done() {
        return index >= entries.size();
    }

    /** Up to {@code budget} writes, advancing the cursor. A non-positive budget drains nothing. */
    public List<Map.Entry<Pos, com.victus.builder.dsl.BlockRef>> nextBatch(int budget) {
        if (budget <= 0 || done()) {
            return List.of();
        }
        int end = Math.min(entries.size(), index + budget);
        List<Map.Entry<Pos, com.victus.builder.dsl.BlockRef>> slice = entries.subList(index, end);
        index = end;
        return List.copyOf(slice);
    }

    /** Fast-forward the cursor (e.g. after loading a journal checkpoint). Clamped to bounds. */
    public void seek(int applied) {
        index = Math.max(0, Math.min(entries.size(), applied));
    }

    /** 0..1 completion, for progress bars. */
    public double progress() {
        return entries.isEmpty() ? 1.0 : (double) index / entries.size();
    }
}
