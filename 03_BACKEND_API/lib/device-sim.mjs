// Device / GPS-Wi-Fi SIMULATION scope (approved scope change: FR-ATT-01/02, FR-SHF-04, FR-INT-01 = simulated).
// Disabled by default. Enable only for demo/grading with HRPAYROLL_DEVICE_MODE=simulated.
// Nothing here performs biometric recognition or talks to physical hardware. Every record produced is labelled simulated.
import { fail } from './auth.mjs';

export const deviceMode=()=>String(process.env.HRPAYROLL_DEVICE_MODE||'').trim().toLowerCase()==='simulated'?'simulated':'disabled';
export const simulationEnabled=()=>deviceMode()==='simulated';
export const SIM_DEVICES=[
 {id:'SIM-OFFICE-01',location:'Sảnh văn phòng',methods:['face','fingerprint'],simulated:true},
 {id:'SIM-GATE-01',location:'Cổng xưởng sản xuất',methods:['face','fingerprint'],simulated:true}
];

function parseSites(){
 const raw=process.env.HRPAYROLL_GPS_SITES;if(!raw)return [];
 let sites;try{sites=JSON.parse(raw)}catch{return []}
 return (Array.isArray(sites)?sites:[]).filter(s=>Number.isFinite(s?.lat)&&Number.isFinite(s?.lng)&&Number.isFinite(s?.radius_m)&&s.radius_m>0);
}
const trustedWifi=()=>String(process.env.HRPAYROLL_TRUSTED_WIFI||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
export const gpsConfigured=()=>simulationEnabled()&&parseSites().length>0&&trustedWifi().length>0;

export function distanceMeters(a,b){
 const R=6371000,rad=x=>x*Math.PI/180,dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng);
 const h=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;
 return 2*R*Math.asin(Math.sqrt(h));
}

// Validates a client-reported GPS + Wi-Fi punch. Throws HTTP errors; returns evidence stored with the record.
export function verifyGpsWifi(body){
 if(!gpsConfigured())fail(409,'Kênh GPS/Wi-Fi chưa được cấu hình (cần HRPAYROLL_DEVICE_MODE=simulated, HRPAYROLL_GPS_SITES, HRPAYROLL_TRUSTED_WIFI)');
 const lat=body.lat,lng=body.lng,accuracy=body.accuracy_m??0,bssid=String(body.wifi_bssid||'').trim().toLowerCase();
 if(typeof lat!=='number'||typeof lng!=='number'||!Number.isFinite(lat)||!Number.isFinite(lng)||lat<-90||lat>90||lng<-180||lng>180)fail(422,'Thiếu hoặc sai tọa độ GPS (lat, lng)');
 if(typeof accuracy!=='number'||!Number.isFinite(accuracy)||accuracy<0)fail(422,'Độ chính xác GPS không hợp lệ');
 if(accuracy>100)fail(422,'Tín hiệu GPS quá yếu (sai số > 100 m), vui lòng thử lại');
 if(!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(bssid))fail(422,'Thiếu hoặc sai định dạng BSSID Wi-Fi');
 const sites=parseSites();
 const nearest=sites.map(s=>({site:s,distance:distanceMeters({lat,lng},s)})).sort((a,b)=>a.distance-b.distance)[0];
 if(nearest.distance>nearest.site.radius_m)fail(403,`Ngoài phạm vi chấm công (cách ${nearest.site.name||'điểm chấm công'} ${Math.round(nearest.distance)} m)`);
 if(!trustedWifi().includes(bssid))fail(403,'Wi-Fi không thuộc danh sách mạng tin cậy của doanh nghiệp');
 return {gps_site:nearest.site.name||null,gps_distance_m:Math.round(nearest.distance),gps_accuracy_m:accuracy,wifi_bssid:bssid,simulated:true};
}
