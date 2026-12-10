package com.victus.builder.schem;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.Vec3;
import com.victus.builder.exec.Pos;
import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SchematicBridgeTest {

    @Test
    void blocksToSchematicAndBack() {
        Map<Pos, BlockRef> blocks = new LinkedHashMap<>();
        blocks.put(new Pos(10, 64, 20), new BlockRef("minecraft:stone"));
        blocks.put(new Pos(11, 64, 20), BlockStateString.parse("minecraft:oak_stairs[facing=east]"));
        blocks.put(new Pos(10, 65, 20), new BlockRef("minecraft:stone"));

        Schematic s = SchematicBridge.fromBlocks(blocks, 3465);
        assertEquals(new Vec3(10, 64, 20), s.offset());
        assertEquals(2, s.width());
        assertEquals(2, s.height());
        assertEquals(1, s.length());
        assertEquals("minecraft:stone", s.at(0, 0, 0).block());
        assertEquals("minecraft:oak_stairs", s.at(1, 0, 0).block());

        List<BuildOp> ops = SchematicBridge.toOps(s, s.offset());
        assertEquals(3, ops.size(), "air cells are skipped");
        assertTrue(ops.stream().allMatch(o -> o instanceof BuildOp.Set));
    }

    @Test
    void opsAreInAbsoluteCoordinates() {
        Map<Pos, BlockRef> blocks = new LinkedHashMap<>();
        blocks.put(new Pos(100, 70, -50), new BlockRef("minecraft:stone"));
        Schematic s = SchematicBridge.fromBlocks(blocks, 0);
        List<BuildOp> ops = SchematicBridge.toOps(s, s.offset());
        assertEquals(1, ops.size());
        BuildOp.Set set = (BuildOp.Set) ops.get(0);
        assertEquals(new Vec3(100, 70, -50), set.at());
    }

    @Test
    void emptyBlocksProducesOneAirCell() {
        Schematic s = SchematicBridge.fromBlocks(Map.of(), 0);
        assertEquals(1, s.volume());
        assertEquals("minecraft:air", s.at(0, 0, 0).block());
        assertTrue(SchematicBridge.toOps(s, Vec3.ZERO).isEmpty());
    }
}
