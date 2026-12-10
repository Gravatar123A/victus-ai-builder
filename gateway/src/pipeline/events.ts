/** Narrative events emitted as a job moves through the pipeline. Relayed to the panel (WS) and
 *  recorded in `job_events`. Never contains raw model output or user text. */
export type PipelineStage =
  | 'routing'
  | 'planning'
  | 'sections'
  | 'validating'
  | 'estimating'
  | 'previewing'
  | 'awaiting_approval'
  | 'executing'
  | 'verifying'
  | 'done'
  | 'failed'
  | 'cancelled';

export interface StageEvent {
  type: 'stage';
  stage: PipelineStage;
  /** ok | running | warning | error | info */
  status: 'running' | 'ok' | 'warning' | 'error' | 'info';
  detail?: string;
  /** Optional progress 0..1 for long stages. */
  progress?: number;
  data?: Record<string, unknown>;
}

export type EmitFn = (event: StageEvent) => void;

export const noopEmit: EmitFn = () => undefined;
