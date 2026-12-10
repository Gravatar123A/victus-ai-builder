package com.victus.builder.compiler;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.BuildPlan;
import com.victus.builder.dsl.FillSource;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.Vec3;
import com.victus.builder.generators.GeneratorRegistry;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DslCompilerTest {

    private static final Palette PALETTE = new Palette("t", List.of(
            new Palette.Entry("wall", "minecraft:stone_bricks"),
            new Palette.Entry("roof", "minecraft:deepslate_tiles")), Map.of());

    private static BuildPlan plan(Vec3 anchor, int rotation, String mirror, List<BuildOp> ops) {
        return new BuildPlan(BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world",
                anchor, rotation, mirror, null, PALETTE, null, List.of(), ops, null, null);
    }

    @Test
    void appliesAnchorToAbsoluteCoordinates() {
        CompiledPlan c = DslCompiler.compile(
                plan(new Vec3(10, 64, 10), 0, "none",
                        List.of(new BuildOp.Set(Vec3.ZERO, FillSource.of("wall")))),
                GeneratorRegistry.defaults());
        assertEquals(1, c.ops().size());
        assertEquals(new Vec3(10, 64, 10), c.absoluteBounds().min());
    }

    @Test
    void expandsRepeatIntoOffsets() {
        BuildOp repeat = new BuildOp.Repeat(
                List.of(new BuildOp.Set(Vec3.ZERO, FillSource.of("wall"))), 3, new Vec3(0, 0, 5));
        CompiledPlan c = DslCompiler.compile(plan(Vec3.ZERO, 0, "none", List.of(repeat)),
                GeneratorRegistry.defaults());
        assertEquals(3, c.ops().size());
        assertEquals(new Vec3(0, 0, 0), ((BuildOp.Set) c.ops().get(0)).at());
        assertEquals(new Vec3(0, 0, 5), ((BuildOp.Set) c.ops().get(1)).at());
        assertEquals(new Vec3(0, 0, 10), ((BuildOp.Set) c.ops().get(2)).at());
    }

    @Test
    void expandsMirrorCopyAboutOrigin() {
        BuildOp mirror = new BuildOp.Mirror(
                List.of(new BuildOp.Set(new Vec3(2, 0, 0), FillSource.of("wall"))),
                "x", Vec3.ZERO, true);
        CompiledPlan c = DslCompiler.compile(plan(Vec3.ZERO, 0, "none", List.of(mirror)),
                GeneratorRegistry.defaults());
        assertEquals(2, c.ops().size());
        assertEquals(new Vec3(2, 0, 0), ((BuildOp.Set) c.ops().get(0)).at());
        assertEquals(new Vec3(-2, 0, 0), ((BuildOp.Set) c.ops().get(1)).at());
    }

    @Test
    void appliesPlanRotation() {
        CompiledPlan c = DslCompiler.compile(
                plan(Vec3.ZERO, 90, "none",
                        List.of(new BuildOp.Set(new Vec3(1, 0, 0), FillSource.of("wall")))),
                GeneratorRegistry.defaults());
        assertEquals(new Vec3(0, 0, 1), ((BuildOp.Set) c.ops().get(0)).at());
    }

    @Test
    void expandsGeneratorsIntoSections() {
        BuildPlan p = new BuildPlan(BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world",
                Vec3.ZERO, 0, "none", null, PALETTE, null,
                List.of(new com.victus.builder.dsl.Section(
                        "walls", "walls", "rect_walls", Map.of("height", 8),
                        List.of(), List.of(), 0,
                        new Bounds(new Vec3(0, 0, 0), new Vec3(10, 8, 10)))),
                List.of(), null, null);
        CompiledPlan c = DslCompiler.compile(p, GeneratorRegistry.defaults());
        assertTrue(c.ops().size() > 0, "generator should produce ops");
        assertTrue(c.warnings().isEmpty(), c.warnings().toString());
        assertTrue(c.blockCount() > 0);
    }

    @Test
    void estimatesBlocksAndMaterials() {
        CompiledPlan c = DslCompiler.compile(
                plan(Vec3.ZERO, 0, "none",
                        List.of(new BuildOp.Fill(Bounds.of(new Vec3(0, 0, 0), new Vec3(9, 9, 9)),
                                FillSource.of("wall"), null))),
                GeneratorRegistry.defaults());
        assertEquals(1000, c.blockCount());
        assertEquals(1000L, c.materials().get("wall"));
    }

    @Test
    void warnsOnUnknownGenerator() {
        BuildPlan p = new BuildPlan(BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world",
                Vec3.ZERO, 0, "none", null, PALETTE, null,
                List.of(new com.victus.builder.dsl.Section(
                        "x", "other", "nope_generator", Map.of(), List.of(), List.of(), 0,
                        new Bounds(new Vec3(0, 0, 0), new Vec3(1, 1, 1)))),
                List.of(), null, null);
        CompiledPlan c = DslCompiler.compile(p, GeneratorRegistry.defaults());
        assertTrue(c.ops().isEmpty());
        assertTrue(c.warnings().stream().anyMatch(w -> w.contains("nope_generator")));
    }
}
