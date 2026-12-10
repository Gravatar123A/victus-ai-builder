package com.victus.builder.generators;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.FillSource;
import com.victus.builder.dsl.RoofSpec;
import com.victus.builder.dsl.Vec3;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;

import static com.victus.builder.generators.ParamSpec.optional;
import static com.victus.builder.generators.ParamSpec.required;

/**
 * The standard Victus procedural generator library. Each generator is a small, parameterized function
 * from a section to Build DSL ops. The model composes these instead of hand-placing blocks.
 */
public final class Generators {

    private Generators() {
    }

    public static void registerDefaults(GeneratorRegistry r) {
        r.register(foundationSlab());
        r.register(rectWalls());
        r.register(gableRoof());
        r.register(hipRoof());
        r.register(mansardRoof());
        r.register(dome());
        r.register(spire());
        r.register(battlement());
        r.register(tower());
        r.register(windowBay());
        r.register(archDoor());
        r.register(colonnade());
        r.register(staircase());
        r.register(floorPlate());
        r.register(pillarGrid());
        r.register(tree());
        r.register(road());
        r.register(bridge());
        r.register(ruin());
        r.register(fountain());
        r.register(hedge());
        r.register(terrainBlend());
    }

    // ---- helpers -------------------------------------------------------------

    private static Generator of(String name, List<ParamSpec> params, Function<GenContext, List<BuildOp>> fn) {
        return new Generator() {
            @Override
            public String name() {
                return name;
            }

            @Override
            public List<ParamSpec> params() {
                return params;
            }

            @Override
            public List<BuildOp> generate(GenContext ctx) {
                List<BuildOp> ops = fn.apply(ctx);
                return ops == null ? List.of() : ops;
            }
        };
    }

    private static final List<String> ALL_SIDES = List.of("north", "south", "east", "west");

    private static List<String> gradientKeys(GenContext ctx) {
        List<String> groupKeys = ctx.groupKeys("stone");
        if (groupKeys.size() >= 2) {
            return groupKeys;
        }
        return ctx.keys("gradient", List.of("wall_dark", "wall", "wall_light"));
    }

    // ---- generators ----------------------------------------------------------

    static Generator foundationSlab() {
        return of("foundation_slab", List.of(
                optional("thickness", "int", "slab thickness in blocks (default 2)"),
                optional("material", "paletteKey", "foundation material (default wall)"),
                optional("pad", "int", "extra blocks of foundation around the footprint")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int t = Math.max(1, ctx.i("thickness", 2));
            Bounds base = r.grow(Math.max(0, ctx.i("pad", 0)));
            Bounds slab = new Bounds(base.min(), base.min().add(base.size().x() - 1, t - 1, base.size().z() - 1));
            return List.of(
                    new BuildOp.Fill(slab, ctx.rep("material", "wall", "stone"), null),
                    new BuildOp.Walls(slab, ctx.fill("wall_dark"), ALL_SIDES, 1, null));
        });
    }

