import {all, bulk, count, audit, withTransaction, lockDemoSeed, insert, update} from './db.mjs';
import {hashPassword, periodBounds, fail, PROJECT_START} from './auth.mjs';
import { annualLeaveEntitlement } from './periods.mjs';
import { payrollPolicies2026 } from './calculations/policies-2026.mjs';
import { seedDemoHistory, assertDemoEnvironment } from './demo-history.mjs';

export async function bootstrapDemo({history=true, asOf}={}){
 assertDemoEnvironment(); // never create sample people/accounts on a real system

 return withTransaction(async()=>{
  await lockDemoSeed();
  if(await count('users')>0)fail(409,'Đã có tài khoản, không cho tạo lại dữ liệu.');
  const deps=await bulk('departments',[
    {name:'Phòng Hành chính',block:'office'}, {name:'Phòng Nhân sự',block:'office'},
    {name:'Phòng Kế toán',block:'office'}, {name:'Phân xưởng 1',block:'production'},
    {name:'Phân xưởng 2',block:'production'}, {name:'Ban Giám đốc',block:'office'}]);
  const vnNames=['Nguyễn Văn Minh','Trần Thị Lan','Lê Quốc Hùng','Phạm Ngọc Anh','Hoàng Văn Nam','Vũ Thị Hoa','Đỗ Quang Hải','Bùi Thu Hà','Đặng Tiến Dũng','Nguyễn Hải Yến','Trịnh Văn Bình','Phan Kim Ngân'];
  const employees=Array.from({length:200},(_,i)=>{
    const office=i<65;
    // Demo pay grades. The two executive accounts refer to these same employee records.
    const executive=i===0?'Giám đốc':i===1?'Giám đốc tài chính':null;
    const dept=executive?deps[5]:office?[deps[0],deps[1],deps[2],deps[5]][i%4]:[deps[3],deps[4]][i%2];
    const salary=i===0?35000000:i===1?30000000:office?12000000:9500000;
    return {code:`${office?'NV':'SX'}${String(office?i+1:i-64).padStart(3,'0')}`,
      full_name:vnNames[i%vnNames.length]+' '+String(i+1),gender:i%3?'Nam':'Nữ',dob:'1995-01-15',
      phone:null,email:null,position:executive??(office?'Nhân viên':'Công nhân'),department_id:dept.id,
      department:dept.name,block:dept.block,hired_on:history?({190:'2026-07-01',191:'2026-07-01',192:'2026-07-01',193:'2026-07-01',194:'2026-07-01',195:'2026-09-01',196:'2026-08-03',197:'2026-05-01',198:'2026-06-01'}[i]??'2022-01-01'):'2022-01-01',
      status:history&&i===199?'resigned':'active',resigned_on:history&&i===199?'2026-08-12':null,
      work_type:history&&[197,198].includes(i)?'part_time':'full_time',minimum_wage_region:i%4+1,
      ot_regime:!office&&i%20===7?'weekly':'daily', // mặc định theo ngày; một số hồ sơ sản xuất theo tuần
      base_salary:salary,insurance_salary:salary,dependents:history&&i%11===0?1:0,avatar_url:null};
  });
  // Tài khoản demo khớp phòng ban và chức danh với vai trò: HR thuộc Phòng Nhân sự, Kế toán thuộc Phòng Kế toán,
  // Trưởng phòng/Quản đốc là người quản lý trực tiếp của phòng/xưởng mình (không ai quản lý phòng Ban Giám đốc).
  const accountPlacement={NV003:[deps[1],'Chuyên viên nhân sự'],NV004:[deps[2],'Kế toán tiền lương'],NV005:[deps[0],'Trưởng phòng Hành chính'],
    NV006:[deps[1],'Chuyên viên nhân sự'],NV007:[deps[2],'Kế toán viên'],NV008:[deps[0],'Phó phòng Hành chính'],NV011:[deps[2],'Trưởng phòng Kế toán'],
    NV014:[deps[1],'Trưởng phòng Nhân sự'],SX001:[deps[4],'Quản đốc Phân xưởng 2'],SX002:[deps[3],'Quản đốc Phân xưởng 1']};
  for(const e of employees){const p=accountPlacement[e.code];if(p){e.department_id=p[0].id;e.department=p[0].name;e.block=p[0].block;e.position=p[1];}}
  const teamCounts=new Map();
  for(const e of employees.filter(e=>e.block==='production')){const n=teamCounts.get(e.department_id)??0;teamCounts.set(e.department_id,n+1);e.production_team=`Tổ ${Math.floor(n/20)+1}`;}
  const inserted=await bulk('employees',employees);
  const byCode=Object.fromEntries(inserted.map(e=>[e.code,e]));
  const roles=[
    ['admin','Quản trị hệ thống','admin',null], ['ceo1','Giám đốc','director','NV001'],
    ['cfo1','Giám đốc tài chính','director','NV002'],['hr1','Chuyên viên nhân sự','hr','NV003'],
    ['acc1','Kế toán tiền lương','accountant','NV004'],['head1','Trưởng phòng','dept_head','NV005'],
    ['fm1','Quản đốc phân xưởng','foreman','SX001'],['nv010','Nhân viên văn phòng','office_staff','NV010'],
    ['sx010','Công nhân sản xuất','worker','SX010'],
    ['hr2','Nhân sự 2','hr','NV006'],['acc2','Kế toán 2','accountant','NV007'],
    ['head2','Phó phòng Hành chính','dept_head','NV008'],['head3','Trưởng phòng Kế toán','dept_head','NV011'],['head4','Trưởng phòng Nhân sự','dept_head','NV014'],['fm2','Quản đốc 2','foreman','SX002']
  ];
  const hashed=hashPassword('Demo@12345678');
  const accounts=await bulk('users',roles.map(([username,full_name,role,code])=>({username,full_name,role,
     employee_id:byCode[code]?.id??null,password_hash:hashed,is_active:true,is_locked:false,avatar_url:null,failed_attempts:0,last_login:null})));
  const policies=await bulk('policies',[
    {kind:'config',version:1,effective_from:PROJECT_START,standard_days_mode:'calendar',...(history?{demo_attendance_model:'calendar-schedule'}:{}),demo_late_policy:true,office_work_days:[1,2,3,4,5,6],ot_mult_weekday:1.5,ot_mult_weekly_off:2,ot_mult_holiday:3,night_allowance_rate:30,grace_per_month:3,ot_limit_month_hours:40,ot_limit_year_hours:200,note:'MẪU DEMO, KHÔNG DÙNG CHI TRẢ LƯƠNG THỰC TẾ. Công chuẩn theo lịch làm việc; phạt đi muộn chỉ mô phỏng SRS; không áp dụng chi trả thật (Điều 127 BLLĐ).'},
    // Chỉ nạp các phiên bản còn hiệu lực từ ngày bắt đầu dự án (01/07/2026); bản trước đó giữ trong policies-2026.mjs để tham chiếu.
    ...payrollPolicies2026.filter(p=>!p.effective_to||p.effective_to>=PROJECT_START)
  ]);
  const shifts=await bulk('shifts',[
    {code:'HC',name:'Hành chính',start:'08:00',end:'17:30',crosses_midnight:false,break_minutes:90,block:'office',is_active:true},
    {code:'CA1',name:'Ca 1',start:'06:00',end:'14:00',crosses_midnight:false,break_minutes:30,block:'production',is_active:true},
    {code:'CA2',name:'Ca 2',start:'14:00',end:'22:00',crosses_midnight:false,break_minutes:30,block:'production',is_active:true},
    {code:'CA3',name:'Ca 3',start:'22:00',end:'06:00',crosses_midnight:true,break_minutes:45,block:'production',is_active:true}
  ]);
  if(history){
    const {annualUsed,...result}=await seedDemoHistory({employees:inserted,accounts,departments:deps,shifts,policies,asOf});
    // phép năm theo tỷ lệ tháng làm việc trong năm (Điều 113 BLLĐ, Điều 66 NĐ 145/2020)
    await bulk('leave_balance',inserted.map(e=>{const used=annualUsed.get(`${e.id}:2026`)??0,total=annualLeaveEntitlement(e,2026);return {employee_id:e.id,year:2026,total,used,remaining:total-used};}));
    await audit(null,'demo.bootstrap','Dữ liệu lịch sử demo từ 01/07/2026 (ngày bắt đầu dự án) đến ngày khởi tạo');
    return {ok:true,employees:inserted.length,accounts:roles.length,...result};
  }
  const now=new Date();const y=now.getFullYear(),m=now.getMonth()+1;
  const months=[m-1<=0?[y-1,12]:[y,m-1],[y,m],m+1>12?[y+1,1]:[y,m+1]];
  await bulk('periods',months.map(([year,month])=>({year,month,...periodBounds(year,month),status:'open',confirmed_departments:[]})));
  await bulk('leave_balance',inserted.map(e=>{const total=annualLeaveEntitlement(e,y);return {employee_id:e.id,year:y,total,used:0,remaining:total};}));
  const past=new Date(Date.now()-86400000);const work_date=past.toISOString().slice(0,10);
  await bulk('attendance',inserted.slice(0,120).map((e,i)=>({employee_id:e.id,work_date,shift:e.block==='office'?'HC':['CA1','CA2','CA3'][i%3],
     check_in:e.block==='office'?'08:00':'06:00',check_out:e.block==='office'?'17:30':'14:00',worked_hours:8,late_minutes:i%13===0?12:0,late_level:i%13===0?1:0,work_day:1,deduction_day:0,status:i%13===0?'late':'present',locked:false,note:'Dữ liệu demo'})));
  // Historic demo attendance for a previous period, so approved payroll can be exercised after managers confirm + HR lock.
  const [prevYear,prevMonth]=months[0];const histStart=`${prevYear}-${String(prevMonth).padStart(2,'0')}-01`;
  const hist=[];
  for(let day=0;day<20;day++){
    const work_date=new Date(Date.parse(histStart+'T00:00:00Z')+day*86400000).toISOString().slice(0,10);
    for(const e of inserted){
      const shift=e.block==='office'?'HC':['CA1','CA2','CA3'][e.id%3];
      hist.push({employee_id:e.id,work_date,shift,check_in:e.block==='office'?'08:00':'06:00',
       check_out:e.block==='office'?'17:30':'14:00',worked_hours:8,late_minutes:0,late_level:0,
       work_day:1,deduction_day:0,status:'present',locked:false,note:'Dữ liệu chấm công mô phỏng để kiểm tra quy trình kỳ cũ'});
    }
  }
  for(let i=0;i<hist.length;i+=500)await bulk('attendance',hist.slice(i,i+500));
  await audit(null,'demo.bootstrap','200 nhân viên, 15 tài khoản');
  return {ok:true,employees:inserted.length,accounts:roles.length,temporary_password:'Demo@12345678',note:'Chỉ dành cho môi trường trình diễn.'};
 });
}

