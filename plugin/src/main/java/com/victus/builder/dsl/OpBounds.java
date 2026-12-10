package com.victus.builder.dsl;

import java.util.List;

/**
 * Relative bounding box of an op, in plan space, without applying plan rotation/mirror. Used by the
 * validator and compiler so both agree on what a given op touches. Pure combinators (repeat/mirror/
 * rotate/group) report the union of their children's boxes.
 */
public final class OpBounds {

    private OpBounds() {
    }

    public static Bounds of(BuildOp op) {
        return switch (op) {
            case BuildOp.Set o -> Bounds.single(o.at());
            case BuildOp.Fill o -> o.region();
            case BuildOp.HollowBox o -> o.region();
            case BuildOp.Walls o -> o.region();
            case BuildOp.Line o -> Bounds.of(o.from(), o.to());
            case BuildOp.Polyline o -> fromPoints(o.points());
            case BuildOp.Circle o -> disc(o.center(), o.radius(), o.axis());
            case BuildOp.Ring o -> disc(o.center(), o.radius(), o.axis());
            case BuildOp.Sphere o -> Bounds.single(o.center()).grow(o.radius());
            case BuildOp.Ellipsoid o -> new Bounds(o.center().subtract(o.radii()), o.center().add(o.radii()));
            case BuildOp.Cylinder o -> cylinder(o.center(), o.radius(), o.height(), o.axis());
            case BuildOp.Cone o -> cylinder(o.center(), o.radius(), o.height(), "y");
            case BuildOp.Pyramid o -> o.region();
            case BuildOp.Dome o -> new Bounds(
                    o.center().add(-o.radius(), 0, -o.radius()),
                    o.center().add(o.radius(), o.height() == null ? o.radius() : o.height(), o.radius()));
            case BuildOp.Torus o -> Bounds.single(o.center()).grow(o.major() + o.minor());
            case BuildOp.Arch o -> arch(o.center(), o.radius(), o.width() == null ? 1 : o.width(),
                    o.depth() == null ? 2 : o.depth(), o.axis());
            case BuildOp.Stairs o -> Bounds.of(o.from(), o.to());
            case BuildOp.SpiralStairs o -> new Bounds(
                    o.center().add(-o.radius(), 0, -o.radius()),
                    o.center().add(o.radius(), o.height(), o.radius()));
            case BuildOp.Columns o -> fromPoints(o.positions()).grow(o.thickness() == null ? 0 : o.thickness() - 1)
                    .include(fromPoints(o.positions()).translate(new Vec3(0, o.height(), 0)));
            case BuildOp.Roof o -> o.region();
            case BuildOp.Replace o -> o.region() != null ? o.region()
                    : (o.selector() != null && o.selector().region() != null ? o.selector().region() : null);
            case BuildOp.Gradient o -> o.region();
            case BuildOp.Noise o -> o.region();
            case BuildOp.WeightedRandom o -> o.region();
            case BuildOp.Repeat o -> {
                Bounds base = union(o.ops());
                if (base == null) {
                    yield null;
                }
                Vec3 last = o.step().mul(Math.max(0, o.count() - 1));
                yield base.include(base.translate(last));
            }
            case BuildOp.Mirror o -> {
                Bounds base = union(o.ops());
                if (base == null || !Boolean.TRUE.equals(o.copy())) {
                    yield base;
                }
                Vec3 origin = o.origin() == null ? Vec3.ZERO : o.origin();
                // reflect base about the plane through origin
                Vec3 a = reflect(base.min(), origin, o.axis());
                Vec3 b = reflect(base.max(), origin, o.axis());
                yield base.include(Bounds.of(a, b));
            }
            case BuildOp.Rotate o -> union(o.ops());
            case BuildOp.Stamp o -> Bounds.single(o.at());
            case BuildOp.Sign o -> Bounds.single(o.at());
            case BuildOp.Banner o -> Bounds.single(o.at());
            case BuildOp.ItemFrame o -> Bounds.single(o.at());
            case BuildOp.Container o -> Bounds.single(o.at());
            case BuildOp.Light o -> o.region();
            case BuildOp.Terraform o -> o.region();
            case BuildOp.Erase o -> o.region() != null ? o.region()
                    : (o.selector() != null ? o.selector().region() : null);
            case BuildOp.Group o -> union(o.ops());
        };
    }

    public static Bounds union(List<BuildOp> ops) {
        Bounds acc = null;
        if (ops != null) {
            for (BuildOp op : ops) {
                Bounds b = of(op);
                if (b != null) {
                    acc = acc == null ? b : acc.include(b);
                }
            }
        }
        return acc;
    }

    private static Vec3 reflect(Vec3 p, Vec3 origin, String axis) {
        return switch (axis == null ? "none" : axis) {
            case "x" -> new Vec3(2 * origin.x() - p.x(), p.y(), p.z());
            case "z" -> new Vec3(p.x(), p.y(), 2 * origin.z() - p.z());
            default -> p;
        };
    }

    private static Bounds fromPoints(List<Vec3> pts) {
        if (pts == null || pts.isEmpty()) {
            return null;
        }
        Vec3 min = pts.get(0);
        Vec3 max = pts.get(0);
        for (Vec3 p : pts) {
            min = min.min(p);
            max = max.max(p);
        }
        return new Bounds(min, max);
    }

    private static Bounds disc(Vec3 center, int radius, String axis) {
        int r = Math.abs(radius);
        return switch (axis == null ? "y" : axis) {
            case "x" -> new Bounds(center.add(0, -r, -r), center.add(0, r, r));
            case "z" -> new Bounds(center.add(-r, -r, 0), center.add(r, r, 0));
            default -> new Bounds(center.add(-r, 0, -r), center.add(r, 0, r));
        };
    }

    private static Bounds cylinder(Vec3 center, int radius, int height, String axis) {
        int r = Math.abs(radius);
        return switch (axis == null ? "y" : axis) {
            case "x" -> new Bounds(center.add(0, -r, -r), center.add(height, r, r));
            case "z" -> new Bounds(center.add(-r, -r, 0), center.add(r, r, height));
            default -> new Bounds(center, center.add(0, height, 0)).grow(r);
        };
    }

    private static Bounds arch(Vec3 center, int radius, int width, int depth, String axis) {
        int r = Math.abs(radius);
        int w = Math.abs(width);
        int d = Math.abs(depth);
        return switch (axis == null ? "x" : axis) {
            case "z" -> new Bounds(center.add(-w, 0, -d), center.add(w, r, d));
            default -> new Bounds(center.add(-d, 0, -w), center.add(d, r, w));
        };
    }
}
