package com.victus.builder.exec;

/**
 * Small, fully deterministic PRNG + value noise. We avoid {@code java.util.Random} so that
 * gradient/noise/weighted fills and weathering are reproducible from a seed across JVMs and across
 * the plugin/gateway (the gateway can preview the same result the server will place).
 */
public final class DeterministicRandom {

    private long state;

    public DeterministicRandom(long seed) {
        // splitmix64 seed scramble; avoids poor low bits from small/user seeds.
        this.state = seed * 0x9E3779B97F4A7C15L + 0x9E3779B97F4A7C15L;
    }

    /** splitmix64 next value. */
    public long nextLong() {
        long z = (state += 0x9E3779B97F4A7C15L);
        z = (z ^ (z >>> 30)) * 0xBF58476D1CE4E5B9L;
        z = (z ^ (z >>> 27)) * 0x94D049BB133111EBL;
        return z ^ (z >>> 31);
    }

    /** Uniform int in [0, bound). */
    public int nextInt(int bound) {
        if (bound <= 0) {
            return 0;
        }
        return Math.floorMod(nextLong(), bound);
    }

    /** Uniform double in [0, 1). */
    public double nextDouble() {
        return (nextLong() >>> 11) * 0x1.0p-53;
    }

    /** Deterministic hash of a position + seed, in [0, 1). */
    public static double hash(int x, int y, int z, long seed) {
        long h = seed;
        h ^= x * 0x9E3779B97F4A7C15L;
        h = Long.rotateLeft(h, 23) * 0xC2B2AE3D27D4EB4FL;
        h ^= y * 0xBF58476D1CE4E5B9L;
        h = Long.rotateLeft(h, 29) * 0x165667B19E3779F9L;
        h ^= z * 0x94D049BB133111EBL;
        h = Long.rotateLeft(h, 31) * 0x27D4EB2F165667C5L;
        h ^= (h >>> 33);
        return (h >>> 11) * 0x1.0p-53;
    }

    /**
     * Value noise over a 2D plane at integer lattice points, smoothstep-interpolated. Returns
     * [0, 1). {@code scale} controls feature size (larger = smoother).
     */
    public static double valueNoise2D(double x, double z, double scale, long seed) {
        double fx = x / scale;
        double fz = z / scale;
        int x0 = (int) Math.floor(fx);
        int z0 = (int) Math.floor(fz);
        double tx = smoothstep(fx - x0);
        double tz = smoothstep(fz - z0);
        double v00 = hash(x0, 0, z0, seed);
        double v10 = hash(x0 + 1, 0, z0, seed);
        double v01 = hash(x0, 0, z0 + 1, seed);
        double v11 = hash(x0 + 1, 0, z0 + 1, seed);
        double a = lerp(v00, v10, tx);
        double b = lerp(v01, v11, tx);
        return lerp(a, b, tz);
    }

    /** Value noise over 3D lattice points. */
    public static double valueNoise3D(double x, double y, double z, double scale, long seed) {
        double fx = x / scale;
        double fy = y / scale;
        double fz = z / scale;
        int x0 = (int) Math.floor(fx);
        int y0 = (int) Math.floor(fy);
        int z0 = (int) Math.floor(fz);
        double tx = smoothstep(fx - x0);
        double ty = smoothstep(fy - y0);
        double tz = smoothstep(fz - z0);
        double c000 = hash(x0, y0, z0, seed);
        double c100 = hash(x0 + 1, y0, z0, seed);
        double c010 = hash(x0, y0 + 1, z0, seed);
        double c110 = hash(x0 + 1, y0 + 1, z0, seed);
        double c001 = hash(x0, y0, z0 + 1, seed);
        double c101 = hash(x0 + 1, y0, z0 + 1, seed);
        double c011 = hash(x0, y0 + 1, z0 + 1, seed);
        double c111 = hash(x0 + 1, y0 + 1, z0 + 1, seed);
        double a = lerp(lerp(c000, c100, tx), lerp(c010, c110, tx), ty);
        double b = lerp(lerp(c001, c101, tx), lerp(c011, c111, tx), ty);
        return lerp(a, b, tz);
    }

    private static double smoothstep(double t) {
        return t * t * (3 - 2 * t);
    }

    private static double lerp(double a, double b, double t) {
        return a + (b - a) * t;
    }
}