    static Generator rectWalls() {
        return of("rect_walls", List.of(
                optional("height", "int", "wall height (default: region height)"),
                optional("thickness", "int", "wall thickness (default 2)"),
                optional("buttresses", "bool", "add exterior buttress columns"),
                optional("bayWidth", "int", "window spacing (default 8)"),
                optional("windowKey", "paletteKey", "window glass palette key")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int h = Math.max(1, ctx.i("height", r.size().y()));
            int t = Math.max(1, ctx.i("thickness", 2));
            Bounds box = new Bounds(r.min(), r.min().add(r.size().x() - 1, h - 1, r.size().z() - 1));
            List<BuildOp> ops = new ArrayList<>();
            ops.add(new BuildOp.Walls(box, ctx.rep("material", "wall", "stone"), ALL_SIDES, t, null));
            ops.add(new BuildOp.Gradient(box, gradientKeys(ctx), "y", null));
            int bandY = box.min().y() + Math.max(1, (int) (h * 3.5 / 5));
            Bounds band = new Bounds(
                    new Vec3(box.min().x(), bandY, box.min().z()),
                    new Vec3(box.max().x(), bandY, box.max().z()));
            ops.add(new BuildOp.Walls(band, ctx.fill("trim"), ALL_SIDES, 1, null));

            String winKey = ctx.s("windowKey", null);
            if (winKey == null && ctx.palette().find("glass_blue") != null) {
                winKey = "glass_blue";
            }
            if (winKey != null && r.size().x() > 4 && r.size().z() > 4) {
                int bay = Math.max(4, ctx.i("bayWidth", 8));
                int midY = box.min().y() + Math.max(3, h / 3);
                for (int x = box.min().x() + 2; x < box.max().x() - 1; x += bay) {
                    ops.add(windowColumn(winKey, x, midY, box.min().z(), box.min().z() + 1));
                    ops.add(windowColumn(winKey, x, midY, box.max().z() - 1, box.max().z()));
                }
                for (int z = box.min().z() + 2; z < box.max().z() - 1; z += bay) {
                    ops.add(windowColumn(winKey, box.min().x(), midY, z, box.min().x() + 1));
                    ops.add(windowColumn(winKey, box.max().x() - 1, midY, z, box.max().x()));
                }
            }

            if (ctx.b("buttresses", false)) {
                List<Vec3> pos = new ArrayList<>();
                int bay = Math.max(4, ctx.i("bayWidth", 8));
                for (int x = box.min().x() + 1; x <= box.max().x() - 1; x += bay) {
                    pos.add(new Vec3(x, box.min().y(), box.min().z() - 1));
                    pos.add(new Vec3(x, box.min().y(), box.max().z() + 1));
                }
                ops.add(new BuildOp.Columns(pos, h, 1, ctx.rep("material", "wall", "stone"),
                        ctx.block("trim", "trim"), null));
            }
            return ops;
        });
    }

    /**
     * A vertical 2-tall glass pane. {@code x}/{@code z} give the wall cell; {@code faceCoord} is the
     * adjacent outside coordinate the board of the wall would occupy (kept for orientation-aware
     * window dressing in later milestones). The pane replaces the wall cell in place.
     */
    private static BuildOp windowColumn(String winKey, int x, int midY, int z, int faceCoord) {
        return new BuildOp.Fill(
                new Bounds(new Vec3(x, midY, z), new Vec3(x, midY + 2, z)),
                FillSource.of(new BlockRef(winKey, java.util.Map.of("waterlogged", false))),
                null);
    }

    static Generator gableRoof() {
        return of("gable_roof", List.of(
                optional("overhang", "int", "eaves overhang (default 1)"),
                optional("ridgeAxis", "string", "x (default) or z"),
                optional("pitch", "number", "roof pitch (default 1.5)"),
                optional("material", "paletteKey", "roof material (default roof)")
        ), ctx -> roofOf(ctx, "gable"));
    }

    static Generator hipRoof() {
        return of("hip_roof", List.of(
                optional("overhang", "int", "eaves overhang (default 1)"),
                optional("pitch", "number", "roof pitch (default 1.5)"),
                optional("material", "paletteKey", "roof material (default roof)")
        ), ctx -> roofOf(ctx, "hip"));
    }

    static Generator mansardRoof() {
        return of("mansard_roof", List.of(
                optional("overhang", "int", "eaves overhang (default 2)"),
                optional("material", "paletteKey", "roof material (default roof)")
        ), ctx -> roofOf(ctx, "mansard"));
    }

    private static List<BuildOp> roofOf(GenContext ctx, String type) {
        Bounds r = ctx.bounds();
        if (r == null) {
            return List.of();
        }
        int overhang = Math.max(0, ctx.i("overhang", 1));
        Bounds region = r.grow(overhang);
        RoofSpec spec = new RoofSpec(
                type,
                region.size(),
                overhang,
                1,
                ctx.s("ridgeAxis", "x"),
                ctx.d("pitch", 1.5),
                true);
        return List.of(
                new BuildOp.Roof(spec, region, ctx.rep("material", "roof", "stone"), ctx.block("trim", "trim")),
                new BuildOp.Line(
                        new Vec3(region.min().x(), region.max().y(), region.min().z() + region.size().z() / 2),
                        new Vec3(region.max().x(), region.max().y(), region.min().z() + region.size().z() / 2),
                        ctx.fill("trim")));
    }

