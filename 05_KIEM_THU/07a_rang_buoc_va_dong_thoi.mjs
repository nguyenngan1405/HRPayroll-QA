// Real PostgreSQL guards and concurrency checks. Run only through 05_KIEM_THU/07_csdl_postgresql_that.test.mjs (disposable DB).
import postgres from 'postgres';
if(!process.env.HRP_REAL_DB||!process.env.SUPABASE_DATABASE_URL)throw new Error('Run via 05_KIEM_THU/07_csdl_postgresql_that.test.mjs');
process.env.HRPAYROLL_JWT_SECRET||='qa-only-real-db-secret-at-least-32-characters';
process.env.HRPAYROLL_ENVIRONMENT='demo'; // disposable database only
process.env.HRPAYROLL_SETUP_KEY||='qa-only-real-db-setup-key-at-least-32-chars';
const {default:api}=await import('../03_BACKEND_API/api.mjs');
const sql=postgres(process.env.SUPABASE_DATABASE_URL,{max:2,onnotice:()=>{}});
const call=async(url,{method='GET',body,token,setup}={})=>{const headers={};if(token)headers.authorization='Bearer '+token;if(setup)headers['x-setup-key']=setup;
  const res=await api(new Request('https://qa.local/api'+url,{method,headers,body:body==null?undefined:JSON.stringify(body)}));let j;try{j=await res.json()}catch{j={}};return Array.isArray(j)?Object.assign(j,{statusCode:res.status}):{...j,statusCode:res.status};};
