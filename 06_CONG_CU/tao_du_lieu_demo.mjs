// Run on a NEW DEMO database after SQL schema setup. Direct DB access only from the operator machine.
import { bootstrapDemo, extendDemoHistory } from '../03_BACKEND_API/lib/seed.mjs';
import {databaseHealth,count} from '../03_BACKEND_API/lib/db.mjs';
if(!process.env.SUPABASE_DATABASE_URL)throw Error('Please set SUPABASE_DATABASE_URL securely in current Terminal');
try {
 await databaseHealth();
 const result=process.argv.includes('--extend')?await extendDemoHistory():await bootstrapDemo({history:true});
 console.log('DEMO INITIALIZED:', JSON.stringify(result));
}catch(err){console.error('Demo seed error:',err.message);process.exitCode=1;}
