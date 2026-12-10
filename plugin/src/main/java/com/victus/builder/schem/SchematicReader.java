package com.victus.builder.schem;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Vec3;
import com.victus.builder.nbt.Nbt;
import com.victus.builder.nbt.Tag;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.zip.GZIPInputStream;

/**
 * Reads Sponge schematic files ({@code .schem}, gzip-compressed NBT). Supports the widely deployed
 * format version 2 (flat {@code Palette}/{@code BlockData} keys, used by WorldEdit/FAWE) and,
 * tolerantly, version 3 (palette/data/entities nested under a {@code Blocks} compound).
 */
public final class SchematicReader {

    private SchematicReader() {
    }

    public static Schematic read(Path file) throws IOException {
        try (InputStream in = new BufferedInputStream(Files.newInputStream(file))) {
            return read(in);
        }
    }

    public static Schematic read(InputStream raw) throws IOException {
        Nbt.NamedTag root = Nbt.read(maybeGunzip(raw));
        if (!(root.tag() instanceof Tag.CompoundTag compound)) {
            throw new IOException("schematic root is not a compound tag");
        }
        return fromCompound(compound);
    }

    private static Schematic fromCompound(Tag.CompoundTag c) throws IOException {
        int version = c.getInt("Version", 2);
        Tag.CompoundTag blocks = c.getCompound("Blocks"); // v3 layout

        Tag.CompoundTag paletteTag = blocks != null ? blocks.getCompound("Palette") : c.getCompound("Palette");
        byte[] blockData = blocks != null ? blocks.getByteArray("Data", null) : c.getByteArray("BlockData", null);
        List<Tag> entityList = blocks != null ? blocks.getList("BlockEntities") : c.getList("BlockEntities");

        if (paletteTag == null) {
            throw new IOException("schematic has no Palette");
        }
        if (blockData == null) {
            throw new IOException("schematic has no BlockData");
        }

        int width = dimension(c, "Width");
        int height = dimension(c, "Height");
        int length = dimension(c, "Length");
        if (width <= 0 || height <= 0 || length <= 0) {
            throw new IOException("schematic has non-positive dimensions: "
                    + width + "x" + height + "x" + length);
        }

        List<BlockRef> palette = buildPalette(paletteTag);
        int expected = width * height * length;
        int[] decoded = decodeVarInts(blockData, expected);

        Vec3 offset = readOffset(c);
        List<Tag.CompoundTag> entities = new ArrayList<>();
        if (entityList != null) {
            for (Tag t : entityList) {
                if (t instanceof Tag.CompoundTag ct) {
                    entities.add(ct);
                }
            }
        }
        int dataVersion = c.getInt("DataVersion", 0);
        return new Schematic(width, height, length, offset, palette, decoded, entities, dataVersion);
    }

    private static int dimension(Tag.CompoundTag c, String key) {
        if (c.get(key) instanceof Tag.ShortTag s) {
            return s.value();
        }
        return c.getInt(key, 0);
    }

    private static List<BlockRef> buildPalette(Tag.CompoundTag paletteTag) {
        int maxIndex = -1;
        for (Tag t : paletteTag.value().values()) {
            if (t instanceof Tag.IntTag i) {
                maxIndex = Math.max(maxIndex, i.value());
            }
        }
        List<BlockRef> palette = new ArrayList<>(java.util.Collections.nCopies(maxIndex + 1, new BlockRef("minecraft:air")));
        for (Map.Entry<String, Tag> e : paletteTag.value().entrySet()) {
            if (e.getValue() instanceof Tag.IntTag i && i.value() >= 0 && i.value() < palette.size()) {
                palette.set(i.value(), BlockStateString.parse(e.getKey()));
            }
        }
        return palette;
    }

    private static Vec3 readOffset(Tag.CompoundTag c) {
        int[] off = c.getIntArray("Offset", null);
        if (off != null && off.length == 3) {
            return new Vec3(off[0], off[1], off[2]);
        }
        Tag.CompoundTag meta = c.getCompound("Metadata");
        if (meta != null) {
            return new Vec3(meta.getInt("WEOffsetX", 0), meta.getInt("WEOffsetY", 0), meta.getInt("WEOffsetZ", 0));
        }
        return Vec3.ZERO;
    }

    /** Decode unsigned LEB128 varints from the Sponge {@code BlockData} byte array. */
    static int[] decodeVarInts(byte[] data, int expected) {
        int[] out = new int[expected];
        int index = 0;
        int value = 0;
        int shift = 0;
        for (byte b : data) {
            if (index >= expected) {
                break;
            }
            value |= (b & 0x7F) << shift;
            if ((b & 0x80) == 0) {
                out[index++] = value;
                value = 0;
                shift = 0;
            } else {
                shift += 7;
                if (shift > 28) {
                    // Corrupt / oversized; reset to stay in bounds rather than overflow.
                    shift = 0;
                    value = 0;
                }
            }
        }
        return out;
    }

    private static InputStream maybeGunzip(InputStream raw) throws IOException {
        BufferedInputStream buffered = raw instanceof BufferedInputStream b ? b : new BufferedInputStream(raw);
        buffered.mark(2);
        int b0 = buffered.read();
        int b1 = buffered.read();
        buffered.reset();
        boolean gzip = b0 == 0x1F && b1 == 0x8B;
        return gzip ? new GZIPInputStream(buffered) : buffered;
    }
}
