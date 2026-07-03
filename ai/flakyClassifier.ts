/**
 * Flaky Test Classifier
 * ----------------------
 * Runs after every `npm test` (see the "posttest" npm script). It:
 *
 *   1. Parses reports/last-run.json (Playwright's JSON reporter output).
 *   2. Appends this run's per-test outcome to data/run-history.json --
 *      a rolling ledger keyed by test title, so the classifier "learns"
 *      as more runs accumulate instead of judging off a single result.
 *   3. Computes, per test:
 *        - failRate      = failures / total runs
 *        - flipRate      = status changes between consecutive runs / (runs - 1)
 *        - flakinessScore = 0.5 * failRate + 0.5 * flipRate
 *      A test that fails every time has a high failRate but low flipRate
 *      (it's just broken, not flaky). A test that alternates pass/fail
 *      has a high flipRate -- that's the flaky signature.
 *   4. Once a test has >= MIN_RUNS_FOR_VERDICT observations, tests above
 *      FLAKY_THRESHOLD are written to data/quarantine.json so CI can be
 *      configured to not block merges on them while still surfacing them.
 *
 * This is intentionally a transparent, auditable heuristic rather than a
 * black-box model -- QA teams need to trust *why* a test got flagged.
 */
import fs from 'fs';
import path from 'path';

const REPORT_PATH = path.join(__dirname, '../reports/last-run.json');
const HISTORY_PATH = path.join(__dirname, '../data/run-history.json');
const QUARANTINE_PATH = path.join(__dirname, '../data/quarantine.json');

const MIN_RUNS_FOR_VERDICT = 5;
const FLAKY_THRESHOLD = 0.2;

interface RunObservation {
  runId: string;
  timestamp: string;
  status: 'passed' | 'failed' | 'timedOut' | 'skipped';
  durationMs: number;
}

interface TestHistory {
  title: string;
  file: string;
  runs: RunObservation[];
}

interface QuarantineEntry {
  title: string;
  file: string;
  flakinessScore: number;
  failRate: number;
  flipRate: number;
  totalRuns: number;
  reason: string;
}

function readJson<T>(filePath: string, fallback: T): T {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(filePath: string, data: unknown) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

// Minimal shape of Playwright's JSON reporter output we actually need.
interface PwJsonSuite {
  title: string;
  file?: string;
  suites?: PwJsonSuite[];
  specs?: PwJsonSpec[];
}
interface PwJsonSpec {
  title: string;
  file: string;
  tests: { results: { status: string; duration: number }[] }[];
}
interface PwJsonReport {
  suites: PwJsonSuite[];
}

function flattenSpecs(suite: PwJsonSuite, acc: PwJsonSpec[] = []): PwJsonSpec[] {
  if (suite.specs) acc.push(...suite.specs);
  if (suite.suites) suite.suites.forEach((s) => flattenSpecs(s, acc));
  return acc;
}

function ingestRun(): { history: Record<string, TestHistory>; runId: string } {
  const report = readJson<PwJsonReport | null>(REPORT_PATH, null);
  const history = readJson<Record<string, TestHistory>>(HISTORY_PATH, {});
  const runId = new Date().toISOString();

  if (!report) {
    console.warn('[flaky-classifier] no reports/last-run.json found -- run `npm test` first.');
    return { history, runId };
  }

  const specs = report.suites.flatMap((s) => flattenSpecs(s));

  for (const spec of specs) {
    const key = `${spec.file}::${spec.title}`;
    const entry = history[key] ?? { title: spec.title, file: spec.file, runs: [] };

    for (const test of spec.tests) {
      const lastResult = test.results[test.results.length - 1];
      if (!lastResult) continue;
      entry.runs.push({
        runId,
        timestamp: runId,
        status: lastResult.status as RunObservation['status'],
        durationMs: lastResult.duration,
      });
    }

    // Keep a bounded rolling window so the file doesn't grow unbounded.
    entry.runs = entry.runs.slice(-50);
    history[key] = entry;
  }

  writeJson(HISTORY_PATH, history);
  return { history, runId };
}

function computeScores(history: Record<string, TestHistory>): QuarantineEntry[] {
  const quarantine: QuarantineEntry[] = [];

  for (const key of Object.keys(history)) {
    const { title, file, runs } = history[key];
    if (runs.length < MIN_RUNS_FOR_VERDICT) continue;

    const failRate = runs.filter((r) => r.status === 'failed' || r.status === 'timedOut').length / runs.length;

    let flips = 0;
    for (let i = 1; i < runs.length; i++) {
      if (runs[i].status !== runs[i - 1].status) flips++;
    }
    const flipRate = flips / (runs.length - 1);

    const flakinessScore = 0.5 * failRate + 0.5 * flipRate;

    if (flakinessScore >= FLAKY_THRESHOLD) {
      quarantine.push({
        title,
        file,
        flakinessScore: Number(flakinessScore.toFixed(2)),
        failRate: Number(failRate.toFixed(2)),
        flipRate: Number(flipRate.toFixed(2)),
        totalRuns: runs.length,
        reason:
          flipRate > failRate
            ? 'Inconsistent outcome across runs (pass/fail flips) -- classic flakiness signature.'
            : 'Fails often but with some passes -- may be timing-sensitive or environment-dependent.',
      });
    }
  }

  return quarantine.sort((a, b) => b.flakinessScore - a.flakinessScore);
}

function main() {
  const { history } = ingestRun();
  const quarantine = computeScores(history);
  writeJson(QUARANTINE_PATH, quarantine);

  if (quarantine.length === 0) {
    console.log('[flaky-classifier] no tests currently meet the flakiness threshold.');
    return;
  }

  console.log(`[flaky-classifier] ${quarantine.length} test(s) flagged as flaky:`);
  for (const entry of quarantine) {
    console.log(
      `  - ${entry.title} (${entry.file}) score=${entry.flakinessScore} failRate=${entry.failRate} flipRate=${entry.flipRate} over ${entry.totalRuns} runs`
    );
  }
}

main();
