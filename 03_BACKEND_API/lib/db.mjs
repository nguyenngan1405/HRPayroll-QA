// HRPayroll: relational PostgreSQL adapter for Supabase transaction pooler.
// Every entity is stored in its OWN typed table (public.hrp_*), with SQL FKs / unique keys.
// `extra` retains non-core UI fields while migration to fully typed schema proceeds.
// No database secret may be exposed to the browser or VITE_* variables.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
import { AsyncLocalStorage } from 'node:async_hooks';
import { TABLES } from './schema.mjs';

let client;
const transactionContext = new AsyncLocalStorage();
function connect() {
  const transaction = transactionContext.getStore();
  if (transaction) return transaction;
  if (!client) {
    const url = process.env.SUPABASE_DATABASE_URL;
    if (!url) throw new Error('SUPABASE_DATABASE_URL is not configured in Netlify Functions');
    // SSL is mandatory, except for a disposable local test database (HRPAYROLL_DB_SSL=disable AND host localhost/127.0.0.1).
    let host='';try{host=new URL(url).hostname}catch{}
    const localNoSsl=process.env.HRPAYROLL_DB_SSL==='disable'&&['localhost','127.0.0.1','::1'].includes(host);
    const postgres = require('postgres');
    client = postgres(url, {
      ssl: localNoSsl ? false : 'require', prepare: false, max: Math.max(1, Math.min(10, Number(process.env.HRPAYROLL_DB_POOL_MAX) || 2)), idle_timeout: 20, connect_timeout: 10,
      onnotice: () => {},
    });
  }
  return client;
}
function info(kind) {
  const fields = TABLES[kind];
  if (!fields) throw new Error(`Unsupported relational entity: ${kind}`);
  return {fields, table: `public.hrp_${kind}`};
}
const ident = x => '"'+x.replaceAll('"','""')+'"';
const tbl = kind => `public.${ident('hrp_'+kind)}`;
const isJson = t => t === 'JSONB';
const isNum = t => /^(BIGINT|INTEGER|NUMERIC)/.test(t);
const fieldCast = type => isJson(type) ? '::text::jsonb' : '';
function toDb(field, type, value) {
  if (value === undefined || value === null) return null;
  if (isJson(type)) return JSON.stringify(value);
  if (type === 'DATE' && value instanceof Date) return value.toISOString().slice(0,10);
  if (type === 'TIMESTAMPTZ' && value instanceof Date) return value.toISOString();
  return value;
}
// Older rows may contain JSON serialized into a JSON string. Decode object/array
// values once on read; do not silently invent missing configuration or rewrite records.
function decodeLegacyJson(value) {
  if (typeof value === 'string' && /^[\s]*[\[{]/.test(value)) {
    try { return JSON.parse(value); } catch { return value; }
  }
  return value;
}
function fromDb(row, fields) {
  if (!row) return null;
  const decoded = decodeLegacyJson(row.extra);
  const extra = decoded && typeof decoded === 'object' && !Array.isArray(decoded) ? decoded : {};
  const out={...extra};
  for (const k of Object.keys(fields)) {
    const value = isJson(fields[k]) ? decodeLegacyJson(row[k]) : row[k];
    out[k] = value instanceof Date ?
      (fields[k] === 'DATE' ? value.toISOString().slice(0,10) : value.toISOString()) :
      (value !== null && value !== undefined && isNum(fields[k]) ? Number(value) : value);
  }
  out.id = Number(row.id);
  // Preserve legacy semantics for timestamps without echoing redundant system fields.
  if (out.created_at == null && row.created_at) out.created_at = row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at;
  return out;
}
function extras(payload, fields) {
  const obj={};
  for (const [key,value] of Object.entries(payload||{})) {
    if (key!=='id' && key!=='extra' && key!=='created_at' && key!=='updated_at' && !(key in fields) && value!==undefined) obj[key]=value;
  }
  return obj;
}
function prepareRow(fields, payload, preserveId) {
  const record = {};
  if (preserveId && payload.id != null) record.id = Number(payload.id);
  for (const key of Object.keys(fields)) if (Object.hasOwn(payload,key) && payload[key]!==undefined)
    record[key] = toDb(key,fields[key],payload[key]);
  record.extra = JSON.stringify(extras(payload, fields));
  return record;
}
function buildInsert(kind, values, preserveId=false) {
  const {fields}=info(kind);
  const prepared=values.map(r=>prepareRow(fields,r,preserveId));
  const keys=['extra',...(preserveId?['id']:[]),...Object.keys(fields).filter(k=>prepared.some(x=>Object.hasOwn(x,k)))];
  const args=[];
  let i=0;
  const tuples=prepared.map(row=>'('+keys.map(k=>{
    args.push(Object.hasOwn(row,k)?row[k]:null);
    return '$'+(++i)+(k==='extra'||isJson(fields[k])?'::text::jsonb':'');
  }).join(',')+')');
  const query=`INSERT INTO ${tbl(kind)} (${keys.map(ident).join(',')}) VALUES ${tuples.join(',')} RETURNING *`;
  return {query,args,fields};
}
// Run multi-step business operations atomically, while allowing existing adapter
// functions to share the same transaction via AsyncLocalStorage.
export async function withTransaction(work) {
  if (transactionContext.getStore()) return work();
  const sql=connect();
  return sql.begin(async tx => transactionContext.run(tx, work));
}

export async function lockDemoSeed() {
  await connect()`SELECT pg_advisory_xact_lock(19002625)`;
}
// schema_ready only when EVERY migration this code needs is recorded AND the components this build relies on exist
// (period adjustments table + 4-kind constraint + guard trigger, regular-only payroll index, published payroll guards).
export const REQUIRED_SCHEMA_VERSIONS=['001-relational-core','002-published-payroll-guard','003-period-adjustments','004-locked-backfill-modules','005-regular-run-index','006-production-team'];
export async function databaseHealth() {
  const sql=connect();
  const missing=[];
  const hasMigrations=(await sql`SELECT to_regclass('public.hrp_schema_migrations') AS t`)[0].t;
  const versions=hasMigrations?(await sql`SELECT version FROM public.hrp_schema_migrations`).map(r=>r.version):[];
  for(const v of REQUIRED_SCHEMA_VERSIONS)if(!versions.includes(v))missing.push('migration:'+v);
  const [c]=await sql`SELECT
    to_regclass('public.hrp_users') IS NOT NULL AS users,
    to_regclass('public.hrp_period_adjustments') IS NOT NULL AS adjustments,
    EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_hrp_period_adjustments_kind' AND pg_get_constraintdef(oid) LIKE '%shift_change_backfill%') AS adjustment_kinds,
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trg_hrp_protect_adjustment') AS adjustment_guard,
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trg_hrp_protect_payroll_item') AS payroll_guard,
    to_regclass('public.ux_hrp_payroll_runs_active_regular_period') IS NOT NULL AS regular_index,
    to_regclass('public.ux_hrp_payroll_runs_active_period') IS NULL AS old_index_gone,
    to_regclass('public.ix_hrp_employees_production_team') IS NOT NULL AS team_index`;
  for(const [k,ok] of Object.entries(c))if(!ok)missing.push('component:'+k);
  const latest=REQUIRED_SCHEMA_VERSIONS.filter(v=>versions.includes(v)).at(-1)??null;
  return {connected:true,schema_ready:missing.length===0,schema_version:latest,required_version:REQUIRED_SCHEMA_VERSIONS.at(-1),missing};
}
export async function all(kind) {
  const {fields}=info(kind),sql=connect();
  const rows=await sql.unsafe(`SELECT * FROM ${tbl(kind)} ORDER BY id`);
  return rows.map(row=>fromDb(row,fields));
}
// One authenticated employee only. SQL performs an aggregate rather than loading all attendance rows.
// Lightweight, employee-scoped queries for the personal shift calendar.
export async function personalShiftAssignments(employeeId, start, end) {
  const sql = connect();
  const rows = await sql`SELECT a.work_date::text AS work_date, s.code AS shift
    FROM public.hrp_assignments a
    JOIN public.hrp_shifts s ON s.id = a.shift_id
    WHERE a.employee_id = ${Number(employeeId)}
      AND a.work_date BETWEEN ${start}::date AND ${end}::date`;
  return rows.map(r => ({work_date: r.work_date, shift: r.shift}));
}
export async function personalShiftChangeRequests(employeeId) {
  const {fields}=info('shift_changes'),sql=connect();
  const rows=await sql`SELECT * FROM public.hrp_shift_changes
    WHERE employee_id = ${Number(employeeId)} ORDER BY id DESC LIMIT 100`;
  return rows.map(row=>fromDb(row,fields));
}
export async function personalAttendanceSummary(employeeId) {
  const id = Number(employeeId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid employee ID');
  const sql = connect();
  const rows = await sql`SELECT
    count(*) FILTER (WHERE status = 'late')::integer AS late,
    count(*) FILTER (WHERE status = 'absent')::integer AS absent,
    count(*) FILTER (WHERE status = 'leave' AND coalesce(extra->>'leave_kind','') <> 'holiday')::integer AS leave,
    count(*) FILTER (WHERE status = 'leave' AND extra->>'leave_kind' = 'holiday')::integer AS holiday,
    count(*)::integer AS records
    FROM public.hrp_attendance WHERE employee_id = ${id}
      AND work_date <= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;
  // ngày lễ không phải ngày nghỉ theo đơn; ngày nghỉ đã duyệt trong tương lai chưa xảy ra
  return {late: Number(rows[0]?.late || 0), absent: Number(rows[0]?.absent || 0),
    leave: Number(rows[0]?.leave || 0), holiday: Number(rows[0]?.holiday || 0), records: Number(rows[0]?.records || 0)};
}
// Return only the authenticated employee's released payslips using a constrained join.
// Avoid scanning all payroll runs, items and payslips for every employee request.
export async function personalPublishedPayslips(employeeId) {
  const id=Number(employeeId);
  if(!Number.isSafeInteger(id)||id<=0)throw new Error('Invalid employee ID');
  const sql=connect();
  const rows=await sql`SELECT i.*, s.month AS slip_month, s.year AS slip_year
    FROM public.hrp_payslips s
    JOIN public.hrp_payroll_runs r ON r.id=s.run_id AND r.status='published'
    JOIN public.hrp_payroll_items i ON i.id=s.payroll_item_id
    WHERE s.employee_id=${id} AND i.employee_id=${id}
    ORDER BY s.year DESC, s.month DESC, s.id DESC`;
  const fields=info('payroll_items').fields;
  return rows.map(row=>({...fromDb(row,fields),month:Number(row.slip_month),year:Number(row.slip_year)}));
}
// scoped, parameterized reads so request handlers do not load whole tables.
// Project only the fields needed by summary reads, while keeping full rows as the default.
function selectQuery(kind, filter, args) {
  const {fields}=info(kind);
  const where=[];const arg=v=>{args.push(v);return '$'+args.length;};
  const col=f=>{if(!(f in fields))throw new Error(`Unsupported filter column ${kind}.${f}`);return ident(f);};
  if(filter.employeeIds){if(!filter.employeeIds.length)return null;where.push(`${col('employee_id')} = ANY(${arg(filter.employeeIds.map(Number))}::bigint[])`);}
  if(filter.runIds){if(!filter.runIds.length)return null;where.push(`${col('run_id')} = ANY(${arg(filter.runIds.map(Number))}::bigint[])`);}
  if(filter.ids){if(!filter.ids.length)return null;where.push(`id = ANY(${arg(filter.ids.map(Number))}::bigint[])`);}
  if(filter.range){const {field,from,to}=filter.range;if(from!=null)where.push(`${col(field)} >= ${arg(from)}::date`);if(to!=null)where.push(`${col(field)} <= ${arg(to)}::date`);}
  if(filter.overlap){const {start,end,from,to}=filter.overlap;where.push(`${col(start)} <= ${arg(to)}::date AND ${col(end)} >= ${arg(from)}::date`);}
  if(filter.extraAny?.length)where.push('('+filter.extraAny.map(([k,v])=>`extra->>${arg(String(k))} = ${arg(String(v))}`).join(' OR ')+')');
  for(const [field,value] of Object.entries(filter.equals??{}))where.push(`${col(field)} = ${arg(value)}`);
  if(filter.status!=null)where.push(`${col('status')} = ${arg(filter.status)}`);
  const selected=filter.columns ? Object.fromEntries(filter.columns.map(field=>{col(field);return [field,fields[field]];})) : fields;
  const projection=filter.columns ? ['id',...filter.columns.map(field=>{
    if(kind==='payroll_items'&&field==='snapshot'&&filter.summarySnapshot){
      // Dashboard totals use these keys only. Preserve legacy strings for fromDb to decode.
      return `CASE WHEN jsonb_typeof(snapshot)='object' THEN jsonb_build_object(
        'company_insurance', snapshot->'company_insurance',
        'policy_verified', snapshot->'policy_verified',
        'tax_exemption', jsonb_build_object('ot',snapshot#>'{tax_exemption,ot}', 'night',snapshot#>'{tax_exemption,night}')
      ) ELSE snapshot END AS snapshot`;
    }
    return col(field);
  })].join(', ') : '*';
  return {query:`SELECT ${projection} FROM ${tbl(kind)}${where.length?' WHERE '+where.join(' AND '):''} ORDER BY id`,fields:selected};
}
export async function select(kind, filter={}) {
  const args=[];
  const spec=selectQuery(kind,filter,args);
  if(!spec)return [];
  return (await connect().unsafe(spec.query,args)).map(row=>fromDb(row,spec.fields));
}

// A report can read independent, projected result sets in a single pooler round trip.
export async function selectReportRows(requests) {
  const args=[];
  const specs=requests.map(([kind,filter])=>{
    const offset=args.length;
    const spec=selectQuery(kind,filter,args);
    if(!spec)args.length=offset;
    return spec;
  });
  const columns=specs.map((spec,i)=>spec?
    `(SELECT COALESCE(jsonb_agg(r ORDER BY r.id),'[]'::jsonb) FROM (${spec.query}) r) AS rows_${i}`:
    `'[]'::jsonb AS rows_${i}`);
  const [result]=await connect().unsafe(`SELECT ${columns.join(', ')}`,args);
  return specs.map((spec,i)=>spec?result[`rows_${i}`].map(row=>fromDb(row,spec.fields)):[]);
}
export async function attendanceMonths(employeeIds) {
  if(!employeeIds.length)return [];
  const rows=await connect()`SELECT to_char(work_date,'YYYY-MM') AS month, count(*)::int AS records FROM public.hrp_attendance
    WHERE employee_id = ANY(${employeeIds.map(Number)}::bigint[]) GROUP BY 1 ORDER BY 1 DESC`;
  return rows.map(r=>({month:r.month,records:Number(r.records)}));
}
export async function latestAttendanceDate(employeeIds) {
  if(!employeeIds.length)return null;
  const rows=await connect()`SELECT max(work_date)::text AS d FROM public.hrp_attendance WHERE employee_id = ANY(${employeeIds.map(Number)}::bigint[])`;
  return rows[0]?.d??null;
}
// row lock for decisions taken concurrently (must be called inside withTransaction).
export async function lockRow(kind, id) {
  const {fields}=info(kind);
  const rows=await connect().unsafe(`SELECT * FROM ${tbl(kind)} WHERE id=$1 FOR UPDATE`,[Number(id)]);
  return fromDb(rows[0],fields);
}
export async function one(kind, id) {
  const {fields}=info(kind),sql=connect();
  const rows=await sql.unsafe(`SELECT * FROM ${tbl(kind)} WHERE id=$1 LIMIT 1`,[Number(id)]);
  return fromDb(rows[0],fields);
}
export async function insert(kind, data, options={}) {
  const sql=connect(), {query,args,fields}=buildInsert(kind,[data],options.preserveId===true);
  const rows=await sql.unsafe(query,args);
  return fromDb(rows[0],fields);
}
export async function bulk(kind, values, options={}) {
  if (!values.length) return [];
  const sql=connect(), results=[];
  // PostgreSQL has a parameter limit; small chunks also suit serverless memory constraints.
  const chunkSize=Math.min(150,Math.max(1,Math.floor(12000/(Object.keys(info(kind).fields).length+2))));
  for (let i=0;i<values.length;i+=chunkSize) {
    const {query,args,fields}=buildInsert(kind,values.slice(i,i+chunkSize),options.preserveId===true);
    const rows=await sql.unsafe(query,args);
    results.push(...rows.map(row=>fromDb(row,fields)));
  }
  return results;
}
export async function update(kind,id,patch) {
  const {fields}=info(kind),sql=connect();
  const sets=[],args=[];const other=extras(patch,fields);
  for (const [key,value] of Object.entries(patch||{})) {
    if (key==='id'||key==='extra'||key==='created_at'||key==='updated_at'||value===undefined||!(key in fields)) continue;
    args.push(toDb(key,fields[key],value));
    sets.push(`${ident(key)}=$${args.length}${fieldCast(fields[key])}`);
  }
  if (Object.keys(other).length) {
    args.push(JSON.stringify(other));
    sets.push(`extra=(CASE WHEN jsonb_typeof(extra)='string' THEN (extra #>> '{}')::jsonb ELSE extra END) || $${args.length}::text::jsonb`);
  }
  if (!sets.length) return one(kind,id);
  sets.push('updated_at=now()');args.push(Number(id));
  const rows=await sql.unsafe(`UPDATE ${tbl(kind)} SET ${sets.join(',')} WHERE id=$${args.length} RETURNING *`,args);
  return fromDb(rows[0],fields);
}
export async function remove(kind,id) {
  info(kind);const sql=connect();
  await sql.unsafe(`DELETE FROM ${tbl(kind)} WHERE id=$1`,[Number(id)]);
}
export async function count(kind) {
  info(kind);const sql=connect();
  const rows=await sql.unsafe(`SELECT count(*)::integer AS n FROM ${tbl(kind)}`);
  return Number(rows[0]?.n||0);
}
export async function audit(actor,action,target='',before_value=null,after_value=null) {
  return insert('audit',{user_id:actor?.id||null,action,target:String(target),
    before_value,after_value,at:new Date().toISOString()});
}

// Atomic HR lock: re-checks pending requests, department confirmations and period state
// inside a single PostgreSQL transaction; never half-locks a timesheet.
export async function lockAttendancePeriod(periodId, actorId) {
  const sql=connect();
  return sql.begin(async tx=>{
    const result=await tx.unsafe('SELECT * FROM public.hrp_periods WHERE id=$1 FOR UPDATE',[Number(periodId)]);
    const p=result[0];
    if (!p || p.status!=='open') throw Object.assign(new Error('Kỳ công không mở'),{status:409});
    const pending=await tx.unsafe(`SELECT
      (SELECT count(*)::int FROM public.hrp_leave WHERE status='pending' AND start_date <= $1 AND end_date >= $2) AS leave_count,
      (SELECT count(*)::int FROM public.hrp_overtime WHERE status='pending' AND work_date BETWEEN $2 AND $1) AS ot_count`,[p.end,p.start]);
    if (pending[0].leave_count || pending[0].ot_count)
      throw Object.assign(new Error('Còn đơn nghỉ hoặc OT chờ duyệt trong kỳ'),{status:409});
    const required=await tx.unsafe(`SELECT DISTINCT e.department_id AS dep
      FROM public.hrp_attendance a JOIN public.hrp_employees e ON e.id=a.employee_id
      WHERE a.work_date BETWEEN $1 AND $2
        AND EXISTS (SELECT 1 FROM public.hrp_users u JOIN public.hrp_employees m ON m.id=u.employee_id
          WHERE u.role IN ('dept_head','foreman') AND u.is_active IS NOT FALSE AND m.department_id=e.department_id)`,[p.start,p.end]);
    // departments without a confirming manager (e.g. the Board) are covered by HR's lock
    const confirmed=new Set((Array.isArray(decodeLegacyJson(p.confirmed_departments))?decodeLegacyJson(p.confirmed_departments):[]).map(Number));
    if (required.some(r=>!confirmed.has(Number(r.dep))))
      throw Object.assign(new Error('Còn bộ phận chưa xác nhận công'),{status:409});
    await tx.unsafe('UPDATE public.hrp_attendance SET locked=true,updated_at=now() WHERE work_date BETWEEN $1 AND $2',[p.start,p.end]);
    await tx.unsafe("UPDATE public.hrp_periods SET status='locked',locked_by=$1,locked_at=now(),updated_at=now() WHERE id=$2",[Number(actorId),Number(periodId)]);
    await tx.unsafe(`INSERT INTO public.hrp_audit(user_id,action,target,at,extra)
      VALUES($1,'period.lock',$2,now(),'{}'::jsonb)`,[Number(actorId),`${p.month}/${p.year}`]);
    return {status:'locked',period_id:Number(periodId)};
  });
}

// apply an APPROVED locked-period adjustment exactly once. The DB trigger only lets these INSERTs
// through while hrp.adjustment_id is set for this transaction; existing rows are never updated.
export const ADJUSTMENT_TABLE = {attendance_backfill:'attendance', assignment_backfill:'assignments', overtime_backfill:'overtime', shift_change_backfill:'shift_changes'};
export async function applyPeriodAdjustment(adjustmentId, actorId) {
  const run = async tx => {
    const rows = await tx.unsafe('SELECT * FROM public.hrp_period_adjustments WHERE id=$1 FOR UPDATE', [Number(adjustmentId)]);
    const a = rows[0];
    if (!a || a.status !== 'approved' || a.applied_at) throw Object.assign(new Error('Yêu cầu điều chỉnh chưa được duyệt hoặc đã áp dụng'), {status:409});
    const payload = decodeLegacyJson(a.payload);
    const list = Array.isArray(payload) ? payload : [];
    await tx.unsafe("SELECT set_config('hrp.adjustment_id',$1,true)", [String(a.id)]);
    const table = ADJUSTMENT_TABLE[a.kind]; if (!table) throw Object.assign(new Error('Loại điều chỉnh không hỗ trợ'),{status:422});
    const existing = await tx.unsafe(`SELECT employee_id, work_date::text AS work_date FROM ${tbl(table)} WHERE employee_id = ANY($1::bigint[])`, [list.map(r=>Number(r.employee_id))]);
    const seen = new Set(existing.map(r=>`${r.employee_id}:${r.work_date}`));
    const fresh = list.filter(r=>!seen.has(`${r.employee_id}:${r.work_date}`)).map(r=>({...r, ...(table==='attendance'?{locked:true}:{}), adjustment_id:Number(a.id), source:'period-adjustment'}));
    let inserted = 0;
    for (let i=0;i<fresh.length;i+=150) {
      const {query,args}=buildInsert(table,fresh.slice(i,i+150));
      inserted += (await tx.unsafe(query,args)).length;
    }
    await tx.unsafe("SELECT set_config('hrp.adjustment_id','',true)");
    await tx.unsafe("UPDATE public.hrp_period_adjustments SET status='applied',applied_at=now(),updated_at=now() WHERE id=$1", [Number(a.id)]);
    await tx.unsafe(`INSERT INTO public.hrp_audit(user_id,action,target,at,after_value,extra) VALUES($1,'period.adjustment.apply',$2,now(),$3::text::jsonb,'{}'::jsonb)`,
      [actorId==null?null:Number(actorId), String(a.id), JSON.stringify({inserted, skipped_existing:list.length-fresh.length})]);
    return {status:'applied', inserted, skipped_existing:list.length-fresh.length};
  };
  const current = transactionContext.getStore();
  return current ? run(current) : connect().begin(run);
}

export {TABLES};
