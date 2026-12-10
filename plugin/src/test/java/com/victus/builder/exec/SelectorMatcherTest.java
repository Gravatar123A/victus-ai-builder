package com.victus.builder.exec;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.Selector;
import com.victus.builder.dsl.Vec3;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SelectorMatcherTest {

    private static final Palette PALETTE = new Palette("t", List.of(
            new Palette.Entry("wall", "minecraft:stone_bricks"),
            new Palette.Entry("log", "minecraft:oak_log")), Map.of());

    private static Selector selector(List<String> blocks, String tag, Bounds region, String facing, String half,
                                     Selector.IntRange height, Boolean outer, Boolean interior, String paletteKey,
                                     Map<String, Object> state) {
        return new Selector(blocks, tag, region, facing, half, height, outer, interior, paletteKey, state);
    }

    @Test
    void emptySelectorMatchesEverything() {
        VoxelBuffer b = new VoxelBuffer();
        FakeWorld w = new FakeWorld();
        assertTrue(SelectorMatcher.matches(Selector.empty(), new Pos(0, 0, 0), b, w, PALETTE));
    }

    @Test
    void matchesByBlockId() {
        FakeWorld w = new FakeWorld().set(0, 0, 0, "minecraft:oak_log");
        VoxelBuffer b = new VoxelBuffer();
        assertTrue(SelectorMatcher.matches(
                selector(List.of("minecraft:oak_log"), null, null, null, null, null, null, null, null, null),
                new Pos(0, 0, 0), b, w, PALETTE));
        assertFalse(SelectorMatcher.matches(
                selector(List.of("minecraft:stone"), null, null, null, null, null, null, null, null, null),
                new Pos(0, 0, 0), b, w, PALETTE));
    }

    @Test
    void matchesByTag() {
        FakeWorld w = new FakeWorld().set(0, 0, 0, "minecraft:spruce_log");
        VoxelBuffer b = new VoxelBuffer();
        assertTrue(SelectorMatcher.matches(
                selector(null, "minecraft:logs", null, null, null, null, null, null, null, null),
                new Pos(0, 0, 0), b, w, PALETTE));
    }

    @Test
    void matchesPendingWritesOverWorld() {
        FakeWorld w = new FakeWorld().set(0, 0, 0, "minecraft:stone");
        VoxelBuffer b = new VoxelBuffer();
        b.put(0, 0, 0, new com.victus.builder.dsl.BlockRef("minecraft:oak_log"));
        assertTrue(SelectorMatcher.matches(
                selector(List.of("minecraft:oak_log"), null, null, null, null, null, null, null, null, null),
                new Pos(0, 0, 0), b, w, PALETTE));
    }

    @Test
    void matchesByPaletteKey() {
        FakeWorld w = new FakeWorld().set(0, 0, 0, "minecraft:stone_bricks");
        VoxelBuffer b = new VoxelBuffer();
        assertTrue(SelectorMatcher.matches(
                selector(null, null, null, null, null, null, null, null, "wall", null),
                new Pos(0, 0, 0), b, w, PALETTE));
    }

    @Test
    void matchesHeightRange() {
        FakeWorld w = new FakeWorld();
        VoxelBuffer b = new VoxelBuffer();
        assertTrue(SelectorMatcher.matches(
                selector(null, null, null, null, null, new Selector.IntRange(10, 20), null, null, null, null),
                new Pos(0, 15, 0), b, w, PALETTE));
        assertFalse(SelectorMatcher.matches(
                selector(null, null, null, null, null, new Selector.IntRange(10, 20), null, null, null, null),
                new Pos(0, 25, 0), b, w, PALETTE));
    }

    @Test
    void matchesByState() {
        FakeWorld w = new FakeWorld().set(0, 0, 0, "minecraft:oak_stairs").setState(0, 0, 0, "facing", "east");
        VoxelBuffer b = new VoxelBuffer();
        assertTrue(SelectorMatcher.matches(
                selector(null, null, null, null, null, null, null, null, null, Map.of("facing", "east")),
                new Pos(0, 0, 0), b, w, PALETTE));
        assertFalse(SelectorMatcher.matches(
                selector(null, null, null, null, null, null, null, null, null, Map.of("facing", "west")),
                new Pos(0, 0, 0), b, w, PALETTE));
    }

    @Test
    void outerLayerDetectsExposedBlocks() {
        VoxelBuffer b = new VoxelBuffer();
        // solid 3x3x3 with a hollow centre-free core: the shell is the outer layer
        for (int x = 0; x < 3; x++) {
            for (int y = 0; y < 3; y++) {
                for (int z = 0; z < 3; z++) {
                    b.put(x, y, z, new com.victus.builder.dsl.BlockRef("minecraft:stone"));
                }
            }
        }
        FakeWorld w = new FakeWorld();
        assertTrue(SelectorMatcher.matches(
                selector(null, null, null, null, null, null, true, null, null, null),
                new Pos(0, 0, 0), b, w, PALETTE));
        assertFalse(SelectorMatcher.matches(
                selector(null, null, null, null, null, null, true, null, null, null),
                new Pos(1, 1, 1), b, w, PALETTE));
        assertTrue(SelectorMatcher.matches(
                selector(null, null, null, null, null, null, null, true, null, null),
                new Pos(1, 1, 1), b, w, PALETTE));
    }
}
