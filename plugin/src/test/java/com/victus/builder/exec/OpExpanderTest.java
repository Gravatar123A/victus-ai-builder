package com.victus.builder.exec;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.FillSource;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.RoofSpec;
import com.victus.builder.dsl.Selector;
import com.victus.builder.dsl.Vec3;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OpExpanderTest {

    private static Palette palette() {
        return new Palette("t", List.of(
                new Palette.Entry("wall", "minecraft:stone_bricks", null, null, "stone", null),
                new Palette.Entry("wall_dark", "minecraft:deepslate_bricks", null, null, "stone", null),
                new Palette.Entry("wall_light", "minecraft:polished_diorite", null, null, "stone", null),
                new Palette.Entry("roof", "minecraft:deepslate_tiles")), Map.of());
    }

    private static Bounds box(int x0, int y0, int z0, int x1, int y1, int z1) {
        return Bounds.of(new Vec3(x0, y0, z0), new Vec3(x1, y1, z1));
    }

    private static ExpansionResult run(FakeWorld world, BuildOp... ops) {
        return OpExpander.expand(List.of(ops), world, palette(), OpExpander.Options.defaults());
    }

    @Test
    void fillPlacesEveryCell() {
        var r = run(new FakeWorld(), new BuildOp.Fill(box(0, 0, 0, 2, 2, 2), FillSource.of("wall"), null));
        assertEquals(27, r.buffer().size());
        assertEquals("minecraft:stone_bricks", r.buffer().get(1, 1, 1).block());
    }

    @Test
    void hollowBoxIsShellOnly() {
        var r = run(new FakeWorld(),
                new BuildOp.HollowBox(box(0, 0, 0, 2, 2, 2), FillSource.of("wall"), true, true, 1));
        assertEquals(26, r.buffer().size());
        assertTrue(r.buffer().contains(0, 0, 0));
        assertFalse(r.buffer().contains(1, 1, 1));
    }

    @Test
    void wallsOnlyPerimeter() {
        var r = run(new FakeWorld(),
                new BuildOp.Walls(box(0, 0, 0, 3, 3, 3), FillSource.of("wall"), null, 1, null));
        // perimeter of a 4x4 ring = 12 columns, each 4 tall
        assertEquals(48, r.buffer().size());
        assertFalse(r.buffer().contains(1, 1, 1));
        assertTrue(r.buffer().contains(0, 0, 0));
    }

    @Test
    void gradientSplitsByHeight() {
        var r = run(new FakeWorld(),
                new BuildOp.Gradient(box(0, 0, 0, 0, 3, 0), List.of("wall_dark", "wall_light"), "y", null));
        assertEquals("minecraft:deepslate_bricks", r.buffer().get(0, 0, 0).block());
        assertEquals("minecraft:deepslate_bricks", r.buffer().get(0, 1, 0).block());
        assertEquals("minecraft:polished_diorite", r.buffer().get(0, 3, 0).block());
    }

    @Test
    void replaceTargetsOnlyMatchingBlocks() {
        FakeWorld world = new FakeWorld()
                .set(0, 0, 0, "minecraft:oak_planks")
                .set(1, 0, 0, "minecraft:stone")
                .set(2, 0, 0, "minecraft:oak_planks");
        Selector sel = new Selector(List.of("minecraft:oak_planks"), null, null, null, null, null, null, null,
                null, null);
        var r = run(world, new BuildOp.Replace(sel, FillSource.of("roof"), box(0, 0, 0, 2, 0, 0)));
        assertEquals("minecraft:deepslate_tiles", r.buffer().get(0, 0, 0).block());
        assertFalse(r.buffer().contains(1, 0, 0), "stone at 1 should not be replaced");
        assertEquals("minecraft:deepslate_tiles", r.buffer().get(2, 0, 0).block());
    }

    @Test
    void airOnlyPolicyProtectsSolidBlocks() {
        FakeWorld world = new FakeWorld().set(0, 0, 0, "minecraft:stone");
        var r = OpExpander.expand(
                List.of(new BuildOp.Fill(box(0, 0, 0, 0, 0, 0), FillSource.of("wall"), null)),
                world, palette(), new OpExpander.Options(2_000_000, 0, false, "air-only"));
        assertTrue(r.buffer().isEmpty());
    }

    @Test
    void keepNaturalPolicyOverwrites() {
        FakeWorld world = new FakeWorld().set(0, 0, 0, "minecraft:stone");
        var r = run(world, new BuildOp.Fill(box(0, 0, 0, 0, 0, 0), FillSource.of("wall"), null));
        assertEquals(1, r.buffer().size());
    }

    @Test
    void truncatesAtMaxBlocks() {
        var r = OpExpander.expand(
                List.of(new BuildOp.Fill(box(0, 0, 0, 9, 9, 9), FillSource.of("wall"), null)),
                new FakeWorld(), palette(), OpExpander.Options.defaults().withMaxBlocks(100));
        assertTrue(r.truncatedAtMaxBlocks());
        assertEquals(100, r.buffer().size());
    }

    @Test
    void noiseIsDeterministicForSeed() {
        var a = OpExpander.expand(
                List.of(new BuildOp.Noise(box(0, 0, 0, 16, 4, 16), List.of("wall_dark", "wall_light"), 8.0, 7, null)),
                new FakeWorld(), palette(), new OpExpander.Options(2_000_000, 42, false, "keep-natural"));
        var b = OpExpander.expand(
                List.of(new BuildOp.Noise(box(0, 0, 0, 16, 4, 16), List.of("wall_dark", "wall_light"), 8.0, 7, null)),
                new FakeWorld(), palette(), new OpExpander.Options(2_000_000, 42, false, "keep-natural"));
        assertEquals(a.buffer().asMap(), b.buffer().asMap());
        assertTrue(a.buffer().size() > 0);
    }

    @Test
    void sphereIsRoughlyBallShaped() {
        var r = run(new FakeWorld(), new BuildOp.Sphere(Vec3.ZERO, 3, false, FillSource.of("wall")));
        assertTrue(r.buffer().contains(0, 0, 0));
        assertTrue(r.buffer().contains(3, 0, 0));
        assertFalse(r.buffer().contains(4, 0, 0));
    }

    @Test
    void eraseWritesAir() {
        var r = run(new FakeWorld(), new BuildOp.Erase(box(0, 0, 0, 1, 1, 1), Selector.empty(), "minecraft:air"));
        assertEquals(8, r.buffer().size());
        assertEquals("minecraft:air", r.buffer().get(0, 0, 0).block());
    }

    @Test
    void gableRoofCreatesRidge() {
        var r = run(new FakeWorld(), new BuildOp.Roof(
                new RoofSpec("gable", new Vec3(5, 3, 5), 0, 1, "x", 1.0, true),
                box(0, 0, 0, 4, 2, 4), FillSource.of("roof"), new BlockRef("wall")));
        assertTrue(r.buffer().size() > 0);
        // eaves at the z extremes are lower than the middle
        assertFalse(r.buffer().contains(0, 2, 0));
    }

    @Test
    void lineInterpolates() {
        var r = run(new FakeWorld(), new BuildOp.Line(
                Vec3.ZERO, new Vec3(4, 0, 0), FillSource.of("wall")));
        assertEquals(5, r.buffer().size());
    }

    @Test
    void columnsPlaceShaftAndCapital() {
        var r = run(new FakeWorld(), new BuildOp.Columns(
                List.of(new Vec3(0, 0, 0)), 4, 1, FillSource.of("wall"), new BlockRef("roof"), null));
        assertEquals(4, r.buffer().size());
        assertEquals("minecraft:deepslate_tiles", r.buffer().get(0, 3, 0).block());
        assertEquals("minecraft:stone_bricks", r.buffer().get(0, 1, 0).block());
    }

    @Test
    void blendFillUsesGroupVariants() {
        var r = run(new FakeWorld(), new BuildOp.Fill(
                box(0, 0, 0, 2, 4, 2), FillSource.blend("stone"), null));
        long distinct = r.buffer().asMap().values().stream()
                .map(BlockRef::block).distinct().count();
        assertTrue(distinct >= 2, "vertical blend should mix stone variants, got " + distinct);
    }
}
