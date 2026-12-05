// Offline SRS acceptance tests (REVISED SCOPE) with mock database. Does not test real Netlify or Postgres.
// Original 45-case file is kept unchanged in 05_KIEM_THU/tham_chieu/srs_45_ca_goc.mjs for evidence.
// Deviations from the original (see 01_TAI_LIEU/02_THAY_DOI_PHAM_VI.md, approved scope change):
//  - S01-S03: FR-ATT-01/02, FR-SHF-04, FR-INT-01 are accepted as SIMULATED device / GPS-Wi-Fi channels
//    (HRPAYROLL_DEVICE_MODE=simulated). Added negative cases S01b-S01d, S02b-S02e, S03b.
//  - S41: fixture is a populated payroll run (the original used an empty run, which contradicts AutoQA Q02).
//    Added S41b: empty payroll approval must be refused.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=fs.mkdtempSync(path.join(process.env.HRP_REAL_DB?root:os.tmpdir(),'.hrp-qa-'));
// HRP_REAL_DB=1: keep the real PostgreSQL adapter (05_KIEM_THU/07_csdl_postgresql_that.test.mjs starts a disposable database).
// offline mode runs the REAL backend files in place (coverage is attributed to them); only lib/db.mjs is
// swapped for the in-memory mock by a resolve hook. `dir` stays a separate empty temp folder for cleanup.
// HRP_IN_PLACE=1 also runs the real-PostgreSQL mode in place (used by the coverage runner).
const inPlace=!process.env.HRP_REAL_DB||process.env.HRP_IN_PLACE==='1',codeDir=inPlace?path.join(root,'03_BACKEND_API'):dir;
if(!process.env.HRP_REAL_DB){const {hookDb}=await import('./lib/mock-api.mjs');hookDb();}else if(!inPlace)fs.cpSync(path.join(root,'03_BACKEND_API'),dir,{recursive:true});
// In-memory mock database: 05_KIEM_THU/lib/mock-api.mjs (MOCK_DB).
const RealDate=Date;let clock=RealDate.parse('2026-11-26T05:00:00Z');
globalThis.Date=class extends RealDate {constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}};
const freeze=(local)=>{clock=RealDate.parse(local+'+07:00');};
const {default:api}=await import(pathToFileURL(path.join(codeDir,'api.mjs')));
process.env.HRPAYROLL_JWT_SECRET='test-only-extremely-long-secret-of-32-characters';
process.env.HRPAYROLL_ENVIRONMENT='demo'; // disposable mock database only
process.env.HRPAYROLL_SETUP_KEY='test-only-setup-long-enough-secret-of-32-characters';
let resignTestToken=t=>t;
const call=async (url,{method='GET',body,token,setup,pin}={})=>{
  const headers={};if(token)headers.authorization='Bearer '+resignTestToken(token);if(setup)headers['x-setup-key']=setup;if(pin)headers['x-payslip-pin']=pin;
  const request=new Request('https://test.netlify.app/api'+url,{method,headers,body:body==null?undefined:JSON.stringify(body)});
  const response=await api(request);let result;try{result=await response.json()}catch{result={}};return Array.isArray(result)?Object.assign(result,{statusCode:response.status}):{...result,statusCode:response.status};
};
assert.equal((await call('/health')).statusCode,200);
assert.equal((await call('/auth/me')).statusCode,401);
assert.equal((await call('/setup/bootstrap',{method:'POST',body:{},setup:'bad'})).statusCode,403);
const boot=await call('/setup/bootstrap',{method:'POST',body:{},setup:process.env.HRPAYROLL_SETUP_KEY});
assert.equal(boot.statusCode,200);assert.equal(boot.employees,200);assert.equal(boot.accounts,15);
assert.equal((await call('/setup/bootstrap',{method:'POST',body:{},setup:process.env.HRPAYROLL_SETUP_KEY})).statusCode,409); // existing DB is protected
const login=async(username)=>{const result=await call('/auth/login',{method:'POST',body:{username,password:'Demo@12345678'}});assert.equal(result.statusCode,200,username);return result.access_token;};

