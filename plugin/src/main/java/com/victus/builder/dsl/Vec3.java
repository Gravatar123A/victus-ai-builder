package com.victus.builder.dsl;

import java.util.Objects;

/**
 * Immutable integer vector. All plan coordinates are relative to the plan anchor (see {@link BuildPlan#anchor()}).
 */
public record Vec3(int x, int y, int z) {
    public static final Vec3 ZERO = new Vec3(0, 0, 0);

    public Vec3 add(Vec3 o) {
        return new Vec3(x + o.x, y + o.y, z + o.z);
    }

    public Vec3 add(int dx, int dy, int dz) {
        return new Vec3(x + dx, y + dy, z + dz);
    }

    public Vec3 subtract(Vec3 o) {
        return new Vec3(x - o.x, y - o.y, z - o.z);
    }

    public Vec3 mul(int f) {
        return new Vec3(x * f, y * f, z * f);
    }

    /** Component-wise minimum. */
    public Vec3 min(Vec3 o) {
        return new Vec3(Math.min(x, o.x), Math.min(y, o.y), Math.min(z, o.z));
    }

    /** Component-wise maximum. */
    public Vec3 max(Vec3 o) {
        return new Vec3(Math.max(x, o.x), Math.max(y, o.y), Math.max(z, o.z));
    }

    public long maxAbsComponent() {
        return Math.max(Math.abs((long) x), Math.max(Math.abs((long) y), Math.abs((long) z)));
    }

    /** Rotate this (relative) point by {@code degrees} (0/90/180/270) clockwise around the Y axis. */
    public Vec3 rotateY(int degrees) {
        int d = ((degrees % 360) + 360) % 360;
        return switch (d) {
            case 0 -> this;
            case 90 -> new Vec3(-z, y, x);
            case 180 -> new Vec3(-x, y, -z);
            case 270 -> new Vec3(z, y, -x);
            default -> throw new IllegalArgumentException("rotation must be a multiple of 90, got " + degrees);
        };
    }

    /** Mirror this (relative) point across the given axis ("x" or "z"). */
    public Vec3 mirror(String axis) {
        return switch (axis == null ? "none" : axis) {
            case "none" -> this;
            case "x" -> new Vec3(-x, y, z);
            case "z" -> new Vec3(x, y, -z);
            default -> throw new IllegalArgumentException("mirror must be none/x/z, got " + axis);
        };
    }

    public boolean isWithin(Vec3 min, Vec3 max) {
        return x >= min.x && x <= max.x
                && y >= min.y && y <= max.y
                && z >= min.z && z <= max.z;
    }

    public static Vec3 requireNonNull(Vec3 v, String what) {
        return Objects.requireNonNull(v, what + " must not be null");
    }

    @Override
    public String toString() {
        return "(" + x + "," + y + "," + z + ")";
    }
}
