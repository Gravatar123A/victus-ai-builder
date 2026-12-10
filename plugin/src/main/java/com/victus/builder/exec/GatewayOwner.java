package com.victus.builder.exec;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** Maps panel account ids into stable owners without conflating them with Minecraft players. */
public final class GatewayOwner {
    private GatewayOwner() { }

    public static UUID resolve(String id) {
        if (id == null || id.isBlank()) {
            return new UUID(0, 0);
        }
        try {
            return UUID.fromString(id);
        } catch (IllegalArgumentException ignored) {
            return UUID.nameUUIDFromBytes(("victus-panel:" + id).getBytes(StandardCharsets.UTF_8));
        }
    }
}