// CLI only: explicit opt-in, demo contracts and accounts required. Never overwrite existing periods.
export async function extendDemoHistory({asOf}={}) {
 assertDemoEnvironment();
 if(process.env.HRPAYROLL_ALLOW_DEMO_BACKFILL!=='YES') fail(403,'Chỉ cho phép database demo đã xác nhận');
 return withTransaction(async()=>{
  await lockDemoSeed();
  const [employees,accounts,departments,shifts,policies,contracts]=await Promise.all(['employees','users','departments','shifts','policies','contracts'].map(all));
  if(!employees.length||!contracts.length||contracts.some(c=>!String(c.contract_no).startsWith('DEMO-'))||!['hr1','acc1','ceo1'].every(n=>accounts.some(a=>a.username===n))) fail(409,'Không xác nhận được dữ liệu demo; không thay đổi database');
  const {annualUsed,...result}=await seedDemoHistory({employees,accounts,departments,shifts,policies,asOf,resume:true});
  const balances=await all('leave_balance');
  const leaves=await all('leave');
  for(const e of employees) for(const year of new Set(leaves.filter(l=>l.employee_id===e.id&&l.kind==='annual'&&l.status==='approved').map(l=>Number(l.start_date.slice(0,4))))) {
   const used=leaves.filter(l=>l.employee_id===e.id&&l.kind==='annual'&&l.status==='approved'&&l.start_date.startsWith(String(year))).reduce((n,l)=>n+Number(l.days),0);
   const old=balances.find(b=>b.employee_id===e.id&&b.year===year);
   if(!old){const total=annualLeaveEntitlement(e,year);await insert('leave_balance',{employee_id:e.id,year,total,used,remaining:total-used});}
   else if(used>old.used&&used<=old.total) await update('leave_balance',old.id,{used,remaining:old.total-used});
  }
  await audit(null,'demo.extend','Bổ sung bản ghi demo còn thiếu; bảo toàn kỳ đã khóa',null,result);
  return result;
 });
}
