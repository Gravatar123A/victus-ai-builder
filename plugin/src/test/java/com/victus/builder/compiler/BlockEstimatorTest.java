package com.victus.builder.compiler;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.FillSource;
import com.victus.builder.dsl.Vec3;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class BlockEstimatorTest {

    @Test
    void countsFillVolumeInclusively() {
        assertEquals(1000, BlockEstimator.estimateOp(
                new BuildOp.Fill(Bounds.of(new Vec3(0, 0, 0), new Vec3(9, 9, 9)),
                        FillSource.of("wall"), null)));
    }

    @Test
    void countsHollowBoxShellLessThanSolid() {
        long solid = BlockEstimator.estimateOp(new BuildOp.Fill(
                Bounds.of(new Vec3(0, 0, 0), new Vec3(9, 9, 9)), FillSource.of("wall"), null));
        long shell = BlockEstimator.estimateOp(new BuildOp.HollowBox(
                Bounds.of(new Vec3(0, 0, 0), new Vec3(9, 9, 9)), FillSource.of("wall"), true, true, 1));
        assertTrue(shell < solid, "shell " + shell + " should be < solid " + solid);
        assertTrue(shell > 0);
    }

    @Test
    void repeatMultipliesChildCost() {
        long one = BlockEstimator.estimateOp(new BuildOp.Set(Vec3.ZERO, FillSource.of("wall")));
        long many = BlockEstimator.estimateOp(new BuildOp.Repeat(
                List.of(new BuildOp.Set(Vec3.ZERO, FillSource.of("wall"))), 5, new Vec3(0, 1, 0)));
        assertEquals(one * 5, many);
    }

    @Test
    void mirrorCopyDoublesChildCost() {
        long one = BlockEstimator.estimateOp(new BuildOp.Set(Vec3.ZERO, FillSource.of("wall")));
        long doubled = BlockEstimator.estimateOp(new BuildOp.Mirror(
                List.of(new BuildOp.Set(Vec3.ZERO, FillSource.of("wall"))), "x", Vec3.ZERO, true));
        assertEquals(one * 2, doubled);
    }

    @Test
    void materialsHistogramSumsAcrossOps() {
        var m = BlockEstimator.materialsOp(
                new BuildOp.Repeat(List.of(new BuildOp.Fill(
                        Bounds.of(new Vec3(0, 0, 0), new Vec3(1, 1, 1)), FillSource.of("wall"), null)),
                        4, new Vec3(0, 2, 0)));
        assertEquals(8L * 4, m.get("wall"));
    }

    @Test
    void sphereApproximatesVolume() {
        long r = BlockEstimator.estimateOp(new BuildOp.Sphere(Vec3.ZERO, 5, false, FillSource.of("wall")));
        // (4/3)π·5³ ≈ 523
        assertTrue(r > 400 && r < 600, "sphere estimate " + r);
    }
}
