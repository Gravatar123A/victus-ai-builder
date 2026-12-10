package com.victus.builder.plugin.command;

import com.google.gson.JsonObject;
import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Vec3;
import com.victus.builder.exec.Pos;
import com.victus.builder.plugin.BuilderConfig;
import com.victus.builder.plugin.Text;
import com.victus.builder.plugin.VictusBuilderPlugin;
import com.victus.builder.plugin.job.BuildJob;
import com.victus.builder.plugin.job.JobFactory;
import com.victus.builder.schem.BlockStateString;
import com.victus.builder.schem.Schematic;
import com.victus.builder.schem.SchematicBridge;
import com.victus.builder.schem.SchematicReader;
import com.victus.builder.schem.SchematicWriter;
import org.bukkit.Location;
import org.bukkit.World;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.command.TabCompleter;
import org.bukkit.entity.Player;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * {@code /vbuild} — the in-game surface for the builder. Every subcommand maps onto the same services
 * the panel/gateway drive, so permissions and behaviour are identical regardless of entry point.
 */
public final class VBuildCommand implements CommandExecutor, TabCompleter {

    private static final List<String> SUBS = List.of(
            "build", "preview", "confirm", "discard", "undo", "redo", "jobs", "cancel", "pause", "resume",
            "wand", "menu", "import", "export", "stop", "reload", "killswitch", "help");

    private final VictusBuilderPlugin plugin;
    private final Map<UUID, Long> cooldowns = new ConcurrentHashMap<>();

    public VBuildCommand(VictusBuilderPlugin plugin) {
        this.plugin = plugin;
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        BuilderConfig cfg = plugin.config();
        if (args.length == 0) {
            help(sender);
            return true;
        }
        String sub = args[0].toLowerCase();
        switch (sub) {
            case "help" -> help(sender);
            case "build" -> build(sender, args, cfg);
            case "preview" -> preview(sender, args, cfg);
            case "confirm" -> confirm(sender, args, cfg);
            case "discard" -> discard(sender, args, cfg);
            case "undo" -> undo(sender, cfg);
            case "redo" -> redo(sender, cfg);
            case "jobs" -> jobs(sender, cfg);
            case "cancel" -> cancel(sender, args, cfg);
            case "pause" -> pauseResume(sender, args, cfg, true);
            case "resume" -> pauseResume(sender, args, cfg, false);
            case "wand" -> wand(sender, cfg);
            case "menu" -> menu(sender, cfg);
            case "import" -> importSchem(sender, args, cfg);
            case "export" -> exportSchem(sender, args, cfg);
            case "stop" -> stop(sender, cfg);
            case "reload" -> reload(sender, cfg);
            case "killswitch" -> killSwitch(sender, args, cfg);
            default -> {
                sender.sendMessage(Text.error("Unknown subcommand '" + sub + "'."));
                help(sender);
            }
        }
        return true;
    }

    // ------------------------------------------------------------------ subcommands

    private void build(CommandSender sender, String[] args, BuilderConfig cfg) {
        Player player = requirePlayer(sender);
        if (player == null) {
            return;
        }
        if (!sender.hasPermission(cfg.permissions().build())) {
            sender.sendMessage(Text.error("You lack the build permission."));
            return;
        }
        if (cfg.safety().killSwitch()) {
            sender.sendMessage(Text.error("The builder is disabled by the kill switch."));
            return;
        }
        if (args.length < 2) {
            sender.sendMessage(Text.info("Usage: /vbuild build <what to build>"));
            return;
        }
        if (onCooldown(player, cfg)) {
            return;
        }
        if (!plugin.gateway().isConnected()) {
            if (cfg.gateway().failClosed()) {
                sender.sendMessage(Text.error("The builder gateway is offline; try again shortly."));
                return;
            }
            sender.sendMessage(Text.warn("Gateway is offline; your request was not sent."));
            return;
        }
        String prompt = String.join(" ", Arrays.copyOfRange(args, 1, args.length));
        JsonObject request = new JsonObject();
        request.addProperty("type", "job.request");
        request.addProperty("prompt", prompt);
        request.addProperty("player", player.getUniqueId().toString());
        request.addProperty("name", player.getName());
        request.addProperty("world", player.getWorld().getName());
        plugin.gateway().send(request);
        cooldowns.put(player.getUniqueId(), System.currentTimeMillis()
                + cfg.limits().playerCooldownSeconds() * 1000L);
        player.sendMessage(Text.info("Sent to the builder: " + prompt));
    }

