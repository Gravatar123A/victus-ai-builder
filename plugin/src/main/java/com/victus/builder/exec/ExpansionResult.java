package com.victus.builder.exec;

import com.victus.builder.dsl.BlockRef;

import java.util.List;
import java.util.Map;

/**
 * Output of {@link OpExpander}: the deduplicated voxel set plus the side-channel data that cannot be
 * expressed as a plain block (sign text, container contents policy, light positions). Everything is
 * in absolute world coordinates.
 */
public record ExpansionResult(
        VoxelBuffer buffer,
        List<String> warnings,
        Map<Pos, List<String>> signs,
        Map<Pos, String> containers,
        Map<Pos, BlockRef> lightSources,
        boolean truncatedAtMaxBlocks) {

    public ExpansionResult {
        warnings = warnings == null ? List.of() : List.copyOf(warnings);
        signs = signs == null ? Map.of() : Map.copyOf(signs);
        containers = containers == null ? Map.of() : Map.copyOf(containers);
        lightSources = lightSources == null ? Map.of() : Map.copyOf(lightSources);
    }
}
