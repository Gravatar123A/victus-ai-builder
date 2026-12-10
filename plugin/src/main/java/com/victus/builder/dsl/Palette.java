package com.victus.builder.dsl;

import java.util.List;
import java.util.Map;

/**
 * Named block palette. Entries map a short key (used throughout the DSL) to a concrete block plus
 * optional state, weight, and shared group for gradients. {@code alternatives} supplies fallbacks
 * when a server forbids the primary block.
 */
public record Palette(String name, List<Entry> entries, Map<String, List<String>> alternatives) {

    public Palette {
        entries = entries == null ? List.of() : List.copyOf(entries);
        alternatives = alternatives == null ? Map.of() : Map.copyOf(alternatives);
    }

    /** Resolve a palette key to its entry, or null. */
    public Entry find(String key) {
        for (Entry e : entries) {
            if (e.id().equals(key)) {
                return e;
            }
        }
        return null;
    }

    /** All entries belonging to a group (for gradient/weighted fills). */
    public List<Entry> group(String group) {
        return entries.stream().filter(e -> group.equals(e.group())).toList();
    }

    public Map<String, Entry> byId() {
        var m = new java.util.LinkedHashMap<String, Entry>();
        for (Entry e : entries) {
            m.put(e.id(), e);
        }
        return m;
    }

    /** One palette entry. */
    public record Entry(
            String id,
            String block,
            Map<String, Object> state,
            Double weight,
            String group,
            List<String> tags) {

        public Entry(String id, String block) {
            this(id, block, null, null, null, null);
        }

        public double weightOr(double fallback) {
            return weight == null ? fallback : weight;
        }

        public Map<String, Object> stateOrEmpty() {
            return state == null ? Map.of() : state;
        }
    }
}
