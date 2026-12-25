import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain ES module script without types
import { flowFiles as untypedFlowFiles } from './check-size.mjs';

const script = join(import.meta.dirname, 'check-size.mjs');
let dir: string;

interface Output {
  entryPoint?: string;
  imports: { path: string; kind: string }[];
}

const statically = (path: string) => ({ path, kind: 'import-statement' });
const flowFiles = untypedFlowFiles as (stats: unknown, entry: string) => string[] | null;
const lazily = (path: string) => ({ path, kind: 'dynamic-import' });

/** The shape of an Angular build: main loads each flow lazily, both flows share the core chunk. */
function stats(): { outputs: Record<string, Output> } {
  return {
    outputs: {
      'main.js': {
        entryPoint: 'src/main.ts',
        imports: [lazily('helper.js'), lazily('traveler.js')],
      },
      'styles.css': { entryPoint: 'angular:styles/global:styles', imports: [] },
      'core.js': { imports: [statically('main.js')] },
      'helper.js': {
        entryPoint: 'src/helper/helperFlow.ts',
        imports: [statically('core.js'), lazily('later.js')],
      },
      'later.js': { imports: [] },
      'traveler.js': {
        entryPoint: 'src/traveler/travelerFlow.ts',
        imports: [statically('core.js')],
      },
      'traveler.js.map': { imports: [] },
    },
  };
}

function build(sizes: Record<string, number>): void {
  dir = mkdtempSync(join(tmpdir(), 'size-'));
  mkdirSync(join(dir, 'browser'));
  writeFileSync(join(dir, 'browser-stats.json'), JSON.stringify(stats()));
  for (const name of Object.keys(stats().outputs)) {
    // Random bytes do not compress, so the gzip size stays close to the given size.
    const kb = sizes[name] ?? 1;
    writeFileSync(join(dir, 'browser', name), randomBytes(kb * 1024).toString('base64'));
  }
}

function run(): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
  return { status: result.status, output: result.stdout + result.stderr };
}

describe('flowFiles', () => {
  it("counts start-up files, the flow's chunk and its static imports only", () => {
    expect(flowFiles(stats(), 'src/helper/helperFlow.ts')).toEqual([
      'core.js',
      'helper.js',
      'main.js',
      'styles.css',
    ]);
    expect(flowFiles(stats(), 'src/traveler/travelerFlow.ts')).toEqual([
      'core.js',
      'main.js',
      'styles.css',
      'traveler.js',
    ]);
  });

  it('returns null when the flow has no chunk', () => {
    expect(flowFiles(stats(), 'src/other.ts')).toBeNull();
  });
});

describe('size check (plan test 2)', () => {
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('passes when each flow is under 80 KB gzip, even if both together are over', () => {
    build({ 'core.js': 30, 'helper.js': 30, 'traveler.js': 30 });
    const result = run();
    expect(result.status).toBe(0);
    expect(result.output).toContain('helper');
    expect(result.output).toContain('traveler');
  });

  it('fails when one flow exceeds 80 KB gzip', () => {
    build({ 'core.js': 30, 'traveler.js': 60 });
    const result = run();
    expect(result.status).toBe(1);
    expect(result.output).toContain('traveler');
    expect(result.output).toContain('exceeds');
  });

  it('fails when there is no stats file', () => {
    dir = mkdtempSync(join(tmpdir(), 'size-'));
    expect(run().status).toBe(1);
  });
});