    static Generator dome() {
        return of("dome", List.of(
                optional("radius", "int", "dome radius (default: half the smaller span)"),
                optional("height", "int", "dome height (default = radius)"),
                optional("material", "paletteKey", "dome material (default roof)")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int radius = ctx.i("radius", Math.max(2, Math.min(r.size().x(), r.size().z()) / 2));
            Vec3 center = new Vec3(r.min().x() + r.size().x() / 2, r.min().y(), r.min().z() + r.size().z() / 2);
            int height = ctx.i("height", radius);
            return List.of(
                    new BuildOp.Dome(center, radius, height, false, ctx.rep("material", "roof", "stone")),
                    new BuildOp.Ring(new Vec3(center.x(), center.y() + height - 1, center.z()), 1, 1, "y",
                            ctx.fill("trim")));
        });
    }

    static Generator spire() {
        return of("spire", List.of(
                optional("radius", "int", "base radius (default 3)"),
                optional("height", "int", "spire height (default 20)"),
                optional("material", "paletteKey", "spire material (default roof)")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            Vec3 base = new Vec3(r.min().x() + r.size().x() / 2, r.min().y(), r.min().z() + r.size().z() / 2);
            return List.of(new BuildOp.Cone(base, Math.max(1, ctx.i("radius", 3)),
                    Math.max(3, ctx.i("height", 20)), ctx.rep("material", "roof", "stone")));
        });
    }

    static Generator battlement() {
        return of("battlement", List.of(
                optional("merlonSpacing", "int", "blocks between merlons (default 2)"),
                optional("material", "paletteKey", "wall material (default wall)"),
                optional("trim", "paletteKey", "merlon material (default trim)")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int y = r.max().y();
            List<BuildOp> ops = new ArrayList<>();
            Bounds ring = new Bounds(new Vec3(r.min().x(), y, r.min().z()), new Vec3(r.max().x(), y, r.max().z()));
            ops.add(new BuildOp.Walls(ring, ctx.rep("material", "wall", "stone"), ALL_SIDES, 1, null));
            int sp = Math.max(1, ctx.i("merlonSpacing", 2));
            List<Vec3> merlons = new ArrayList<>();
            for (int x = r.min().x(); x <= r.max().x(); x += sp) {
                merlons.add(new Vec3(x, y + 1, r.min().z()));
                merlons.add(new Vec3(x, y + 1, r.max().z()));
            }
            for (int z = r.min().z(); z <= r.max().z(); z += sp) {
                merlons.add(new Vec3(r.min().x(), y + 1, z));
                merlons.add(new Vec3(r.max().x(), y + 1, z));
            }
            ops.add(new BuildOp.Columns(merlons, 1, 1, ctx.rep("trim", "trim", "stone"), null, null));
            return ops;
        });
    }

    static Generator tower() {
        return of("tower", List.of(
                optional("height", "int", "tower height (default: region height)"),
                optional("size", "int", "footprint size (default: smaller span)"),
                optional("spire", "bool", "add a conical spire"),
                optional("lights", "bool", "add interior lighting"),
                optional("material", "paletteKey", "wall material (default wall)")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int size = Math.max(3, ctx.i("size", Math.min(r.size().x(), r.size().z())));
            int h = Math.max(6, ctx.i("height", r.size().y()));
            Vec3 base = r.min();
            Bounds shaft = new Bounds(base, base.add(size - 1, h - 1, size - 1));
            List<BuildOp> ops = new ArrayList<>();
            ops.add(new BuildOp.HollowBox(shaft, ctx.rep("material", "wall", "stone"), true, false, 1));
            ops.add(new BuildOp.Gradient(shaft, gradientKeys(ctx), "y", null));
            String slit = ctx.palette().find("glass_blue") != null ? "glass_blue" : null;
            if (slit != null) {
                for (int yy : new int[]{h / 3, h * 2 / 3, h - 3}) {
                    int y = base.y() + Math.max(2, yy);
                    ops.add(new BuildOp.Fill(new Bounds(new Vec3(base.x(), y, base.z()),
                            new Vec3(base.x(), y + 1, base.z())), ctx.fill(slit), null));
                    ops.add(new BuildOp.Fill(new Bounds(new Vec3(base.x() + size - 1, y, base.z() + size - 1),
                            new Vec3(base.x() + size - 1, y + 1, base.z() + size - 1)), ctx.fill(slit), null));
                }
            }
            ops.add(new BuildOp.Walls(shaft, ctx.fill("trim"), ALL_SIDES, 1, null));
            if (ctx.b("spire", false)) {
                ops.add(new BuildOp.Cone(new Vec3(base.x() + size / 2, base.y() + h, base.z() + size / 2),
                        Math.max(1, size / 2), Math.max(4, size * 2), ctx.rep("material", "roof", "stone")));
            }
            if (ctx.b("lights", true)) {
                Bounds inner = shaft.grow(-1);
                ops.add(new BuildOp.Light(inner, 6,
                        ctx.block("light", ctx.palette().find("light_block") != null ? "light_block" : "minecraft:lantern"),
                        false));
            }
            return ops;
        });
    }

