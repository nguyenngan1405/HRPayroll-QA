import { update, personalPublishedPayslips, withTransaction, lockRow } from '../db.mjs';
import { requireRole, fail, hashPassword, checkPassword } from '../auth.mjs';
import { makeAudit } from '../http-helpers.mjs';

export default async function handle(ctx) {
 const { req, path, method, body, user }=ctx;
 // Fast employee payslip/PIN endpoints: do not load all employees or all payroll tables.
 // They only read the authenticated user and the rows needed for this action.
 if(path==='/payroll/pin/status'&&method==='GET'){
   requireRole(user,'payslip.view_self');
   return {has_pin:!!user.payslip_pin_hash,employee_linked:!!user.employee_id};
 }
 if(path==='/payroll/pin'&&method==='POST'){
   requireRole(user,'payslip.view_self');
   if(!/^\d{6}$/.test(String(body.pin||'')))fail(422,'PIN gồm đúng 6 chữ số');
   if(!checkPassword(String(body.password||''),user.password_hash))fail(403,'Mật khẩu không đúng');
   await update('users',user.id,{payslip_pin_hash:hashPassword(body.pin),pin_attempts:0,pin_locked_until:null});
   await makeAudit(user,'payslip.pin.set');
   return {ok:true};
 }
 if(path==='/payroll/my-payslips'&&method==='GET'){
   requireRole(user,'payslip.view_self');
   const pin=req.headers.get('x-payslip-pin')||'';
   const result=await withTransaction(async()=>{
     const current=await lockRow('users',user.id);
     if(!current||current.is_locked||current.is_active===false||
       Number(current.token_version||0)!==Number(user.token_version||0))fail(401,'Phiên đăng nhập đã bị thu hồi');
     if(!current.employee_id)fail(403,'Tài khoản chưa liên kết hồ sơ nhân viên');
     if(!current.payslip_pin_hash)fail(428,'Bạn chưa đặt mã PIN');
     const now=Date.now();
     if(current.pin_locked_until&&now<Date.parse(current.pin_locked_until))fail(429,'Bạn đã nhập sai PIN quá nhiều lần');
     if(!/^\d{6}$/.test(pin)||!checkPassword(pin,current.payslip_pin_hash)){
       const attempts=(current.pin_locked_until?0:Number(current.pin_attempts||0))+1;
       await update('users',current.id,{pin_attempts:attempts,pin_locked_until:attempts>=5?new Date(now+15*60000).toISOString():null});
       return null;
     }
     if(current.pin_attempts||current.pin_locked_until)await update('users',current.id,{pin_attempts:0,pin_locked_until:null});
     return current.employee_id;
   });
   // Report the error after commit so the failed attempt survives.
   if(result===null)fail(403,'PIN không đúng');
   return personalPublishedPayslips(result);
 }
}
