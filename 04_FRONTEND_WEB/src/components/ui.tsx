import { ReactNode } from "react";
import { STATUS } from "../lib/format";

export const Badge = ({ s, label }: { s: string; label?: string }) => {
  const [t, c] = STATUS[s] ?? [s, "bg-slate-100 text-slate-600"];
  return <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${c}`}>{label ?? t}</span>;
};

export function PageHeader({ icon, title, sub, actions }: { icon: ReactNode; title: string; sub: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="grid h-12 w-12 place-items-center rounded-xl bg-brand-50 text-brand">{icon}</div>
        <div><h1 className="text-2xl font-bold text-navy-900">{title}</h1><p className="text-sm text-slate-500">{sub}</p></div>
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

export function Kpi({ icon, label, value, hint, tone = "blue" }: { icon: ReactNode; label: string; value: ReactNode; hint?: string; tone?: "blue" | "green" | "amber" | "red" | "purple" }) {
  const t = { blue: "bg-blue-50 text-blue-600", green: "bg-emerald-50 text-emerald-600", amber: "bg-amber-50 text-amber-600", red: "bg-red-50 text-red-500", purple: "bg-violet-50 text-violet-600" }[tone];
  return (
    <div className="card flex items-center gap-4 p-4">
      <div className={`grid h-14 w-14 shrink-0 place-items-center rounded-xl ${t}`}>{icon}</div>
      <div className="min-w-0"><div className="text-xs text-slate-500">{label}</div><div className="text-2xl font-bold text-navy-900">{value}</div>
        {hint && <div className="text-xs text-slate-400">{hint}</div>}</div>
    </div>
  );
}

export const Card = ({ title, children, right, className = "" }: { title?: string; children: ReactNode; right?: ReactNode; className?: string }) => (
  <div className={`card p-4 ${className}`}>
    {title && <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold text-navy-900">{title}</h3>{right}</div>}
    {children}
  </div>
);

export function Pagination({ page, total, size, onPage }: { page: number; total: number; size: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const from = total ? (page - 1) * size + 1 : 0;
  const numbers = pages <= 9 ? Array.from({length:pages},(_,i)=>i+1)
    : [...new Set([1, ...Array.from({length:5},(_,i)=>Math.min(Math.max(page-2,2),pages-5)+i), pages])];
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 text-sm text-slate-500">
      <span>Hiển thị {from}–{Math.min(page * size, total)} / {total}</span>
      {pages > 1 && <nav aria-label="Phân trang" className="flex max-w-full flex-wrap items-center gap-1">
        <button className="btn border border-slate-200 px-2 py-1" aria-label="Trang trước" disabled={page <= 1} onClick={() => onPage(page - 1)}>‹</button>
        {numbers.map((n,i)=><span className="flex items-center gap-1" key={n}>
          {i>0 && n>numbers[i-1]+1 && <span className="px-0.5" aria-hidden="true">…</span>}
          <button type="button" aria-label={`Trang ${n}`} aria-current={n===page ? "page" : undefined}
            className={`min-w-7 rounded border px-1.5 py-1 ${n===page ? "border-brand bg-brand text-white" : "border-slate-200 hover:bg-slate-50"}`}
            onClick={() => onPage(n)}>{n}</button>
        </span>)}
        <button className="btn border border-slate-200 px-2 py-1" aria-label="Trang sau" disabled={page >= pages} onClick={() => onPage(page + 1)}>›</button>
      </nav>}
    </div>
  );
};

export const State = ({ loading, error, empty }: { loading?: boolean; error?: unknown; empty?: boolean }) => {
  if (loading) return <div className="p-8 text-center text-slate-400">Đang tải dữ liệu...</div>;
  if (error) return <div className="p-8 text-center text-red-500">Lỗi: {(error instanceof Error && error.message) || "Không tải được dữ liệu. Vui lòng thử lại."}</div>;
  if (empty) return <div className="p-8 text-center text-slate-400">Không có dữ liệu</div>;
  return null;
};

export const Table = ({ head, children }: { head: string[]; children: ReactNode }) => (
  <div className="overflow-x-auto"><table className="w-full"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
);

export const Avatar = ({ name, src, size = "sm" }: { name: string; src?: string | null; size?: "sm" | "md" | "lg" | "xl" }) => {
  const dim = {sm:"h-8 w-8 text-xs", md:"h-10 w-10 text-sm", lg:"h-12 w-12 text-base", xl:"h-24 w-24 text-2xl"}[size];
  return <span className={`inline-grid shrink-0 overflow-hidden place-items-center rounded-full border-2 border-white bg-gradient-to-br from-blue-100 to-indigo-100 font-bold text-brand shadow-sm align-middle ${dim}`} aria-label={`Ảnh đại diện ${name}`}>
    {src ? <img src={src} alt={`Ảnh ${name}`} className="h-full w-full object-cover"/> : name.trim().split(/\s+/).slice(-2).map(x=>x[0]?.toUpperCase()).join("")}
  </span>;
};

export const Denied = () => <div className="card mx-auto mt-10 max-w-md p-8 text-center"><div className="mb-2 text-4xl">🔒</div><h2 className="text-lg font-bold text-navy-900">Bạn không có quyền truy cập chức năng này</h2><p className="mt-1 text-sm text-slate-500">Chức năng này không thuộc vai trò của bạn. Liên hệ quản trị nếu cần thêm quyền.</p></div>;
