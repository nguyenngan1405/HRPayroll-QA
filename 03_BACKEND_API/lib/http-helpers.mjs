import { all, update, audit } from './db.mjs';
import { fail, safeEmployee, scopedEmployees } from './auth.mjs';
export const page=(list,params,size=10)=>{let p=Math.max(1,Number(params.get('page')||1));let n=Math.max(1,Math.min(200,Number(params.get('page_size')||size)));return {total:list.length,items:list.slice((p-1)*n,p*n)}};
export const is=(a,b)=>String(a)===String(b);
export const match=(text,q)=>{const norm=v=>String(v??'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLocaleLowerCase('vi');return norm(text).includes(norm(q));};
export const iso=(d)=>new Date(d).toISOString().slice(0,10);
export const addDays=(s,n)=>iso(new Date(`${s}T00:00:00Z`).getTime()+n*86400000);
export const dateTime=(d,t='00:00')=>Date.parse(`${d}T${t}:00+07:00`);
export const str=(value)=>String(value??'').trim();
export const enrich=(e,u,deps)=>safeEmployee({...e,department:e.department||deps.find(d=>d.id===e.department_id)?.name||'-'},u);
export const visible=(u,emps,eid)=>scopedEmployees(u,emps).some(e=>is(e.id,eid));
export const validateAvatar=(uri)=>{if(typeof uri!=='string'||uri.length>350000||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(uri))fail(422,'Ảnh avatar phải là PNG/JPEG/WEBP và không quá 260KB');return uri;};
export async function recordAvatar(user,empId,data_uri){const avatar_url=validateAvatar(data_uri);
  if(empId){await update('employees',empId,{avatar_url});const users=await all('users');for(const target of users.filter(u=>is(u.employee_id,empId)))await update('users',target.id,{avatar_url});}
  else await update('users',user.id,{avatar_url});
  return {avatar_url};
}
export async function getContext(u){const [emps,deps]=await Promise.all([all('employees'),all('departments')]);return {emps,deps,scope:scopedEmployees(u,emps)};}
export const periodOf=(periods,d)=>periods.find(p=>d>=p.start&&d<=p.end);
export function blockedRange(periods,start,end=start){return periods.some(p=>p.status==='locked'&&p.start<=end&&p.end>=start);}
export function blockedDay(periods,d){return blockedRange(periods,d);}
export async function makeAudit(u,action,target='',before=null,after=null){await audit(u,action,target,before,after)}
export function summaryPayroll(run,items){const total=(key)=>items.reduce((a,i)=>a+Number(i[key]||0),0);
 return {...run,employees:items.length,gross:total('gross'),company_insurance:items.reduce((sum,row)=>sum+Number(row.snapshot?.company_insurance?.total||0),0),net:total('net'),ot_pay:total('ot_pay'),allowance_bonus:total('allowance')+total('bonus'),deductions:total('total_deduction'),error_count:items.filter(i=>i.errors?.length||i.net<0).length,unverified_policy_lines:items.filter(i=>i.snapshot?.policy_verified&&(i.snapshot.policy_verified.tax!==true||i.snapshot.policy_verified.insurance!==true)).length,
 budget:run.budget??null,over_budget:run.budget!=null&&total('gross')>run.budget,
 ot_review_pending:items.reduce((n,i)=>n+[...(i.snapshot?.tax_exemption?.ot?.lines??[]),...(i.snapshot?.tax_exemption?.night?.lines??[])].filter(l=>l.status==='pending_review').length,0),
 ot_review_pending_amount:items.reduce((a,i)=>a+Number(i.snapshot?.tax_exemption?.ot?.pending_review||0)+Number(i.snapshot?.tax_exemption?.night?.pending_review||0),0),
 night_review_pending:items.reduce((n,i)=>n+(i.snapshot?.tax_exemption?.night?.lines??[]).filter(l=>l.status==='pending_review').length,0)};}