const post=(u,t,b={})=>call(u,{method:'POST',token:t,body:b});
let failed=0;const check=(id,title,ok,detail='')=>{if(!ok)failed++;console.log(`${ok?'PASS':'FAIL'} | ${id} | ${title}${detail?' | '+detail:''}`);};
const rejects=async q=>{try{await q;return false}catch{return true}};
try{
  const boot=await call('/setup/bootstrap',{method:'POST',body:{history:false},setup:process.env.HRPAYROLL_SETUP_KEY});if(boot.statusCode!==200)throw new Error('bootstrap '+boot.statusCode+' '+boot.detail);
  const login=async u=>(await call('/auth/login',{method:'POST',body:{username:u,password:'Demo@12345678'}})).access_token;
  const [hr,acc,staff,head4]=await Promise.all(['hr1','acc1','nv010','head4'].map(login)); // head4 manages Phòng Nhân sự (NV010)
  // G01-G02 audit immutability (NFR-SEC-03)
  const [a]=await sql`SELECT id FROM public.hrp_audit ORDER BY id LIMIT 1`;
  check('G01','Audit log UPDATE rejected by database',!!a&&await rejects(sql`UPDATE public.hrp_audit SET action='tampered' WHERE id=${a.id}`));
  check('G02','Audit log DELETE rejected by database',!!a&&await rejects(sql`DELETE FROM public.hrp_audit WHERE id=${a.id}`));
  // G03 concurrent web punches: exactly one check-in survives, losers get a business error, not 500 (FR-ATT-03)
  const punches=await Promise.all(Array.from({length:10},()=>post('/attendance/punch',staff,{kind:'in'})));
  const codes=punches.map(p=>p.statusCode).sort();const [{n}]=await sql`SELECT count(*)::int n FROM public.hrp_attendance a JOIN public.hrp_employees e ON e.id=a.employee_id WHERE e.code='NV010' AND a.work_date=(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;
  check('G03','10 simultaneous check-ins: one record, others 409',n===1&&codes.filter(c=>c===200).length===1&&codes.every(c=>c===200||c===409),`codes=${codes.join(',')} rows=${n}`);
  // G04 concurrent leave approval: balance deducted once (FR-TMS-03). repeated on 5 requests to catch races.
  const g04=[];
  const g04Days=[];for(let t=Date.now()+7*86400000;g04Days.length<5;t+=86400000){const d=new Date(t);if(![0,6].includes(d.getUTCDay()))g04Days.push(d.toISOString().slice(0,10));}
  for(const y of new Set(g04Days.map(d=>Number(d.slice(0,4)))))await post('/leave-balance/init',hr,{year:y}); // year rollover: open quota (idempotent)
  for(let k=0;k<5;k++){
    const day=g04Days[k];
    const leave=await post('/leave',staff,{kind:'annual',start_date:day,end_date:day,reason:'QA concurrency '+k});
    const before=(await sql`SELECT remaining FROM public.hrp_leave_balance b JOIN public.hrp_employees e ON e.id=b.employee_id WHERE e.code='NV010' AND b.year=${Number(day.slice(0,4))}`)[0];
    const decisions=await Promise.all([1,2,3].map(()=>post(`/leave/${leave.id}/decision`,head4,{approve:true})));
    const after=(await sql`SELECT remaining FROM public.hrp_leave_balance b JOIN public.hrp_employees e ON e.id=b.employee_id WHERE e.code='NV010' AND b.year=${Number(day.slice(0,4))}`)[0];
    g04.push({ok:leave.statusCode===200&&before&&after&&Number(before.remaining)-Number(after.remaining)===1&&decisions.filter(x=>x.statusCode===200).length===1&&decisions.every(x=>[200,409].includes(x.statusCode)),
      detail:`create=${leave.statusCode} ${leave.detail||''} decisions=${decisions.map(x=>x.statusCode)} remaining ${before?.remaining}->${after?.remaining}`});
  }
  check('G04','3 simultaneous approvals of one leave x5: approved and deducted exactly once each',g04.every(x=>x.ok),g04.map(x=>x.detail).join(' ; '));
  // G07 concurrent OT approval: exactly one decision wins.
  {const day=new Date(Date.now()+40*86400000).toISOString().slice(0,10);
   const [o]=await sql`INSERT INTO public.hrp_overtime(employee_id,work_date,minutes,status,extra) SELECT id,${day}::date,60,'pending','{}'::jsonb FROM public.hrp_employees WHERE code='NV010' RETURNING id`;
   const r=await Promise.all([1,2,3].map(()=>post(`/overtime/${o.id}/decision`,head4,{approve:true})));
   check('G07','3 simultaneous OT approvals: exactly one 200, others 409',r.filter(x=>x.statusCode===200).length===1&&r.every(x=>[200,409].includes(x.statusCode)),`codes=${r.map(x=>x.statusCode)}`);}
  // G08 Supabase client roles (anon / authenticated) cannot read or write HRPayroll tables directly.
  {const denied=[];
   for(const role of ['anon','authenticated'])for(const q of ['SELECT count(*) FROM public.hrp_users','SELECT count(*) FROM public.hrp_payroll_items',"UPDATE public.hrp_employees SET full_name='x' WHERE id=1"]){
     let ok;try{ok=await sql.begin(async tx=>{await tx.unsafe(`SET LOCAL ROLE ${role}`);const r=await tx.unsafe(q);return Number(r[0]?.count??r.count??0)>0?'read':'empty';});}catch{ok='denied';}
     if(ok!=='denied'&&ok!=='empty')denied.push(`${role}: ${q} -> ${ok}`);}
   check('G08','anon/authenticated roles get no HRPayroll rows (RLS/REVOKE)',denied.length===0,denied.join('; '));}
  // G05 locked period: direct UPDATE of attendance rejected by DB trigger (NFR-DATA-01)
  const prev=(await call('/attendance/periods',{token:hr})).sort((x,y)=>x.start.localeCompare(y.start))[0];
  for(const m of ['head1','head2','head3','head4','fm1','fm2'])await post(`/attendance/periods/${prev.id}/confirm`,await login(m));
  const lock=await post(`/attendance/periods/${prev.id}/lock`,hr);
  const [row]=await sql`SELECT id FROM public.hrp_attendance WHERE work_date BETWEEN ${prev.start}::date AND ${prev.end}::date LIMIT 1`;
  check('G05','Attendance in locked period cannot be changed at DB level',lock.statusCode===200&&!!row&&await rejects(sql`UPDATE public.hrp_attendance SET check_in='07:00' WHERE id=${row.id}`),`lock=${lock.statusCode}`);
  // G06 concurrent payroll calculation: one run per period (P0 in audit report)
  const calc=await Promise.all([1,2,3].map(()=>post('/payroll/runs',acc,{year:prev.year,month:prev.month})));
  const [{runs}]=await sql`SELECT count(*)::int runs FROM public.hrp_payroll_runs WHERE year=${prev.year} AND month=${prev.month} AND status<>'rejected'`;
  check('G06','3 simultaneous payroll calculations: exactly one run',runs===1&&calc.filter(x=>x.statusCode===200).length===1,`codes=${calc.map(x=>x.statusCode)} runs=${runs}`);
}finally{await sql.end();}
if(failed)process.exitCode=1;