    static Generator windowBay() {
        return of("window_bay", List.of(
                optional("shape", "string", "lancet (default), rect, or rose"),
                optional("radius", "int", "window radius (default: half the smaller span)"),
                optional("colors", "list", "glass palette keys (rose windows)")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            String shape = ctx.s("shape", "lancet");
            List<String> colors = ctx.keys("colors", List.of(
                    ctx.palette().find("glass_blue") != null ? "glass_blue" : "minecraft:blue_stained_glass_pane"));
            int radius = Math.max(1, ctx.i("radius", Math.min(r.size().x(), r.size().y()) / 2));
            Vec3 center = new Vec3(r.min().x() + r.size().x() / 2, r.min().y() + r.size().y() / 2,
                    r.min().z() + r.size().z() / 2);
            List<BuildOp> ops = new ArrayList<>();
            if ("rose".equals(shape)) {
                ops.add(new BuildOp.Circle(center, radius, "z", ctx.fill(colors.get(0))));
                ops.add(new BuildOp.Ring(center, radius, 1, "z", ctx.fill("trim")));
                if (colors.size() > 1) {
                    ops.add(new BuildOp.Ring(center, radius / 2, 1, "z", ctx.fill(colors.get(colors.size() - 1))));
                }
            } else if ("rect".equals(shape)) {
                ops.add(new BuildOp.Fill(r, ctx.fill(colors.get(0)), null));
                ops.add(new BuildOp.Walls(r, ctx.fill("trim"), ALL_SIDES, 1, null));
            } else {
                ops.add(new BuildOp.Arch(center, radius, radius, 1, "x", ctx.fill(colors.get(0))));
                ops.add(new BuildOp.Fill(r, ctx.fill(colors.get(0)), null));
                ops.add(new BuildOp.Walls(r, ctx.fill("trim"), ALL_SIDES, 1, null));
            }
            return ops;
        });
    }

    static Generator archDoor() {
        return of("arch_door", List.of(
                optional("radius", "int", "arch radius (default 2)"),
                optional("width", "int", "arch width (default = radius)"),
                optional("material", "paletteKey", "framing material (default trim)"),
                optional("door", "paletteKey", "door material")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            Vec3 at = ctx.v("at");
            Vec3 center = at != null ? at : new Vec3(r.min().x() + r.size().x() / 2, r.min().y(),
                    r.min().z() + r.size().z() / 2);
            int radius = Math.max(1, ctx.i("radius", 2));
            List<BuildOp> ops = new ArrayList<>();
            ops.add(new BuildOp.Arch(center, radius, radius, 2, "z", ctx.rep("material", "trim", "stone")));
            ops.add(new BuildOp.Erase(
                    new Bounds(center.add(-radius, 0, -1), center.add(radius, radius * 2, 1)),
                    com.victus.builder.dsl.Selector.empty(), "minecraft:air"));
            String door = ctx.s("door", ctx.palette().find("door") != null ? "door" : null);
            if (door != null) {
                ops.add(new BuildOp.Set(center.add(0, 0, 1), ctx.fill(door)));
            }
            return ops;
        });
    }

