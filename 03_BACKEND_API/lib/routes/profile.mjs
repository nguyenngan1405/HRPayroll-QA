import { all, update } from '../db.mjs';
import { fail, publicUser, hashPassword, checkPassword } from '../auth.mjs';
import { str, recordAvatar, makeAudit } from '../http-helpers.mjs';

export default async function handle(ctx) {
 const { path, method, body, user }=ctx;
 if(path==='/auth/me'&&method==='GET')return publicUser(user,await all('employees'));
 if(path==='/auth/change-password'&&method==='POST'){
   if(!checkPassword(String(body.old_password||''),user.password_hash))fail(400,'Mật khẩu cũ không đúng');
   if(str(body.new_password).length<10)fail(400,'Mật khẩu mới ít nhất 10 ký tự');
   await update('users',user.id,{password_hash:hashPassword(body.new_password),token_version:Number(user.token_version||0)+1});await makeAudit(user,'password.change');return {ok:true};
 }
 if(path==='/auth/me/avatar'&&method==='PUT')return recordAvatar(user,user.employee_id,body.data_uri);
}
