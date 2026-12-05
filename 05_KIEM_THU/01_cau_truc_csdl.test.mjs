import assert from 'node:assert/strict';
import fs from 'node:fs';
import {TABLES} from '../03_BACKEND_API/lib/schema.mjs';
import {buildInstallSql,schemaFiles} from '../06_CONG_CU/gop_schema_sql.mjs';
const sql=fs.readFileSync('02_CO_SO_DU_LIEU/install.sql','utf8');
// install.sql phai trung khop voi schema/*.sql (neu sua schema ma quen chay: npm run db:bundle)
assert.equal(sql.replace(/\r\n/g,'\n'),buildInstallSql(),'install.sql cu: chay npm run db:bundle');
assert.deepEqual(schemaFiles(),['001_core.sql','002_organization.sql','003_scheduling.sql','004_attendance.sql','005_payroll.sql','006_system.sql','007_foreign_keys.sql','008_triggers.sql','009_published_payroll.sql','010_period_adjustments.sql','011_locked_backfill_modules.sql','012_payroll_regular_run_index.sql','013_production_team.sql']);
assert.equal(Object.keys(TABLES).length,25);
for(const [kind,columns] of Object.entries(TABLES)){
 const table='hrp_'+kind;
 assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.'+table+' ('),table+' creation missing');
 assert.ok(sql.includes('ALTER TABLE public.'+table+' ENABLE ROW LEVEL SECURITY;'),table+' RLS missing');
 for(const col of Object.keys(columns)) assert.ok(sql.includes('"'+col+'" '+columns[col]), `${table}.${col} missing`);
}
assert.ok(sql.includes('hrp_reject_mutation_in_locked_period'));
assert.ok(sql.includes('hrp_reject_audit_mutation'));
assert.ok(sql.includes("001-relational-core"));
assert.ok(sql.includes("003-period-adjustments"));
assert.ok(sql.includes("004-locked-backfill-modules"));
assert.ok(sql.includes("005-regular-run-index"));
// the old "one run per period" index must never be (re)created, only dropped.
assert.ok(!/CREATE UNIQUE INDEX[^;]*ux_hrp_payroll_runs_active_period\b/.test(sql), "old one-run-per-period index recreated");
assert.ok(sql.includes('ux_hrp_payroll_runs_active_regular_period'));
assert.equal((sql.match(/CREATE TABLE IF NOT EXISTS public\.hrp_(?!schema_migrations)/g)||[]).length,25);
console.log('PASS SQL structural checks (13 schema files = install.sql; 25 tables, columns, RLS, DB guard triggers)');
