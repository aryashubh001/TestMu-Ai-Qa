/**
 * AI Test-Case Generator
 * ----------------------
 * Usage:
 *   npx ts-node ai/generateTests.ts --url https://www.saucedemo.com --module login
 *   npx ts-node ai/generateTests.ts --url https://reqres.in/api/users --module api --type rest
 *
 * How it works:
 *   1. Launches headless Chromium and grabs a trimmed DOM snapshot of the
 *      target page (for UI modules), OR skips straight to prompt building
 *      for a REST module.
 *   2. Sends the snapshot + module name to the LLM with a prompt that asks
 *      specifically for positive, negative, boundary, and state-transition
 *      cases -- not just "click the button and check it worked."
 *   3. Writes the LLM's output straight into tests/<module>/generated.spec.ts.
 *
 * The three spec files already committed under tests/ (login, dashboard,
 * api) are the human-reviewed, cleaned-up output of exactly this process --
 * this script reproduces that workflow so new modules can be onboarded the
 * same way.
 */
import { chromium } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { askLLM } from './llmClient';

interface Args {
  url: string;
  module: string;
  type: 'ui' | 'rest';
}

function parseArgs(): Args {
  const args = process.argv.slice(2);
  const get = (flag: string, fallback?: string) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : fallback;
  };
  const url = get('--url');
  const module = get('--module');
  const type = (get('--type', 'ui') as 'ui' | 'rest');
  if (!url || !module) {
    console.error('Usage: ts-node ai/generateTests.ts --url <url> --module <name> [--type ui|rest]');
    process.exit(1);
  }
  return { url, module, type };
}

async function snapshotDom(url: string): Promise<string> {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });
  const html = await page.evaluate(() => document.body.innerHTML);
  await browser.close();
  return html.slice(0, 15000);
}

function buildPrompt(args: Args, domSnippet?: string): string {
  const shared = `You are a senior SDET generating a Playwright regression test file in TypeScript.
Module under test: "${args.module}".
Requirements:
- Cover: (a) the primary happy path, (b) at least two negative/error cases,
  (c) one boundary or state-transition case (e.g. empty input, duplicate
  action, pagination edge).
- Use @playwright/test's "test" and "expect".
- Prefer resilient locators: role, label, or stable data-test attributes
  over deep CSS chains or nth-child.
- Output ONLY the raw .spec.ts file contents. No markdown fences, no commentary.`;

  if (args.type === 'rest') {
    return `${shared}
Target API base URL: ${args.url}
Generate tests using Playwright's "request" fixture (API testing mode, no browser).
Cover at least: a successful GET, a successful POST with payload validation,
one 4xx error case, and one update or delete case.`;
  }

  return `${shared}
Target page URL: ${args.url}
Here is a trimmed HTML snapshot of the page to ground your selectors in
real elements (ids, roles, labels, data-test attributes actually present):
---
${domSnippet}
---`;
}

async function main() {
  const args = parseArgs();
  const domSnippet = args.type === 'ui' ? await snapshotDom(args.url) : undefined;
  const prompt = buildPrompt(args, domSnippet);

  console.log(`[generateTests] asking the LLM to draft tests for module "${args.module}"...`);
  const generated = await askLLM(prompt, 3000);

  const outDir = path.join(__dirname, '..', 'tests', args.module);
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'generated.spec.ts');
  fs.writeFileSync(outPath, generated.replace(/^```[a-z]*\n?|```$/g, ''));

  console.log(`[generateTests] wrote ${outPath}`);
  console.log('[generateTests] review before committing -- this is a draft, not a merge-ready spec.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