    static Generator colonnade() {
        return of("colonnade", List.of(
                optional("spacing", "int", "column spacing (default 4)"),
                optional("height", "int", "column height (default region height)"),
                optional("style", "string", "plain (default) or flying"),
                optional("material", "paletteKey", "column material (default column)"),
                optional("trim", "paletteKey", "capital macro material (default trim)")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int h = Math.max(2, ctx.i("height", r.size().y()));
            int sp = Math.max(2, ctx.i("spacing", 4));
            List<Vec3> positions = new ArrayList<>();
            for (int x = r.min().x(); x <= r.max().x(); x += sp) {
                positions.add(new Vec3(x, r.min().y(), r.min().z()));
                if (r.size().z() > 1) {
                    positions.add(new Vec3(x, r.min().y(), r.max().z()));
                }
            }
            List<BuildOp> ops = new ArrayList<>();
            ops.add(new BuildOp.Columns(positions, h, 1, ctx.rep("material", "column", "stone"),
                    ctx.block("trim", "trim"), null));
            if ("flying".equals(ctx.s("style", "plain"))) {
                for (Vec3 p : positions) {
                    ops.add(new BuildOp.Arch(new Vec3(p.x(), p.y() + h - Math.max(3, h / 3), p.z()),
                            2, 2, 2, "x", ctx.rep("material", "wall", "stone")));
                }
            }
            return ops;
        });
    }

    static Generator staircase() {
        return of("staircase", List.of(
                optional("steps", "int", "number of steps (default region height)"),
                optional("material", "paletteKey", "step material (default column)"),
                optional("step", "paletteKey", "stair block palette key")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int steps = Math.max(1, ctx.i("steps", r.size().y()));
            Vec3 from = r.min();
            Vec3 to = r.min().add(Math.max(1, r.size().x() - 1), steps, 0);
            return List.of(new BuildOp.Stairs(from, to, ctx.rep("material", "column", "stone"),
                    ctx.block("step", ctx.palette().find("stair") != null ? "stair" : "minecraft:stone_stairs")));
        });
    }

    static Generator floorPlate() {
        return of("floor_plate", List.of(
                optional("material", "paletteKey", "floor material (default floor)"),
                optional("columns", "bool", "add interior columns"),
                optional("pews", "bool", "add rows of seating"),
                optional("altar", "bool", "add an altar at the far end")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int y = r.min().y();
            Bounds floor = new Bounds(new Vec3(r.min().x(), y, r.min().z()),
                    new Vec3(r.max().x(), y, r.max().z()));
            List<BuildOp> ops = new ArrayList<>();
            ops.add(new BuildOp.Fill(floor, ctx.rep("material", "floor", "stone"), null));
            ops.add(new BuildOp.Walls(floor, ctx.fill("wall_dark"), ALL_SIDES, 1, null));
            if (ctx.b("columns", false) && r.size().x() > 6) {
                List<Vec3> pos = new ArrayList<>();
                for (int z = r.min().z() + 4; z <= r.max().z() - 2; z += 8) {
                    pos.add(new Vec3(r.min().x() + 2, y + 1, z));
                    pos.add(new Vec3(r.max().x() - 2, y + 1, z));
                }
                ops.add(new BuildOp.Columns(pos, Math.max(3, r.size().y() - 1), 1,
                        ctx.rep("material", "column", "stone"), ctx.block("trim", "trim"), null));
                ops.add(new BuildOp.Light(floor.translate(new Vec3(0, Math.max(3, r.size().y() - 1), 0)),
                        8, ctx.block("light", "minecraft:lantern"), false));
            }
            if (ctx.b("pews", false)) {
                for (int z = r.min().z() + 3; z <= r.max().z() - 3; z += 3) {
                    ops.add(new BuildOp.Line(new Vec3(r.min().x() + 2, y + 1, z),
                            new Vec3(r.max().x() - 2, y + 1, z), ctx.fill("pew")));
                }
            }
            if (ctx.b("altar", false)) {
                Bounds altar = new Bounds(new Vec3(r.min().x() + 2, y + 1, r.max().z() - 4),
                        new Vec3(r.max().x() - 2, y + 1, r.max().z() - 2));
                ops.add(new BuildOp.Fill(altar, ctx.fill("trim"), null));
                ops.add(new BuildOp.Set(new Vec3(altar.min().x() + altar.size().x() / 2, y + 2, altar.min().z() + 1),
                        ctx.fill("trim")));
            }
            return ops;
        });
    }

