package com.victus.builder.dsl;

import java.util.List;
import java.util.Map;

/**
 * The Build DSL operation set, as a sealed hierarchy of records. Mirrors
 * {@code spec/build-dsl.v1.schema.json} one-to-one. Coordinates are relative to the plan anchor.
 *
 * <p>Each record omits the {@code op} tag; the tag lives in {@link BuildOps#tagOf(BuildOp)} and is
 * applied by the JSON adapter on serialization.</p>
 */
public sealed interface BuildOp
        permits BuildOp.Set, BuildOp.Fill, BuildOp.HollowBox, BuildOp.Walls, BuildOp.Line,
                BuildOp.Polyline, BuildOp.Circle, BuildOp.Ring, BuildOp.Sphere, BuildOp.Ellipsoid,
                BuildOp.Cylinder, BuildOp.Cone, BuildOp.Pyramid, BuildOp.Dome, BuildOp.Torus,
                BuildOp.Arch, BuildOp.Stairs, BuildOp.SpiralStairs, BuildOp.Columns, BuildOp.Roof,
                BuildOp.Replace, BuildOp.Gradient, BuildOp.Noise, BuildOp.WeightedRandom,
                BuildOp.Repeat, BuildOp.Mirror, BuildOp.Rotate, BuildOp.Stamp, BuildOp.Sign,
                BuildOp.Banner, BuildOp.ItemFrame, BuildOp.Container, BuildOp.Light,
                BuildOp.Terraform, BuildOp.Erase, BuildOp.Group {

    // ---- atomic writes -------------------------------------------------------

    record Set(Vec3 at, FillSource block) implements BuildOp { }

    record Fill(Bounds region, FillSource block, Selector replace) implements BuildOp { }

    record HollowBox(Bounds region, FillSource block, Boolean floor, Boolean ceiling, Integer thickness)
            implements BuildOp { }

    record Walls(Bounds region, FillSource block, List<String> sides, Integer thickness, Integer height)
            implements BuildOp { }

    // ---- lines & curves ------------------------------------------------------

    record Line(Vec3 from, Vec3 to, FillSource block) implements BuildOp { }

    record Polyline(List<Vec3> points, Boolean closed, FillSource block) implements BuildOp { }

    record Circle(Vec3 center, int radius, String axis, FillSource block) implements BuildOp { }

    record Ring(Vec3 center, int radius, Integer thickness, String axis, FillSource block)
            implements BuildOp { }

    record Arch(Vec3 center, int radius, Integer width, Integer depth, String axis, FillSource block)
            implements BuildOp { }

    // ---- volumes -------------------------------------------------------------

    record Sphere(Vec3 center, int radius, Boolean hollow, FillSource block) implements BuildOp { }

    record Ellipsoid(Vec3 center, Vec3 radii, Boolean hollow, FillSource block) implements BuildOp { }

    record Cylinder(Vec3 center, int radius, int height, Boolean hollow, String axis, FillSource block)
            implements BuildOp { }

    record Cone(Vec3 center, int radius, int height, FillSource block) implements BuildOp { }

    record Pyramid(Bounds region, Boolean hollow, FillSource block) implements BuildOp { }

    record Dome(Vec3 center, int radius, Integer height, Boolean hollow, FillSource block)
            implements BuildOp { }

    record Torus(Vec3 center, int major, int minor, String axis, FillSource block) implements BuildOp { }

    // ---- structures ----------------------------------------------------------

    record Stairs(Vec3 from, Vec3 to, FillSource block, BlockRef stepBlock) implements BuildOp { }

    record SpiralStairs(Vec3 center, int radius, int height, FillSource block, BlockRef stepBlock)
            implements BuildOp { }

    record Columns(List<Vec3> positions, int height, Integer thickness, FillSource block,
                   BlockRef capital, BlockRef base) implements BuildOp { }

    record Roof(RoofSpec roof, Bounds region, FillSource block, BlockRef trim) implements BuildOp { }

    // ---- palettes & selection ------------------------------------------------

    record Replace(Selector selector, FillSource with, Bounds region) implements BuildOp { }

    record Gradient(Bounds region, List<String> keys, String axis, Selector replace) implements BuildOp { }

    record Noise(Bounds region, List<String> keys, Double scale, Integer seed, Selector replace)
            implements BuildOp { }

    record WeightedRandom(Bounds region, List<Palette.Entry> entries, Integer seed, Selector replace)
            implements BuildOp { }

    // ---- combinators ---------------------------------------------------------

    record Repeat(List<BuildOp> ops, int count, Vec3 step) implements BuildOp { }

    record Mirror(List<BuildOp> ops, String axis, Vec3 origin, Boolean copy) implements BuildOp { }

    record Rotate(List<BuildOp> ops, int degrees, Vec3 origin) implements BuildOp { }

    record Stamp(String name, Vec3 at, Integer rotation, String mirror, Map<String, Object> params)
            implements BuildOp { }

    // ---- safe interactive subset ---------------------------------------------

    record Sign(Vec3 at, String facing, BlockRef block, List<String> lines, String type)
            implements BuildOp { }

    record Banner(Vec3 at, String color, List<Map<String, Object>> patterns, String facing)
            implements BuildOp { }

    record ItemFrame(Vec3 at, String facing, Boolean glowing, String item) implements BuildOp { }

    record Container(Vec3 at, String kind, String facing, String loot) implements BuildOp { }

    // ---- passes & misc -------------------------------------------------------

    record Light(Bounds region, Integer spacing, BlockRef block, Boolean skyLightOnly) implements BuildOp { }

    record Terraform(Bounds region, String mode, Integer target, List<BlockRef> layers) implements BuildOp { }

    record Erase(Bounds region, Selector selector, String to) implements BuildOp { }

    record Group(String name, List<BuildOp> ops) implements BuildOp { }
}
