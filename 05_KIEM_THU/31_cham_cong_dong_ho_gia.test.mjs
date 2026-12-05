// punch engine with a controlled clock (Date is replaced in this test process only): late check-in,
// office OT after 18:00, overnight production shift closing after midnight with a production order, simulated
// device events (replay-safe) and the simulated GPS/Wi-Fi channel. No real device/biometric is claimed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h = await startMockApi({ history: false });
const { call, db } = h;
test.after(() => { globalThis.Date = RealDate; h.cleanup(); });
const RealDate = Date;
const setClock = iso => { const t = RealDate.parse(iso); globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [t])); } static now() { return t; } }; };
const addDays = (d, n) => new RealDate(RealDate.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const realToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new RealDate());
const nextDow = (from, dow) => { let d = from; while (new RealDate(d + 'T00:00:00Z').getUTCDay() !== dow) d = addDays(d, 1); return d; };
const post = (url, t, body = {}) => call(url, { method: 'POST', token: t, body });
const employees = await db.all('employees'); const emp = c => employees.find(e => e.code === c);
const shifts = await db.all('shifts'); const S = c => shifts.find(s => s.code === c);
const at = (date, hm) => `${date}T${hm}:00+07:00`;
const loginAt = async (u, iso) => { setClock(iso); return h.login(u); };
const D = nextDow(addDays(realToday, 2), 3); // a Wednesday in the open period

test('office: late check-in and OT after 18:00 recorded as pending weekday OT', async () => {
  const e = emp('NV010');
  for (const a of (await db.all('attendance')).filter(a => a.employee_id === e.id && a.work_date >= D)) await db.remove('attendance', a.id);
  const manager=await loginAt('head4',at(D,'08:00'));
  const plan=await post('/overtime-assignments',manager,{employee_codes:['NV010'],work_date:D,start_time:'18:00',end_time:'19:00'});
  assert.equal(plan.status,200,JSON.stringify(plan.data));
  let t = await loginAt('nv010', at(D, '08:20'));
  const pin = await post('/attendance/punch', t, { kind: 'in' }); assert.equal(pin.status, 200, JSON.stringify(pin.data));
  const row = (await db.all('attendance')).find(a => a.employee_id === e.id && a.work_date === D);
  assert.equal(row.check_in, '08:20'); assert.ok(row.late_minutes > 0); assert.equal(row.status, 'missing_out');
  t = await loginAt('nv010', at(D, '19:10'));
  assert.equal((await post('/attendance/punch', t, { kind: 'out' })).status, 200);
  const ot = (await db.all('overtime')).filter(o => o.employee_id === e.id && o.work_date === D);
  assert.equal(ot[0]?.assignment_id,plan.data.assigned[0].id);
  assert.equal(ot.length, 1); assert.equal(ot[0].minutes, 60, '18:00-19:10 rounded down to 30-minute blocks'); assert.equal(ot[0].status, 'pending'); assert.equal(ot[0].day_type, 'weekday');
  assert.equal((await db.all('attendance')).find(a => a.id === row.id).status, 'late');
});

test('production: overnight CA3 closes after midnight; OT needs an active production order', async () => {
  const e = emp('SX010'); const D2 = addDays(D, 7);
  for (const d of [D2, addDays(D2, 1)]) {
    for (const a of (await db.all('assignments')).filter(a => a.employee_id === e.id && a.work_date === d)) await db.remove('assignments', a.id);
    for (const a of (await db.all('attendance')).filter(a => a.employee_id === e.id && a.work_date === d)) await db.remove('attendance', a.id);
  }
  await db.insert('assignments', { employee_id: e.id, work_date: D2, shift_id: S('CA3').id });
  await db.insert('production_orders', { code: 'PO-QA-CA3', department_id: e.department_id, work_date: D2, status: 'active', quantity: 100 });
  let t = await loginAt('sx010', at(D2, '21:55'));
  assert.equal((await post('/attendance/punch', t, { kind: 'in' })).status, 200);
  t = await loginAt('sx010', at(addDays(D2, 1), '07:00'));
  const out = await post('/attendance/punch', t, { kind: 'out' });
  assert.equal(out.status, 200, JSON.stringify(out.data)); assert.equal(out.data.work_date, D2, 'attributed to the shift start date');
  const row = (await db.all('attendance')).find(a => a.employee_id === e.id && a.work_date === D2);
  assert.equal(row.check_out, '07:00'); assert.ok(row.night_minutes > 0);
  const ot = (await db.all('overtime')).filter(o => o.employee_id === e.id && o.shift_work_date === D2);
  assert.equal(ot.length, 1); assert.equal(ot[0].work_date, addDays(D2, 1)); assert.equal(ot[0].minutes, 60);
  assert.ok(ot[0].production_order_id, 'linked to the production order');
});

