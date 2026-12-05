import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, LayoutDashboard, Users, UserCog, Clock3, Fingerprint, CalendarDays, Wallet, ShieldCheck, BarChart3, Bell, LogOut, Menu, Building2, Search, Shield, ChevronRight, X, UserRound } from "lucide-react";
import { useAuth } from "../lib/auth";
import { api } from "../lib/api";
import { Avatar } from "./ui";
import PageErrorBoundary from "./PageErrorBoundary";

type Item = { to: string; label: string | ((can: (...p: string[]) => boolean) => string); icon: any; perms: string[]; group: string; show?: (can: (...p: string[]) => boolean) => boolean };
export const MENU: Item[] = [
  {to:"/",label:"Tổng quan",icon:LayoutDashboard,perms:[],group:"TỔNG QUAN"},
  {to:"/accounts",label:"Quản lý tài khoản",icon:UserCog,perms:["account.manage"],group:"QUẢN TRỊ"},
  {to:"/employees",label:(can)=>can("employee.view")?"Hồ sơ nhân sự":"Hồ sơ của tôi",icon:Users,perms:["employee.view","employee.view_self"],group:"NHÂN SỰ & VẬN HÀNH"},
  {to:"/contracts",label:"Hợp đồng lao động",icon:FileText,perms:["contract.view"],group:"NHÂN SỰ & VẬN HÀNH"},
  {to:"/shifts",label:"Ca làm việc",icon:Clock3,perms:["shift.view"],group:"NHÂN SỰ & VẬN HÀNH"},
  {to:"/attendance",label:"Bảng chấm công",icon:Fingerprint,perms:["attendance.view"],group:"NHÂN SỰ & VẬN HÀNH"},
  {to:"/leave",label:"Nghỉ phép & tăng ca",icon:CalendarDays,perms:["leave.create","ot.view"],group:"NHÂN SỰ & VẬN HÀNH"},
  {to:"/payroll",label:(can)=>can("payroll.view")?"Quản lý tiền lương":"Phiếu lương của tôi",icon:Wallet,perms:["payroll.view","payslip.view_self"],group:"TIỀN LƯƠNG & BÁO CÁO"},
  {to:"/my-payslip",label:"Phiếu lương của tôi",icon:Wallet,perms:["payslip.view_self"],show:(can)=>can("payroll.view"),group:"TIỀN LƯƠNG & BÁO CÁO"},
  {to:"/policies",label:"Bảo hiểm & thuế",icon:ShieldCheck,perms:["policy.view"],group:"TIỀN LƯƠNG & BÁO CÁO"},
  {to:"/reports",label:"Báo cáo thống kê",icon:BarChart3,perms:["report.view"],group:"TIỀN LƯƠNG & BÁO CÁO"}
];
export default function Layout() {
  const { user, logout, can } = useAuth();
  const personal = user?.role === "worker" || user?.role === "office_staff";
  const nav = useNavigate(), loc = useLocation();
  const [open,setOpen] = useState(false), [search,setSearch] = useState(""), [notifications,setNotifications] = useState(false), [profileMenu,setProfileMenu] = useState(false);
  const canSeeNotes = !!user && user.role !== "admin";
  const notes = useQuery({queryKey:["notes",user?.id],enabled:canSeeNotes,queryFn:()=>api<any[]>("/notifications"),retry:false});
  const unread = notes.data?.filter(n=>!n.is_read).length ?? 0;
  const permitted = MENU.filter(m=>(m.perms.length===0||can(...m.perms))&&(!m.show||m.show(can))).map(m=>
    personal && m.to==="/employees" ? {...m,to:"/profile",label:"Hồ sơ của tôi",icon:UserRound} : m
  );
  const active = permitted.find(m=>m.to===loc.pathname);
  const signout=()=>{logout();nav("/login");};
  return <div className="app-shell min-h-screen lg:flex">
    {open && <button className="fixed inset-0 z-30 bg-slate-900/55 lg:hidden" aria-label="Đóng menu" onClick={()=>setOpen(false)}/>}
    <aside className={`app-sidebar fixed inset-y-0 left-0 z-40 flex w-[268px] flex-col text-slate-200 transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open?"translate-x-0":"-translate-x-full"}`}>
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-5"><NavLink to="/" className="flex items-center gap-3" onClick={()=>setOpen(false)}><span className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-blue-400 to-blue-700 shadow-lg shadow-blue-900/25"><Shield size={23} className="text-white"/></span><span><strong className="block text-xl font-extrabold tracking-tight text-white">HRPayroll<span className="text-blue-400">.</span></strong><span className="text-[10px] font-semibold tracking-[.13em] text-slate-400">WORKFORCE MANAGEMENT</span></span></NavLink><button className="lg:hidden" onClick={()=>setOpen(false)}><X size={21}/></button></div>
      <div className="mx-4 my-4 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[.06] p-3"><Avatar name={user!.full_name} src={user!.avatar_url} size="lg"/><div className="min-w-0"><div className="truncate text-sm font-bold text-white">{user!.full_name}</div><div className="mt-1 truncate text-xs text-blue-200">{user!.role_label}</div><div className="mt-1 flex items-center gap-1.5 text-[11px] text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400"/> Đang hoạt động</div></div></div>
      <nav className="sidebar-scroll min-h-0 flex-1 space-y-5 overflow-y-auto px-3 pb-4" aria-label="Điều hướng chính">{[...new Set(permitted.map(m=>m.group))].map(group=><div key={group}><div className="mb-2 px-3 text-[10px] font-bold tracking-[.13em] text-slate-500">{group}</div><div className="space-y-1">{permitted.filter(m=>m.group===group).map(({to,label,icon:Icon})=><NavLink key={to} to={to} end={to==="/"} onClick={()=>setOpen(false)} className={({isActive})=>`group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-all ${isActive?"bg-blue-600 text-white shadow-md shadow-blue-900/20":"text-slate-300 hover:bg-white/10 hover:text-white"}`}><Icon size={18}/><span className="flex-1">{typeof label==="function"?label(can):label}</span><ChevronRight size={14} className="opacity-0 group-hover:opacity-70"/></NavLink>)}</div></div>)}</nav>
      <div className="border-t border-white/10 p-4"><div className="flex items-center gap-2 px-2 text-xs text-slate-500"><Building2 size={17}/><span>Quản trị nhân sự & tiền lương</span></div></div>
    </aside>
    <div className="min-w-0 flex-1"><header className="app-topbar sticky top-0 z-20 flex h-[76px] items-center gap-3 border-b border-slate-200/80 bg-white/95 px-4 backdrop-blur-lg md:px-7"><button className="rounded-lg p-2 hover:bg-slate-100 lg:hidden" onClick={()=>setOpen(true)} aria-label="Mở menu"><Menu/></button><div className="hidden min-w-0 md:block"><div className="text-[11px] font-medium text-slate-400">HRPayroll / {active?.group.toLowerCase()||"Tài khoản"}</div><div className="text-base font-extrabold text-slate-800">{loc.pathname==="/profile"?"Hồ sơ cá nhân":active?(typeof active.label==="function"?active.label(can):active.label):"Không tìm thấy"}</div></div><div className="flex-1"/>{can("employee.view")&&<form className="relative hidden w-full max-w-xs xl:block" onSubmit={e=>{e.preventDefault();const term=search.trim();if(term){nav(`/employees?q=${encodeURIComponent(term)}`);setSearch("");}}}><Search size={17} className="pointer-events-none absolute left-3 top-3 text-slate-400"/><input aria-label="Tìm kiếm nhân sự" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-20 text-sm outline-none focus:border-blue-500" placeholder="Tìm kiếm nhân sự..." value={search} onChange={e=>setSearch(e.target.value)}/><button type="submit" disabled={!search.trim()} className="absolute right-1 top-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:text-slate-400">Tìm</button></form>}
      {canSeeNotes&&<div className="relative"><button className="relative rounded-xl border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-50" aria-label="Thông báo" onClick={()=>setNotifications(!notifications)}><Bell size={19}/>{unread>0&&<span className="absolute -right-1 -top-1 rounded-full bg-red-500 px-1.5 text-[10px] text-white">{unread}</span>}</button>{notifications&&<div className="absolute right-0 top-12 z-40 w-[min(340px,85vw)] rounded-2xl border bg-white p-4 shadow-xl"><strong className="text-sm">Thông báo</strong><div className="mt-3 max-h-72 space-y-3 overflow-y-auto">{notes.data?.length?notes.data.slice(0,10).map((n:any,i:number)=><div key={n.id??i} className="border-b pb-2 text-xs"><strong>{n.title}</strong><p className="mt-1 text-slate-500">{n.body}</p></div>):<p className="text-xs text-slate-500">Không có thông báo mới.</p>}</div></div>}</div>}
      <div className="relative"><button className="flex items-center gap-2 rounded-xl p-1 hover:bg-slate-50" onClick={()=>setProfileMenu(!profileMenu)}><Avatar name={user!.full_name} src={user!.avatar_url} size="md"/><span className="hidden text-left sm:block"><strong className="block max-w-32 truncate text-xs text-slate-800">{user!.full_name}</strong><span className="block text-[11px] text-slate-400">{user!.role_label}</span></span></button>{profileMenu&&<div className="absolute right-0 top-14 z-40 w-48 rounded-2xl border bg-white p-2 shadow-xl">{!personal&&<button onClick={()=>{nav("/profile");setProfileMenu(false);}} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50"><UserRound size={16}/> Hồ sơ của tôi</button>}<button onClick={signout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50"><LogOut size={16}/> Đăng xuất</button></div>}</div></header>
      <main className="app-main mx-auto w-full max-w-[1720px] p-4 pb-12 md:p-7">
        <PageErrorBoundary key={loc.pathname}><Outlet/></PageErrorBoundary>
      </main>
    </div>
  </div>;
}
