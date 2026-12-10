package com.victus.builder.compiler;

import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildOp;
import com.victus.builder.dsl.BuildPlan;

import java.util.List;
import java.util.Map;

/**
 * The result of compiling a plan: a flattened, rotation/mirror-applied op list in absolute
 * coordinates, plus the derived facts the gateway and UI need (bounds, block count, material list).
 */
public record CompiledPlan(
        BuildPlan source,
        List<BuildOp> ops,
        Bounds absoluteBounds,
        long blockCount,
        Map<String, Long> materials,
        List<String> warnings) {

    public CompiledPlan {
        ops = ops == null ? List.of() : List.copyOf(ops);
        materials = materials == null ? Map.of() : Map.copyOf(materials);
        warnings = warnings == null ? List.of() : List.copyOf(warnings);
    }
}
