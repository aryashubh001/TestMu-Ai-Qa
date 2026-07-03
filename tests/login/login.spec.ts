import { test, expect } from '../../fixtures/healingFixture';

/**
 * Login module regression suite (saucedemo.com)
 * Locators for the three critical form elements are resolved through the
 * self-healing agent -- if the app's markup changes, the suite repairs
 * itself instead of failing on a stale selector.
 */

test.describe('Login', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('valid credentials log the user in and land on the inventory page', async ({ page, heal }) => {
    const username = await heal('login.usernameInput', '#user-name', 'the username text input on the login form');
    const password = await heal('login.passwordInput', '#password', 'the password text input on the login form');
    const loginBtn = await heal('login.submitButton', '#login-button', 'the login/submit button on the login form');

    await username.fill('standard_user');
    await password.fill('secret_sauce');
    await loginBtn.click();

    await expect(page).toHaveURL(/inventory\.html/);
    await expect(page.locator('.title')).toHaveText('Products');
  });

  test('locked out user sees an explicit lockout error', async ({ page, heal }) => {
    const username = await heal('login.usernameInput', '#user-name', 'the username text input on the login form');
    const password = await heal('login.passwordInput', '#password', 'the password text input on the login form');
    const loginBtn = await heal('login.submitButton', '#login-button', 'the login/submit button on the login form');

    await username.fill('locked_out_user');
    await password.fill('secret_sauce');
    await loginBtn.click();

    await expect(page.locator('[data-test="error"]')).toContainText('locked out');
  });

  test('invalid credentials are rejected with an error message', async ({ page, heal }) => {
    const username = await heal('login.usernameInput', '#user-name', 'the username text input on the login form');
    const password = await heal('login.passwordInput', '#password', 'the password text input on the login form');
    const loginBtn = await heal('login.submitButton', '#login-button', 'the login/submit button on the login form');

    await username.fill('standard_user');
    await password.fill('wrong_password');
    await loginBtn.click();

    await expect(page.locator('[data-test="error"]')).toContainText('do not match');
  });

  test('submitting an empty form is blocked with a required-field error', async ({ page, heal }) => {
    const loginBtn = await heal('login.submitButton', '#login-button', 'the login/submit button');
    await loginBtn.click();

    await expect(page.locator('[data-test="error"]')).toContainText('Username is required');
  });
});
