package com.victus.builder.plugin.preview;

import com.victus.builder.dsl.BlockRef;
import com.victus.builder.exec.Pos;
import com.victus.builder.plugin.Text;
import com.victus.builder.schem.BlockStateString;
import net.kyori.adventure.text.format.NamedTextColor;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.World;
import org.bukkit.entity.Player;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * In-game ghost preview and the confirm/cancel handshake. A pending job is shown as client-only
 * block changes (the world is untouched) until the player confirms, so nothing is placed without
 * consent. Ghost sends are capped so a multi-million-block preview can't flood the client.
 */
public final class PreviewService {

    /** Most blocks we will ever fake-send to one client for a preview. */
    public static final int MAX_GHOST_BLOCKS = 6000;

    public record Pending(String token, UUID owner, String ownerName, String prompt, World world,
                          List<Map.Entry<Pos, BlockRef>> entries) {
    }

    private final Map<String, Pending> pending = new ConcurrentHashMap<>();
    private final Map<UUID, List<Location>> ghosts = new ConcurrentHashMap<>();

    /** Register a job for confirmation, returning a short token the player clicks. */
    public String offer(UUID owner, String ownerName, String prompt, World world,
                        List<Map.Entry<Pos, BlockRef>> entries) {
        String token = UUID.randomUUID().toString().substring(0, 8);
        pending.put(token, new Pending(token, owner, ownerName, prompt, world, entries));
        return token;
    }

    public Pending peek(String token) {
        return pending.get(token);
    }

    /** Consume a pending job (confirm). */
    public Pending take(String token) {
        return pending.remove(token);
    }

    public void discard(String token) {
        pending.remove(token);
    }

    public void clearOwner(UUID owner) {
        pending.entrySet().removeIf(e -> e.getValue().owner().equals(owner));
    }

    /** Show the ghost to a viewer: client-side block changes only. */
    public void showGhost(Player viewer, Pending p) {
        clearGhost(viewer);
        if (!viewer.getWorld().equals(p.world())) {
            return;
        }
        List<Location> sent = new ArrayList<>();
        int count = 0;
        for (Map.Entry<Pos, BlockRef> e : p.entries()) {
            if (count++ >= MAX_GHOST_BLOCKS) {
                break;
            }
            Pos pos = e.getKey();
            if (!p.world().isChunkLoaded(pos.x() >> 4, pos.z() >> 4)) {
                continue;
            }
            Location loc = new Location(p.world(), pos.x(), pos.y(), pos.z());
            try {
                viewer.sendBlockChange(loc, Bukkit.createBlockData(BlockStateString.format(e.getValue())));
                sent.add(loc);
            } catch (IllegalArgumentException ignored) {
                // Unknown block state in the preview; skip that cell rather than fail the preview.
            }
        }
        ghosts.put(viewer.getUniqueId(), sent);
        viewer.sendMessage(Text.info("Showing a preview of " + Math.min(count, MAX_GHOST_BLOCKS)
                + " blocks (ghost). " + pendingActions(p.token())));
    }

    /** Restore the client view to the real world. */
    public void clearGhost(Player viewer) {
        List<Location> sent = ghosts.remove(viewer.getUniqueId());
        if (sent == null) {
            return;
        }
        for (Location loc : sent) {
            viewer.sendBlockChange(loc, loc.getBlock().getBlockData());
        }
    }

    private net.kyori.adventure.text.Component pendingActions(String token) {
        return Text.button("Build", NamedTextColor.GREEN, "/vbuild confirm " + token, "Place the blocks")
                .append(net.kyori.adventure.text.Component.text(" "))
                .append(Text.button("Preview", NamedTextColor.AQUA, "/vbuild preview " + token, "Show the ghost again"))
                .append(net.kyori.adventure.text.Component.text(" "))
                .append(Text.button("Cancel", NamedTextColor.RED, "/vbuild discard " + token, "Discard this build"));
    }
}
