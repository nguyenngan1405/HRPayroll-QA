import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Badge, Card, PageHeader, Pagination, State, Table } from "../components/ui";
import { dmy, LEAVE_KIND, DAY_TYPE } from "../lib/format";


function OtAssign() {
  const { user } = useAuth(); const qc = useQueryClient(); const foreman = user!.role === "foreman";
  const [f, setF] = useState({ work_date: "", start_time: "18:00", end_time: "20:00", reason: "", production_order_code: "" });
  const [codes, setCodes] = useState<string[]>([]); const [msg, setMsg] = useState(""); const [asgPage, setAsgPage] = useState(1); const [ord, setOrd] = useState({ code: "", work_date: "" });
  const [team,setTeam]=useState(""); const [search,setSearch]=useState("");
  const emps = useQuery({ queryKey: ["emps-ot"], queryFn: () => api<any>("/employees?page_size=200&status=active") });
  const asg = useQuery({ queryKey: ["ot-asg"], queryFn: () => api<any[]>("/overtime-assignments") });
  const orders = useQuery({ queryKey: ["orders"], enabled: foreman, queryFn: () => api<any[]>("/production-orders") });
  const ok = (m: string) => { setMsg(m); qc.invalidateQueries(); };
  const create = useMutation({ mutationFn: () => api<any>("/overtime-assignments", { body: { ...f, employee_codes: codes, ...(foreman ? {production_team: team === "__unassigned" ? "" : team} : {}), production_order_code: foreman ? f.production_order_code : null } }),
    onSuccess: (r) => ok([`Đã phân công ${r.created} người`, ...r.skipped, ...r.warnings].join("\n")), onError: (e: Error) => setMsg(e.message) });
  const mkOrder = useMutation({ mutationFn: () => api("/production-orders", { body: ord }), onSuccess: () => ok("Đã tạo lệnh sản xuất"), onError: (e: Error) => setMsg(e.message) });
  const cancel = useMutation({ mutationFn: (id: number) => api(`/overtime-assignments/${id}/cancel`, { method: "POST" }), onSuccess: () => ok("Đã hủy phân công"), onError: (e: Error) => setMsg(e.message) });
  const list = emps.data?.items.filter((e: any) => (foreman ? e.block === "production" : e.block === "office")) ?? [];
  const teamOf=(e:any)=>e.production_team||"__unassigned";
  const teams=Array.from(new Set<string>(list.map(teamOf))).sort();
  const members=foreman?list.filter((e:any)=>team&&teamOf(e)===team):list;
  const preview = useQuery({queryKey:["ot-preview",team,f,members.map((e:any)=>e.code)],enabled:foreman&&!!team&&!!f.work_date&&!!members.length&&f.start_time!==f.end_time,queryFn:()=>api<any>("/overtime-assignments/preview",{body:{...f,production_team:team==="__unassigned"?"":team,employee_codes:members.map((e:any)=>e.code)}})});
  const eligible = new Set<string>(preview.data?.eligible??[]);
  const details = new Map<string,any>((preview.data?.employees??[]).map((e:any)=>[e.code,e]));
  const shown=members.filter((e:any)=>`${e.code} ${e.full_name}`.toLocaleLowerCase("vi").includes(search.toLocaleLowerCase("vi")));
  return (
    <Card title="Phân công tăng ca" className="mt-4">
      {msg && <div className="mb-2 whitespace-pre-wrap rounded-lg bg-blue-50 p-2 text-sm text-blue-700">{msg}</div>}
      {foreman && <div className="mb-3 flex flex-wrap items-center gap-2 text-sm"><b>Lệnh sản xuất:</b><input className="input w-36" aria-label="Mã lệnh sản xuất" placeholder="Mã lệnh" value={ord.code} onChange={(e) => setOrd({ ...ord, code: e.target.value })} /><input aria-label="Ngày sản xuất" type="date" className="input" value={ord.work_date} onChange={(e) => setOrd({ ...ord, work_date: e.target.value })} />
        <button className="btn-outline" disabled={!ord.code || !ord.work_date} onClick={() => mkOrder.mutate()}>Tạo lệnh</button></div>}
      <div className="mb-2 flex flex-wrap gap-2">
        <input aria-label="Ngày tăng ca" type="date" className="input" value={f.work_date} onChange={(e) => (setCodes([]),setF({ ...f, work_date: e.target.value }))} />
        <input aria-label="Giờ bắt đầu tăng ca" type="time" className="input" value={f.start_time} onChange={(e) => (setCodes([]),setF({ ...f, start_time: e.target.value }))} /><input aria-label="Giờ kết thúc tăng ca" type="time" className="input" value={f.end_time} onChange={(e) => (setCodes([]),setF({ ...f, end_time: e.target.value }))} />
        {foreman && <select aria-label="Lệnh sản xuất" className="input" value={f.production_order_code} onChange={(e) => setF({ ...f, production_order_code: e.target.value })}><option value="">Chọn lệnh sản xuất</option>{orders.data?.map((o) => <option key={o.id} value={o.code}>{o.code} ({dmy(o.work_date)})</option>)}</select>}
        <input className="input min-w-56 flex-1" placeholder="Lý do tăng ca" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        <button className="btn-primary" disabled={!f.work_date || !codes.length || (foreman && (!team || !preview.isSuccess || codes.some(c=>!eligible.has(c)))) || create.isPending} onClick={() => create.mutate()}>Phân công ({codes.length})</button></div>
      {foreman ? <div className="space-y-2">
        <label className="block text-sm font-medium">Tổ sản xuất<select className="input ml-2" value={team} onChange={e=>{setTeam(e.target.value);setCodes([]);setSearch("");}}><option value="">Chọn tổ sản xuất</option>{teams.map(t=><option key={t} value={t}>{t==="__unassigned"?"Chưa xếp tổ":t} ({list.filter((e:any)=>teamOf(e)===t).length})</option>)}</select></label>
        <State loading={emps.isLoading} error={emps.error}/>
        {team && <><p className="text-sm">Tổng nhân viên: {members.length} · Đủ điều kiện: {eligible.size} · Đã chọn: {codes.length}</p><State loading={preview.isFetching} error={preview.error}/><button type="button" className="btn-outline" onClick={()=>setCodes(Array.from(new Set<string>([...codes,...members.filter((e:any)=>eligible.has(e.code)).map((e:any)=>String(e.code))])))}>Chọn tất cả đủ điều kiện</button><button type="button" className="btn-outline ml-2" onClick={()=>setCodes([])}>Bỏ chọn tất cả</button><input className="input" aria-label="Tìm công nhân" placeholder="Tìm mã hoặc tên" value={search} onChange={e=>setSearch(e.target.value)}/>
        <div className="max-h-64 overflow-auto"><Table head={["Chọn", "Mã NV", "Họ tên", "Chức danh", "Ca/kíp", "Điều kiện OT"]}>{shown.map((e:any)=><tr key={e.code}><td><input type="checkbox" aria-label={`Chọn ${e.code}`} disabled={!eligible.has(e.code)} checked={codes.includes(e.code)&&eligible.has(e.code)} onChange={ev=>setCodes(old=>ev.target.checked?[...old,e.code]:old.filter(c=>c!==e.code))}/></td><td>{e.code}</td><td>{e.full_name}</td><td>{e.position||"—"}</td><td>{details.get(e.code)?.shift??"—"}</td><td>{eligible.has(e.code)?"Đủ điều kiện":preview.data?.skipped?.find((x:string)=>x.startsWith(e.code+":"))??"Chưa kiểm tra"}</td></tr>)}</Table></div><p className="text-xs text-slate-500">Điều kiện được kiểm tra lại khi gửi phân công.</p></>}
      </div> : <div className="flex max-h-32 flex-wrap gap-2 overflow-auto text-sm">{list.map((e: any) => <label key={e.code} className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1"><input type="checkbox" checked={codes.includes(e.code)} onChange={(ev) => setCodes(ev.target.checked ? [...codes, e.code] : codes.filter((c) => c !== e.code))} />{e.code} {e.full_name}</label>)}</div>}
      <State loading={asg.isLoading} error={asg.error} empty={!asg.data?.length} />
      {!!asg.data?.length && <div className="mt-3"><Table head={["Nhân viên", "Ngày", "Giờ", "Số giờ", "Lệnh SX", "Lý do", "Trạng thái", "Thao tác"]}>
        {asg.data.slice((asgPage - 1) * 20, asgPage * 20).map((a) => <tr key={a.id}>
          <td>{a.code} {a.employee}</td><td>{dmy(a.work_date)}</td>
          <td>{a.start_time && a.end_time ? `${a.start_time}–${a.end_time}${a.end_time < a.start_time ? " (+1 ngày)" : ""}` : "—"}</td>
          <td>{a.hours == null ? "—" : Number(a.hours).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}</td>
          <td>{a.production_order_code ?? "—"}</td><td>{a.reason || "—"}</td><td><Badge s={a.status} /></td>
          <td>{a.status === "planned" && <button className="btn-outline px-2 py-1 text-xs" disabled={cancel.isPending} onClick={() => cancel.mutate(a.id)}>Hủy</button>}</td>
        </tr>)}
      </Table><Pagination page={asgPage} total={asg.data.length} size={20} onPage={setAsgPage} /></div>}
    </Card>
  );
}

const APPROVER: Record<string, string> = { dept_head: "Trưởng phòng", foreman: "Quản đốc", director: "Ban Giám đốc" };

function LeaveBalances() {
  const qc = useQueryClient(); const [msg, setMsg] = useState(""); const [q, setQ] = useState("");
  const year = new Date().getFullYear();
  const bal = useQuery({ queryKey: ["bal-all"], queryFn: () => api<any[]>("/leave-balance") });
  const recalc = useMutation({ mutationFn: () => api<any>("/leave-balance/recalculate", { body: { year } }), onSuccess: (r: any) => { setMsg(`Đã kiểm tra ${r.checked} nhân viên, điều chỉnh ${r.changed.length}, ${r.over_used.length} người đã nghỉ vượt số ngày được hưởng`); qc.invalidateQueries({ queryKey: ["bal-all"] }); }, onError: (e: Error) => setMsg(e.message) });
  const open = useMutation({ mutationFn: () => api<any>("/leave-balance/init", { body: { year: year + 1 } }), onSuccess: (r: any) => { setMsg(`Đã mở quỹ phép năm ${year + 1} cho ${r.created} nhân viên (tính theo luật)`); qc.invalidateQueries({ queryKey: ["bal-all"] }); }, onError: (e: Error) => setMsg(e.message) });
  const rows = (bal.data ?? []).filter((b: any) => Number(b.year) === year && (!q || `${b.code} ${b.name}`.toLowerCase().includes(q.toLowerCase())));
  return <Card title={`Quỹ phép năm ${year} (HR theo dõi)`} className="mt-4">
    <p className="mb-2 text-xs text-slate-500">12/14/16 ngày theo nhóm công việc + 1 ngày mỗi 5 năm làm việc; làm chưa đủ 12 tháng trong năm thì tính theo tỷ lệ tháng làm việc, làm tròn từ 0,5 (Điều 113, 114 BLLĐ; Điều 66 NĐ 145/2020).</p>
    {msg && <div className="mb-2 rounded-lg bg-blue-50 p-2 text-sm text-blue-700">{msg}</div>}
    <div className="mb-2 flex flex-wrap gap-2"><input className="input w-56" placeholder="Tìm mã hoặc tên" value={q} onChange={e => setQ(e.target.value)} /><button className="btn-primary" disabled={recalc.isPending} onClick={() => recalc.mutate()}>Tính lại theo luật</button><button className="btn-outline" disabled={open.isPending} onClick={() => open.mutate()}>Mở quỹ phép năm {year + 1}</button></div>
    <State loading={bal.isLoading} error={bal.error} empty={!rows.length} />
    {!!rows.length && <div data-testid="leave-balances"><Table head={["Nhân viên", "Tháng làm việc", "Được hưởng", "Đã nghỉ", "Còn lại"]}>{rows.slice(0, 60).map((b: any) => <tr key={b.id}><td>{b.code} – {b.name}</td><td>{b.entitlement?.months ?? "—"}{b.entitlement?.prorated ? " (theo tỷ lệ)" : ""}</td><td>{b.total}</td><td>{b.used}</td><td className={Number(b.remaining) < 0 ? "font-semibold text-red-600" : ""}>{b.remaining}</td></tr>)}</Table></div>}
  </Card>;
}

function Delegations() {
  const { user } = useAuth(); const qc = useQueryClient(); const [f, setF] = useState({ to_username: "", start_date: "", end_date: "", reason: "" }); const [msg, setMsg] = useState("");
  const list = useQuery({ queryKey: ["delegations"], queryFn: () => api<any[]>("/leave/delegations") });
  const add = useMutation({ mutationFn: () => api("/leave/delegations", { body: f }), onSuccess: () => { setMsg("Đã ghi nhận ủy quyền"); qc.invalidateQueries({ queryKey: ["delegations"] }); }, onError: (e: Error) => setMsg(e.message) });
  const revoke = useMutation({ mutationFn: (id: string) => api(`/leave/delegations/${id}/revoke`, { method: "POST" }), onSuccess: () => { setMsg("Đã thu hồi"); qc.invalidateQueries({ queryKey: ["delegations"] }); }, onError: (e: Error) => setMsg(e.message) });
  return <Card title="Ủy quyền duyệt đơn khi vắng mặt" className="mt-4">
    <p className="mb-2 text-xs text-slate-500">Chỉ ủy quyền cho người cùng cấp quản lý hoặc Ban Giám đốc, có thời hạn và lý do. HR, Kế toán, Admin không nhận ủy quyền duyệt.</p>
    {msg && <div className="mb-2 rounded-lg bg-blue-50 p-2 text-sm text-blue-700">{msg}</div>}
    <div className="mb-3 flex flex-wrap gap-2"><input className="input w-40" placeholder="Tài khoản nhận" value={f.to_username} onChange={e => setF({ ...f, to_username: e.target.value })} />
      <input type="date" className="input" aria-label="Từ ngày" value={f.start_date} onChange={e => setF({ ...f, start_date: e.target.value })} /><input type="date" className="input" aria-label="Đến ngày" value={f.end_date} onChange={e => setF({ ...f, end_date: e.target.value })} />
      <input className="input min-w-48 flex-1" placeholder="Lý do (công tác, nghỉ phép...)" value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} />
      <button className="btn-primary" disabled={!f.to_username || !f.start_date || !f.end_date || !f.reason || add.isPending} onClick={() => add.mutate()}>Ủy quyền</button></div>
    <State loading={list.isLoading} error={list.error} empty={!list.data?.length} />
    {!!list.data?.length && <Table head={["Người ủy quyền", "Người nhận", "Thời gian", "Lý do", "Trạng thái", ""]}>{list.data.map((d: any) => <tr key={d.id}><td>{d.from}</td><td>{d.to}</td><td>{dmy(d.start_date)} – {dmy(d.end_date)}</td><td>{d.reason}</td>
      <td>{d.revoked_at ? "Đã thu hồi" : d.active ? "Đang hiệu lực" : "Chưa/hết hiệu lực"}</td><td>{!d.revoked_at && String(d.from_user_id) === String(user?.id) && <button className="btn-outline px-2 py-1 text-xs" onClick={() => revoke.mutate(d.id)}>Thu hồi</button>}</td></tr>)}</Table>}
  </Card>;
}

export default function Leave() {
  const { user, can: perm } = useAuth(); const qc = useQueryClient(); // nút duyệt theo từng đơn (can_decide do máy chủ xác định)
  const [page, setPage] = useState(1); const [msg, setMsg] = useState("");
  const [f, setF] = useState({ kind: "annual", start_date: "", end_date: "", reason: "", reason_type: "forgot" });
  const bal = useQuery({ queryKey: ["bal"], queryFn: () => api<any[]>("/leave-balance") });
  const leave = useQuery({ queryKey: ["leave", page], queryFn: () => api<any>(`/leave?page=${page}`) });
  const ot = useQuery({ queryKey: ["ot"], queryFn: () => api<any>("/overtime?status=pending") });
  const mine = useQuery({queryKey:["ot-mine"],enabled:!!user?.employee_id,queryFn:()=>api<any[]>("/overtime-assignments/mine")});
  const done = (m: string) => { setMsg(m); qc.invalidateQueries(); };
  const create = useMutation({ mutationFn: () => api("/leave", { body: f }), onSuccess: () => done("Đã gửi đơn"), onError: (e: Error) => setMsg(e.message) });
  const decide = useMutation({ mutationFn: (v: { path: string; approve: boolean }) => {
    const note = v.approve ? undefined : window.prompt("Lý do từ chối:") || "";
    return api<any>(v.path, { body: { approve: v.approve, note } }); },
    onSuccess: (r) => done((r.skipped_locked_days?.length ? `Đã xử lý. Bỏ qua ngày thuộc kỳ đã khóa: ${r.skipped_locked_days.join(", ")}` : "Đã xử lý") + (r.staffing_warnings?.length ? `\n⚠ SAU KHI DUYỆT BỘ PHẬN THIẾU NGƯỜI:\n${r.staffing_warnings.join("\n")}` : "")), onError: (e: Error) => setMsg(e.message) });
  return (
    <div>
      <PageHeader icon={<CalendarCheck />} title="Nghỉ phép, giải trình & OT" sub="Quản lý đơn nghỉ phép, nghỉ ốm, nghỉ việc riêng, giải trình quên chấm công và duyệt OT" />
      {msg && <div className={`mb-3 whitespace-pre-wrap rounded-lg p-2 text-sm ${msg.includes("THIẾU NGƯỜI") ? "bg-red-50 font-semibold text-red-700" : "bg-blue-50 text-blue-700"}`}>{msg}</div>}
      {user!.employee_id && perm("leave.create") && <Card title="Tạo đơn mới" className="mb-4"><div className="flex flex-wrap items-end gap-2">
        <label className="text-sm font-medium">Loại đơn<select aria-label="Loại đơn" className="input mt-1" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(LEAVE_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="text-sm font-medium">Từ ngày<input aria-label="Từ ngày" type="date" className="input mt-1" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value, end_date: f.end_date || e.target.value })} /></label>
        <label className="text-sm font-medium">Đến ngày<input aria-label="Đến ngày" type="date" className="input mt-1" value={f.end_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} /></label>
        {f.kind === "explanation" && <label className="text-sm font-medium">Loại giải trình<select aria-label="Loại giải trình" className="input mt-1" value={f.reason_type} onChange={(e) => setF({ ...f, reason_type: e.target.value })}><option value="forgot">Quên chấm công</option><option value="device_fault">Thiết bị lỗi</option><option value="not_recognized">Không nhận diện được</option></select></label>}
        <label className="min-w-64 flex-1 text-sm font-medium">Lý do<input aria-label="Lý do" className="input mt-1 w-full" placeholder="Nhập lý do" maxLength={1000} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
        <button className="btn-primary" disabled={!f.start_date || !f.end_date || create.isPending} onClick={() => create.mutate()}>Gửi đơn</button></div></Card>}
      {bal.data && user!.employee_id && bal.data.length === 1 && <div className="mb-4 rounded-lg bg-brand-50 p-3 text-sm text-navy-900">Quỹ phép năm {bal.data[0].year}: tổng <b>{bal.data[0].total}</b> · đã dùng <b>{bal.data[0].used}</b> · còn lại <b>{bal.data[0].remaining}</b> ngày</div>}
      <Card title={`Danh sách đơn (${leave.data?.total ?? 0})`}>
        <State loading={leave.isLoading} error={leave.error} empty={leave.data?.items.length === 0} />
        {leave.data && <><Table head={["Mã đơn", "Nhân viên", "Loại đơn", "Thời gian", "Số ngày", "Lý do", "Cấp duyệt", "Trạng thái", ""]}>
          {leave.data.items.map((r: any) => <tr key={r.id}><td>{r.code}</td><td>{r.employee}</td><td>{LEAVE_KIND[r.kind]}</td><td>{dmy(r.start_date)} - {dmy(r.end_date)}</td><td>{r.days}</td><td>{r.reason}</td><td className="text-xs">{APPROVER[r.approver_role] ?? "—"}{r.approver ? ` · ${r.approver}` : ""}{r.decision_via === "delegation" ? " (ủy quyền)" : r.decision_via === "recorded_no_superior" ? " · ghi nhận (không có cấp duyệt)" : ""}{r.no_approver ? <span className="text-red-600"> · chưa có người đủ thẩm quyền duyệt</span> : null}</td><td><Badge s={r.status} /></td>
            <td>{r.can_decide && r.status === "pending" && <span className="flex gap-1"><button className="btn-ok px-2 py-1 text-xs" onClick={() => decide.mutate({ path: `/leave/${r.id}/decision`, approve: true })}>Duyệt</button>
              <button className="btn-danger px-2 py-1 text-xs" onClick={() => decide.mutate({ path: `/leave/${r.id}/decision`, approve: false })}>Từ chối</button></span>}</td></tr>)}</Table>
          <Pagination page={page} total={leave.data.total} size={10} onPage={setPage} /></>}
      </Card>
      <Card title={`OT chờ duyệt (${ot.data?.total ?? 0})`} className="mt-4">
        <State loading={ot.isLoading} error={ot.error} empty={ot.data?.items.length === 0} />
        {ot.data && ot.data.items.length > 0 && <Table head={["Mã NV", "Họ tên", "Ngày", "Loại ngày", "Số giờ", "Trong đó đêm", "Hệ số", "Kế hoạch", "Lệnh SX", ""]}>
          {ot.data.items.map((o: any) => <tr key={o.id}><td>{o.code}</td><td>{o.employee}</td><td>{dmy(o.date)}</td><td>{DAY_TYPE[o.day_type]}</td><td>{o.hours}</td><td>{o.night_hours || "-"}</td><td>{o.multiplier}x</td><td>{o.planned ? <Badge s="planned" /> : <span className="text-amber-600">Ngoài kế hoạch</span>}</td><td>{o.has_order ? "Có" : "-"}</td>
            <td>{o.can_decide && <span className="flex gap-1"><button className="btn-ok px-2 py-1 text-xs" onClick={() => decide.mutate({ path: `/overtime/${o.id}/decision`, approve: true })}>Duyệt</button>
              <button className="btn-danger px-2 py-1 text-xs" onClick={() => decide.mutate({ path: `/overtime/${o.id}/decision`, approve: false })}>Từ chối</button></span>}</td></tr>)}</Table>}
      </Card>
      {perm("leave.balance_manage") && <LeaveBalances />}
      {perm("leave.delegate") && <Delegations />}
      {user?.employee_id && <Card title="Lịch tăng ca được phân công"><State loading={mine.isLoading} error={mine.error} empty={!mine.data?.length}/>{!!mine.data?.length && <Table head={["Ngày","Giờ bắt đầu","Giờ kết thúc","Số giờ","Lý do"]}>{mine.data.map(a=><tr key={a.id}><td>{dmy(a.work_date)}</td><td>{a.start_time??"—"}</td><td>{a.end_time??"—"}</td><td>{a.hours}</td><td>{a.reason??"—"}</td></tr>)}</Table>}</Card>}
      {perm("ot.assign") && <OtAssign />}
    </div>
  );
}