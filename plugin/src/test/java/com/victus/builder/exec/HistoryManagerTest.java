package com.victus.builder.exec;

import com.victus.builder.dsl.BlockRef;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class HistoryManagerTest {

    private static UndoSnapshot snap(String id, long ts, int n) {
        var entries = new java.util.ArrayList<UndoSnapshot.Entry>();
        for (int i = 0; i < n; i++) {
            entries.add(new UndoSnapshot.Entry(new Pos(i, 0, 0),
                    new BlockRef("minecraft:stone"), new BlockRef("minecraft:air")));
        }
        return new UndoSnapshot(id, "job " + id, ts, entries);
    }

    @Test
    void pushThenUndoThenRedo() {
        HistoryManager h = new HistoryManager(null);
        h.push(snap("a", System.currentTimeMillis(), 3));
        assertTrue(h.canUndo());
        assertFalse(h.canRedo());

        var undone = h.undo().orElseThrow();
        assertEquals("a", undone.jobId());
        assertEquals(3, undone.undoEntries().size());
        assertFalse(h.canUndo());
        assertTrue(h.canRedo());

        var redone = h.redo().orElseThrow();
        assertEquals("a", redone.jobId());
        assertTrue(h.canUndo());
        assertFalse(h.canRedo());
    }

    @Test
    void newPushClearsRedo() {
        HistoryManager h = new HistoryManager(null);
        h.push(snap("a", System.currentTimeMillis(), 1));
        h.push(snap("b", System.currentTimeMillis(), 1));
        h.undo();
        assertTrue(h.canRedo());
        assertEquals(1, h.undoDepth());
        // a new action branches history: the redoable "b" is discarded
        h.push(snap("c", System.currentTimeMillis(), 1));
        assertFalse(h.canRedo());
        assertEquals(2, h.undoDepth());
        assertEquals("c", h.undo().orElseThrow().jobId());
        assertEquals("a", h.undo().orElseThrow().jobId());
    }

    @Test
    void evictsByJobCount() {
        HistoryManager h = new HistoryManager(new HistoryManager.Retention(2, 0, 0));
        h.push(snap("a", System.currentTimeMillis(), 1));
        h.push(snap("b", System.currentTimeMillis(), 1));
        h.push(snap("c", System.currentTimeMillis(), 1));
        assertEquals(2, h.undoDepth());
        // oldest (a) evicted; next undo returns c
        assertEquals("c", h.undo().orElseThrow().jobId());
        assertEquals("b", h.undo().orElseThrow().jobId());
        assertFalse(h.canUndo());
    }

    @Test
    void evictsByBytes() {
        // each snapshot of 100 entries is ~ 64 + 100*96 = 9664 bytes; keep at most ~ 20k
        HistoryManager h = new HistoryManager(new HistoryManager.Retention(0, 0, 20_000));
        h.push(snap("a", System.currentTimeMillis(), 100));
        h.push(snap("b", System.currentTimeMillis(), 100));
        h.push(snap("c", System.currentTimeMillis(), 100));
        assertTrue(h.estimatedBytes() <= 20_000);
        assertTrue(h.undoDepth() >= 2);
    }

    @Test
    void evictsByAge() {
        long old = System.currentTimeMillis() - 10_000;
        HistoryManager h = new HistoryManager(new HistoryManager.Retention(0, 1_000, 0));
        h.push(snap("old", old, 1));
        h.push(snap("new", System.currentTimeMillis(), 1));
        assertEquals(1, h.undoDepth());
        assertEquals("new", h.history().get(0).jobId());
    }

    @Test
    void clearEmptiesEverything() {
        HistoryManager h = new HistoryManager(null);
        h.push(snap("a", System.currentTimeMillis(), 5));
        h.clear();
        assertFalse(h.canUndo());
        assertFalse(h.canRedo());
        assertEquals(0, h.estimatedBytes());
    }

    @Test
    void outOfOrderPanelRequestsLeaveBothStacksUntouched() {
        HistoryManager h = new HistoryManager(null);
        h.push(snap("older", System.currentTimeMillis(), 1));
        h.push(snap("newer", System.currentTimeMillis(), 1));
        assertTrue(h.undo("older").isEmpty());
        assertEquals(2, h.undoDepth());
        assertFalse(h.canRedo());
        assertEquals("newer", h.undo("newer").orElseThrow().jobId());
        assertTrue(h.redo("older").isEmpty());
        assertEquals(1, h.redoDepth());
        assertEquals("newer", h.redo("newer").orElseThrow().jobId());
    }
}
