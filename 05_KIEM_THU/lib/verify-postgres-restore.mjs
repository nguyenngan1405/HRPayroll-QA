import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import postgres from 'postgres';

export async function verifyPostgresRestore(sourceUrl, targetUrl, pgBin){
 const directory=await mkdtemp(path.join(tmpdir(),'hrp-restore-'));
 const archive=path.join(directory,'backup.dump');
 const command=(name,args)=>{
   const result=spawnSync(path.join(pgBin,name),args,{encoding:'utf8',timeout:120000});
   if(result.status!==0)throw new Error(result.stderr||result.error?.message||name+' failed');
 };
 const fingerprint=async url=>{
   const sql=postgres(url,{max:1,onnotice:()=>{}});
   try{
     const tables=await sql`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'hrp_%' ORDER BY tablename`;
     const checks={};
     for(const {tablename} of tables){
       const [row]=await sql`SELECT count(*)::int AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, E'\\n' ORDER BY to_jsonb(t)::text),'')) AS checksum FROM ${sql('public.'+tablename)} t`;
       checks[tablename]=row;
     }
     return checks;
   }finally{await sql.end();}
 };
 try{
   command('pg_dump',['--format=custom','--file',archive,sourceUrl]);
   command('pg_restore',['--exit-on-error','--single-transaction','--dbname',targetUrl,archive]);
   const expected=await fingerprint(sourceUrl),actual=await fingerprint(targetUrl);
   assert.deepEqual(actual,expected);
   for(const table of ['contracts','attendance','payroll_runs','payroll_items','payslips','audit'])assert.ok(actual['hrp_'+table].rows>0,table);
   return Object.fromEntries(Object.entries(actual).map(([table,value])=>[table,value.rows]));
 }finally{await rm(directory,{recursive:true,force:true});}
}
