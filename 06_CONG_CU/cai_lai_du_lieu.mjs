// HRPayroll - XOA TOAN BO DU LIEU va CAI LAI tu dau (schema + du lieu demo).
// KHONG HOAN TAC DUOC. Chi dung cho CSDL DEMO. Goi qua 06_CONG_CU/cai_lai_du_lieu.ps1 (hoi xac nhan, nhap URI an).
// Bien moi truong: SUPABASE_DATABASE_URL (bat buoc), HRP_CONFIRM_RESET='XOA TOAN BO' (bat buoc), HRP_SKIP_SEEDS=1 (tuy chon).
// Chi xoa cac bang thuoc HRPayroll (hrp_* trong 03_BACKEND_API/lib/schema.mjs + hrp_schema_migrations); khong dung bang khac.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import postgres from 'postgres';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.env.SUPABASE_DATABASE_URL;
const say = (m) => console.log(m);
if (!url) throw new Error('Thieu SUPABASE_DATABASE_URL');
if (process.env.HRP_CONFIRM_RESET !== 'XOA TOAN BO') throw new Error("Chua xac nhan. Can HRP_CONFIRM_RESET='XOA TOAN BO'.");

let host = ''; try { host = new URL(url).hostname; } catch {}
const local = process.env.HRPAYROLL_DB_SSL === 'disable' && ['localhost', '127.0.0.1', '::1'].includes(host);
const sql = postgres(url, {ssl: local ? false : 'require', prepare: false, max: 1, onnotice: () => {}, connect_timeout: 15});
const {TABLES} = await import(pathToFileURL(path.join(root, '03_BACKEND_API', 'lib', 'schema.mjs')));
const tables = [...Object.keys(TABLES).map((k) => 'hrp_' + k), 'hrp_schema_migrations'];
const db = (f) => fs.readFileSync(path.join(root, '02_CO_SO_DU_LIEU', f), 'utf8');
const counts = async () => {
  const have = new Set((await sql`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'hrp_%'`).map((r) => r.tablename));
  const c = async (t) => (have.has(t) ? Number((await sql.unsafe(`SELECT count(*) AS n FROM public.${t}`))[0].n) : '-');
  return {nhan_vien: await c('hrp_employees'), tai_khoan: await c('hrp_users'), cham_cong: await c('hrp_attendance'), bang_luong: await c('hrp_payroll_runs'), phieu_luong: await c('hrp_payslips')};
};

try {
  say('\n[1/5] Du lieu hien tai (se bi XOA):'); console.table(await counts());

  say('[2/5] Xoa cac bang HRPayroll...');
  await sql.begin(async (tx) => {
    for (const t of tables) await tx.unsafe(`DROP TABLE IF EXISTS public.${t} CASCADE`);
    await tx.unsafe('DROP FUNCTION IF EXISTS public.hrp_reject_audit_mutation() CASCADE');
    await tx.unsafe('DROP FUNCTION IF EXISTS public.hrp_reject_mutation_in_locked_period() CASCADE');
  });

  say('[3/5] Tao lai CSDL (02_CO_SO_DU_LIEU/install.sql)...');
  await sql.unsafe(db('install.sql'));

  say('[4/5] Tao du lieu demo: 200 nhan vien, 15 tai khoan...');
  process.env.HRPAYROLL_ENVIRONMENT='demo'; // local embedded database created by this tool only
  const {bootstrapDemo} = await import(pathToFileURL(path.join(root, '03_BACKEND_API', 'lib', 'seed.mjs')));
  await bootstrapDemo({history:true});
  say('[5/5] Du lieu sau khi cai lai:'); console.table(await counts());
  say('HOAN TAT. Dang nhap: hr1 / nv010 / ceo1 / acc1 / admin - mat khau Demo@12345678 (khong can deploy lai Netlify).');
} catch (e) {
  console.error('\n[LOI] ' + e.message + '\nNeu loi o buoc 3-4: CSDL co the dang trong - chay lai cong cu nay la duoc.');
  process.exitCode = 1;
} finally {
  await sql.end();
  // Ket noi cua seed (03_BACKEND_API/lib/db.mjs) giu tien trinh song; thoat chu dong.
  setTimeout(() => process.exit(process.exitCode || 0), 300);
}
