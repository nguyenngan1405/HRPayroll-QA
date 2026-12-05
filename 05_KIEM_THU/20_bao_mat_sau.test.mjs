// deeper negative security tests. Scope (stated honestly): API/RBAC, tokens, secrets in responses and
// repository, audit, input limits. This is NOT a penetration test (no network fuzzing, no infrastructure testing).
// RLS for the Supabase anon/authenticated roles is checked on real PostgreSQL in 07a (G08).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMockApi } from './lib/mock-api.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const h = await startMockApi({ history: false });
const { call, login, db } = h;
const ROLE_USER = { admin: 'admin', director: 'ceo1', hr: 'hr1', accountant: 'acc1', dept_head: 'head1', foreman: 'fm1', office_staff: 'nv010', worker: 'sx010' };
const T = {}; for (const [r, u] of Object.entries(ROLE_USER)) T[r] = await login(u);
test.after(() => h.cleanup());
const ALL = Object.keys(ROLE_USER), BUSINESS = ALL.filter(r => r !== 'admin');
// Business expectations written independently of roles.mjs.
const MATRIX = [
  ['/accounts', ['admin']], ['/accounts/audit-logs', ['admin']], ['/accounts/roles', ['admin']],
  ['/employees', ['hr', 'accountant', 'director', 'dept_head', 'foreman']], ['/employees/contracts/expiring', ['hr']],
  ['/contracts', ['hr', 'director']], ['/contracts/types', ['hr', 'director']],
  ['/payroll/runs', ['accountant', 'director']], ['/payroll/adjustments', ['accountant', 'director', 'hr']],
  ['/payroll/tax-finalization?year=2026', ['accountant', 'director']],
  ['/policies', ['accountant', 'director', 'hr']], ['/policies/legal-basis', ['accountant', 'director', 'hr']],
  ['/reports/overview', ['hr', 'accountant', 'director', 'dept_head', 'foreman']], ['/reports/departments', ['hr', 'accountant', 'director', 'dept_head', 'foreman']],
  ['/reports/data-reconciliation?year=2026', ['hr', 'accountant', 'director']], ['/reports/personal-attendance', ['office_staff', 'worker']],
  ['/attendance/adjustments', ['hr', 'director']], ['/attendance', BUSINESS], ['/leave-balance', BUSINESS], ['/leave', BUSINESS],
  ['/production-orders', ['foreman']], ['/overtime-assignments', ['dept_head', 'foreman']],
  ['/shifts/availability', ['dept_head', 'foreman']], ['/staffing/requirements', ['dept_head', 'director', 'foreman', 'hr']],
  ['/payroll/pin/status', BUSINESS]
];
const SECRET_KEYS = /"(password_hash|payslip_pin_hash|token_version|failed_attempts|pin_attempts)"\s*:/;
test('#21 role x endpoint matrix: every role, allowed and refused (8 roles x 25 endpoints)', async () => {
  const bad = [];
  for (const [p, allowed] of MATRIX) for (const role of ALL) {
    const r = await call(p, { token: T[role] });
    const ok = allowed.includes(role);
    if (ok && [401, 403].includes(r.status)) bad.push(`${role} ${p} expected access, got ${r.status}`);
    if (!ok && r.status !== 403) bad.push(`${role} ${p} expected 403, got ${r.status}`);
    if (SECRET_KEYS.test(r.text)) bad.push(`${role} ${p} leaks a secret field`);
  }
  assert.deepEqual(bad, []);
});
test('#21 forged tokens: alg none, swapped payload, other secret, revoked by lock/reset/role change', async () => {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const users = await db.all('users'); const acc = users.find(u => u.username === 'acc1');
  const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: String(acc.id), ver: 0, exp: Math.floor(Date.now() / 1000) + 3600 })}.`;
  assert.equal((await call('/auth/me', { token: none })).status, 401);
  const [hd, , sig] = T.office_staff.split('.');
  assert.equal((await call('/auth/me', { token: `${hd}.${b64({ sub: String(acc.id), ver: 0, exp: Math.floor(Date.now() / 1000) + 3600 })}.${sig}` })).status, 401);
  const crypto = await import('node:crypto');
  const msg = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: String(acc.id), ver: 0, exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  assert.equal((await call('/auth/me', { token: msg + '.' + crypto.createHmac('sha256', 'guessed-secret-of-at-least-32-chars!!').update(msg).digest('base64url') })).status, 401);
  // Revocation.
  const target = users.find(u => u.username === 'head2'); let t = await login('head2');
  assert.equal((await call(`/accounts/${target.id}/lock`, { method: 'POST', token: T.admin })).status, 200);
  assert.equal((await call('/auth/me', { token: t })).status, 401, 'locked');
  assert.equal((await call('/auth/login', { method: 'POST', body: { username: 'head2', password: 'Demo@12345678' } })).status, 401);
  assert.equal((await call(`/accounts/${target.id}/lock`, { method: 'POST', token: T.admin })).status, 200);
  t = await login('head2');
  assert.equal((await call(`/accounts/${target.id}/reset-password`, { method: 'POST', token: T.admin, body: { password: 'short' } })).status, 422);
  assert.equal((await call(`/accounts/${target.id}/reset-password`, { method: 'POST', token: T.admin, body: { password: 'NewSecret@2026' } })).status, 200);
  assert.equal((await call('/auth/me', { token: t })).status, 401, 'reset');
  t = await login('head2', 'NewSecret@2026');
  assert.equal((await call(`/accounts/${target.id}`, { method: 'PUT', token: T.admin, body: { full_name: 'Trưởng phòng 2', role: 'dept_head', employee_code: 'NV008' } })).status, 200);
  assert.equal((await call('/auth/me', { token: t })).status, 401, 'role/profile change');
  const me = users.find(u => u.username === 'admin');
  assert.equal((await call(`/accounts/${me.id}/lock`, { method: 'POST', token: T.admin })).status, 400, 'cannot lock self');
  assert.equal((await call(`/accounts/${me.id}`, { method: 'PUT', token: T.admin, body: { full_name: 'x', role: 'hr' } })).status, 403, 'cannot demote self');
  assert.equal((await call('/accounts', { method: 'POST', token: T.admin, body: { username: 'acc1', full_name: 'dup', role: 'hr', password: 'Long@Password1' } })).status, 409);
  assert.equal((await call('/accounts', { method: 'POST', token: T.admin, body: { username: 'x1', full_name: 'x', role: 'superuser', password: 'Long@Password1' } })).status, 422);
});
test('#21 PIN and password storage: hashes only, never returned; PIN status is a boolean', async () => {
  assert.equal((await call('/payroll/pin', { method: 'POST', token: T.worker, body: { pin: '864201', password: 'Demo@12345678' } })).status, 200);
  const u = (await db.all('users')).find(x => x.username === 'sx010');
  assert.match(u.payslip_pin_hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/); assert.ok(!u.payslip_pin_hash.includes('864201'));
  assert.match(u.password_hash, /^scrypt\$/);
  const st = await call('/payroll/pin/status', { token: T.worker });
  assert.deepEqual(Object.keys(st.data).sort(), ['employee_linked', 'has_pin']);
  for (const p of ['/auth/me', '/accounts?page_size=50']) assert.ok(!SECRET_KEYS.test((await call(p, { token: p.startsWith('/accounts') ? T.admin : T.worker })).text), p);
  const logs = await call('/accounts/audit-logs?limit=200', { token: T.admin });
  assert.ok(!/scrypt\$/.test(logs.text), 'audit log never shows hashes');
});
test('#21 audit coverage of sensitive account and payroll-security actions', async () => {
  const actions = new Set((await db.all('audit')).map(a => a.action));
  for (const a of ['login', 'account.lock', 'account.password_reset', 'account.update', 'payslip.pin.set']) assert.ok(actions.has(a), 'missing audit ' + a);
  assert.equal((await call('/accounts/audit-logs', { token: T.hr })).status, 403);
});
test('#21 input limits and error disclosure', async () => {
  const big = JSON.stringify({ username: 'x', password: 'y'.repeat(800000) });
  assert.equal((await call('/auth/login', { method: 'POST', body: big })).status, 413);
  const nf = await call('/does-not-exist', { token: T.hr });
  assert.equal(nf.status, 404); assert.ok(!/at .*\.mjs|node:internal|Error:/.test(nf.text));
  const r = await call('/employees?page_size=100000', { token: T.hr });
  assert.ok(r.data.items.length <= 200, 'page size is capped');
  for (const p of ['/employees/abc', '/payroll/runs/1%27%20OR%201=1', '/contracts/1/terminate']) assert.ok([403, 404, 405, 422].includes((await call(p, { token: T.hr, method: p.endsWith('terminate') ? 'POST' : 'GET', body: p.endsWith('terminate') ? {} : undefined })).status), p);
  const headers = (await call('/auth/me', { token: T.hr })).headers;
  assert.equal(headers.get('cache-control'), 'no-store'); assert.equal(headers.get('x-content-type-options'), 'nosniff');
});
test('#21 repository and frontend bundle contain no secrets', () => {
  const skip = new Set(['node_modules', '.git', 'dist', 'qa-results', '.du-lieu-local']);
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => skip.has(e.name) || e.name.startsWith('.hrp-qa-') ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const files = walk(root).filter(f => /\.(mjs|js|ts|tsx|json|md|sql|toml|bat|ps1|example|txt|html)$/.test(f) || path.basename(f).startsWith('.env'));
  const patterns = [/postgres(ql)?:\/\/[^\s:'"<>]+:(?!qa-only|x@|<)[^\s@'"<>]{6,}@(?!127\.0\.0\.1|localhost)[^\s'"<>]+/i, /-----BEGIN (RSA |EC )?PRIVATE KEY-----/, /\bsk_live_[0-9a-zA-Z]{16,}/, /eyJhbGciOi[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/,
    /^(SUPABASE_DATABASE_URL|HRPAYROLL_JWT_SECRET|HRPAYROLL_SETUP_KEY)=(?!<)[^\s#]+/m];
  const hits = [];
  for (const f of files) { const s = fs.readFileSync(f, 'utf8'); for (const p of patterns) if (p.test(s)) hits.push(path.relative(root, f) + ' ~ ' + p.source.slice(0, 30)); }
  assert.deepEqual(hits, []);
  assert.ok(!fs.readdirSync(root).some(f => f === '.env'), 'no .env file shipped');
});