test('default production Sunday records actual approved-plan attendance as pending overtime and zero regular days', async () => {
  const sunday=nextDow(addDays(D,1),0);
  const e=emp('SX010');
  const manager = e.department_id===emp('SX001').department_id?'fm1':'fm2';
  const supervisor=await loginAt(manager,at(sunday,'07:00'));
  const assigned=await post('/overtime-assignments',supervisor,{
    employee_codes:[e.code],work_date:sunday,start_time:'08:00',end_time:'14:00',
  });
  assert.equal(assigned.status,200,JSON.stringify(assigned.data));
  assert.deepEqual(assigned.data.warnings,[]);
  const plan=assigned.data.assigned[0];
  let token=await loginAt('sx010',at(sunday,'08:15'));
  const checkIn=await post('/attendance/punch',token,{kind:'in'});
  assert.equal(checkIn.status,200,JSON.stringify(checkIn.data));
  token=await loginAt('sx010',at(sunday,'11:45'));
  const checkOut=await post('/attendance/punch',token,{kind:'out'});
  assert.equal(checkOut.status,200,JSON.stringify(checkOut.data));
  const attendance=(await db.all('attendance')).find(row=>row.employee_id===e.id&&row.work_date===sunday);
  assert.equal(attendance.work_day,0);
  assert.equal(attendance.regular_minutes,0);
  const overtime=(await db.all('overtime')).find(row=>row.employee_id===e.id&&row.work_date===sunday);
  assert.equal(overtime.minutes,210);
  assert.equal(overtime.day_type,'weekly_off');
  assert.equal(overtime.status,'pending');
  assert.equal(overtime.assignment_id,plan.id);
});
test('simulated device events are replay-safe; GPS/Wi-Fi channel validates location and network', async () => {
  const D3 = addDays(D, 14); const e = emp('NV011');
  for (const a of (await db.all('attendance')).filter(a => a.employee_id === e.id && a.work_date === D3)) await db.remove('attendance', a.id);
  const hr = await loginAt('hr1', at(D3, '08:00'));
  delete process.env.HRPAYROLL_DEVICE_MODE;
  assert.equal((await post('/attendance/device-events', hr, { kind: 'in', method: 'face', employee_code: 'NV011', event_id: 'EV-0001' })).status, 501, 'disabled by default');
  const ch0 = await call('/attendance/channels', { token: hr }); assert.equal(ch0.data.device_mode, 'disabled'); assert.deepEqual(ch0.data.devices, []);
  process.env.HRPAYROLL_DEVICE_MODE = 'simulated';
  try {
    const ch = await call('/attendance/channels', { token: hr }); assert.equal(ch.data.device_mode, 'simulated'); assert.ok(ch.data.devices.length > 0); assert.match(ch.data.note, /MÔ PHỎNG/);
    const ev = body => post('/attendance/device-events', hr, { kind: 'in', method: 'face', employee_code: 'NV011', event_id: 'EV-0001', ...body });
    assert.equal((await ev({ device_id: 'NOPE' })).status, 422);
    assert.equal((await ev({ method: 'iris' })).status, 422);
    assert.equal((await ev({ event_id: '!' })).status, 422);
    assert.equal((await ev({ employee_code: 'NOPE' })).status, 404);
    const first = await ev({}); assert.equal(first.status, 200, JSON.stringify(first.data)); assert.equal(first.data.simulated, true);
    const replay = await ev({}); assert.equal(replay.data.duplicate, true, 'same event id is not recorded twice');
    const h2 = await loginAt('hr1', at(D3, '17:31'));
    const outEv = await post('/attendance/device-events', h2, { kind: 'out', method: 'fingerprint', employee_code: 'NV011', event_id: 'EV-0002' });
    assert.equal(outEv.status, 200);
    const row = (await db.all('attendance')).find(a => a.employee_id === e.id && a.work_date === D3);
    assert.equal(row.device_event_out, 'EV-0002');
    // GPS/Wi-Fi (simulated): needs configured sites and trusted Wi-Fi
    const nv = await loginAt('nv010', at(addDays(D3, 1), '08:00'));
    assert.equal((await post('/attendance/punch', nv, { kind: 'in', channel: 'sms' })).status, 422);
    assert.equal((await post('/attendance/punch', nv, { kind: 'in', channel: 'gps' })).status, 409, 'not configured');
    process.env.HRPAYROLL_GPS_SITES = JSON.stringify([{ name: 'VP', lat: 10.77, lng: 106.7, radius_m: 200 }]);
    process.env.HRPAYROLL_TRUSTED_WIFI = 'aa:bb:cc:dd:ee:ff';
    const g = body => post('/attendance/punch', nv, { kind: 'in', channel: 'gps', lat: 10.77, lng: 106.7, accuracy_m: 10, wifi_bssid: 'aa:bb:cc:dd:ee:ff', ...body });
    assert.equal((await g({ lat: 'x' })).status, 422);
    assert.equal((await g({ accuracy_m: 500 })).status, 422);
    assert.equal((await g({ accuracy_m: -1 })).status, 422);
    assert.equal((await g({ wifi_bssid: 'x' })).status, 422);
    assert.equal((await g({ lat: 10.80 })).status, 403, 'outside the radius');
    assert.equal((await g({ wifi_bssid: '11:22:33:44:55:66' })).status, 403, 'untrusted Wi-Fi');
    const sx = await loginAt('sx010', at(addDays(D3, 1), '08:00'));
    assert.equal((await post('/attendance/punch', sx, { kind: 'in', channel: 'gps' })).status, 403, 'office only');
    for (const a of (await db.all('attendance')).filter(a => a.employee_id === emp('NV010').id && a.work_date === addDays(D3, 1))) await db.remove('attendance', a.id);
    const ok = await g({}); assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.equal((await db.all('attendance')).find(a => a.employee_id === emp('NV010').id && a.work_date === addDays(D3, 1)).wifi_bssid, 'aa:bb:cc:dd:ee:ff');
  } finally { delete process.env.HRPAYROLL_DEVICE_MODE; delete process.env.HRPAYROLL_GPS_SITES; delete process.env.HRPAYROLL_TRUSTED_WIFI; }
});
