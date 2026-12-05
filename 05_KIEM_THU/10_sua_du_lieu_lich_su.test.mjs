import test from 'node:test';
import assert from 'node:assert/strict';
import {missingRows,missingPublishedSlips} from '../03_BACKEND_API/lib/calculations/history-repair.mjs';
test('existing records win and proposed duplicates are ignored',()=>{assert.deepEqual(missingRows([{id:1}],[{id:1},{id:2},{id:2}],r=>r.id),[{id:2}]);});
test('only missing published slips are restored, never recalculated',()=>{const run={id:7,year:2026,month:10,status:'published'};const items=[{id:1,run_id:7,employee_id:3},{id:2,run_id:7,employee_id:4},{id:3,run_id:8,employee_id:4}];const slips=[{payroll_item_id:1}];const missing=missingPublishedSlips(run,items,slips);assert.deepEqual(missing,[{payroll_item_id:2,employee_id:4,run_id:7,year:2026,month:10}]);assert.deepEqual(missingPublishedSlips(run,items,[...slips,...missing]),[]);assert.deepEqual(missingPublishedSlips({...run,status:'approved'},items,[]),[]);});