    private void preview(CommandSender sender, String[] args, BuilderConfig cfg) {
        Player player = requirePlayer(sender);
        if (player == null) {
            return;
        }
        if (!sender.hasPermission(cfg.permissions().view())) {
            sender.sendMessage(Text.error("You lack the view permission."));
            return;
        }
        if (args.length >= 2) {
            var pending = plugin.previewService().peek(args[1]);
            if (pending == null) {
                sender.sendMessage(Text.error("No pending preview with token '" + args[1] + "'."));
                return;
            }
            plugin.previewService().showGhost(player, pending);
            return;
        }
        BuildJob active = plugin.jobManager().active();
        if (active == null) {
            sender.sendMessage(Text.info("No active build to preview."));
            return;
        }
        var pending = new com.victus.builder.plugin.preview.PreviewService.Pending(
                active.id(), active.owner(), active.ownerName(), active.prompt(), active.world(), active.entries());
        plugin.previewService().showGhost(player, pending);
    }

    private void confirm(CommandSender sender, String[] args, BuilderConfig cfg) {
        Player player = requirePlayer(sender);
        if (player == null) {
            return;
        }
        if (args.length < 2) {
            sender.sendMessage(Text.info("Usage: /vbuild confirm <token>"));
            return;
        }
        BuildJob job = plugin.confirmPending(args[1]);
        plugin.previewService().clearGhost(player);
        if (job == null) {
            sender.sendMessage(Text.error("That preview has expired."));
            return;
        }
        if (!player.getUniqueId().equals(job.owner()) && !player.hasPermission(cfg.permissions().admin())) {
            sender.sendMessage(Text.error("That preview belongs to another player."));
            return;
        }
        plugin.submitJob(job);
    }

    private void discard(CommandSender sender, String[] args, BuilderConfig cfg) {
        Player player = requirePlayer(sender);
        if (player == null) {
            return;
        }
        if (args.length >= 2) {
            plugin.discardPending(args[1]);
        }
        plugin.previewService().clearGhost(player);
        player.sendMessage(Text.warn("Preview discarded."));
    }

    private void undo(CommandSender sender, BuilderConfig cfg) {
        Player player = requirePlayer(sender);
        if (player == null) {
            return;
        }
        if (!sender.hasPermission(cfg.permissions().undo())) {
            sender.sendMessage(Text.error("You lack the undo permission."));
            return;
        }
        if (!plugin.undoService().canUndo(player.getUniqueId())) {
            sender.sendMessage(Text.info("Nothing to undo."));
            return;
        }
        var snap = plugin.undoService().undo(player.getUniqueId(), player.getWorld());
        if (snap == null) {
            sender.sendMessage(Text.info("Nothing to undo."));
            return;
        }
        sender.sendMessage(Text.success("Undid " + snap.size() + " blocks."));
    }

    private void redo(CommandSender sender, BuilderConfig cfg) {
        Player player = requirePlayer(sender);
        if (player == null) {
            return;
        }
        if (!sender.hasPermission(cfg.permissions().undo())) {
            sender.sendMessage(Text.error("You lack the undo permission."));
            return;
        }
        if (!plugin.undoService().canRedo(player.getUniqueId())) {
            sender.sendMessage(Text.info("Nothing to redo."));
            return;
        }
        var snap = plugin.undoService().redo(player.getUniqueId(), player.getWorld());
        if (snap == null) {
            sender.sendMessage(Text.info("Nothing to redo."));
            return;
        }
        sender.sendMessage(Text.success("Redid " + snap.size() + " blocks."));
    }

