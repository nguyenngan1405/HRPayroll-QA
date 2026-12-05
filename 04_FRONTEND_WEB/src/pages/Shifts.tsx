import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dmy } from "../lib/format";
import { Badge, Card, PageHeader, State, Table } from "../components/ui";

const CLR: Record<string, string> = { HC: "bg-blue-100 text-blue-700", CA1: "bg-emerald-100 text-emerald-700", CA2: "bg-amber-100 text-amber-700", CA3: "bg-violet-100 text-violet-700", OFF: "bg-slate-100 text-slate-400" };
const today = () => new Date().toISOString().slice(0, 10);

function Cell({ d }: { d: any }) {
  if (d.state === "work") return <span className={`rounded px-1.5 py-0.5 font-semibold ${CLR[d.shift] ?? ""}`}>{d.shift}</span>;
  if (d.state === "leave") return <span title={`Nghỉ đã duyệt (${d.code})`} className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-600">Nghỉ</span>;
  if (d.state === "leave_pending") return <span title={`Đơn nghỉ chờ duyệt (${d.code})`} className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-600">Nghỉ?</span>;
  if (d.state === "holiday") return <span title={d.name} className="rounded bg-violet-50 px-1.5 py-0.5 text-violet-600">Lễ</span>;
  if (d.state === "outside_employment") return <span className="text-slate-500">Ngoài thời gian làm việc</span>;
  if (d.state === "contract_unavailable") return <span className="text-amber-700">Hợp đồng cần rà soát</span>;
  if (d.state === "insufficient_rest") return <span className="text-rose-700">Thiếu giờ nghỉ</span>;
  return <span className={`rounded px-1.5 py-0.5 ${CLR.OFF}`}>OFF</span>;
}

