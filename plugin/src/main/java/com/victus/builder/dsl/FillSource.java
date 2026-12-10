package com.victus.builder.dsl;

/**
 * A fill source: either a single {@link BlockRef} or a {@link BlockSelector} that blends a palette
 * group. Exactly one of {@code block} / {@code from} should be set; the validator enforces this.
 *
 * <p>Mirrors the JSON {@code oneOf} of blockRef | blockSelector. A custom adapter distinguishes the
 * two shapes by the presence of the {@code from} key.</p>
 */
public record FillSource(BlockRef block, String from, String mode, Integer seed, Double scale) {

    public static FillSource of(BlockRef ref) {
        return new FillSource(ref, null, null, null, null);
    }

    public static FillSource of(String blockOrKey) {
        return new FillSource(new BlockRef(blockOrKey), null, null, null, null);
    }

    public static FillSource blend(String from) {
        return new FillSource(null, from, "weighted", null, null);
    }

    public boolean isSingle() {
        return block != null;
    }

    public boolean isBlend() {
        return block == null && from != null;
    }

    /** The single block, or null when this is a blend. */
    public BlockRef blockOrNull() {
        return block;
    }

    /** A representative palette key / block id for count purposes. */
    public String representativeKey() {
        if (block != null) {
            return block.block();
        }
        return from;
    }
}
