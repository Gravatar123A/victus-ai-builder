package com.victus.builder.validator;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.Vec3;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RegionBoxesTest {

    private static Bounds box(int x0, int y0, int z0, int x1, int y1, int z1) {
        return Bounds.of(new Vec3(x0, y0, z0), new Vec3(x1, y1, z1));
    }

    @Test
    void parsesAndOrdersCorners() {
        RegionBoxes.Box b = RegionBoxes.Box.parse("world:10,70,10:0,60,0");
        assertEquals("world", b.world());
        assertEquals(0, b.minX());
        assertEquals(10, b.maxX());
        assertEquals(60, b.minY());
        assertEquals(70, b.maxY());
    }

    @Test
    void detectsIntersectionInMatchingWorldOnly() {
        RegionBoxes.Box b = RegionBoxes.Box.parse("world:0,60,0:100,80,100");
        assertTrue(b.intersects("world", box(50, 65, 50, 60, 66, 60)));
        assertFalse(b.intersects("world_nether", box(50, 65, 50, 60, 66, 60)));
        assertFalse(b.intersects("world", box(200, 65, 200, 210, 66, 210)));
        // touching the edge still counts as an overlap
        assertTrue(b.intersects("world", box(100, 80, 100, 110, 90, 110)));
    }

    @Test
    void rejectsMalformedSpecs() {
        assertThrows(IllegalArgumentException.class, () -> RegionBoxes.Box.parse("world:1,2,3"));
        assertThrows(IllegalArgumentException.class, () -> RegionBoxes.Box.parse("world:1,2:3,4,5,6"));
        assertThrows(IllegalArgumentException.class, () -> RegionBoxes.Box.parse(":1,2,3:4,5,6"));
        assertThrows(IllegalArgumentException.class, () -> RegionBoxes.Box.parse("world:a,b,c:4,5,6"));
    }

    @Test
    void parseAllSkipsBadEntries() {
        List<RegionBoxes.Box> boxes = RegionBoxes.parseAll(List.of(
                "world:0,0,0:10,10,10", "garbage", "nether:5,5,5:6,6,6"));
        assertEquals(2, boxes.size());
        assertTrue(RegionBoxes.anyIntersects(boxes, "world", box(1, 1, 1, 2, 2, 2)));
        assertTrue(RegionBoxes.anyIntersects(boxes, "nether", box(5, 5, 5, 5, 5, 5)));
        assertFalse(RegionBoxes.anyIntersects(boxes, "world", box(100, 1, 1, 101, 2, 2)));
    }
}
