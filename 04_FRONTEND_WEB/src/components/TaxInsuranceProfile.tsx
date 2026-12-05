import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { Card, State } from "./ui";

const funds = [["bhxh", "BHXH"], ["bhyt", "BHYT"], ["bhtn", "BHTN"]] as const;
type Fund = typeof funds[number][0];
type Flags = Partial<Record<Fund, boolean>>;
type Profile = {
  tax_residency: string;
  insurance_elsewhere: Flags;
  insurance_exemptions: Flags;
  returned_to_work_on?: string;
  long_term_sick: boolean;
  insurance_continue_agreement: boolean;
  request_flat_withholding: boolean;
  flat_withholding_commitment: boolean;
};
const toggles = [
  ["long_term_sick", "Nghỉ ốm dài ngày"],
  ["insurance_continue_agreement", "Có thỏa thuận tiếp tục đóng BHXH"],
  ["request_flat_withholding", "Có yêu cầu khấu trừ 10% dưới ngưỡng"],
  ["flat_withholding_commitment", "Có cam kết tạm chưa khấu trừ"],
] as const;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());

export default function TaxInsuranceProfile({ employeeId }: { employeeId: number }) {
  const key = ["tax-profile", employeeId];
  const profile = useQuery({ queryKey: key, queryFn: () => api<Profile>(`/employees/${employeeId}/tax-profile`) });
  return <Card title="Hồ sơ thuế và bảo hiểm">
    <State loading={profile.isLoading} error={profile.error} />
    {profile.data && <ProfileForm key={employeeId} employeeId={employeeId} profile={profile.data} />}
  </Card>;
}

function ProfileForm({ employeeId, profile }: { employeeId: number; profile: Profile }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"insurance"|"residence"|"tax">("insurance");
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (body: unknown) => api(`/employees/${employeeId}/tax-profile`, { method: "PUT", body }),
    onSuccess: () => { setSaved(true); qc.invalidateQueries({ queryKey: ["tax-profile", employeeId] }); },
    onMutate: () => setSaved(false),
  });
  const checkbox = (name: string, text: string, checked = false) =>
    <label key={name} className="block"><input type="checkbox" name={name} defaultChecked={checked} /> {text}</label>;
  return <div className="space-y-3 text-sm">
    <label>Nội dung khai báo <select className="input" value={tab} onChange={e=>{setTab(e.target.value as typeof tab);setSaved(false);save.reset();}}>
      <option value="insurance">Bảo hiểm và khấu trừ</option><option value="residence">Cư trú thuế</option><option value="tax">Ủy quyền quyết toán</option>
    </select></label>
    <p>Cư trú hiện tại: {profile.tax_residency === "nonresident" ? "Không cư trú" : "Cư trú"}</p>
    <form key={tab} className="space-y-2" onSubmit={event=>{
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const yes = (name: string) => data.has(name);
      const evidence_ref = String(data.get("evidence") ?? "").trim();
      if (tab === "insurance") {
        save.mutate({
          insurance_elsewhere: Object.fromEntries(funds.map(([fund]) => [fund, yes("elsewhere")])),
          insurance_exemptions: Object.fromEntries(funds.map(([fund]) => [fund, yes(fund)])),
          returned_to_work_on: data.get("returned") || null, evidence_ref,
          ...Object.fromEntries(toggles.map(([name]) => [name, yes(name)])),
        });
      } else if (tab === "residence") {
        save.mutate({ determined_on: data.get("determined"), evidence_ref,
          residency_basis: { days_present: Number(data.get("days")), permanent_residence: yes("permanent"), lease_days: Number(data.get("lease") || 0) },
        });
      } else {
        save.mutate({ declaration: {
          year: Number(data.get("year")), evidence_ref, authorize_company: yes("authorize"),
          has_other_income: yes("other"), other_income_avg_monthly: Number(data.get("income") || 0),
          other_income_withheld_10: yes("withheld"), finalize_other_income: yes("include"),
          joined_from_other_employer: yes("joined"), transfer_by_reorganization: yes("reorg"),
          dependent_months: Number(data.get("dependents") || 0),
        } });
      }
    }}>
      {tab === "insurance" && <>
        {checkbox("elsewhere", "Đã đóng cả ba quỹ theo HĐLĐ làm căn cứ ở nơi khác", funds.every(([fund]) => profile.insurance_elsewhere?.[fund]))}
        {funds.map(([fund, label]) => checkbox(fund, `Miễn đóng ${label} theo hồ sơ`, profile.insurance_exemptions?.[fund]))}
        {toggles.map(([name, label]) => checkbox(name, label, profile[name]))}
        <label className="block">Ngày trở lại làm việc <input className="input" type="date" name="returned" defaultValue={profile.returned_to_work_on ?? ""} /></label>
      </>}
      {tab === "residence" && <>
        <label className="block">Ngày xác định <input className="input" type="date" name="determined" required defaultValue={today} /></label>
        <label className="block">Số ngày có mặt tại Việt Nam <input className="input" type="number" min="0" max="366" name="days" required /></label>
        {checkbox("permanent", "Có nơi ở thường xuyên tại Việt Nam")}
        <label className="block">Số ngày thuê nhà <input className="input" type="number" min="0" name="lease" /></label>
      </>}
      {tab === "tax" && <>
        <label className="block">Năm <input className="input" type="number" min="2000" max="2100" name="year" required defaultValue={today.slice(0,4)} /></label>
        {checkbox("authorize", "Ủy quyền công ty quyết toán")}
        {checkbox("other", "Có thu nhập nơi khác")}
        <label className="block">Thu nhập nơi khác bình quân tháng <input className="input" type="number" min="0" name="income" /></label>
        {checkbox("withheld", "Đã khấu trừ 10% ở nơi khác")}
        {checkbox("include", "Yêu cầu quyết toán thu nhập nơi khác")}
        {checkbox("joined", "Đến từ đơn vị sử dụng lao động khác")}
        {checkbox("reorg", "Điều chuyển do tổ chức lại doanh nghiệp")}
        <label className="block">Tổng số tháng giảm trừ người phụ thuộc <input className="input" type="number" min="0" max="240" name="dependents" required /></label>
      </>}
      <label className="block">Số hiệu chứng từ <input className="input w-full" required name="evidence" /></label>
      <button className="btn-primary" disabled={save.isPending}>Lưu hồ sơ</button>
    </form>
    <State error={save.error} />
    {saved && <p role="status">Đã lưu hồ sơ và ghi nhật ký.</p>}
  </div>;
}
