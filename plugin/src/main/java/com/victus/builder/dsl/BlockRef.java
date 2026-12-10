package com.victus.builder.dsl;

import java.util.Map;

/**
 * A concrete block reference: either a palette key (bare name) or a fully-qualified id (contains ':').
 * Optional {@code state} carries block-state properties (facing, half, shape, waterlogged, ...).
 */
public record BlockRef(String block, Map<String, Object> state) {

    public BlockRef(String block) {
        this(block, null);
    }

    /** True when this refers to a palette key rather than a namespaced block id. */
    public boolean isPaletteKey() {
        return block != null && !block.contains(":");
    }

    /** True when this refers to a concrete namespaced block id. */
    public boolean isNamespacedId() {
        return block != null && block.contains(":");
    }

    public Map<String, Object> stateOrEmpty() {
        return state == null ? Map.of() : state;
    }

    public BlockRef withState(Map<String, Object> newState) {
        return new BlockRef(block, newState);
    }

    @Override
    public String toString() {
        if (state == null || state.isEmpty()) {
            return block;
        }
        return block + state;
    }
}
