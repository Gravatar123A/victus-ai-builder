package com.victus.builder.generators;

import com.victus.builder.compiler.CompiledPlan;
import com.victus.builder.compiler.DslCompiler;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildPlan;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.Section;
import com.victus.builder.dsl.StyleBible;
import com.victus.builder.dsl.Vec3;
import com.victus.builder.validator.PlanValidator;
import com.victus.builder.validator.ValidationResult;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GeneratorsTest {

    /** A palette rich enough that every default generator can resolve its keys. */
    static Palette richPalette() {
        List<Palette.Entry> e = new ArrayList<>();
        e.add(new Palette.Entry("wall", "minecraft:stone_bricks", null, null, "stone", null));
        e.add(new Palette.Entry("wall_dark", "minecraft:deepslate_bricks", null, null, "stone", null));
        e.add(new Palette.Entry("wall_light", "minecraft:polished_diorite", null, null, "stone", null));
        e.add(new Palette.Entry("trim", "minecraft:chiseled_stone_bricks"));
        e.add(new Palette.Entry("roof", "minecraft:deepslate_tiles"));
        e.add(new Palette.Entry("floor", "minecraft:polished_andesite"));
        e.add(new Palette.Entry("column", "minecraft:quartz_pillar"));
        e.add(new Palette.Entry("glass_blue", "minecraft:blue_stained_glass_pane"));
        e.add(new Palette.Entry("light_block", "minecraft:lantern"));
        e.add(new Palette.Entry("water", "minecraft:water"));
        e.add(new Palette.Entry("leaves", "minecraft:oak_leaves"));
        e.add(new Palette.Entry("trunk", "minecraft:oak_log"));
        e.add(new Palette.Entry("pew", "minecraft:dark_oak_stairs"));
        e.add(new Palette.Entry("door", "minecraft:oak_door"));
        e.add(new Palette.Entry("stair", "minecraft:stone_stairs"));
        e.add(new Palette.Entry("edge", "minecraft:stone_slab"));
        e.add(new Palette.Entry("rail", "minecraft:oak_fence"));
        return new Palette("rich", e, Map.of());
    }

    static List<String> generatorNames() {
        return List.copyOf(GeneratorRegistry.defaults().names());
    }

    @Test
    void libraryIsNotEmpty() {
        assertTrue(GeneratorRegistry.defaults().names().size() >= 20);
        assertTrue(GeneratorRegistry.defaults().catalogue().containsKey("rect_walls"));
    }

    @ParameterizedTest(name = "{0} produces valid ops")
    @MethodSource("generatorNames")
    void everyGeneratorProducesValidOps(String name) {
        Bounds bounds = new Bounds(new Vec3(0, 0, 0), new Vec3(12, 20, 12));
        Section section = new Section("s", "other", name, Map.of(),
                List.of(), List.of(), 0, bounds);
        BuildPlan plan = new BuildPlan(BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world",
                Vec3.ZERO, 0, "none", null, richPalette(),
                new StyleBible("test", 4, 8, 4, 1.5, Map.of("naveWidth", 12), Map.of(), List.of()),
                List.of(section), List.of(), null, null);

        CompiledPlan compiled = DslCompiler.compile(plan, GeneratorRegistry.defaults());
        assertFalse(compiled.ops().isEmpty(), name + " produced no ops");
        assertTrue(compiled.blockCount() > 0, name + " estimated zero blocks");

        // Re-validate the compiled (absolute) op stream as a plain plan.
        BuildPlan flat = new BuildPlan(BuildPlan.DSL_ID, BuildPlan.CURRENT_VERSION, null, "world",
                Vec3.ZERO, 0, "none", null, richPalette(), null,
                List.of(), compiled.ops(), null, null);
        ValidationResult vr = PlanValidator.defaults().validate(flat);
        assertTrue(vr.isValid(), name + " produced invalid ops:\n" + vr.summary());
    }
}
