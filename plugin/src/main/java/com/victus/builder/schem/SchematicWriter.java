package com.victus.builder.schem;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.nbt.Nbt;
import com.victus.builder.nbt.Tag;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.GZIPOutputStream;

/**
 * Writes Sponge schematic version&nbsp;2 files ({@code .schem}) — the format WorldEdit and FAWE
 * both read. The palette is deduplicated and the block array is varint-encoded, matching the spec.
 */
public final class SchematicWriter {

    private SchematicWriter() {
    }

    public static void write(Path file, Schematic schematic) throws IOException {
        if (file.getParent() != null) {
            Files.createDirectories(file.getParent());
        }
        try (OutputStream out = Files.newOutputStream(file)) {
            write(out, schematic);
        }
    }

    public static void write(OutputStream raw, Schematic schematic) throws IOException {
        Tag.CompoundTag root = toCompound(schematic);
        try (GZIPOutputStream gz = new GZIPOutputStream(raw)) {
            Nbt.write(gz, "Schematic", root);
        }
    }

    /** Serialize without gzip compression (used by tests). */
    public static byte[] toBytes(Schematic schematic) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        // Write the raw NBT directly, no gzip, so callers can inspect it.
        Nbt.write(bos, "Schematic", toCompound(schematic));
        return bos.toByteArray();
    }

    private static Tag.CompoundTag toCompound(Schematic s) throws IOException {
        Map<String, Tag> paletteMap = new LinkedHashMap<>();
        List<BlockRef> palette = new ArrayList<>();
        int[] remap = new int[s.palette().size()];
        // Deduplicate by formatted block-state string; air is always index 0.
        BlockRef air = new BlockRef("minecraft:air");
        paletteMap.put(BlockStateString.format(air), new Tag.IntTag(0));
        palette.add(air);
        for (int i = 0; i < s.palette().size(); i++) {
            BlockRef ref = s.palette().get(i);
            String key = BlockStateString.format(ref);
            Tag existing = paletteMap.get(key);
            if (existing instanceof Tag.IntTag it) {
                remap[i] = it.value();
            } else {
                int id = palette.size();
                paletteMap.put(key, new Tag.IntTag(id));
                palette.add(ref);
                remap[i] = id;
            }
        }

        int volume = s.volume();
        int[] indices = new int[volume];
        for (int i = 0; i < volume; i++) {
            int p = i < s.blocks().length ? s.blocks()[i] : 0;
            indices[i] = (p >= 0 && p < remap.length) ? remap[p] : 0;
        }
        byte[] blockData = encodeVarInts(indices);

        Tag.CompoundTag paletteTag = new Tag.CompoundTag(paletteMap);
        Tag.ListTag entities = new Tag.ListTag(new ArrayList<>(s.blockEntities()));

        Tag.CompoundTag metadata = Tag.CompoundTag.of()
                .with("WEOffsetX", new Tag.IntTag(s.offset().x()))
                .with("WEOffsetY", new Tag.IntTag(s.offset().y()))
                .with("WEOffsetZ", new Tag.IntTag(s.offset().z()));

        return Tag.CompoundTag.of()
                .with("Version", new Tag.IntTag(2))
                .with("DataVersion", new Tag.IntTag(s.dataVersion()))
                .with("Width", new Tag.ShortTag((short) s.width()))
                .with("Height", new Tag.ShortTag((short) s.height()))
                .with("Length", new Tag.ShortTag((short) s.length()))
                .with("Offset", new Tag.IntArrayTag(new int[]{s.offset().x(), s.offset().y(), s.offset().z()}))
                .with("Metadata", metadata)
                .with("PaletteMax", new Tag.IntTag(palette.size()))
                .with("Palette", paletteTag)
                .with("BlockData", new Tag.ByteArrayTag(blockData))
                .with("BlockEntities", entities);
    }

    /** Unsigned LEB128 varint encoding used by the Sponge block array. */
    static byte[] encodeVarInts(int[] values) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(values.length + values.length / 4);
        for (int v : values) {
            int value = v & 0x7FFFFFFF;
            while ((value & ~0x7F) != 0) {
                out.write((value & 0x7F) | 0x80);
                value >>>= 7;
            }
            out.write(value & 0x7F);
        }
        return out.toByteArray();
    }
}
