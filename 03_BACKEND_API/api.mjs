// HRPayroll: HTTP entrypoint, authentication and dispatch only.
import { authenticate, fail } from './lib/auth.mjs';
import { getContext } from './lib/http-helpers.mjs';
import setup from './lib/routes/setup.mjs';
import login from './lib/routes/login.mjs';
import profile from './lib/routes/profile.mjs';
import payslip from './lib/routes/payslip.mjs';
import personal_reports from './lib/routes/personal-reports.mjs';
import accounts from './lib/routes/accounts.mjs';
import employees from './lib/routes/employees.mjs';
import reports from './lib/routes/reports.mjs';
import attendance from './lib/routes/attendance.mjs';
import leave from './lib/routes/leave.mjs';
import overtime from './lib/routes/overtime.mjs';
import production from './lib/routes/production.mjs';
import shifts from './lib/routes/shifts.mjs';
import contracts from './lib/routes/contracts.mjs';
import policies from './lib/routes/policies.mjs';
import payroll from './lib/routes/payroll.mjs';
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
async function handle(req){
 const url=new URL(req.url), path=url.pathname.replace(/^\/(?:api|\.netlify\/functions\/api)/,'').replace(/\/$/,'')||'/';
 const method=req.method.toUpperCase(), params=url.searchParams;
 let body={};if(!['GET','HEAD'].includes(method)){
   const raw=await req.text();if(raw.length>750000)fail(413,'Yêu cầu quá lớn');
   if(raw){try{body=JSON.parse(raw)}catch{fail(400,'JSON không hợp lệ')}
     if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Dữ liệu yêu cầu phải là đối tượng JSON');}
 }
 if(path==='/health'||path==='/setup/bootstrap') {
   const result=await setup({req,path,method,params,body}); if(result!==undefined)return result;
 }
 if(path==='/auth/login') { const result=await login({req,path,method,params,body}); if(result!==undefined)return result; }
 const user=await authenticate(req),role=user.role;
 const ctx={req,path,method,params,body,user,role};
 for(const handler of [profile,payslip,personal_reports]) { const result=await handler(ctx); if(result!==undefined)return result; }
 const prefix=(p)=>path===p||path.startsWith(p+'/');
 const handler=prefix('/accounts')?accounts:prefix('/employees')?employees:
   prefix('/reports')||prefix('/notifications')?reports:prefix('/attendance')?attendance:
   prefix('/leave')||prefix('/leave-balance')?leave:prefix('/overtime')?overtime:
   prefix('/production-orders')||prefix('/overtime-assignments')?production:
   prefix('/shifts')||prefix('/staffing')?shifts:prefix('/contracts')?contracts:
   prefix('/policies')?policies:prefix('/payroll')?payroll:null;
 if(handler){
   const {emps,deps,scope}=await getContext(user);
   const emap=new Map(emps.map(e=>[e.id,e])),dmap=new Map(deps.map(d=>[d.id,d]));
   const result=await handler({...ctx,emps,deps,scope,emap,dmap});
   if(result!==undefined)return result;
 }
 fail(404,'Không tìm thấy API tương ứng');
}
export default async function api(request) {
 try {const result=await handle(request);return result instanceof Response?result:json(result)}
 catch(err) {
  // Concurrent duplicates (unique index) and DB lock guards are business conflicts, not server errors.
  if(!err?.status&&err?.code==='23505')err={status:409,message:'Dữ liệu đã tồn tại hoặc đang được xử lý đồng thời, vui lòng tải lại'};
  else if(!err?.status&&err?.code==='P0001')err={status:409,message:'Dữ liệu thuộc kỳ công đã khóa hoặc nhật ký không được sửa'};
  if(!err?.status)console.error('HRPayroll function error',err?.stack||err);
  const status=Number(err?.status||500),detail=err?.status?err.message:'Lỗi máy chủ. Kiểm tra Netlify Function logs.';
  return json({detail},status);
 }
}
