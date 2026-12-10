package com.victus.builder.plugin.protect;

import com.victus.builder.dsl.Bounds;
import org.bukkit.World;

/**
 * Decides whether a box of blocks may be written, honouring region protections and the world border.
 * Implementations must be side-effect free and safe to call from the region thread.
 */
public interface ProtectionGuard {

    /** @return {@code null} when the box may be written; otherwise a human-readable refusal reason. */
    String denyReason(World world, Bounds box);

    /** A guard that protects nothing (used when {@code safety.respectProtections} is off). */
    static ProtectionGuard allowing() {
        return (world, box) -> null;
    }
}
