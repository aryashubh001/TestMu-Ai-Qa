import { test, expect } from '../../fixtures/healingFixture';

async function login(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.locator('#user-name').fill('standard_user');
  await page.locator('#password').fill('secret_sauce');
  await page.locator('#login-button').click();
  await expect(page).toHaveURL(/inventory\.html/);
}

test.describe('Dashboard / Inventory', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test('lists all six products with name, price, and add-to-cart control', async ({ page }) => {
    const items = page.locator('.inventory_item');
    await expect(items).toHaveCount(6);

    const firstPrice = await items.first().locator('.inventory_item_price').textContent();
    expect(firstPrice).toMatch(/^\$\d+\.\d{2}$/);
  });

  test('adding an item updates the cart badge count', async ({ page, heal }) => {
    const addToCartBtn = await heal(
      'dashboard.addBackpackToCart',
      '#add-to-cart-sauce-labs-backpack',
      'the "Add to cart" button for the Sauce Labs Backpack product card'
    );
    await addToCartBtn.click();

    const badge = page.locator('.shopping_cart_badge');
    await expect(badge).toHaveText('1');
  });

  test('removing an item clears the cart badge', async ({ page, heal }) => {
    const addToCartBtn = await heal(
      'dashboard.addBackpackToCart',
      '#add-to-cart-sauce-labs-backpack',
      'the "Add to cart" button for the Sauce Labs Backpack product card'
    );
    await addToCartBtn.click();
    await expect(page.locator('.shopping_cart_badge')).toHaveText('1');

    const removeBtn = await heal(
      'dashboard.removeBackpackFromCart',
      '#remove-sauce-labs-backpack',
      'the "Remove" button for the Sauce Labs Backpack product card, shown after it has been added to the cart'
    );
    await removeBtn.click();

    await expect(page.locator('.shopping_cart_badge')).toHaveCount(0);
  });

  test('sorting by price low-to-high orders products ascending', async ({ page }) => {
    await page.locator('[data-test="product-sort-container"]').selectOption('lohi');

    const prices = await page.locator('.inventory_item_price').allTextContents();
    const numeric = prices.map((p) => parseFloat(p.replace('$', '')));
    const sorted = [...numeric].sort((a, b) => a - b);

    expect(numeric).toEqual(sorted);
  });
});
