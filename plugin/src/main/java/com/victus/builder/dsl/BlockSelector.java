package com.victus.builder.dsl;

/**
 * A blend source: e.g. {@code {"from":"stone","mode":"vertical"}}. Used by gradient/noise fills and by
 * {@link BuildOp.Walls} to distribute a palette group across surface, height, or noise.
 */
public record BlockSelector(String from, String mode, Integer seed, Double scale) {

    public BlockSelector(String from) {
        this(from, "weighted", null, null);
    }

    public String modeOr(String fallback) {
        return mode == null ? fallback : mode;
    }

    public int seedOr(int fallback) {
        return seed == null ? fallback : seed;
    }

    public double scaleOr(double fallback) {
        return scale == null ? fallback : scale;
    }
}
