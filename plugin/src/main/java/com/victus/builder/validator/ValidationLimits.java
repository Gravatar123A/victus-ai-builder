package com.victus.builder.validator;

import com.victus.builder.dsl.Bounds;

import java.util.Set;

/**
 * Hard limits enforced before a job runs. Defaults mirror {@code docs/DEFAULTS.md}.
 */
public record ValidationLimits(
        int maxBlocks,
        long maxVolume,
        int maxHeight,
        int worldMinY,
        int worldMaxY,
        Set<String> allowedWorlds,
        Bounds worldBorder,
        boolean allowAdminBlocks,
        int maxSectionCount,
        int maxOpCount) {

    public static ValidationLimits defaults() {
        return new ValidationLimits(
                2_000_000,                                  // maxBlocksPerJob
                512L * 384L * 512L,                         // maxJobVolume
                384,                                        // maxHeight
                -64, 320,                                   // world Y range
                Set.of(),                                   // any world
                null,                                       // no border
                false,                                      // admin blocks off
                64,                                         // max sections
                20_000                                      // max ops
        );
    }

    public ValidationLimits withAdminBlocks(boolean allow) {
        return new ValidationLimits(maxBlocks, maxVolume, maxHeight, worldMinY, worldMaxY,
                allowedWorlds, worldBorder, allow, maxSectionCount, maxOpCount);
    }

    public ValidationLimits withMaxBlocks(int blocks) {
        return new ValidationLimits(blocks, maxVolume, maxHeight, worldMinY, worldMaxY,
                allowedWorlds, worldBorder, allowAdminBlocks, maxSectionCount, maxOpCount);
    }

    public ValidationLimits withWorldBorder(Bounds border) {
        return new ValidationLimits(maxBlocks, maxVolume, maxHeight, worldMinY, worldMaxY,
                allowedWorlds, border, allowAdminBlocks, maxSectionCount, maxOpCount);
    }

    public ValidationLimits withWorldY(int minY, int maxY) {
        return new ValidationLimits(maxBlocks, maxVolume, maxHeight, minY, maxY,
                allowedWorlds, worldBorder, allowAdminBlocks, maxSectionCount, maxOpCount);
    }

    public boolean worldAllowed(String world) {
        return allowedWorlds.isEmpty() || world == null || allowedWorlds.contains(world);
    }
}
