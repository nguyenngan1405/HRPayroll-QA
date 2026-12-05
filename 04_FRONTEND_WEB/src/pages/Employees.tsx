import TaxInsuranceProfile from "../components/TaxInsuranceProfile";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Users, Building2, Factory, UserCheck, UserX, Plus, X, ReceiptText } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dmy, vnd } from "../lib/format";
import { PhotoUpload } from "../components/PhotoUpload";
import { Avatar, Badge, Card, Kpi, PageHeader, Pagination, State, Table } from "../components/ui";

const initial = { code:"", full_name:"", gender:"Nam", dob:"", phone:"", email:"", position:"Nhân viên", department_id:"", hired_on:new Date().toISOString().slice(0,10), base_salary:"0", insurance_salary:"0", dependents:"0", work_type:"full_time" };
const money = (n:any) => `${vnd(Number(n||0))} đ`;
const regimeLabel:Record<string,string> = {daily:"Theo ngày (OT ≤ 50% giờ làm bình thường/ngày)",weekly:"Theo tuần (giờ bình thường + OT ≤ 12 giờ/ngày)"};
// chế độ giờ làm để xét giới hạn làm thêm theo ngày. Hồ sơ cũ chưa có giá trị hiển thị "Chờ xác nhận".
function WorkRegime({emp,canEdit}:{emp:any;canEdit:boolean}){
  const qc=useQueryClient();const [msg,setMsg]=useState("");
  const save=useMutation({mutationFn:(ot_regime:string)=>api<any>(`/employees/${emp.id}/work-regime`,{method:"PUT",body:{ot_regime,basis:ot_regime==="weekly"?(window.prompt("Căn cứ áp dụng chế độ theo tuần (lịch làm việc công ty):")??""):"Mặc định theo ngày"}}),
    onSuccess:()=>{setMsg("Đã lưu chế độ giờ làm");qc.invalidateQueries({queryKey:["emp",emp.id]});},onError:(e:Error)=>setMsg(e.message)});
  return <div className="flex flex-col gap-1 border-t pt-2" data-testid="work-regime"><div className="flex justify-between gap-3"><span className="text-slate-500">Chế độ giờ làm</span><span className={`text-right font-medium ${emp.ot_regime?"":"text-amber-700"}`}>{emp.ot_regime?regimeLabel[emp.ot_regime]:"Chờ xác nhận"}</span></div>
    {canEdit&&<select aria-label="Chế độ giờ làm" className="input" value={emp.ot_regime??""} onChange={e=>e.target.value&&save.mutate(e.target.value)}><option value="">— Chọn chế độ —</option><option value="daily">Theo ngày</option><option value="weekly">Theo tuần (theo lịch công ty)</option></select>}
    {msg&&<span className="text-xs text-slate-500">{msg}</span>}</div>;
}
function EmploymentActions({ employee, departments }: { employee: any; departments: {id:number;name:string}[] }) {
  const qc = useQueryClient();
  const [action, setAction] = useState("resign");
  const [date, setDate] = useState("");
  const [department, setDepartment] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const mutation = useMutation({
    mutationFn: () => api<any>(`/employees/${employee.id}/${action}`, { method:"POST", body:{
      ...(date ? { effective_date:date } : {}), ...(action==="transfer" && department ? { department_id:Number(department) } : {}), reason,
    }}),
    onSuccess: result => {
      setMessage(result.status==="pending_resignation" ? `Đã ghi nhận ngày làm việc cuối ${dmy(result.resigned_on)}` :
        result.status==="scheduled" ? `Đã lên lịch chuyển phòng ${dmy(result.effective_date)}` :
        result.status==="applied" ? "Đã chuyển phòng" : "Đã hoàn tất hồ sơ nghỉ việc");
      qc.invalidateQueries({queryKey:["emp",employee.id]});
      qc.invalidateQueries({queryKey:["emps"]});
    },
    onError: error => setMessage(error.message),
  });
  return <Card title="Nghỉ việc và chuyển phòng">
    <form className="grid gap-2 text-sm" onSubmit={event=>{event.preventDefault();mutation.mutate();}}>
      <label>Nghiệp vụ <select className="input w-full" value={action} onChange={event=>{setAction(event.target.value);setMessage("");}}>
        <option value="resign">Ghi nhận nghỉ việc</option><option value="transfer">Chuyển phòng ban</option>
      </select></label>
      {action==="transfer" && <label>Phòng ban mới <select className="input w-full" value={department} onChange={event=>setDepartment(event.target.value)}>
        <option value="">Dùng lịch chuyển đã ghi nhận</option>{departments.filter(d=>d.id!==employee.department_id).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
      </select></label>}
      <label>{action==="resign" ? "Ngày làm việc cuối" : "Ngày hiệu lực"} <input className="input w-full" type="date" value={date} onChange={event=>setDate(event.target.value)} /></label>
      {action==="resign" && <label>Lý do <input className="input w-full" value={reason} onChange={event=>setReason(event.target.value)} /></label>}
      <button className="btn-primary" disabled={mutation.isPending}>Lưu thay đổi</button>
      {message && <p role="status">{message}</p>}
    </form>
  </Card>;
}
const statusLabel:Record<string,string> = {calculated:"Đã tính – chưa gửi duyệt",pending_approval:"Chờ Giám đốc duyệt",approved:"Đã duyệt – chưa phát hành",rejected:"Bị từ chối",published:"Đã phát hành"};
const amountFields:[string,string][] = [["work_pay","Lương ngày công"],["ot_pay","Tiền tăng ca (OT)"],["allowance","Phụ cấp (tổng)"],["bonus","Tiền thưởng"],["gross","TỔNG THU NHẬP"],["bhxh","BHXH người lao động"],["bhyt","BHYT người lao động"],["bhtn","BHTN người lao động"],["tax","Thuế TNCN"],["other_deduction","Các khấu trừ khác"],["total_deduction","TỔNG KHẤU TRỪ"],["net","THỰC NHẬN"]];
export default function Employees() {
  const {can,user,updateAvatar}=useAuth(); const qc=useQueryClient();
  const [page,setPage]=useState(1), [q,setQ]=useState(()=>new URLSearchParams(location.search).get("q")??""), [block,setBlock]=useState(""), [sel,setSel]=useState<any>(null);
  const [adding,setAdding]=useState(false), [form,setForm]=useState({...initial}), [error,setError]=useState(""),[notice,setNotice]=useState("");
  const [year,setYear]=useState("all"),[chosen,setChosen]=useState<string|null>(null);
  const det=useQuery({queryKey:["emp",sel?.id],enabled:!!sel,queryFn:()=>api<any>(`/employees/${sel.id}`)});
  const r=useQuery({queryKey:["emps",page,q,block],queryFn:()=>api<any>(`/employees?page=${page}&q=${encodeURIComponent(q)}&block=${block}`)});
  const deps=useQuery({queryKey:["emp-departments"],enabled:adding||(!!sel&&can("employee.manage")),queryFn:()=>api<{id:number;name:string;block:string}[]>("/employees/departments")});
  const history=useQuery({queryKey:["employee-payroll-history",sel?.id],enabled:!!sel&&can("payroll.view"),queryFn:()=>api<any>(`/employees/${sel.id}/payroll-history`)});
  const create=useMutation({mutationFn:()=>api<any>("/employees",{method:"POST",body:{...form,code:form.code.trim().toUpperCase(),department_id:Number(form.department_id),dob:form.dob||null,phone:form.phone||null,email:form.email||null,base_salary:Number(form.base_salary),insurance_salary:Number(form.insurance_salary),dependents:Number(form.dependents)}}),onSuccess:(e:any)=>{setAdding(false);setError("");setNotice(`Đã tạo hồ sơ ${e.code}. Admin có thể cấp tài khoản cho nhân viên này. HR cần bổ sung hợp đồng để tính lương.`);setForm({...initial});setSel(e);qc.invalidateQueries({queryKey:["emps"]});qc.invalidateQueries({queryKey:["unlinked-employees"]});},onError:(e:Error)=>setError(e.message)});
  const s=r.data?.stats;
  const hist=history.data?.entries||[];
  const years=[...new Set<number>(hist.map((x:any)=>Number(x.year)))].sort((a,b)=>b-a);
  const filtered=hist.filter((x:any)=>year==="all"||String(x.year)===year);
  const active=filtered.find((x:any)=>`${x.year}-${x.month}`===chosen)??filtered[0];
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><PageHeader icon={<Users/>} title="Quản lý nhân sự" sub="Quản lý hồ sơ nhân viên, hợp đồng và lịch sử lương theo kỳ" />{can("employee.manage")&&<button className="btn-primary" onClick={()=>{setError("");setAdding(true);}}><Plus size={17}/> Thêm nhân viên</button>}</div>
    {notice&&<div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
    {s&&<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"><Kpi icon={<Users/>} label="Tổng nhân viên" value={s.total}/><Kpi icon={<Building2/>} label="Khối văn phòng" value={s.office}/><Kpi icon={<Factory/>} label="Khối sản xuất" value={s.production} tone="green"/><Kpi icon={<UserCheck/>} label="Đang làm việc" value={s.active} tone="green"/><Kpi icon={<UserX/>} label="Nghỉ việc" value={s.resigned} tone="red"/></div>}
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_390px]">
      <Card title={`Danh sách nhân viên (${r.data?.total??0})`} right={<div className="flex gap-2"><input className="input w-52" placeholder="Tìm mã, tên, email..." value={q} onChange={e=>{setQ(e.target.value);setPage(1);}}/><select className="input" value={block} onChange={e=>{setBlock(e.target.value);setPage(1);}}><option value="">Tất cả khối</option><option value="office">Văn phòng</option><option value="production">Sản xuất</option></select></div>}>
        <State loading={r.isLoading} error={r.error} empty={r.data?.items.length===0}/>{r.data&&<><div className="overflow-x-auto"><Table head={["Mã NV","Họ tên","Phòng ban","Chức vụ","Khối","Ngày vào","Trạng thái"]}>{r.data.items.map((e:any)=><tr key={e.id} onClick={()=>{setSel(e);setYear("all");setChosen(null);}} className={`cursor-pointer hover:bg-brand-50 ${sel?.id===e.id?"bg-brand-50":""}`}><td>{e.code}</td><td className="font-medium"><Avatar name={e.full_name} src={e.avatar_url}/> {e.full_name}</td><td>{e.department}</td><td>{e.position}</td><td>{e.block==="office"?"Văn phòng":"Sản xuất"}</td><td>{dmy(e.hired_on)}</td><td><Badge s={e.status}/></td></tr>)}</Table></div><Pagination page={page} total={r.data.total} size={10} onPage={setPage}/></>}
      </Card>
      <div className="space-y-4"><Card title="Thông tin nhân viên">{!sel||!det.data?<p className="text-sm text-slate-500">Chọn một nhân viên để xem chi tiết.</p>:(()=>{const d=det.data,c=d.contract;return <div className="space-y-2 text-sm"><div className="text-center"><PhotoUpload name={d.full_name} src={d.avatar_url} endpoint={`/employees/${d.id}/avatar`} onDone={photo=>{setSel((old:any)=>({...old,avatar_url:photo}));qc.setQueryData(["emp",d.id],(old:any)=>({...old,avatar_url:photo}));qc.invalidateQueries({queryKey:["emps"]});if(user?.employee_id===d.id)updateAvatar(photo);}}/><div className="mt-2"><strong>{d.full_name} ({d.code})</strong></div><div><Badge s={d.status}/></div></div>{([['Giới tính',d.gender],['Ngày sinh',d.dob?dmy(d.dob):(d.dob===undefined?'Không thuộc quyền xem':'Chưa cập nhật')],['Điện thoại',d.phone||'—'],['Email',d.email||'—'],['Phòng ban',d.department],['Chức vụ',d.position],['Ngày vào làm',dmy(d.hired_on)],['Hình thức',d.work_type==='part_time'?'Part-time':'Toàn thời gian']] as any[]).map(([k,v])=><div key={k} className="flex justify-between gap-3"><span className="text-slate-500">{k}</span><span className="text-right font-medium">{v}</span></div>)}{d.ot_regime!==undefined&&<WorkRegime emp={d} canEdit={can("employee.manage")}/>}{d.base_salary!==undefined&&<div className="mt-3 rounded-lg bg-blue-50 p-3"><strong>Hợp đồng và đơn giá</strong>{c?<div className="mt-2 space-y-1"><div>{c.kind_label}: {dmy(c.start)} → {c.end?dmy(c.end):'Không thời hạn'}</div><div>Lương hợp đồng: <strong>{money(c.salary)}</strong></div><div>Đơn giá ngày: {money(d.daily_rate)}</div><div>Đơn giá giờ: {money(d.hourly_rate)}</div><div>BHXH bắt buộc: {c.insured?'Có':'Không'} · Thuế: {c.tax_mode==='progressive'?'Lũy tiến':'Theo cấu hình'}</div></div>:<p className="mt-2 text-amber-700">Chưa có hợp đồng hiệu lực. Cần cập nhật hợp đồng trước khi tính lương.</p>}</div>}</div>})()}</Card>
      {sel&&det.data?.block==="production"&&<Card title="Tổ sản xuất"><p className="text-sm">{det.data.production_team||"Chưa xếp tổ"}</p>{can("employee.manage")&&<button className="btn-outline mt-2" onClick={async()=>{const team=window.prompt("Tên tổ sản xuất",det.data.production_team||"");if(team===null)return;try{await api(`/employees/${sel.id}/production-team`,{method:"PUT",body:{production_team:team}});qc.invalidateQueries();}catch(e){setError(e instanceof Error?e.message:String(e));}}}>Cập nhật tổ</button>}</Card>}
      {sel&&can("tax.profile")&&<TaxInsuranceProfile key={sel.id} employeeId={sel.id}/> }
      {sel&&det.data&&can("employee.manage")&&<EmploymentActions key={sel.id} employee={det.data} departments={deps.data??[]}/>}
      {sel&&can("payroll.view")&&<Card title="Lịch sử lương từ ngày vào làm" right={<ReceiptText size={19}/>}><State loading={history.isLoading} error={history.error}/>{history.data&&<div className="space-y-3 text-sm"><div className="text-xs text-slate-500">Bắt đầu làm: {dmy(history.data.hired_on)}. Chỉ hiển thị tháng đã có bảng lương thực tế. Không tự tạo số liệu cho tháng còn thiếu.</div><label className="block">Lọc năm<select className="input mt-1 w-full" value={year} onChange={e=>{setYear(e.target.value);setChosen(null);}}><option value="all">Tất cả các năm</option>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label>{!filtered.length?<div className="rounded-lg bg-amber-50 p-3 text-amber-800">Chưa có bảng lương trong khoảng thời gian được chọn. Dữ liệu lịch sử chỉ xuất hiện khi kỳ lương đã được tính và lưu.</div>:<><div className="flex max-h-32 flex-wrap gap-2 overflow-auto">{filtered.map((x:any)=><button key={`${x.year}-${x.month}`} className={`rounded-lg border px-3 py-2 text-xs ${active===x?'border-blue-500 bg-blue-50 text-blue-700':'border-slate-200'}`} onClick={()=>setChosen(`${x.year}-${x.month}`)}>{String(x.month).padStart(2,'0')}/{x.year}</button>)}</div>{active&&<div className="overflow-hidden rounded-lg border border-slate-200"><div className="bg-slate-50 p-3"><strong>Phiếu chi tiết {String(active.month).padStart(2,'0')}/{active.year}</strong><div className="text-xs text-slate-500">{statusLabel[active.status]||active.status} · {active.work_days} công · {active.ot_hours} giờ OT</div></div><dl className="space-y-2 p-3">{amountFields.map(([key,label])=><div key={key} className={`flex justify-between gap-2 ${['gross','total_deduction','net'].includes(key)?'border-t pt-2 font-semibold':''}`}><dt>{label}</dt><dd className="text-right">{money(active[key])}</dd></div>)}</dl><p className="border-t bg-amber-50 p-3 text-xs text-amber-900">Phạt đi muộn và phụ cấp ca đêm chưa có trường tách riêng trong bảng lương hiện tại; không được suy diễn chúng từ tổng khấu trừ/phụ cấp. Có thể kiểm tra chứng từ điều chỉnh và dữ liệu chấm công chi tiết.</p>{active.errors?.length>0&&<p className="p-3 text-xs text-red-700">Cảnh báo: {active.errors.join('; ')}</p>}</div>}</>}</div>}</Card>}</div>
    </div>
    {adding&&<div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4" role="dialog" aria-modal="true"><form onSubmit={e=>{e.preventDefault();if(!form.department_id){setError('Hãy chọn phòng ban');return;}create.mutate();}} className="max-h-[94vh] w-full max-w-2xl overflow-y-auto space-y-4 rounded-2xl bg-white p-6 shadow-2xl"><div className="flex items-center justify-between"><div><h2 className="text-xl font-bold">Thêm hồ sơ nhân viên mới</h2><p className="text-sm text-slate-500">Chỉ HR được tạo hồ sơ. Admin sẽ cấp tài khoản riêng sau.</p></div><button type="button" onClick={()=>setAdding(false)}><X size={20}/></button></div><div className="grid gap-3 sm:grid-cols-2">{([['code','Mã nhân viên *'],['full_name','Họ và tên *'],['phone','Số điện thoại'],['email','Email'],['position','Chức vụ'],['hired_on','Ngày vào làm *'],['dob','Ngày sinh'],['base_salary','Mức lương tham chiếu (VND)'],['insurance_salary','Lương đóng BH tham chiếu (VND)'],['dependents','Số người phụ thuộc']] as [keyof typeof initial,string][]).map(([key,label])=><label className="text-sm" key={key}>{label}<input className="input mt-1 w-full" type={['hired_on','dob'].includes(key)?'date':['base_salary','insurance_salary','dependents'].includes(key)?'number':key==='email'?'email':'text'} required={['code','full_name','hired_on'].includes(key)} min={['base_salary','insurance_salary','dependents'].includes(key)?0:undefined} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}<label className="text-sm">Phòng ban *<select className="input mt-1 w-full" required value={form.department_id} onChange={e=>setForm({...form,department_id:e.target.value})}><option value="">Chọn phòng ban</option>{deps.data?.map(d=><option key={d.id} value={d.id}>{d.name} ({d.block==='office'?'Văn phòng':'Sản xuất'})</option>)}</select></label><label className="text-sm">Giới tính<select className="input mt-1 w-full" value={form.gender} onChange={e=>setForm({...form,gender:e.target.value})}><option>Nam</option><option>Nữ</option><option>Khác</option></select></label><label className="text-sm">Hình thức làm việc<select className="input mt-1 w-full" value={form.work_type} onChange={e=>setForm({...form,work_type:e.target.value})}><option value="full_time">Toàn thời gian</option><option value="part_time">Bán thời gian</option></select></label></div><p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-900">Mức lương ban đầu là thông tin hồ sơ, không thay thế hợp đồng lao động. Không tự tạo phiếu lương cho các tháng trước.</p>{error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}<div className="flex justify-end gap-2"><button className="btn-outline" type="button" onClick={()=>setAdding(false)}>Hủy</button><button className="btn-primary" disabled={create.isPending} type="submit">{create.isPending?'Đang lưu...':'Lưu nhân viên'}</button></div></form></div>}
  </div>;
}
