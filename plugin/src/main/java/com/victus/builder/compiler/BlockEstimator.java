package com.victus.builder.compiler;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.FillSource;
import com.victus.builder.dsl.Vec3;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Conservative block/material estimator. Runs over already-flattened ops (absolute coords) so the UI
 * and the quota system can show a cost estimate <em>before</em> the job runs. Exact counts come from
 * the executor at placement time (Milestone 2); this is an upper-bound estimate that never undercounts
 * a volume op.
 */
public final class BlockEstimator {

    private BlockEstimator() {
    }

    public static long estimateOp(BuildOp op) {
        return switch (op) {
            case BuildOp.Set o -> 1;
            case BuildOp.Fill o -> vol(o.region());
            case BuildOp.HollowBox o -> shell(o.region(), o.thickness() == null ? 1 : o.thickness(),
                    Boolean.TRUE.equals(o.floor()), Boolean.TRUE.equals(o.ceiling()));
            case BuildOp.Walls o -> walls(o.region(), o.thickness() == null ? 1 : o.thickness());
            case BuildOp.Line o -> line(o.from(), o.to());
            case BuildOp.Polyline o -> polyline(o.points(), Boolean.TRUE.equals(o.closed()));
            case BuildOp.Circle o -> (long) (2 * Math.PI * Math.abs(o.radius()));
            case BuildOp.Ring o -> (long) (2 * Math.PI * Math.abs(o.radius()) * (o.thickness() == null ? 1 : o.thickness()));
            case BuildOp.Sphere o -> Boolean.TRUE.equals(o.hollow())
                    ? (long) (4 * Math.PI * o.radius() * o.radius())
                    : (long) ((4.0 / 3.0) * Math.PI * Math.pow(o.radius(), 3));
            case BuildOp.Ellipsoid o -> Boolean.TRUE.equals(o.hollow())
                    ? (long) (4 * Math.PI * o.radii().x() * o.radii().y())
                    : (long) ((4.0 / 3.0) * Math.PI * o.radii().x() * o.radii().y() * o.radii().z());
            case BuildOp.Cylinder o -> Boolean.TRUE.equals(o.hollow())
                    ? (long) (2 * Math.PI * o.radius() * o.height())
                    : (long) (Math.PI * o.radius() * o.radius() * o.height());
            case BuildOp.Cone o -> (long) (Math.PI * o.radius() * o.radius() * o.height() / 3.0);
            case BuildOp.Pyramid o -> vol(o.region()) / 2;
            case BuildOp.Dome o -> (long) (2 * Math.PI * o.radius() * o.radius());
            case BuildOp.Torus o -> (long) (4 * Math.PI * Math.PI * o.major() * o.minor());
            case BuildOp.Arch o -> (long) Math.abs(o.radius()) * (o.width() == null ? 1 : o.width())
                    * (o.depth() == null ? 2 : o.depth());
            case BuildOp.Stairs o -> line(o.from(), o.to());
            case BuildOp.SpiralStairs o -> (long) o.height() * (2L * o.radius() + 1);
            case BuildOp.Columns o -> (long) (o.positions() == null ? 0 : o.positions().size())
                    * o.height() * (long) Math.pow(o.thickness() == null ? 1 : o.thickness(), 2);
            case BuildOp.Roof o -> o.region() == null ? 0 : vol(o.region()) / 2;
            case BuildOp.Replace o -> vol(o.region());
            case BuildOp.Gradient o -> vol(o.region());
            case BuildOp.Noise o -> vol(o.region());
            case BuildOp.WeightedRandom o -> vol(o.region());
            case BuildOp.Repeat o -> sum(o.ops()) * Math.max(0, o.count());
            case BuildOp.Mirror o -> sum(o.ops()) * (Boolean.TRUE.equals(o.copy()) ? 2 : 1);
            case BuildOp.Rotate o -> sum(o.ops());
            case BuildOp.Stamp o -> 0;
            case BuildOp.Sign o -> 1;
            case BuildOp.Banner o -> 1;
            case BuildOp.ItemFrame o -> 1;
            case BuildOp.Container o -> 1;
            case BuildOp.Light o -> o.region() == null ? 0
                    : vol(o.region()) / Math.max(1, (o.spacing() == null ? 8 : o.spacing()));
            case BuildOp.Terraform o -> vol(o.region());
            case BuildOp.Erase o -> vol(o.region());
            case BuildOp.Group o -> sum(o.ops());
        };
    }

