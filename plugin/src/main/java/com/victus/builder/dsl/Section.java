package com.victus.builder.dsl;

import java.util.List;
import java.util.Map;

/**
 * One architectural section of a plan. Either carries inline {@code ops} or names a procedural
 * {@code generator} with {@code params}. {@code dependsOn} orders sections; {@code bounds} confines
 * the section so independently generated pieces stay in their lane.
 */
public record Section(
        String id,
        String kind,
        String generator,
        Map<String, Object> params,
        List<BuildOp> ops,
        List<String> dependsOn,
        Integer priority,
        Bounds bounds) {

    public Section {
        ops = ops == null ? List.of() : List.copyOf(ops);
        dependsOn = dependsOn == null ? List.of() : List.copyOf(dependsOn);
        params = params == null ? Map.of() : Map.copyOf(params);
    }

    public int priorityOr(int fallback) {
        return priority == null ? fallback : priority;
    }
}
