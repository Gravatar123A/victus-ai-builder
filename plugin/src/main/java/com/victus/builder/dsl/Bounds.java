package com.victus.builder.dsl;

/**
 * Inclusive axis-aligned box. {@code min} and {@code max} are component-wise ordered by construction.
 */
public record Bounds(Vec3 min, Vec3 max) {

    /** Build from two arbitrary corners (orders them). */
    public static Bounds of(Vec3 a, Vec3 b) {
        return new Bounds(a.min(b), a.max(b));
    }

    public boolean contains(Vec3 p) {
        return p.isWithin(min, max);
    }

    public boolean contains(Bounds other) {
        return contains(other.min) && contains(other.max);
    }

    /** Size in blocks per axis (inclusive): max - min + 1. */
    public Vec3 size() {
        return new Vec3(max.x() - min.x() + 1, max.y() - min.y() + 1, max.z() - min.z() + 1);
    }

    public long volume() {
        Vec3 s = size();
        return (long) s.x() * s.y() * s.z();
    }

    public long maxDimension() {
        Vec3 s = size();
        return Math.max(s.x(), Math.max(s.y(), s.z()));
    }

    public Bounds include(Bounds other) {
        if (other == null) {
            return this;
        }
        return new Bounds(min.min(other.min), max.max(other.max));
    }

    public Bounds include(Vec3 p) {
        return new Bounds(min.min(p), max.max(p));
    }

    public Bounds grow(int amount) {
        return new Bounds(min.add(-amount, -amount, -amount), max.add(amount, amount, amount));
    }

    public Bounds translate(Vec3 d) {
        return new Bounds(min.add(d), max.add(d));
    }

    public Bounds rotateY(int degrees) {
        return Bounds.of(min.rotateY(degrees), max.rotateY(degrees));
    }

    public Bounds mirror(String axis) {
        return Bounds.of(min.mirror(axis), max.mirror(axis));
    }

    public Bounds clamp(Bounds outer) {
        return new Bounds(min.max(outer.min), max.min(outer.max));
    }

    public boolean intersects(Bounds o) {
        return min.x() <= o.max.x() && max.x() >= o.min.x()
                && min.y() <= o.max.y() && max.y() >= o.min.y()
                && min.z() <= o.max.z() && max.z() >= o.min.z();
    }

    public static Bounds single(Vec3 p) {
        return new Bounds(p, p);
    }

    @Override
    public String toString() {
        return "[" + min + ".." + max + "]";
    }
}
