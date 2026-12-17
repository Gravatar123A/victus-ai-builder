/**
 * Types mirroring the Victus AI Gateway REST + WS contract (spec/openapi.yaml). Kept hand-written so
 * the SPA stays dependency-free; the gateway's openapi is the source of truth.
 */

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
}

export interface PreviewCell {
  x: number;
  y: number;
  z: number;
  key: string;
}

export interface PlanPreview {
  bounds: Bounds;
  cells: PreviewCell[];
  sampled: boolean;
  palette: PaletteEntry[];
  sections: { id: string; kind: string; bounds?: Bounds }[];
}

export type JobStatus =
  | 'queued'
  | 'planning'
  | 'awaiting_approval'
  | 'building'
  | 'validating'
  | 'previewing'
  | 'executing'
  | 'verifying'
  | 'done'
  | 'failed'
  | 'cancelled';

export interface JobSummary {
  id: string;
  serverId: string;
  userId: string | null;
  username: string | null;
  prompt: string;
  intent: string | null;
  status: JobStatus;
  blockCount: number | null;
  iterations: number;
  costUsd: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlanSpec {
  intent?: string;
  name?: string;
  summary?: string;
  style?: string;
  palette?: { name?: string; entries: PaletteEntry[] };
  sections?: { id: string; kind: string; generator?: string; dependsOn?: string[]; bounds?: Bounds }[];
  options?: { maxBlocks?: number; preview?: string; replacePolicy?: string; seed?: number };
}

export interface BuildPlan {
  dsl: string;
  version: string;
  meta?: { name?: string; intent?: string; style?: string; promptHash?: string; author?: string; createdAt?: string };
  anchor: Vec3;
  world?: string;
  bounds?: Bounds;
  palette?: { entries: PaletteEntry[] };
  ops?: unknown[];
  sections?: { id: string; kind: string; ops?: unknown[]; bounds?: Bounds }[];
}

export interface Job extends JobSummary {
  spec: PlanSpec | null;
  plan: BuildPlan | null;
  preview: PlanPreview | null;
  materials: Record<string, number> | null;
  tokensIn: number;
  tokensOut: number;
  cacheHitTokens: number;
  approvedBy: string | null;
  approvedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface PlanEstimate {
  blocks: number;
  perSection: { id: string; blocks: number }[];
  materials: Record<string, number>;
  overCap: boolean;
}

export interface Server {
  id: string;
  name: string;
  ownerUserId: string | null;
  disabled: boolean;
  hasByoKey: boolean;
  createdAt: string;
}

export interface ServerToken {
  id: number;
  label: string;
  createdAt: string;
  revokedAt: string | null;
  lastSeenAt: string | null;
}

export interface Usage {
  tokensIn: number;
  tokensOut: number;
  cacheHitTokens: number;
  costUsd: number;
  jobs: number;
}

export interface UsageResponse {
  period: string;
  server: Usage;
  concurrency: { global: number; server: number };
  limits: {
    monthlyTokensPerServer: number;
    monthlyTokensPerUser: number;
    monthlyCostUsd: number;
    maxConcurrentPerServer: number;
    maxConcurrentGlobal: number;
    rateLimitRpm: number;
  };
}

export interface LibraryEntry {
  id: string;
  name: string;
  serverId: string | null;
  ownerId: string | null;
  style: string | null;
  plan: BuildPlan;
  blockCount: number;
  tags: string[];
  createdAt: string;
}

export interface GatewayProvider {
  id: string;
  label: string;
  builderModel: string;
  plannerModel: string;
}

export interface GatewayConfig {
  ai: {
    builderModel: string;
    plannerModel: string;
    thinking: string;
    reasoningEffort: string;
    supportedModels: string[];
  };
  providers?: {
    default: string;
    available: GatewayProvider[];
  };
  behaviour: {
    maxBlocksPerJob: number;
    maxHeight: number;
    worldMinY: number;
    worldMaxY: number;
    sectionConcurrency: number;
    autofixIterations: number;
    adminApprovalAboveBlocks: number;
  };
  quotas: {
    monthlyTokensPerUser: number;
    monthlyTokensPerServer: number;
    monthlyCostUsd: number;
    rateLimitRpm: number;
    maxConcurrentPerServer: number;
    maxConcurrentGlobal: number;
  };
  pricing: { inputPerM: number; outputPerM: number; cacheHitPerM: number };
  generators: string[];
  dslVersion: string;
  deepseekBaseUrl: string;
  regoloBaseUrl?: string | null;
}

export interface JobEvent {
  seq: number;
  type: string;
  stage: string | null;
  payload: unknown;
  createdAt: string;
}

// --- Milestone 5: compact region scans, edits + history dispatch -------------

/**
 * A compact, palette-indexed scan of a real region, produced by the plugin (Milestone 5). All
 * coordinates are relative to `origin` (except `origin` itself); `layers` are run-length encoded
 * (`"count:index,..."`, x fastest then z).
 */
export interface ScanPaletteEntry {
  key: string;
  block: string;
}

export interface ScanLayer {
  y: number;
  rle: string;
}

export interface ScanFeature {
  kind: string;
  id: string;
  face?: string | null;
  bounds: Bounds;
  height?: number | null;
  detail?: string | null;
}

export interface ScanStats {
  solidBlocks: number;
  dominantKey: string;
  height: number;
  floorY: number | null;
  unloadedColumns: number;
}

export interface RegionScan {
  origin: Vec3;
  size: Vec3;
  palette: ScanPaletteEntry[];
  layers: ScanLayer[];
  features: ScanFeature[];
  overhangs: Vec3[];
  stats: ScanStats;
}

/** Body for `POST /api/v1/servers/{id}/scan`. */
export interface ScanRequest {
  world?: string;
  region: Bounds;
  palette?: { entries: PaletteEntry[] };
}

/** Body for `POST /api/v1/servers/{id}/edit` — a targeted diff against a live region. */
export interface EditRequest {
  prompt: string;
  world?: string;
  region: Bounds;
  palette?: { entries: PaletteEntry[] };
  provider?: string;
}

export interface HistoryActionResult {
  ok: boolean;
  delivered: number;
  player: string;
}

// --- WebSocket envelope (docs/plugin-gateway-protocol.md + panelSocket.ts) ---

export interface PanelWsMessage {
  v?: number;
  type: string;
  serverId?: string;
  id?: string;
  stage?: string;
  status?: string;
  detail?: string;
  progress?: number;
  data?: Record<string, unknown>;
  [k: string]: unknown;
}

export type StageStatus = 'running' | 'ok' | 'warning' | 'error' | 'info';

export interface StageTimelineEntry {
  stage: string;
  status: StageStatus;
  detail?: string;
  progress?: number;
  at: number;
}
