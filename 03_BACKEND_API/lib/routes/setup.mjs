import { one, databaseHealth } from '../db.mjs';
import { fail } from '../auth.mjs';
import { bootstrapDemo } from '../seed.mjs';
import { is } from '../http-helpers.mjs';

export default async function handle(ctx) {
 const { req, path, method, body }=ctx;
 if(method==='GET'&&path==='/health'){
   // report the real schema state; 503 when the database is reachable but not upgraded to what this build needs.
   const h=await databaseHealth();
   const out={status:h.schema_ready?'ok':'schema_not_ready',mode:'relational',database:'postgresql',...h};
   if(!h.schema_ready)return new Response(JSON.stringify({...out,detail:'Database chưa chạy đủ migration (xem 03_HUONG_DAN_TRIEN_KHAI.md)'}),{status:503,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
   return out;}
 if(path==='/setup/bootstrap'&&method==='POST'){
   const secret=process.env.HRPAYROLL_SETUP_KEY;if(!secret||secret.length<24)fail(503,'Chưa thiết lập HRPAYROLL_SETUP_KEY');
   const supplied=req.headers.get('x-setup-key')||'';
   // Public request has no access to the actual key. The endpoint is one-time only.
   if(!supplied||supplied!==secret)fail(403,'Mã khởi tạo không đúng');
   // Demo environment only (checked in bootstrapDemo). history=false gives open periods for lifecycle tests.
   const result=await bootstrapDemo({history:body?.history!==false});return result;
 }
}
