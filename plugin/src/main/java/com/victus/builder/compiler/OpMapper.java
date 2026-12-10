package com.victus.builder.compiler;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.Selector;
import com.victus.builder.dsl.Vec3;

import java.util.List;
import java.util.Map;

/**
 * Rewrites the coordinates (and facing/axis) of a single op through a {@link Mapper}. Combinators
 * are expanded by {@link DslCompiler} before this runs, but are handled here defensively.
 */
public final class OpMapper {

    private OpMapper() {
    }

    public static BuildOp map(BuildOp op, Mapper m) {
        return switch (op) {
            case BuildOp.Set o -> new BuildOp.Set(m.point(o.at()), o.block());
            case BuildOp.Fill o -> new BuildOp.Fill(region(o.region(), m), o.block(), sel(o.replace(), m));
            case BuildOp.HollowBox o ->
                    new BuildOp.HollowBox(region(o.region(), m), o.block(), o.floor(), o.ceiling(), o.thickness());
            case BuildOp.Walls o ->
                    new BuildOp.Walls(region(o.region(), m), o.block(), o.sides(), o.thickness(), o.height());
            case BuildOp.Line o -> new BuildOp.Line(m.point(o.from()), m.point(o.to()), o.block());
            case BuildOp.Polyline o -> new BuildOp.Polyline(points(o.points(), m), o.closed(), o.block());
            case BuildOp.Circle o -> new BuildOp.Circle(m.point(o.center()), o.radius(), m.axis(o.axis()), o.block());
            case BuildOp.Ring o ->
                    new BuildOp.Ring(m.point(o.center()), o.radius(), o.thickness(), m.axis(o.axis()), o.block());
            case BuildOp.Sphere o -> new BuildOp.Sphere(m.point(o.center()), o.radius(), o.hollow(), o.block());
            case BuildOp.Ellipsoid o ->
                    new BuildOp.Ellipsoid(m.point(o.center()), o.radii(), o.hollow(), o.block());
            case BuildOp.Cylinder o -> new BuildOp.Cylinder(m.point(o.center()), o.radius(), o.height(),
                    o.hollow(), m.axis(o.axis()), o.block());
            case BuildOp.Cone o -> new BuildOp.Cone(m.point(o.center()), o.radius(), o.height(), o.block());
            case BuildOp.Pyramid o -> new BuildOp.Pyramid(region(o.region(), m), o.hollow(), o.block());
            case BuildOp.Dome o ->
                    new BuildOp.Dome(m.point(o.center()), o.radius(), o.height(), o.hollow(), o.block());
            case BuildOp.Torus o ->
                    new BuildOp.Torus(m.point(o.center()), o.major(), o.minor(), m.axis(o.axis()), o.block());
            case BuildOp.Arch o -> new BuildOp.Arch(m.point(o.center()), o.radius(), o.width(), o.depth(),
                    m.axis(o.axis()), o.block());
            case BuildOp.Stairs o -> new BuildOp.Stairs(m.point(o.from()), m.point(o.to()), o.block(),
                    block(o.stepBlock(), m));
            case BuildOp.SpiralStairs o -> new BuildOp.SpiralStairs(m.point(o.center()), o.radius(), o.height(),
                    o.block(), block(o.stepBlock(), m));
            case BuildOp.Columns o -> new BuildOp.Columns(points(o.positions(), m), o.height(), o.thickness(),
                    o.block(), block(o.capital(), m), block(o.base(), m));
            case BuildOp.Roof o -> new BuildOp.Roof(o.roof(), region(o.region(), m), o.block(), block(o.trim(), m));
            case BuildOp.Replace o ->
                    new BuildOp.Replace(sel(o.selector(), m), o.with(), o.region() == null ? null : region(o.region(), m));
            case BuildOp.Gradient o ->
                    new BuildOp.Gradient(region(o.region(), m), o.keys(), m.axis(o.axis()), sel(o.replace(), m));
            case BuildOp.Noise o ->
                    new BuildOp.Noise(region(o.region(), m), o.keys(), o.scale(), o.seed(), sel(o.replace(), m));
            case BuildOp.WeightedRandom o ->
                    new BuildOp.WeightedRandom(region(o.region(), m), o.entries(), o.seed(), sel(o.replace(), m));
            case BuildOp.Repeat o -> new BuildOp.Repeat(mapAll(o.ops(), m), o.count(), o.step());
            case BuildOp.Mirror o ->
                    new BuildOp.Mirror(mapAll(o.ops(), m), o.axis(), o.origin() == null ? null : m.point(o.origin()), o.copy());
            case BuildOp.Rotate o ->
                    new BuildOp.Rotate(mapAll(o.ops(), m), o.degrees(), o.origin() == null ? null : m.point(o.origin()));
            case BuildOp.Stamp o -> new BuildOp.Stamp(o.name(), m.point(o.at()), o.rotation(), o.mirror(), o.params());
            case BuildOp.Sign o ->
                    new BuildOp.Sign(m.point(o.at()), m.facing(o.facing()), block(o.block(), m), o.lines(), o.type());
            case BuildOp.Banner o ->
                    new BuildOp.Banner(m.point(o.at()), o.color(), o.patterns(), m.facing(o.facing()));
            case BuildOp.ItemFrame o ->
                    new BuildOp.ItemFrame(m.point(o.at()), m.facing(o.facing()), o.glowing(), o.item());
            case BuildOp.Container o ->
                    new BuildOp.Container(m.point(o.at()), o.kind(), m.facing(o.facing()), o.loot());
            case BuildOp.Light o ->
                    new BuildOp.Light(region(o.region(), m), o.spacing(), block(o.block(), m), o.skyLightOnly());
            case BuildOp.Terraform o -> new BuildOp.Terraform(region(o.region(), m), o.mode(), o.target(), o.layers());
            case BuildOp.Erase o ->
                    new BuildOp.Erase(o.region() == null ? null : region(o.region(), m), sel(o.selector(), m), o.to());
            case BuildOp.Group o -> new BuildOp.Group(o.name(), mapAll(o.ops(), m));
        };
    }

    private static List<BuildOp> mapAll(List<BuildOp> ops, Mapper m) {
        if (ops == null) {
            return List.of();
        }
        return ops.stream().map(o -> OpMapper.map(o, m)).toList();
    }

    private static Bounds region(Bounds b, Mapper m) {
        if (b == null) {
            return null;
        }
        return Bounds.of(m.point(b.min()), m.point(b.max()));
    }

    private static List<Vec3> points(List<Vec3> pts, Mapper m) {
        if (pts == null) {
            return List.of();
        }
        return pts.stream().map(m::point).toList();
    }

    private static BlockRef block(BlockRef ref, Mapper m) {
        if (ref == null) {
            return null;
        }
        Map<String, Object> state = ref.state();
        if (state == null || state.isEmpty()) {
            return ref;
        }
        var mapped = new java.util.LinkedHashMap<String, Object>(state);
        if (mapped.containsKey("facing")) {
            mapped.put("facing", m.facing(String.valueOf(mapped.get("facing"))));
        }
        if (mapped.containsKey("axis")) {
            mapped.put("axis", m.axis(String.valueOf(mapped.get("axis"))));
        }
        return ref.withState(mapped);
    }

    private static Selector sel(Selector s, Mapper m) {
        if (s == null) {
            return null;
        }
        return new Selector(
                s.blocks(),
                s.tag(),
                s.region() == null ? null : region(s.region(), m),
                s.facing() == null ? null : m.facing(s.facing()),
                s.half(),
                s.heightRange(),
                s.outerLayer(),
                s.interior(),
                s.paletteKey(),
                s.matchState());
    }
}
