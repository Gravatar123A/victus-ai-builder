package com.victus.builder.json;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.BuildOps;
import com.victus.builder.dsl.BuildPlan;
import com.victus.builder.dsl.FillSource;
import com.victus.builder.dsl.Vec3;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class BuildDslJsonTest {

    private static final String PLAN = """
            {
              "dsl": "victus-build-dsl",
              "version": "1.0",
              "anchor": {"x": 0, "y": 64, "z": 0},
              "palette": {
                "name": "test",
                "entries": [
                  {"id": "wall", "block": "minecraft:stone_bricks", "group": "stone"},
                  {"id": "roof", "block": "minecraft:deepslate_tiles"}
                ]
              },
              "ops": [
                {"op": "fill",
                 "region": {"min": {"x": -4, "y": 0, "z": -4}, "max": {"x": 4, "y": 6, "z": 4}},
                 "block": {"block": "wall"}},
                {"op": "set", "at": {"x": 0, "y": 7, "z": 0}, "block": {"block": "roof"}},
                {"op": "walls",
                 "region": {"min": {"x": -4, "y": 0, "z": -4}, "max": {"x": 4, "y": 6, "z": 4}},
                 "block": {"from": "stone", "mode": "vertical"}, "thickness": 1},
                {"op": "repeat", "count": 3, "step": {"x": 0, "y": 0, "z": 10},
                 "ops": [{"op": "set", "at": {"x": 0, "y": 0, "z": 0}, "block": {"block": "roof"}}]}
              ]
            }
            """;

    @Test
    void parsesPlanWithOps() {
        BuildPlan plan = BuildDslJson.parsePlan(PLAN);
        assertEquals(BuildPlan.DSL_ID, plan.dsl());
        assertEquals("1.0", plan.version());
        assertEquals(new Vec3(0, 64, 0), plan.anchor());
        assertEquals(4, plan.ops().size());
        assertEquals(2, plan.palette().entries().size());

        BuildOp.Fill fill = assertInstanceOf(BuildOp.Fill.class, plan.ops().get(0));
        assertEquals(Bounds.of(new Vec3(-4, 0, -4), new Vec3(4, 6, 4)), fill.region());
        assertEquals("wall", fill.block().blockOrNull().block());

        BuildOp.Walls walls = assertInstanceOf(BuildOp.Walls.class, plan.ops().get(2));
        assertTrue(walls.block().isBlend());
        assertEquals("stone", walls.block().from());
        assertEquals(1, walls.thickness());

        assertInstanceOf(BuildOp.Repeat.class, plan.ops().get(3));
        assertEquals(3, ((BuildOp.Repeat) plan.ops().get(3)).count());
    }

    @Test
    void roundTripsThroughJson() {
        BuildPlan plan = BuildDslJson.parsePlan(PLAN);
        String out = BuildDslJson.write(plan);
        BuildPlan again = BuildDslJson.parsePlan(out);
        assertEquals(plan.ops().size(), again.ops().size());
        assertEquals(plan.anchor(), again.anchor());
        assertEquals(BuildOps.tagOf(plan.ops().get(0)), BuildOps.tagOf(again.ops().get(0)));
    }

    @Test
    void rejectsMissingOpTag() {
        String bad = "{\"dsl\":\"victus-build-dsl\",\"anchor\":{\"x\":0,\"y\":0,\"z\":0},"
                + "\"ops\":[{\"block\":{\"block\":\"wall\"}}]}";
        assertThrows(BuildDslException.class, () -> BuildDslJson.parsePlan(bad));
    }

    @Test
    void rejectsUnknownOp() {
        String bad = "{\"dsl\":\"victus-build-dsl\",\"anchor\":{\"x\":0,\"y\":0,\"z\":0},"
                + "\"ops\":[{\"op\":\"explode\"}]}";
        assertThrows(BuildDslException.class, () -> BuildDslJson.parsePlan(bad));
    }

    @Test
    void rejectsBlankJson() {
        assertThrows(BuildDslException.class, () -> BuildDslJson.parsePlan("   "));
    }

    @Test
    void parsesNamespacedFillSourceObject() {
        BuildOp op = BuildDslJson.parseOp(
                "{\"op\":\"set\",\"at\":{\"x\":1,\"y\":2,\"z\":3},"
                        + "\"block\":{\"block\":\"minecraft:oak_stairs\",\"state\":{\"facing\":\"east\"}}}");
        BuildOp.Set set = assertInstanceOf(BuildOp.Set.class, op);
        assertNotNull(set.block().blockOrNull());
        assertEquals("minecraft:oak_stairs", set.block().blockOrNull().block());
        assertEquals("east", set.block().blockOrNull().state().get("facing"));
    }
}
