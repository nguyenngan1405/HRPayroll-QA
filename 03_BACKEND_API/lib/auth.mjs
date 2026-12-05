import {randomBytes, scryptSync, timingSafeEqual, createHmac} from 'node:crypto';
import roles from './roles.mjs';
import {all, one, update} from './db.mjs';
export const ROLE_LABELS=roles.labels;
export const PERMISSIONS=roles.permissions;
export const permissionsOf = role => Object.keys(PERMISSIONS).filter(p => PERMISSIONS[p].includes(role)).sort();
export function fail(status, detail) {let err=new Error(detail); err.status=status; throw err;}
export function requireRole(u,permission){if(!u||!PERMISSIONS[permission]?.includes(u.role)) fail(403,'Không có quyền truy cập chức năng này');}
export function publicUser(u,employees=[]){const emp=employees.find(e=>e.id===u.employee_id);
  return {id:u.id,username:u.username,full_name:u.full_name,role:u.role,
    role_label:ROLE_LABELS[u.role]||u.role,employee_id:u.employee_id??null,
    employee_code:emp?.code||null,department:emp?.department||null,position:emp?.position||null,
    avatar_url:emp?.avatar_url||u.avatar_url||null,permissions:permissionsOf(u.role)};
}
export function hashPassword(secret){const salt=randomBytes(16).toString('hex');const buf=scryptSync(secret,salt,64);return `scrypt$${salt}$${buf.toString('hex')}`;}
export function checkPassword(secret,hash=''){const [type,salt,hex]=hash.split('$');if(type!=='scrypt'||!salt||!hex)return false;
  try{const expected=Buffer.from(hex,'hex');const actual=scryptSync(secret,salt,expected.length);return timingSafeEqual(actual,expected)}catch{return false}}
const jwtSecret=()=>{const s=process.env.HRPAYROLL_JWT_SECRET;if(!s||s.length<32)fail(503,'Chưa cấu hình HRPAYROLL_JWT_SECRET trên Netlify');return s;};
const b64 = value=>Buffer.from(JSON.stringify(value)).toString('base64url');
export function signToken(user) {
  const message=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:String(user.id),ver:Number(user.token_version||0),exp:Math.floor(Date.now()/1000)+3600*12});
  const signature=createHmac('sha256',jwtSecret()).update(message).digest('base64url');
  return message+'.'+signature;
}
export async function authenticate(request){const token=(request.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
  const parts=token.split('.');if(parts.length!==3)fail(401,'Chưa đăng nhập');
  const expected=createHmac('sha256',jwtSecret()).update(`${parts[0]}.${parts[1]}`).digest();
  const received=Buffer.from(parts[2]||'','base64url');
  if(received.length!==expected.length||!timingSafeEqual(received,expected))fail(401,'Phiên đăng nhập không hợp lệ');
  let payload;try{payload=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));}catch{fail(401,'Token không hợp lệ')}
  if(!payload.exp||Date.now()/1000>payload.exp)fail(401,'Phiên đã hết hạn');
  const user=await one('users',Number(payload.sub));
  if(!user||user.is_locked||user.is_active===false)fail(401,'Tài khoản không hoạt động');
  const employee=user.employee_id?await one('employees',user.employee_id):null;
  if(employee&&(employee.status==='resigned'||(employee.resigned_on&&employee.resigned_on<today())))fail(401,'Hồ sơ đã chấm dứt làm việc');
  if(Number(payload.ver||0)!==Number(user.token_version||0))fail(401,'Phiên đăng nhập đã bị thu hồi');return user;
}
export function scopedEmployees(u,emps){if(u.role==='admin')return [];
  if(['office_staff','worker'].includes(u.role))return emps.filter(e=>e.id===u.employee_id);
  if(['dept_head','foreman'].includes(u.role)){
    const mine=emps.find(e=>e.id===u.employee_id);
    return mine?.department_id==null?[]:emps.filter(e=>e.department_id===mine.department_id);
  }
  return emps;
}
// employee profile fields returned by the list/detail APIs are a WHITELIST per role (never "whole record minus a
// few fields"). Tax/insurance declarations (residency basis, other income, exemptions, insurance elsewhere, withholding
// requests…) are NEVER part of the profile: they are only served by /employees/:id/tax-profile (permission tax.profile).
export const EMPLOYEE_FIELDS={
  base:['id','code','full_name','department_id','department','block','gender','position','hired_on','resigned_on','status','work_type','avatar_url','phone','email','production_team'],
  personal:['dob'],
  pay:['base_salary','insurance_salary','dependents','minimum_wage_region'],
  hr:['nationality','annual_leave_base','returned_to_work_on','employment_history','ot_regime']
};
export function employmentStatus(e){
  if(e.status==='active'&&e.resigned_on)return e.resigned_on<today()?'resigned':'pending_resignation';
  return e.status;
}
export function employeeFieldsFor(u,e){
  const self=u.employee_id!=null&&Number(u.employee_id)===Number(e.id);
  const f=[...EMPLOYEE_FIELDS.base];
  if(self||u.role==='hr')f.push(...EMPLOYEE_FIELDS.personal);
  if(self||['director','hr','accountant'].includes(u.role))f.push(...EMPLOYEE_FIELDS.pay);
  if(u.role==='hr')f.push(...EMPLOYEE_FIELDS.hr);
  return f;
}
export function safeEmployee(e,u){return Object.fromEntries(employeeFieldsFor(u,e).filter(k=>e[k]!==undefined||k==='ot_regime').map(k=>[k,k==='status'?employmentStatus(e):e[k]??null]));}
// dữ liệu dự án bắt đầu từ 01/07/2026 (ngày bắt đầu sử dụng hệ thống). Kỳ công đầu tiên (kỳ 7/2026) chạy
// 01/07–25/07 thay vì 26/06–25/07; không có kỳ nào trước ngày này. Có thể đổi bằng HRPAYROLL_PROJECT_START (YYYY-MM-DD).
export const PROJECT_START=/^\d{4}-\d{2}-\d{2}$/.test(process.env.HRPAYROLL_PROJECT_START||'')?process.env.HRPAYROLL_PROJECT_START:'2026-07-01';
export const periodBounds=(year,month)=>{
  const end=new Date(Date.UTC(year,month-1,25)).toISOString().slice(0,10);let start=new Date(Date.UTC(year,month-2,26)).toISOString().slice(0,10);
  if(start<PROJECT_START&&end>=PROJECT_START)start=PROJECT_START;
  return {start,end};
};
export const beforeProjectStart=(year,month)=>periodBounds(year,month).end<PROJECT_START;
export const today=()=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));return `${parts.year}-${parts.month}-${parts.day}`;};
