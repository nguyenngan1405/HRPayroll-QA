// local pre-deployment check of the Netlify configuration. It does NOT deploy and does NOT prove
// the site works on Netlify: it checks netlify.toml, bundles each function with esbuild (as Netlify's esbuild bundler
// does), verifies the scheduled function config, SPA/API routing rules and that no secret ends up in bundles.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, '04_FRONTEND_WEB', 'package.json'));
const esbuild = require('esbuild');
const checks = []; const check = (name, ok, detail = '') => { checks.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + detail : ''}`); };
const toml = fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8');
const val = (section, key) => (toml.split(/^\[/m).find(s => s.startsWith(section + ']')) ?? '').match(new RegExp(`^\\s*${key}\\s*=\\s*"([^"]*)"`, 'm'))?.[1];
check('build.command builds the frontend', /npm ci --prefix 04_FRONTEND_WEB/.test(val('build', 'command') ?? '') && /npm run build/.test(val('build', 'command')));
check('build.publish points to the Vite output', val('build', 'publish') === '04_FRONTEND_WEB/dist' && fs.existsSync(path.join(root, '04_FRONTEND_WEB', 'dist', 'index.html')), 'run npm run build first');
const fnDir = val('functions', 'directory');
check('functions.directory exists and uses esbuild', fnDir === '03_BACKEND_API' && val('functions', 'node_bundler') === 'esbuild');
check('redirect /api/* -> function api (status 200, force)', /from = "\/api\/\*"\s*\n\s*to = "\/\.netlify\/functions\/api\/:splat"\s*\n\s*status = 200\s*\n\s*force = true/.test(toml));
check('SPA fallback /* -> /index.html', /from = "\/\*"\s*\n\s*to = "\/index\.html"\s*\n\s*status = 200/.test(toml));
const fns = fs.readdirSync(path.join(root, fnDir)).filter(f => /\.(mjs|js)$/.test(f));
check('top-level functions are only api and the scheduled period opener', JSON.stringify(fns.sort()) === JSON.stringify(['api.mjs', 'mo-ky-tu-dong.mjs']), fns.join(','));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hrp-netlify-'));
try {
  for (const f of fns) {
    const outfile = path.join(tmp, f);
    const r = await esbuild.build({ entryPoints: [path.join(root, fnDir, f)], bundle: true, platform: 'node', format: 'esm', target: 'node20', outfile, logLevel: 'silent', banner: { js: "import {createRequire as __cr} from 'module';const require=__cr(import.meta.url);" } });
    const code = fs.readFileSync(outfile, 'utf8');
    check(`bundle ${f}`, r.errors.length === 0, `${Math.round(code.length / 1024)} KB`);
    check(`bundle ${f} contains no secret values`, !/postgres(ql)?:\/\/[^"'\s<]+:[^"'\s@<]+@|HRPAYROLL_JWT_SECRET\s*=\s*['"][^'"]{8,}/.test(code));
    const mod = await import(pathToFileURL(outfile).href);
    check(`bundle ${f} exports a default handler`, typeof mod.default === 'function');
    if (f === 'mo-ky-tu-dong.mjs') check('scheduled function config: @daily', mod.config?.schedule === '@daily');
  }
  const html = fs.readFileSync(path.join(root, '04_FRONTEND_WEB', 'dist', 'index.html'), 'utf8');
  const assets = fs.readdirSync(path.join(root, '04_FRONTEND_WEB', 'dist', 'assets'));
  const leak = assets.some(a => /SUPABASE_DATABASE_URL|HRPAYROLL_JWT_SECRET|HRPAYROLL_SETUP_KEY/.test(fs.readFileSync(path.join(root, '04_FRONTEND_WEB', 'dist', 'assets', a), 'utf8')));
  check('frontend bundle references only VITE_API_BASE_URL (no server secrets)', !leak && /<script type="module"/.test(html));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
const ok = checks.every(c => c.ok);
console.log('NETLIFY_LOCAL ' + JSON.stringify({ checks: checks.length, passed: checks.filter(c => c.ok).length, deployed: false }));
process.exit(ok ? 0 : 1);
