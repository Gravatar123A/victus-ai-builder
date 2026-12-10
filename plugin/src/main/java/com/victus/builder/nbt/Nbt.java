package com.victus.builder.nbt;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Streaming reader/writer for the vanilla NBT binary format (big-endian, Java {@code DataInput}
 * compatible), used by Sponge {@code .schem} files. Text is standard UTF-8, which matches what the
 * vanilla client/server writes for ASCII keys.
 */
public final class Nbt {

    private Nbt() {
    }

    /** A named root tag. */
    public record NamedTag(String name, Tag tag) { }

    // ------------------------------------------------------------------ read

    public static NamedTag read(InputStream in) throws IOException {
        DataInputStream din = new DataInputStream(new BufferedInputStream(in));
        int type = din.readUnsignedByte();
        if (type == 0) {
            throw new IOException("empty NBT stream (root tag is End)");
        }
        String name = readName(din);
        Tag tag = readPayload(din, type);
        return new NamedTag(name, tag);
    }

    private static Tag readPayload(DataInputStream in, int type) throws IOException {
        return switch (type) {
            case 1 -> new Tag.ByteTag(in.readByte());
            case 2 -> new Tag.ShortTag(in.readShort());
            case 3 -> new Tag.IntTag(in.readInt());
            case 4 -> new Tag.LongTag(in.readLong());
            case 5 -> new Tag.FloatTag(in.readFloat());
            case 6 -> new Tag.DoubleTag(in.readDouble());
            case 7 -> new Tag.ByteArrayTag(readByteArray(in));
            case 8 -> new Tag.StringTag(readUtf(in));
            case 9 -> readList(in);
            case 10 -> readCompound(in);
            case 11 -> new Tag.IntArrayTag(readIntArray(in));
            case 12 -> new Tag.LongArrayTag(readLongArray(in));
            default -> throw new IOException("unknown NBT tag type " + type);
        };
    }

    private static Tag.ListTag readList(DataInputStream in) throws IOException {
        int elementType = in.readUnsignedByte();
        int size = in.readInt();
        if (size < 0) {
            throw new IOException("negative NBT list size " + size);
        }
        List<Tag> items = new ArrayList<>(Math.min(size, 4096));
        for (int i = 0; i < size; i++) {
            items.add(readPayload(in, elementType));
        }
        return new Tag.ListTag(items);
    }

    private static Tag.CompoundTag readCompound(DataInputStream in) throws IOException {
        Map<String, Tag> map = Tag.ordered();
        while (true) {
            int type = in.readUnsignedByte();
            if (type == 0) {
                break;
            }
            String name = readName(in);
            map.put(name, readPayload(in, type));
        }
        return new Tag.CompoundTag(map);
    }

    private static String readName(DataInputStream in) throws IOException {
        return readUtf(in);
    }

    private static String readUtf(DataInputStream in) throws IOException {
        int len = in.readUnsignedShort();
        byte[] bytes = new byte[len];
        in.readFully(bytes);
        return new String(bytes, StandardCharsets.UTF_8);
    }

    private static byte[] readByteArray(DataInputStream in) throws IOException {
        int len = in.readInt();
        if (len < 0) {
            throw new IOException("negative NBT byte-array size " + len);
        }
        byte[] arr = new byte[len];
        in.readFully(arr);
        return arr;
    }

    private static int[] readIntArray(DataInputStream in) throws IOException {
        int len = in.readInt();
        if (len < 0) {
            throw new IOException("negative NBT int-array size " + len);
        }
        int[] arr = new int[len];
        for (int i = 0; i < len; i++) {
            arr[i] = in.readInt();
        }
        return arr;
    }

    private static long[] readLongArray(DataInputStream in) throws IOException {
        int len = in.readInt();
        if (len < 0) {
            throw new IOException("negative NBT long-array size " + len);
        }
        long[] arr = new long[len];
        for (int i = 0; i < len; i++) {
            arr[i] = in.readLong();
        }
        return arr;
    }

    // ------------------------------------------------------------------ write

    public static void write(OutputStream out, String rootName, Tag tag) throws IOException {
        DataOutputStream dout = new DataOutputStream(new BufferedOutputStream(out));
        dout.writeByte(tag.id());
        writeUtf(dout, rootName);
        writePayload(dout, tag);
        dout.flush();
    }

    private static void writePayload(DataOutputStream out, Tag tag) throws IOException {
        switch (tag) {
            case Tag.ByteTag t -> out.writeByte(t.value());
            case Tag.ShortTag t -> out.writeShort(t.value());
            case Tag.IntTag t -> out.writeInt(t.value());
            case Tag.LongTag t -> out.writeLong(t.value());
            case Tag.FloatTag t -> out.writeFloat(t.value());
            case Tag.DoubleTag t -> out.writeDouble(t.value());
            case Tag.ByteArrayTag t -> {
                out.writeInt(t.value().length);
                out.write(t.value());
            }
            case Tag.StringTag t -> writeUtf(out, t.value());
            case Tag.ListTag t -> {
                out.writeByte(Tag.elementType(t.value()));
                out.writeInt(t.value().size());
                for (Tag item : t.value()) {
                    writePayload(out, item);
                }
            }
            case Tag.CompoundTag t -> {
                for (Map.Entry<String, Tag> e : t.value().entrySet()) {
                    out.writeByte(e.getValue().id());
                    writeUtf(out, e.getKey());
                    writePayload(out, e.getValue());
                }
                out.writeByte(0);
            }
            case Tag.IntArrayTag t -> {
                out.writeInt(t.value().length);
                for (int v : t.value()) {
                    out.writeInt(v);
                }
            }
            case Tag.LongArrayTag t -> {
                out.writeInt(t.value().length);
                for (long v : t.value()) {
                    out.writeLong(v);
                }
            }
        }
    }

    private static void writeUtf(DataOutputStream out, String s) throws IOException {
        byte[] bytes = s.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > 65535) {
            throw new IOException("NBT string too long: " + bytes.length);
        }
        out.writeShort(bytes.length);
        out.write(bytes);
    }
}
