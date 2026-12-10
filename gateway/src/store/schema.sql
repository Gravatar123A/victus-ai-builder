-- Victus AI Gateway schema (Postgres). Idempotent: safe to run on every boot.
-- Milestone 3.

CREATE TABLE IF NOT EXISTS servers (
  id                TEXT PRIMARY KEY,                 -- Victus panel server UUID
  name              TEXT NOT NULL DEFAULT '',
  owner_user_id     TEXT,                             -- panel user id (may be null for org servers)
  disabled          BOOLEAN NOT NULL DEFAULT FALSE,
  -- Optional per-server "bring your own key", encrypted at rest (never plaintext).
  byo_key_enc       TEXT,
  byo_key_updated_at TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS server_tokens (
  id            BIGSERIAL PRIMARY KEY,
  server_id     TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  token_hash    TEXT NOT NULL UNIQUE,                 -- sha-256 hex of the secret; the plaintext is shown once
  label         TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at    TIMESTAMPTZ,
  last_seen_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS server_tokens_server_idx ON server_tokens(server_id);

CREATE TABLE IF NOT EXISTS jobs (
  id              TEXT PRIMARY KEY,
  server_id       TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  user_id         TEXT,
  username        TEXT,
  prompt          TEXT NOT NULL,
  intent          TEXT,
  status          TEXT NOT NULL,                      -- queued|planning|building|awaiting_approval|previewing|executing|verifying|done|failed|cancelled
  spec            JSONB,                              -- PlanSpec from the planner
  plan            JSONB,                              -- composed Build DSL
  preview         JSONB,                              -- voxel preview (downsampled)
  block_count     BIGINT,
  materials       JSONB,
  error           TEXT,
  iterations      INTEGER NOT NULL DEFAULT 0,
  tokens_in       BIGINT NOT NULL DEFAULT 0,
  tokens_out      BIGINT NOT NULL DEFAULT 0,
  cache_hit_tokens BIGINT NOT NULL DEFAULT 0,
  cost_usd        NUMERIC(12, 6) NOT NULL DEFAULT 0,
  approved_by     TEXT,
  approved_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at      TIMESTAMPTZ,
  finished_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS jobs_server_idx ON jobs(server_id, created_at DESC);
CREATE INDEX IF NOT EXISTS jobs_status_idx ON jobs(status);

CREATE TABLE IF NOT EXISTS job_events (
  id         BIGSERIAL PRIMARY KEY,
  job_id     TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  seq        INTEGER NOT NULL,
  type       TEXT NOT NULL,
  stage      TEXT,
  payload    JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS job_events_job_idx ON job_events(job_id, seq);

-- Rolled-up token/cost usage per billing scope + calendar month (yyyy-mm).
CREATE TABLE IF NOT EXISTS usage (
  scope       TEXT NOT NULL,                          -- 'user' | 'server'
  scope_id    TEXT NOT NULL,
  period      TEXT NOT NULL,                          -- yyyy-mm
  tokens_in   BIGINT NOT NULL DEFAULT 0,
  tokens_out  BIGINT NOT NULL DEFAULT 0,
  cache_hit_tokens BIGINT NOT NULL DEFAULT 0,
  cost_usd    NUMERIC(12, 6) NOT NULL DEFAULT 0,
  jobs        INTEGER NOT NULL DEFAULT 0,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, scope_id, period)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         BIGSERIAL PRIMARY KEY,
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_type TEXT NOT NULL,                           -- 'server' | 'panel_user' | 'system'
  actor_id   TEXT,
  action     TEXT NOT NULL,
  server_id  TEXT,
  job_id     TEXT,
  detail     JSONB
);
CREATE INDEX IF NOT EXISTS audit_at_idx ON audit_log(at DESC);

-- Named stamps / saved builds (library + gallery).
CREATE TABLE IF NOT EXISTS library (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  server_id   TEXT,                                   -- null = shared/global
  owner_id    TEXT,
  style       TEXT,
  plan        JSONB NOT NULL,
  block_count BIGINT NOT NULL DEFAULT 0,
  tags        TEXT[] NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS library_server_idx ON library(server_id, created_at DESC);
