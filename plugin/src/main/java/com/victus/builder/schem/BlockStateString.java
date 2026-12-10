package com.victus.builder.schem;

import com.victus.builder.dsl.BlockRef;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Conversions between the compact block-state string used in Sponge schematics
 * ({@code minecraft:oak_stairs[facing=east,half=bottom]}) and the {@link BlockRef} the rest of the
 * builder uses. Paper-free so the round-trip is unit-testable without a server.
 */
public final class BlockStateString {

    private BlockStateString() {
    }

    /** Parse {@code id[state=value,...]} into a {@link BlockRef}. Tolerates a missing state block. */
    public static BlockRef parse(String s) {
        if (s == null || s.isBlank()) {
            return new BlockRef("minecraft:air");
        }
        String trimmed = s.trim();
        int open = trimmed.indexOf('[');
        if (open < 0 || !trimmed.endsWith("]")) {
            return new BlockRef(trimmed);
        }
        String id = trimmed.substring(0, open).trim();
        String body = trimmed.substring(open + 1, trimmed.length() - 1).trim();
        if (body.isEmpty()) {
            return new BlockRef(id);
        }
        Map<String, Object> state = new LinkedHashMap<>();
        for (String pair : body.split(",")) {
            int eq = pair.indexOf('=');
            if (eq <= 0) {
                continue;
            }
            String key = pair.substring(0, eq).trim();
            String raw = pair.substring(eq + 1).trim();
            state.put(key, coerce(raw));
        }
        return new BlockRef(id, state.isEmpty() ? null : state);
    }

    /** Format a {@link BlockRef} back into the Sponge palette string form. */
    public static String format(BlockRef ref) {
        if (ref == null) {
            return "minecraft:air";
        }
        String id = ref.block() == null ? "minecraft:air" : ref.block();
        Map<String, Object> state = ref.stateOrEmpty();
        if (state.isEmpty()) {
            return id;
        }
        StringBuilder sb = new StringBuilder(id).append('[');
        boolean first = true;
        for (Map.Entry<String, Object> e : state.entrySet()) {
            if (!first) {
                sb.append(',');
            }
            sb.append(e.getKey()).append('=').append(String.valueOf(e.getValue()).toLowerCase());
            first = false;
        }
        return sb.append(']').toString();
    }

    private static Object coerce(String raw) {
        if (raw.equalsIgnoreCase("true") || raw.equalsIgnoreCase("false")) {
            return Boolean.parseBoolean(raw.toLowerCase());
        }
        if (raw.matches("-?\\d+")) {
            try {
                return Integer.parseInt(raw);
            } catch (NumberFormatException ignored) {
                return raw;
            }
        }
        return raw;
    }
}
