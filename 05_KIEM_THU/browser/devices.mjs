// device-matrix UI checks (EMULATED with Playwright/Chromium: viewport, DPR, touch, mobile UA).
// Not a substitute for real phones/tablets or other browser engines (Safari/WebKit, Firefox) - reported as such.
// Runs on the disposable history database prepared by 07_csdl_postgresql_that.test.mjs.
import { chromium, devices, expect } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = path.join(root, '04_FRONTEND_WEB', 'dist'), out = path.join(root, 'qa-results', 'devices');
await fs.mkdir(out, { recursive: true });
assert.equal(process.env.HRP_REAL_DB, '1'); assert.equal(new URL(process.env.SUPABASE_DATABASE_URL).hostname, '127.0.0.1');
process.env.HRPAYROLL_JWT_SECRET = 'qa-browser-disposable-only-secret-123456789';
const { default: api } = await import('../../03_BACKEND_API/api.mjs');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer(async (req, res) => { try {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) { const chunks = []; for await (const c of req) chunks.push(c); const r = await api(new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) })); res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return; }
  let f = path.resolve(dist, '.' + decodeURIComponent(url.pathname)); if (!f.startsWith(dist + path.sep)) f = path.join(dist, 'index.html');
  try { if (!(await fs.stat(f)).isFile()) throw Error(); } catch { f = path.join(dist, 'index.html'); }
  res.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); res.end(await fs.readFile(f));
} catch { res.writeHead(500); res.end('QA server error'); } });
await new Promise((ok, bad) => server.once('error', bad).listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;
const MATRIX = { 'iPhone 13 (390×844)': devices['iPhone 13'], 'Pixel 7 (412×915)': devices['Pixel 7'], 'iPad Mini (768×1024)': devices['iPad Mini'],
  'Laptop 1366×768': { viewport: { width: 1366, height: 768 } }, 'Desktop 1920×1080': { viewport: { width: 1920, height: 1080 } } };
const ACCOUNTS = ['nv010', 'sx010', 'hr1', 'acc1', 'ceo1', 'head1', 'admin'];
const results = []; let browser;
try {
  browser = await chromium.launch(process.env.HRP_CHROME_PATH ? { executablePath: process.env.HRP_CHROME_PATH } : {});
  for (const [device, profile] of Object.entries(MATRIX)) for (const username of ACCOUNTS) {
    const { defaultBrowserType: _d, ...opts } = profile;
    const context = await browser.newContext(opts); const page = await context.newPage();
    await context.route('**/*', r => new URL(r.request().url()).origin === base ? r.continue() : r.abort());
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    let status = 'PASS', detail = ''; const overflow = [];
    try {
      await page.goto(base); await page.getByLabel('Tên đăng nhập').fill(username); await page.locator('input[name=password]').fill('Demo@12345678');
      const login = page.waitForResponse(r => r.url().endsWith('/api/auth/login')); await page.locator('button[type=submit]').click(); assert.equal((await login).status(), 200);
      const small = (opts.viewport?.width ?? 1024) < 1024;
      // The mobile sidebar stays in the DOM (translated off-screen) when closed, so isVisible() cannot tell open from closed:
      // the overlay button 'Đóng menu' exists only while the menu is open.
      const menuOpen = () => page.getByRole('button', { name: 'Đóng menu' }).isVisible();
      const openMenu = async () => { if (small && !(await menuOpen())) { await page.getByRole('button', { name: 'Mở menu' }).click(); await page.getByRole('button', { name: 'Đóng menu' }).waitFor(); } };
      await openMenu();
      const nav = page.getByRole('navigation', { name: 'Điều hướng chính' }); await expect(nav).toBeVisible({ timeout: 30000 });
      const links = await nav.locator('a').evaluateAll(a => a.map(x => x.getAttribute('href')));
      for (const href of links) {
        await openMenu();
        await nav.locator(`a[href="${href}"]`).click();
        await expect(page.locator('h1').first()).toBeVisible();
        if (small && await page.getByRole('button', { name: 'Đóng menu' }).isVisible()) await page.getByRole('button', { name: 'Đóng menu' }).click();
        await page.waitForLoadState('networkidle').catch(() => {});
        const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (o > 1) overflow.push(`${href}:+${o}px`);
      }
      // Key functional checks per role on this device.
      const go = async href => { await openMenu(); await page.getByRole('navigation', { name: 'Điều hướng chính' }).locator(`a[href="${href}"]`).click(); };
      if (username === 'nv010') { await go('/payroll'); await page.getByPlaceholder('Nhập 6 chữ số').fill('456786'); const pwd = page.getByPlaceholder('Mật khẩu đăng nhập hiện tại'); if (await pwd.isVisible()) await pwd.fill('Demo@12345678');
        await page.getByRole('button', { name: /^(Đặt PIN và xem phiếu lương|Xem phiếu lương)$/ }).click(); await expect(page.getByText('Kỳ lương 10/2026', { exact: true }).first()).toBeVisible({ timeout: 30000 }); }
      if (username === 'acc1') { await go('/'); const r = page.waitForResponse(x => x.url().includes('/api/reports/overview?year=2026&month=10')); await page.getByLabel('Kỳ báo cáo').fill('2026-10'); assert.equal((await r).status(), 200); await expect(page.getByText('Số liệu kỳ 10/2026')).toBeVisible(); }
      if (username === 'hr1') { await go('/attendance'); await page.getByLabel('Cách xem chấm công').selectOption('period'); const r = page.waitForResponse(x => x.url().includes('/api/attendance?') && x.url().includes('period=2026-10')); await page.locator('#attendance-month').fill('2026-10'); assert.equal((await r).status(), 200); }
      if (username === 'ceo1') { await go('/payroll'); await expect(page.getByRole('button', { name: /^Kỳ 10\/2026/ }).first()).toBeVisible({ timeout: 30000 }); }
      if (overflow.length) throw new Error('Tràn ngang: ' + overflow.join(', '));
      assert.deepEqual(errors, []);
    } catch (e) { status = 'FAIL'; detail = String(e.message).slice(0, 400); }
    await page.screenshot({ path: path.join(out, `${device.replace(/[^\w]+/g, '_')}_${username}.png`), fullPage: false }).catch(() => {});
    results.push({ device, username, status, detail }); console.log(`${status} | ${device} | ${username} ${detail}`); await context.close();
  }
} finally { await browser?.close(); server.closeAllConnections(); await new Promise(ok => server.close(ok)); await fs.writeFile(path.join(out, 'results.json'), JSON.stringify(results, null, 2)); }
console.log('DEVICES ' + JSON.stringify({ total: results.length, passed: results.filter(r => r.status === 'PASS').length }));
process.exit(results.length === Object.keys(MATRIX).length * ACCOUNTS.length && results.every(r => r.status === 'PASS') ? 0 : 1);
