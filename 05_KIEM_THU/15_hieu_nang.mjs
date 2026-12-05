//  performance measurement on a DISPOSABLE PostgreSQL seeded with 200 employees and full 2026 history.
// Run only through 07_csdl_postgresql_that.test.mjs (it passes the history database URL).
// Measures: HTTP API latency under concurrency, dashboard, website static files, concurrent punches,
// and PostgreSQL query timings. Results are measurements on THIS machine, not a capacity guarantee.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
if (!process.env.HRP_REAL_DB || !process.env.SUPABASE_DATABASE_URL) throw new Error('Run via 05_KIEM_THU/07_csdl_postgresql_that.test.mjs');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.HRPAYROLL_JWT_SECRET ||= 'qa-disposable-local-only-signing-secret';
const { default: api } = await import('../03_BACKEND_API/api.mjs');
const { signToken, hashPassword } = await import('../03_BACKEND_API/lib/auth.mjs');
const db = await import('../03_BACKEND_API/lib/db.mjs');
const dist = path.join(root, '04_FRONTEND_WEB', 'dist');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  try {
    if (req.url.startsWith('/api/')) {
      const chunks = []; for await (const c of req) chunks.push(c);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const r = await api(new Request('http://localhost' + req.url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }));
      res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    const file = path.join(dist, req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(dist) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
  } catch (e) { res.writeHead(500); res.end(String(e?.message)); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const pct = (arr, p) => { const s = arr.slice().sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))]); };
