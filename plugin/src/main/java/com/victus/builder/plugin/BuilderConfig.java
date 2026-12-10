package com.victus.builder.plugin;

import org.bukkit.configuration.file.FileConfiguration;

import java.util.List;

/**
 * Typed view over {@code config.yml}. Every value is also writable at runtime by the panel; this
 * record is rebuilt on {@code /vbuild reload} and after API-driven changes.
 */
public record BuilderConfig(
        Gateway gateway,
        ServerIdentity server,
        Ai ai,
        Limits limits,
        Execution execution,
        History history,
        Safety safety,
        PermissionMap permissions,
        Ui ui,
        Protections protections,
        Logging logging) {

    public record Gateway(String url, String token, int reconnectSeconds, int maxBackoffSeconds,
                          int heartbeatSeconds, boolean failClosed, String tlsPin) { }

    public record ServerIdentity(String id, String name) { }

    public record Ai(String builderModel, String plannerModel, String thinking, String reasoningEffort,
                     String preview, int autoFixIterations, boolean estimateBeforeRun,
                     int confirmAboveBlocks, int adminApprovalAboveBlocks) { }

    public record Limits(int maxBlocksPerJob, long maxJobVolume, int maxHeight, int maxSections,
                         int maxOps, int playerCooldownSeconds, int serverConcurrentJobs, int maxJobsQueued,
                         List<String> allowedWorlds, boolean keepNaturalTerrain, String replacePolicy) { }

    public record Execution(int blocksPerTick, int tickBudgetMs, int chunksPerTick, boolean requireLoadedChunks,
                            boolean immediateLighting, int memoryCapPercent, boolean resumeAfterRestart) { }

    public record History(int undoRetentionJobs, int undoRetentionDays, long undoRetentionBytes,
                          boolean snapshotBefore) { }

    public record Safety(boolean killSwitch, boolean requireConfirmation, boolean auditLog,
                         boolean allowOnlyRegisteredGenerators, boolean respectProtections,
                         List<String> deniedBlocks, List<String> adminOnlyBlocks, boolean allowAdminBlocks) { }

    public record PermissionMap(String view, String build, String edit, String undo, String admin) { }

    public record Ui(boolean bossBar, boolean clickableChat, boolean ghostPreview, String wandMaterial,
                     String schematicsFolder, String languageFile) { }

    public record Protections(boolean respectWorldBorder, List<String> denyRegions,
                              List<String> denyWorldGuardRegions) { }

    public record Logging(String level, boolean logModelPayloads, String journalFolder) { }

    public static BuilderConfig load(FileConfiguration c) {
        return new BuilderConfig(
                new Gateway(
                        c.getString("gateway.url", "wss://ai-builder.victus.example/ws/server"),
                        c.getString("gateway.token", ""),
                        c.getInt("gateway.reconnectSeconds", 5),
                        c.getInt("gateway.maxBackoffSeconds", 120),
                        c.getInt("gateway.heartbeatSeconds", 20),
                        c.getBoolean("gateway.failClosed", true),
                        c.getString("gateway.tlsPin", "")),
                new ServerIdentity(
                        c.getString("server.id", ""),
                        c.getString("server.name", "")),
                new Ai(
                        c.getString("ai.builderModel", "deepseek-flash"),
                        c.getString("ai.plannerModel", "deepseek-v4-pro"),
                        c.getString("ai.thinking", "auto"),
                        c.getString("ai.reasoningEffort", "high"),
                        c.getString("ai.preview", "ghost"),
                        c.getInt("ai.autoFixIterations", 2),
                        c.getBoolean("ai.estimateBeforeRun", true),
                        c.getInt("ai.confirmAboveBlocks", 50000),
                        c.getInt("ai.adminApprovalAboveBlocks", 250000)),
                new Limits(
                        c.getInt("limits.maxBlocksPerJob", 2_000_000),
                        c.getLong("limits.maxJobVolume", 100_663_296L),
                        c.getInt("limits.maxHeight", 384),
                        c.getInt("limits.maxSections", 64),
                        c.getInt("limits.maxOps", 20_000),
                        c.getInt("limits.playerCooldownSeconds", 15),
                        c.getInt("limits.serverConcurrentJobs", 1),
                        c.getInt("limits.maxJobsQueued", 20),
                        c.getStringList("limits.allowedWorlds"),
                        c.getBoolean("limits.keepNaturalTerrain", true),
                        c.getString("limits.replacePolicy", "keep-natural")),
                new Execution(
                        c.getInt("execution.blocksPerTick", 400),
                        c.getInt("execution.tickBudgetMs", 25),
                        c.getInt("execution.chunksPerTick", 4),
                        c.getBoolean("execution.requireLoadedChunks", true),
                        c.getBoolean("execution.immediateLighting", false),
                        c.getInt("execution.memoryCapPercent", 70),
                        c.getBoolean("execution.resumeAfterRestart", true)),
                new History(
                        c.getInt("history.undoRetentionJobs", 25),
                        c.getInt("history.undoRetentionDays", 7),
                        c.getLong("history.undoRetentionBytes", 2_147_483_648L),
                        c.getBoolean("history.snapshotBefore", true)),
                new Safety(
                        c.getBoolean("safety.killSwitch", false),
                        c.getBoolean("safety.requireConfirmation", true),
                        c.getBoolean("safety.auditLog", true),
                        c.getBoolean("safety.allowOnlyRegisteredGenerators", true),
                        c.getBoolean("safety.respectProtections", true),
                        c.getStringList("safety.deniedBlocks"),
                        c.getStringList("safety.adminOnlyBlocks"),
                        c.getBoolean("safety.allowAdminBlocks", false)),
                new PermissionMap(
                        c.getString("permissions.view", "victusbuilder.view"),
                        c.getString("permissions.build", "victusbuilder.build"),
                        c.getString("permissions.edit", "victusbuilder.edit"),
                        c.getString("permissions.undo", "victusbuilder.undo"),
                        c.getString("permissions.admin", "victusbuilder.admin")),
                new Ui(
                        c.getBoolean("ui.bossBar", true),
                        c.getBoolean("ui.clickableChat", true),
                        c.getBoolean("ui.ghostPreview", true),
                        c.getString("ui.wandMaterial", "minecraft:golden_hoe"),
                        c.getString("ui.schematicsFolder", "schematics"),
                        c.getString("ui.languageFile", "lang/en_us.yml")),
                new Protections(
                        c.getBoolean("protections.respectWorldBorder", true),
                        c.getStringList("protections.denyRegions"),
                        c.getStringList("protections.denyWorldGuardRegions")),
                new Logging(
                        c.getString("logging.level", "INFO"),
                        c.getBoolean("logging.logModelPayloads", false),
                        c.getString("logging.journalFolder", "journals")));
    }

    /** The throttle settings derived from the execution block. */
    public com.victus.builder.exec.TickThrottle.Settings throttleSettings() {
        return new com.victus.builder.exec.TickThrottle.Settings(
                execution.blocksPerTick(),
                Math.max(1, execution.blocksPerTick() / 8),
                Math.max(execution.blocksPerTick(), execution.blocksPerTick() * 10),
                execution.tickBudgetMs(),
                0.25);
    }

    /** The history retention policy derived from the history block. */
    public com.victus.builder.exec.HistoryManager.Retention historyRetention() {
        return new com.victus.builder.exec.HistoryManager.Retention(
                history.undoRetentionJobs(),
                history.undoRetentionDays() * 24L * 60 * 60 * 1000,
                history.undoRetentionBytes());
    }
}
