import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

/** Locate and load the shared Build DSL JSON Schema (`spec/build-dsl.v1.schema.json`). */
export function findSchemaPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const override = process.env.BUILD_DSL_SCHEMA;
  const candidates = [
    override,
    resolve(here, '..', '..', '..', 'spec', 'build-dsl.v1.schema.json'),
    resolve(here, '..', '..', '..', '..', 'spec', 'build-dsl.v1.schema.json'),
    resolve(process.cwd(), 'spec', 'build-dsl.v1.schema.json'),
    resolve(process.cwd(), '..', 'spec', 'build-dsl.v1.schema.json'),
  ].filter((c): c is string => Boolean(c));
  for (const c of candidates) {
    if (existsSync(c)) {
      return c;
    }
  }
  throw new Error(`Build DSL schema not found (tried: ${candidates.join(', ')})`);
}

let cached: Record<string, unknown> | undefined;

export function loadSchema(): Record<string, unknown> {
  if (!cached) {
    cached = JSON.parse(readFileSync(findSchemaPath(), 'utf8')) as Record<string, unknown>;
  }
  return cached;
}
