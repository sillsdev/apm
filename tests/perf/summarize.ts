/**
 * Prints the TT-7909 results (tests/perf/results/sync-measurements.jsonl) as
 * a Markdown table: one row per platform, path, backlog and condition, with
 * the run count, median/min/max time from network restored to confirmed, and
 * the median time until every edit was on the server.
 *
 * Run: `npx tsx tests/perf/summarize.ts` (or `node --experimental-strip-types`).
 */
import fs from 'fs';
import { RESULTS_FILE, type Measurement } from './syncHarness';

const rows: Measurement[] = fs
  .readFileSync(RESULTS_FILE, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l) as Measurement);

const groups = new Map<string, Measurement[]>();
for (const r of rows) {
  const k = [r.platform, r.takes, r.condition, r.path].join('|');
  groups.set(k, [...(groups.get(k) ?? []), r]);
}

const s = (ms: number) => (ms / 1000).toFixed(1);
const median = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
};

const order = (k: string) => {
  const [p, n, c, path] = k.split('|');
  return [
    p,
    String(n).padStart(4, '0'),
    ['normal', 'highRtt', 'drop'].indexOf(c!),
    path,
  ].join('|');
};

console.log(
  '| Platform | Takes + edits | Network | Path | Runs | Confirmed | Median s | Min–max s | Edits sent s | Lost | Dup | Edits wrong |'
);
console.log(
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'
);
for (const k of [...groups.keys()].sort((a, b) =>
  order(a).localeCompare(order(b))
)) {
  const g = groups.get(k)!;
  const ok = g.filter((r) => r.totalMs !== null).map((r) => r.totalMs!);
  const [platform, takes, condition, path] = k.split('|');
  // Network restored → every edit on the server, median.
  const q = g.filter((r) => r.editsMs !== undefined).map((r) => r.editsMs!);
  console.log(
    `| ${platform} | ${takes} + ${g[0]!.edits} | ${condition} | ${path} | ${g.length} | ${ok.length}/${g.length} | ` +
      `${ok.length ? s(median(ok)) : '–'} | ${ok.length ? `${s(Math.min(...ok))}–${s(Math.max(...ok))}` : '–'} | ` +
      `${q.length ? s(median(q)) : '–'} | ` +
      `${g.reduce((n, r) => n + r.lost, 0)} | ${g.reduce((n, r) => n + r.duplicated, 0)} | ${g.reduce((n, r) => n + r.editsWrong, 0)} |`
  );
}
