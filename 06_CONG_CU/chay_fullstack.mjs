// HRPayroll - CHAY FULLSTACK TAI MAY (1 lenh): PostgreSQL 17 + API + giao dien, khong can Supabase/Netlify/Docker.
//   npm start            -> build giao dien (neu can) va mo http://localhost:8888
//   npm run dev          -> nhu tren + giao dien hot-reload tai http://localhost:5173 (sua code thay ngay)
//   npm start -- --reset -> xoa CSDL local, tao lai du lieu demo tu dau
// Du lieu luu o thu muc .du-lieu-local/ (chi tren may nay, chi la DU LIEU DEMO).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const DEV = args.has('--dev'), RESET = args.has('--reset'), NO_OPEN = args.has('--no-open');
const PORT = Number(process.env.PORT || 8888), PG_PORT = Number(process.env.HRP_LOCAL_PG_PORT || 54329);
const localDir = path.join(root, '.du-lieu-local'), pgDir = path.join(localDir, 'pg'), secretFile = path.join(localDir, 'jwt-secret.txt');
const frontend = path.join(root, '04_FRONTEND_WEB'), dist = path.join(frontend, 'dist');
const isWin = process.platform === 'win32', npm = isWin ? 'npm.cmd' : 'npm';
const log = (m) => console.log(`\x1b[36m[HRPayroll]\x1b[0m ${m}`);
const sh = (cmd, argv, cwd = root) => { const r = spawnSync(cmd, argv, {cwd, stdio: 'inherit', shell: isWin}); if (r.status !== 0) throw new Error(`Lenh that bai: ${cmd} ${argv.join(' ')}`); };

// 1. Thu vien
if (!fs.existsSync(path.join(root, 'node_modules', 'embedded-postgres')) || !fs.existsSync(path.join(root, 'node_modules', 'postgres'))) { log('Cai thu vien backend (lan dau ~100 MB)...'); sh(npm, ['install', '--no-audit', '--no-fund']); }
if (!fs.existsSync(path.join(frontend, 'node_modules'))) { log('Cai thu vien giao dien...'); sh(npm, ['ci', '--no-audit', '--no-fund'], frontend); }

// 2. Build giao dien khi chua co hoac code da thay doi (che do --dev dung Vite truc tiep)
const newest = (dir) => fs.readdirSync(dir, {withFileTypes: true}).reduce((m, e) => { const p = path.join(dir, e.name); return Math.max(m, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs); }, 0);
if (!DEV) {
  const built = fs.existsSync(path.join(dist, 'index.html')) ? fs.statSync(path.join(dist, 'index.html')).mtimeMs : 0;
  if (!built || newest(path.join(frontend, 'src')) > built) { log('Build giao dien...'); sh(npm, ['run', 'build'], frontend); }
}

// Dang chay o cua so khac? Kiem tra cong truoc khi dong vao CSDL.
await new Promise((ok) => { const t = http.createServer().once('error', (e) => { console.error(`\x1b[31m[LOI]\x1b[0m Cong ${PORT} dang bi dung - HRPayroll co the DANG CHAY o cua so khac (mo http://localhost:${PORT}). Dong cua so do (Ctrl+C) hoac dat PORT khac.`); process.exit(1); }).once('listening', () => t.close(ok)).listen(PORT, '127.0.0.1'); });

// 3. PostgreSQL local (giu du lieu giua cac lan chay)
if (RESET && fs.existsSync(localDir)) { log('Xoa CSDL local (--reset)...'); fs.rmSync(localDir, {recursive: true, force: true}); }
fs.mkdirSync(localDir, {recursive: true});
// Linux/macOS chay bang root: initdb chay duoi user 'postgres' nen can quyen ghi thu muc nay.
if (process.getuid?.() === 0) fs.chmodSync(localDir, 0o777);
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(48).toString('hex'));
const {default: EmbeddedPostgres} = await import('embedded-postgres');
const firstRun = !fs.existsSync(path.join(pgDir, 'PG_VERSION'));
const pg = new EmbeddedPostgres({databaseDir: pgDir, user: 'postgres', password: 'local-demo-only', port: PG_PORT, persistent: true, postgresFlags: ["-c", "listen_addresses=127.0.0.1", "-c", "unix_socket_directories="], onLog: message => { if (/FATAL|PANIC/.test(message)) console.error(message); }, onError: error => console.error(error.message)});
try {
  if (firstRun) { log('Khoi tao PostgreSQL 17 lan dau...'); await pg.initialise(); }
  await pg.start();
} catch (e) {
  console.error(`\x1b[31m[LOI]\x1b[0m Khong khoi dong duoc PostgreSQL local: ${e?.message || 'co the dang chay o cua so khac, hoac cong ' + PG_PORT + ' bi chiem'}.\n  Thu: dong cac cua so HRPayroll khac; neu van loi chay "npm run reset:local" (xoa du lieu demo local).`);
  process.exit(1);
}
const dbUrl = `postgres://postgres:local-demo-only@127.0.0.1:${PG_PORT}/hrpayroll`;
let stopping = false, viteChild = null;
const stop = async (code = 0) => { if (stopping) return; stopping = true;
  if (viteChild?.pid) { try { isWin ? spawnSync('taskkill', ['/pid', String(viteChild.pid), '/T', '/F'], {stdio: 'ignore'}) : process.kill(-viteChild.pid, 'SIGTERM'); } catch {} }
  log('Dang dung PostgreSQL...'); try { await pg.stop(); } catch {} process.exit(code); };
process.on('SIGINT', () => stop(0)); process.on('SIGTERM', () => stop(0));

