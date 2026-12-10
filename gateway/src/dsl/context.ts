import type { BuildOp, BuildPlan } from './types.js';

/**
 * A compact, text-only description of a prior plan, fed to the planner as `CONTEXT` so a follow-up
 * request ("make it taller", "add a second floor") continues the same structure instead of starting
 * from scratch. Deliberately small: names, bounds, palette and a one-line-per-section op sketch.
 */
export function priorPlanContext(plan: BuildPlan, maxSections = 12, maxOpsPerSection = 6): string {
  const lines: string[] = [];
  const name = plan.meta && typeof plan.meta.name === 'string' ? plan.meta.name : 'previous build';
  lines.push(`Previous build: ${name} (intent ${plan.meta?.intent ?? 'unknown'})`);
  if (plan.bounds) {
    lines.push(`Footprint (anchor-relative): ${fmt(plan.bounds.min)} .. ${fmt(plan.bounds.max)}`);
  }
  if (plan.palette?.entries?.length) {
    lines.push(`Palette keys: ${plan.palette.entries.map((e) => e.id).join(', ')}`);
  }

  const sections = plan.sections ?? [];
  if (sections.length) {
    lines.push('Sections:');
    for (const s of sections.slice(0, maxSections)) {
      const ops = sketchOps(s.ops ?? [], maxOpsPerSection);
      const bounds = s.bounds ? ` ${fmt(s.bounds.min)}..${fmt(s.bounds.max)}` : '';
      lines.push(`  - ${s.id} [${s.kind}]${bounds}${ops ? `: ${ops}` : ''}`);
    }
    if (sections.length > maxSections) {
      lines.push(`  - ... ${sections.length - maxSections} more section(s)`);
    }
  } else if (plan.ops?.length) {
    lines.push(`Ops: ${sketchOps(plan.ops, maxOpsPerSection * 2)}`);
  }
  return lines.join('\n');
}

function sketchOps(ops: BuildOp[], max: number): string {
  const parts = ops.slice(0, max).map(describeOp);
  if (ops.length > max) {
    parts.push(`+${ops.length - max} more`);
  }
  return parts.join('; ');
}

function describeOp(op: BuildOp): string {
  const region = op.region as { min?: unknown; max?: unknown } | undefined;
  const where = region?.min && region?.max && isPoint(region.min) && isPoint(region.max)
    ? `@${fmt(region.min)}`
    : '';
  const block = op.block ? blockName(op.block) : '';
  return `${op.op}${where}${block ? `:${block}` : ''}`;
}

function blockName(block: unknown): string {
  if (typeof block === 'string') {
    return block;
  }
  if (typeof block === 'object' && block !== null) {
    const b = block as { block?: unknown; from?: unknown };
    if (typeof b.block === 'string') {
      return b.block;
    }
    if (typeof b.from === 'string') {
      return `from:${b.from}`;
    }
  }
  return '';
}

function isPoint(p: unknown): p is { x: number; y: number; z: number } {
  return typeof p === 'object' && p !== null && 'x' in p && 'y' in p && 'z' in p;
}

function fmt(p: { x: number; y: number; z: number }): string {
  return `${p.x},${p.y},${p.z}`;
}
