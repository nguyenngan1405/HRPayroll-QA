// Intentionally failing acceptance probes. A nonzero exit means unresolved legal gaps.
import {calculateEmployeePayroll as calc,progressiveTax} from '../03_BACKEND_API/lib/payroll.mjs';
const e={id:1,code:'NV001',full_name:'Test',base_salary:26000000,insurance_salary:10000000,dependents:0};
const period={year:2026,month:10,start:'2026-09-26',end:'2026-10-25'};
const taxPolicy={personal_deduction:15500000,dependent_deduction:6200000,brackets:[[10000000,5],[30000000,10],[60000000,20],[100000000,30],[null,35]]};
const run=(opts={})=>calc({employee:e,period,attendance:[{work_day:1}],config:{standard_days:26,late_fine_enabled:false,late_fine_amount:30000},taxPolicy,...opts});
const probes=[
 ['No punitive late fine',run({attendance:[{work_day:1,late_level:1}]}).other_deduction,0],
 ['Hourly wage 100000 x 8 hours',run({contracts:[{id:1,employee_id:1,status:'active',start_date:'2026-01-01',salary:100000,pay_unit:'hour'}]}).work_pay,800000],
 ['Separate 20-day probation: no mandatory BHXH for this scenario',run({contracts:[{id:1,employee_id:1,status:'active',kind:'probation',start_date:'2026-10-06',end_date:'2026-10-25',salary:26000000}]}).bhxh,0],
 ['Missing tax policy must block calculation',(()=>{try{run({taxPolicy:{},attendance:Array.from({length:26},()=>({work_day:1}))});return 'accepted'}catch{return 'blocked'}})(),'blocked'],
 ['2026 tax calculation with correct supplied brackets at taxable 30m',progressiveTax(30000000,taxPolicy.brackets),2500000]
];
let open=0;for(const [name,actual,expected] of probes){const pass=actual===expected;open+=!pass;console.log(`${pass?'PASS':'OPEN'} | ${name} | actual=${actual} | expected=${expected}`)}
console.log(`${open} unresolved / ${probes.length} probes`);process.exitCode=open?1:0;
