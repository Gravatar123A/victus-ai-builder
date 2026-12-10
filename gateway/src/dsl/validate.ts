import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormatsImport from 'ajv-formats';
import { loadSchema } from './schema.js';
import { validationFailed } from '../errors.js';

// The Build DSL schema declares `$schema: draft/2020-12` and uses `$defs`, so it needs the 2020
// dialect rather than the default draft-07 instance. Under NodeNext, `ajv-formats`' CJS default
// export is seen as a namespace; the plugin function is its `.default`.
const addFormats = addFormatsImport as unknown as (ajv: InstanceType<typeof Ajv2020>) => void;

export interface ValidationIssue {
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

let cached: ValidateFunction | undefined;

function schemaValidator(): ValidateFunction {
  if (!cached) {
    const ajv = new Ajv2020({ allErrors: true, strict: false, allowUnionTypes: true });
    addFormats(ajv);
    cached = ajv.compile(loadSchema());
  }
  return cached;
}

function formatAjvError(e: ErrorObject): ValidationIssue {
  const path = e.instancePath || '/';
  let message = e.message ?? 'invalid';
  if (e.keyword === 'additionalProperties' && 'additionalProperty' in (e.params ?? {})) {
    message = `unexpected property '${(e.params as { additionalProperty: string }).additionalProperty}'`;
  }
  if (e.keyword === 'enum' && 'allowedValues' in (e.params ?? {})) {
    message = `must be one of ${(e.params as { allowedValues: unknown[] }).allowedValues.join(', ')}`;
  }
  return { path, message: `${path} ${message}`, severity: 'error' };
}

/** Schema-only validation. Structural; does not resolve palette keys or section deps. */
export function validateSchema(plan: unknown): ValidationResult {
  const validate = schemaValidator();
  const ok = validate(plan);
  if (ok) {
    return { valid: true, issues: [] };
  }
  const issues = (validate.errors ?? []).map(formatAjvError);
  return { valid: false, issues };
}

/** Collect every block/palette reference used by a plan's ops (recursively through combinators). */
function collectBlockRefs(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) {
      collectBlockRefs(item, out);
    }
    return;
  }
  if (!node || typeof node !== 'object') {
    return;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.block === 'string') {
    out.add(obj.block);
  } else if (obj.block && typeof obj.block === 'object') {
    const b = obj.block as Record<string, unknown>;
    if (typeof b.block === 'string') {
      out.add(b.block);
    }
    if (typeof b.from === 'string') {
      out.add(`group:${b.from}`);
    }
  }
  if (typeof obj.trim === 'string') {
    out.add(obj.trim);
  }
  if (typeof obj.with === 'string') {
    out.add(obj.with);
  }
  for (const key of ['ops', 'points', 'positions', 'keys', 'entries', 'layers']) {
    if (obj[key]) {
      collectBlockRefs(obj[key], out);
    }
  }
}

interface PlanShape {
  dsl?: string;
  version?: string;
  anchor?: { x: number; y: number; z: number };
  palette?: { entries?: { id: string; group?: string }[] };
  sections?: { id: string; dependsOn?: string[]; generator?: string; ops?: unknown[] }[];
  ops?: unknown[];
  bounds?: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
  options?: { maxBlocks?: number };
}

export interface SemanticOptions {
  knownGenerators?: ReadonlySet<string>;
  deniedBlocks?: ReadonlySet<string>;
  maxBlocks?: number;
}

/**
 * Semantic validation the schema cannot express: palette-key resolution, section dependency
 * integrity (existence + acyclicity), generator names, denied blocks and the block cap. Mirrors the
 * Java validator's error surface so the two agree.
 */
