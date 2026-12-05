import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

test('CSV walks pages, preserves filter and Vietnamese UTF-8, and neutralizes formula-like texts',async()=>{
 const source=await fs.readFile(new URL('../04_FRONTEND_WEB/src/lib/downloadCsv.ts',import.meta.url),'utf8');
 const code=stripTypeScriptTypes(source.replace('import { api } from "./api";','const api = globalThis.csvTestApi;'));
 const queries=[];
 const fixture=Array.from({length:405},(_,id)=>({name:id===0?'Nguyễn Ngân, "Kế toán"':id===1?' \t=1+1':'Nhân viên '+id,amount:id===1?-5000:10000}));
 globalThis.csvTestApi=async path=>{
   const params=new URL(path,'https://fixture.example').searchParams;
   queries.push(params);
   const start=(Number(params.get('page'))-1)*Number(params.get('page_size'));
   return {items:fixture.slice(start,start+Number(params.get('page_size'))),total:fixture.length};
 };
 const create=URL.createObjectURL,revoke=URL.revokeObjectURL,doc=globalThis.document;
 let output,clicked=false;
 URL.createObjectURL=blob=>{output=blob;return 'blob:csv-test';};
 URL.revokeObjectURL=()=>{};
 globalThis.document={createElement:()=>({click:()=>{clicked=true;}})};
 try{
   const {downloadCsv}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
   await downloadCsv('/attendance',new URLSearchParams({period:'2026-11',department_id:'3'}),'fixture.csv',['Tên','Tiền'],['name','amount']);
   assert.ok(clicked);
   assert.deepEqual(queries.map(q=>q.get('page')),['1','2','3']);
   assert.ok(queries.every(q=>q.get('period')==='2026-11'&&q.get('department_id')==='3'));
   const bytes=Buffer.from(await output.arrayBuffer());
   assert.deepEqual([...bytes.subarray(0,3)],[239,187,191]);
   const csv=bytes.toString('utf8');
   assert.equal(csv.split('\r\n').length,406);
   assert.ok(csv.includes('"Nguyễn Ngân, ""Kế toán"""'));
   assert.ok(csv.includes('"\' \t=1+1","-5000"'));
   assert.equal(csv.split('\r\n').slice(1).reduce((sum,row)=>sum+Number(row.match(/"(-?\d+)"$/)[1]),0),4035000);
 }finally{
   URL.createObjectURL=create;URL.revokeObjectURL=revoke;
   globalThis.document=doc;delete globalThis.csvTestApi;
 }
});
