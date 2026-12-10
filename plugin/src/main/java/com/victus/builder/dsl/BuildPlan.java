package com.victus.builder.dsl;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * A complete, versioned build plan. Either {@code ops} (small builds/edits) or {@code sections}
 * (large, parallelizable builds) is present.
 */
public record BuildPlan(
        String dsl,
        String version,
        Meta meta,
        String world,
        Vec3 anchor,
        Integer rotation,
        String mirror,
        Bounds bounds,
        Palette palette,
        StyleBible styleBible,
        List<Section> sections,
        List<BuildOp> ops,
        Passes passes,
        Options options) {

    public static final String DSL_ID = "victus-build-dsl";
    public static final String CURRENT_VERSION = "1.0";

    public BuildPlan {
        sections = sections == null ? List.of() : List.copyOf(sections);
        ops = ops == null ? List.of() : List.copyOf(ops);
    }

    public int rotationOrZero() {
        return rotation == null ? 0 : rotation;
    }

    public String mirrorOrNone() {
        return mirror == null ? "none" : mirror;
    }

    public boolean hasSections() {
        return !sections.isEmpty();
    }

    public boolean hasOps() {
        return !ops.isEmpty();
    }

    /** All top-level ops regardless of how they were expressed. */
    public List<BuildOp> allTopLevelOps() {
        if (hasOps()) {
            return ops;
        }
        return sections.stream().flatMap(s -> s.ops().stream()).toList();
    }

    public record Meta(
            String name,
            String description,
            String style,
            String author,
            Instant createdAt,
            String intent,
            String promptHash) { }

    public record Passes(Boolean lighting, Boolean interior, Boolean terrainBlend, Boolean weathering) {
        public boolean lightingOr(boolean fallback) {
            return lighting == null ? fallback : lighting;
        }

        public boolean interiorOr(boolean fallback) {
            return interior == null ? fallback : interior;
        }

        public boolean terrainBlendOr(boolean fallback) {
            return terrainBlend == null ? fallback : terrainBlend;
        }

        public boolean weatheringOr(boolean fallback) {
            return weathering == null ? fallback : weathering;
        }
    }

    public record Options(
            Integer maxBlocks,
            Boolean immediateLighting,
            String preview,
            Boolean autoConfirm,
            String replacePolicy,
            Integer seed) {
        public int maxBlocksOr(int fallback) {
            return maxBlocks == null ? fallback : maxBlocks;
        }

        public String replacePolicyOr(String fallback) {
            return replacePolicy == null ? fallback : replacePolicy;
        }
    }

    /** Deep metadata bag kept for forward compatibility without changing the record. */
    public Map<String, Object> extra() {
        return Map.of();
    }
}
