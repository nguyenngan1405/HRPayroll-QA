import { useQuery } from "@tanstack/react-query";
import { AlarmClock, CalendarDays, UserX } from "lucide-react";
import { useAuth } from "../lib/auth";
import { api } from "../lib/api";
import { Kpi, State } from "./ui";

export type PersonalCounts = { late: number; absent: number; leave: number; holiday?: number; records: number };
export default function PersonalAttendanceSummary() {
  const { user } = useAuth();
  const result = useQuery({
    queryKey: ["personal-attendance", user?.id],
    queryFn: () => api<PersonalCounts>("/reports/personal-attendance"),
    retry: 1,
  });
  return <section aria-label="Thống kê chuyên cần cá nhân" className="space-y-3">
    <div className="text-sm text-slate-500">Số lượt được ghi nhận trên bảng công của chính bạn (toàn bộ dữ liệu hiện có).</div>
    <State loading={result.isLoading} error={result.error}/>
    {result.data && <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi icon={<AlarmClock size={25}/>} label="Số lần đi muộn" value={result.data.late} tone="amber"/>
        <Kpi icon={<UserX size={25}/>} label="Số lần vắng" value={result.data.absent} tone="red"/>
        <Kpi icon={<CalendarDays size={25}/>} label="Số ngày nghỉ theo đơn" value={result.data.leave} tone="blue"/>
      </div>
      {result.data.records === 0 && <p className="text-xs text-slate-500">Chưa có bản ghi chấm công; các chỉ số bằng 0 không có nghĩa đã xác nhận đủ ngày công.</p>}
    </>}
  </section>;
}
