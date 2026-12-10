package com.victus.builder.schem;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Vec3;
import com.victus.builder.nbt.Tag;

import java.util.List;

/**
 * A parsed Sponge schematic. Dimensions are in blocks; {@code blocks} holds one palette index per
 * cell in {@code (y*length + z)*width + x} order (the Sponge layout). Palette entries are
 * {@link BlockRef}s so block states survive the round-trip.
 */
public record Schematic(
        int width,
        int height,
        int length,
        Vec3 offset,
        List<BlockRef> palette,
        int[] blocks,
        List<Tag.CompoundTag> blockEntities,
        int dataVersion) {

    public Schematic {
        palette = palette == null ? List.of() : List.copyOf(palette);
        blockEntities = blockEntities == null ? List.of() : List.copyOf(blockEntities);
        offset = offset == null ? Vec3.ZERO : offset;
    }

    public int volume() {
        return Math.max(0, width) * Math.max(0, height) * Math.max(0, length);
    }

    /** Sponge cell index for a corner-relative coordinate. */
    public int index(int x, int y, int z) {
        return (y * length + z) * width + x;
    }

    public boolean inBounds(int x, int y, int z) {
        return x >= 0 && y >= 0 && z >= 0 && x < width && y < height && z < length;
    }

    /** The block at a corner-relative coordinate, or {@code null} if out of range. */
    public BlockRef at(int x, int y, int z) {
        if (!inBounds(x, y, z) || blocks == null) {
            return null;
        }
        int idx = index(x, y, z);
        if (idx < 0 || idx >= blocks.length) {
            return null;
        }
        int p = blocks[idx];
        return p >= 0 && p < palette.size() ? palette.get(p) : null;
    }
}
