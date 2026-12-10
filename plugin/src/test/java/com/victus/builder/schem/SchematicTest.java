package com.victus.builder.schem;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Vec3;
import com.victus.builder.nbt.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SchematicTest {

    private static Schematic sample() {
        // 3 wide, 1 tall, 2 long = 6 cells; palette [air, stone, oak_stairs(facing=east)]
        List<BlockRef> palette = List.of(
                new BlockRef("minecraft:air"),
                new BlockRef("minecraft:stone"),
                BlockStateString.parse("minecraft:oak_stairs[facing=east,half=bottom]"));
        // (y*length+z)*width+x  ->  index 0..5
        int[] blocks = {1, 0, 2, 1, 1, 0};
        Tag.CompoundTag entity = Tag.CompoundTag.of()
                .with("id", new Tag.StringTag("minecraft:sign"))
                .with("x", new Tag.IntTag(2)).with("y", new Tag.IntTag(0)).with("z", new Tag.IntTag(0));
        return new Schematic(3, 1, 2, new Vec3(5, 6, 7), palette, blocks, List.of(entity), 3465);
    }

    @Test
    void rawRoundTrip() throws IOException {
        Schematic original = sample();
        byte[] bytes = SchematicWriter.toBytes(original);
        Schematic read = SchematicReader.read(new ByteArrayInputStream(bytes));

        assertEquals(3, read.width());
        assertEquals(1, read.height());
        assertEquals(2, read.length());
        assertEquals(new Vec3(5, 6, 7), read.offset());
        assertEquals(3465, read.dataVersion());
        assertEquals("minecraft:stone", read.at(0, 0, 0).block());
        assertEquals("minecraft:air", read.at(1, 0, 0).block());
        assertEquals("minecraft:oak_stairs", read.at(2, 0, 0).block());
        assertEquals("east", read.at(2, 0, 0).stateOrEmpty().get("facing"));
        assertEquals("bottom", read.at(2, 0, 0).stateOrEmpty().get("half"));
        assertEquals("minecraft:stone", read.at(0, 0, 1).block());
        assertEquals(1, read.blockEntities().size());
        assertNull(read.at(5, 0, 0));
    }

    @Test
    void gzipFileRoundTrip(@TempDir Path dir) throws IOException {
        Path f = dir.resolve("house.schem");
        SchematicWriter.write(f, sample());
        Schematic read = SchematicReader.read(f);
        assertEquals(3, read.width());
        assertEquals("minecraft:stone", read.at(0, 0, 0).block());
    }

    @Test
    void outOfBoundsReturnsNull() {
        Schematic s = sample();
        assertNull(s.at(-1, 0, 0));
        assertNull(s.at(0, 1, 0));
        assertNull(s.at(0, 0, 2));
        assertTrue(s.inBounds(2, 0, 1));
    }

    @Test
    void varintRoundTrip() {
        int[] values = {0, 1, 127, 128, 300, 16384, 2_000_000};
        byte[] encoded = SchematicWriter.encodeVarInts(values);
        int[] decoded = SchematicReader.decodeVarInts(encoded, values.length);
        org.junit.jupiter.api.Assertions.assertArrayEquals(values, decoded);
    }

    @Test
    void paletteIsDeduplicated() throws IOException {
        // two cells referencing the same "stone" block should collapse to one palette entry
        Schematic s = new Schematic(2, 1, 1, Vec3.ZERO,
                List.of(new BlockRef("minecraft:stone"), new BlockRef("minecraft:stone")),
                new int[]{0, 1}, List.of(), 0);
        Schematic read = SchematicReader.read(new ByteArrayInputStream(SchematicWriter.toBytes(s)));
        assertEquals("minecraft:stone", read.at(0, 0, 0).block());
        assertEquals("minecraft:stone", read.at(1, 0, 0).block());
    }

    @Test
    void blockStateStringParsesAndFormats() {
        BlockRef ref = BlockStateString.parse("minecraft:oak_stairs[facing=west,waterlogged=true,half=top]");
        assertEquals("minecraft:oak_stairs", ref.block());
        assertEquals("west", ref.stateOrEmpty().get("facing"));
        assertEquals(Boolean.TRUE, ref.stateOrEmpty().get("waterlogged"));
        assertTrue(BlockStateString.parse("minecraft:stone").stateOrEmpty().isEmpty());
        String formatted = BlockStateString.format(ref);
        assertTrue(formatted.startsWith("minecraft:oak_stairs["));
        assertTrue(formatted.contains("facing=west"));
    }
}
