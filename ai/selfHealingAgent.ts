/**
 * Self-Healing Locator Agent
 * ---------------------------
 * The #1 reason regression suites rot is UI churn: an id changes, a class
 * gets renamed by a CSS framework update, a button's text is tweaked --
 * and a perfectly valid test starts failing for a reason that has nothing
 * to do with the feature under test.
 *
 * This agent wraps locator resolution:
 *   1. Try the known-good (or previously healed) selector first.
 *   2. If it doesn't attach within `timeoutMs`, snapshot the DOM and ask
 *      the LLM to propose a replacement selector based on the element's
 *      *semantic description*, not its current markup.
 *   3. Verify the suggestion actually resolves before trusting it.
 *   4. Persist the healed selector to data/locators.json so subsequent
 *      runs use it directly -- the suite "learns" and stops re-healing
 *      the same locator every run.
 *
 * Every heal is logged to data/healing-log.json for auditing: a human
 * should still review healed selectors before they're relied on long-term.
 */
import { Page, Locator } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { askLLM } from './llmClient';

interface LocatorEntry {
  primary: string;
  healed?: string;
  lastHealedAt?: string;
  healCount: number;
}

interface HealingLogEntry {
  key: string;
  description: string;
  from: string;
  to: string;
  timestamp: string;
  testFile?: string;
}

const LOCATORS_PATH = path.join(__dirname, '../data/locators.json');
const HEALING_LOG_PATH = path.join(__dirname, '../data/healing-log.json');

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

function appendHealingLog(entry: HealingLogEntry) {
  const log = readJson<HealingLogEntry[]>(HEALING_LOG_PATH, []);
  log.push(entry);
  writeJson(HEALING_LOG_PATH, log);
}

/**
 * Resolve a locator by key, self-healing it via the LLM if the stored
 * selector no longer matches anything on the page.
 *
 * @param page         Playwright page
 * @param key          Stable identifier for this element, e.g. "login.usernameInput"
 * @param primarySelector  The selector to try if we've never healed this key before
 * @param description  Plain-English description of the element, used as the
 *                      LLM's only signal when the selector breaks (e.g.
 *                      "the username text input on the login form")
 */
export async function healingLocate(
  page: Page,
  key: string,
  primarySelector: string,
  description: string,
  timeoutMs = 3000
): Promise<Locator> {
  const store = readJson<Record<string, LocatorEntry>>(LOCATORS_PATH, {});
  const entry: LocatorEntry = store[key] ?? { primary: primarySelector, healCount: 0 };

  const candidateSelector = entry.healed ?? entry.primary;
  const locator = page.locator(candidateSelector);

  try {
    await locator.waitFor({ state: 'attached', timeout: timeoutMs });
    return locator;
  } catch {
    console.warn(`[self-healing] "${key}" broke: ${candidateSelector}`);
  }

  // Selector is dead. Snapshot the DOM and ask the LLM for a replacement.
  const domSnippet = await page.evaluate(() => document.body.innerHTML.slice(0, 12000));

  const prompt = `You are a Playwright locator-repair agent embedded in a CI pipeline.
The following selector no longer matches any element on the page:

  Selector: ${candidateSelector}
  Element purpose: ${description}

Here is a truncated HTML snapshot of the current page:
---
${domSnippet}
---

Return ONLY a single-line Playwright selector (CSS, "text=...", or "role=...")
most likely to select the described element. No explanation, no markdown,
no backticks -- just the raw selector string.`;

  let suggestion: string;
  try {
    suggestion = (await askLLM(prompt)).trim().replace(/^`+|`+$/g, '');
  } catch (err) {
    throw new Error(
      `[self-healing] "${key}" is broken and the LLM repair call failed: ${(err as Error).message}`
    );
  }

  const healedLocator = page.locator(suggestion);
  await healedLocator.waitFor({ state: 'attached', timeout: timeoutMs });

  console.log(`[self-healing] "${key}" healed: ${candidateSelector} -> ${suggestion}`);

  store[key] = {
    primary: entry.primary,
    healed: suggestion,
    lastHealedAt: new Date().toISOString(),
    healCount: (entry.healCount ?? 0) + 1,
  };
  writeJson(LOCATORS_PATH, store);

  appendHealingLog({
    key,
    description,
    from: candidateSelector,
    to: suggestion,
    timestamp: new Date().toISOString(),
    testFile: process.env.PW_TEST_FILE,
  });

  return healedLocator;
}

/** Reset a key's healed selector, forcing the next run to try `primary` again. */
export function forgetHealedSelector(key: string) {
  const store = readJson<Record<string, LocatorEntry>>(LOCATORS_PATH, {});
  if (store[key]) {
    delete store[key].healed;
    writeJson(LOCATORS_PATH, store);
  }
}
