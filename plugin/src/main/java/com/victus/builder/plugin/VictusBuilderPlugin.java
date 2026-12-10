package com.victus.builder.plugin;

import com.google.gson.JsonObject;
import com.victus.builder.dsl.BuildPlan;
import com.victus.builder.generators.GeneratorRegistry;
import com.victus.builder.json.BuildDslJson;
import com.victus.builder.plugin.command.VBuildCommand;
import com.victus.builder.plugin.gui.BuilderGui;
import com.victus.builder.plugin.history.UndoService;
import com.victus.builder.plugin.job.BuildJob;
import com.victus.builder.plugin.job.JobFactory;
import com.victus.builder.plugin.job.JobManager;
import com.victus.builder.plugin.preview.PreviewService;
import com.victus.builder.plugin.protect.Protection;
import com.victus.builder.plugin.protect.ProtectionGuard;
import com.victus.builder.plugin.wand.BuildWand;
import com.victus.builder.plugin.wand.SelectionStore;
import com.victus.builder.plugin.ws.GatewayClient;
import net.kyori.adventure.text.format.NamedTextColor;
import org.bukkit.Bukkit;
import org.bukkit.World;
import org.bukkit.command.PluginCommand;
import org.bukkit.entity.Player;
import org.bukkit.plugin.java.JavaPlugin;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;

/**
 * VictusBuilder entry point. Wires the Paper-free core (DSL, validator, compiler, executor) to the
 * live server: the outbound gateway socket, the tick-budgeted placer, undo history, ghost preview,
 * the {@code /vbuild} command, the build wand and the chest GUI.
 */
public final class VictusBuilderPlugin extends JavaPlugin {

    private volatile BuilderConfig config;
    private GeneratorRegistry registry;
    private UndoService undoService;
    private JobManager jobManager;
    private PreviewService previewService;
    private SelectionStore selections;
    private BuildWand wand;
    private BuilderGui gui;
    private GatewayClient gateway;
    private ProtectionGuard protection;

    @Override
    public void onEnable() {
        saveDefaultConfig();
        this.config = BuilderConfig.load(getConfig());
        this.registry = GeneratorRegistry.defaults();
        this.undoService = new UndoService(this, config);
        this.jobManager = new JobManager(this, config, undoService);
        this.previewService = new PreviewService();
        this.selections = new SelectionStore();
        this.wand = new BuildWand(selections);
        this.wand.setMaterial(config.ui().wandMaterial());
        this.gui = new BuilderGui(this);
        this.protection = Protection.build(this, config);

        PluginCommand command = getCommand("vbuild");
        if (command != null) {
            VBuildCommand executor = new VBuildCommand(this);
            command.setExecutor(executor);
            command.setTabCompleter(executor);
        } else {
            getLogger().severe("command 'vbuild' is missing from plugin.yml");
        }

        getServer().getPluginManager().registerEvents(wand, this);
        getServer().getPluginManager().registerEvents(gui, this);

        // One tick task drives placement, throttling and the boss bar.
        Schedulers.runTimer(this, 1L, 1L, this::tick);

        this.gateway = new GatewayClient(this, config, new GatewayListener());
        gateway.start();

        reportStaleJournals();

        getLogger().info("VictusBuilder enabled (v" + getPluginMeta().getVersion()
                + ", generators=" + registry.names().size() + ")");
    }

    @Override
    public void onDisable() {
        if (gateway != null) {
            gateway.stop();
        }
        if (jobManager != null) {
            jobManager.stopAll();
        }
        getLogger().info("VictusBuilder disabled.");
    }

    private void tick() {
        try {
            jobManager.tick();
        } catch (Throwable t) {
            getLogger().warning("job tick failed: " + t);
        }
    }

    // ------------------------------------------------------------------ services

    public BuilderConfig config() {
        return config;
    }

    public GeneratorRegistry registry() {
        return registry;
    }

    public JobManager jobManager() {
        return jobManager;
    }

    public UndoService undoService() {
        return undoService;
    }

    public PreviewService previewService() {
        return previewService;
    }

    public SelectionStore selections() {
        return selections;
    }

    public BuildWand wand() {
        return wand;
    }

    public BuilderGui gui() {
        return gui;
    }

    public GatewayClient gateway() {
        return gateway;
    }

    public void reloadAll() {
        reloadConfig();
        this.config = BuilderConfig.load(getConfig());
        this.protection = Protection.build(this, config);
        jobManager.setConfig(config);
        undoService.setConfig(config);
        wand.setMaterial(config.ui().wandMaterial());
        if (gateway != null) {
            gateway.setConfig(config);
        }
        getLogger().info("configuration reloaded.");
    }

    /** Submit a prepared job, announcing it on the gateway. */
    public void submitJob(BuildJob job) {
        boolean accepted = jobManager.submit(job);
        if (accepted && gateway != null) {
            JsonObject msg = new JsonObject();
            msg.addProperty("type", "job.accepted");
            msg.addProperty("id", job.id());
            msg.addProperty("blocks", job.totalBlocks());
            gateway.send(msg);
        }
    }

    // ------------------------------------------------------------------ gateway inbound

    private final class GatewayListener implements GatewayClient.Listener {

        @Override
        public void onOpen() {
            getLogger().info("connected to gateway.");
        }

        @Override
        public void onClosed(int code, String reason, boolean willRetry) {
            getLogger().info("gateway disconnected (" + code + "): " + reason
                    + (willRetry ? " — will retry" : ""));
        }

        @Override
        public void onMessage(JsonObject message) {
            // Hop to the server thread before touching any world or scheduler state.
            Schedulers.runGlobal(VictusBuilderPlugin.this, () -> handleGatewayMessage(message));
        }
    }

