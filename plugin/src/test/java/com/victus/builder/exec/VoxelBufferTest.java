package com.victus.builder.exec;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class VoxelBufferTest {

    @Test
    void lastWriteWins() {
        VoxelBuffer b = new VoxelBuffer();
        b.put(1, 2, 3, new com.victus.builder.dsl.BlockRef("a"));
        b.put(1, 2, 3, new com.victus.builder.dsl.BlockRef("b"));
        assertEquals(1, b.size());
        assertEquals("b", b.get(1, 2, 3).block());
    }

    @Test
    void eraseRemoves() {
        VoxelBuffer b = new VoxelBuffer();
        b.put(1, 2, 3, new com.victus.builder.dsl.BlockRef("a"));
        b.erase(1, 2, 3);
        assertTrue(b.isEmpty());
    }

    @Test
    void orderedEntriesAreBottomUp() {
        VoxelBuffer b = new VoxelBuffer();
        b.put(0, 5, 0, new com.victus.builder.dsl.BlockRef("a"));
        b.put(0, 1, 0, new com.victus.builder.dsl.BlockRef("a"));
        b.put(0, 3, 0, new com.victus.builder.dsl.BlockRef("a"));
        var order = b.orderedEntries();
        assertEquals(1, order.get(0).getKey().y());
        assertEquals(3, order.get(1).getKey().y());
        assertEquals(5, order.get(2).getKey().y());
    }

    @Test
    void packedKeysDistinguishCoordinates() {
        assertFalse(new Pos(1, 2, 3).packed() == new Pos(-1, 2, 3).packed());
        assertEquals(new Pos(1, 2, 3).packed(), new Pos(1, 2, 3).packed());
    }
}
