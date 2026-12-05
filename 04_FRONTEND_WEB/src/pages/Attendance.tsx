import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fingerprint, Users, CheckCircle2, Clock, XCircle, Lock } from "lucide-react";
import { downloadCsv } from "../lib/downloadCsv";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Badge, Card, Kpi, PageHeader, Pagination, State, Table } from "../components/ui";
import { dmy, LATE_LEVEL } from "../lib/format";
import SimulatedChannels from "../components/SimulatedChannels";

const workDays = new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

type AttendanceMonth = { month: string; records: number };
type AttendanceSummary = { month: string; total: number; records: number; present: number; late: number; absent: number; missing_out: number; leave: number; off: number };

export default function Attendance() {
  const { user, can } = useAuth();
  const personalOnly = user?.role === "worker" || user?.role === "office_staff";
  const qc = useQueryClient();
  const [selectedMonth, setSelectedMonth] = useState("");
  const [periodMode, setPeriodMode] = useState(false);
  const [kind, setKind] = useState("");
  const [dept, setDept] = useState("");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const months = useQuery({ queryKey: ["att-months"], queryFn: () => api<AttendanceMonth[]>("/attendance/months") });
  // Show the latest month with records by default, but allow any calendar month.
  const month = selectedMonth || months.data?.[0]?.month || "";
  const selection = `${periodMode ? "period" : "month"}=${encodeURIComponent(month)}`;
  const sum = useQuery({ queryKey: ["att-sum-month", selection], enabled: !!month,
    queryFn: () => api<AttendanceSummary>(`/attendance/summary?${selection}`) });
  const list = useQuery({ queryKey: ["att", selection, page, status, q, dept, kind], enabled: !!month,
    queryFn: () => api<any>(`/attendance?${selection}&page=${page}&page_size=25&status=${encodeURIComponent(status)}&q=${encodeURIComponent(personalOnly ? "" : q)}&department=${encodeURIComponent(personalOnly ? "" : dept)}&kind=${encodeURIComponent(personalOnly ? "" : kind)}`) });
  const periods = useQuery({ queryKey: ["periods"], queryFn: () => api<any[]>("/attendance/periods") });
  const punch = useMutation({ mutationFn: (kind: string) => api("/attendance/punch", { body: { kind } }),
    onSuccess: () => { setMsg("Đã ghi nhận chấm công"); qc.invalidateQueries({ queryKey: ["att"] }); qc.invalidateQueries({ queryKey: ["att-sum-month"] }); },
    onError: (e: Error) => setMsg(e.message) });
  const confirm = useMutation({ mutationFn: (id: number) => api<any>(`/attendance/periods/${id}/confirm`, { method: "POST" }),
    onSuccess: (r) => setMsg(`Đã xác nhận bảng công. Còn đơn chờ duyệt: ${r.warnings.pending_leave}, OT chờ duyệt: ${r.warnings.pending_ot}`),
    onError: (e: Error) => setMsg(e.message) });
  const lock = useMutation({ mutationFn: (id: number) => api<any>(`/attendance/periods/${id}/lock`, { method: "POST" }),
    onSuccess: (r) => { setMsg(`Đã khóa kỳ công. Đơn nghỉ chưa duyệt: ${r.warnings.pending_leave}, OT chưa duyệt: ${r.warnings.pending_ot}` + (r.warnings.unconfirmed_departments.length ? `. Phòng ban CHƯA được quản lý xác nhận: ${r.warnings.unconfirmed_departments.join(", ")}` : "")); qc.invalidateQueries({ queryKey: ["periods"] }); },
    onError: (e: Error) => setMsg(e.message) });
  const s = sum.data;
  const title = month ? `Danh sách chấm công tháng ${month.slice(5, 7)}/${month.slice(0, 4)}` : "Danh sách chấm công theo tháng";
  return (
    <div>
      <PageHeader icon={<Fingerprint />} title="Chấm công" sub="Xem đầy đủ bảng chấm công theo tháng; lọc nhân viên, trạng thái và ngày phát sinh"
        actions={user!.employee_id && can("attendance.punch") ? <><button className="btn-primary" onClick={() => punch.mutate("in")}>Check-in</button><button className="btn-danger" onClick={() => punch.mutate("out")}>Check-out</button></> : null} />
      {msg && <div className="mb-3 rounded-lg bg-blue-50 p-2 text-sm text-blue-700">{msg}</div>}
      <SimulatedChannels onMessage={setMsg} />
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <label htmlFor="attendance-month" className="text-sm font-semibold text-slate-700">Tháng hoặc kỳ chấm công</label><select aria-label="Cách xem chấm công" className="input" value={periodMode ? "period" : "calendar"} onChange={e => { setPeriodMode(e.target.value === "period"); setPage(1); }}><option value="calendar">Tháng dương lịch</option><option value="period">Kỳ công 26–25</option></select>
        <input id="attendance-month" type="month" className="input max-w-52" value={month} onChange={(e) => { setSelectedMonth(e.target.value); setPage(1); }} />
        <span className="text-sm text-slate-500">{s ? `${s.records} lượt chấm công trong tháng` : months.isLoading ? "Đang tải danh sách tháng..." : "Chọn tháng để xem"}</span>
      </div>
      {s && <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi icon={<Users />} label="Nhân viên trong phạm vi" value={s.total} />
        <Kpi icon={<CheckCircle2 />} label="Lượt đúng giờ" value={s.present} tone="green" />
        <Kpi icon={<Clock />} label="Lượt đi muộn" value={s.late} tone="amber" />
        <Kpi icon={<XCircle />} label="Lượt vắng" value={s.absent} tone="red" />
        <Kpi icon={<Lock />} label="Lượt thiếu check-out" value={s.missing_out} tone="purple" />
      </div>}
      <Card title={title} right={!personalOnly && <div className="flex flex-wrap gap-2">
        <input className="input w-48" placeholder="Tìm theo mã, tên..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <input className="input w-44" placeholder="Phòng ban" value={dept} onChange={e => { setDept(e.target.value); setPage(1); }} />
        <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Tất cả trạng thái</option><option value="present">Đúng giờ</option><option value="late">Đi muộn</option>
          <option value="absent">Vắng mặt</option><option value="missing_out">Thiếu check-out</option><option value="leave">Nghỉ phép</option>
        </select>
        {can("contract.view") && <select className="input" aria-label="Loại hợp đồng" value={kind} onChange={e => { setKind(e.target.value); setPage(1); }}><option value="">Tất cả hợp đồng</option><option value="indefinite">Không xác định thời hạn</option><option value="fixed_term">Xác định thời hạn</option></select>}
        {can("contract.view") && <button className="btn-outline" disabled={!month || !list.data?.total} onClick={() => {
          const filters=new URLSearchParams(selection);
          Object.entries({status,q,department:dept,kind}).forEach(([key,value]) => filters.set(key,value));
          downloadCsv("/attendance",filters,`cham-cong-${month}.csv`,
            ["Ngày","Mã NV","Họ tên","Phòng ban","Ca","Vào","Ra","Công","Trạng thái"],
            ["work_date","code","name","department","shift","check_in","check_out","work_day","status"]).catch((error: Error) => setMsg(error.message));
        }}>Xuất CSV</button>}
      </div>}>
        <p className="mb-3 text-xs text-slate-500">{periodMode ? "Từ ngày 26 tháng trước đến hết ngày 25 tháng đã chọn." : "Hiển thị theo tháng dương lịch, từ ngày đầu đến ngày cuối tháng."}</p>
        <State loading={months.isLoading || (!!month && list.isLoading)} error={months.error || list.error} empty={!months.isLoading && (!month || list.data?.items.length === 0)} />
        {list.data && list.data.items.length > 0 && <><Table head={["Ngày", "Mã NV", "Họ và tên", "Phòng ban", "Ca", "Giờ vào", "Giờ ra", "Giờ làm", "Muộn (phút)", "Mức", "Phạt đi muộn", "Công", "Trạng thái"]}>
          {list.data.items.map((r: any) => <tr key={r.id}>
            <td className="whitespace-nowrap font-medium">{dmy(r.work_date)}</td><td>{r.code}</td><td>{r.name}</td><td>{r.department}</td>
            <td>{r.shift ?? "-"}</td><td>{r.check_in ?? "-"}</td><td>{r.check_out ?? "-"}</td><td>{r.worked_hours}</td>
            <td className={r.late_minutes ? "text-red-500" : ""}>{r.late_minutes || "-"}</td><td>{LATE_LEVEL[r.late_level] ?? r.late_level}</td><td>{Number(r.late_penalty||0).toLocaleString("vi-VN")}</td>
            <td>{workDays.format(Number(r.work_day ?? 0))}{r.deduction_day > 0 && <span className="text-xs text-red-500"> (-{workDays.format(Number(r.deduction_day))})</span>}</td><td><Badge s={r.status} label={r.rest_day_type && r.check_out ? "Tăng ca ngày nghỉ" : undefined} /></td>
          </tr>)}</Table>
          <Pagination page={page} total={list.data.total} size={25} onPage={setPage} /></>}
      </Card>
      {!personalOnly && <Card title="Kỳ công & khóa công (chốt ngày 25)" className="mt-4">
        <p className="mb-3 text-sm text-slate-600">Kỳ công tháng M tính từ ngày 26 tháng trước đến hết ngày 25 tháng M. Chỉ khóa sau khi hết kỳ, tất cả phòng ban đã xác nhận và không còn đơn phép/OT chờ duyệt. Việc khóa do HR thực hiện, không tự động theo lịch.</p>
        <Table head={["Kỳ", "Từ ngày", "Đến ngày", "Trạng thái", "Thao tác"]}>{periods.data?.map((p) => <tr key={p.id}><td>{String(p.month).padStart(2, "0")}/{p.year}</td><td>{dmy(p.start)}</td><td>{dmy(p.end)}</td><td><Badge s={p.status} />{p.status === "open" && p.end < new Date().toLocaleDateString("en-CA", {timeZone:"Asia/Ho_Chi_Minh"}) && <span className="ml-2 text-xs text-amber-700">Đến hạn đối soát</span>}</td>
          <td>{p.status === "open" && p.end <= new Date().toLocaleDateString("en-CA", {timeZone:"Asia/Ho_Chi_Minh"}) && can("attendance.confirm") && <button className="btn-outline px-3 py-1 text-xs" onClick={() => confirm.mutate(p.id)}>Xác nhận bảng công</button>}{p.status === "open" && p.end <= new Date().toLocaleDateString("en-CA", {timeZone:"Asia/Ho_Chi_Minh"}) && can("attendance.lock") && <button className="btn-outline px-3 py-1 text-xs" onClick={() => window.confirm("Khóa bảng công kỳ này? Sau khi khóa sẽ không sửa được theo luồng thông thường.") && lock.mutate(p.id)}>Khóa bảng công</button>}</td></tr>)}</Table>
      </Card>}
    </div>
  );
}
