package com.victus.builder.exec;

import com.victus.builder.dsl.BlockRef;

import java.util.List;

/**
 * An invertible record of a single job's writes: for every position touched, the block that was
 * there {@code before} the job and the block the job put there ({@code after}). Undo replays the
 * {@code before} states, redo replays the {@code after} states.
 *
 * <p>Deliberately Paper-free: the {@link HistoryManager} stores snapshots and hands the entry list
 * back, and the Paper-side undo service performs the actual world writes.</p>
 */
public record UndoSnapshot(String jobId, String label, long timestamp, List<Entry> entries) {

    public UndoSnapshot {
        entries = entries == null ? List.of() : List.copyOf(entries);
    }

    /** One position's previous and new state. Either may be {@code null} to mean "air"/absent. */
    public record Entry(Pos pos, BlockRef before, BlockRef after) { }

    public int size() {
        return entries.size();
    }

    /** Approximate resident size in bytes for the retention budget. */
    public long estimatedBytes() {
        return 64L + entries.size() * 96L;
    }

    /** The list to write to undo this snapshot (the pre-image). */
    public List<Entry> undoEntries() {
        return entries;
    }
}
