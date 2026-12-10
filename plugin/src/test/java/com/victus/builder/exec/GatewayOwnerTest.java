package com.victus.builder.exec;

import org.junit.jupiter.api.Test;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

class GatewayOwnerTest {
    @Test
    void panelIdsAreStableAndIsolated() {
        assertEquals(GatewayOwner.resolve("344"), GatewayOwner.resolve("344"));
        assertNotEquals(GatewayOwner.resolve("344"), GatewayOwner.resolve("345"));
        assertNotEquals(new UUID(0, 0), GatewayOwner.resolve("344"));
    }

    @Test
    void preservesMinecraftPlayerIds() {
        UUID player = UUID.randomUUID();
        assertEquals(player, GatewayOwner.resolve(player.toString()));
    }

    @Test
    void missingOwnerUsesConsoleIdentity() {
        assertEquals(new UUID(0, 0), GatewayOwner.resolve(null));
        assertEquals(new UUID(0, 0), GatewayOwner.resolve(" "));
    }
}
