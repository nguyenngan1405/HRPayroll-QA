// migration rehearsal on a COPY of an old-schema database (disposable PostgreSQL only).
// 1) Old schema (tham_chieu/csdl_cu_install.sql) + old data incl. accounts, password and PIN hashes, locked period,
//    published payroll, policies expiring 31/12/2026.  2) Full backup by database copy (TEMPLATE).
// 3) Failed migration must leave no trace.  4) Real migration (010, 011, 012): every old row, hash and count unchanged;
//    RLS and triggers in place; old password and PIN still work through the API. health 503/200, bug 23505 reproduced
//    with the previous install script and fixed (install twice on a copy holding a historical supplementary run), new database twice.
//    5) Rollback by restoring the copy.
// Run only through 07_csdl_postgresql_that.test.mjs (it provides an EMPTY database and an admin URL).
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.env.SUPABASE_DATABASE_URL, admin = process.env.HRP_ADMIN_DATABASE_URL;
if (!process.env.HRP_REAL_DB || !url || !admin || !/hrp_qa_migration$/.test(new URL(url).pathname)) throw new Error('Run via 07_csdl_postgresql_that.test.mjs');
process.env.HRPAYROLL_JWT_SECRET ||= 'qa-disposable-migration-secret-0123456789';
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const { hashPassword } = await import('../03_BACKEND_API/lib/auth.mjs');
const results = []; const check = (id, title, ok, detail = '') => { results.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} | ${id} | ${title}${detail ? ' | ' + detail : ''}`); };
const sql = postgres(url, { max: 1, onnotice: () => {} }), adm = postgres(admin, { max: 1, onnotice: () => {} });
const dbName = new URL(url).pathname.slice(1);
const oldTables = async c => (await c`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'hrp_%' AND tablename <> 'hrp_period_adjustments' ORDER BY 1`).map(r => r.tablename);
// Content fingerprint per table (all columns except the trigger-maintained updated_at).
async function fingerprint(c) {
  const out = {};
  for (const t of await oldTables(c)) {
    const cols = (await c`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=${t} AND column_name<>'updated_at' ORDER BY ordinal_position`).map(r => `"${r.column_name}"`).join(',');
    const [r] = await c.unsafe(`SELECT count(*)::int n, coalesce(md5(string_agg(md5(row(${cols})::text), ',' ORDER BY md5(row(${cols})::text))), '') h FROM public.${t}`);
    out[t] = `${r.n}:${r.h}`;
  }
  return out;
}
try {
  // 1) Old-schema database with representative data.
  await sql.unsafe(read('05_KIEM_THU/tham_chieu/csdl_cu_install.sql'));
  await sql.unsafe(read('05_KIEM_THU/tham_chieu/csdl_cu_chi_muc_mot_bang_luong_moi_ky.sql'));
  const pw = hashPassword('OldPassword@2024'), pin = hashPassword('246810');
  await sql.unsafe(`
    INSERT INTO hrp_departments(name,block) VALUES ('Phòng Kế toán','office'),('Phân xưởng 1','production');
    INSERT INTO hrp_employees(code,full_name,department_id,department,block,status,hired_on,work_type,base_salary,insurance_salary,dependents)
      SELECT 'OLD'||lpad(g::text,3,'0'),'Nhân viên cũ '||g, CASE WHEN g%2=0 THEN 1 ELSE 2 END, CASE WHEN g%2=0 THEN 'Phòng Kế toán' ELSE 'Phân xưởng 1' END,
             CASE WHEN g%2=0 THEN 'office' ELSE 'production' END,'active','2022-01-01','full_time',12000000,12000000,g%3 FROM generate_series(1,20) g;
    INSERT INTO hrp_contracts(employee_id,contract_no,kind,start_date,status,salary,extra) SELECT id,'OLD-'||code,'indefinite','2022-01-01','active',12000000,'{"pay_unit":"month","minimum_wage_region":1}' FROM hrp_employees;
    INSERT INTO hrp_periods(year,month,start,"end",status,confirmed_departments) VALUES (2026,10,'2026-09-26','2026-10-25','open','[1,2]'),(2026,11,'2026-10-26','2026-11-25','open','[]');
    INSERT INTO hrp_attendance(employee_id,work_date,shift,check_in,check_out,worked_hours,work_day,deduction_day,status,locked)
      SELECT e.id,d::date,'HC','08:00','17:30',8,1,0,'present',true FROM hrp_employees e, generate_series('2026-09-28'::date,'2026-10-23'::date,'1 day') d WHERE extract(isodow FROM d)<6;
    UPDATE hrp_periods SET status='locked',locked_at=now() WHERE year=2026 AND month=10;
    INSERT INTO hrp_policies(kind,version,effective_from,is_verified,extra) VALUES
      ('config',1,'2026-01-01',false,'{"standard_days":26}'),
      ('tax',2,'2026-07-01',false,'{"effective_to":"2026-12-31","brackets":[[10000000,5],[30000000,10],[60000000,20],[100000000,30],[null,35]],"personal_deduction":15500000,"dependent_deduction":6200000,"instrument":"253/2026/NĐ-CP","source_url":"https://vanban.chinhphu.vn"}'),
      ('insurance',2,'2026-07-01',false,'{"effective_to":"2026-12-31","emp_bhxh":8,"emp_bhyt":1.5,"emp_bhtn":1,"co_bhxh":17,"co_bhyt":3,"co_bhtn":1,"co_tnld":0.5,"reference_salary":2530000,"salary_cap":50600000}');
    INSERT INTO hrp_payroll_runs(year,month,status,demo_estimate,extra) VALUES (2026,10,'calculated',true,'{}');
    INSERT INTO hrp_payroll_items(run_id,employee_id,code,name,department,work_days,ot_hours,work_pay,ot_pay,allowance,bonus,gross,bhxh,bhyt,bhtn,tax,other_deduction,total_deduction,net,snapshot,errors)
      SELECT 1,id,code,full_name,department,20,0,9230769,0,0,0,9230769,960000,180000,120000,0,0,1260000,7970769,'{"standard_days":26}','[]' FROM hrp_employees;
    INSERT INTO hrp_payslips(payroll_item_id,employee_id,run_id,year,month) SELECT id,employee_id,1,2026,10 FROM hrp_payroll_items;
    UPDATE hrp_payroll_runs SET status='published' WHERE id=1;
    INSERT INTO hrp_audit(user_id,action,target,at,extra) VALUES (NULL,'legacy.history','seed',now(),'{}');`);
  await sql`INSERT INTO hrp_users(username,full_name,role,employee_id,password_hash,payslip_pin_hash,is_active,is_locked,extra)
    SELECT 'old'||lpad(id::text,2,'0'),full_name,CASE WHEN id=1 THEN 'accountant' ELSE 'office_staff' END,id,${pw},${pin},true,false,'{}'::jsonb FROM hrp_employees WHERE id<=5`;
  const before = await fingerprint(sql);
  const users0 = JSON.stringify(await sql`SELECT id,username,password_hash,payslip_pin_hash pin FROM hrp_users ORDER BY id`);
  check('M01', 'Old-schema database created with accounts, hashes, locked period, published payroll', Object.keys(before).length === 25 && before.hrp_users.startsWith('5:'), `tables=${Object.keys(before).length} (24 business + schema_migrations)`);
  // 2) Backup = full physical copy of the database (pg_dump is not shipped with the embedded server).
  await sql.end();
  await adm.unsafe(`CREATE DATABASE hrp_qa_migration_backup TEMPLATE ${dbName}`);
  const sql2 = postgres(url, { max: 1, onnotice: () => {} });
  const oldVersions = (await sql2`SELECT version FROM hrp_schema_migrations`).map(r => r.version);
  // /api/health on the old-schema database (after the backup copy: the API keeps pooled connections open) (reachable, but new schema parts missing) must report NOT ready (HTTP 503).
  const { default: api } = await import('../03_BACKEND_API/api.mjs');
  const call = async (p, init = {}) => { const r = await api(new Request('http://qa.local/api' + p, init)); return { status: r.status, data: await r.json().catch(() => ({})) }; };
  const h0 = await call('/health');
  check('M11', 'Health on an old-schema database: HTTP 503, schema_ready=false, missing migrations listed', h0.status === 503 && h0.data.schema_ready === false
    && h0.data.missing.includes('migration:004-locked-backfill-modules') && h0.data.missing.includes('component:adjustments'), `status=${h0.status} missing=${(h0.data.missing||[]).length}`);
  // 3) A failing migration leaves nothing behind.
  const m010 = read('02_CO_SO_DU_LIEU/schema/010_period_adjustments.sql');
  await assert.rejects(sql2.unsafe(m010.replace(/COMMIT;\s*$/, 'SELECT 1/0;\nCOMMIT;')));
  await sql2.unsafe('ROLLBACK'); // what psql/Supabase do when a script fails inside BEGIN
  const ghost = (await sql2`SELECT to_regclass('public.hrp_period_adjustments') t`)[0].t;
  check('M02', 'Failed migration is rolled back completely (no table, no version, data identical)', ghost === null && JSON.stringify(await fingerprint(sql2)) === JSON.stringify(before)
    && !(await sql2`SELECT 1 FROM hrp_schema_migrations WHERE version='003-period-adjustments'`).length);
  // 4) Real migration: the shipped install.sql (idempotent: includes 010 and 011) on top of the old schema.
  await sql2.unsafe(read('02_CO_SO_DU_LIEU/install.sql'));
  const after = await fingerprint(sql2);
  // hrp_schema_migrations legitimately GAINS the new version rows; every old version row must still be there unchanged.
  const changed = Object.keys(before).filter(t => t !== 'hrp_schema_migrations' && before[t] !== after[t]);
  const versionsKept = (await sql2`SELECT count(*)::int n FROM hrp_schema_migrations WHERE version = ANY(${oldVersions})`)[0].n === oldVersions.length;
  check('M03', 'Every business table keeps identical rows; old schema versions kept, only new versions added', changed.length === 0 && versionsKept,
    changed.join(',') || `24 business tables identical; versions kept ${oldVersions.length}`);
  check('M04', 'Accounts, password hashes and PIN hashes unchanged', JSON.stringify(await sql2`SELECT id,username,password_hash,payslip_pin_hash pin FROM hrp_users ORDER BY id`) === users0);
  const rls = await sql2`SELECT count(*)::int n FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'hrp_%' AND tablename<>'hrp_schema_migrations' AND NOT rowsecurity`;
  const trg = await sql2`SELECT count(DISTINCT tgname)::int n FROM pg_trigger WHERE tgname IN ('trg_hrp_guard_period','trg_hrp_immutable_audit','trg_hrp_protect_run','trg_hrp_protect_payroll_item','trg_hrp_protect_payslip','trg_hrp_protect_adjustment')`;
  const versions = (await sql2`SELECT version FROM hrp_schema_migrations ORDER BY 1`).map(r => r.version);
  check('M05', 'RLS on all tables, guard triggers present, schema versions recorded', rls[0].n === 0 && trg[0].n === 6 && versions.includes('003-period-adjustments') && versions.includes('004-locked-backfill-modules'), `versions=${versions.join(',')}`);
  await assert.rejects(sql2`UPDATE hrp_attendance SET check_in='07:00' WHERE id=1`);
  await assert.rejects(sql2`UPDATE hrp_payroll_items SET net=0 WHERE id=1`);
  check('M06', 'Locked attendance and published payroll still protected after migration', true);
  await sql2.unsafe(read('02_CO_SO_DU_LIEU/install.sql'));
  check('M07', 'Migration re-run is a no-op for data', JSON.stringify(await fingerprint(sql2)) === JSON.stringify(after));
  // Old credentials work through the current API on the migrated database.
  const login = await call('/auth/login', { method: 'POST', body: JSON.stringify({ username: 'old02', password: 'OldPassword@2024' }) });
  const slips = await call('/payroll/my-payslips', { headers: { authorization: 'Bearer ' + login.data.access_token, 'x-payslip-pin': '246810' } });
  check('M08', 'Old password and PIN accepted after upgrade; previously published payslip still visible', login.status === 200 && slips.status === 200 && slips.data.length === 1 && slips.data[0].code === 'OLD002', `login=${login.status} slips=${slips.status}/${slips.data.length}`);
  const fp = JSON.stringify(await fingerprint(sql2));
  // Optional policy migration (open-ended): changes only extra of the two latest policies.
  await sql2.unsafe(read('02_CO_SO_DU_LIEU/migrations/20261202_policy_open_ended.sql'));
  const pol = await sql2`SELECT kind, extra ? 'effective_to' has_to, is_verified FROM hrp_policies WHERE kind IN ('tax','insurance') ORDER BY kind`;
  check('M09', 'Optional policy migration opens the latest tax/insurance versions, keeps is_verified=false', pol.every(p => !p.has_to && p.is_verified === false));
  const h1 = await call('/health');
  check('M12', 'Health after migration: 200, schema_ready=true, schema_version 006-production-team', h1.status === 200 && h1.data.schema_ready === true && h1.data.schema_version === '006-production-team' && h1.data.missing.length === 0, JSON.stringify(h1.data.missing));
  //  bug reproduction: a database installed with the previous script that holds a HISTORICAL supplementary run next to the published main run.
  await sql2.unsafe(`INSERT INTO hrp_payroll_runs(year,month,status,demo_estimate,extra) VALUES (2026,10,'calculated',true,'{"run_kind":"supplement","parent_run_id":1}');`);
  const suppId = (await sql2`SELECT id FROM hrp_payroll_runs WHERE extra->>'run_kind'='supplement'`)[0].id;
  await sql2`INSERT INTO hrp_payroll_items(run_id,employee_id,code,name,department,work_days,ot_hours,work_pay,ot_pay,allowance,bonus,gross,bhxh,bhyt,bhtn,tax,other_deduction,total_deduction,net,snapshot,errors)
    SELECT ${suppId},id,code,full_name,department,1,0,461538,0,0,0,461538,0,0,0,0,0,0,461538,'{"standard_days":26}','[]' FROM hrp_employees WHERE code='OLD002'`;
  await sql2`INSERT INTO hrp_payslips(payroll_item_id,employee_id,run_id,year,month) SELECT id,employee_id,${suppId},2026,10 FROM hrp_payroll_items WHERE run_id=${suppId}`;
  await sql2`UPDATE hrp_payroll_runs SET status='published' WHERE id=${suppId}`;
  const withSupp = JSON.stringify(await fingerprint(sql2));
  let oldErr = null;
  try { await sql2.unsafe(read('05_KIEM_THU/tham_chieu/csdl_truoc_chi_muc_bang_chinh_install.sql')); } catch (e) { oldErr = e; await sql2.unsafe('ROLLBACK').catch(() => {}); }
  check('M13', 'Reported bug reproduced: re-running the previous install.sql fails with 23505 on a DB with a historical supplementary run, data unchanged',
    oldErr?.code === '23505' && JSON.stringify(await fingerprint(sql2)) === withSupp, `code=${oldErr?.code}`);
  await sql2.unsafe(read('02_CO_SO_DU_LIEU/install.sql'));
  const run1 = JSON.stringify(await fingerprint(sql2));
  await sql2.unsafe(read('02_CO_SO_DU_LIEU/install.sql'));
  const run2 = JSON.stringify(await fingerprint(sql2));
  const users2 = JSON.stringify(await sql2`SELECT id,username,password_hash,payslip_pin_hash pin FROM hrp_users ORDER BY id`);
  const strip = j => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(j)).filter(([t]) => t !== 'hrp_schema_migrations')));
  check('M14', 'Current install.sql runs TWICE on that copy: accounts, password/PIN hashes, locked periods, payroll runs, items and payslips identical',
    strip(run1) === strip(withSupp) && run1 === run2 && users2 === users0, 'business tables identical before/after both runs');
  const login2 = await call('/auth/login', { method: 'POST', body: JSON.stringify({ username: 'old02', password: 'OldPassword@2024' }) });
  const slips2 = await call('/payroll/my-payslips', { headers: { authorization: 'Bearer ' + login2.data.access_token, 'x-payslip-pin': '246810' } });
  const h2 = await call('/health');
  check('M15', 'After upgrade: login + PIN work, main and historical supplementary payslips visible, health ready',
    login2.status === 200 && slips2.status === 200 && slips2.data.length === 2 && h2.status === 200, `slips=${slips2.data.length} health=${h2.status}`);
  await sql2.end();
  // New database: install.sql twice on an EMPTY database, then health is ready.
  await adm.unsafe('DROP DATABASE IF EXISTS hrp_qa_migration_fresh WITH (FORCE)'); await adm.unsafe('CREATE DATABASE hrp_qa_migration_fresh');
  const freshUrl = new URL(url); freshUrl.pathname = '/hrp_qa_migration_fresh';
  const sqlF = postgres(freshUrl.href, { max: 1, onnotice: () => {} });
  await sqlF.unsafe(read('02_CO_SO_DU_LIEU/install.sql')); const f1 = JSON.stringify(await fingerprint(sqlF));
  await sqlF.unsafe(read('02_CO_SO_DU_LIEU/install.sql')); const f2 = JSON.stringify(await fingerprint(sqlF));
  const fv = (await sqlF`SELECT version FROM hrp_schema_migrations ORDER BY 1`).map(r => r.version);
  const idx = (await sqlF`SELECT to_regclass('public.ux_hrp_payroll_runs_active_period') o, to_regclass('public.ux_hrp_payroll_runs_active_regular_period') n`)[0];
  check('M16', 'New database: install.sql runs twice without error, all migration ids incl. 005-regular-run-index, only the regular-run index exists',
    f1 === f2 && fv.includes('005-regular-run-index') && idx.o === null && idx.n !== null, fv.join(','));
  await sqlF.end(); await adm.unsafe('DROP DATABASE IF EXISTS hrp_qa_migration_fresh WITH (FORCE)');
  // 5) Rollback: restore the pre-migration copy and compare with the original fingerprint.
  await adm.unsafe(`DROP DATABASE ${dbName} WITH (FORCE)`);
  await adm.unsafe(`CREATE DATABASE ${dbName} TEMPLATE hrp_qa_migration_backup`);
  const sql3 = postgres(url, { max: 1, onnotice: () => {} });
  const restored = await fingerprint(sql3);
  const noNewTables = (await sql3`SELECT to_regclass('public.hrp_period_adjustments') t`)[0].t === null;
  check('M10', 'Rollback by restoring the backup returns the exact old-schema database', JSON.stringify(restored) === JSON.stringify(before) && noNewTables);
  await sql3.end(); void fp;
} catch (e) { check('M00', 'Migration rehearsal aborted', false, e?.message); }
finally { await adm.unsafe('DROP DATABASE IF EXISTS hrp_qa_migration_backup WITH (FORCE)').catch(() => {}); await adm.end().catch(() => {}); }
console.log('MIGRATION ' + JSON.stringify({ total: results.length, passed: results.filter(r => r.ok).length }));
process.exit(results.length && results.every(r => r.ok) ? 0 : 1);