async function load(name, total, concurrency, makeRequest) {
  const times = []; let errors = 0, i = 0; const statuses = {};
  const t0 = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (i < total) { const n = i++; const s = performance.now();
      try { const r = await makeRequest(n); statuses[r.status] = (statuses[r.status] || 0) + 1; await r.arrayBuffer(); if (r.status >= 400) errors++; } catch { errors++; }
      times.push(performance.now() - s); }
  }));
  const wall = performance.now() - t0;
  const row = { name, requests: total, concurrency, p50_ms: pct(times, 50), p95_ms: pct(times, 95), max_ms: Math.round(Math.max(...times)), throughput_rps: Math.round(total / wall * 1000 * 10) / 10, errors, statuses };
  console.log(`PERF | ${name} | n=${total} c=${concurrency} | p50=${row.p50_ms}ms p95=${row.p95_ms}ms max=${row.max_ms}ms | ${row.throughput_rps} req/s | errors=${errors}`);
  return row;
}
const sql = postgres(process.env.SUPABASE_DATABASE_URL, { ssl: false, max: 2, onnotice: () => {} });
const results = [];
try {
  const users = await db.all('users');
  const token = u => signToken(users.find(x => x.username === u));
  const H = u => ({ authorization: 'Bearer ' + token(u) });
  const run = (await db.all('payroll_runs')).find(r => r.year === 2026 && r.month === 10 && (r.run_kind ?? 'regular') === 'regular');
  const counts = (await sql`SELECT (SELECT count(*) FROM hrp_employees)::int employees,(SELECT count(*) FROM hrp_attendance)::int attendance,(SELECT count(*) FROM hrp_payroll_items)::int payroll_items,(SELECT count(*) FROM hrp_payslips)::int payslips,(SELECT count(*) FROM hrp_assignments)::int assignments,(SELECT count(*) FROM hrp_leave)::int leave`)[0];
  const version = (await sql`SELECT version()`)[0].version;
  const html = fs.existsSync(path.join(dist, 'index.html')) ? fs.readFileSync(path.join(dist, 'index.html'), 'utf8') : '';
  const asset = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  if (html) results.push(await load('Website index.html', 200, 20, () => fetch(base + '/')));
  if (asset) results.push(await load('Website main JS bundle', 100, 20, () => fetch(base + asset)));
  results.push(await load('POST /auth/login (scrypt)', 30, 10, () => fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'hr1', password: 'Demo@12345678' }) })));
  results.push(await load('GET /auth/me', 100, 20, () => fetch(base + '/api/auth/me', { headers: H('nv010') })));
  results.push(await load('GET /reports/overview (Dashboard, accountant, 10/2026)', 40, 10, () => fetch(base + '/api/reports/overview?year=2026&month=10', { headers: H('acc1') })));
  results.push(await load('GET /reports/overview (Dashboard, dept head)', 40, 10, () => fetch(base + '/api/reports/overview', { headers: H('head1') })));
  results.push(await load('GET /payroll/runs', 40, 10, () => fetch(base + '/api/payroll/runs', { headers: H('acc1') })));
  if (run) results.push(await load('GET /payroll/runs/:id (page 200)', 30, 10, () => fetch(base + `/api/payroll/runs/${run.id}?page_size=200`, { headers: H('acc1') })));
  results.push(await load('GET /attendance?period=2026-10 (HR, page 100)', 30, 10, () => fetch(base + '/api/attendance?period=2026-10&page_size=100', { headers: H('hr1') })));
  results.push(await load('GET /attendance (employee own)', 60, 20, () => fetch(base + '/api/attendance?page_size=50', { headers: H('nv010') })));
  results.push(await load('GET /reports/personal-attendance', 60, 20, () => fetch(base + '/api/reports/personal-attendance', { headers: H('sx010') })));
  // Concurrent punches: 50 office employees punch in at the same moment (today has no seeded data).
  const office = (await db.all('employees')).filter(e => e.block === 'office' && e.status === 'active' && !users.some(u => u.employee_id === e.id)).slice(0, 50);
  const pw = hashPassword('Perf@123456789');
  const punchUsers = await db.bulk('users', office.map(e => ({ username: 'perf_' + e.code.toLowerCase(), full_name: e.full_name, role: 'office_staff', employee_id: e.id, password_hash: pw, is_active: true, is_locked: false, failed_attempts: 0 })));
  const punchRow = await load('POST /attendance/punch (50 employees concurrently)', punchUsers.length, 50, n => fetch(base + '/api/attendance/punch', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + signToken(punchUsers[n]) }, body: '{"kind":"in"}' }));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  punchRow.records_created = (await sql`SELECT count(*)::int n FROM hrp_attendance WHERE work_date=${today}::date AND employee_id = ANY(${office.map(e => e.id)}::bigint[])`)[0].n;
  punchRow.duplicate_check = (await sql`SELECT count(*)::int n FROM (SELECT employee_id FROM hrp_attendance WHERE work_date=${today}::date GROUP BY employee_id HAVING count(*)>1) x`)[0].n;
  results.push(punchRow);
  const dup = await load('POST /attendance/punch repeated (must be refused)', 20, 20, n => fetch(base + '/api/attendance/punch', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + signToken(punchUsers[n]) }, body: '{"kind":"in"}' }));
  dup.expected_all_409 = dup.statuses['409'] === 20; results.push(dup);
  const explain = async (name, q, args = []) => { const plan = await sql.unsafe('EXPLAIN (ANALYZE, FORMAT JSON) ' + q, args); const p = plan[0]['QUERY PLAN'][0]; const row = { name, execution_ms: Math.round(p['Execution Time'] * 10) / 10, planning_ms: Math.round(p['Planning Time'] * 10) / 10 }; console.log(`SQL | ${name} | exec=${row.execution_ms}ms`); return row; };
  const empId = users.find(u => u.username === 'nv010').employee_id;
  const sqlRows = [
    await explain('SELECT all attendance (adapter all())', 'SELECT * FROM public.hrp_attendance ORDER BY id'),
    await explain('SELECT all payroll_items', 'SELECT * FROM public.hrp_payroll_items ORDER BY id'),
    await explain('Employee published payslips join', `SELECT i.* FROM public.hrp_payslips s JOIN public.hrp_payroll_runs r ON r.id=s.run_id AND r.status='published' JOIN public.hrp_payroll_items i ON i.id=s.payroll_item_id WHERE s.employee_id=$1 AND i.employee_id=$1`, [empId]),
    await explain('Personal attendance aggregate', `SELECT count(*) FILTER (WHERE status='late') FROM public.hrp_attendance WHERE employee_id=$1`, [empId]),
    await explain('Period attendance range', `SELECT * FROM public.hrp_attendance WHERE work_date BETWEEN '2026-09-26' AND '2026-10-25'`)
  ];
  const summary = { generatedAt: new Date().toISOString(), environment: { node: process.version, cpus: os.cpus().length, cpu_model: os.cpus()[0]?.model, memory_gb: Math.round(os.totalmem() / 2 ** 30), platform: `${os.platform()} ${os.release()}`, postgres: version.split(',')[0], server: 'node:http + api.mjs (same process), embedded PostgreSQL on localhost, pool max 2' }, data: counts, http: results, sql: sqlRows,
    note: 'Đo trên máy kiểm thử và CSDL cục bộ, không phải Netlify/Supabase; không suy ra năng lực website triển khai thực tế.' };
  fs.mkdirSync(path.join(root, 'qa-results'), { recursive: true });
  fs.writeFileSync(path.join(root, 'qa-results', 'performance.json'), JSON.stringify(summary, null, 2));
  const failedPunch = punchRow.errors || punchRow.records_created !== punchUsers.length || punchRow.duplicate_check;
  const apiErrors = results.filter(r => !r.name.includes('repeated')).some(r => r.errors);
  if (failedPunch || apiErrors || !dup.expected_all_409) { console.log('PERF_FAIL', JSON.stringify({ failedPunch, apiErrors, dup: dup.statuses })); process.exitCode = 1; }
  console.log('PERF_SUMMARY ' + JSON.stringify({ requests: results.reduce((a, r) => a + r.requests, 0), worst_p95_ms: Math.max(...results.map(r => r.p95_ms)) }));
} finally { await sql.end(); server.close(); await new Promise(r => setTimeout(r, 50)); process.exit(process.exitCode ?? 0); }