    private void jobs(CommandSender sender, BuilderConfig cfg) {
        if (!sender.hasPermission(cfg.permissions().view())) {
            sender.sendMessage(Text.error("You lack the view permission."));
            return;
        }
        List<BuildJob> all = plugin.jobManager().all();
        if (all.isEmpty()) {
            sender.sendMessage(Text.info("No builds running or queued."));
            return;
        }
        sender.sendMessage(Text.info(all.size() + " job(s):"));
        for (BuildJob job : all) {
            int pct = (int) (job.progress() * 100);
            sender.sendMessage(Text.raw("  " + job.id().substring(0, 8) + "  " + job.state()
                    + "  " + pct + "%  " + job.ownerName() + "  " + job.cursor().applied()
                    + "/" + job.totalBlocks()));
        }
    }

    private void cancel(CommandSender sender, String[] args, BuilderConfig cfg) {
        if (args.length < 2) {
            sender.sendMessage(Text.info("Usage: /vbuild cancel <jobId>"));
            return;
        }
        BuildJob match = plugin.jobManager().all().stream()
                .filter(j -> j.id().startsWith(args[1]))
                .findFirst().orElse(null);
        if (match == null) {
            sender.sendMessage(Text.error("No job matches '" + args[1] + "'."));
            return;
        }
        boolean own = sender instanceof Player p && p.getUniqueId().equals(match.owner());
        if (!own && !sender.hasPermission(cfg.permissions().admin())) {
            sender.sendMessage(Text.error("You can only cancel your own jobs."));
            return;
        }
        plugin.jobManager().cancel(match.id());
        sender.sendMessage(Text.warn("Cancelled job " + match.id().substring(0, 8) + "."));
    }

    private void pauseResume(CommandSender sender, String[] args, BuilderConfig cfg, boolean pause) {
        if (args.length < 2) {
            sender.sendMessage(Text.info("Usage: /vbuild " + (pause ? "pause" : "resume") + " <jobId>"));
            return;
        }
        BuildJob match = plugin.jobManager().all().stream()
                .filter(j -> j.id().startsWith(args[1]))
                .findFirst().orElse(null);
        if (match == null) {
            sender.sendMessage(Text.error("No job matches '" + args[1] + "'."));
            return;
        }
        boolean own = sender instanceof Player p && p.getUniqueId().equals(match.owner());
        if (!own && !sender.hasPermission(cfg.permissions().admin())) {
            sender.sendMessage(Text.error("You can only " + (pause ? "pause" : "resume") + " your own jobs."));
            return;
        }
        boolean changed = pause
                ? plugin.jobManager().pause(match.id())
                : plugin.jobManager().resume(match.id());
        sender.sendMessage(changed
                ? Text.success((pause ? "Paused " : "Resumed ") + match.id().substring(0, 8) + ".")
                : Text.warn("Nothing to " + (pause ? "pause" : "resume") + " for that job."));
    }

    private void wand(CommandSender sender, BuilderConfig cfg) {
        Player player = requirePlayer(sender);
        if (player == null) {
            return;
        }
        if (!sender.hasPermission(cfg.permissions().build())) {
            sender.sendMessage(Text.error("You lack the build permission."));
            return;
        }
        plugin.wand().give(player);
    }

    private void menu(CommandSender sender, BuilderConfig cfg) {
        Player player = requirePlayer(sender);
        if (player == null) {
            return;
        }
        if (!sender.hasPermission(cfg.permissions().view())) {
            sender.sendMessage(Text.error("You lack the view permission."));
            return;
        }
        plugin.gui().open(player);
    }

    private void importSchem(CommandSender sender, String[] args, BuilderConfig cfg) {
        Player player = requirePlayer(sender);
        if (player == null) {
            return;
        }
        if (!sender.hasPermission(cfg.permissions().admin())) {
            sender.sendMessage(Text.error("You lack the admin permission."));
            return;
        }
        if (args.length < 2) {
            sender.sendMessage(Text.info("Usage: /vbuild import <file>  (a .schem in the schematics folder)"));
            return;
        }
        Path file = schematicsDir(cfg).resolve(sanitize(args[1]) + ".schem");
        Schematic schematic;
        try {
            schematic = SchematicReader.read(file);
        } catch (IOException e) {
            sender.sendMessage(Text.error("Could not read that schematic: " + e.getMessage()));
            return;
        }
        Vec3 origin = new Vec3(player.getLocation().getBlockX(), player.getLocation().getBlockY(),
                player.getLocation().getBlockZ());
        List<Map.Entry<Pos, BlockRef>> entries = new ArrayList<>();
        for (int y = 0; y < schematic.height(); y++) {
            for (int z = 0; z < schematic.length(); z++) {
                for (int x = 0; x < schematic.width(); x++) {
                    BlockRef ref = schematic.at(x, y, z);
                    if (ref == null || ref.block() == null || ref.block().equals("minecraft:air")) {
                        continue;
                    }
                    entries.add(new java.util.AbstractMap.SimpleEntry<>(
                            new Pos(origin.x() + x, origin.y() + y, origin.z() + z), ref));
                }
            }
        }
        JobFactory.Result result = JobFactory.fromEntries(plugin, cfg, player.getWorld(),
                player.getUniqueId(), player.getName(), "import " + args[1], entries, null);
        if (result instanceof JobFactory.Result.Error error) {
            sender.sendMessage(Text.error(error.message()));
            return;
        }
        plugin.submitJob(((JobFactory.Result.Ok) result).job());
        sender.sendMessage(Text.success("Importing " + entries.size() + " blocks from " + args[1] + "."));
    }

