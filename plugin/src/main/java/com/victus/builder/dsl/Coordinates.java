package com.victus.builder.dsl;

/**
 * Maps plan-relative coordinates to absolute world coordinates, applying the plan's rotation and
 * mirror. Rotation/mirror are applied before the anchor offset, matching how the generators emit
 * relative geometry.
 */
public record Coordinates(Vec3 anchor, int rotation, String mirror) {

    public static Coordinates of(BuildPlan plan) {
        return new Coordinates(plan.anchor(), plan.rotationOrZero(), plan.mirrorOrNone());
    }

    /** Relative (plan space) -> absolute (world space). */
    public Vec3 toAbsolute(Vec3 relative) {
        Vec3 v = relative.mirror(mirror).rotateY(rotation);
        return v.add(anchor);
    }

    /** Absolute (world space) -> relative (plan space). */
    public Vec3 toRelative(Vec3 absolute) {
        Vec3 v = absolute.subtract(anchor).rotateY((360 - rotation) % 360).mirror(mirror);
        return v;
    }

    public Bounds toAbsolute(Bounds relative) {
        return Bounds.of(toAbsolute(relative.min()), toAbsolute(relative.max()));
    }

    /** Rotate a facing direction name to match the plan rotation. Unknown names pass through. */
    public String rotateFacing(String facing) {
        return rotateFacing(facing, rotation);
    }

    public static String rotateFacing(String facing, int degrees) {
        if (facing == null) {
            return null;
        }
        int idx = switch (facing) {
            case "north" -> 0;
            case "east" -> 1;
            case "south" -> 2;
            case "west" -> 3;
            default -> -1;
        };
        if (idx < 0) {
            return facing; // not a horizontal facing
        }
        String[] names = {"north", "east", "south", "west"};
        int step = ((degrees % 360) + 360) % 360 / 90;
        return names[(idx + step) % 4];
    }

    public static String rotateAxis(String axis, int degrees) {
        if (axis == null || degrees % 180 == 0) {
            return axis;
        }
        return switch (axis) {
            case "x" -> "z";
            case "z" -> "x";
            default -> axis; // y is invariant
        };
    }
}
