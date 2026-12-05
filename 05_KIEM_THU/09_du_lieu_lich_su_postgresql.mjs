import assert from 'node:assert/strict';
import fs from 'node:fs';
import postgres from 'postgres';
import { today, periodBounds, beforeProjectStart, PROJECT_START } from '../03_BACKEND_API/lib/auth.mjs';
import { bootstrapDemo, extendDemoHistory } from '../03_BACKEND_API/lib/seed.mjs';
import { signToken } from '../03_BACKEND_API/lib/auth.mjs';
import { all } from '../03_BACKEND_API/lib/db.mjs';
import api from '../03_BACKEND_API/api.mjs';

process.env.HRPAYROLL_JWT_SECRET = 'qa-disposable-local-only-signing-secret';
process.env.HRPAYROLL_ENVIRONMENT = 'demo'; // disposable database created by 07_csdl_postgresql_that.test.mjs
assert.equal(process.env.HRP_REAL_DB,'1');
assert.equal(new URL(process.env.SUPABASE_DATABASE_URL).hostname,'127.0.0.1');
assert.equal(new URL(process.env.SUPABASE_DATABASE_URL).pathname,'/hrp_qa_history');
const sql = postgres(process.env.SUPABASE_DATABASE_URL, { ssl:false,max:1 });
try {
  const asOf=today();
  const expected=[]; for(let y=2026;y<=Number(asOf.slice(0,4));y++)for(let m=1;m<=12;m++)if(!beforeProjectStart(y,m)&&periodBounds(y,m).end<asOf)expected.push(`${y}-${String(m).padStart(2,"0")}`);
  const seed = await bootstrapDemo({history:true,asOf});
  assert.equal(seed.employees,200);
  assert.equal(seed.accounts,15);
  assert.ok(seed.payslips>0 && seed.payslips<=200*expected.length);
  await assert.rejects(bootstrapDemo({history:true,asOf}),{status:409});
  const history = await sql`
    SELECT p.year,p.month, p.start::text, p."end"::text, count(s.id)::int AS payslips
    FROM hrp_periods p JOIN hrp_payslips s USING(year, month)
    WHERE p.status='locked' GROUP BY p.year,p.month,p.start,p."end" ORDER BY p.year,p.month`;
  assert.deepEqual(history.map(row=>`${row.year}-${String(row.month).padStart(2,"0")}`),expected);
  const diversity=await sql`
    WITH work AS (
      SELECT a.employee_id,p.month,count(*) FILTER (WHERE a.check_in IS NOT NULL AND a.check_out IS NOT NULL)::int AS presence,
        count(*) FILTER (WHERE a.work_day>0 AND a.status<>'leave')::int AS regular_days
      FROM hrp_attendance a JOIN hrp_employees e ON e.id=a.employee_id
      JOIN hrp_periods p ON a.work_date BETWEEN p.start AND p."end"
      WHERE e.block='production' AND p.status='locked'
      GROUP BY a.employee_id,p.month
    )
    SELECT month,min(presence)::int AS min_presence,max(presence)::int AS max_presence,
      count(DISTINCT regular_days)::int AS variants,count(*) FILTER (WHERE presence=28)::int AS with_28
    FROM work GROUP BY month ORDER BY month`;
  console.log('DEMO_ATTENDANCE '+JSON.stringify(diversity));
  assert.ok(diversity.some(row=>row.variants>=5),'production work days must differ by employee');
  assert.ok(diversity.some(row=>row.with_28>0),'a demo period has workers present on 28 dates including OT');
  const invalidOvertime=await sql`
    SELECT count(*)::int AS n FROM hrp_overtime o
    LEFT JOIN hrp_attendance a ON a.employee_id=o.employee_id AND a.work_date=o.work_date
    LEFT JOIN hrp_ot_assignments plan ON plan.id=o.assignment_id
    LEFT JOIN hrp_users supervisor ON supervisor.id=o.approved_by
    WHERE a.check_in IS NULL OR a.check_out IS NULL OR plan.id IS NULL
      OR plan.employee_id<>o.employee_id OR plan.work_date<>o.work_date
      OR plan.end_time<>a.check_out OR (plan.end_time::time-plan.start_time::time)<>o.minutes*interval '1 minute'
      OR supervisor.role NOT IN ('foreman','dept_head')
      OR (o.day_type='weekly_off' AND (a.work_day<>0 OR a.extra->>'rest_day_type' IS DISTINCT FROM 'weekly_off'))`;
  assert.equal(invalidOvertime[0].n,0,'OT must match physical punches, the approved plan and the correct role');
  const badContracts=await sql`SELECT count(*)::int AS n FROM hrp_contracts WHERE kind NOT IN ('indefinite','fixed_term','probation')`;
  assert.equal(badContracts[0].n,0);
  // dữ liệu dự án từ 01/07/2026: kỳ đầu là 7/2026, bắt đầu đúng 01/07; không có kỳ, công hay lương nào trước đó.
  assert.equal(history[0].start,PROJECT_START);
  assert.equal((await sql`SELECT count(*)::int AS n FROM hrp_attendance WHERE work_date < ${PROJECT_START}::date`)[0].n,0,'attendance before project start');
  assert.equal((await sql`SELECT count(*)::int AS n FROM hrp_periods WHERE start < ${PROJECT_START}::date`)[0].n,0,'period before project start');
  assert.ok(history.every((row,i)=>(i===0?row.start===PROJECT_START:row.start.endsWith('-26')) && row.end.endsWith('-25')),'periods run 26 -> 25, the first one starts at the project start');
  assert.equal(history.reduce((total,row)=>total+row.payslips,0),seed.payslips);
  assert.equal((await sql`SELECT count(*)::int AS n FROM hrp_periods WHERE status='open'`)[0].n,1);
  const coverage=await sql`SELECT p.year,p.month,p.status,(SELECT count(*)::int FROM hrp_attendance a WHERE a.work_date BETWEEN p.start AND p."end") attendance,(SELECT count(*)::int FROM hrp_assignments a WHERE a.work_date BETWEEN p.start AND p."end") assignments,(SELECT count(*)::int FROM hrp_leave l WHERE l.start_date BETWEEN p.start AND p."end") leaves,(SELECT count(*)::int FROM hrp_overtime o WHERE o.work_date BETWEEN p.start AND p."end") overtime,(SELECT count(*)::int FROM hrp_shift_changes c WHERE c.work_date BETWEEN p.start AND p."end") changes FROM hrp_periods p ORDER BY p.year,p.month`;
  console.log('MONTHLY_COVERAGE '+JSON.stringify(coverage));
  assert.ok(coverage.filter(p=>p.status==='locked').every(p=>p.attendance>0&&p.assignments>0&&p.leaves>0&&p.overtime>0&&p.changes>0),'Missing monthly module data');
  const missing=await sql`SELECT p.year,p.month,a.employee_id FROM hrp_periods p JOIN hrp_attendance a ON a.work_date BETWEEN p.start AND p."end" WHERE p.status='locked' AND a.work_day>0 AND NOT EXISTS (SELECT 1 FROM hrp_payroll_runs r JOIN hrp_payroll_items i ON i.run_id=r.id WHERE r.year=p.year AND r.month=p.month AND r.status='published' AND i.employee_id=a.employee_id)`;
  assert.equal(missing.length,0,'Paid attendance missing payroll item');
  assert.equal((await sql`SELECT count(*)::int AS n FROM hrp_payroll_items i JOIN hrp_payroll_runs r ON r.id=i.run_id LEFT JOIN hrp_payslips s ON s.payroll_item_id=i.id AND s.employee_id=i.employee_id AND s.run_id=i.run_id WHERE r.status='published' AND s.id IS NULL`)[0].n,0);
  const counts=async()=>JSON.stringify(await sql`SELECT (SELECT count(*) FROM hrp_attendance) a,(SELECT count(*) FROM hrp_assignments) b,(SELECT count(*) FROM hrp_payroll_items) c,(SELECT count(*) FROM hrp_payslips) d,(SELECT count(*) FROM hrp_users) e`);
  const before=await counts();process.env.HRPAYROLL_ALLOW_DEMO_BACKFILL='YES';await extendDemoHistory({asOf});await extendDemoHistory({asOf});assert.equal(await counts(),before,'Repeat seed changed counts');
  const invalid = await sql`SELECT count(*)::int AS total FROM hrp_payroll_items
    WHERE net <> gross-total_deduction OR jsonb_array_length(errors)<>0 OR NOT snapshot ? 'company_insurance'`;
  assert.equal(invalid[0].total,0);
  await assert.rejects(sql`UPDATE hrp_payroll_items SET net=0 WHERE id=(SELECT min(id) FROM hrp_payroll_items)`,{code:'P0001'});
  await assert.rejects(sql`DELETE FROM hrp_payslips WHERE id=(SELECT min(id) FROM hrp_payslips)`,{code:'P0001'});
  const users=await all('users');
  async function request(username,path,method='GET',body={},extraHeaders={}) {
    const user=users.find(u=>u.username===username);
    const response=await api(new Request('http://localhost/api'+path,{method,
      headers:{authorization:'Bearer '+signToken(user),...extraHeaders},
      body:method==='GET'?undefined:JSON.stringify(body)}));
    return {status:response.status,data:await response.json()};
  }
  const staff='nv010';
  assert.equal((await request(staff,'/payroll/runs')).status,403);
  assert.equal((await request('hr1','/payroll/runs')).status,403);
  assert.equal((await request(staff,'/payroll/pin','POST',{pin:'456786',password:'Demo@12345678'})).status,200);
  const found=await request(staff,'/payroll/my-payslips','GET',{}, {'x-payslip-pin':'456786'});
  assert.equal(found.status,200);
  assert.equal(found.data.length,expected.length);
  assert.ok(found.data.every(row=>row.code==='NV010'));
  const hr=await request('hr1','/attendance?period=2026-10&q=NV010&page_size=100');
  assert.ok(hr.data.items.some(row=>row.work_date.startsWith('2026-09')));
  assert.ok(hr.data.items.every(row=>row.work_date>='2026-09-26' && row.work_date<='2026-10-25' && row.locked));
  assert.equal((await request(staff,'/attendance?period=2026-10&q=NV011')).data.total,0);
  const accounting=await request('acc1','/payroll/runs');
  assert.equal(accounting.data.length,expected.length);
  const detail=await request('acc1',`/payroll/runs/${accounting.data[0].id}?q=NV010`);
  assert.equal(detail.data.total,1);
  assert.equal(detail.data.items[0].code,'NV010');

  // ----------------  checks ----------------
  const checks={};
  // no attendance for today or the future; the current period stays open.
  assert.equal((await sql`SELECT count(*)::int AS n FROM hrp_attendance WHERE work_date >= ${asOf}::date`)[0].n,0,'Future/today attendance generated');
  // monthly office salary over a fully worked calendar = contractual salary (no 26-day divisor).
  const fullOffice=await sql`SELECT i.code,i.work_pay::numeric AS work_pay,(i.snapshot->>'standard_days')::numeric AS std,(i.snapshot->>'base_salary')::numeric AS base,i.snapshot->>'standard_days_source' AS src
    FROM hrp_payroll_items i JOIN hrp_payroll_runs r ON r.id=i.run_id WHERE r.year=2026 AND r.month=10 AND i.code='NV010'`;
  assert.equal(fullOffice.length,1);assert.equal(fullOffice[0].src,'calendar_week');
  checks.nv010_oct={standard_days:Number(fullOffice[0].std),work_pay:Number(fullOffice[0].work_pay),base:Number(fullOffice[0].base)};
  assert.ok(Number(fullOffice[0].std)>=20&&Number(fullOffice[0].std)<=23,'Calendar standard days out of range');
  // every item carries a calendar insurance-month assessment.
  assert.equal((await sql`SELECT count(*)::int AS n FROM hrp_payroll_items WHERE NOT snapshot ? 'insurance_month'`)[0].n,0);
  const clean=await request('acc1','/reports/data-reconciliation?year=2026');
  assert.equal(clean.status,200);
  const balances=await sql`
    SELECT r.month,count(*)::int AS payroll_lines,
      count(*) FILTER (WHERE abs(i.gross-i.total_deduction-i.net)>1)::int AS net_mismatches,
      count(*) FILTER (WHERE i.tax<0 OR i.bhxh<0 OR i.bhyt<0 OR i.bhtn<0)::int AS invalid_withholdings,
      count(*) FILTER (WHERE s.id IS NULL)::int AS missing_payslips
    FROM hrp_payroll_items i JOIN hrp_payroll_runs r ON r.id=i.run_id
    LEFT JOIN hrp_payslips s ON s.payroll_item_id=i.id
    WHERE r.year=2026 AND r.status='published'
    GROUP BY r.month ORDER BY r.month`;
  assert.equal(balances.length,5);
  assert.ok(balances.every(r=>!r.net_mismatches&&!r.invalid_withholdings&&!r.missing_payslips),JSON.stringify(balances));
  fs.mkdirSync('qa-results',{recursive:true});
  fs.writeFileSync('qa-results/round4-demo-reconciliation.json',JSON.stringify({employees:seed.employees,asOf,balances,...clean.data},null,2));
  checks.clean_reconciliation={employees:seed.employees,published_lines:balances.reduce((n,r)=>n+r.payroll_lines,0),...clean.data.summary};
  // Simulate earlier data-loss defects on the disposable DB (superuser bypass of guards, test only):
  // kỳ 8 attendance rows missing, October payslips missing and one kỳ 8 payroll line missing.
  await sql.unsafe(`ALTER TABLE hrp_attendance DISABLE TRIGGER USER; ALTER TABLE hrp_payslips DISABLE TRIGGER USER; ALTER TABLE hrp_payroll_items DISABLE TRIGGER USER; ALTER TABLE hrp_assignments DISABLE TRIGGER USER; ALTER TABLE hrp_overtime DISABLE TRIGGER USER; ALTER TABLE hrp_shift_changes DISABLE TRIGGER USER`);
  const jan=periodBounds(2026,8); // kỳ 8/2026: dữ liệu dự án bắt đầu 01/07/2026
  const lostEmp=(await sql`SELECT id FROM hrp_employees WHERE code='SX050'`)[0].id;
  await sql`DELETE FROM hrp_attendance WHERE work_date BETWEEN ${jan.start}::date AND ${jan.end}::date AND employee_id IN (SELECT id FROM hrp_employees WHERE code IN ('NV020','SX030'))`;
  const octSlips=(await sql`DELETE FROM hrp_payslips WHERE year=2026 AND month=10 RETURNING id`).length;
  const janRun=(await sql`SELECT id FROM hrp_payroll_runs WHERE year=2026 AND month=8 AND COALESCE(extra->>'run_kind','regular')='regular' AND status='published'`)[0].id;
  await sql`DELETE FROM hrp_payslips WHERE run_id=${janRun} AND employee_id=${lostEmp}`;
  await sql`DELETE FROM hrp_payroll_items WHERE run_id=${janRun} AND employee_id=${lostEmp}`;
  // also lose kỳ 8 rosters, approved OT and shift changes.
  const lostAsg=(await sql`DELETE FROM hrp_assignments WHERE work_date BETWEEN ${jan.start}::date AND ${jan.end}::date AND employee_id IN (SELECT id FROM hrp_employees WHERE code IN ('SX030','SX031')) RETURNING id`).length;
  const lostOT=(await sql`DELETE FROM hrp_overtime WHERE work_date BETWEEN ${jan.start}::date AND ${jan.end}::date AND status='approved' RETURNING id`).length;
  const lostSC=(await sql`DELETE FROM hrp_shift_changes WHERE work_date BETWEEN ${jan.start}::date AND ${jan.end}::date RETURNING id`).length;
  checks.lost={assignments:lostAsg,overtime:lostOT,shift_changes:lostSC};
  await sql.unsafe(`ALTER TABLE hrp_attendance ENABLE TRIGGER USER; ALTER TABLE hrp_payslips ENABLE TRIGGER USER; ALTER TABLE hrp_payroll_items ENABLE TRIGGER USER; ALTER TABLE hrp_assignments ENABLE TRIGGER USER; ALTER TABLE hrp_overtime ENABLE TRIGGER USER; ALTER TABLE hrp_shift_changes ENABLE TRIGGER USER`);
  const janItemsBefore=JSON.stringify(await sql`SELECT id,employee_id,gross,net FROM hrp_payroll_items WHERE run_id=${janRun} ORDER BY id`);
  const repair=await extendDemoHistory({asOf});
  checks.repair={lockedGaps:repair.lockedGaps,needsReview:repair.needsReview,octSlipsDeleted:octSlips};
  assert.ok(repair.lockedGaps.some(g=>g.year===2026&&g.month===8&&g.kind==='attendance_backfill'&&g.applied>0),'kỳ 8 locked attendance gap not repaired');
  for(const [kind,lost] of [['assignment_backfill',lostAsg],['overtime_backfill',lostOT],['shift_change_backfill',lostSC]])if(lost)assert.equal(repair.lockedGaps.find(g=>g.month===8&&g.kind===kind)?.applied,lost,kind+' not restored exactly');
  assert.ok(lostAsg>0&&lostOT>0&&lostSC>0,'fixture must remove each module');
  // bảng lương bổ sung đã gỡ. Dòng thiếu trong bảng đã phát hành KHÔNG được tự sửa: chỉ báo để đối soát thủ công.
  assert.ok(repair.needsReview.some(x=>x.year===2026&&x.month===8&&x.employees.includes('SX050')),'Missing kỳ 8 payroll line not reported');
  assert.equal((await sql`SELECT count(*)::int AS n FROM hrp_payroll_runs WHERE extra->>'run_kind'='supplement'`)[0].n,0,'supplementary run created');
  assert.equal((await sql`SELECT count(*)::int AS n FROM hrp_payslips WHERE year=2026 AND month=10`)[0].n,octSlips,'October payslips not restored');
  assert.equal(JSON.stringify(await sql`SELECT id,employee_id,gross,net FROM hrp_payroll_items WHERE run_id=${janRun} ORDER BY id`),janItemsBefore,'Published kỳ 8 run was modified');
  const adj=await sql`SELECT status,applied_at IS NOT NULL AS applied FROM hrp_period_adjustments`;assert.ok(adj.length>=1&&adj.every(a=>a.status==='applied'&&a.applied));
  assert.ok((await sql`SELECT count(*)::int AS n FROM hrp_audit WHERE action='period.adjustment.apply'`)[0].n>=1);
  const missingAfter=await sql`SELECT count(*)::int AS n FROM hrp_periods p JOIN hrp_attendance a ON a.work_date BETWEEN p.start AND p."end" WHERE p.status='locked' AND a.work_day>0 AND NOT EXISTS (SELECT 1 FROM hrp_payroll_runs r JOIN hrp_payroll_items i ON i.run_id=r.id WHERE r.year=p.year AND r.month=p.month AND r.status='published' AND i.employee_id=a.employee_id)`;
  const sx050Days=(await sql`SELECT count(*)::int AS n FROM hrp_attendance WHERE employee_id=${lostEmp} AND work_day>0 AND work_date BETWEEN ${jan.start}::date AND ${jan.end}::date`)[0].n;
  assert.equal(missingAfter[0].n,sx050Days,'only the deliberately removed published line is still missing (reported, not auto-fixed)');
  const afterRepair=await counts();await extendDemoHistory({asOf});assert.equal(await counts(),afterRepair,'Repair is not idempotent');
  // Locked period: direct SQL insert without an approved adjustment is still refused.
  await assert.rejects(sql`INSERT INTO hrp_attendance(employee_id,work_date,locked,extra) VALUES (${lostEmp},${jan.start}::date,true,'{}'::jsonb)`,{code:'P0001'});
  // API flow: HR request -> self-approval refused -> director approves -> applied once.
  const sat=(await sql`SELECT d::date::text AS d FROM generate_series('2026-10-03'::date,'2026-10-25'::date,'1 day') d WHERE extract(dow FROM d)=6 LIMIT 1`)[0].d;
  const octPeriod=(await sql`SELECT id FROM hrp_periods WHERE year=2026 AND month=10`)[0].id;
  const reqBad=await request('hr1',`/attendance/periods/${octPeriod}/adjustments`,'POST',{reason:'x',rows:[]});assert.equal(reqBad.status,422);
  const req=await request('hr1',`/attendance/periods/${octPeriod}/adjustments`,'POST',{reason:'Bổ sung công làm thứ Bảy theo biên bản',evidence_ref:'BB-QA-01',rows:[{employee_code:'NV010',work_date:sat,shift:'HC',check_in:'08:00',check_out:'17:30'}]});
  assert.equal(req.status,200,JSON.stringify(req.data));
  assert.equal((await request('hr1',`/attendance/adjustments/${req.data.id}/decision`,'POST',{approve:true})).status,403);
  assert.equal((await request('acc1',`/attendance/adjustments/${req.data.id}/decision`,'POST',{approve:true})).status,403);
  const dec=await request('ceo1',`/attendance/adjustments/${req.data.id}/decision`,'POST',{approve:true});assert.equal(dec.status,200,JSON.stringify(dec.data));assert.equal(dec.data.inserted,1);
  assert.equal((await request('ceo1',`/attendance/adjustments/${req.data.id}/decision`,'POST',{approve:true})).status,409);
  assert.equal((await sql`SELECT count(*)::int AS n FROM hrp_attendance WHERE work_date=${sat}::date AND employee_id=(SELECT id FROM hrp_employees WHERE code='NV010') AND locked`)[0].n,1);
  // period opening is idempotent and does not create attendance.
  const attBefore=(await sql`SELECT count(*)::int AS n FROM hrp_attendance`)[0].n;
  const open1=await request('hr1','/attendance/periods/open','POST',{});const open2=await request('hr1','/attendance/periods/open','POST',{});
  assert.equal(open1.status,200);assert.equal(open2.data.created.length,0);assert.equal((await sql`SELECT count(*)::int AS n FROM hrp_attendance`)[0].n,attBefore);
  assert.equal((await request('acc1','/attendance/periods/open','POST',{})).status,403);
  // dashboard figures for October equal the database totals of the published runs.
  const dash=await request('acc1','/reports/overview?year=2026&month=10');assert.equal(dash.status,200);
  const dbOct=(await sql`SELECT sum(i.gross)::numeric g,sum(i.tax)::numeric t,sum(i.net)::numeric n FROM hrp_payroll_items i JOIN hrp_payroll_runs r ON r.id=i.run_id WHERE r.year=2026 AND r.month=10 AND r.status IN ('approved','published')`)[0];
  assert.equal(dash.data.payroll_period.gross,Number(dbOct.g));assert.equal(dash.data.payroll_period.tax,Number(dbOct.t));assert.equal(dash.data.payroll_period.net,Number(dbOct.n));
  const head=await request('head1','/reports/overview?year=2026&month=10');assert.equal(head.status,200);assert.equal(head.data.payroll_period,undefined);
  assert.ok(head.data.total_employees<dash.data.total_employees);
  checks.dashboard_oct={gross:dash.data.payroll_period.gross,employees:dash.data.payroll_period.employees};
  // full-year reconciliation report (expected vs actual by month, module and employee).
  const rec=await request('acc1','/reports/data-reconciliation?year=2026');assert.equal(rec.status,200);
  fs.mkdirSync('qa-results',{recursive:true});fs.writeFileSync('qa-results/data-reconciliation.json',JSON.stringify(rec.data,null,2));
  checks.reconciliation=rec.data.summary;
  assert.equal(rec.data.months.length,6,'kỳ 7–12/2026: dữ liệu dự án bắt đầu 01/07/2026');assert.equal(rec.data.months[0].period.start,PROJECT_START);
  // Exactly the simulated loss in the published kỳ 8 run is detected; nothing else.
  assert.deepEqual(rec.data.exceptions.map(x=>[x.month,x.employee_code,x.issue]),[['2026-08','SX050','missing_payroll_line']],'Unexplained reconciliation exceptions: '+JSON.stringify(rec.data.summary.by_issue));
  assert.equal((await request('head1','/reports/data-reconciliation?year=2026')).status,403);
  console.log('HISTORY_CHECKS '+JSON.stringify(checks));
  console.log('DEMO_HISTORY '+JSON.stringify({...seed,history}));
} finally {
  await sql.end();
}
