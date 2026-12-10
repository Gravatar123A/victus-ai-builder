package com.victus.builder.scan;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.Vec3;
import com.victus.builder.exec.FakeWorld;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Offline tests for the compact region scan: palette indexing, RLE layers, features and overhangs. */
class RegionScannerTest {

    private static Bounds box(int x0, int y0, int z0, int x1, int y1, int z1) {
        return new Bounds(new Vec3(x0, y0, z0), new Vec3(x1, y1, z1));
    }

    private static Set<String> kinds(RegionScan scan) {
        Set<String> out = new HashSet<>();
        for (RegionScan.Feature f : scan.features()) {
            out.add(f.kind());
        }
        return out;
    }

    private static boolean hasFeature(RegionScan scan, String kind, String id) {
        return scan.features().stream().anyMatch(f -> f.kind().equals(kind) && f.id().equals(id));
    }

    /** Expand an RLE layer back into an x-fastest-then-z index array for verification. */
    private static List<Integer> decode(String rle) {
        List<Integer> out = new ArrayList<>();
        for (String run : rle.split(",")) {
            String[] parts = run.split(":");
            int count = Integer.parseInt(parts[0]);
            int value = Integer.parseInt(parts[1]);
            for (int i = 0; i < count; i++) {
                out.add(value);
            }
        }
        return out;
    }

    @Test
    void paletteIsAirFirstThenFoundBlocks() {
        FakeWorld world = new FakeWorld();
        world.set(0, 0, 0, "minecraft:stone");
        world.set(2, 0, 0, "minecraft:oak_planks");
        world.set(1, 0, 2, "minecraft:glass");

        RegionScan scan = RegionScanner.scan(world, box(0, 0, 0, 2, 0, 2), null);

        assertEquals("_air", scan.palette().get(0).key());
        assertEquals("minecraft:air", scan.palette().get(0).block());
        Set<String> blocks = new HashSet<>();
        for (RegionScan.ScanPaletteEntry e : scan.palette()) {
            blocks.add(e.block());
        }
        assertTrue(blocks.contains("minecraft:stone"));
        assertTrue(blocks.contains("minecraft:oak_planks"));
        assertTrue(blocks.contains("minecraft:glass"));
        assertEquals(3, scan.stats().solidBlocks());
        assertNotNull(scan.stats().floorY());
    }

    @Test
    void seedPaletteKeysArePreserved() {
        FakeWorld world = new FakeWorld();
        world.set(1, 0, 1, "minecraft:stone");
        Palette seed = new Palette("house", List.of(
                new Palette.Entry("wall", "minecraft:stone", null, null, null, null)), null);

        RegionScan scan = RegionScanner.scan(world, box(0, 0, 0, 2, 0, 2), seed);

        assertTrue(scan.palette().stream().anyMatch(e -> e.key().equals("wall") && e.block().equals("minecraft:stone")));
        assertEquals("wall", scan.stats().dominantKey());
    }

    @Test
    void layerRleRoundTrips() {
        FakeWorld world = new FakeWorld();
        // Row of stone alternates with air so the run-length encoding actually has runs.
        world.set(0, 0, 0, "minecraft:stone");
        world.set(1, 0, 0, "minecraft:stone");
        world.set(2, 0, 0, "minecraft:stone");

        RegionScan scan = RegionScanner.scan(world, box(0, 0, 0, 2, 0, 2), null);

        RegionScan.Layer layer = scan.layers().stream().filter(l -> l.y() == 0).findFirst().orElseThrow();
        List<Integer> cells = decode(layer.rle());
        assertEquals(9, cells.size());
        // x fastest, then z: first three solid (non-zero), rest air.
        assertTrue(cells.get(0) != 0);
        assertTrue(cells.get(1) != 0);
        assertTrue(cells.get(2) != 0);
        assertEquals(0, cells.get(3));
        assertEquals(0, cells.get(8));
    }

    @Test
    void detectsHouseSemantics() {
        RegionScan scan = RegionScanner.scan(houseWorld(false), box(0, 0, 0, 6, 4, 6), null);

        Set<String> kinds = kinds(scan);
        assertTrue(kinds.contains("floor"), "floor: " + kinds);
        assertTrue(kinds.contains("roof"), "roof: " + kinds);
        assertTrue(hasFeature(scan, "wall", "wall_north"), "north wall: " + kinds);
        assertTrue(hasFeature(scan, "windows", "windows_north"), "north windows: " + kinds);
        assertTrue(hasFeature(scan, "door", "door_north"), "north door: " + kinds);
        assertTrue(hasFeature(scan, "symmetry", "symmetry_x"), "x symmetry: " + kinds);
    }

