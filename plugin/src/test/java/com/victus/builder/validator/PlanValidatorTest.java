package com.victus.builder.validator;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.BuildPlan;
import com.victus.builder.dsl.FillSource;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.Section;
import com.victus.builder.dsl.Vec3;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PlanValidatorTest {

    private static Palette palette() {
        return new Palette("t", List.of(
                new Palette.Entry("wall", "minecraft:stone_bricks"),
                new Palette.Entry("roof", "minecraft:deepslate_tiles")), Map.of());
    }

    private static BuildPlan plan(List<BuildOp> ops) {
        return new BuildPlan(
                BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION,
                new BuildPlan.Meta("t", "d", "gothic", null, null, "new", null),
                "world", Vec3.ZERO, 0, "none", null, palette(), null,
                List.of(), ops, null, null);
    }

    private static boolean hasCode(ValidationResult r, String code) {
        return r.issues().stream().anyMatch(i -> i.code().equals(code));
    }

    @Test
    void acceptsWellFormedPlan() {
        ValidationResult r = PlanValidator.defaults().validate(plan(List.of(
                new BuildOp.Fill(Bounds.of(new Vec3(-4, 0, -4), new Vec3(4, 6, 4)),
                        FillSource.of("wall"), null),
                new BuildOp.Set(new Vec3(0, 7, 0), FillSource.of("roof")))));
        assertTrue(r.isValid(), r.summary());
    }

    @Test
    void flagsUnknownPaletteKey() {
        ValidationResult r = PlanValidator.defaults().validate(plan(List.of(
                new BuildOp.Set(Vec3.ZERO, FillSource.of("does_not_exist")))));
        assertTrue(hasCode(r, "unknown_palette_key"), r.summary());
        assertFalse(r.isValid());
    }

    @Test
    void flagsDeniedBlock() {
        BuildPlan p = new BuildPlan(
                BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world", Vec3.ZERO, 0, "none", null,
                palette(), null, List.of(),
                List.of(new BuildOp.Set(Vec3.ZERO, FillSource.of("minecraft:bedrock"))), null, null);
        ValidationResult r = PlanValidator.defaults().validate(p);
        assertTrue(hasCode(r, "block_denied"), r.summary());
    }

    @Test
    void flagsAdminOnlyBlockWhenDisabled() {
        BuildPlan p = new BuildPlan(
                BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world", Vec3.ZERO, 0, "none", null,
                palette(), null, List.of(),
                List.of(new BuildOp.Set(Vec3.ZERO, FillSource.of("minecraft:tnt"))), null, null);
        ValidationResult r = PlanValidator.defaults().validate(p);
        assertTrue(hasCode(r, "block_denied"), r.summary());
        assertTrue(r.summary().contains("admin blocks"), r.summary());
    }

    @Test
    void allowsAdminOnlyBlockWhenEnabled() {
        BuildPlan p = new BuildPlan(
                BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world", Vec3.ZERO, 0, "none", null,
                palette(), null, List.of(),
                List.of(new BuildOp.Set(Vec3.ZERO, FillSource.of("minecraft:tnt"))), null, null);
        PlanValidator v = new PlanValidator(new DefaultBlockCatalog(),
                ValidationLimits.defaults().withAdminBlocks(true), RegionGuard.allowAll());
        ValidationResult r = v.validate(p);
        assertFalse(hasCode(r, "block_denied"), r.summary());
    }

    @Test
    void flagsInvertedRegion() {
        ValidationResult r = PlanValidator.defaults().validate(plan(List.of(
                new BuildOp.Fill(new Bounds(new Vec3(4, 6, 4), new Vec3(-4, 0, -4)),
                        FillSource.of("wall"), null))));
        assertTrue(hasCode(r, "inverted_region"), r.summary());
    }

    @Test
    void flagsMissingAnchor() {
        BuildPlan p = new BuildPlan(
                BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world", null, 0, "none", null,
                palette(), null, List.of(),
                List.of(new BuildOp.Set(Vec3.ZERO, FillSource.of("wall"))), null, null);
        assertTrue(hasCode(PlanValidator.defaults().validate(p), "missing_anchor"));
    }

    @Test
    void flagsEmptyPlan() {
        ValidationResult r = PlanValidator.defaults().validate(plan(List.of()));
        assertTrue(hasCode(r, "empty_plan"), r.summary());
    }

    @Test
    void flagsBadRotation() {
        BuildPlan p = new BuildPlan(
                BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world", Vec3.ZERO, 45, "none", null,
                palette(), null, List.of(),
                List.of(new BuildOp.Set(Vec3.ZERO, FillSource.of("wall"))), null, null);
        assertTrue(hasCode(PlanValidator.defaults().validate(p), "bad_rotation"));
    }

    @Test
    void flagsSectionOutsideFootprintAndMissingBounds() {
        Section good = new Section("a", "walls", null, Map.of(),
                List.of(new BuildOp.Set(Vec3.ZERO, FillSource.of("wall"))), List.of(), 0,
                new Bounds(new Vec3(0, 0, 0), new Vec3(4, 4, 4)));
        Section noBounds = new Section("b", "walls", null, Map.of(),
                List.of(new BuildOp.Set(new Vec3(1, 1, 1), FillSource.of("wall"))),
                List.of("a"), 1, null);
        BuildPlan p = new BuildPlan(
                BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world", Vec3.ZERO, 0, "none",
                new Bounds(new Vec3(-5, -5, -5), new Vec3(50, 50, 50)),
                palette(), null, List.of(good, noBounds), List.of(), null, null);
        ValidationResult r = PlanValidator.defaults().validate(p);
        assertTrue(hasCode(r, "section_missing_bounds"), r.summary());
    }

    @Test
    void flagsDependencyCycle() {
        Section a = new Section("a", "walls", null, Map.of(), List.of(), List.of("b"), 0,
                new Bounds(new Vec3(0, 0, 0), new Vec3(1, 1, 1)));
        Section b = new Section("b", "walls", null, Map.of(), List.of(), List.of("a"), 1,
                new Bounds(new Vec3(0, 0, 0), new Vec3(1, 1, 1)));
        BuildPlan p = new BuildPlan(
                BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world", Vec3.ZERO, 0, "none", null,
                palette(), null, List.of(a, b), List.of(), null, null);
        assertTrue(hasCode(PlanValidator.defaults().validate(p), "section_dependency_cycle"));
    }

    @Test
    void flagsUnknownDependency() {
        Section a = new Section("a", "walls", null, Map.of(), List.of(), List.of("ghost"), 0,
                new Bounds(new Vec3(0, 0, 0), new Vec3(1, 1, 1)));
        BuildPlan p = new BuildPlan(
                BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world", Vec3.ZERO, 0, "none", null,
                palette(), null, List.of(a), List.of(), null, null);
        assertTrue(hasCode(PlanValidator.defaults().validate(p), "unknown_dependency"));
    }

    @Test
    void flagsHeightOverflow() {
        ValidationLimits limits = ValidationLimits.defaults().withWorldY(-64, 320);
        BuildPlan p = new BuildPlan(
                BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world", new Vec3(0, 300, 0), 0, "none", null,
                palette(), null, List.of(),
                List.of(new BuildOp.Fill(Bounds.of(new Vec3(0, 0, 0), new Vec3(1, 40, 1)),
                        FillSource.of("wall"), null)), null, null);
        ValidationResult r = new PlanValidator(new DefaultBlockCatalog(), limits, RegionGuard.allowAll()).validate(p);
        assertTrue(hasCode(r, "too_tall") || hasCode(r, "outside_world_height"), r.summary());
    }

    @Test
    void flagsBadBlockStateWarning() {
        BuildPlan p = new BuildPlan(
                BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world", Vec3.ZERO, 0, "none", null,
                palette(), null, List.of(),
                List.of(new BuildOp.Set(Vec3.ZERO,
                        FillSource.of(new BlockRef("minecraft:oak_stairs", Map.of("banana", "true"))))),
                null, null);
        ValidationResult r = PlanValidator.defaults().validate(p);
        assertTrue(hasCode(r, "bad_block_state"), r.summary());
        assertTrue(r.isValid(), "block-state issues are warnings, not errors: " + r.summary());
    }

    @Test
    void feedbackIsJsonReady() {
        ValidationResult r = PlanValidator.defaults().validate(plan(List.of(
                new BuildOp.Set(Vec3.ZERO, FillSource.of("nope")))));
        var fb = r.asModelFeedback();
        assertFalse(fb.isEmpty());
        assertEquals("error", fb.get(0).get("severity"));
        assertTrue(fb.get(0).containsKey("code"));
    }
}
