/** TypeScript shapes for the shared Build DSL and the planner's PlanSpec. Loose by design: the
 *  authoritative contract is the JSON Schema; these exist for ergonomics inside the gateway. */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

export interface PaletteEntry {
  id: string;
  block: string;
  state?: Record<string, string | boolean>;
  weight?: number;
  group?: string;
  tags?: string[];
}

export interface Palette {
  name?: string;
  entries: PaletteEntry[];
  alternatives?: Record<string, string[]>;
}

export interface Section {
  id: string;
  kind: string;
  generator?: string;
  params?: Record<string, unknown>;
  ops?: BuildOp[];
  dependsOn?: string[];
  priority?: number;
  bounds?: Bounds;
}

export type BuildOp = { op: string } & Record<string, unknown>;

export interface StyleBible {
  style?: string;
  unit?: number;
  wallHeight?: number;
  floorHeight?: number;
  roofPitch?: number;
  modules?: Record<string, number>;
  notes?: string[];
  keyCoordinates?: Record<string, Vec3>;
}

export interface PlanOptions {
  maxBlocks?: number;
  immediateLighting?: boolean;
  preview?: 'ghost' | 'none' | 'auto';
  autoConfirm?: boolean;
  replacePolicy?: 'replace-all' | 'keep-natural' | 'air-only' | 'above-surface';
  seed?: number;
}

export interface BuildPlan {
  dsl: 'victus-build-dsl';
  version: '1.0';
  meta?: {
    name: string;
    description?: string;
    style?: string;
    author?: string;
    createdAt?: string;
    intent?: string;
    promptHash?: string;
  };
  world?: string;
  anchor: Vec3;
  rotation?: 0 | 90 | 180 | 270;
  mirror?: 'none' | 'x' | 'z';
  bounds?: Bounds;
  palette?: Palette;
  styleBible?: StyleBible;
  sections?: Section[];
  ops?: BuildOp[];
  passes?: { lighting?: boolean; interior?: boolean; terrainBlend?: boolean; weathering?: boolean };
  options?: PlanOptions;
}

export type Intent =
  | 'new'
  | 'modify'
  | 'replace'
  | 'delete'
  | 'decorate'
  | 'terraform'
  | 'repair'
  | 'expand'
  | 'explain';

export interface PlanSpec {
  intent: Intent;
  name: string;
  summary?: string;
  footprint?: Bounds;
  style?: string;
  palette?: Palette;
  styleBible?: StyleBible;
  sections?: Section[];
  passes?: BuildPlan['passes'];
  options?: PlanOptions;
  notes?: string[];
}

/** Generators registered by the plugin's `GeneratorRegistry` (kept in sync with the prompt list). */
export const KNOWN_GENERATORS: readonly string[] = [
  'foundation_slab',
  'rect_walls',
  'tower',
  'gable_roof',
  'hip_roof',
  'mansard_roof',
  'dome',
  'spire',
  'battlement',
  'window_bay',
  'arch_door',
  'colonnade',
  'staircase',
  'floor_plate',
  'pillar_grid',
  'tree',
  'road',
  'bridge',
  'ruin',
  'fountain',
  'hedge',
  'terrain_blend',
] as const;
