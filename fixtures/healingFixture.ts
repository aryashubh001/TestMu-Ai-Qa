import { test as base, Locator } from '@playwright/test';
import { healingLocate } from '../ai/selfHealingAgent';

type HealFn = (key: string, selector: string, description: string) => Promise<Locator>;

export const test = base.extend<{ heal: HealFn }>({
  heal: async ({ page }, use) => {
    const heal: HealFn = (key, selector, description) =>
      healingLocate(page, key, selector, description);
    await use(heal);
  },
});

export { expect } from '@playwright/test';