    private void handleGatewayMessage(JsonObject message) {
        String type = message.has("type") ? message.get("type").getAsString() : "";
        switch (type) {
            case "plan.apply" -> handlePlanApply(message);
            case "job.cancel" -> {
                String id = opt(message, "id");
                if (id != null) {
                    jobManager.cancel(id);
                }
            }
            case "stop_all" -> {
                int n = jobManager.stopAll();
                getLogger().info("stop_all cancelled " + n + " job(s).");
            }
            case "config.reload" -> reloadAll();
            case "ping" -> gateway.sendType("pong");
            default -> getLogger().fine("ignoring gateway message type '" + type + "'");
        }
    }

    private void handlePlanApply(JsonObject message) {
        String planJson = message.has("plan") ? message.get("plan").toString() : null;
        if (planJson == null) {
            getLogger().warning("plan.apply without a plan payload");
            return;
        }
        BuildPlan plan;
        try {
            plan = BuildDslJson.parsePlan(planJson);
        } catch (RuntimeException e) {
            getLogger().warning("rejected plan: " + e.getMessage());
            return;
        }

        UUID owner = message.has("player") ? parseUuid(opt(message, "player")) : null;
        String ownerName = opt(message, "name");
        String jobId = opt(message, "id");
        String prompt = opt(message, "prompt");

        World world = resolveWorld(plan, owner);
        if (world == null) {
            getLogger().warning("plan.apply: could not resolve a target world");
            return;
        }

        JobFactory.Result result = JobFactory.fromPlan(this, config, registry, plan, world,
                owner == null ? new UUID(0, 0) : owner, ownerName == null ? "console" : ownerName,
                prompt == null ? "ai build" : prompt, jobId);

        if (result instanceof JobFactory.Result.Error error) {
            getLogger().warning("plan rejected: " + error.message()
                    + (error.validation() != null ? " | " + error.validation().summary() : ""));
            return;
        }
        JobFactory.Result.Ok ok = (JobFactory.Result.Ok) result;
        if (ok.compiled() != null && protection != null) {
            String reason = protection.denyReason(world, ok.compiled().absoluteBounds());
            if (reason != null) {
                getLogger().warning("plan refused by protection: " + reason);
                notifyOwner(owner, Text.error("Build refused: " + reason + "."));
                return;
            }
        }
        BuildJob job = ok.job();
        maybeConfirmOrSubmit(job, owner);
    }

    /** Route a prepared job either through the ghost/confirm handshake or straight to the queue. */
    public void maybeConfirmOrSubmit(BuildJob job, UUID owner) {
        boolean large = job.totalBlocks() > config.ai().confirmAboveBlocks();
        if (config.safety().requireConfirmation() && large) {
            String token = previewService.offer(owner, job.ownerName(), job.prompt(), job.world(), job.entries());
            Player player = owner == null ? null : Bukkit.getPlayer(owner);
            if (player != null) {
                player.sendMessage(Text.info("Preview ready for a " + job.totalBlocks()
                        + "-block build. Confirm to place it."));
                player.sendMessage(Text.button("Build", NamedTextColor.GREEN, "/vbuild confirm " + token,
                                "Place the blocks")
                        .append(net.kyori.adventure.text.Component.text("  "))
                        .append(Text.button("Preview", NamedTextColor.AQUA, "/vbuild preview " + token, "Show the ghost"))
                        .append(net.kyori.adventure.text.Component.text("  "))
                        .append(Text.button("Cancel", NamedTextColor.RED, "/vbuild discard " + token, "Discard")));
            }
            // Park the job by re-creating it on confirm; keep the token→job association in the preview.
            pendingJobs.put(token, job);
        } else {
            submitJob(job);
        }
    }

    private final java.util.Map<String, BuildJob> pendingJobs = new java.util.concurrent.ConcurrentHashMap<>();

    /** Confirm a pending preview: submit the associated job. */
    public BuildJob confirmPending(String token) {
        PreviewService.Pending pending = previewService.take(token);
        if (pending == null) {
            return null;
        }
        return pendingJobs.remove(token);
    }

    public void discardPending(String token) {
        previewService.discard(token);
        pendingJobs.remove(token);
    }

    private void notifyOwner(UUID owner, net.kyori.adventure.text.Component message) {
        if (owner == null) {
            return;
        }
        Player player = Bukkit.getPlayer(owner);
        if (player != null) {
            player.sendMessage(message);
        }
    }

    private World resolveWorld(BuildPlan plan, UUID owner) {
        if (plan.world() != null && !plan.world().isBlank()) {
            World w = Bukkit.getWorld(plan.world());
            if (w != null) {
                return w;
            }
        }
        if (owner != null) {
            Player player = Bukkit.getPlayer(owner);
            if (player != null && player.getWorld() != null) {
                return player.getWorld();
            }
        }
        return Bukkit.getWorlds().isEmpty() ? null : Bukkit.getWorlds().get(0);
    }

    private void reportStaleJournals() {
        Path dir = getDataFolder().toPath().resolve(config.logging().journalFolder());
        if (!Files.isDirectory(dir)) {
            return;
        }
        try (var stream = Files.list(dir)) {
            long count = stream.filter(p -> p.getFileName().toString().endsWith(".journal")).count();
            if (count > 0) {
                getLogger().info(count + " job journal(s) found for resume; they resume when the gateway"
                        + " re-sends a matching job id.");
            }
        } catch (IOException ignored) {
            // best effort
        }
    }

    private static String opt(JsonObject obj, String key) {        return obj.has(key) && !obj.get(key).isJsonNull() ? obj.get(key).getAsString() : null;
    }

    private static UUID parseUuid(String s) {
        if (s == null) {
            return null;
        }
        try {
            return UUID.fromString(s);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
