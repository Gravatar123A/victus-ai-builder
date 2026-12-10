package com.victus.builder.exec;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.FillSource;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.RoofSpec;
import com.victus.builder.dsl.Vec3;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Exercises the whole Paper-free executor path the way the plugin drives it: expand ops into a voxel
 * set, drain it through a cursor with a tick budget, and capture an invertible undo snapshot.
 */
class ExecutorPipelineTest {

    private static final Palette PALETTE = new Palette("t", List.of(
            new Palette.Entry("floor", "minecraft:stone_bricks"),
            new Palette.Entry("wall", "minecraft:deepslate_bricks"),
            new Palette.Entry("roof", "minecraft:deepslate_tiles"),
            new Palette.Entry("trim", "minecraft:polished_blackstone")), Map.of());

    private static Bounds box(int x0, int y0, int z0, int x1, int y1, int z1) {
        return Bounds.of(new Vec3(x0, y0, z0), new Vec3(x1, y1, z1));
    }

    @Test
    void fillWallsRoofThenDrainThenUndo() {
        FakeWorld world = new FakeWorld().withGround(12);

        List<BuildOp> ops = List.of(
                new BuildOp.Fill(box(-5, 1, -5, 5, 1, 5), FillSource.of("floor"), null),
                new BuildOp.Walls(box(-5, 1, -5, 5, 4, 5), FillSource.of("wall"), null, 1, null),
                new BuildOp.Roof(new RoofSpec("gable", new Vec3(11, 3, 11), 0, 1, "x", 1.0, true),
                        box(-5, 4, -5, 5, 6, 5), FillSource.of("roof"), new BlockRef("trim")));

        ExpansionResult result = OpExpander.expand(ops, world, PALETTE, OpExpander.Options.defaults());
        VoxelBuffer buffer = result.buffer();

        // floor present, interior above the floor and below the roof hollow
        assertTrue(buffer.contains(0, 1, 0));
        assertEquals("minecraft:stone_bricks", buffer.get(0, 1, 0).block());
        assertFalse(buffer.contains(1, 2, 1));
        // some roof exists
        assertTrue(buffer.orderedEntries().stream()
                .anyMatch(e -> "minecraft:deepslate_tiles".equals(e.getValue().block())
                        || "minecraft:polished_blackstone".equals(e.getValue().block())));

        // drain with a budget, exactly once through the set
        PlacementCursor cursor = new PlacementCursor(buffer.orderedEntries());
        int drained = 0;
        int ticks = 0;
        while (!cursor.done()) {
            drained += cursor.nextBatch(250).size();
            ticks++;
            assertTrue(ticks < 10_000, "cursor should terminate");
        }
        assertEquals(buffer.size(), drained);

        // capture an invertible undo snapshot: before = live world, after = planned block
        List<UndoSnapshot.Entry> entries = new ArrayList<>();
        for (Map.Entry<Pos, BlockRef> e : buffer.orderedEntries()) {
            Pos p = e.getKey();
            entries.add(new UndoSnapshot.Entry(p, world.refAt(p.x(), p.y(), p.z()), e.getValue()));
        }
        UndoSnapshot snapshot = new UndoSnapshot("job-1", "house", System.currentTimeMillis(), entries);
        assertEquals(buffer.size(), snapshot.size());

        // applying the "before" states in a mutable copy returns every cell to its original block
        Map<Pos, BlockRef> live = new java.util.HashMap<>(buffer.asMap());
        for (UndoSnapshot.Entry e : snapshot.undoEntries()) {
            live.put(e.pos(), e.before());
        }
        for (UndoSnapshot.Entry e : snapshot.undoEntries()) {
            assertEquals(world.blockIdAt(e.pos().x(), e.pos().y(), e.pos().z()),
                    live.get(e.pos()).block());
        }
    }

    @Test
    void replacePolicyAirOnlyLeavesTerrainUntouched() {
        FakeWorld world = new FakeWorld();
        for (int x = -2; x <= 2; x++) {
            for (int z = -2; z <= 2; z++) {
                world.set(x, 0, z, "minecraft:grass_block");
            }
        }
        var r = OpExpander.expand(
                List.of(new BuildOp.Fill(box(-2, 0, -2, 2, 2, 2), FillSource.of("floor"), null)),
                world, PALETTE, new OpExpander.Options(2_000_000, 0, false, "air-only"));
        // ground layer protected; only the air cells above it are written
        assertFalse(r.buffer().contains(0, 0, 0));
        assertTrue(r.buffer().contains(0, 1, 0));
    }
}
