package com.victus.builder.nbt;

import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;

class NbtTest {

    @Test
    void roundTripsAllTagTypes() throws IOException {
        Tag.CompoundTag root = Tag.CompoundTag.of()
                .with("byte", new Tag.ByteTag((byte) 7))
                .with("short", new Tag.ShortTag((short) 300))
                .with("int", new Tag.IntTag(42))
                .with("long", new Tag.LongTag(9_000_000_000L))
                .with("float", new Tag.FloatTag(1.5f))
                .with("double", new Tag.DoubleTag(2.25))
                .with("string", new Tag.StringTag("hello"))
                .with("bytes", new Tag.ByteArrayTag(new byte[]{1, 2, 3}))
                .with("ints", new Tag.IntArrayTag(new int[]{10, 20}))
                .with("longs", new Tag.LongArrayTag(new long[]{5L, 6L}))
                .with("list", Tag.list(List.of(new Tag.IntTag(1), new Tag.IntTag(2))))
                .with("nested", Tag.CompoundTag.of().with("inner", new Tag.StringTag("x")));

        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        Nbt.write(bos, "root", root);

        Nbt.NamedTag read = Nbt.read(new ByteArrayInputStream(bos.toByteArray()));
        assertEquals("root", read.name());
        Tag.CompoundTag c = assertInstanceOf(Tag.CompoundTag.class, read.tag());

        assertEquals(7, ((Tag.ByteTag) c.get("byte")).value());
        assertEquals(300, ((Tag.ShortTag) c.get("short")).value());
        assertEquals(42, ((Tag.IntTag) c.get("int")).value());
        assertEquals(9_000_000_000L, ((Tag.LongTag) c.get("long")).value());
        assertEquals(1.5f, ((Tag.FloatTag) c.get("float")).value(), 0.0001);
        assertEquals(2.25, ((Tag.DoubleTag) c.get("double")).value(), 0.0001);
        assertEquals("hello", ((Tag.StringTag) c.get("string")).value());
        assertArrayEquals(new byte[]{1, 2, 3}, ((Tag.ByteArrayTag) c.get("bytes")).value());
        assertArrayEquals(new int[]{10, 20}, ((Tag.IntArrayTag) c.get("ints")).value());
        assertArrayEquals(new long[]{5L, 6L}, ((Tag.LongArrayTag) c.get("longs")).value());
        assertEquals(2, ((Tag.ListTag) c.get("list")).value().size());
        assertEquals("x", ((Tag.CompoundTag) c.get("nested")).getString("inner", null));
    }

    @Test
    void convenienceGettersUseDefaultWhenMissing() {
        Tag.CompoundTag c = Tag.CompoundTag.of().with("a", new Tag.IntTag(1));
        assertEquals(1, c.getInt("a", -1));
        assertEquals(-1, c.getInt("missing", -1));
        assertEquals("fallback", c.getString("missing", "fallback"));
        assertEquals(null, c.getCompound("missing"));
    }

    @Test
    void emptyListRoundTrips() throws IOException {
        Tag.CompoundTag root = Tag.CompoundTag.of().with("empty", Tag.list(List.of()));
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        Nbt.write(bos, "", root);
        Nbt.NamedTag read = Nbt.read(new ByteArrayInputStream(bos.toByteArray()));
        Tag.CompoundTag c = (Tag.CompoundTag) read.tag();
        assertEquals(0, ((Tag.ListTag) c.get("empty")).value().size());
    }
}
