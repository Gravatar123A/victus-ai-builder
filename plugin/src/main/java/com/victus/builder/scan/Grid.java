package com.victus.builder.scan;

/**
 * A dense palette-indexed voxel grid in relative coordinates. Index 0 is air (see
 * {@link RegionScanner}); every other value indexes {@link RegionScan#palette()}.
 */
final class Grid {

    private final int sx;
    private final int sy;
    private final int sz;
    private final int[] cells;

    Grid(int sx, int sy, int sz) {
        this.sx = sx;
        this.sy = sy;
        this.sz = sz;
        this.cells = new int[sx * sy * sz];
    }

    int sx() {
        return sx;
    }

    int sy() {
        return sy;
    }

    int sz() {
        return sz;
    }

    boolean inBounds(int x, int y, int z) {
        return x >= 0 && x < sx && y >= 0 && y < sy && z >= 0 && z < sz;
    }

    int index(int x, int y, int z) {
        return (y * sz + z) * sx + x;
    }

    int at(int x, int y, int z) {
        return inBounds(x, y, z) ? cells[index(x, y, z)] : 0;
    }

    void set(int x, int y, int z, int value) {
        if (inBounds(x, y, z)) {
            cells[index(x, y, z)] = value;
        }
    }

    /** Non-air (palette index != 0) test. */
    boolean solid(int x, int y, int z) {
        return at(x, y, z) != 0;
    }
}
