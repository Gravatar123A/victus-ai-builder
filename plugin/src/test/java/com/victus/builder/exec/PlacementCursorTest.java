package com.victus.builder.exec;

import com.victus.builder.dsl.BlockRef;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PlacementCursorTest {

    private static List<Map.Entry<Pos, BlockRef>> entries(int n) {
        VoxelBuffer b = new VoxelBuffer();
        for (int i = 0; i < n; i++) {
            b.put(i, 0, 0, new BlockRef("minecraft:stone"));
        }
        return b.orderedEntries();
    }

    @Test
    void drainsInBatches() {
        PlacementCursor c = new PlacementCursor(entries(10));
        assertEquals(10, c.total());
        assertEquals(4, c.nextBatch(4).size());
        assertEquals(6, c.remaining());
        assertEquals(4, c.applied());
        assertEquals(4, c.nextBatch(4).size());
        assertEquals(2, c.nextBatch(4).size());
        assertTrue(c.done());
        assertEquals(0, c.nextBatch(4).size());
    }

    @Test
    void seekFastForwards() {
        PlacementCursor c = new PlacementCursor(entries(10));
        c.seek(7);
        assertEquals(7, c.applied());
        assertEquals(3, c.remaining());
        assertEquals(3, c.nextBatch(100).size());
        assertTrue(c.done());
    }

    @Test
    void seekClampsToBounds() {
        PlacementCursor c = new PlacementCursor(entries(5));
        c.seek(-5);
        assertEquals(0, c.applied());
        c.seek(999);
        assertTrue(c.done());
        assertEquals(1.0, c.progress());
    }

    @Test
    void emptyIsImmediatelyDone() {
        PlacementCursor c = new PlacementCursor(new ArrayList<>());
        assertTrue(c.done());
        assertEquals(1.0, c.progress());
        assertFalse(c.nextBatch(10).iterator().hasNext());
    }
}
