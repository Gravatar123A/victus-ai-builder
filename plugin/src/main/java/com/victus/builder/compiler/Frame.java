package com.victus.builder.compiler;

import com.victus.builder.dsl.Coordinates;
import com.victus.builder.dsl.Vec3;

/**
 * One transform in a nested mapping chain: {@code p -> rotateY(mirror(p)) + offset}.
 * Used to expand repeat/mirror/rotate combinators and to apply the plan's own rotation/mirror.
 */
public record Frame(int rotate, String mirror, Vec3 offset) {

    public static final Frame IDENTITY = new Frame(0, "none", Vec3.ZERO);

    /** The plan-level frame: mirror then rotate about the anchor, then translate by the anchor. */
    public static Frame plan(int rotation, String mirror, Vec3 anchor) {
        return new Frame(rotation, mirror == null ? "none" : mirror, anchor == null ? Vec3.ZERO : anchor);
    }

    public Vec3 point(Vec3 p) {
        return p.mirror(mirror).rotateY(rotate).add(offset);
    }

    public String facing(String facing) {
        String f = facing;
        if ("x".equals(mirror)) {
            f = switch (f == null ? "" : f) {
                case "east" -> "west";
                case "west" -> "east";
                default -> f;
            };
        } else if ("z".equals(mirror)) {
            f = switch (f == null ? "" : f) {
                case "north" -> "south";
                case "south" -> "north";
                default -> f;
            };
        }
        return Coordinates.rotateFacing(f, rotate);
    }

    public String axis(String axis) {
        String a = axis;
        if ("x".equals(mirror) || "z".equals(mirror)) {
            a = switch (a == null ? "" : a) {
                case "x" -> "z";
                case "z" -> "x";
                default -> a;
            };
        }
        return Coordinates.rotateAxis(a, rotate);
    }
}
