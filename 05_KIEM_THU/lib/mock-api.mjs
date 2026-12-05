// Shared offline harness: copies the backend to a temp folder and replaces lib/db.mjs with an in-memory mock.
// Used by security/RBAC tests. Never touches a real database.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const schemaUrl=pathToFileURL(path.join(root,'03_BACKEND_API/lib/schema.mjs')).href;
export const MOCK_DB=`
import {TABLES} from ${JSON.stringify(schemaUrl)};
const data={};let next=1;
export const databaseHealth=async()=>({connected:true,schema_ready:true,schema_version:'006-production-team',required_version:'006-production-team',missing:[]});
export const personalAttendanceSummary=async id=>{const t=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());const rows=(data.attendance||[]).filter(a=>a.employee_id===Number(id)&&String(a.work_date)<=t);const hol=a=>a.extra?.leave_kind==='holiday';return {late:rows.filter(a=>a.status==='late').length,absent:rows.filter(a=>a.status==='absent').length,leave:rows.filter(a=>a.status==='leave'&&!hol(a)).length,holiday:rows.filter(a=>a.status==='leave'&&hol(a)).length,records:rows.length};};
export const personalShiftAssignments=async(id,start,end)=>(data.assignments||[]).filter(a=>a.employee_id===Number(id)&&a.work_date>=start&&a.work_date<=end).map(a=>({work_date:a.work_date,shift:(data.shifts||[]).find(s=>s.id===a.shift_id)?.code||'OFF'}));
export const personalShiftChangeRequests=async id=>(data.shift_changes||[]).filter(c=>c.employee_id===Number(id));
export const personalPublishedPayslips=async id=>{const runs=new Set((data.payroll_runs||[]).filter(r=>r.status==='published').map(r=>r.id));return (data.payslips||[]).filter(p=>p.employee_id===Number(id)&&runs.has(p.run_id)).map(s=>{const i=(data.payroll_items||[]).find(i=>i.id===s.payroll_item_id);return i?{...i,month:s.month,year:s.year}:null}).filter(Boolean);};
import {AsyncLocalStorage} from 'node:async_hooks';const txs=new AsyncLocalStorage();let txChain=Promise.resolve();
// Transactions are serialised (re-entrant), like row locks on PostgreSQL, so concurrency tests are meaningful offline.
export const withTransaction=async callback=>{if(txs.getStore())return callback();const run=txChain.then(()=>txs.run(true,callback));txChain=run.catch(()=>{});return run;};
export const lockDemoSeed=async()=>{};
export const applyPeriodAdjustment=async(id,actorId)=>{const a=(data.period_adjustments||[]).find(x=>x.id===Number(id));if(!a||a.status!=='approved'||a.applied_at)throw Object.assign(new Error('Yêu cầu điều chỉnh chưa được duyệt hoặc đã áp dụng'),{status:409});const table={attendance_backfill:'attendance',assignment_backfill:'assignments',overtime_backfill:'overtime',shift_change_backfill:'shift_changes'}[a.kind];const seen=new Set((data[table]||[]).map(r=>r.employee_id+':'+r.work_date));const fresh=(a.payload||[]).filter(r=>!seen.has(r.employee_id+':'+r.work_date));for(const r of fresh)await insert(table,{...r,...(table==='attendance'?{locked:true}:{}),adjustment_id:a.id,source:'period-adjustment'});a.status='applied';a.applied_at=new Date().toISOString();await insert('audit',{user_id:actorId,action:'period.adjustment.apply',target:String(a.id),at:a.applied_at});return {status:'applied',inserted:fresh.length,skipped_existing:(a.payload||[]).length-fresh.length};};
export const all=async kind=>(data[kind]||[]).map(e=>({...e}));
export const one=async(kind,id)=>(data[kind]||[]).find(e=>e.id===Number(id))||null;
export const insert=async(kind,payload)=>{const record={...payload,id:next++};(data[kind]??=[]).push(record);return {...record};};
export const bulk=async(kind,items)=>Promise.all(items.map(e=>insert(kind,e)));
export const update=async(kind,id,patch)=>{const r=(data[kind]||[]).find(e=>e.id===Number(id));if(r){Object.assign(r,patch);return {...r}}return null};
export const remove=async(kind,id)=>{data[kind]=(data[kind]||[]).filter(e=>e.id!==Number(id))};
export const count=async(kind)=>(data[kind]||[]).length;
export const lockAttendancePeriod=async(id,actorId)=>{const p=(data.periods||[]).find(x=>x.id===Number(id));if(!p||p.status!=='open')throw Object.assign(new Error('Kỳ không mở'),{status:409});p.status='locked';for(const r of data.attendance||[])if(r.work_date>=p.start&&r.work_date<=p.end)r.locked=true;await insert('audit',{user_id:actorId,action:'period.lock',target:p.month+'/'+p.year,at:new Date().toISOString()});return {status:'locked',period_id:p.id};};
export const select=async(kind,f={})=>{
 const fields=TABLES[kind];
 if(!fields)throw new Error('Unsupported table '+kind);
 if([f.employeeIds,f.runIds,f.ids].some(ids=>ids?.length===0))return [];
 const columns=[...(f.columns??[]),...(f.range&&(f.range.from!=null||f.range.to!=null)?[f.range.field]:[]),
  ...(f.overlap?[f.overlap.start,f.overlap.end]:[]),...(f.employeeIds?['employee_id']:[]),
  ...(f.runIds?['run_id']:[]),...(f.status!=null?['status']:[])];
 for(const col of columns)if(!Object.hasOwn(fields,col))throw new Error('Unsupported filter column '+kind+'.'+col);
 const ok=r=>(f.status==null||r.status===f.status)&&(!f.employeeIds||f.employeeIds.map(Number).includes(Number(r.employee_id)))&&(!f.runIds||f.runIds.map(Number).includes(Number(r.run_id)))&&(!f.ids||f.ids.map(Number).includes(Number(r.id)))&&(!f.range||((f.range.from==null||r[f.range.field]>=f.range.from)&&(f.range.to==null||r[f.range.field]<=f.range.to)))&&(!f.overlap||(r[f.overlap.start]<=f.overlap.to&&r[f.overlap.end]>=f.overlap.from))&&(!f.extraAny?.length||f.extraAny.some(([k,v])=>String(r[k])===String(v)));return (data[kind]||[]).filter(ok).map(e=>f.columns?Object.fromEntries(['id',...f.columns].map(col=>[col,e[col]])):{...e});};
export const selectReportRows=async requests=>Promise.all(requests.map(([kind,filter])=>select(kind,filter)));
export const lockRow=async(kind,id)=>(data[kind]||[]).map(e=>({...e})).find(e=>e.id===Number(id))||null;
export const attendanceMonths=async ids=>{const c=new Map();for(const r of data.attendance||[])if(ids.map(Number).includes(Number(r.employee_id))){const m=String(r.work_date).slice(0,7);c.set(m,(c.get(m)||0)+1);}return [...c].sort(([a],[b])=>b.localeCompare(a)).map(([month,records])=>({month,records}));};
export const latestAttendanceDate=async ids=>(data.attendance||[]).filter(r=>ids.map(Number).includes(Number(r.employee_id))).map(r=>r.work_date).sort().at(-1)??null;
export const audit=async(u,action,target='',before_value=null,after_value=null)=>insert('audit',{user_id:u?.id,action,target,before_value,after_value,at:new Date().toISOString()});
`;
import {register} from 'node:module';
let hooked=null;
// In-place mode (default offline): a resolve hook swaps ONLY lib/db.mjs for the in-memory mock, so the real
// route files run unchanged and code coverage is attributed to them. HRP_REAL_DB=1 keeps the real adapter.
export function hookDb(){
  if(hooked)return hooked;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'.hrp-qa-'));
  const mock=path.join(dir,'db-mock.mjs');fs.writeFileSync(mock,MOCK_DB);
  const hooks=path.join(dir,'hooks.mjs');
  fs.writeFileSync(hooks,`export async function resolve(specifier,context,next){const r=await next(specifier,context);if(r.url.endsWith('/03_BACKEND_API/lib/db.mjs'))return {...r,url:${JSON.stringify(pathToFileURL(mock).href)},shortCircuit:true};return r;}`);
  register(pathToFileURL(hooks).href);
  hooked={dir,mockUrl:pathToFileURL(mock).href};return hooked;
}
export async function startMockApi({history=false}={}){
  let apiPath,dbPath,authPath,cleanupDir;
  if(process.env.HRP_REAL_DB&&process.env.HRP_IN_PLACE==='1'){
    cleanupDir=fs.mkdtempSync(path.join(os.tmpdir(),'.hrp-qa-'));
    apiPath=pathToFileURL(path.join(root,'03_BACKEND_API','api.mjs')).href;dbPath=pathToFileURL(path.join(root,'03_BACKEND_API','lib','db.mjs')).href;authPath=pathToFileURL(path.join(root,'03_BACKEND_API','lib','auth.mjs')).href;
  }else if(process.env.HRP_REAL_DB){
    const dir=fs.mkdtempSync(path.join(root,'.hrp-qa-'));fs.cpSync(path.join(root,'03_BACKEND_API'),dir,{recursive:true});cleanupDir=dir;
    apiPath=pathToFileURL(path.join(dir,'api.mjs')).href;dbPath=pathToFileURL(path.join(dir,'lib/db.mjs')).href;authPath=pathToFileURL(path.join(dir,'lib/auth.mjs')).href;
  }else{
    const h=hookDb();cleanupDir=h.dir;
    apiPath=pathToFileURL(path.join(root,'03_BACKEND_API','api.mjs')).href;dbPath=h.mockUrl;authPath=pathToFileURL(path.join(root,'03_BACKEND_API','lib','auth.mjs')).href;
  }
  process.env.HRPAYROLL_JWT_SECRET='test-only-extremely-long-secret-of-32-characters';
  process.env.HRPAYROLL_SETUP_KEY='test-only-setup-long-enough-secret-of-32-characters';
  process.env.HRPAYROLL_ENVIRONMENT='demo';
  const {default:api}=await import(apiPath);
  const db=await import(dbPath);
  const auth=await import(authPath);
  const call=async(url,{method='GET',body,token,setup,pin,headers:extra={}}={})=>{
    const headers={...extra};if(token)headers.authorization='Bearer '+token;if(setup)headers['x-setup-key']=setup;if(pin)headers['x-payslip-pin']=pin;
    const response=await api(new Request('https://test.netlify.app/api'+url,{method,headers,body:body==null?undefined:(typeof body==='string'?body:JSON.stringify(body))}));
    const text=await response.text();let data;try{data=JSON.parse(text)}catch{data=text}
    return {status:response.status,data,headers:response.headers,text};
  };
  const boot=await call('/setup/bootstrap',{method:'POST',body:{history},setup:process.env.HRPAYROLL_SETUP_KEY});
  if(boot.status!==200)throw new Error('bootstrap '+boot.status+' '+JSON.stringify(boot.data));
  const login=async(username,password='Demo@12345678')=>{const r=await call('/auth/login',{method:'POST',body:{username,password}});if(r.status!==200)throw new Error('login '+username+' '+r.status);return r.data.access_token;};
  return {api,db,auth,call,login,boot:boot.data,cleanup:()=>fs.rmSync(cleanupDir,{recursive:true,force:true})};
}
