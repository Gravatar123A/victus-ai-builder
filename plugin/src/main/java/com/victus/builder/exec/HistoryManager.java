package com.victus.builder.exec;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Optional;

/**
 * Bounded undo/redo stack of {@link UndoSnapshot}s. Pure bookkeeping and retention: it never touches
 * a world itself, so it is fully unit-testable and can run on any thread. The Paper-side service
 * drains {@link #undo()} / {@link #redo()} and applies the returned entries.
 *
 * <p>Retention is enforced three ways at once (whichever trips first): maximum number of retained
 * jobs, maximum age, and maximum estimated bytes. Eviction removes the oldest jobs first. A new
 * {@code push} clears the redo stack, as is conventional for linear history.</p>
 */
public final class HistoryManager {

    /** Retention limits. Use {@code <= 0} on any field to disable that particular limit. */
    public record Retention(int maxJobs, long maxAgeMillis, long maxBytes) {

        public static Retention defaults() {
            return new Retention(25, 7L * 24 * 60 * 60 * 1000, 2L * 1024 * 1024 * 1024);
        }
    }

    private final Retention retention;
    private final Deque<UndoSnapshot> undo = new ArrayDeque<>();
    private final Deque<UndoSnapshot> redo = new ArrayDeque<>();
    private long bytes;

    public HistoryManager(Retention retention) {
        this.retention = retention == null ? Retention.defaults() : retention;
    }

    /** Record a completed job. Clears the redo stack and evicts over-limit history. */
    public void push(UndoSnapshot snapshot) {
        if (snapshot == null) {
            return;
        }
        clearRedo();
        undo.push(snapshot);
        bytes += snapshot.estimatedBytes();
        evict();
    }

    /**
     * Pop the most recent job for undo. The returned snapshot's entries carry the {@code before}
     * states; the caller writes them and this snapshot becomes redoable.
     */
    public Optional<UndoSnapshot> undo() {
        UndoSnapshot s = undo.poll();
        if (s == null) {
            return Optional.empty();
        }
        redo.push(s);
        return Optional.of(s);
    }

    /** Pop the most recently undone job for redo. The caller writes the {@code after} states. */
    public Optional<UndoSnapshot> redo() {
        UndoSnapshot s = redo.poll();
        if (s == null) {
            return Optional.empty();
        }
        undo.push(s);
        return Optional.of(s);
    }

    /** Refuse an out-of-order panel request rather than silently changing a different job. */
    public Optional<UndoSnapshot> undo(String jobId) {
        if (undo.peek() == null || !undo.peek().jobId().equals(jobId)) {
            return Optional.empty();
        }
        return undo();
    }

    public Optional<UndoSnapshot> redo(String jobId) {
        if (redo.peek() == null || !redo.peek().jobId().equals(jobId)) {
            return Optional.empty();
        }
        return redo();
    }

    public boolean canUndo() {
        return !undo.isEmpty();
    }

    public boolean canRedo() {
        return !redo.isEmpty();
    }

    public int undoDepth() {
        return undo.size();
    }

    public int redoDepth() {
        return redo.size();
    }

    public long estimatedBytes() {
        return bytes;
    }

    /** Newest-first view of the undoable jobs (metadata only, for the history timeline UI). */
    public List<UndoSnapshot> history() {
        return new ArrayList<>(undo);
    }

    public void clear() {
        undo.clear();
        clearRedo();
        bytes = 0;
    }

    /** Drop the oldest jobs until every retention limit is satisfied. */
    private void evict() {
        long now = System.currentTimeMillis();
        while (!undo.isEmpty()) {
            UndoSnapshot oldest = undo.peekLast();
            boolean tooMany = retention.maxJobs() > 0 && undo.size() > retention.maxJobs();
            boolean tooBig = retention.maxBytes() > 0 && bytes > retention.maxBytes();
            boolean tooOld = retention.maxAgeMillis() > 0 && now - oldest.timestamp() > retention.maxAgeMillis();
            if (tooMany || tooBig || tooOld) {
                undo.pollLast();
                bytes -= oldest.estimatedBytes();
                if (bytes < 0) {
                    bytes = 0;
                }
            } else {
                break;
            }
        }
    }

    private void clearRedo() {
        redo.clear();
    }
}