const db=await import(pathToFileURL(path.join(codeDir,'lib/db.mjs')));
const {calculateEmployeePayroll}=await import(pathToFileURL(path.join(codeDir,'lib/payroll.mjs')));
const {periodBounds,signToken}=await import(pathToFileURL(path.join(codeDir,'lib/auth.mjs')));
// Reissue the original token's subject/version at the simulated test clock.
// This isolates the business tests from artificial token expiry when dates advance.
resignTestToken=t=>{const payload=JSON.parse(Buffer.from(t.split('.')[1],'base64url').toString());return signToken({id:payload.sub,token_version:payload.ver});};
const admin=await login('admin'),hr=await login('hr1'),staff=await login('nv010'),acc=await login('acc1'),ceo=await login('ceo1'),head=await login('head1'),head4=await login('head4'),fm=await login('fm1'),fm2=await login('fm2'),worker=await login('sx010');
const employees=await db.all('employees'), emp=code=>employees.find(e=>e.code===code), office=emp('NV010'), prod=emp('SX010');
const shifts=await db.all('shifts'), ca1=shifts.find(x=>x.code==='CA1'), ca3=shifts.find(x=>x.code==='CA3');
const R=[]; const put=(id,requirement,title,actual,expected)=>{const ok=JSON.stringify(actual)===JSON.stringify(expected);R.push({id,requirement,title,actual,expected,result:ok?'PASS':'FAIL'});console.log(`${ok?'PASS':'FAIL'} | ${id} | ${requirement} | ${title} | actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`);};
const test=async(id,req,title,expected,fn)=>{try{put(id,req,title,await fn(),expected)}catch(e){put(id,req,title,'EXCEPTION: '+e.message,expected)}};
const post=(url,token,body={})=>call(url,{method:'POST',token,body});
const record=async(e,d)=> (await db.all('attendance')).find(x=>x.employee_id===e.id&&x.work_date===d);
const row=(e,d,extra={})=>db.insert('attendance',{employee_id:e.id,work_date:d,shift:'HC',check_in:'08:00',check_out:'17:30',worked_hours:8,late_minutes:0,late_level:0,work_day:1,deduction_day:0,status:'present',locked:false,...extra});
const cfg=(await db.all('policies')).find(x=>x.kind==='config'),tax=(await db.all('policies')).find(x=>x.kind==='tax'),ins=(await db.all('policies')).find(x=>x.kind==='insurance');
const zeroTax={brackets:[[null,0]],personal_deduction:0,dependent_deduction:0};const zeroIns={emp_bhxh:0,emp_bhyt:0,emp_bhtn:0};
const baseCalc={employee:{id:office.id,base_salary:26000000,insurance_salary:0,dependents:0},config:{standard_days:26,ot_mult_weekday:1.5,night_allowance_rate:30,late_fine_enabled:true,late_fine_amount:30000},taxPolicy:zeroTax,insurancePolicy:zeroIns,period:{year:2026,month:11,start:'2026-10-26',end:'2026-11-25'}};
const calc=patch=>calculateEmployeePayroll({...baseCalc,...patch});
try {
 const simEnv={HRPAYROLL_DEVICE_MODE:'simulated',HRPAYROLL_GPS_SITES:JSON.stringify([{name:'Văn phòng HCM',lat:10.7769,lng:106.7009,radius_m:150}]),HRPAYROLL_TRUSTED_WIFI:'aa:bb:cc:dd:ee:01,aa:bb:cc:dd:ee:02'};
 const withoutSim=async fn=>{const saved=process.env.HRPAYROLL_DEVICE_MODE;delete process.env.HRPAYROLL_DEVICE_MODE;try{return await fn()}finally{process.env.HRPAYROLL_DEVICE_MODE=saved;}};
 Object.assign(process.env,simEnv);
 const nv012=emp('NV012');
 await test('S01','FR-ATT-01/FR-INT-01','Simulated FaceID device event recorded and labelled simulated',true,async()=>{const r=await post('/attendance/device-events',hr,{device_id:'SIM-OFFICE-01',employee_code:'NV012',kind:'in',method:'face',event_id:'EVT-0001'});const a=await record(nv012,'2026-11-26');return r.statusCode===200&&r.mode==='simulated'&&a?.source==='device-sim:face'&&a?.simulated===true&&a?.device_event_id==='EVT-0001';});
 await test('S01b','FR-INT-01/NFR-OPS-01','Replayed device event is idempotent (no second record)',true,async()=>{const r=await post('/attendance/device-events',hr,{device_id:'SIM-OFFICE-01',employee_code:'NV012',kind:'in',method:'face',event_id:'EVT-0001'});return r.statusCode===200&&r.duplicate===true&&(await db.all('attendance')).filter(a=>a.employee_id===nv012.id&&a.work_date==='2026-11-26').length===1;});
 await test('S01c','FR-ATT-01','Device ingest disabled outside simulation mode',501,async()=>withoutSim(async()=>(await post('/attendance/device-events',hr,{employee_code:'NV012',kind:'out',method:'face',event_id:'EVT-0002'})).statusCode));
 await test('S01d','FR-ATT-01','Unknown recognition method rejected',422,async()=>(await post('/attendance/device-events',hr,{employee_code:'NV012',kind:'out',method:'password',event_id:'EVT-0003'})).statusCode);
 await test('S01e','FR-SEC-02','Worker cannot inject device events',403,async()=>(await post('/attendance/device-events',worker,{employee_code:'NV012',kind:'out',method:'face',event_id:'EVT-0004'})).statusCode);
 await test('S02','FR-ATT-02','GPS inside geofence + trusted Wi-Fi accepted (simulated)',true,async()=>{const r=await post('/attendance/punch',staff,{kind:'in',channel:'gps',lat:10.7770,lng:106.7010,accuracy_m:20,wifi_bssid:'AA:BB:CC:DD:EE:01'});const a=await record(office,'2026-11-26');return r.statusCode===200&&a?.source==='gps-wifi-sim'&&a?.gps_distance_m<150;});
 await test('S02b','FR-ATT-02','GPS outside geofence rejected',403,async()=>(await post('/attendance/punch',staff,{kind:'out',channel:'gps',lat:10.8231,lng:106.6297,accuracy_m:20,wifi_bssid:'aa:bb:cc:dd:ee:01'})).statusCode);
 await test('S02c','FR-ATT-02','Untrusted Wi-Fi rejected',403,async()=>(await post('/attendance/punch',staff,{kind:'out',channel:'gps',lat:10.7770,lng:106.7010,accuracy_m:20,wifi_bssid:'11:22:33:44:55:66'})).statusCode);
 await test('S02d','FR-ATT-02','Missing coordinates rejected',422,async()=>(await post('/attendance/punch',staff,{kind:'out',channel:'gps'})).statusCode);
 await test('S02e','FR-ATT-02','GPS channel unavailable when not configured',409,async()=>withoutSim(async()=>(await post('/attendance/punch',staff,{kind:'out',channel:'gps',lat:10.7770,lng:106.7010,accuracy_m:20,wifi_bssid:'aa:bb:cc:dd:ee:01'})).statusCode));
 await test('S03','FR-SHF-04/FR-INT-01','Roster sync to simulated devices reports simulated mode and acknowledgements',true,async()=>{const rot=await post('/shifts/rotation',fm,{start:'2026-11-26',days:14});if(rot.statusCode!==200)return 'rotation '+rot.statusCode;const r=await post('/shifts/devices/sync',fm,{});return r.statusCode===200&&r.mode==='simulated'&&r.synced>0&&r.acknowledged?.length===2&&(await db.all('audit')).some(x=>x.action==='device.sync.simulated');});
 await test('S03b','FR-SHF-04/FR-SEC-02','Worker cannot trigger device sync',403,async()=>(await post('/shifts/devices/sync',worker,{})).statusCode);
 await db.remove('attendance',(await record(office,'2026-11-26')).id);
 await test('S04','BR-02','Resigned employee cannot punch',401,async()=>{await db.update('employees',office.id,{status:'resigned'});const r=await post('/attendance/punch',staff,{kind:'in'});await db.update('employees',office.id,{status:'active'});return r.statusCode;});
 // The fourth grace-period event must not remain a free grace event. SRS does not settle which penalty applies.
 // fixture moved from 1-3/11 (a LOCKED period after the history seed; the real DB rightly refuses edits) to free days of the open period.
 for(const d of ['2026-12-07','2026-12-08','2026-12-09']){const a=await record(office,d);if(a)await db.update('attendance',a.id,{late_minutes:3,late_level:0,check_in:'08:03'});else await row(office,d,{late_minutes:3,late_level:0,check_in:'08:03'});}
 freeze('2026-12-10T08:03:00');
 await test('S05','BR-04','Fourth grace event in calendar month is not level 0',true,async()=>{await post('/attendance/punch',staff,{kind:'in'});return (await record(office,'2026-12-10')).late_level!==0;});
 freeze('2026-12-10T14:03:00');
 await test('S06','FR-ATT-05/US01','Six elapsed hours do not count as full office day',true,async()=>{await post('/attendance/punch',staff,{kind:'out'});return (await record(office,'2026-12-10')).work_day<1;});
 await test('S07','BR-08','Early departure minutes recorded',true,async()=>Number((await record(office,'2026-12-10')).early_minutes)>0);
 freeze('2026-11-28T08:00:00');await post('/attendance/punch',staff,{kind:'in'});freeze('2026-11-28T17:30:00');await post('/attendance/punch',staff,{kind:'out'});
 await test('S08','BR-03/FR-ATT-05','Office normal 08:00-17:30 less 90 min break',8,async()=>(await record(office,'2026-11-28')).worked_hours);
 await db.insert('assignments',{employee_id:prod.id,work_date:'2026-11-28',shift_id:ca3.id});
 freeze('2026-11-28T22:00:00');await post('/attendance/punch',worker,{kind:'in'});
 await test('S09','FR-ATT-04/BR-11','Worker matches assigned CA3', 'CA3',async()=>(await record(prod,'2026-11-28')).shift);
 freeze('2026-11-29T06:00:00');
 await test('S10','FR-ATT-04/BR-09','Overnight checkout links prior shift (checkout stored on the 28/11 CA3 row, no new 29/11 row)','200|06:00|none',async()=>{const r=await post('/attendance/punch',worker,{kind:'out'});const prev=await record(prod,'2026-11-28'),next=await record(prod,'2026-11-29');return `${r.statusCode}|${prev?.check_out}|${next?'row':'none'}`;});
 freeze('2026-11-30T06:00:00');await db.insert('assignments',{employee_id:prod.id,work_date:'2026-11-30',shift_id:ca1.id});
 await db.insert('production_orders',{department_id:prod.department_id,work_date:'2026-11-30',start_date:'2026-11-30',end_date:'2026-11-30',status:'active',code:'QA-ORDER',title:'QA'});
 await post('/attendance/punch',worker,{kind:'in'});freeze('2026-11-30T15:00:00');await post('/attendance/punch',worker,{kind:'out'});
 await test('S11','FR-OT-02','Production checkout +60 with order creates pending OT',true,async()=>(await db.all('overtime')).some(o=>o.employee_id===prod.id&&o.work_date==='2026-11-30'&&o.status==='pending'));
 await test('S12','FR-REQ-01','Impossible explanation date rejected at API',422,async()=>(await post('/leave',staff,{kind:'explanation',start_date:'2026-02-30',end_date:'2026-02-30',reason:'QA'})).statusCode);
 const lr=await post('/leave',staff,{kind:'annual',start_date:'2026-12-02',end_date:'2026-12-02',reason:'QA leave'});
 await test('S13','FR-REQ-02','Valid annual leave creation (pending, 1 day, code DNxxxxxx)','200|pending|1|true',async()=>{const row=(await db.all('leave')).find(x=>x.id===lr.id);return `${lr.statusCode}|${row?.status}|${Number(row?.days)}|${/^DN\d{6}$/.test(lr.code)}`;});
 const bal0=(await db.all('leave_balance')).find(x=>x.employee_id===office.id&&x.year===2026).remaining;
 const manager=await login('head4');const decision=await post(`/leave/${lr.id}/decision`,manager,{approve:true});
 await test('S14','FR-REQ-03/FR-TMS-03','Annual approval reduces leave balance by one',bal0-1,async()=>(await db.all('leave_balance')).find(x=>x.employee_id===office.id&&x.year===2026).remaining);
 await test('S15','FR-REQ-03/US07','Approved annual leave appears as paid attendance',true,async()=>{const a=await record(office,'2026-12-02');return !!a&&a.work_day===1&&a.status==='leave';});
 const a=await row(office,'2026-12-03',{check_in:'09:45',check_out:'17:30',work_day:1,deduction_day:0.5,late_minutes:105,late_level:3,status:'late'});
 const explanation=await db.insert('leave',{code:'QA-EXP-0001',employee_id:office.id,kind:'explanation',start_date:'2026-12-03',end_date:'2026-12-03',days:1,reason:'QA',status:'approved'});
 await test('S16','BR-07/FR-TMS-02','HR approved explanation recalculates deduction',0,async()=>{await post('/attendance/adjust',hr,{record_id:a.id,check_in:'2026-12-03T08:00',reason:'QA approved'});return (await record(office,'2026-12-03')).deduction_day;});
 await test('S17','FR-TMS-02','Adjustment requires approved explanation',409,async()=>{const x=await row(office,'2026-12-04');return (await post('/attendance/adjust',hr,{record_id:x.id,check_in:'2026-12-04T09:00',reason:'QA no explanation'})).statusCode;});
 // Records are created first, then the period is locked (a locked period rejects new rows at DB level).
 const lockedLeave=await db.insert('leave',{code:'QA-SICK-0001',employee_id:office.id,kind:'sick',start_date:'2027-02-01',end_date:'2027-02-01',days:1,reason:'QA',status:'pending'});
 const lockedOt=await db.insert('overtime',{employee_id:office.id,work_date:'2027-02-02',minutes:60,multiplier:1.5,status:'pending'});
 const locked=await db.insert('periods',{year:2027,month:2,start:'2027-01-26',end:'2027-02-25',status:'locked',confirmed_departments:[]});
 await test('S18','BR-21/FR-REQ-01','Leave spanning entire locked period rejected',409,async()=>(await post('/leave',staff,{kind:'sick',start_date:'2027-01-25',end_date:'2027-02-26',reason:'QA overlap'})).statusCode);
 await test('S19','BR-21/FR-REQ-03','Pending leave cannot be approved after lock',409,async()=>(await post(`/leave/${lockedLeave.id}/decision`,manager,{approve:true})).statusCode);
 await test('S20','BR-21/US11','OT approval on locked period blocked by API',409,async()=>(await post(`/overtime/${lockedOt.id}/decision`,manager,{approve:true})).statusCode);
 const ot=await db.insert('overtime',{employee_id:office.id,work_date:'2026-12-05',minutes:60,multiplier:1.5,status:'pending'});
 await test('S21','FR-OT-03','String approve is rejected rather than truthy approval',422,async()=>(await post(`/overtime/${ot.id}/decision`,manager,{approve:'false'})).statusCode);
 freeze('2026-11-30T12:00:00');
 await test('S22','US09/FR-SHF-05','Shift change requires reason',422,async()=>(await post('/shifts/change-requests',worker,{work_date:'2026-12-07',requested_shift_id:ca3.id,reason:''})).statusCode);
 await test('S23','BR-19','Foreman cannot create production order outside own dept',403,async()=>(await post('/production-orders',fm,{department_id:prod.department_id,code:'QA-OUTSIDE',work_date:'2026-12-07'})).statusCode);
 const fakePeriod=await db.insert('periods',{year:2027,month:4,start:'2027-03-26',end:'2027-04-25',status:'open',confirmed_departments:[]});
 freeze('2027-04-25T09:00:00');
 await test('S24','BR-20/BR-21','Empty period cannot be locked at 09:00 before all work recorded',409,async()=>(await post(`/attendance/periods/${fakePeriod.id}/lock`,hr,{})).statusCode);
 freeze('2026-11-30T12:00:00');
 await test('S25','BR-30/FR-PAY-03','Negative standard days rejected at policy creation',422,async()=>(await post('/policies/config',acc,{effective_from:'2026-12-01',standard_days:-1})).statusCode);
 await test('S26','FR-PAY-08','Invalid negative adjustment rejected',422,async()=>(await post('/payroll/adjustments',acc,{employee_code:office.code,year:2026,month:13,kind:'bonus',amount:-1000})).statusCode);
 await test('S27','NFR-SEC-03','Audit endpoint returns before/after fields',true,async()=>{const x=(await call('/accounts/audit-logs',{token:admin})).find(r=>r.action==='attendance.adjust');return !!x&&'before_value' in x&&'after_value' in x;});
 await test('S28','FR-PAY-03','Seed tax brackets for 2026 have five bands',5,async()=>tax.brackets.length);
 await test('S29','FR-PAY-03','Seed personal deduction 2026',15500000,async()=>tax.personal_deduction);
 await test('S30','FR-PAY-02','Daytime OT 2h at 125000/hour x1.5',375000,async()=>calc({overtime:[{status:'approved',minutes:120,day_type:'weekday',multiplier:1.5}]}).ot_pay);
 await test('S31','FR-PAY-02','Weekday night OT 2h (no prior day OT) x2.0',500000,async()=>calc({overtime:[{status:'approved',minutes:120,night_minutes:120,day_type:'weekday',multiplier:1.5}]}).ot_pay);
 await test('S32','FR-PAY-02','Night hours paid independent of shift code (8h at 30%)',300000,async()=>calc({attendance:[{shift:'NIGHT_CUSTOM',work_day:1,worked_hours:8,check_in:'22:00',check_out:'06:00',night_minutes:480}]}).allowance);
 await test('S33','BR-17','Pending OT excluded',0,async()=>calc({overtime:[{status:'pending',minutes:120}]}).ot_pay);
 await test('S34','BR-05/BR-30','No disciplinary fine even with legacy config', [0,0],async()=>{const a=[{work_day:1,late_level:1}];return [calc({attendance:a}).other_deduction,calc({attendance:a,config:{...baseCalc.config,late_fine_enabled:false}}).other_deduction];});
 await test('S35','FR-PAY-02','Hourly regular 8h + separate 2h approved OT (not double paid)',1100000,async()=>calc({employee:{...baseCalc.employee,base_salary:100000},contracts:[{employee_id:office.id,kind:'fixed_term',status:'active',start_date:'2026-01-01',end_date:'2026-12-31',salary:100000,pay_unit:'hour'}],attendance:[{work_day:1,worked_hours:10}],overtime:[{status:'approved',minutes:120,multiplier:1.5}]}).gross);
 await test('S36','FR-PAY-02/FR-HR-02','Mid-period expired contract uses contractual wage for worked day',500000,async()=>calc({employee:{...baseCalc.employee,base_salary:26000000},contracts:[{employee_id:office.id,kind:'fixed_term',status:'active',start_date:'2026-10-01',end_date:'2026-11-10',salary:13000000,pay_unit:'month'}],attendance:[{work_date:'2026-11-05',work_day:1}]}).work_pay);
 await test('S37','FR-PAY-03','Below-one-month separate short contract no mandatory insurance in ordinary scenario',0,async()=>calc({employee:{...baseCalc.employee,insurance_salary:10000000},contracts:[{employee_id:office.id,kind:'short_term',status:'active',start_date:'2026-11-01',end_date:'2026-11-25',salary:10000000,pay_unit:'month'}],insurancePolicy:{emp_bhxh:8,emp_bhyt:1.5,emp_bhtn:1},attendance:[{work_day:1}]}).bhxh);
 await test('S38','FR-HR-02','Salary below region IV minimum rejected for full-time monthly job',422,async()=>(await post('/contracts',hr,{employee_code:'NV025',kind:'indefinite',start_date:'2026-12-01',salary:1000000,pay_unit:'month'})).statusCode);
 await test('S39','FR-PAY-03','No valid tax policy blocks calculation',true,async()=>{try{calc({taxPolicy:{}});return false}catch(e){return e.status===422;}});
 await test('S40','BR-26/FR-SEC-02','Other employee detail denied',404,async()=>(await call('/employees/'+prod.id,{token:staff})).statusCode);
 await test('S41','FR-PAY-07/US16','Director approves and an accountant separately publishes',true,async()=>{const run=await db.insert('payroll_runs',{year:2030,month:9,status:'pending_approval',budget:100000000});await db.insert('payroll_items',{run_id:run.id,employee_id:office.id,gross:10000000,net:9000000,total_deduction:1000000,errors:[]});const r=await post(`/payroll/runs/${run.id}/decision`,ceo,{approve:true});const slips=(await db.all('payslips')).filter(p=>p.run_id===run.id).length;if(r.statusCode!==200||(await db.one('payroll_runs',run.id)).status!=='approved'||slips!==0)return false;const pub=await post(`/payroll/runs/${run.id}/publish`,acc,{});return pub.statusCode===200&&(await db.one('payroll_runs',run.id)).status==='published'&&(await db.all('payslips')).filter(p=>p.run_id===run.id).length===1;});
 await test('S41b','FR-PAY-07/BR-24','Empty payroll approval refused, nothing published',true,async()=>{const run=await db.insert('payroll_runs',{year:2030,month:10,status:'pending_approval',budget:1000000});const r=await post(`/payroll/runs/${run.id}/decision`,ceo,{approve:true});return r.statusCode===409&&(await db.one('payroll_runs',run.id)).status==='pending_approval'&&!(await db.all('payslips')).some(p=>p.run_id===run.id);});
 await test('S42','NFR-DATA-02','Reject repeat approval',409,async()=>{const run=await db.insert('payroll_runs',{year:2030,month:11,status:'approved'});return (await post(`/payroll/runs/${run.id}/decision`,ceo,{approve:true})).statusCode;});
 await test('S43','BR-01','Duplicate employee code blocked',409,async()=>(await post('/employees',hr,{code:office.code,full_name:'QA',department_id:office.department_id})).statusCode);
 await test('S44','FR-SEC-02','Locked token revoked',401,async()=>{const u=(await db.all('users')).find(x=>x.username==='sx010');await post(`/accounts/${u.id}/lock`,admin);const r=await call('/auth/me',{token:worker});await post(`/accounts/${u.id}/lock`,admin);return r.statusCode;});
 await test('S45','FR-PAY-02/BR-24','Negative net marked as error',true,async()=>calc({attendance:[],adjustments:[{employee_id:office.id,kind:'deduction',reason_type:'material_damage',legal_basis_verified:true,amount:1000000}]}).errors.includes('Lương thực nhận âm'));
 console.log('SRS_AUDIT '+JSON.stringify({total:R.length,passed:R.filter(x=>x.result==='PASS').length,failed:R.filter(x=>x.result==='FAIL').length}));
 fs.mkdirSync(path.join(root,'qa-results'),{recursive:true});fs.writeFileSync(process.env.HRP_AUDIT_JSON||path.join(root,'qa-results','srs-55-ca.json'),JSON.stringify(R,null,2));
 if(R.some(x=>x.result==='FAIL'))process.exitCode=1;
} finally {globalThis.Date=RealDate;fs.rmSync(dir,{recursive:true,force:true});}
