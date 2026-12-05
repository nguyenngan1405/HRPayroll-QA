import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, AlertTriangle } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { bil, dmy, vnd } from "../lib/format";
import { Card, PageHeader, State, Table } from "../components/ui";

// Căn cứ pháp lý của từng phiên bản: văn bản, ngày ban hành, hiệu lực, đường dẫn, trạng thái xác minh (ai, khi nào), hạn rà soát.
const Legal = ({ p }: { p: any }) => <div data-testid={`legal-${p.kind}-${p.id}`} className="mb-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
  <div>Căn cứ: <b>{p.instrument ?? "chưa ghi văn bản"}</b>{p.issued_on ? ` · ban hành ${dmy(p.issued_on)}` : ""} · hiệu lực {dmy(p.effective_from)}{p.effective_to ? ` – ${dmy(p.effective_to)}` : " (đang áp dụng)"} · phiên bản {p.version ?? "-"}</div>
  <div>{p.source_url ? <a className="text-blue-600 underline" href={p.source_url} target="_blank" rel="noreferrer">Mở văn bản gốc</a> : "Chưa có đường dẫn văn bản"}{p.review_due ? ` · hạn rà soát ${dmy(p.review_due)}` : ""}</div>
  <div>Xác minh trong hệ thống: {p.is_verified ? `đã xác minh${p.verification?.verified_by ? ` bởi người dùng #${p.verification.verified_by}` : ""}${p.verification?.verified_at ? ` lúc ${dmy(p.verification.verified_at)}` : ""}${p.verification?.legal_basis ? ` – ${p.verification.legal_basis}` : ""}` : "CHƯA xác minh (bảng lương dùng phiên bản này sẽ có cảnh báo)"}{Array.isArray(p.verification_history) && p.verification_history.length ? ` · lịch sử: ${p.verification_history.length} lần xác minh` : ""}</div>
</div>;
const Ver = ({ ok }: { ok: boolean }) => <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${ok ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-700"}`}>{ok ? "Đã xác minh" : "CHƯA xác minh"}</span>;

export default function Policies() {
  const { can: perm } = useAuth(); const qc = useQueryClient();
  const r = useQuery({ queryKey: ["policies"], queryFn: () => api<any>("/policies") });
  const legal = useQuery({ queryKey: ["legal"], queryFn: () => api<any>("/policies/legal-reference") });
  const verify = useMutation({ mutationFn: (p: {path:string; legal_basis:string; evidence_ref:string}) => api(p.path, { method: "POST", body:{legal_basis:p.legal_basis,evidence_ref:p.evidence_ref,confirm:true} }), onSuccess: () => qc.invalidateQueries({ queryKey: ["policies"] }) });
  const can = perm("policy.verify");
  const ask = (path: string) => { const legal_basis=window.prompt("Căn cứ pháp lý đã đối chiếu (số hiệu, điều khoản)")?.trim(); if(!legal_basis)return; const evidence_ref=window.prompt("Mã chứng từ xác minh")?.trim(); if(!evidence_ref)return; if(window.confirm("Xác nhận đã đối chiếu văn bản có hiệu lực?"))verify.mutate({path,legal_basis,evidence_ref}); };
  const [draft,setDraft]=useState<Record<string,string>|null>(null);
  const save=useMutation({mutationFn:(body:Record<string,unknown>)=>api('/policies/config',{method:'POST',body}),onSuccess:()=>{setDraft(null);qc.invalidateQueries({queryKey:['policies']});qc.invalidateQueries({queryKey:['legal']});}});
  const fields=[['ot_mult_weekday','OT ngày thường',1.5],['ot_mult_weekly_off','OT nghỉ tuần',2],['ot_mult_holiday','OT ngày lễ',3],['night_allowance_rate','Phụ cấp đêm (%)',30],['ot_limit_month_hours','Giới hạn OT tháng',1],['ot_limit_year_hours','Giới hạn OT năm',1]] as const;
  return (
    <div>
      <PageHeader icon={<ShieldCheck />} title="Bảo hiểm & Thuế" sub="Cấu hình BHXH, BHYT, BHTN và thuế TNCN có hiệu lực theo thời gian" />
      <State loading={r.isLoading} error={r.error} />
      {r.isError && <button className="btn-outline" onClick={() => r.refetch()}>Tải lại chính sách</button>}
      <State loading={legal.isLoading} error={legal.error} />
      <State error={verify.error} />
      {r.data && <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle size={18} className="mt-0.5 shrink-0" />
          Tham số thuế/bảo hiểm trong dữ liệu demo CHƯA được xác minh. Hệ thống chặn gửi duyệt bảng lương cho đến khi Kế toán/Ban Giám đốc xác minh với quy định hiện hành.</div>
        {legal.data?.contract_overview && <Card title="Tổng quan: các loại hợp đồng công ty áp dụng – lương, BHXH, thuế TNCN">
          <p className="mb-2 text-sm">Lương tối thiểu vùng đang áp dụng: {legal.data.contract_overview.minimum_wage}</p>
          <div data-testid="contract-overview" className="grid gap-3 lg:grid-cols-2">{(legal.data.contract_overview.rows ?? []).map((c: any) => <div key={c.kind} data-testid="contract-type" className="rounded-xl border border-slate-200 p-3 text-sm">
            <div className="mb-1 font-semibold text-navy-900">{c.kind}</div><div className="mb-2 text-xs text-slate-500">{c.used_for}</div>
            <dl className="space-y-1.5">{[["Mức lương", c.salary], ["BHXH / BHYT / BHTN", c.insurance], ["Thuế TNCN", c.tax]].map(([k, v]) => <div key={k} className="grid grid-cols-[8.5rem_1fr] gap-2"><dt className="text-xs font-medium text-slate-500">{k}</dt><dd>{v}</dd></div>)}</dl>
            <div className="mt-2 text-xs text-slate-400">Căn cứ: {c.basis}</div></div>)}</div>
          <p className="mt-2 text-xs text-slate-500">Số liệu lấy từ phiên bản chính sách đang hiệu lực (lương tối thiểu từ {dmy(legal.data.contract_overview.as_of_policies.minimum_wage)}, bảo hiểm từ {dmy(legal.data.contract_overview.as_of_policies.insurance)}, thuế từ {dmy(legal.data.contract_overview.as_of_policies.tax)}).</p></Card>}
        {legal.data?.standard_days && <Card title={`Công chuẩn để hưởng đủ lương cơ bản – kỳ ${legal.data.standard_days.period.month}/${legal.data.standard_days.period.year}`}>
          <div data-testid="standard-days" className="mb-2 flex flex-wrap gap-4 text-sm"><span>Văn phòng: <b>{legal.data.standard_days.mode === "fixed" ? legal.data.standard_days.fixed : legal.data.standard_days.office_days} ngày</b></span><span>Sản xuất: <b>theo lịch ca</b> (tối đa {legal.data.standard_days.production_week_days} ngày nếu làm T2–T7)</span><span>Kỳ: {dmy(legal.data.standard_days.period.start)} – {dmy(legal.data.standard_days.period.end)}</span></div>
          <ul className="list-disc pl-5 text-sm text-slate-700">{legal.data.standard_days.explanation.map((x: string) => <li key={x}>{x}</li>)}</ul></Card>}
        {legal.data && <Card title="Tra cứu: hệ số tăng ca & giới hạn làm thêm">
          <Table head={["Loại ngày", "Làm thêm ban ngày", "Làm thêm ban đêm (22:00–06:00)", "Ghi chú"]}>{(Array.isArray(legal.data.ot_rates) ? legal.data.ot_rates : []).map((o: any) => <tr key={o.day_type}><td>{o.day_type}</td><td className="font-semibold">{o.day}</td><td>{o.night}</td><td>{o.note ?? ""}</td></tr>)}</Table>
          <p className="my-2 text-sm">Làm việc ca đêm: cộng thêm {legal.data.night_work_premium}. Giới hạn làm thêm: {legal.data.limits?.ot_month_hours} giờ/tháng · {legal.data.limits?.ot_year_hours} giờ/năm ({legal.data.limits?.month_year_basis}). Giới hạn theo ngày tùy chế độ giờ làm của hồ sơ:</p>
          <div data-testid="ot-day-rules"><Table head={["Chế độ / loại ngày", "Giới hạn trong ngày", "Căn cứ"]}>{(Array.isArray(legal.data.limits?.day_rules) ? legal.data.limits.day_rules : []).map((r: any) => <tr key={r.regime}><td>{r.label}</td><td className="whitespace-normal">{r.rule}</td><td className="whitespace-normal text-xs">{r.basis}</td></tr>)}</Table></div>
          <p className="my-2 text-xs text-slate-500">Vượt giới hạn chỉ cảnh báo: tiền làm thêm vẫn trả đủ, phần miễn thuế chờ Kế toán rà soát.</p>
          <ul className="mt-2 list-disc pl-5 text-xs text-slate-600">{(Array.isArray(legal.data.notes) ? legal.data.notes : []).map((n: string) => <li key={n}>{n}</li>)}</ul></Card>}
        <Card title="Cấu hình tính lương & chấm công (có phiên bản)"><Table head={["Phiên bản", "Hiệu lực từ", "Công chuẩn", "OT ngày thường", "OT nghỉ tuần", "OT lễ", "Phụ cấp ca đêm (%)", "Ân hạn/tháng", "Phạt đi muộn"]}>
          {(Array.isArray(r.data.configs) ? r.data.configs : []).map((c: any) => <tr key={c.id}><td>{c.version}</td><td>{dmy(c.effective_from)}</td><td>{c.standard_days_mode === "fixed" ? `${c.standard_days} ngày cố định` : "Theo lịch kỳ"}</td><td>{c.ot_mult_weekday}x</td><td>{c.ot_mult_weekly_off}x</td><td>{c.ot_mult_holiday}x</td><td>{c.night_allowance_rate}</td><td>{c.grace_per_month}</td><td>{c.late_fine_enabled ? vnd(c.late_fine_amount) + " đ" : "Tắt"}</td></tr>)}</Table></Card>
        {perm("config.manage") && <Card title="Điều chỉnh cấu hình lương">
          {!draft ? <button className="btn-outline" onClick={()=>{const current=[...(r.data.configs??[])].filter((c:any)=>c.effective_from<=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Ho_Chi_Minh'})).sort((a:any,b:any)=>b.effective_from.localeCompare(a.effective_from)||b.version-a.version)[0]??{};setDraft(Object.fromEntries([['effective_from',''],...fields.map(([k,,min])=>[k,String(current[k]??min)]),['note','']]));}}>Tạo phiên bản cấu hình</button> : <form className="space-y-3" onSubmit={e=>{e.preventDefault();save.mutate({effective_from:draft.effective_from,note:draft.note,...Object.fromEntries(fields.map(([k])=>[k,Number(draft[k])]))});}}>
          <p className="text-sm">Áp dụng theo ngày hiệu lực; không thay đổi bảng lương đã duyệt. Công chuẩn và quy tắc đi muộn giữ theo SRS.</p>
          <label className="block">Ngày hiệu lực<input className="input" type="date" required value={draft.effective_from} onChange={e=>setDraft({...draft,effective_from:e.target.value})}/></label>
          <div className="grid gap-2 md:grid-cols-2">{fields.map(([k,label,min])=><label key={k}>{label}<input className="input" type="number" required min={min} max={k==='ot_limit_month_hours'?40:k==='ot_limit_year_hours'?200:undefined} step="any" value={draft[k]} onChange={e=>setDraft({...draft,[k]:e.target.value})}/></label>)}</div>
          <label className="block">Lý do thay đổi<input className="input" required value={draft.note} onChange={e=>setDraft({...draft,note:e.target.value})}/></label>
          <State error={save.error}/><button className="btn-primary" disabled={save.isPending} type="submit">Lưu phiên bản</button> <button className="btn-outline" type="button" disabled={save.isPending} onClick={()=>setDraft(null)}>Hủy</button></form>}
        </Card>}
        <Card title="Bảo hiểm bắt buộc">{(Array.isArray(r.data.insurance) ? r.data.insurance : []).map((i: any) => <div key={i.id} className="mb-3">
          <div className="mb-2 flex items-center gap-3 text-sm">Hiệu lực từ {dmy(i.effective_from)} <Ver ok={i.is_verified} />{can && !i.is_verified && <button className="btn-outline px-2 py-1 text-xs" onClick={() => ask(`/policies/insurance/${i.id}/verify`)}>Xác minh</button>}</div>
          <Legal p={i} />
          <Table head={["Khoản mục", "Người lao động (%)", "Doanh nghiệp (%)"]}><tr><td>BHXH</td><td>{i.emp_bhxh}</td><td>{i.co_bhxh}</td></tr><tr><td>BHYT</td><td>{i.emp_bhyt}</td><td>{i.co_bhyt}</td></tr>
            <tr><td>BHTN</td><td>{i.emp_bhtn}</td><td>{i.co_bhtn}</td></tr><tr><td>TNLĐ-BNN</td><td>-</td><td>{i.co_tnld}</td></tr></Table>
          <p className="mt-1 text-xs text-slate-500">Mức tham chiếu (sàn tính trần): {vnd(i.reference_salary)} đ · Trần BHXH/BHYT (20 lần): {vnd(i.salary_cap)} đ. {i.note}</p></div>)}
          {r.data.monthly_estimate_uncapped && <p className="text-sm text-slate-600">Ước tính tháng (chưa áp trần): DN {bil(r.data.monthly_estimate_uncapped.company)} · NLĐ {bil(r.data.monthly_estimate_uncapped.employee)}</p>}</Card>
        <Card title="Thuế TNCN (biểu lũy tiến từng phần theo tháng)">{(Array.isArray(r.data.tax) ? r.data.tax : []).map((t: any) => <div key={t.id}>
          <div className="mb-2 flex items-center gap-3 text-sm">Hiệu lực từ {dmy(t.effective_from)} <Ver ok={t.is_verified} />{can && !t.is_verified && Array.isArray(t.brackets) && t.brackets.length > 0 && t.brackets.every((b: any) => Array.isArray(b) && b.length === 2) && <button className="btn-outline px-2 py-1 text-xs" onClick={() => ask(`/policies/tax/${t.id}/verify`)}>Xác minh</button>}</div>
          <Legal p={t} />
          <p className="text-sm">Giảm trừ bản thân {vnd(t.personal_deduction)} đ · Người phụ thuộc {vnd(t.dependent_deduction)} đ/người</p>
          <p className="text-sm">Không ký HĐLĐ, HĐLĐ dưới 3 tháng hoặc hợp đồng thử việc riêng: khấu trừ {t.flat_rate}% trên mỗi lần chi từ {vnd(t.flat_threshold)} đ (dưới mức này chỉ khấu trừ khi người lao động yêu cầu; được nộp cam kết nếu đủ điều kiện). Thử việc ghi trong HĐLĐ từ 3 tháng: biểu lũy tiến.</p>
          <p data-testid="tax-exemptions" className="text-sm">Thu nhập miễn thuế đang áp dụng: {t.ot_exemption_2026 ? "toàn bộ tiền lương làm thêm giờ theo mức luật định (trong giới hạn giờ)" : "phần chênh lệch làm thêm giờ"}{t.full_night_exemption ? "; toàn bộ tiền lương làm việc ban đêm theo mức luật định" : "; phần chênh lệch làm đêm"}{t.meal_exempt_cap ? `; tiền ăn giữa ca đến ${vnd(t.meal_exempt_cap)} đ/tháng` : ""}. Cá nhân không cư trú: {t.nonresident_rate ?? 20}%.</p><Table head={["Bậc", "Thu nhập tính thuế đến (đ/tháng)", "Thuế suất (%)"]}>{(Array.isArray(t.brackets) ? t.brackets.filter((b: any) => Array.isArray(b) && b.length === 2) : []).map((b: any, i: number) => <tr key={i}><td>{i + 1}</td><td>{b[0] ? vnd(b[0]) : "Trên mức trước"}</td><td>{b[1]}</td></tr>)}</Table>
          {(!Array.isArray(t.brackets) || !t.brackets.length || t.brackets.some((b: any) => !Array.isArray(b) || b.length !== 2)) && <p className="mt-2 text-red-600" role="alert">Biểu thuế thiếu hoặc sai định dạng. Không xác minh hoặc dùng để tính lương.</p>}<p className="mt-1 text-xs text-amber-700">{t.note}</p></div>)}</Card></div>}
    </div>
  );
}
