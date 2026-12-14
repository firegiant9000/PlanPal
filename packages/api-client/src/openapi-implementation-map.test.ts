import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The contract (openapi.yaml) documents endpoints that are not built yet. This
 * test makes "planned vs built" explicit: every documented path either maps to
 * an Edge Function folder (first path segment == folder name) or is on the
 * PENDING list below, and every function folder except the two background
 * workers serves at least one documented path.
 *
 * `yaml` is not an api-client dependency, so path keys are read with a regex.
 */

const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const OPENAPI = `${REPO_ROOT}packages/api-contract/openapi.yaml`;
const FUNCTIONS_DIR = `${REPO_ROOT}supabase/functions`;

/** First path segments documented in the contract but not built yet (friends feature). */
const PENDING_SEGMENTS = ['friends', 'friend-requests'];

/** Function folders that are not HTTP endpoints. */
const NON_HTTP_FOLDERS = ['notify-scheduler', 'parse-worker'];

function documentedPaths(): string[] {
  const lines = readFileSync(OPENAPI, 'utf8').split(/\r?\n/);
  const start = lines.findIndex((l) => /^paths:\s*$/.test(l));
  expect(start, 'openapi.yaml has a top-level paths: block').toBeGreaterThanOrEqual(0);
  const paths: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break; // next top-level key ends the block
    const m = /^ {2}(\/\S*):\s*$/.exec(line);
    if (m?.[1]) paths.push(m[1]);
  }
  return paths;
}

function segmentOf(path: string): string {
  return path.split('/')[1] ?? '';
}

function functionFolders(): string[] {
  return readdirSync(FUNCTIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
    .map((d) => d.name);
}

describe('openapi implementation map', () => {
  const paths = documentedPaths();
  const folders = functionFolders();

  it('reads a plausible number of documented paths', () => {
    expect(paths.length).toBeGreaterThan(10);
  });

  it('maps every documented path to a function folder or the pending list', () => {
    const unmapped = paths.filter(
      (p) => !folders.includes(segmentOf(p)) && !PENDING_SEGMENTS.includes(segmentOf(p)),
    );
    expect(unmapped).toEqual([]);
  });

  it('has a documented path for every function folder except the background workers', () => {
    const served = new Set(paths.map(segmentOf));
    const orphans = folders.filter((f) => !NON_HTTP_FOLDERS.includes(f) && !served.has(f));
    expect(orphans).toEqual([]);
  });

  it('keeps the pending list honest: pending segments are documented and have no folder', () => {
    const served = new Set(paths.map(segmentOf));
    for (const segment of PENDING_SEGMENTS) {
      expect(served.has(segment), `${segment} is documented`).toBe(true);
      expect(folders, `${segment} is not built yet`).not.toContain(segment);
    }
    for (const worker of NON_HTTP_FOLDERS) {
      expect(folders, `${worker} exists`).toContain(worker);
    }
  });
});