    private void exportSchem(CommandSender sender, String[] args, BuilderConfig cfg) {
        Player player = requirePlayer(sender);
        if (player == null) {
            return;
        }
        if (!sender.hasPermission(cfg.permissions().admin())) {
            sender.sendMessage(Text.error("You lack the admin permission."));
            return;
        }
        if (args.length < 2) {
            sender.sendMessage(Text.info("Usage: /vbuild export <name>  (select a region with the wand first)"));
            return;
        }
        if (!plugin.selections().isComplete(player.getUniqueId())) {
            sender.sendMessage(Text.error("Select a region with the build wand first."));
            return;
        }
        Location a = plugin.selections().a(player.getUniqueId());
        Location b = plugin.selections().b(player.getUniqueId());
        World world = a.getWorld();
        int minX = Math.min(a.getBlockX(), b.getBlockX());
        int minY = Math.min(a.getBlockY(), b.getBlockY());
        int minZ = Math.min(a.getBlockZ(), b.getBlockZ());
        int maxX = Math.max(a.getBlockX(), b.getBlockX());
        int maxY = Math.max(a.getBlockY(), b.getBlockY());
        int maxZ = Math.max(a.getBlockZ(), b.getBlockZ());
        long volume = (long) (maxX - minX + 1) * (maxY - minY + 1) * (maxZ - minZ + 1);
        if (volume > cfg.limits().maxBlocksPerJob()) {
            sender.sendMessage(Text.error("Selection is too large to export (" + volume + " blocks)."));
            return;
        }
        Map<Pos, BlockRef> blocks = new LinkedHashMap<>();
        for (int y = minY; y <= maxY; y++) {
            for (int z = minZ; z <= maxZ; z++) {
                for (int x = minX; x <= maxX; x++) {
                    BlockRef ref = BlockStateString.parse(
                            world.getBlockAt(x, y, z).getBlockData().getAsString());
                    if (ref == null || ref.block().equals("minecraft:air")) {
                        continue;
                    }
                    blocks.put(new Pos(x, y, z), ref);
                }
            }
        }
        Schematic schematic = SchematicBridge.fromBlocks(blocks, 0);
        Path file = schematicsDir(cfg).resolve(sanitize(args[1]) + ".schem");
        try {
            SchematicWriter.write(file, schematic);
        } catch (IOException e) {
            sender.sendMessage(Text.error("Could not write the schematic: " + e.getMessage()));
            return;
        }
        sender.sendMessage(Text.success("Exported " + blocks.size() + " blocks to " + file.getFileName() + "."));
    }

    private void stop(CommandSender sender, BuilderConfig cfg) {
        if (!sender.hasPermission(cfg.permissions().admin())) {
            sender.sendMessage(Text.error("You lack the admin permission."));
            return;
        }
        int n = plugin.jobManager().stopAll();
        sender.sendMessage(Text.warn("Stopped " + n + " job(s)."));
    }

    private void reload(CommandSender sender, BuilderConfig cfg) {
        if (!sender.hasPermission(cfg.permissions().admin())) {
            sender.sendMessage(Text.error("You lack the admin permission."));
            return;
        }
        plugin.reloadAll();
        sender.sendMessage(Text.success("Configuration reloaded."));
    }

