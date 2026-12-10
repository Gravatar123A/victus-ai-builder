package com.victus.builder.plugin.job;

import com.victus.builder.compiler.CompiledPlan;
import com.victus.builder.compiler.DslCompiler;
import com.victus.builder.dsl.BlockRef;
import com.victus.builder.dsl.BuildPlan;
import com.victus.builder.exec.ExpansionResult;
import com.victus.builder.exec.JobJournal;
import com.victus.builder.exec.OpExpander;
import com.victus.builder.exec.Pos;
import com.victus.builder.exec.TickThrottle;
import com.victus.builder.generators.GeneratorRegistry;
import com.victus.builder.plugin.BuilderConfig;
import com.victus.builder.plugin.PaperWorldView;
import com.victus.builder.validator.PlanValidator;
import com.victus.builder.validator.ValidationResult;
import org.bukkit.World;
import org.bukkit.plugin.Plugin;

import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Turns a validated plan (or a raw block set) into an executable {@link BuildJob}: compile the op
 * stream, expand it against the live world into a deduplicated voxel set, then wrap it with a
 * cursor, throttle and resumable journal. This is the seam between the AI/gateway plan format and
 * the Paper executor.
 */
public final class JobFactory {

    private JobFactory() {
    }

    /** Outcome of preparing a job: either a runnable job or a refusal with a reason. */
    public sealed interface Result {
        record Ok(BuildJob job, ValidationResult validation, CompiledPlan compiled,
                  List<String> warnings) implements Result { }

        record Error(String message, ValidationResult validation) implements Result { }
    }

    public static Result fromPlan(Plugin plugin, BuilderConfig cfg, GeneratorRegistry registry,
                                  BuildPlan plan, World world, UUID owner, String ownerName, String prompt,
                                  String requestedId) {
        ValidationResult validation = new PlanValidator(null, null, null).validate(plan);
        if (validation.hasErrors()) {
            return new Result.Error("Plan failed validation", validation);
        }
        CompiledPlan compiled = DslCompiler.compile(plan, registry == null ? GeneratorRegistry.defaults() : registry);

        long maxBlocks = cfg.limits().maxBlocksPerJob();
        if (compiled.blockCount() > maxBlocks) {
            return new Result.Error("Plan estimates " + compiled.blockCount()
                    + " blocks, over the " + maxBlocks + " limit", validation);
        }

        int seed = plan.options() != null && plan.options().seed() != null ? plan.options().seed() : 0;
        OpExpander.Options options = new OpExpander.Options(
                (int) Math.min(Integer.MAX_VALUE, maxBlocks),
                seed,
                cfg.execution().immediateLighting(),
                cfg.limits().replacePolicy());
        ExpansionResult expanded = OpExpander.expand(compiled.ops(), new PaperWorldView(world),
                plan.palette(), options);
        if (cfg.execution().requireLoadedChunks()) {
            for (Map.Entry<Pos, BlockRef> entry : expanded.buffer().orderedEntries()) {
                Pos p = entry.getKey();
                if (!world.isChunkLoaded(p.x() >> 4, p.z() >> 4)) {
                    return new Result.Error("Target chunks are not loaded. Visit the build region in game, "
                            + "or ask an administrator to enable bounded chunk loading", validation);
                }
            }
        }

        String id = requestedId == null || requestedId.isBlank() ? UUID.randomUUID().toString() : requestedId;
        BuildJob job = new BuildJob(id, owner, ownerName, world, prompt,
                expanded.buffer().orderedEntries(),
                new TickThrottle(cfg.throttleSettings()),
                journalFor(plugin, cfg, id));
        resumeIfCheckpointed(job);
        return new Result.Ok(job, validation, compiled, expanded.warnings());
    }

    public static Result fromEntries(Plugin plugin, BuilderConfig cfg, World world, UUID owner,
                                     String ownerName, String prompt,
                                     List<Map.Entry<Pos, BlockRef>> entries, String requestedId) {
        long maxBlocks = cfg.limits().maxBlocksPerJob();
        if (entries.size() > maxBlocks) {
            return new Result.Error("Selection has " + entries.size() + " blocks, over the " + maxBlocks + " limit", null);
        }
        String id = requestedId == null || requestedId.isBlank() ? UUID.randomUUID().toString() : requestedId;
        BuildJob job = new BuildJob(id, owner, ownerName, world, prompt, entries,
                new TickThrottle(cfg.throttleSettings()),
                journalFor(plugin, cfg, id));
        resumeIfCheckpointed(job);
        return new Result.Ok(job, null, null, List.of());
    }

    /** If a journal exists for this job id, fast-forward the cursor to the last checkpoint. */
    private static void resumeIfCheckpointed(BuildJob job) {
        try {
            JobJournal.Checkpoint cp = job.journal().read().orElse(null);
            if (cp != null && cp.jobId().equals(job.id()) && cp.applied() > 0) {
                job.cursor().seek(cp.applied());
                job.lastApplied(cp.applied());
            }
        } catch (Exception ignored) {
            // A corrupt journal just means we restart from zero.
        }
    }

    private static JobJournal journalFor(Plugin plugin, BuilderConfig cfg, String id) {
        Path dir = plugin.getDataFolder().toPath().resolve(cfg.logging().journalFolder());
        return new JobJournal(dir.resolve(id + ".journal"));
    }
}
