import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, BadgeCheck, BellRing, CalendarClock, CalendarDays, CheckCircle2, ClipboardCheck, Clock3, FileCheck2, FileText, Fingerprint, KeyRound, LockKeyhole, ShieldCheck, Users, UserCog, Wallet, Workflow } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { bil, dmy, STATUS } from "../lib/format";
import { Avatar, Card, State } from "../components/ui";
import PersonalAttendanceSummary from "../components/PersonalAttendanceSummary";
const dm=(d?:string|null)=>{if(!d)return "—";const [,m,day]=d.slice(0,10).split("-");return `${day}/${m}`;};

type Tile = { title: string; value: string | number; to: string; tone?: "blue" | "green" | "orange" | "violet" };
const tint = { blue: "bg-blue-50 text-blue-700", green: "bg-emerald-50 text-emerald-700", orange: "bg-amber-50 text-amber-700", violet: "bg-violet-50 text-violet-700" };
function Metric({ tile }: { tile: Tile }) {
  return <Link className="card block min-w-0 p-3.5 transition hover:border-blue-300 sm:p-5" to={tile.to}>
    <div className="flex items-start justify-between gap-2">
      <span className="text-xs font-semibold leading-snug text-slate-600 sm:text-sm">{tile.title}</span>
      <span className={`hidden h-8 w-8 shrink-0 place-items-center rounded-lg sm:grid ${tint[tile.tone || "blue"]}`}><BadgeCheck size={16} aria-hidden="true" /></span>
    </div>
    <div className="mt-2 break-words text-base font-bold leading-tight text-slate-900 sm:text-xl">{tile.value}</div>
  </Link>;
}
function Action({ to, title, icon: Icon }: { to: string; title: string; icon: any }) {
  return <Link to={to} className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 transition hover:border-blue-300 hover:bg-blue-50/50">
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600"><Icon size={18} aria-hidden="true" /></span>
    <strong className="min-w-0 flex-1 text-sm text-slate-800">{title}</strong>
    <ArrowRight className="shrink-0 text-slate-400 group-hover:text-blue-600" size={16} aria-hidden="true" />
  </Link>;
}
const payrollStatus = (status?: string) => status ? STATUS[status]?.[0] ?? "Chưa xác định" : "Chưa lập";

