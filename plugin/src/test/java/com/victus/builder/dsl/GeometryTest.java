package com.victus.builder.dsl;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GeometryTest {

    @Test
    void boundsOrdersCornersAndMeasuresInclusively() {
        Bounds b = Bounds.of(new Vec3(5, 9, 2), new Vec3(-1, 3, 8));
        assertEquals(new Vec3(-1, 3, 2), b.min());
        assertEquals(new Vec3(5, 9, 8), b.max());
        assertEquals(new Vec3(7, 7, 7), b.size());
        assertEquals(343, b.volume());
        assertTrue(b.contains(new Vec3(0, 5, 5)));
        assertFalse(b.contains(new Vec3(6, 5, 5)));
    }

    @Test
    void rotateYQuarterTurns() {
        assertEquals(new Vec3(-3, 5, 1), new Vec3(1, 5, 3).rotateY(90));
        assertEquals(new Vec3(-1, 5, -3), new Vec3(1, 5, 3).rotateY(180));
        assertEquals(new Vec3(3, 5, -1), new Vec3(1, 5, 3).rotateY(270));
        assertEquals(new Vec3(1, 5, 3), new Vec3(1, 5, 3).rotateY(360));
    }

    @Test
    void mirrorAcrossAxes() {
        assertEquals(new Vec3(-2, 5, 3), new Vec3(2, 5, 3).mirror("x"));
        assertEquals(new Vec3(2, 5, -3), new Vec3(2, 5, 3).mirror("z"));
        assertEquals(new Vec3(2, 5, 3), new Vec3(2, 5, 3).mirror("none"));
    }

    @Test
    void coordinatesApplyMirrorThenRotateThenAnchor() {
        Coordinates c = new Coordinates(new Vec3(100, 64, 200), 90, "x");
        // (1,0,0) -> mirror x -> (-1,0,0) -> rotate90 -> (0,0,-1) -> +anchor
        assertEquals(new Vec3(100, 64, 199), c.toAbsolute(new Vec3(1, 0, 0)));
    }

    @Test
    void facingRotatesWithPlan() {
        assertEquals("east", Coordinates.rotateFacing("north", 90));
        assertEquals("south", Coordinates.rotateFacing("east", 90));
        assertEquals("north", Coordinates.rotateFacing("north", 0));
        assertEquals("up", Coordinates.rotateFacing("up", 90));
    }

    @Test
    void boundsClampAndIntersect() {
        Bounds outer = new Bounds(new Vec3(0, 0, 0), new Vec3(10, 10, 10));
        Bounds inner = new Bounds(new Vec3(-5, -5, -5), new Vec3(5, 5, 5));
        assertEquals(new Bounds(new Vec3(0, 0, 0), new Vec3(5, 5, 5)), inner.clamp(outer));
        assertTrue(inner.intersects(outer));
        assertFalse(new Bounds(new Vec3(20, 20, 20), new Vec3(30, 30, 30)).intersects(outer));
    }
}
