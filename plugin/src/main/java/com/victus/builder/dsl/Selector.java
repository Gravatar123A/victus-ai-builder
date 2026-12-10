package com.victus.builder.dsl;

/**
 * Filter for {@code replace}, {@code erase}, and decorate ops. Every non-null clause is AND-ed.
 * A null/empty selector matches everything inside the op's region.
 */
public record Selector(
        java.util.List<String> blocks,
        String tag,
        Bounds region,
        String facing,
        String half,
        IntRange heightRange,
        Boolean outerLayer,
        Boolean interior,
        String paletteKey,
        java.util.Map<String, Object> matchState) {

    public static Selector empty() {
        return new Selector(null, null, null, null, null, null, null, null, null, null);
    }

    public boolean isEmpty() {
        return (blocks == null || blocks.isEmpty())
                && tag == null && region == null && facing == null && half == null
                && heightRange == null && outerLayer == null && interior == null
                && paletteKey == null && (matchState == null || matchState.isEmpty());
    }

    /** Inclusive integer range. */
    public record IntRange(int min, int max) {
        public boolean contains(int v) {
            return v >= min && v <= max;
        }
    }
}