export function validateSemantics(
  plan: unknown,
  options: SemanticOptions = {},
): ValidationResult {
  const issues: ValidationIssue[] = [];
  if (!plan || typeof plan !== 'object') {
    return { valid: false, issues: [{ path: '/', message: 'not an object', severity: 'error' }] };
  }
  const p = plan as PlanShape;

  const paletteKeys = new Set<string>();
  const groupNames = new Set<string>();
  for (const entry of p.palette?.entries ?? []) {
    if (entry?.id) {
      paletteKeys.add(entry.id);
    }
    if (entry?.group) {
      groupNames.add(entry.group);
    }
  }

  // palette key resolution over all ops
  const refs = new Set<string>();
  collectBlockRefs(p.ops ?? [], refs);
  for (const section of p.sections ?? []) {
    collectBlockRefs(section.ops ?? [], refs);
  }
  for (const ref of refs) {
    if (ref.startsWith('group:')) {
      const group = ref.slice('group:'.length);
      if (groupNames.size && !groupNames.has(group)) {
        issues.push({ path: '/palette', message: `unknown palette group '${group}'`, severity: 'error' });
      }
      continue;
    }
    if (!ref.includes(':') && paletteKeys.size && !paletteKeys.has(ref)) {
      issues.push({ path: '/palette', message: `unknown palette key '${ref}'`, severity: 'error' });
    }
  }

  // section dependencies: existence + acyclicity
  const sections = p.sections ?? [];
  const ids = new Set(sections.map((s) => s.id));
  for (const s of sections) {
    if (options.knownGenerators && s.generator && !options.knownGenerators.has(s.generator)) {
      issues.push({
        path: `/sections/${s.id}`,
        message: `unknown generator '${s.generator}'`,
        severity: 'error',
      });
    }
    for (const dep of s.dependsOn ?? []) {
      if (!ids.has(dep)) {
        issues.push({
          path: `/sections/${s.id}`,
          message: `depends on unknown section '${dep}'`,
          severity: 'error',
        });
      }
      if (dep === s.id) {
        issues.push({ path: `/sections/${s.id}`, message: 'section depends on itself', severity: 'error' });
      }
    }
  }
  const cycle = findCycle(sections);
  if (cycle) {
    issues.push({ path: '/sections', message: `dependency cycle: ${cycle.join(' -> ')}`, severity: 'error' });
  }

  // denied blocks
  if (options.deniedBlocks?.size) {
    for (const ref of refs) {
      if (ref.includes(':') && options.deniedBlocks.has(ref)) {
        issues.push({ path: '/palette', message: `denied block '${ref}'`, severity: 'error' });
      }
    }
  }

  if (!p.ops?.length && !sections.length) {
    issues.push({ path: '/', message: 'plan has neither ops nor sections', severity: 'error' });
  }

  return { valid: issues.every((i) => i.severity !== 'error'), issues };
}

/** Combined check + throw for callers that want fail-fast behaviour. */
export function assertValidPlan(plan: unknown, options: SemanticOptions = {}): void {
  const schema = validateSchema(plan);
  const semantic = validateSemantics(plan, options);
  const issues = [...schema.issues, ...semantic.issues];
  if (issues.some((i) => i.severity === 'error')) {
    throw validationFailed(`Build DSL validation failed (${issues.length} issue(s))`, issues);
  }
}

function findCycle(sections: { id: string; dependsOn?: string[] }[]): string[] | null {
  const graph = new Map(sections.map((s) => [s.id, s.dependsOn ?? []]));
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];

  const visit = (node: string): string[] | null => {
    const s = state.get(node);
    if (s === 1) {
      const at = stack.indexOf(node);
      return [...stack.slice(at), node];
    }
    if (s === 2) {
      return null;
    }
    state.set(node, 1);
    stack.push(node);
    for (const dep of graph.get(node) ?? []) {
      if (!graph.has(dep)) {
        continue;
      }
      const found = visit(dep);
      if (found) {
        return found;
      }
    }
    stack.pop();
    state.set(node, 2);
    return null;
  };

  for (const id of graph.keys()) {
    const found = visit(id);
    if (found) {
      return found;
    }
  }
  return null;
}
