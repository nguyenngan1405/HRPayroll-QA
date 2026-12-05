import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";

// Approved scope: FaceID/fingerprint devices and GPS/Wi-Fi are SIMULATED (HRPAYROLL_DEVICE_MODE=simulated).
// Nothing here performs biometric recognition. A browser cannot read Wi-Fi BSSID, so it is entered manually.
type Channels = { device_mode: "simulated" | "disabled"; gps_wifi: boolean; devices: { id: string; location: string; methods: string[] }[]; note: string };

export default function SimulatedChannels({ onMessage }: { onMessage: (m: string) => void }) {
  const { user, can } = useAuth();
  const qc = useQueryClient();
  const ch = useQuery({ queryKey: ["att-channels"], queryFn: () => api<Channels>("/attendance/channels") });
  const [gps, setGps] = useState<{ lat?: number; lng?: number; accuracy_m?: number }>({});
  const [bssid, setBssid] = useState("");
  const [dev, setDev] = useState({ device_id: "", employee_code: "", method: "face", kind: "in" });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["att"] }); qc.invalidateQueries({ queryKey: ["att-sum-month"] }); };
  const gpsPunch = useMutation({
    mutationFn: (kind: string) => api<any>("/attendance/punch", { body: { kind, channel: "gps", ...gps, wifi_bssid: bssid } }),
    onSuccess: () => { onMessage("Đã chấm công qua GPS/Wi-Fi (MÔ PHỎNG)"); refresh(); }, onError: (e: Error) => onMessage(e.message) });
  const devPunch = useMutation({
    mutationFn: () => api<any>("/attendance/device-events", { body: { ...dev, device_id: dev.device_id || ch.data?.devices[0]?.id, event_id: `SIM-${Date.now()}` } }),
    onSuccess: (r) => { onMessage(r.duplicate ? "Sự kiện đã được ghi nhận trước đó" : `Thiết bị mô phỏng ${r.device_id} đã ghi nhận ${dev.kind === "in" ? "check-in" : "check-out"} cho ${dev.employee_code}`); refresh(); },
    onError: (e: Error) => onMessage(e.message) });
  const locate = () => {
    if (!navigator.geolocation) { onMessage("Trình duyệt không hỗ trợ định vị"); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => setGps({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy_m: Math.round(p.coords.accuracy) }),
      (e) => onMessage(`Không lấy được vị trí: ${e.message}`), { enableHighAccuracy: true, timeout: 10000 });
  };
  if (ch.isLoading || ch.error || ch.data?.device_mode !== "simulated") return null;
  const c = ch.data;
  const canGps = c.gps_wifi && !!user?.employee_id && can("attendance.punch");
  const canDevice = can("device.ingest");
  return (
    <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
      <div className="mb-2 font-semibold text-amber-800">CHẾ ĐỘ MÔ PHỎNG – {c.note}</div>
      <div className="grid gap-3 lg:grid-cols-2">
        {canGps && <div className="rounded-lg bg-white p-3">
          <div className="mb-2 font-semibold">Chấm công GPS + Wi-Fi (Khối Văn phòng)</div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <button className="btn-outline" onClick={locate}>Lấy vị trí hiện tại</button>
            <span className="text-slate-600">{gps.lat != null ? `${gps.lat.toFixed(5)}, ${gps.lng!.toFixed(5)} (±${gps.accuracy_m} m)` : "Chưa có vị trí"}</span>
          </div>
          <input className="input mb-2 w-full" placeholder="BSSID Wi-Fi, ví dụ aa:bb:cc:dd:ee:01 (nhập tay – trình duyệt không đọc được Wi-Fi)" value={bssid} onChange={(e) => setBssid(e.target.value)} />
          <div className="flex gap-2">
            <button className="btn-primary" disabled={gps.lat == null || gpsPunch.isPending} onClick={() => gpsPunch.mutate("in")}>Check-in GPS</button>
            <button className="btn-danger" disabled={gps.lat == null || gpsPunch.isPending} onClick={() => gpsPunch.mutate("out")}>Check-out GPS</button>
          </div>
        </div>}
        {canDevice && <div className="rounded-lg bg-white p-3">
          <div className="mb-2 font-semibold">Máy chấm công FaceID/Vân tay (mô phỏng)</div>
          <div className="grid grid-cols-2 gap-2">
            <select className="input" value={dev.device_id} onChange={(e) => setDev({ ...dev, device_id: e.target.value })}>
              {c.devices.map((d) => <option key={d.id} value={d.id}>{d.id} – {d.location}</option>)}
            </select>
            <input className="input" placeholder="Mã nhân viên (VD: NV012)" value={dev.employee_code} onChange={(e) => setDev({ ...dev, employee_code: e.target.value.trim().toUpperCase() })} />
            <select className="input" value={dev.method} onChange={(e) => setDev({ ...dev, method: e.target.value })}><option value="face">FaceID</option><option value="fingerprint">Vân tay</option></select>
            <select className="input" value={dev.kind} onChange={(e) => setDev({ ...dev, kind: e.target.value })}><option value="in">Check-in</option><option value="out">Check-out</option></select>
          </div>
          <button className="btn-primary mt-2" disabled={!dev.employee_code || devPunch.isPending} onClick={() => devPunch.mutate()}>Gửi sự kiện từ thiết bị mô phỏng</button>
        </div>}
      </div>
    </div>
  );
}
