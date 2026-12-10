package com.victus.builder.exec;

/**
 * An absolute block position. Used as a map key in {@link VoxelBuffer}, so it packs coordinates for
 * cheap hashing. Finite worlds fit in the packed key: x/z are 26-bit signed and y is 12-bit signed.
 */
public record Pos(int x, int y, int z) {

    /** Pack into a single long for use as a dense key (not required for correctness of the map). */
    public long packed() {
        return ((long) (x & 0x3FFFFFF) << 38) | ((long) (z & 0x3FFFFFF) << 12) | (y & 0xFFF);
    }

    public Pos offset(int dx, int dy, int dz) {
        return new Pos(x + dx, y + dy, z + dz);
    }

    @Override
    public String toString() {
        return x + "," + y + "," + z;
    }
}