    private void killSwitch(CommandSender sender, String[] args, BuilderConfig cfg) {
        if (!sender.hasPermission(cfg.permissions().admin())) {
            sender.sendMessage(Text.error("You lack the admin permission."));
            return;
        }
        if (args.length < 2) {
            sender.sendMessage(Text.info("Kill switch is currently "
                    + (cfg.safety().killSwitch() ? "ON" : "OFF") + ". Use /vbuild killswitch on|off."));
            return;
        }
        boolean on = args[1].equalsIgnoreCase("on") || args[1].equalsIgnoreCase("true");
        plugin.getConfig().set("safety.killSwitch", on);
        plugin.saveConfig();
        plugin.reloadAll();
        sender.sendMessage(Text.warn("Kill switch " + (on ? "ENABLED" : "disabled") + "."));
        if (on) {
            plugin.jobManager().stopAll();
        }
    }

    private void help(CommandSender sender) {
        sender.sendMessage(Text.prefix().append(Text.raw("Victus AI Builder commands")));
        sender.sendMessage(Text.raw("  /vbuild build <prompt>   ask the AI to build"));
        sender.sendMessage(Text.raw("  /vbuild preview [token]  show a ghost preview"));
        sender.sendMessage(Text.raw("  /vbuild confirm <token>  place a previewed build"));
        sender.sendMessage(Text.raw("  /vbuild discard <token>  discard a preview"));
        sender.sendMessage(Text.raw("  /vbuild undo | redo      undo/redo your builds"));
        sender.sendMessage(Text.raw("  /vbuild jobs | cancel <id> | pause|resume <id>"));
        sender.sendMessage(Text.raw("  /vbuild wand | menu      build wand / chest GUI"));
        sender.sendMessage(Text.raw("  /vbuild import|export <file>   .schem support (admin)"));
        sender.sendMessage(Text.raw("  /vbuild stop | reload | killswitch on|off   (admin)"));
    }

    // ------------------------------------------------------------------ helpers

    private Player requirePlayer(CommandSender sender) {
        if (sender instanceof Player player) {
            return player;
        }
        sender.sendMessage(Text.error("That subcommand can only be used in game."));
        return null;
    }

    private boolean onCooldown(Player player, BuilderConfig cfg) {
        if (player.hasPermission("victusbuilder.bypass.limits")) {
            return false;
        }
        Long until = cooldowns.get(player.getUniqueId());
        if (until != null && until > System.currentTimeMillis()) {
            long secs = (until - System.currentTimeMillis()) / 1000;
            player.sendMessage(Text.warn("Please wait " + secs + "s before building again."));
            return true;
        }
        return false;
    }

    private Path schematicsDir(BuilderConfig cfg) {
        return plugin.getDataFolder().toPath().resolve(cfg.ui().schematicsFolder());
    }

    private static String sanitize(String name) {
        return name.replaceAll("[^A-Za-z0-9_\\-]", "_");
    }

    // ------------------------------------------------------------------ tab completion

    @Override
    public List<String> onTabComplete(CommandSender sender, Command command, String alias, String[] args) {
        if (args.length == 1) {
            return SUBS.stream().filter(s -> s.startsWith(args[0].toLowerCase())).toList();
        }
        String sub = args[0].toLowerCase();
        if (args.length == 2) {
            switch (sub) {
                case "cancel" -> {
                    List<String> ids = new ArrayList<>();
                    for (BuildJob job : plugin.jobManager().all()) {
                        ids.add(job.id().substring(0, 8));
                    }
                    return ids.stream().filter(s -> s.startsWith(args[1])).toList();
                }
                case "pause", "resume", "stop" -> {
                    List<String> ids = new ArrayList<>();
                    for (BuildJob job : plugin.jobManager().all()) {
                        ids.add(job.id().substring(0, 8));
                    }
                    return ids.stream().filter(s -> s.startsWith(args[1])).toList();
                }
                case "killswitch" -> {
                    return List.of("on", "off").stream().filter(s -> s.startsWith(args[1].toLowerCase())).toList();
                }
                case "preview", "confirm", "discard" -> {
                    return List.of();
                }
                default -> {
                    return List.of();
                }
            }
        }
        return List.of();
    }
}
