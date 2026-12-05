import assert from 'node:assert/strict';
import { chromium, devices, expect } from '@playwright/test';

assert.ok(process.env.HRP_LIVE_URL, 'Set HRP_LIVE_URL to the deployed site (read-only smoke test)');
const base = new URL(process.env.HRP_LIVE_URL).origin;
const password = process.env.HRP_DEMO_PASSWORD;
assert.ok(password, 'Set HRP_DEMO_PASSWORD for the demo accounts');
const accounts = ['admin', 'ceo1', 'cfo1', 'hr1', 'hr2', 'acc1', 'acc2', 'head1', 'head2', 'head3', 'head4', 'fm1', 'fm2', 'nv010', 'sx010'];
const browser = await chromium.launch(process.env.HRP_CHROME_PATH ? { executablePath: process.env.HRP_CHROME_PATH } : {});
const failures = [];
try {
  for (const username of accounts) {
    const mobile = ['acc1', 'acc2'].includes(username);
    const context = await browser.newContext(mobile ? devices['iPhone 13'] : {});
    await context.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      const safe = ['GET', 'HEAD'].includes(request.method()) || (
        url.pathname === '/api/auth/login' && request.method() === 'POST'
      );
      return url.origin === base && safe ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    let screen = '/';
    const errors = [];
    page.on('pageerror', error => errors.push(error.name));
    page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin === base && url.pathname.startsWith('/api/') && !response.ok()) {
        errors.push(`${screen}: ${url.pathname} HTTP ${response.status()}`);
      }
    });
    try {
      await page.goto(base);
      await page.getByLabel('Tên đăng nhập').fill(username);
      await page.locator('input[name=password]').fill(password);
      const login = page.waitForResponse(response => response.url().endsWith('/api/auth/login'), { timeout: 45000 });
      await page.locator('button[type=submit]').click();
      assert.equal((await login).status(), 200);
      await page.waitForLoadState('networkidle', { timeout: 45000 });
      if (mobile) {
        const month = page.getByLabel('Kỳ báo cáo');
        await expect(month).toBeVisible({ timeout: 45000 });
        const overview = page.waitForResponse(response => response.url().includes('/api/reports/overview?year=2026&month=10'), { timeout: 45000 });
        await month.fill('2026-10');
        assert.equal((await overview).status(), 200);
        await expect(page.getByText('Số liệu kỳ 10/2026')).toBeVisible();
        await page.setViewportSize({ width: 1280, height: 900 });
      }
      const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
      await expect(nav).toBeVisible();
      const hrefs = await nav.locator('a[href^="/"]').evaluateAll(links => [...new Set(links.map(link => link.getAttribute('href')))]);
      assert.ok(hrefs.length > 1, 'Expected available screens in the role menu');
      for (const href of hrefs) {
        screen = href;
        await nav.locator(`a[href="${href}"]`).first().click();
        await expect(page).toHaveURL(new URL(href, base).href);
        await page.waitForLoadState('networkidle', { timeout: 45000 });
        await expect(page.locator('h1').first()).toBeVisible();
        await expect(page.getByText(/^Lỗi:/)).toHaveCount(0);
      }
      assert.deepEqual(errors, []);
      console.log(`PASS | ${username} | ${hrefs.length} screens`);
    } catch (error) {
      failures.push(username);
      console.log(`FAIL | ${username} | ${screen} | ${errors.join(', ') || error.message.split('\n')[0]}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
assert.deepEqual(failures, [], 'Demo accounts with failed live checks');