export default function Dashboard() {
  const { user, can } = useAuth();
  const isAdmin = user?.role === "admin";
  const personal = user?.role === "office_staff" || user?.role === "worker";
  // dashboard figures follow the selected period and department (server-side scope still applies).
  const [periodSel, setPeriodSel] = useState<string>("");
  const [depSel, setDepSel] = useState<string>("");
  const qs = new URLSearchParams();
  if (periodSel) { qs.set("year", periodSel.slice(0, 4)); qs.set("month", String(Number(periodSel.slice(5, 7)))); }
  if (depSel) qs.set("department_id", depSel);
  const q = useQuery({ queryKey: ["overview", user?.id, periodSel, depSel], enabled: !isAdmin && !personal, queryFn: () => api<any>("/reports/overview" + (qs.toString() ? "?" + qs : "")) });
  const deps = useQuery({ queryKey: ["dash-deps"], enabled: !isAdmin && !personal && can("employee.view"), queryFn: () => api<any[]>("/employees/departments") });
  const cov = useQuery({ queryKey: ["coverage-dash", user?.id], enabled: can("staffing.view"), queryFn: () => api<any>("/staffing/coverage?days=7") });
  const notes = useQuery({ queryKey: ["notes", user?.id], enabled: !isAdmin, queryFn: () => api<any[]>("/notifications") });
  const role = user!.role;
  const data = q.data;
  const today = data?.today || {};
  const present = (today.present || 0) + (today.early || 0) + (today.late || 0) + (today.missing_out || 0);
  let tiles: Tile[] = [];
  if (isAdmin) tiles = [
    {title:"Quản lý tài khoản",value:"RBAC",to:"/accounts"},
    {title:"Thông tin cá nhân",value:"Avatar",to:"/profile",tone:"green"}
  ];
  else if (personal) tiles = [
    {title:"Hồ sơ của tôi",value:user!.full_name,to:"/profile"},
    {title:"Bảng công cá nhân",value:"Xem chi tiết",to:"/attendance",tone:"green"},
    {title:role==="worker"?"Lịch ca của tôi":"Lịch làm việc",value:role==="worker"?"3 ca · 4 kíp":"08:00–17:30",to:"/shifts",tone:"orange"},
    {title:"Phiếu lương của tôi",value:"Bảo mật PIN",to:"/payroll",tone:"violet"}
  ];
  else if (role === "hr") tiles = [
    {title:"Nhân viên đang làm việc",value:data?.total_employees ?? "—",to:"/employees"},
    {title:"Hợp đồng hết hạn trong 30 ngày",value:data?.contracts_expiring ?? 0,to:"/contracts",tone:"orange"},
    {title:"Hết hạn chưa ký HĐ mới",value:data?.contracts_expired_working ?? 0,to:"/contracts",tone:"violet"},
    {title:"Đơn nghỉ đang chờ duyệt",value:data?.pending_leave ?? 0,to:"/leave",tone:"green"}
  ];
  else if (role === "accountant") tiles = [
    {title:"Kỳ lương",value:data?.payroll?`${String(data.payroll.month).padStart(2, "0")}/${data.payroll.year}`:"Chưa có kỳ",to:"/payroll"},
    {title:"Quỹ lương kỳ gần nhất",value:data?.payroll?bil(data.payroll.gross):"Chưa có",to:"/payroll",tone:"green"},
    {title:"Trạng thái bảng lương",value:payrollStatus(data?.payroll?.status),to:"/payroll",tone:"violet"},
    {title:"Bảo hiểm & thuế",value:"Xem chính sách",to:"/policies",tone:"orange"}
  ];
  else if (role === "director") tiles = [
    {title:"Quân số hiện tại",value:data?.total_employees ?? "—",to:"/reports"},
    {title:"Quỹ lương gần nhất",value:data?.payroll?bil(data.payroll.gross):"Chưa có",to:"/payroll",tone:"violet"},
    {title:"Ngân sách kỳ",value:data?.payroll?.budget!=null?bil(data.payroll.budget):"Chưa cấu hình",to:"/payroll",tone:"orange"},
    {title:"Trạng thái phê duyệt",value:payrollStatus(data?.payroll?.status),to:"/payroll",tone:"green"}
  ];
  else tiles = [
    {title:"Nhân viên thuộc phạm vi",value:data?.total_employees ?? "—",to:"/employees"},
    {title:"Đã chấm công",value:present,to:"/attendance",tone:"green"},
    {title:"Yêu cầu nghỉ chờ duyệt",value:data?.pending_leave ?? 0,to:"/leave",tone:"orange"},
    {title:"OT chờ duyệt",value:data?.pending_ot ?? 0,to:"/leave",tone:"violet"}
  ];
  const actions: {to:string;title:string;icon:any;perm?:string}[] = isAdmin ? [
    {to:"/accounts",title:"Quản lý tài khoản",icon:UserCog},
    {to:"/profile",title:"Hồ sơ cá nhân & bảo mật",icon:KeyRound}
  ] : role === "hr" ? [
    {to:"/employees",title:"Hồ sơ nhân viên",icon:Users},
    {to:"/contracts",title:"Hợp đồng lao động",icon:FileText},
    {to:"/attendance",title:"Đối soát & khóa bảng công",icon:LockKeyhole},
    {to:"/leave",title:"Theo dõi quỹ phép",icon:CalendarDays}
  ] : role === "foreman" ? [
    {to:"/shifts",title:"Lập lịch 3 ca 4 kíp",icon:CalendarClock},
    {to:"/shifts",title:"Duyệt yêu cầu đổi ca",icon:ClipboardCheck},
    {to:"/leave",title:"Duyệt nghỉ & OT",icon:FileCheck2},
    {to:"/attendance",title:"Xác nhận bảng công",icon:CheckCircle2}
  ] : role === "dept_head" ? [
    {to:"/leave",title:"Duyệt đơn nghỉ & giải trình",icon:FileCheck2},
    {to:"/leave",title:"Duyệt OT phát sinh",icon:Clock3},
    {to:"/attendance",title:"Xác nhận bảng công",icon:ClipboardCheck},
    {to:"/employees",title:"Quân số phòng ban",icon:Users}
  ] : role === "accountant" ? [
    {to:"/attendance",title:"Kiểm tra công đã khóa",icon:LockKeyhole},
    {to:"/payroll",title:"Tính và trình duyệt lương",icon:Wallet},
    {to:"/policies",title:"Cấu hình tham số lương",icon:ShieldCheck}
  ] : role === "director" ? [
    {to:"/payroll",title:"Duyệt ngân sách & bảng lương",icon:FileCheck2},
    {to:"/reports",title:"Dashboard ngân sách",icon:Wallet},
    {to:"/employees",title:"Tổng quan nhân sự",icon:Users}
  ] : [
    {to:"/attendance",title:"Xem công của tôi",icon:Fingerprint},
    {to:"/shifts",title:role==="worker"?"Lịch ca & đăng ký đổi ca":"Lịch làm việc của tôi",icon:CalendarDays},
    {to:"/leave",title:"Đơn nghỉ và giải trình",icon:FileText},
    {to:"/payroll",title:"Xem e-Payslip",icon:LockKeyhole}
  ];
  return <div className="space-y-6">
    <div className="dashboard-hero flex flex-wrap items-center gap-5 overflow-hidden rounded-3xl p-6 text-white md:p-8"><Avatar name={user!.full_name} src={user!.avatar_url} size="lg"/><div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-[.2em] text-blue-200">{user!.role_label}</p><h1 className="mt-2 text-2xl font-extrabold md:text-3xl">Xin chào, {user!.full_name}</h1></div><Link to="/profile" className="rounded-xl border border-white/30 bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/20">Hồ sơ cá nhân</Link></div>
    {personal&&<Card title="Chuyên cần của tôi"><PersonalAttendanceSummary/></Card>}
    {!isAdmin&&!personal&&<div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm">
      <label className="flex flex-col gap-1"><span className="text-xs font-semibold text-slate-500">Kỳ công (tháng)</span><input aria-label="Kỳ báo cáo" type="month" className="input" value={periodSel} onChange={e=>setPeriodSel(e.target.value)}/></label>
      {(deps.data?.length??0)>0&&<label className="flex flex-col gap-1"><span className="text-xs font-semibold text-slate-500">Phòng ban</span><select aria-label="Phòng ban" className="input" value={depSel} onChange={e=>setDepSel(e.target.value)}><option value="">Tất cả trong phạm vi</option>{deps.data!.map((d:any)=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
      {data?.period&&<span className="flex flex-col text-xs text-slate-500" data-testid="period-label"><span><strong className="text-slate-700">{data.period.status==="locked"?"Kỳ công đã khóa":data.period.status==="open"?"Kỳ công đang mở":"Kỳ công chưa mở"}</strong> · {dm(data.period.start)}–{dm(data.period.end)} (kỳ {data.month}/{data.year})</span><span data-testid="latest-data-date">Ngày dữ liệu gần nhất: {data.latest_data_date?dmy(data.latest_data_date):"chưa có dữ liệu trong kỳ"}</span></span>}
    </div>}

    {!isAdmin && !personal && (q.isLoading || q.isError) ? <State loading={q.isLoading} error={q.error}/> : <>
      <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${isAdmin?"xl:grid-cols-3":"xl:grid-cols-4"}`}>{tiles.map(t=><Metric key={t.title} tile={t}/>)}</div>
      {!isAdmin&&!personal&&data&&<Card title={`Số liệu kỳ ${data.month}/${data.year}`}><div className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <div><span className="block text-xs text-slate-500">Nhân sự trong kỳ</span><strong>{data.employed_in_period ?? "—"}</strong></div>
        <div><span className="block text-xs text-slate-500">Ngày công</span><strong>{data.work_days ?? 0}</strong></div>
        <div><span className="block text-xs text-slate-500">Giờ OT đã duyệt</span><strong>{data.ot_hours_approved ?? 0}</strong></div>
        <div><span className="block text-xs text-slate-500">Ngày phép đã duyệt</span><strong>{data.leave_days_approved ?? 0}</strong></div>
        {data.payroll_period&&<><div><span className="block text-xs text-slate-500">Tổng lương trước khấu trừ</span><strong>{data.payroll_period.final?bil(data.payroll_period.gross):"Chưa duyệt"}</strong></div>
        <div><span className="block text-xs text-slate-500">Thuế TNCN</span><strong>{data.payroll_period.final?bil(data.payroll_period.tax):"—"}</strong></div>
        <div><span className="block text-xs text-slate-500">Bảo hiểm NLĐ / doanh nghiệp</span><strong>{data.payroll_period.final?`${bil(data.payroll_period.employee_insurance)} / ${bil(data.payroll_period.company_insurance)}`:"—"}</strong></div>
        <div><span className="block text-xs text-slate-500">Thực nhận</span><strong>{data.payroll_period.final?bil(data.payroll_period.net):"—"}</strong></div></>}
      </div></Card>}
      <Card title="Nghiệp vụ của bạn"><div className="grid gap-3 md:grid-cols-2">
        {actions.filter(a=>!a.perm||can(a.perm)).map(a=><Action key={a.title} {...a}/>)}
      </div></Card>
      {(cov.data?.short_cells>0||!!notes.data?.length)&&<Card title="Thông báo"><div className="space-y-3 text-sm text-slate-600">
        {cov.data?.short_cells>0&&<Link to="/shifts" className="flex gap-2 rounded-xl bg-red-50 p-3 text-red-700"><AlertTriangle size={19}/> Cảnh báo thiếu nhân lực: {cov.data.short_cells} ô trong 7 ngày tới.</Link>}
        {notes.data?.slice(0,3).map((n:any)=><div key={n.id} className="flex gap-2 border-b border-slate-100 pb-3"><BellRing size={17} className="shrink-0 text-blue-600"/><div><strong className="block text-slate-800">{n.title}</strong><span>{n.body}</span></div></div>)}
      </div></Card>}
      {!isAdmin&&!personal&&<>
        {data?.daily?.length>0&&<Card title="Theo dõi chấm công theo ngày"><div className="h-[240px]"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.daily.slice(-14).map((r:any)=>({...r,display:r.date.slice(5)}))}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="display" fontSize={11}/><YAxis fontSize={11}/><Tooltip/><Bar dataKey="on_time" name="Đúng giờ" stackId="a" fill="#2563eb"/><Bar dataKey="late" name="Đi muộn" stackId="a" fill="#f59e0b"/><Bar dataKey="absent" name="Vắng" stackId="a" fill="#ef4444"/></BarChart></ResponsiveContainer></div></Card>}
      </>}
    </>}
  </div>;
}
