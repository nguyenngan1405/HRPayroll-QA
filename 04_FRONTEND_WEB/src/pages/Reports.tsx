import { useQuery } from "@tanstack/react-query";
import { BarChart3 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../lib/api";
import { Card, PageHeader, State, Table } from "../components/ui";
import { useAuth } from "../lib/auth";
import PersonalAttendanceSummary from "../components/PersonalAttendanceSummary";

export default function Reports() {
  const {user}=useAuth();
  const personal=user?.role==="worker"||user?.role==="office_staff";
  const r = useQuery({ queryKey: ["dept-report"], enabled: !personal, queryFn: () => api<any[]>("/reports/departments") });
  if(personal)return <div><PageHeader icon={<BarChart3/>} title="Thống kê chuyên cần của tôi" sub="Chỉ hiển thị dữ liệu của tài khoản đang đăng nhập"/><PersonalAttendanceSummary/></div>;
  return (
    <div>
      <PageHeader icon={<BarChart3 />} title="Báo cáo thống kê" sub="Báo cáo chuyên cần theo phòng ban (trong phạm vi dữ liệu được phép xem)" />
      <State loading={r.isLoading} error={r.error} empty={r.data?.length === 0} />
      {r.data && <div className="space-y-4">
        <Card title="Số lượt đi muộn / vắng / nghỉ phép theo phòng ban"><ResponsiveContainer width="100%" height={280}><BarChart data={r.data}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="department" fontSize={11} /><YAxis fontSize={11} /><Tooltip /><Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="late" name="Đi muộn" fill="#f59e0b" /><Bar dataKey="absent" name="Vắng" fill="#ef4444" /><Bar dataKey="leave" name="Nghỉ phép" fill="#1a6cf0" /></BarChart></ResponsiveContainer></Card>
        <Card title="Báo cáo chi tiết theo phòng ban"><Table head={["Phòng ban", "Khối", "Nhân viên", "Tỷ lệ đúng giờ (%)", "Đi muộn", "Vắng", "Nghỉ phép"]}>
          {r.data.map((d) => <tr key={d.department}><td>{d.department}</td><td>{d.block === "office" ? "Văn phòng" : "Sản xuất"}</td><td>{d.employees}</td><td>{d.on_time_rate}</td><td>{d.late}</td><td>{d.absent}</td><td>{d.leave}</td></tr>)}</Table></Card></div>}
    </div>
  );
}
