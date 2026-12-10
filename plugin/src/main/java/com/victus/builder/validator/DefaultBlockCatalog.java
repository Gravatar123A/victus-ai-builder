package com.victus.builder.validator;

import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Default block catalogue: a curated deny/admin list plus a permissive block-existence and
 * block-state check. Enough to validate and unit test the pipeline offline; the Paper catalog
 * replaces it on a live server (Milestone 2) without changing this contract.
 */
public final class DefaultBlockCatalog implements BlockCatalog {

    private static final Pattern ID = Pattern.compile("^[a-z0-9_.-]+:[a-z0-9_/.-]+$");

    /** Never allowed, even for admins. */
    public static final Set<String> ALWAYS_DENIED = Set.of(
            "minecraft:command_block",
            "minecraft:chain_command_block",
            "minecraft:repeating_command_block",
            "minecraft:structure_block",
            "minecraft:structure_void",
            "minecraft:jigsaw",
            "minecraft:barrier",
            "minecraft:bedrock",
            "minecraft:nether_portal",
            "minecraft:end_portal",
            "minecraft:end_portal_frame",
            "minecraft:end_gateway",
            "minecraft:moving_piston",
            "minecraft:fire",
            "minecraft:soul_fire"
    );

    /** Denied unless an admin enables admin blocks. */
    public static final Set<String> ADMIN_ONLY = Set.of(
            "minecraft:tnt",
            "minecraft:light",
            "minecraft:spawner",
            "minecraft:budding_amethyst"
    );

    /** Block-state property names we accept. Unknown names produce a warning, not an error. */
    public static final Set<String> KNOWN_STATE_PROPERTIES = Set.of(
            "facing", "half", "type", "shape", "axis", "rotation", "waterlogged", "powered", "lit",
            "open", "hinge", "power", "distance", "persistent", "snowy", "stage", "age", "level",
            "bites", "note", "instrument", "tilt", "signal_fire", "attached", "delay", "locked",
            "north", "south", "east", "west", "up", "down", "north_leaves", "east_leaves",
            "south_leaves", "west_leaves", "has_book", "in_wall", "eye", "trial_spawner_state",
            "ominous", "vault_state", "crafting", "slot_0_occupied", "extended", "thickness",
            "vertical_direction", "segment_amount", "cracked", "dusted", "bloom", "can_summon",
            "sculk_sensor_phase", "orientation", "drag", "falling", "hanging"
    );

    private final Set<String> allowedNamespaces;

    public DefaultBlockCatalog() {
        this(Set.of("minecraft"));
    }

    public DefaultBlockCatalog(Set<String> allowedNamespaces) {
        this.allowedNamespaces = Set.copyOf(allowedNamespaces);
    }

    @Override
    public boolean exists(String namespacedId) {
        // Permissive: shape-check only. The Paper catalog verifies against the real registry.
        return namespacedId != null && ID.matcher(namespacedId.toLowerCase()).matches();
    }

    @Override
    public boolean namespaceAllowed(String namespacedId) {
        if (namespacedId == null || !namespacedId.contains(":")) {
            return false;
        }
        return allowedNamespaces.contains(namespacedId.substring(0, namespacedId.indexOf(':')).toLowerCase());
    }

    @Override
    public boolean isDenied(String namespacedId, boolean adminEnabled) {
        if (namespacedId == null) {
            return true;
        }
        String id = namespacedId.toLowerCase();
        if (ALWAYS_DENIED.contains(id)) {
            return true;
        }
        return ADMIN_ONLY.contains(id) && !adminEnabled;
    }

    @Override
    public boolean isAdminOnly(String namespacedId) {
        return namespacedId != null && ADMIN_ONLY.contains(namespacedId.toLowerCase());
    }

    @Override
    public String stateProblem(String namespacedId, Map<String, Object> state) {
        if (state == null || state.isEmpty()) {
            return null;
        }
        for (Map.Entry<String, Object> e : state.entrySet()) {
            if (!KNOWN_STATE_PROPERTIES.contains(e.getKey())) {
                return "unknown block-state property '" + e.getKey() + "'";
            }
        }
        return null;
    }
}
