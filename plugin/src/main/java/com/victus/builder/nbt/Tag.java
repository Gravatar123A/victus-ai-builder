package com.victus.builder.nbt;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Minimal, dependency-free NBT tag model — just enough to read and write Minecraft/Sponge
 * {@code .schem} files without shading a whole NBT library into the plugin jar.
 *
 * <p>Tag ids follow the vanilla NBT specification (End=0 .. LongArray=12).</p>
 */
public sealed interface Tag {

    int id();

    record ByteTag(byte value) implements Tag {
        public int id() {
            return 1;
        }
    }

    record ShortTag(short value) implements Tag {
        public int id() {
            return 2;
        }
    }

    record IntTag(int value) implements Tag {
        public int id() {
            return 3;
        }
    }

    record LongTag(long value) implements Tag {
        public int id() {
            return 4;
        }
    }

    record FloatTag(float value) implements Tag {
        public int id() {
            return 5;
        }
    }

    record DoubleTag(double value) implements Tag {
        public int id() {
            return 6;
        }
    }

    record ByteArrayTag(byte[] value) implements Tag {
        public int id() {
            return 7;
        }
    }

    record StringTag(String value) implements Tag {
        public int id() {
            return 8;
        }
    }

    record ListTag(List<Tag> value) implements Tag {
        public int id() {
            return 9;
        }
    }

    record CompoundTag(Map<String, Tag> value) implements Tag {
        public int id() {
            return 10;
        }

        /** A fresh, mutable compound. */
        public static CompoundTag of() {
            return new CompoundTag(new LinkedHashMap<>());
        }

        /** Fluent put, returning this compound. */
        public CompoundTag with(String key, Tag tag) {
            value.put(key, tag);
            return this;
        }

        public Tag get(String key) {
            return value.get(key);
        }

        public int getInt(String key, int fallback) {
            return value.get(key) instanceof IntTag t ? t.value() : fallback;
        }

        public short getShort(String key, short fallback) {
            return value.get(key) instanceof ShortTag t ? t.value() : fallback;
        }

        public int[] getIntArray(String key, int[] fallback) {
            return value.get(key) instanceof IntArrayTag t ? t.value() : fallback;
        }

        public byte[] getByteArray(String key, byte[] fallback) {
            return value.get(key) instanceof ByteArrayTag t ? t.value() : fallback;
        }

        public String getString(String key, String fallback) {
            return value.get(key) instanceof StringTag t ? t.value() : fallback;
        }

        public CompoundTag getCompound(String key) {
            return value.get(key) instanceof CompoundTag t ? t : null;
        }

        public List<Tag> getList(String key) {
            return value.get(key) instanceof ListTag t ? t.value() : null;
        }
    }

    record IntArrayTag(int[] value) implements Tag {
        public int id() {
            return 11;
        }
    }

    record LongArrayTag(long[] value) implements Tag {
        public int id() {
            return 12;
        }
    }

    /** Convenience factory for a compound's ordered entries. */
    static Map<String, Tag> ordered() {
        return new LinkedHashMap<>();
    }

    /** Infer the element type id of a list for serialization (End/0 when empty). */
    static int elementType(List<Tag> list) {
        for (Tag t : list) {
            if (t != null) {
                return t.id();
            }
        }
        return 0;
    }

    static ListTag list(List<Tag> tags) {
        return new ListTag(new ArrayList<>(tags));
    }
}