export default function Shifts() {
  const { user, can } = useAuth(); const qc = useQueryClient(); const [msg, setMsg] = useState("");
  const [start, setStart] = useState(today());
  const [cd, setCd] = useState({ work_date: "", requested_shift_id: 0, reason: "" });
  const [bulk, setBulk] = useState<{ ids: number[]; shift_id: number; start: string; end: string }>({ ids: [], shift_id: 0, start: today(), end: today() });
  const [hol, setHol] = useState({ day: "", name: "" });
  const shifts = useQuery({ queryKey: ["shifts"], queryFn: () => api<any[]>("/shifts") });
  const avail = useQuery({ queryKey: ["avail", start], enabled: can("availability.view"), queryFn: () => api<any>(`/shifts/availability?start=${start}&days=14`) });
  const absent = useQuery({ queryKey: ["absent", start], enabled: can("availability.view"), queryFn: () => api<any[]>(`/shifts/absent?day=${start}`) });
  const sch = useQuery({ queryKey: ["sched", start], enabled: !can("availability.view"), queryFn: () => api<any[]>(`/shifts/schedule?start=${start}&days=14&limit=20&personal=1`) });
  const changes = useQuery({ queryKey: ["changes"], queryFn: () => api<any[]>("/shifts/change-requests") });
  const devs = useQuery({ queryKey: ["devs"], enabled: can("device.view"), queryFn: () => api<any>("/shifts/devices") });
  const cov = useQuery({ queryKey: ["cov", start], enabled: can("staffing.view"), queryFn: () => api<any>(`/staffing/coverage?start=${start}&days=14`) });
  const reqs = useQuery({ queryKey: ["reqs"], enabled: can("staffing.manage"), queryFn: () => api<any[]>("/staffing/requirements") });
  // hồ sơ của chính mình (GET /employees cần quyền xem danh sách; nhân viên chỉ được xem /employees/{id} của mình)
  const me = useQuery({ queryKey: ["me-emp", user?.employee_id], enabled: can("shift.register") && !!user?.employee_id, queryFn: async () => ({ items: [await api<any>(`/employees/${user!.employee_id}`)] }) });
  const regs = useQuery({ queryKey: ["regs"], enabled: can("shift.register", "shift.register_approve"), queryFn: () => api<any[]>("/shifts/registrations") });
  const ptEmps = useQuery({ queryKey: ["pt-emps"], enabled: can("shift.assign_parttime"), queryFn: () => api<any>("/employees?page_size=100") });
  const [minEdit, setMinEdit] = useState<Record<number, string>>({});
  const [regForm, setRegForm] = useState<{ dates: string[]; shift_id: number }>({ dates: [], shift_id: 0 });
  const [pt, setPt] = useState<{ ids: number[]; shift_id: number; start: string; end: string }>({ ids: [], shift_id: 0, start: today(), end: today() });
  const holidays = useQuery({ queryKey: ["holidays"], queryFn: () => api<any[]>("/shifts/holidays") });
  const done = (m: string) => { setMsg(m); qc.invalidateQueries(); };
  const err = (e: Error) => setMsg(e.message);
  const rot = useMutation({ mutationFn: () => api<any>("/shifts/rotation", { body: { start: today(), days: 28 } }), onSuccess: (r) => done(`Đã sinh ${r.assignments} phân ca (3 ca 4 kíp, 28 ngày)`), onError: err });
  const req = useMutation({ mutationFn: () => api("/shifts/change-requests", { body: cd }), onSuccess: () => done("Đã gửi đơn đổi ca"), onError: err });
  const dec = useMutation({ mutationFn: (v: { id: number; approve: boolean }) => api<any>(`/shifts/change-requests/${v.id}/decision`, { body: { approve: v.approve } }), onSuccess: (r) => done("Đã xử lý đơn đổi ca" + (r.staffing_warnings?.length ? `\n⚠ THIẾU NGƯỜI:\n${r.staffing_warnings.join("\n")}` : "")), onError: err });
  const sync = useMutation({ mutationFn: () => api<any>("/shifts/devices/sync", { method: "POST" }), onSuccess: (r) => done(r.mode === "simulated" ? `Đã đồng bộ ${r.synced} lượt phân ca tới ${r.devices.length} thiết bị MÔ PHỎNG (không phải phần cứng thật)` : `Chế độ demo: chưa đồng bộ thiết bị (bật HRPAYROLL_DEVICE_MODE=simulated để mô phỏng)`), onError: err });
  const doBulk = useMutation({ mutationFn: () => api<any>("/shifts/assign-bulk", { body: { employee_ids: bulk.ids, shift_id: bulk.shift_id, start: bulk.start, end: bulk.end } }),
    onSuccess: (r) => done(`Đã bố trí ${r.assigned} ca.` + (r.staffing_warnings?.length ? `\n⚠ THIẾU NGƯỜI:\n${r.staffing_warnings.join("\n")}` : "") + (r.skipped.length ? ` Bỏ qua: ${r.skipped.slice(0, 4).join("; ")}${r.skipped.length > 4 ? "…" : ""}` : "")), onError: err });
  const addHol = useMutation({ mutationFn: () => api("/shifts/holidays", { body: hol }), onSuccess: () => done("Đã thêm ngày lễ"), onError: err });
  const saveMin = useMutation({ mutationFn: (r: any) => api("/staffing/requirements", { method: "PUT", body: { department_id: r.department_id, shift_code: r.shift_code, min_staff: Number(minEdit[r.id]) } }), onSuccess: () => { done("Đã lưu số người tối thiểu"); setMinEdit({}); }, onError: err });
  const autoReq = useMutation({ mutationFn: (ow: boolean) => api<any>(`/staffing/auto?overwrite=${ow}`, { method: "POST" }), onError: err });
  const register = useMutation({ mutationFn: () => api<any>("/shifts/registrations", { body: regForm }), onSuccess: (r) => { setRegForm({ dates: [], shift_id: regForm.shift_id }); done(`Đã gửi ${r.created.length} đăng ký, chờ Trưởng phòng duyệt`); }, onError: err });
  const decReg = useMutation({ mutationFn: (v: { id: number; approve: boolean }) => api(`/shifts/registrations/${v.id}/decision`, { body: { approve: v.approve } }), onSuccess: () => done("Đã xử lý đăng ký"), onError: err });
  const assignPt = useMutation({ mutationFn: () => api<any>("/shifts/assign-parttime", { body: { employee_ids: pt.ids, shift_id: pt.shift_id, start: pt.start, end: pt.end } }), onSuccess: (r) => done(`Đã xếp ${r.assigned} ca part-time.` + (r.skipped.length ? ` Bỏ qua: ${r.skipped.slice(0, 3).join("; ")}` : "")), onError: err });
  const prodShifts = shifts.data?.filter((x) => x.block === "production") ?? [];
  const ptShifts = shifts.data?.filter((x) => x.code === "PTS" || x.code === "PTC") ?? [];
  const nextDays = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i + 1); return d.toISOString().slice(0, 10); }).filter((d) => new Date(d).getDay() !== 0);
  
  return (
    <div>
      <PageHeader icon={<Clock />} title="Quản lý ca làm việc" sub="Ca làm việc, lịch xoay 3 ca 4 kíp, bố trí ca và theo dõi ai nghỉ"
        actions={<>{can("shift.rotation") && <button className="btn-primary" onClick={() => rot.mutate()}>Sinh lịch xoay 3 ca 4 kíp</button>}
          {can("device.sync") && <button className="btn-outline" onClick={() => sync.mutate()}>Đồng bộ thiết bị{devs.data ? ` (${devs.data.pending_sync} chờ)` : ""}</button>}</>} />
      {msg && <div className={`mb-3 whitespace-pre-wrap rounded-lg p-2 text-sm ${msg.includes("THIẾU NGƯỜI") ? "bg-red-50 font-semibold text-red-700" : "bg-blue-50 text-blue-700"}`}>{msg}</div>}
      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {shifts.data?.map((s) => <Card key={s.id}><div className="flex justify-between"><b>{s.name}</b><span className={`rounded px-2 text-xs font-semibold ${CLR[s.code]}`}>{s.code}</span></div>
          <div className="mt-1 text-lg font-bold text-navy-900">{s.start} - {s.end}{s.crosses_midnight && " (+1)"}</div><div className="text-xs text-slate-500">Nghỉ giữa ca: {s.break_minutes} phút · Khối {s.block === "office" ? "Văn phòng" : "Sản xuất"}</div></Card>)}</div>

      {can("staffing.view") && <Card title="Định biên & độ phủ nhân sự (14 ngày)" className="mb-4" right={<span className="flex items-center gap-2 text-xs"><span className="rounded bg-emerald-500 px-2 py-0.5 text-white">Đủ người</span><span className="rounded bg-red-500 px-2 py-0.5 text-white">Thiếu người</span><span className="rounded bg-slate-200 px-2 py-0.5">Chưa lập lịch / nghỉ lễ</span></span>}>
        <State loading={cov.isLoading} error={cov.error} empty={cov.data?.rows.length === 0} />
        {cov.data && <>
          <div className={`mb-3 rounded-lg p-2 text-sm font-semibold ${cov.data.short_cells ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
            {cov.data.short_cells ? `⚠ Có ${cov.data.short_cells} ô THIẾU người trong 14 ngày tới – cần xử lý trước khi duyệt nghỉ / đổi ca.` : "✔ Tất cả bộ phận đủ người theo định biên trong 14 ngày tới."}</div>
          <div className="overflow-x-auto"><table className="text-xs"><thead><tr><th>Bộ phận / ca</th><th>Tối thiểu</th>{cov.data.rows[0]?.days.map((d: any) => <th key={d.date}>{d.date.slice(8)}/{d.date.slice(5, 7)}</th>)}</tr></thead>
            <tbody>{cov.data.rows.map((r: any) => <tr key={r.department_id + r.shift}><td className="font-medium">{r.department} · {r.shift_label}</td><td className="text-center">{r.required}</td>
              {r.days.map((c: any) => c.status === "ok" || c.status === "short"
                ? <td key={c.date} className="px-0.5"><span title={`${c.available}/${c.required} người · nghỉ đã duyệt ${c.on_leave} · chờ duyệt ${c.pending_leave}${c.risk ? " · SẼ THIẾU nếu duyệt đơn chờ" : ""}`}
                    className={`block min-w-10 rounded px-1 py-1 text-center font-semibold text-white ${c.status === "ok" ? "bg-emerald-500" : "bg-red-500"} ${c.risk ? "ring-2 ring-amber-400" : ""}`}>{c.available}/{c.required}</span></td>
                : <td key={c.date} className="px-0.5"><span className="block min-w-10 rounded bg-slate-200 px-1 py-1 text-center text-slate-500">–</span></td>)}</tr>)}</tbody></table></div>
          <p className="mt-2 text-xs text-slate-500">Đơn vị: người quy đổi (part-time 4 giờ = 0,5). Viền vàng: đủ người nhưng sẽ thiếu nếu duyệt các đơn nghỉ đang chờ.</p></>}
        {can("staffing.manage") && reqs.data && <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold text-brand">Cài đặt số người tối thiểu (định biên)</summary>
          <div className="my-2 flex gap-2"><button className="btn-outline px-3 py-1 text-xs" onClick={() => autoReq.mutate(false)}>Đề xuất cho bộ phận còn thiếu</button><button className="btn-outline px-3 py-1 text-xs" onClick={() => autoReq.mutate(true)}>Đề xuất lại toàn bộ</button></div>{autoReq.data?.proposals?.length > 0 && <ul className="space-y-1 text-xs">{autoReq.data.proposals.map((r: any) => <li key={`${r.department_id}/${r.shift_code}`}>{r.department} · {r.shift_code} · đề xuất {r.min_staff} người</li>)}</ul>}
          <Table head={["Bộ phận", "Ca", "Quân số", "Part-time", "Tối thiểu", ""]}>{reqs.data.map((r) => <tr key={r.id}><td>{r.department}</td><td>{r.shift_code}</td><td>{r.headcount}</td><td>{r.part_time}</td>
            <td><input type="number" step="0.5" className="input w-20 py-1" value={minEdit[r.id] ?? r.min_staff} onChange={(e) => setMinEdit({ ...minEdit, [r.id]: e.target.value })} /></td>
            <td>{minEdit[r.id] !== undefined && <button className="btn-primary px-2 py-1 text-xs" onClick={() => saveMin.mutate(r)}>Lưu</button>}</td></tr>)}</Table></details>}
      </Card>}

      {can("availability.view") && <Card title="Lịch ca & ai nghỉ (14 ngày)" right={<input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} />} className="mb-4">
        <State loading={avail.isLoading} error={avail.error} />
        {avail.data && <div className="overflow-x-auto"><table className="text-xs"><thead><tr><th>Nhân viên</th>{avail.data.summary.map((d: any) => <th key={d.date}>{d.date.slice(8)}/{d.date.slice(5, 7)}</th>)}</tr></thead>
          <tbody>{avail.data.employees.slice(0, 30).map((e: any) => <tr key={e.employee_id}><td>{e.code} {e.name}</td>{e.days.map((d: any) => <td key={d.date} className="px-1"><Cell d={d} /></td>)}</tr>)}
            <tr className="font-semibold"><td>Đi làm / Nghỉ phép</td>{avail.data.summary.map((d: any) => <td key={d.date} className="px-1 text-center">{d.working}/<span className="text-rose-600">{d.leave}</span>{d.leave_pending > 0 && <span className="text-amber-600">+{d.leave_pending}</span>}</td>)}</tr></tbody></table></div>}
        <div className="mt-3 text-sm"><b>Nghỉ ngày {dmy(start)}:</b> {absent.data?.length ? absent.data.map((a) => `${a.code} ${a.name} (${a.kind}${a.status === "pending" ? ", chờ duyệt" : ""})`).join(" · ") : "không có"}</div>
      </Card>}

      {can("shift.assign") && <Card title="Bố trí ca cho công nhân" className="mb-4">
        <div className="mb-2 flex flex-wrap gap-2">
          <select className="input" value={bulk.shift_id} onChange={(e) => setBulk({ ...bulk, shift_id: Number(e.target.value) })}><option value={0}>Chọn ca</option>{prodShifts.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.start}-{x.end})</option>)}</select>
          <input type="date" className="input" value={bulk.start} onChange={(e) => setBulk({ ...bulk, start: e.target.value })} /><input type="date" className="input" value={bulk.end} onChange={(e) => setBulk({ ...bulk, end: e.target.value })} />
          <button className="btn-primary" disabled={!bulk.ids.length || !bulk.shift_id || doBulk.isPending} onClick={() => doBulk.mutate()}>Bố trí ({bulk.ids.length} người)</button></div>
        <div className="flex max-h-40 flex-wrap gap-2 overflow-auto text-sm">{avail.data?.employees.map((e: any) => <label key={e.employee_id} className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1">
          <input type="checkbox" checked={bulk.ids.includes(e.employee_id)} onChange={(ev) => setBulk({ ...bulk, ids: ev.target.checked ? [...bulk.ids, e.employee_id] : bulk.ids.filter((i) => i !== e.employee_id) })} />{e.code} {e.name}</label>)}</div>
        <p className="mt-2 text-xs text-slate-500">Hệ thống tự bỏ qua ngày công nhân đã có đơn nghỉ được duyệt, ngày thuộc kỳ công đã khóa và ca trùng thời gian.</p>
      </Card>}

      {!can("availability.view") && <Card title="Lịch ca của tôi (14 ngày)" right={<input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} />} className="mb-4">
        <State loading={sch.isLoading} error={sch.error} />
        {sch.data && <div className="overflow-x-auto"><table className="text-xs"><thead><tr><th>Nhân viên</th>{sch.data[0]?.days.map((d: any) => <th key={d.date}>{d.date.slice(8)}/{d.date.slice(5, 7)}</th>)}</tr></thead>
          <tbody>{sch.data.map((e) => <tr key={e.employee_id}><td>{e.code} {e.name}</td>{e.days.map((d: any) => <td key={d.date} className="px-1">{d.leave ? <Cell d={{ state: d.leave.status === "approved" ? "leave" : "leave_pending", code: d.leave.code }} /> : <span className={`rounded px-1.5 py-0.5 font-semibold ${CLR[d.shift] ?? ""}`}>{d.shift}</span>}</td>)}</tr>)}</tbody></table></div>}</Card>}

      {can("shift.change_request") && <Card title="Đăng ký đổi ca (gửi trước giờ bắt đầu ca tối thiểu 12 giờ)" className="mb-4"><div className="flex flex-wrap gap-2">
        <input type="date" className="input" value={cd.work_date} onChange={(e) => setCd({ ...cd, work_date: e.target.value })} />
        <select className="input" value={cd.requested_shift_id} onChange={(e) => setCd({ ...cd, requested_shift_id: Number(e.target.value) })}><option value={0}>Chọn ca muốn đổi sang</option>{prodShifts.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.start}-{x.end})</option>)}</select>
        <input className="input min-w-56 flex-1" placeholder="Lý do" value={cd.reason} onChange={(e) => setCd({ ...cd, reason: e.target.value })} />
        <button className="btn-primary" disabled={!cd.work_date || !cd.requested_shift_id} onClick={() => req.mutate()}>Gửi đơn</button></div></Card>}
      {changes.data && changes.data.length > 0 && <Card title="Đơn đổi ca" className="mb-4"><Table head={["Mã đơn", "Nhân viên", "Ngày", "Ca hiện tại", "Ca đề nghị", "Lý do", "Trạng thái", ""]}>
        {changes.data.map((r) => <tr key={r.id}><td>{r.code}</td><td>{r.employee}</td><td>{dmy(r.work_date)}</td><td>{r.current}</td><td>{r.requested}</td><td>{r.reason}</td><td><Badge s={r.status} /></td>
          <td>{can("shift.change_approve") && r.status === "pending" && <span className="flex gap-1"><button className="btn-ok px-2 py-1 text-xs" onClick={() => dec.mutate({ id: r.id, approve: true })}>Duyệt</button><button className="btn-danger px-2 py-1 text-xs" onClick={() => dec.mutate({ id: r.id, approve: false })}>Từ chối</button></span>}</td></tr>)}</Table></Card>}

      {can("shift.register") && me.data?.items?.[0]?.work_type === "part_time" && <Card title="Đăng ký lịch làm part-time (chọn ngày và ca, Trưởng phòng sẽ duyệt)" className="mb-4">
        <div className="mb-2 flex flex-wrap gap-2"><select className="input" value={regForm.shift_id} onChange={(e) => setRegForm({ ...regForm, shift_id: Number(e.target.value) })}><option value={0}>Chọn ca</option>{ptShifts.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.start}-{x.end})</option>)}</select>
          <button className="btn-primary" disabled={!regForm.dates.length || !regForm.shift_id || register.isPending} onClick={() => register.mutate()}>Gửi đăng ký ({regForm.dates.length} ngày)</button></div>
        <div className="flex flex-wrap gap-2 text-sm">{nextDays.map((d) => <label key={d} className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1"><input type="checkbox" checked={regForm.dates.includes(d)} onChange={(e) => setRegForm({ ...regForm, dates: e.target.checked ? [...regForm.dates, d] : regForm.dates.filter((x) => x !== d) })} />{dmy(d)}</label>)}</div></Card>}
      {can("shift.assign_parttime") && <Card title="Xếp lịch part-time trong phòng" className="mb-4">
        <div className="mb-2 flex flex-wrap gap-2"><select className="input" value={pt.shift_id} onChange={(e) => setPt({ ...pt, shift_id: Number(e.target.value) })}><option value={0}>Chọn ca part-time</option>{ptShifts.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.start}-{x.end})</option>)}</select>
          <input type="date" className="input" value={pt.start} onChange={(e) => setPt({ ...pt, start: e.target.value })} /><input type="date" className="input" value={pt.end} onChange={(e) => setPt({ ...pt, end: e.target.value })} />
          <button className="btn-primary" disabled={!pt.ids.length || !pt.shift_id || assignPt.isPending} onClick={() => assignPt.mutate()}>Xếp lịch ({pt.ids.length} người)</button></div>
        <div className="flex flex-wrap gap-2 text-sm">{ptEmps.data?.items.filter((e: any) => e.work_type === "part_time").map((e: any) => <label key={e.id} className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1"><input type="checkbox" checked={pt.ids.includes(e.id)} onChange={(ev) => setPt({ ...pt, ids: ev.target.checked ? [...pt.ids, e.id] : pt.ids.filter((i) => i !== e.id) })} />{e.code} {e.full_name}</label>)}</div></Card>}
      {regs.data && regs.data.length > 0 && <Card title="Đăng ký lịch part-time" className="mb-4"><Table head={["Mã", "Nhân viên", "Ngày", "Ca", "Trạng thái", ""]}>
        {regs.data.slice(0, 15).map((r) => <tr key={r.id}><td>{r.code}</td><td>{r.employee_code} {r.employee}</td><td>{dmy(r.work_date)}</td><td>{r.shift}</td><td><Badge s={r.status} /></td>
          <td>{can("shift.register_approve") && r.status === "pending" && <span className="flex gap-1"><button className="btn-ok px-2 py-1 text-xs" onClick={() => decReg.mutate({ id: r.id, approve: true })}>Duyệt</button><button className="btn-danger px-2 py-1 text-xs" onClick={() => decReg.mutate({ id: r.id, approve: false })}>Từ chối</button></span>}</td></tr>)}</Table></Card>}

      <Card title="Lịch ngày lễ (nghỉ hưởng nguyên lương; đi làm tính OT 300%)">
        {can("holiday.manage") && <div className="mb-3 flex flex-wrap gap-2"><input type="date" className="input" value={hol.day} onChange={(e) => setHol({ ...hol, day: e.target.value })} /><input className="input" placeholder="Tên ngày lễ" value={hol.name} onChange={(e) => setHol({ ...hol, name: e.target.value })} />
          <button className="btn-outline" disabled={!hol.day || !hol.name} onClick={() => addHol.mutate()}>Thêm ngày lễ</button></div>}
        <div className="flex flex-wrap gap-2 text-sm">{holidays.data?.map((h) => <span key={h.day} className="rounded bg-violet-50 px-2 py-1 text-violet-700">{dmy(h.day)} – {h.name}</span>)}</div></Card>
    </div>
  );
}