    /** Palette keys or block ids this op touches, with per-key estimated counts. */
    public static Map<String, Long> materialsOp(BuildOp op) {
        long n = estimateOp(op);
        Map<String, Long> out = new LinkedHashMap<>();
        if (op instanceof BuildOp.Repeat
                || op instanceof BuildOp.Mirror
                || op instanceof BuildOp.Rotate
                || op instanceof BuildOp.Group) {
            childMaterials(op, out);
            return out;
        }
        switch (op) {
            case BuildOp.Fill o -> add(out, o.block(), n);
            case BuildOp.HollowBox o -> add(out, o.block(), n);
            case BuildOp.Walls o -> add(out, o.block(), n);
            case BuildOp.Set o -> add(out, o.block(), n);
            case BuildOp.Line o -> add(out, o.block(), n);
            case BuildOp.Polyline o -> add(out, o.block(), n);
            case BuildOp.Circle o -> add(out, o.block(), n);
            case BuildOp.Ring o -> add(out, o.block(), n);
            case BuildOp.Sphere o -> add(out, o.block(), n);
            case BuildOp.Ellipsoid o -> add(out, o.block(), n);
            case BuildOp.Cylinder o -> add(out, o.block(), n);
            case BuildOp.Cone o -> add(out, o.block(), n);
            case BuildOp.Pyramid o -> add(out, o.block(), n);
            case BuildOp.Dome o -> add(out, o.block(), n);
            case BuildOp.Torus o -> add(out, o.block(), n);
            case BuildOp.Arch o -> add(out, o.block(), n);
            case BuildOp.Stairs o -> add(out, o.block(), n);
            case BuildOp.SpiralStairs o -> add(out, o.block(), n);
            case BuildOp.Columns o -> {
                add(out, o.block(), n);
                if (o.capital() != null) {
                    add(out, FillSource.of(o.capital()), o.positions() == null ? 0 : o.positions().size());
                }
                if (o.base() != null) {
                    add(out, FillSource.of(o.base()), o.positions() == null ? 0 : o.positions().size());
                }
            }
            case BuildOp.Roof o -> {
                add(out, o.block(), n);
                if (o.trim() != null) {
                    add(out, FillSource.of(o.trim()), n / 20);
                }
            }
            case BuildOp.Gradient o -> addKeys(out, o.keys(), n);
            case BuildOp.Noise o -> addKeys(out, o.keys(), n);
            case BuildOp.WeightedRandom o -> {
                if (o.entries() != null) {
                    for (var e : o.entries()) {
                        add(out, FillSource.of(String.valueOf(e.id())), n / Math.max(1, o.entries().size()));
                    }
                }
            }
            case BuildOp.Light o -> add(out, o.block() == null ? FillSource.of("minecraft:lantern")
                    : FillSource.of(o.block()), n);
            case BuildOp.Replace o -> add(out, o.with(), n);
            default -> {
                // terraform/erase/sign/banner/frame/container/stamp: no single palette key
            }
        }
        return out;
    }

    private static void childMaterials(BuildOp op, Map<String, Long> out) {
        long mult = 1;
        if (op instanceof BuildOp.Repeat r) {
            mult = Math.max(0, r.count());
        } else if (op instanceof BuildOp.Mirror m) {
            mult = Boolean.TRUE.equals(m.copy()) ? 2 : 1;
        }
        for (BuildOp child : com.victus.builder.dsl.BuildOps.children(op)) {
            for (Map.Entry<String, Long> e : materialsOp(child).entrySet()) {
                out.merge(e.getKey(), e.getValue() * mult, Long::sum);
            }
        }
    }

    private static void add(Map<String, Long> out, FillSource src, long count) {
        if (src != null && src.representativeKey() != null && count > 0) {
            out.merge(src.representativeKey(), count, Long::sum);
        }
    }

    private static void addKeys(Map<String, Long> out, List<String> keys, long count) {
        if (keys == null || keys.isEmpty()) {
            return;
        }
        long each = Math.max(1, count / keys.size());
        for (String k : keys) {
            out.merge(k, each, Long::sum);
        }
    }

    public static long sum(List<BuildOp> ops) {
        if (ops == null) {
            return 0;
        }
        long total = 0;
        for (BuildOp op : ops) {
            total += estimateOp(op);
        }
        return total;
    }

    // ---- geometry helpers ----------------------------------------------------

    private static long vol(Bounds b) {
        return b == null ? 0 : b.volume();
    }

    private static long line(Vec3 a, Vec3 b) {
        return Math.max(Math.abs(a.x() - b.x()), Math.max(Math.abs(a.y() - b.y()), Math.abs(a.z() - b.z()))) + 1;
    }

    private static long polyline(List<Vec3> pts, boolean closed) {
        if (pts == null || pts.size() < 2) {
            return pts == null ? 0 : pts.size();
        }
        long total = 0;
        for (int i = 0; i < pts.size() - 1; i++) {
            total += line(pts.get(i), pts.get(i + 1));
        }
        if (closed) {
            total += line(pts.get(pts.size() - 1), pts.get(0));
        }
        return total;
    }

    private static long shell(Bounds r, int thickness, boolean floor, boolean ceiling) {
        if (r == null) {
            return 0;
        }
        Vec3 s = r.size();
        long outer = (long) s.x() * s.y() * s.z();
        long innerX = Math.max(0, s.x() - 2L * thickness);
        long innerY = Math.max(0, s.y() - 2L * thickness);
        long innerZ = Math.max(0, s.z() - 2L * thickness);
        long inner = innerX * innerY * innerZ;
        long walls = outer - inner;
        if (floor && innerX > 0 && innerZ > 0) {
            walls += 0; // floor is part of the shell
        }
        if (!ceiling && innerX > 0 && innerZ > 0) {
            // opening the ceiling removes innerX*innerZ of the top shell
            walls -= innerX * innerZ;
        }
        return Math.max(0, walls);
    }

    private static long walls(Bounds r, int thickness) {
        if (r == null) {
            return 0;
        }
        Vec3 s = r.size();
        long perimeter = 2L * (s.x() + s.z()) * thickness;
        return perimeter * s.y();
    }
}
