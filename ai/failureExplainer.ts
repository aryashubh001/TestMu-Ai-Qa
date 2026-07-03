/**
 * Autonomous Failure Explainer
 * -----------------------------
 * Runs after every `npm test` (see the "posttest" npm script). For every
 * failed test in reports/last-run.json, it sends the error message, stack
 * trace, and a snippet of the spec source to the LLM and asks for:
 *
 *   - A root-cause category: Locator/Selector Issue, Test Data Issue,
 *     Timing/Sync Issue, Environment Issue, or Genuine Application Bug.
 *   - A one-paragraph plain-English explanation.
 *   - A concrete suggested fix.
 *
 * This directly targets the brief's actual pain point ("spending too much
 * time... fixing regression tests") -- triage time, not just execution
 * time, is usually the bigger cost. Output goes to
 * reports/failure-explanations.md so it's reviewable in a PR.
 */
import fs from 'fs';
import path from 'path';
import { askLLM } from './llmClient';

const REPORT_PATH = path.join(__dirname, '../reports/last-run.json');
const OUTPUT_PATH = path.join(__dirname, '../reports/failure-explanations.md');

interface PwJsonResult {
  status: string;
  error?: { message?: string; stack?: string };
}
interface PwJsonTest {
  results: PwJsonResult[];
}
interface PwJsonSpec {
  title: string;
  file: string;
  tests: PwJsonTest[];
}
interface PwJsonSuite {
  title: string;
  file?: string;
  suites?: PwJsonSuite[];
  specs?: PwJsonSpec[];
}
interface PwJsonReport {
  suites: PwJsonSuite[];
}

function flattenSpecs(suite: PwJsonSuite, acc: PwJsonSpec[] = []): PwJsonSpec[] {
  if (suite.specs) acc.push(...suite.specs);
  if (suite.suites) suite.suites.forEach((s) => flattenSpecs(s, acc));
  return acc;
}

function readSpecSource(filePath: string): string {
  try {
    const full = path.join(__dirname, '..', filePath);
    return fs.readFileSync(full, 'utf-8').slice(0, 4000);
  } catch {
    return '(spec source unavailable)';
  }
}

async function explainFailure(spec: PwJsonSpec, error: { message?: string; stack?: string }): Promise<string> {
  const source = readSpecSource(spec.file);

  const prompt = `You are an autonomous QA failure triage agent.
A Playwright test failed. Categorize the root cause and suggest a fix.

Test: "${spec.title}"
File: ${spec.file}

Error message:
${error.message ?? '(none)'}

Stack trace (truncated):
${(error.stack ?? '').slice(0, 1500)}

Spec source (truncated):
---
${source}
---

Respond in this exact format:
Category: <one of: Locator/Selector Issue, Test Data Issue, Timing/Sync Issue, Environment Issue, Genuine Application Bug>
Explanation: <one paragraph, plain English>
Suggested Fix: <concrete, actionable>`;

  try {
    return await askLLM(prompt, 600);
  } catch (err) {
    return `Category: Unknown\nExplanation: LLM call failed (${(err as Error).message}).\nSuggested Fix: Review manually.`;
  }
}

async function main() {
  if (!fs.existsSync(REPORT_PATH)) {
    console.warn('[failure-explainer] no reports/last-run.json found -- run `npm test` first.');
    return;
  }

  const report = JSON.parse(fs.readFileSync(REPORT_PATH, 'utf-8')) as PwJsonReport;
  const specs = report.suites.flatMap((s) => flattenSpecs(s));

  const failures = specs.filter((spec) =>
    spec.tests.some((t) => t.results.some((r) => r.status === 'failed' || r.status === 'timedOut'))
  );

  if (failures.length === 0) {
    console.log('[failure-explainer] no failures in the last run.');
    return;
  }

  console.log(`[failure-explainer] explaining ${failures.length} failure(s)...`);
  const sections: string[] = [`# Failure Explanations\n\nGenerated: ${new Date().toISOString()}\n`];

  for (const spec of failures) {
    const failedResult = spec.tests
      .flatMap((t) => t.results)
      .find((r) => r.status === 'failed' || r.status === 'timedOut');

    const explanation = await explainFailure(spec, failedResult?.error ?? {});
    sections.push(`## ${spec.title}\n\n**File:** \`${spec.file}\`\n\n${explanation}\n`);
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, sections.join('\n---\n\n'));
  console.log(`[failure-explainer] wrote ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