    static Generator pillarGrid() {
        return of("pillar_grid", List.of(
                optional("spacing", "int", "grid spacing (default 6)"),
                optional("height", "int", "pillar height (default region height)"),
                optional("material", "paletteKey", "pillar material (default column)")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int sp = Math.max(2, ctx.i("spacing", 6));
            int h = Math.max(2, ctx.i("height", r.size().y()));
            List<Vec3> pos = new ArrayList<>();
            for (int x = r.min().x(); x <= r.max().x(); x += sp) {
                for (int z = r.min().z(); z <= r.max().z(); z += sp) {
                    pos.add(new Vec3(x, r.min().y(), z));
                }
            }
            return List.of(new BuildOp.Columns(pos, h, 1, ctx.rep("material", "column", "stone"),
                    ctx.block("trim", "trim"), null));
        });
    }

    static Generator tree() {
        return of("tree", List.of(
                optional("species", "string", "oak (default), spruce, birch, jungle"),
                optional("height", "int", "trunk height (default 7)"),
                optional("canopy", "int", "canopy radius (default 3)"),
                optional("trunk", "paletteKey", "trunk material"),
                optional("leaves", "paletteKey", "leaves material")
        ), ctx -> {
            Bounds r = ctx.bounds();
            Vec3 base = r != null ? r.min() : ctx.v("at");
            if (base == null) {
                return List.of();
            }
            String species = ctx.s("species", "oak");
            int h = Math.max(3, ctx.i("height", 7));
            int rad = Math.max(2, ctx.i("canopy", 3));
            String trunkKey = ctx.s("trunk", ctx.palette().find("trunk") != null ? "trunk" : "minecraft:" + species + "_log");
            String leavesKey = ctx.s("leaves", ctx.palette().find("leaves") != null ? "leaves" : "minecraft:" + species + "_leaves");
            List<BuildOp> ops = new ArrayList<>();
            ops.add(new BuildOp.Columns(List.of(base), h, 1, ctx.fill(trunkKey), null, null));
            Vec3 top = base.add(0, h - 1, 0);
            if ("spruce".equals(species)) {
                ops.add(new BuildOp.Cone(top, rad, h, ctx.fill(leavesKey)));
            } else {
                ops.add(new BuildOp.Sphere(top, rad, false, ctx.fill(leavesKey)));
                ops.add(new BuildOp.Sphere(top.add(0, rad / 2, 0), Math.max(1, rad - 1), false, ctx.fill(leavesKey)));
            }
            return ops;
        });
    }

    static Generator road() {
        return of("road", List.of(
                optional("width", "int", "road width (default 5)"),
                optional("material", "paletteKey", "road surface (default floor)"),
                optional("edge", "paletteKey", "edge material (default trim)")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int y = r.min().y();
            Bounds surface = new Bounds(new Vec3(r.min().x(), y, r.min().z()),
                    new Vec3(r.max().x(), y, r.max().z()));
            return List.of(
                    new BuildOp.Fill(surface, ctx.rep("material", "floor", "stone"), null),
                    new BuildOp.Walls(surface, ctx.fill("edge"), ALL_SIDES, 1, null));
        });
    }

    static Generator bridge() {
        return of("bridge", List.of(
                optional("width", "int", "deck width (default 5)"),
                optional("material", "paletteKey", "deck material (default floor)"),
                optional("rail", "paletteKey", "railing material (default trim)"),
                optional("arches", "int", "number of support arches (default 3)")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int y = r.min().y() + r.size().y() - 1;
            int width = Math.min(r.size().z(), Math.max(3, ctx.i("width", 5)));
            int zMid = r.min().z() + (r.size().z() - width) / 2;
            Bounds deck = new Bounds(new Vec3(r.min().x(), y, zMid),
                    new Vec3(r.max().x(), y, zMid + width - 1));
            List<BuildOp> ops = new ArrayList<>();
            ops.add(new BuildOp.Fill(deck, ctx.rep("material", "floor", "stone"), null));
            ops.add(new BuildOp.Line(new Vec3(r.min().x(), y + 1, deck.min().z()),
                    new Vec3(r.max().x(), y + 1, deck.min().z()), ctx.fill("rail")));
            ops.add(new BuildOp.Line(new Vec3(r.min().x(), y + 1, deck.max().z()),
                    new Vec3(r.max().x(), y + 1, deck.max().z()), ctx.fill("rail")));
            int arches = Math.max(1, ctx.i("arches", 3));
            int span = Math.max(1, r.size().x() / arches);
            for (int i = 0; i < arches; i++) {
                int cx = r.min().x() + span / 2 + i * span;
                ops.add(new BuildOp.Arch(new Vec3(cx, r.min().y(), zMid + width / 2), span / 2,
                        width / 2, 1, "z", ctx.rep("material", "wall", "stone")));
            }
            return ops;
        });
    }

