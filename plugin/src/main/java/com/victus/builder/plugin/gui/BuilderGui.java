package com.victus.builder.plugin.gui;

import com.victus.builder.plugin.Text;
import com.victus.builder.plugin.VictusBuilderPlugin;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import org.bukkit.Bukkit;
import org.bukkit.Material;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.InventoryHolder;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.ItemMeta;

import java.util.List;

/**
 * Chest GUI for the builder: job management, undo/redo, preview and admin actions without typing
 * commands. Buttons dispatch to the same code paths as {@code /vbuild} so behaviour stays identical.
 */
public final class BuilderGui implements Listener {

    private static final int[] SLOTS = {10, 11, 12, 13, 14, 15, 16};

    private final VictusBuilderPlugin plugin;

    public BuilderGui(VictusBuilderPlugin plugin) {
        this.plugin = plugin;
    }

    /** Marker holder so clicks on other inventories are ignored. */
    public static final class Holder implements InventoryHolder {
        private Inventory inventory;

        @Override
        public Inventory getInventory() {
            return inventory;
        }

        void set(Inventory inventory) {
            this.inventory = inventory;
        }
    }

    public void open(Player player) {
        Holder holder = new Holder();
        Inventory inv = Bukkit.createInventory(holder, 27, Component.text("Victus AI Builder"));
        holder.set(inv);

        inv.setItem(10, button(Material.CRAFTING_TABLE, "New Build", "Ask the AI to build (chat)"));
        inv.setItem(11, button(Material.LECTERN, "Jobs", "Show the job manager"));
        inv.setItem(12, button(Material.ARROW, "Undo", "Undo your last build"));
        inv.setItem(13, button(Material.SPECTRAL_ARROW, "Redo", "Redo the undone build"));
        inv.setItem(14, button(Material.ENDER_EYE, "Preview", "Show the pending preview"));
        inv.setItem(15, button(Material.BARRIER, "Stop All", "Cancel every job (admin)"));
        inv.setItem(16, button(Material.COMPARATOR, "Reload", "Reload config (admin)"));

        player.openInventory(inv);
    }

    @EventHandler
    public void onClick(InventoryClickEvent event) {
        if (!(event.getInventory().getHolder() instanceof Holder)) {
            return;
        }
        event.setCancelled(true);
        if (!(event.getWhoClicked() instanceof Player player)) {
            return;
        }
        int slot = event.getRawSlot();
        switch (slot) {
            case 10 -> {
                player.closeInventory();
                player.sendMessage(Text.info("Describe your build in chat with /vbuild build <prompt>."));
            }
            case 11 -> {
                player.closeInventory();
                player.performCommand("vbuild jobs");
            }
            case 12 -> {
                player.closeInventory();
                player.performCommand("vbuild undo");
            }
            case 13 -> {
                player.closeInventory();
                player.performCommand("vbuild redo");
            }
            case 14 -> {
                player.closeInventory();
                player.performCommand("vbuild preview");
            }
            case 15 -> {
                player.closeInventory();
                player.performCommand("vbuild stop");
            }
            case 16 -> {
                player.closeInventory();
                player.performCommand("vbuild reload");
            }
            default -> {
                // no-op
            }
        }
    }

    private ItemStack button(Material material, String name, String lore) {
        ItemStack item = new ItemStack(material);
        ItemMeta meta = item.getItemMeta();
        meta.displayName(Component.text(name, NamedTextColor.LIGHT_PURPLE));
        meta.lore(List.of(Component.text(lore, NamedTextColor.GRAY)));
        item.setItemMeta(meta);
        return item;
    }
}
