package com.victus.builder.plugin.wand;

import com.victus.builder.plugin.Text;
import net.kyori.adventure.text.format.NamedTextColor;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.block.Action;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.ItemMeta;

/**
 * The build wand: right-click a block to set corner A, then right-click again for corner B;
 * left-click clears. The selection drives edit-mode diffs, region previews and {@code .schem} export.
 */
public final class BuildWand implements Listener {

    private final SelectionStore selections;
    private Material wandMaterial = Material.GOLDEN_HOE;

    public BuildWand(SelectionStore selections) {
        this.selections = selections;
    }

    public void setMaterial(String materialId) {
        Material material = materialId == null ? null : Material.matchMaterial(materialId);
        this.wandMaterial = material != null ? material : Material.GOLDEN_HOE;
    }

    public boolean isWand(ItemStack item) {
        return item != null && item.getType() == wandMaterial;
    }

    public void give(Player player) {
        ItemStack item = new ItemStack(wandMaterial);
        ItemMeta meta = item.getItemMeta();
        meta.displayName(Text.raw("Victus Build Wand"));
        item.setItemMeta(meta);
        player.getInventory().addItem(item);
        player.sendMessage(Text.info("Build wand given. Right-click two corners to select a region."));
    }

    @EventHandler
    public void onInteract(PlayerInteractEvent event) {
        if (!isWand(event.getItem())) {
            return;
        }
        Player player = event.getPlayer();
        if (event.getAction() == Action.RIGHT_CLICK_BLOCK && event.getClickedBlock() != null) {
            event.setCancelled(true);
            Location loc = event.getClickedBlock().getLocation();
            if (selections.a(player.getUniqueId()) == null) {
                selections.setA(player.getUniqueId(), loc);
                player.sendMessage(Text.info("Corner A set at " + format(loc) + ". Right-click corner B."));
            } else {
                selections.setB(player.getUniqueId(), loc);
                player.sendMessage(Text.info("Corner B set at " + format(loc) + "."));
            }
        } else if (event.getAction() == Action.LEFT_CLICK_BLOCK) {
            event.setCancelled(true);
            selections.clear(player.getUniqueId());
            player.sendMessage(Text.warn("Selection cleared."));
        }
    }

    private static String format(Location loc) {
        return loc.getBlockX() + "," + loc.getBlockY() + "," + loc.getBlockZ();
    }
}