    static Generator ruin() {
        return of("ruin", List.of(
                optional("material", "paletteKey", "wall material (default wall)"),
                optional("brokenness", "int", "0-100, how ruined (default 40)"),
                optional("seed", "int", "deterministic seed")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int h = Math.max(2, r.size().y());
            List<BuildOp> ops = new ArrayList<>();
            ops.add(new BuildOp.Walls(r, ctx.rep("material", "wall", "stone"), ALL_SIDES, 1, null));
            ops.add(new BuildOp.Gradient(r, gradientKeys(ctx), "y", null));
            // carve gaps to look ruined
            int broken = Math.max(0, Math.min(100, ctx.i("brokenness", 40)));
            int gaps = Math.max(1, (int) Math.round(r.size().x() * r.size().z() * broken / 100.0 / 8.0));
            for (int i = 0; i < gaps; i++) {
                int x = r.min().x() + (i * 3) % Math.max(1, r.size().x());
                int z = r.min().z() + (i * 5) % Math.max(1, r.size().z());
                int top = r.min().y() + Math.max(1, h - (i % Math.max(1, h)));
                ops.add(new BuildOp.Erase(new Bounds(new Vec3(x, r.min().y(), z), new Vec3(x, top, z)),
                        com.victus.builder.dsl.Selector.empty(), "minecraft:air"));
            }
            return ops;
        });
    }

    static Generator fountain() {
        return of("fountain", List.of(
                optional("radius", "int", "basin radius (default 3)"),
                optional("material", "paletteKey", "basin material (default trim)"),
                optional("water", "paletteKey", "water material (default water)")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            Vec3 center = new Vec3(r.min().x() + r.size().x() / 2, r.min().y(), r.min().z() + r.size().z() / 2);
            int radius = Math.max(2, ctx.i("radius", 3));
            String water = ctx.s("water", ctx.palette().find("water") != null ? "water" : "minecraft:water");
            List<BuildOp> ops = new ArrayList<>();
            ops.add(new BuildOp.Ring(center, radius, 1, "y", ctx.rep("material", "trim", "stone")));
            ops.add(new BuildOp.Fill(new Bounds(center.add(-radius + 1, 0, -radius + 1),
                    center.add(radius - 1, 0, radius - 1)), ctx.fill(water), null));
            ops.add(new BuildOp.Columns(List.of(center.add(0, 1, 0)), 2, 1, ctx.rep("material", "trim", "stone"),
                    null, null));
            ops.add(new BuildOp.Dome(center.add(0, 3, 0), 1, 1, false, ctx.fill("water")));
            return ops;
        });
    }

    static Generator hedge() {
        return of("hedge", List.of(
                optional("height", "int", "hedge height (default 2)"),
                optional("leaves", "paletteKey", "hedge material (default leaves)")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            int h = Math.max(1, ctx.i("height", 2));
            Bounds box = new Bounds(r.min(), r.min().add(r.size().x() - 1, h - 1, r.size().z() - 1));
            String leaves = ctx.s("leaves", ctx.palette().find("leaves") != null ? "leaves" : "minecraft:oak_leaves");
            return List.of(new BuildOp.Fill(box, ctx.fill(leaves), null));
        });
    }

    static Generator terrainBlend() {
        return of("terrain_blend", List.of(
                optional("mode", "string", "blend (default), flatten, smooth, raise, lower, carve"),
                optional("target", "int", "target ground level"),
                optional("layers", "list", "surface block palette keys")
        ), ctx -> {
            Bounds r = ctx.bounds();
            if (r == null) {
                return List.of();
            }
            List<BlockRef> layers = new ArrayList<>();
            for (String k : ctx.keys("layers", List.of("wall", "wall_dark"))) {
                layers.add(new BlockRef(k));
            }
            return List.of(new BuildOp.Terraform(r, ctx.s("mode", "blend"), ctx.i("target", r.min().y()), layers));
        });
    }
}
