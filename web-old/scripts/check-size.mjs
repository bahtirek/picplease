// Fails if one flow's gzip JS plus CSS exceeds the budget (docs/web/plan.md, owner decision 2).
// One flow is what a phone downloads to run it: the start-up files (main and the global styles),
// the flow's lazy chunk, and every chunk those import statically. Read from the build's stats file.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

export const BUDGET_BYTES = 80 * 1024;
export const FLOWS = {
  helper: 'src/helper/helperFlow.ts',
  traveler: 'src/traveler/travelerFlow.ts',
};
const STARTUP = (entry) => entry === 'src/main.ts' || entry?.startsWith('angular:styles/global');

/** Output files of one flow, or null when the stats have no chunk for that flow's entry. */
export function flowFiles(stats, flowEntry) {
  const outputs = Object.entries(stats.outputs).filter(([path]) => !path.endsWith('.map'));
  const flow = outputs.find(([, output]) => output.entryPoint === flowEntry);
  if (!flow) return null;
  const seen = new Set();
  const queue = [flow[0], ...outputs.filter(([, o]) => STARTUP(o.entryPoint)).map(([p]) => p)];
  while (queue.length > 0) {
    const path = queue.pop();
    if (seen.has(path)) continue;
    seen.add(path);
    for (const imported of stats.outputs[path]?.imports ?? []) {
      if (imported.kind === 'import-statement') queue.push(imported.path);
    }
  }
  return [...seen].sort();
}

export function gzipTotal(dir, files) {
  return files.reduce(
    (sum, file) => sum + gzipSync(readFileSync(join(dir, file)), { level: 9 }).length,
    0,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dist = process.argv[2] ?? 'dist';
  let stats;
  try {
    stats = JSON.parse(readFileSync(join(dist, 'browser-stats.json'), 'utf8'));
  } catch {
    console.error(`size check: no ${dist}/browser-stats.json (run the build first)`);
    process.exit(1);
  }
  const kb = (n) => (n / 1024).toFixed(1);
  let failed = false;
  for (const [name, entry] of Object.entries(FLOWS)) {
    const files = flowFiles(stats, entry);
    if (!files) {
      console.error(`size check: ${name}: no chunk for ${entry}`);
      failed = true;
      continue;
    }
    const total = gzipTotal(join(dist, 'browser'), files);
    if (total > BUDGET_BYTES) {
      console.error(`size check: ${name} ${kb(total)} KB gzip exceeds ${kb(BUDGET_BYTES)} KB`);
      failed = true;
    } else {
      console.log(`size check: ${name} ${kb(total)} KB gzip of ${kb(BUDGET_BYTES)} KB`);
    }
  }
  if (failed) process.exit(1);
}
