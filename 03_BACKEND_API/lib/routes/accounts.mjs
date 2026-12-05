import { all, one, insert, update } from '../db.mjs';
import { requireRole, fail, ROLE_LABELS, permissionsOf, hashPassword, today } from '../auth.mjs';
import { page, is, match, str, recordAvatar, makeAudit } from '../http-helpers.mjs';

// Restrict audit snapshots to non-secret fields relevant to administrative oversight.
const auditSnapshot=value=>value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([k])=>['id','employee_id','work_date','shift','check_in','check_out','status','role','is_locked','work_day','deduction_day','late_minutes','late_level','early_minutes','worked_hours','approver_id','decided_at','explained'].includes(k))):null;
const protectedRole=role=>role==='director'||role==='admin';
const roleMatches={
 office_staff:e=>e.block==='office',
 worker:e=>e.block==='production',
 accountant:e=>e.block==='office'&&/kế toán/iu.test(e.position??''),
 hr:e=>e.block==='office'&&/nhân sự/iu.test(e.position??''),
 dept_head:e=>e.block==='office'&&/(trưởng|phó) phòng/iu.test(e.position??''),
 foreman:e=>e.block==='production'&&/quản đốc/iu.test(e.position??''),
};
function validateAssignment(role,employee){
 if(protectedRole(role))fail(403,'Tài khoản cấp cao cần quy trình quản trị riêng');
 if(!employee||employee.status!=='active'||(employee.resigned_on&&employee.resigned_on<today()))fail(422,'Cần liên kết hồ sơ nhân viên đang làm việc');
 if(!roleMatches[role]?.(employee))fail(422,'Vai trò không phù hợp chức danh hoặc khối làm việc');
}
export default async function handle(ctx) {
 const { path, method, params, body, user, role, emps, emap }=ctx;
 const users=async()=>all('users');
 // Admin: accounts / RBAC / audit. No employee details or salary reports exposed here.
 if(path.startsWith('/accounts')){
  requireRole(user,'account.manage');
  if(path==='/accounts/roles'&&method==='GET')return Object.entries(ROLE_LABELS).map(([id,label])=>({id,label,permissions:permissionsOf(id)}));
  if(path==='/accounts/audit-logs'&&method==='GET')return (await all('audit')).reverse().slice(0,Math.min(200,Number(params.get('limit')||100))).map(a=>({at:a.at,user_id:a.user_id,action:a.action,target:a.target,before_value:auditSnapshot(a.before_value),after_value:auditSnapshot(a.after_value)}));
  if(path==='/accounts/unlinked-employees'&&method==='GET'){
   const accountEids=new Set((await users()).map(a=>a.employee_id));return emps.filter(e=>e.status==='active'&&!accountEids.has(e.id)).map(e=>({code:e.code,name:e.full_name,department:e.department})).slice(0,300);
  }
  if(path==='/accounts'&&method==='GET'){
   const records=await users();let filtered=records.filter(u=>(!params.get('role')||u.role===params.get('role'))&&(!params.get('q')||match(`${u.username} ${u.full_name}`,params.get('q'))));
   return {...page(filtered,params),stats:{total:records.length,active:records.filter(u=>u.is_active!==false&&!u.is_locked).length,locked:records.filter(u=>u.is_locked).length},
    items:page(filtered,params).items.map(u=>({id:u.id,username:u.username,full_name:u.full_name,role:u.role,role_label:ROLE_LABELS[u.role],is_locked:u.is_locked,
     department:emap.get(u.employee_id)?.department||'-',employee_code:emap.get(u.employee_id)?.code||null,last_login:u.last_login,avatar_url:emap.get(u.employee_id)?.avatar_url||u.avatar_url||null}))};
  }
  if(path==='/accounts'&&method==='POST'){
   if(!ROLE_LABELS[body.role]||str(body.password).length<10||!str(body.username))fail(422,'Vai trò, tài khoản hoặc mật khẩu không hợp lệ');
   const records=await users();if(records.some(x=>str(x.username).toLowerCase()===str(body.username).toLowerCase()))fail(409,'Tên đăng nhập đã tồn tại');
   const employee=body.employee_code?emps.find(e=>e.code===body.employee_code):null;
   if(body.employee_code&&!employee)fail(404,'Không tìm thấy mã nhân viên');
   if(employee&&records.some(x=>is(x.employee_id,employee.id)))fail(409,'Nhân viên đã có tài khoản');
   validateAssignment(body.role,employee);
   const created=await insert('users',{username:str(body.username),full_name:str(body.full_name),role:body.role,
    employee_id:employee?.id||null,password_hash:hashPassword(body.password),is_locked:false,is_active:true,failed_attempts:0});
   await makeAudit(user,'account.create',created.username,null,{role:created.role,employee_id:created.employee_id});return {id:created.id};
  }
  const m=path.match(/^\/accounts\/(\d+)(?:\/(lock|reset-password|avatar))?$/);
  if(m){const target=await one('users',m[1]);if(!target)fail(404,'Không tìm thấy tài khoản');
   if(protectedRole(target.role)&&!is(target.id,user.id)&&['POST','PUT'].includes(method))fail(403,'Tài khoản cấp cao cần quy trình quản trị riêng');
   if(method==='POST'&&m[2]==='lock'){if(is(target.id,user.id))fail(400,'Không thể tự khóa mình');const is_locked=!target.is_locked;await update('users',target.id,{is_locked,token_version:Number(target.token_version||0)+1});await makeAudit(user,'account.lock',target.username);return {is_locked};}
   if(method==='POST'&&m[2]==='reset-password'){if(str(body.password).length<10)fail(422,'Mật khẩu ít nhất 10 ký tự');await update('users',target.id,{password_hash:hashPassword(body.password),failed_attempts:0,locked_until:null,token_version:Number(target.token_version||0)+1});await makeAudit(user,'account.password_reset',target.username);return {ok:true};}
   if(method==='PUT'&&m[2]==='avatar')return recordAvatar(target,target.employee_id,body.data_uri);
   if(method==='PUT'&&!m[2]){
    if(!ROLE_LABELS[body.role])fail(400,'Vai trò không hợp lệ');
    if(is(target.id,user.id)&&body.role!=='admin')fail(403,'Không thể tự hạ quyền Admin');
    const employee=body.employee_code?emps.find(e=>e.code===body.employee_code):null;
    if(body.employee_code&&!employee)fail(404,'Mã nhân viên không tồn tại');
    const records=await users();if(employee&&records.some(x=>x.id!==target.id&&is(x.employee_id,employee.id)))fail(409,'Nhân viên đã có tài khoản');
    validateAssignment(body.role,employee);
    await update('users',target.id,{full_name:str(body.full_name),role:body.role,employee_id:employee?.id||null,token_version:Number(target.token_version||0)+1});await makeAudit(user,'account.update',target.username,{role:target.role,employee_id:target.employee_id},{role:body.role,employee_id:employee.id});return {id:target.id,role:body.role};
   }
  }
  fail(404,'Không tìm thấy chức năng tài khoản');
 }
}
