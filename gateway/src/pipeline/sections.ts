import { addUsage, emptyUsage, type Usage } from '../ai/types.js';
import type { BuildOp, PlanSpec, Section } from '../dsl/types.js';
import type { Agents } from './agents.js';
import type { EmitFn } from './events.js';

export interface SectionRunResult {
  opsBySection: Record<string, BuildOp[]>;
  usage: Usage;
  failed: { id: string; reason: string }[];
}

export interface SectionRunOptions {
  concurrency?: number;
  emit: EmitFn;
  userId?: string;
  signal?: AbortSignal;
  /** Optional validator used to feed errors back for one repair attempt per section. */
  validate?: (sectionId: string, ops: BuildOp[]) => string[];
}

/**
 * Run section builders in dependency order, parallelising independent sections. Sections at the same
 * topological level build concurrently (bounded by `concurrency`); a section starts only once its
 * dependencies have completed. Each section gets one repair attempt if the validator flags its ops.
 */
export async function runSections(
  agents: Agents,
  plan: PlanSpec,
  options: SectionRunOptions,
): Promise<SectionRunResult> {
  const sections = plan.sections ?? [];
  const concurrency = Math.max(1, options.concurrency ?? 4);
  const opsBySection: Record<string, BuildOp[]> = {};
  const failed: { id: string; reason: string }[] = [];
  let usage = emptyUsage();

  const byId = new Map(sections.map((s) => [s.id, s]));
  const levels = topoLevels(sections);
  options.emit({ type: 'stage', stage: 'sections', status: 'running', detail: `${sections.length} section(s)` });

  for (const level of levels) {
    const runnable = level
      .map((id) => byId.get(id))
      .filter((s): s is Section => Boolean(s))
      .filter((s) => !failed.some((f) => f.id === s.id));

    await runWithConcurrency(runnable, concurrency, async (section) => {
      const feedback: string[] = [];
      let result = await agents.buildSection(plan, section, feedback, {
        userId: options.userId,
        signal: options.signal,
      });
      usage = addUsage(usage, result.usage);

      if (result.value?.ops && options.validate) {
        const issues = options.validate(section.id, result.value.ops);
        if (issues.length) {
          feedback.push(...issues);
          const repaired = await agents.buildSection(plan, section, feedback, {
            userId: options.userId,
            signal: options.signal,
          });
          usage = addUsage(usage, repaired.usage);
          if (repaired.value?.ops) {
            result = repaired;
          }
        }
      }

      if (!result.value?.ops) {
        failed.push({ id: section.id, reason: 'section builder returned no usable ops' });
        options.emit({
          type: 'stage',
          stage: 'sections',
          status: 'warning',
          detail: `section '${section.id}' failed; skipped`,
        });
        return;
      }
      opsBySection[section.id] = result.value.ops;
      options.emit({ type: 'stage', stage: 'sections', status: 'info', detail: `section '${section.id}' done` });
    });
  }

  options.emit({
    type: 'stage',
    stage: 'sections',
    status: failed.length ? 'warning' : 'ok',
    detail: `${Object.keys(opsBySection).length}/${sections.length} section(s) built`,
  });
  return { opsBySection, usage, failed };
}

/** Kahn-style topological levels; sections with unknown deps are treated as roots. */
export function topoLevels(sections: Section[]): string[][] {
  const ids = new Set(sections.map((s) => s.id));
  const remaining = new Map<string, Set<string>>();
  for (const s of sections) {
    remaining.set(s.id, new Set((s.dependsOn ?? []).filter((d) => ids.has(d))));
  }
  const levels: string[][] = [];
  const done = new Set<string>();
  while (done.size < sections.length) {
    const level: string[] = [];
    for (const [id, deps] of remaining) {
      if (done.has(id)) {
        continue;
      }
      if ([...deps].every((d) => done.has(d))) {
        level.push(id);
      }
    }
    if (level.length === 0) {
      // cycle or unresolvable: flush the rest in declaration order to avoid an infinite loop
      for (const s of sections) {
        if (!done.has(s.id)) {
          level.push(s.id);
        }
      }
    }
    for (const id of level) {
      done.add(id);
    }
    levels.push(level);
  }
  return levels;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    for (;;) {
      const current = index++;
      if (current >= items.length) {
        return;
      }
      await worker(items[current]!);
    }
  });
  await Promise.all(runners);
}