// 4. Bien moi truong cho API (chi trong tien trinh nay; khong ghi file .env)
Object.assign(process.env, {
  SUPABASE_DATABASE_URL: dbUrl, HRPAYROLL_DB_SSL: 'disable', HRPAYROLL_JWT_SECRET: fs.readFileSync(secretFile, 'utf8').trim(),
  HRPAYROLL_DEVICE_MODE: process.env.HRPAYROLL_DEVICE_MODE ?? 'simulated',
  HRPAYROLL_GPS_SITES: process.env.HRPAYROLL_GPS_SITES ?? JSON.stringify([{name: 'Van phong HCM (demo)', lat: 10.7769, lng: 106.7009, radius_m: 150}]),
  HRPAYROLL_TRUSTED_WIFI: process.env.HRPAYROLL_TRUSTED_WIFI ?? 'aa:bb:cc:dd:ee:01,aa:bb:cc:dd:ee:02',
});

try {
  // 5. Tao CSDL + schema + du lieu demo (chi lan dau)
  const {default: postgres} = await import('postgres');
  const admin = postgres(`postgres://postgres:local-demo-only@127.0.0.1:${PG_PORT}/postgres`, {max: 1, onnotice: () => {}});
  const exists = (await admin`SELECT 1 FROM pg_database WHERE datname='hrpayroll'`).length > 0;
  if (!exists) {
    await admin.unsafe('CREATE DATABASE hrpayroll');
    await admin.unsafe(`DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; END$$`);
  }
  await admin.end();
  {
    const sql = postgres(dbUrl, {max: 1, onnotice: () => {}});
    let needsSeed;
    try {
      if (!exists || !(await sql`SELECT to_regclass('public.hrp_users') AS table_name`)[0].table_name) {
        log('Tao schema PostgreSQL...');
        await sql.unsafe(fs.readFileSync(path.join(root, '02_CO_SO_DU_LIEU', 'install.sql'), 'utf8'));
      }
      // additive, idempotent migration for databases created by an older version (local demo DB only).
      for (const [version, file] of [['003-period-adjustments', '010_period_adjustments.sql'], ['004-locked-backfill-modules', '011_locked_backfill_modules.sql'], ['005-regular-run-index', '012_payroll_regular_run_index.sql']]) {
        if (!(await sql`SELECT 1 FROM public.hrp_schema_migrations WHERE version=${version}`).length) {
          log('Ap dung migration ' + file + '...');
          await sql.unsafe(fs.readFileSync(path.join(root, '02_CO_SO_DU_LIEU', 'schema', file), 'utf8'));
        }
      }
      needsSeed = (await sql`SELECT COUNT(*)::int AS total FROM public.hrp_users`)[0].total === 0;
    } finally { await sql.end(); }
    if (needsSeed) {
    log('Tao du lieu demo: 200 nhan vien, 15 tai khoan...');
    process.env.HRPAYROLL_ENVIRONMENT='demo'; // local embedded database created by this tool only
    const {bootstrapDemo} = await import(pathToFileURL(path.join(root, '03_BACKEND_API', 'lib', 'seed.mjs')));
    await bootstrapDemo({history:true});
    }

  }

  // 6. May chu: /api/* -> 03_BACKEND_API/api.mjs ; con lai -> giao dien da build (SPA)
  const {default: api} = await import(pathToFileURL(path.join(root, '03_BACKEND_API', 'api.mjs')));
  const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2'};
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://localhost:${PORT}`);
      if (url.pathname.startsWith('/api/') || url.pathname === '/api') {
        const chunks = []; for await (const c of req) chunks.push(c);
        const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
        const r = await api(new Request(url, {method: req.method, headers: req.headers, body}));
        res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
      }
      if (DEV) { res.writeHead(302, {location: `http://localhost:5173${url.pathname}`}); res.end(); return; }
      let file = path.normalize(path.join(dist, decodeURIComponent(url.pathname)));
      if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
      res.writeHead(200, {'content-type': types[path.extname(file)] || 'application/octet-stream'}); fs.createReadStream(file).pipe(res);
    } catch (e) { res.writeHead(500, {'content-type': 'application/json'}); res.end(JSON.stringify({detail: e.message})); }
  });
  await new Promise((ok, bad) => { server.once('error', bad); server.listen(PORT, '127.0.0.1', ok); })
    .catch((e) => { throw new Error(e.code === 'EADDRINUSE' ? `Cong ${PORT} dang bi dung (co the dang chay 1 cua so khac). Dong no hoac dat PORT=8899.` : e.message); });

  if (DEV) { log('Chay giao dien hot-reload (Vite)...'); viteChild = spawn(npm, ['run', 'dev', '--', '--port', '5173', '--strictPort'], {cwd: frontend, stdio: 'inherit', shell: isWin, detached: !isWin}); }
  const appUrl = DEV ? 'http://localhost:5173' : `http://localhost:${PORT}`;
  console.log(`\n\x1b[32m==================== HRPAYROLL DANG CHAY ====================\x1b[0m
  Giao dien : ${appUrl}
  API       : http://localhost:${PORT}/api/health
  Dang nhap : hr1 / nv010 / ceo1 / acc1 / admin  -  mat khau Demo@12345678
  Du lieu   : PostgreSQL local (.du-lieu-local) - chi la DU LIEU DEMO
  Dung      : nhan Ctrl + C
\x1b[32m=============================================================\x1b[0m\n`);
  if (!NO_OPEN) setTimeout(() => spawn(isWin ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open', isWin ? ['/c', 'start', '', appUrl] : [appUrl], {stdio: 'ignore', detached: true}).on('error', () => {}).unref(), DEV ? 2500 : 300);
} catch (e) {
  console.error(`\x1b[31m[LOI]\x1b[0m ${e.message}`);
  await stop(1);
}