    @Test
    void missingLightingIsReportedWithoutALightSource() {
        RegionScan dark = RegionScanner.scan(houseWorld(false), box(0, 0, 0, 6, 4, 6), null);
        assertTrue(kinds(dark).contains("missing_lighting"), "expected missing_lighting");

        RegionScan lit = RegionScanner.scan(houseWorld(true), box(0, 0, 0, 6, 4, 6), null);
        assertFalse(kinds(lit).contains("missing_lighting"), "torch should satisfy lighting");
    }

    @Test
    void detectsFloatingOrphansNotCeilings() {
        FakeWorld world = new FakeWorld();
        // A single stone block hanging in the air in a 3x3x3 box.
        world.set(1, 1, 1, "minecraft:stone");
        RegionScan scan = RegionScanner.scan(world, box(0, 0, 0, 2, 2, 2), null);
        assertEquals(List.of(new Vec3(1, 1, 1)), scan.overhangs());

        // A flat ceiling over a hollow room is NOT orphaned (blocks touch side to side).
        RegionScan ceiling = RegionScanner.scan(houseWorld(false), box(0, 0, 0, 6, 4, 6), null);
        assertEquals(0, ceiling.overhangs().size());
    }

    @Test
    void rejectsOversizedRegion() {
        FakeWorld world = new FakeWorld();
        assertThrows(IllegalArgumentException.class,
                () -> RegionScanner.scan(world, box(0, 0, 0, 300, 300, 300), null, 1024));
    }

    @Test
    void countsUnloadedColumns() {
        com.victus.builder.exec.WorldView world = new com.victus.builder.exec.WorldView() {
            @Override
            public boolean isLoaded(int x, int z) {
                return !(x == 0 && z == 0);
            }

            @Override
            public String blockIdAt(int x, int y, int z) {
                return "minecraft:stone";
            }

            @Override
            public com.victus.builder.dsl.BlockRef refAt(int x, int y, int z) {
                return new com.victus.builder.dsl.BlockRef("minecraft:stone");
            }

            @Override
            public int minY() {
                return 0;
            }

            @Override
            public int maxY() {
                return 2;
            }
        };
        RegionScan scan = RegionScanner.scan(world, box(0, 0, 0, 2, 0, 2), null);
        assertEquals(1, scan.stats().unloadedColumns());
    }

    @Test
    void scanJsonRoundTrips() {
        RegionScan scan = RegionScanner.scan(houseWorld(false), box(0, 0, 0, 6, 4, 6), null);
        String json = com.victus.builder.json.RegionScanJson.write(scan);
        RegionScan back = com.victus.builder.json.RegionScanJson.read(json);
        assertEquals(scan.origin(), back.origin());
        assertEquals(scan.size(), back.size());
        assertEquals(scan.palette(), back.palette());
        assertEquals(scan.layers(), back.layers());
        assertEquals(scan.features(), back.features());
        assertEquals(scan.overhangs(), back.overhangs());
        assertEquals(scan.stats(), back.stats());
    }

    /** A little stone house with a door and two windows, optionally lit by a torch. */
    private static FakeWorld houseWorld(boolean lit) {
        FakeWorld world = new FakeWorld();
        for (int x = 0; x <= 6; x++) {
            for (int z = 0; z <= 6; z++) {
                world.set(x, 0, z, "minecraft:stone"); // floor
                world.set(x, 4, z, "minecraft:stone"); // flat roof
            }
        }
        for (int y = 1; y <= 3; y++) {
            for (int x = 0; x <= 6; x++) {
                for (int z = 0; z <= 6; z++) {
                    boolean perimeter = x == 0 || x == 6 || z == 0 || z == 6;
                    if (!perimeter) {
                        continue;
                    }
                    boolean door = x == 3 && z == 0 && (y == 1 || y == 2);
                    boolean windowNorth = (x == 1 || x == 5) && z == 0 && y == 2;
                    boolean windowSouth = (x == 1 || x == 5) && z == 6 && y == 2;
                    if (door || windowNorth || windowSouth) {
                        continue; // leave air
                    }
                    world.set(x, y, z, "minecraft:stone");
                }
            }
        }
        if (lit) {
            world.set(3, 3, 3, "minecraft:torch");
        }
        return world;
    }
}
