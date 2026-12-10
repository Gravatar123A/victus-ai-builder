package com.victus.builder.plugin;

import com.google.gson.JsonObject;
import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.Bounds;
import com.victus.builder.dsl.BuildPlan;
import com.victus.builder.dsl.Palette;
import com.victus.builder.dsl.Vec3;
import com.victus.builder.exec.Pos;
import com.victus.builder.exec.GatewayOwner;
import com.victus.builder.generators.GeneratorRegistry;
import com.victus.builder.json.BuildDslJson;
import com.victus.builder.json.RegionScanJson;
import com.victus.builder.scan.RegionScan;
import com.victus.builder.scan.RegionScanner;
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
import java.util.Map;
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
        this.jobManager.setCompletionHook(this::reportJobResult);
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
        } else if (!accepted) {
            rejectPlan(job.id(), "The game server refused the job: the kill switch is on or the queue is full.");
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
            case "plan.apply", "edit.apply" -> {
                try {
                    if (type.equals("plan.apply")) {
                        handlePlanApply(message);
                    } else {
                        handleEditApply(message);
                    }
                } catch (RuntimeException e) {
                    rejectPlan(opt(message, "id"), "Could not prepare build: " + e.getMessage());
                }
            }
            case "region.request" -> handleRegionRequest(message);
            case "job.cancel" -> {
                String id = opt(message, "id");
                if (id != null) {
                    jobManager.cancel(id);
                }
            }
            case "history.undo" -> handleHistory(message, true);
            case "history.redo" -> handleHistory(message, false);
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
            rejectPlan(opt(message, "id"), "plan.apply without a plan payload");
            return;
        }
        applyPlan(planJson, message);
    }

    /**
     * `edit.apply`: a targeted diff emitted by the gateway's editor. It is wrapped into a minimal
     * BuildPlan (anchor = the scanned region's absolute minimum) and queued exactly like a build, so
     * it goes through the same validation, protection, confirmation and undo paths.
     */
    private void handleEditApply(JsonObject message) {
        if (!message.has("ops") || !message.get("ops").isJsonArray() || message.getAsJsonArray("ops").isEmpty()) {
            rejectPlan(opt(message, "id"), "edit.apply without any ops");
            return;
        }
        JsonObject planJson = new JsonObject();
        planJson.addProperty("dsl", BuildPlan.DSL_ID);
        planJson.addProperty("version", BuildPlan.CURRENT_VERSION);
        Bounds bounds = message.has("bounds") && !message.get("bounds").isJsonNull()
                ? BuildDslJson.gson().fromJson(message.get("bounds"), Bounds.class)
                : null;
        Vec3 anchor = message.has("anchor") && !message.get("anchor").isJsonNull()
                ? BuildDslJson.gson().fromJson(message.get("anchor"), Vec3.class)
                : (bounds == null ? Vec3.ZERO : bounds.min());
        planJson.add("anchor", BuildDslJson.gson().toJsonTree(anchor));
        if (bounds != null) {
            planJson.add("bounds", message.get("bounds"));
        }
        if (message.has("palette") && !message.get("palette").isJsonNull()) {
            planJson.add("palette", message.get("palette"));
        }
        planJson.add("ops", message.getAsJsonArray("ops"));
        if (message.has("world") && !message.get("world").isJsonNull()) {
            planJson.addProperty("world", message.get("world").getAsString());
        }
        applyPlan(planJson.toString(), message);
    }

    /** Shared tail for `plan.apply` and `edit.apply`: validate, guard, then confirm or queue. */
    private void applyPlan(String planJson, JsonObject message) {
        BuildPlan plan;
        try {
            plan = BuildDslJson.parsePlan(planJson);
        } catch (RuntimeException e) {
            rejectPlan(opt(message, "id"), "Rejected plan: " + e.getMessage());
            return;
        }

        UUID owner = GatewayOwner.resolve(opt(message, "player"));
        String ownerName = opt(message, "name");
        String jobId = opt(message, "id");
        String prompt = opt(message, "prompt");

        World world = resolveWorld(plan, owner);
        if (world == null) {
            rejectPlan(jobId, "Could not resolve the target world");
            return;
        }

        JobFactory.Result result = JobFactory.fromPlan(this, config, registry, plan, world,
                owner == null ? new UUID(0, 0) : owner, ownerName == null ? "console" : ownerName,
                prompt == null ? "ai build" : prompt, jobId);

        if (result instanceof JobFactory.Result.Error error) {
            rejectPlan(jobId, "Plan rejected: " + error.message()
                    + (error.validation() != null ? " | " + error.validation().summary() : ""));
            return;
        }
        JobFactory.Result.Ok ok = (JobFactory.Result.Ok) result;
        if (ok.compiled() != null && protection != null) {
            String reason = protection.denyReason(world, ok.compiled().absoluteBounds());
            if (reason != null) {
                rejectPlan(jobId, "Build refused by protection: " + reason);
                notifyOwner(owner, Text.error("Build refused: " + reason + "."));
                return;
            }
        }
        BuildJob job = ok.job();
        maybeConfirmOrSubmit(job, owner);
    }

    private void rejectPlan(String jobId, String error) {
        getLogger().warning(error);
        if (gateway != null && jobId != null) {
            JsonObject result = new JsonObject();
            result.addProperty("type", "job.result");
            result.addProperty("id", jobId);
            result.addProperty("status", "failed");
            result.addProperty("error", error);
            gateway.send(result);
        }
    }

    /**
     * `region.request`: scan a real region into a compact palette-indexed scan and reply with
     * `region.result`. The gateway uses it to build the Editor's context and to verify placements.
     */
    private void handleRegionRequest(JsonObject message) {
        String requestId = opt(message, "id");
        JsonObject result = new JsonObject();
        result.addProperty("type", "region.result");
        if (requestId != null) {
            result.addProperty("id", requestId);
        }
        String worldName = opt(message, "world");
        World world = worldName == null ? null : Bukkit.getWorld(worldName);
        if (world == null && !Bukkit.getWorlds().isEmpty()) {
            world = Bukkit.getWorlds().get(0);
        }
        if (world == null || !message.has("region") || message.get("region").isJsonNull()) {
            result.addProperty("ok", false);
            result.addProperty("error", "no world or region to scan");
            gateway.send(result);
            return;
        }
        try {
            Bounds region = BuildDslJson.gson().fromJson(message.get("region"), Bounds.class);
            Palette palette = message.has("palette") && !message.get("palette").isJsonNull()
                    ? BuildDslJson.gson().fromJson(message.get("palette"), Palette.class)
                    : null;
            RegionScan scan = RegionScanner.scan(new PaperWorldView(world), region, palette);
            result.addProperty("ok", true);
            result.add("scan", BuildDslJson.gson().toJsonTree(scan));
        } catch (RuntimeException e) {
            result.addProperty("ok", false);
            result.addProperty("error", e.getMessage());
        }
        gateway.send(result);
    }

    /** `history.undo` / `history.redo`: apply the player's top undo/redo snapshot and report back. */
    private void handleHistory(JsonObject message, boolean undo) {
        String requestId = opt(message, "id");
        UUID playerId = GatewayOwner.resolve(opt(message, "player"));
        JsonObject result = new JsonObject();
        result.addProperty("type", "history.result");
        if (requestId != null) {
            result.addProperty("id", requestId);
        }
        if (playerId != null) {
            result.addProperty("player", playerId.toString());
        }
        result.addProperty("action", undo ? "undo" : "redo");

        String jobId = opt(message, "jobId");
        String worldName = opt(message, "world");
        World world = worldName == null ? null : Bukkit.getWorld(worldName);
        if ((worldName == null || worldName.isBlank()) && !Bukkit.getWorlds().isEmpty()) {
            world = Bukkit.getWorlds().get(0);
        }
        if (world == null || jobId == null) {
            result.addProperty("ok", false);
            result.addProperty("error", "The job world is unavailable or the job id is missing");
            gateway.send(result);
            return;
        }
        try {
            var snapshot = undoService.applyJob(playerId, world, jobId, undo);
            result.addProperty("ok", snapshot != null);
            result.addProperty("blocks", snapshot == null ? 0 : snapshot.entries().size());
            if (snapshot == null) {
                result.addProperty("error", "This job is not the latest " + (undo ? "undoable" : "redoable")
                        + " job for its owner, or its snapshot is no longer retained");
            }
        } catch (RuntimeException e) {
            result.addProperty("ok", false);
            result.addProperty("error", "History operation failed: " + e.getMessage());
        }
        gateway.send(result);
    }

    /** Job completion callback: report `job.result` (with a scan the critic can consume). */
    private void reportJobResult(BuildJob job) {
        if (gateway == null) {
            return;
        }
        JsonObject msg = new JsonObject();
        msg.addProperty("type", "job.result");
        msg.addProperty("id", job.id());
        String status = switch (job.state()) {
            case CANCELLED -> "cancelled";
            case FAILED -> "failed";
            default -> "done";
        };
        msg.addProperty("status", status);
        msg.addProperty("blocks", job.totalBlocks());
        if (job.state() == BuildJob.State.DONE && config.ai().autoFixIterations() > 0) {
            JsonObject scan = scanJob(job);
            if (scan != null) {
                msg.add("scan", scan);
            }
        }
        gateway.send(msg);
    }

    /** Scan the just-placed bounding box for the critic, or null when it is too large/empty. */
    private JsonObject scanJob(BuildJob job) {
        if (job.entries().isEmpty()) {
            return null;
        }
        int minX = Integer.MAX_VALUE;
        int minY = Integer.MAX_VALUE;
        int minZ = Integer.MAX_VALUE;
        int maxX = Integer.MIN_VALUE;
        int maxY = Integer.MIN_VALUE;
        int maxZ = Integer.MIN_VALUE;
        for (Map.Entry<Pos, BlockRef> e : job.entries()) {
            Pos p = e.getKey();
            minX = Math.min(minX, p.x());
            maxX = Math.max(maxX, p.x());
            minY = Math.min(minY, p.y());
            maxY = Math.max(maxY, p.y());
            minZ = Math.min(minZ, p.z());
            maxZ = Math.max(maxZ, p.z());
        }
        Bounds region = new Bounds(new Vec3(minX, minY, minZ), new Vec3(maxX, maxY, maxZ));
        if (region.volume() > RegionScanner.DEFAULT_MAX_VOLUME) {
            getLogger().info("post-build verify skipped: region is " + region.volume() + " blocks");
            return null;
        }
        try {
            RegionScan scan = RegionScanner.scan(new PaperWorldView(job.world()), region, null);
            return BuildDslJson.gson().toJsonTree(scan).getAsJsonObject();
        } catch (RuntimeException e) {
            getLogger().warning("post-build scan failed: " + e.getMessage());
            return null;
        }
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
            return Bukkit.getWorld(plan.world());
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
