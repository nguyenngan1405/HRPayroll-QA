export const vnd = (n: number) => new Intl.NumberFormat("vi-VN").format(Math.round(n));
const compactAmount = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
export const bil = (n: number) => n >= 1e9 ? `${compactAmount.format(n / 1e9)} tỷ` : n >= 1e6 ? `${compactAmount.format(n / 1e6)} triệu` : vnd(n);
export const dmy = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "-");
export const STATUS: Record<string, [string, string]> = {
  present: ["Đúng giờ", "bg-emerald-50 text-emerald-600"], early: ["Về sớm", "bg-amber-50 text-amber-600"],
  late: ["Đi muộn", "bg-amber-50 text-amber-600"], missing_out: ["Thiếu check-out", "bg-orange-50 text-orange-600"],
  absent: ["Vắng mặt", "bg-red-50 text-red-600"], leave: ["Nghỉ phép", "bg-blue-50 text-blue-600"], off: ["Nghỉ", "bg-slate-100 text-slate-500"],
  pending: ["Chờ duyệt", "bg-amber-50 text-amber-600"], approved: ["Đã duyệt", "bg-emerald-50 text-emerald-600"],
  rejected: ["Từ chối", "bg-red-50 text-red-600"], calculated: ["Đã tính lương", "bg-blue-50 text-blue-600"],
  pending_approval: ["Chờ phê duyệt", "bg-amber-50 text-amber-600"], published: ["Đã phát hành", "bg-emerald-50 text-emerald-600"],
  pending_resignation: ["Đã thông báo nghỉ việc", "bg-amber-50 text-amber-700"],
  active: ["Đang làm việc", "bg-emerald-50 text-emerald-600"], resigned: ["Nghỉ việc", "bg-red-50 text-red-600"],
  holiday: ["Nghỉ lễ", "bg-violet-50 text-violet-600"], planned: ["Đã phân công", "bg-blue-50 text-blue-600"], cancelled: ["Đã hủy", "bg-slate-100 text-slate-500"],
  terminated: ["Đã chấm dứt", "bg-slate-100 text-slate-500"],
  open: ["Đang mở", "bg-blue-50 text-blue-600"], locked: ["Đã khóa", "bg-slate-100 text-slate-600"],
};
export const LEAVE_KIND: Record<string, string> = { annual: "Nghỉ phép năm", sick: "Nghỉ ốm", personal: "Nghỉ việc riêng", unpaid: "Nghỉ không lương", explanation: "Giải trình" };
export const LATE_LEVEL: Record<string, string> = { none: "-", grace: "Ân hạn", grace_exceeded: "Quá ân hạn", level1: "Muộn mức 1", level2: "Muộn mức 2", absent_morning: "Vắng sáng", late_recorded: "Đi muộn" };
export const DAY_TYPE: Record<string, string> = { weekday: "Ngày thường", weekly_off: "Nghỉ hằng tuần", holiday: "Ngày lễ" };
