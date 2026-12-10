package com.victus.builder.validator;

import java.util.Map;

/**
 * Abstraction over "what blocks exist on this server". The M1 default is a curated, permissive
 * catalogue; Milestone 2 supplies a Paper-backed implementation driven by Bukkit {@code Material}
 * and the server's real block-state registry.
 */
public interface BlockCatalog {

    /** Does this namespaced id exist on this server/version? */
    boolean exists(String namespacedId);

    /** Is the namespace allowed (default: {@code minecraft})? */
    boolean namespaceAllowed(String namespacedId);

    /** Always-denied, or admin-only-but-disabled. */
    boolean isDenied(String namespacedId, boolean adminEnabled);

    /** Denied unless an admin opts in. */
    boolean isAdminOnly(String namespacedId);

    /**
     * Validate block-state properties for a block. Returns a message describing the first problem,
     * or {@code null} if acceptable.
     */
    String stateProblem(String namespacedId, Map<String, Object> state);
}
