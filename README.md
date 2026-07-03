# TestMu AI QA — AI-Assisted Regression Framework

**Ticket:** "We're spending too much time writing and fixing regression tests. Figure out where AI can actually help. Show us something working."

This repo is the answer. It's a working Playwright + TypeScript regression suite covering **Login**, **Dashboard**, and a **REST API**, with three AI agents wired directly into the workflow — not bolted on as a demo.

## Where AI actually helps (and where it doesn't)

Writing the first draft of a test is not the expensive part of regression testing. The expensive parts are:

1. **Scaffolding new coverage from scratch** for each module — slow, repetitive.
2. **Tests breaking because the UI changed, not because the feature broke** — the single biggest source of wasted engineering time in any regression suite.
3. **Triaging *why* a test failed** — every red build costs someone 10–20 minutes of log-diving before they even know if it's a real bug.
4. **Figuring out which failures to trust** — flaky tests erode confidence in the whole suite until people start ignoring red builds entirely.

This repo puts an agent on each of the last three, because that's where the actual cost lives:

| Problem | Agent | File |
|---|---|---|
| Scaffolding new test coverage | AI Test Generator | `ai/generateTests.ts` |
| Tests breaking on UI churn | **Self-Healing Locator Agent** | `ai/selfHealingAgent.ts` |
| Slow failure triage | Autonomous Failure Explainer | `ai/failureExplainer.ts` |
| Untrustworthy red builds | Flaky Test Classifier (learns over runs) | `ai/flakyClassifier.ts` |

## Architecture

```
tests/
  login/login.spec.ts        # saucedemo.com — 4 cases: happy path, locked-out, bad creds, empty form
  dashboard/dashboard.spec.ts# saucedemo.com — listing, add/remove cart, sort-by-price
  api/users-api.spec.ts      # dummyjson.com — GET list, GET 404, POST, PUT, DELETE
ai/
  llmClient.ts                # shared Anthropic API wrapper
  generateTests.ts            # CLI: draft a new spec file from a live page + LLM
  selfHealingAgent.ts         # core self-healing locator logic
  flakyClassifier.ts          # rolling flakiness scoring across runs
  failureExplainer.ts         # root-cause categorization for failed tests
fixtures/
  healingFixture.ts           # exposes self-healing as `heal()` inside tests
data/                         # persisted agent state (git-ignored; .sample.json checked in for review)
reports/                      # Playwright HTML/JSON reports + generated failure explanations
.github/workflows/regression.yml
```

## The self-healing agent — how it actually works

Most "self-healing" demos just retry with a hardcoded fallback list. This one doesn't know the fallback in advance:

```ts
const loginBtn = await heal(
  'login.submitButton',
  '#login-button',
  'the login/submit button on the login form'
);
```

1. Try the stored selector (`#login-button`, or a previously healed one).
2. If it doesn't attach within 3s, snapshot the live DOM and send it to the LLM along with the **plain-English description** — not the old selector — asking for a replacement.
3. Verify the LLM's suggestion actually resolves before trusting it.
4. Persist it to `data/locators.json` so **every future run uses the healed selector directly** — no repeated LLM calls, no repeated flakiness.
5. Log the event to `data/healing-log.json` for human audit. Self-healing should reduce toil, not remove humans from the loop.

Example of what a real heal event looks like (`data/healing-log.sample.json`):
```json
{
  "key": "dashboard.addBackpackToCart",
  "from": "#add-to-cart-sauce-labs-backpack",
  "to": "button[data-test=\"add-to-cart-sauce-labs-backpack\"]",
  "description": "the \"Add to cart\" button for the Sauce Labs Backpack product card"
}
```

## The flaky classifier — how it learns over runs

`ai/flakyClassifier.ts` runs automatically after every `npm test` (`posttest` npm hook) and after every CI run. It:

- Appends this run's pass/fail outcome to `data/run-history.json`, keyed per test.
- Computes `failRate` (how often it fails) and `flipRate` (how often it changes status between consecutive runs).
- Scores `flakinessScore = 0.5 * failRate + 0.5 * flipRate` — a test that's *always* red isn't flaky, it's broken; a test that flips is the actual flaky signature.
- Once a test has ≥5 observed runs, scores ≥0.2 get written to `data/quarantine.json`.

It genuinely learns: a test flagged after 5 runs can be un-flagged automatically once its later runs stabilize, because the score is recomputed from the full rolling window every time. See `data/run-history.sample.json` → `data/quarantine.sample.json` for a worked example (one test that flips pass/fail, one that's just consistently broken, one that's healthy — the classifier correctly separates all three).

## The failure explainer

After a red run, `ai/failureExplainer.ts` reads each failure's error, stack trace, and the relevant spec source, and asks the LLM to return:

```
Category: Locator/Selector Issue | Test Data Issue | Timing/Sync Issue | Environment Issue | Genuine Application Bug
Explanation: <plain English>
Suggested Fix: <concrete>
```

Output lands in `reports/failure-explanations.md` — reviewable in a PR, so triage starts from a categorized hypothesis instead of a raw stack trace.

## Running it

```bash
npm install
npx playwright install --with-deps chromium
cp .env.example .env   # add your ANTHROPIC_API_KEY — required for the AI agents, not for running plain tests

npm test                    # runs Login + Dashboard + API suites
                             # -> automatically runs the flaky classifier and failure explainer after

npm run test:login          # run a single module
npm run generate:tests -- --url https://www.saucedemo.com --module checkout   # scaffold a new module
```

Reports:
- `reports/html/index.html` — Playwright HTML report
- `reports/failure-explanations.md` — AI root-cause analysis of the last run's failures
- `data/quarantine.json` — currently flagged flaky tests

## Why these three test targets

- **Login** (saucedemo.com) — classic auth flow: happy path, locked account, bad creds, empty submit.
- **Dashboard** (saucedemo.com inventory page) — stateful UI: cart badge, add/remove, sort — good surface for locator churn and self-healing.
- **REST API** (dummyjson.com) — pure API layer, runs without a browser, shows the framework isn't UI-only.

Both are public, stable demo apps so anyone cloning this repo can run it immediately without test-environment setup.

## What's *not* AI here, on purpose

Assertions, waits, and test structure are hand-written and deterministic — you don't want an LLM deciding at runtime whether a test passed. AI is used for the three things it's actually good at: pattern-drafting new tests, repairing broken selectors against live DOM, and summarizing/triaging failure data. Everything that gates a merge is plain, boring, reviewable TypeScript.

## CI

`.github/workflows/regression.yml` runs the suite on push/PR and nightly (so the flaky classifier keeps accumulating history), caches `data/locators.json` and `data/run-history.json` between runs so the agents' learned state persists, and uploads reports as artifacts.

## License

MIT — see [LICENSE](./LICENSE).
