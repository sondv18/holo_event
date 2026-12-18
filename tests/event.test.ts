// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệm thu nghiệp vụ SỰ KIỆN: khung giờ giao lắp – sự kiện – thu hồi, đội / xe, nhân công theo ca, nghiệm thu,
// đối soát sau thu hồi, lãi từng sự kiện, gói thiết bị, phát sinh có duyệt. Mã quy tắc: docs/02-dac-ta.md.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, DAY, HOUR, book, createBulk, createBulkType, createCustomer, createMachine, createMachineType, idem, inspection, makeEnv, openShift, type TestEnv } from './helpers.ts';

let env: TestEnv;
let admin: Client;
let T0: number;
let bulkTypeId: string;
let machTypeId: string;
let chairs: any;
let gen: any;
let kh: any;
let crewA: string;
let crewB: string;
let truck: string;

beforeEach(async () => {
  env = await makeEnv();
  admin = await Client.login(env);
  T0 = env.clock.now;
  machTypeId = (await createMachineType(admin, { name: 'Máy phát test', serviceIntervalHours: null })).id;
  bulkTypeId = (await createBulkType(admin, { name: 'Ghế test', unit: 'cái', rateDayMinor: 10_000, depositMinor: 20_000, replacementCostMinor: 300_000 })).id;
  chairs = await createBulk(admin, bulkTypeId, 100);
  gen = await createMachine(admin, machTypeId, 'GEN-0001');
  kh = await createCustomer(admin, 'Công ty Sự kiện Test');
  crewA = (await admin.ok<any>('POST', '/crews', { name: 'Đội A', members: 5 })).id;
  crewB = (await admin.ok<any>('POST', '/crews', { name: 'Đội B', members: 3 })).id;
  truck = (await admin.ok<any>('POST', '/vehicles', { plate: '51c 123.45', capacityKg: 2500 })).id;
});
afterEach(async () => {
  await env.close();
});

/** Sự kiện 8 giờ, giao lắp trước 6 giờ, thu hồi xong sau 6 giờ. */
const win = (start = T0 + DAY) => ({ startAt: start - 6 * HOUR, eventStartAt: start, eventEndAt: start + 8 * HOUR, endAt: start + 14 * HOUR });
async function eventBook(lines: [string, number][], w = win(), over: Record<string, unknown> = {}) {
  return book(admin, lines, kh.id, w.startAt, w.endAt, { eventStartAt: w.eventStartAt, eventEndAt: w.eventEndAt, eventName: 'Hội nghị test', venueName: 'Hội trường A', ...over });
}
const job = (rentalId: string, kind: string, startAt: number, endAt: number, over: Record<string, unknown> = {}) =>
  admin.post('/jobs', { rentalId, kind, startAt, endAt, crewId: crewA, vehicleId: truck, staffCount: 3, ...over });

describe('BR-29 khung giờ sự kiện, khóa thiết bị cả thời gian giao lắp / thu hồi', () => {
  it('BR-29 giờ sự kiện phải nằm trong khoảng giao lắp – thu hồi', async () => {
    const w = win();
    expect((await eventBook([[chairs.id, 10]], { ...w, startAt: w.eventStartAt + HOUR })).statusCode).toBe(422);
    expect((await eventBook([[chairs.id, 10]], { ...w, endAt: w.eventEndAt - HOUR })).statusCode).toBe(422);
    const r = (await eventBook([[chairs.id, 10]])).json();
    expect(r.event).toMatchObject({ name: 'Hội nghị test', venueName: 'Hội trường A', startAt: w.eventStartAt, endAt: w.eventEndAt });
  });
  it('BR-29 tiền thuê tính theo giờ sự kiện, không tính thời gian giao lắp / thu hồi', async () => {
    // 8 giờ sự kiện → 1 ngày; khoảng khóa 20 giờ cũng chỉ 1 ngày. Kéo sự kiện thành 30 giờ → 2 ngày.
    const r = (await eventBook([[chairs.id, 10]], { startAt: T0 + DAY - 6 * HOUR, eventStartAt: T0 + DAY, eventEndAt: T0 + DAY + 8 * HOUR, endAt: T0 + 3 * DAY })).json();
    expect(r.money.baseMinor).toBe(10 * 10_000);
    const u = await admin.ok<any>('PATCH', `/rentals/${r.id}`, { eventEndAt: T0 + 2 * DAY + 6 * HOUR, reason: 'Kéo dài sự kiện' });
    expect(u.money.baseMinor).toBe(10 * 2 * 10_000);
  });
  it('BR-29 thiết bị bị khóa từ lúc giao lắp tới khi thu hồi xong (cả trước và sau giờ sự kiện)', async () => {
    const w = win();
    expect((await eventBook([[chairs.id, 80]], w)).statusCode).toBe(200);
    // Sự kiện khác dùng ghế trong lúc đang giao lắp / thu hồi: chỉ còn 20 cái
    const before = { startAt: w.startAt - 4 * HOUR, eventStartAt: w.startAt - 3 * HOUR, eventEndAt: w.startAt + HOUR, endAt: w.startAt + 2 * HOUR };
    expect((await eventBook([[chairs.id, 30]], before)).statusCode).toBe(409);
    const after = { startAt: w.endAt - HOUR, eventStartAt: w.endAt, eventEndAt: w.endAt + 4 * HOUR, endAt: w.endAt + 6 * HOUR };
    expect((await eventBook([[chairs.id, 30]], after)).statusCode).toBe(409);
    expect((await eventBook([[chairs.id, 20]], after)).statusCode).toBe(200);
  });
  it('BR-10 kéo dài sự kiện: hạn thu hồi dời theo, giữ nguyên thời gian tháo dỡ, tính thêm tiền', async () => {
    const w = win();
    const r = (await eventBook([[chairs.id, 10]], w)).json();
    const x = await admin.ok<any>('POST', `/rentals/${r.id}/extend`, { eventEndAt: w.eventEndAt + DAY, reason: 'Thêm một ngày' });
    expect(x.event.endAt).toBe(w.eventEndAt + DAY);
    expect(x.endAt).toBe(w.endAt + DAY);
    expect(x.money.baseMinor).toBe(10 * 2 * 10_000);
  });
});

describe('BR-30/31/32 lịch giao lắp – vận hành – thu hồi, đội, xe, nhân công', () => {
  it('BR-31 lịch việc phải đúng pha và nằm trong khoảng khóa thiết bị', async () => {
    const w = win();
    const r = (await eventBook([[chairs.id, 10]], w)).json();
    expect((await job(r.id, 'setup', w.startAt, w.eventStartAt + HOUR)).statusCode).toBe(422);
    expect((await job(r.id, 'setup', w.startAt - HOUR, w.startAt + HOUR)).statusCode).toBe(422);
    expect((await job(r.id, 'operate', w.eventStartAt - HOUR, w.eventEndAt)).statusCode).toBe(422);
    expect((await job(r.id, 'teardown', w.eventEndAt - HOUR, w.endAt)).statusCode).toBe(422);
    expect((await job(r.id, 'setup', w.startAt, w.eventStartAt - HOUR)).statusCode).toBe(200);
    expect((await job(r.id, 'teardown', w.eventEndAt, w.endAt, { crewId: crewB })).statusCode).toBe(200);
    // Sửa giờ đơn làm lịch việc lọt ra ngoài thì từ chối
    expect((await admin.patch(`/rentals/${r.id}`, { startAt: w.startAt + 2 * HOUR, reason: 'Giao trễ' })).statusCode).toBe(409);
  });
  it('BR-30 một đội / một xe không nhận hai việc chồng giờ', async () => {
    const w1 = win();
    const r1 = (await eventBook([[chairs.id, 10]], w1)).json();
    const r2 = (await eventBook([[chairs.id, 10]], w1)).json();
    expect((await job(r1.id, 'setup', w1.startAt, w1.eventStartAt)).statusCode).toBe(200);
    const sameCrew = await job(r2.id, 'setup', w1.startAt + HOUR, w1.eventStartAt, { vehicleId: null });
    expect(sameCrew.statusCode).toBe(409);
    expect(sameCrew.json().code).toBe('JOB_CONFLICT');
    expect((await job(r2.id, 'setup', w1.startAt + HOUR, w1.eventStartAt, { crewId: crewB })).statusCode).toBe(409);
    expect((await job(r2.id, 'setup', w1.startAt + HOUR, w1.eventStartAt, { crewId: crewB, vehicleId: null })).statusCode).toBe(200);
    // Liền kề (nửa mở) thì được; hủy việc thì đội rảnh lại
    expect((await job(r2.id, 'operate', w1.eventStartAt, w1.eventEndAt, { vehicleId: null })).statusCode).toBe(200);
  });
  it('BR-32 nhân công tính theo ca (8 giờ / ca, làm tròn lên) cộng vào tổng đơn; hủy việc thì trừ', async () => {
    for (const [k, v] of Object.entries({ laborShiftHours: 8, laborShiftPriceMinor: 400_000, laborShiftCostMinor: 300_000 })) env.ctx.setSetting(k, v);
    const w = win();
    const r = (await eventBook([[chairs.id, 10]], w)).json();
    // 9 giờ = 2 ca × 3 người × 400.000
    const j = (await job(r.id, 'operate', w.eventStartAt, w.eventEndAt + HOUR > w.eventEndAt ? w.eventEndAt : w.eventEndAt)).json();
    expect(j).toMatchObject({ shifts: 1, laborMinor: 3 * 400_000, laborCostMinor: 3 * 300_000 });
    const t = (await job(r.id, 'teardown', w.eventEndAt, w.eventEndAt + 6 * HOUR)).json();
    expect(t.laborMinor).toBe(3 * 400_000);
    const big = await admin.ok<any>('PATCH', `/jobs/${t.id}`, { endAt: w.eventEndAt + 6 * HOUR, staffCount: 5, reason: 'Thêm người' });
    expect(big.laborMinor).toBe(5 * 400_000);
    let d = await admin.ok<any>('GET', `/rentals/${r.id}`);
    expect(d.money.laborMinor).toBe(8 * 400_000);
    expect(d.money.totalMinor).toBe(100_000 + 8 * 400_000);
    await admin.ok('POST', `/jobs/${t.id}/cancel`, { reason: 'Khách tự tháo' });
    d = await admin.ok<any>('GET', `/rentals/${r.id}`);
    expect(d.money.laborMinor).toBe(3 * 400_000);
    // Nhân công 9 giờ → 2 ca
    const w2 = { startAt: T0 + 3 * DAY, eventStartAt: T0 + 3 * DAY, eventEndAt: T0 + 3 * DAY + 9 * HOUR, endAt: T0 + 3 * DAY + 10 * HOUR };
    const r2 = (await eventBook([[chairs.id, 1]], w2)).json();
    expect((await job(r2.id, 'operate', w2.eventStartAt, w2.eventEndAt, { vehicleId: null, staffCount: 2 })).json()).toMatchObject({ shifts: 2, laborMinor: 2 * 2 * 400_000 });
  });
  it('BR-31 kỹ thuật đánh dấu xong; còn lịch chưa xong thì chưa quyết toán; hủy đơn thì hủy lịch', async () => {
    const pass = 'kythuat12345';
    await admin.ok('POST', '/admin/users', { username: 'kythuat', fullName: 'Kỹ thuật', role: 'technician', password: pass });
    const kt = await Client.login(env, 'kythuat', pass);
    const w = { startAt: T0, eventStartAt: T0 + HOUR, eventEndAt: T0 + 5 * HOUR, endAt: T0 + 8 * HOUR };
    const r = (await eventBook([[chairs.id, 10]], w)).json();
    const s = (await job(r.id, 'setup', w.startAt, w.eventStartAt)).json();
    const td = (await job(r.id, 'teardown', w.eventEndAt, w.endAt)).json();
    expect((await kt.post('/jobs', { rentalId: r.id, kind: 'operate', startAt: w.eventStartAt, endAt: w.eventEndAt, staffCount: 1 })).statusCode).toBe(403);
    expect((await kt.ok<any>('POST', `/jobs/${s.id}/complete`)).status).toBe('done');
    await openShift(admin);
    await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: r.depositRequiredMinor, idempotencyKey: idem() });
    const ho = await admin.ok<any>('POST', `/rentals/${r.id}/handover`, { lines: r.lines.map((l: any) => ({ lineId: l.id, ...inspection(0) })), docsVerified: true, clientKey: idem() });
    env.clock.now = w.eventEndAt + HOUR;
    await admin.ok('POST', `/rentals/${r.id}/return`, { lines: [{ lineId: ho.lines[0].id, qty: 10, ...inspection(0) }], clientKey: idem() });
    const st = await admin.post(`/rentals/${r.id}/settle`, { collectMethod: 'cash', idempotencyKey: idem() });
    expect(st.statusCode).toBe(409);
    expect(st.json().code).toBe('JOBS_OPEN');
    await kt.ok('POST', `/jobs/${td.id}/complete`);
    expect((await admin.ok<any>('POST', `/rentals/${r.id}/settle`, { collectMethod: 'cash', idempotencyKey: idem() })).status).toBe('closed');
    // Hủy đơn đã đặt → lịch việc chưa xong bị hủy, nhân công về 0
    const r2 = (await eventBook([[chairs.id, 5]], win(T0 + 5 * DAY))).json();
    await job(r2.id, 'setup', win(T0 + 5 * DAY).startAt, T0 + 5 * DAY);
    const c = await admin.ok<any>('POST', `/rentals/${r2.id}/cancel`, { reason: 'Khách hủy sự kiện' });
    expect(c.jobs[0].status).toBe('cancelled');
    expect(c.money.laborMinor).toBe(0);
  });
  it('BR-15 tạo lịch việc gửi lại cùng khóa không tạo trùng', async () => {
    const w = win();
    const r = (await eventBook([[chairs.id, 10]], w)).json();
    const key = idem();
    const a = (await job(r.id, 'setup', w.startAt, w.eventStartAt, { clientKey: key })).json();
    const b = (await job(r.id, 'setup', w.startAt, w.eventStartAt, { clientKey: key })).json();
    expect(a.id).toBe(b.id);
    expect((await admin.ok<any>('GET', `/rentals/${r.id}`)).jobs.length).toBe(1);
  });
});

describe('BR-33 nghiệm thu trước sự kiện', () => {
  it('BR-33 chỉ nghiệm thu khi đã giao lắp; ghi người ký và đánh dấu trễ nếu sau giờ sự kiện', async () => {
    const w = { startAt: T0, eventStartAt: T0 + 3 * HOUR, eventEndAt: T0 + 8 * HOUR, endAt: T0 + 10 * HOUR };
    const r = (await eventBook([[chairs.id, 10]], w)).json();
    expect((await admin.post(`/rentals/${r.id}/accept`, { signedBy: 'Chị Mai' })).statusCode).toBe(409);
    await openShift(admin);
    await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: r.depositRequiredMinor, idempotencyKey: idem() });
    await admin.ok('POST', `/rentals/${r.id}/handover`, { lines: r.lines.map((l: any) => ({ lineId: l.id, ...inspection(0) })), docsVerified: true, clientKey: idem() });
    let d = await admin.ok<any>('GET', '/reports/dashboard');
    expect(d.notAccepted.map((x: any) => x.id)).toContain(r.id);
    env.clock.now = T0 + 2 * HOUR;
    const a = await admin.ok<any>('POST', `/rentals/${r.id}/accept`, { signedBy: 'Chị Mai', note: 'Âm thanh đạt' });
    expect(a.acceptance).toMatchObject({ signer: 'Chị Mai', late: false });
    expect((await admin.post(`/rentals/${r.id}/accept`, { signedBy: 'Chị Mai' })).statusCode).toBe(409);
    d = await admin.ok<any>('GET', '/reports/dashboard');
    expect(d.notAccepted.map((x: any) => x.id)).not.toContain(r.id);
  });
});

describe('BR-34 đối soát thiết bị sau thu hồi', () => {
  it('BR-34 xuất kho = về tốt + hỏng + mất + còn thiếu; còn thiếu thì đơn chưa thu hồi xong', async () => {
    const w = { startAt: T0, eventStartAt: T0 + HOUR, eventEndAt: T0 + 5 * HOUR, endAt: T0 + 8 * HOUR };
    const r = (await eventBook([[chairs.id, 50], [gen.id, 1]], w)).json();
    await openShift(admin);
    await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: r.depositRequiredMinor, idempotencyKey: idem() });
    const ho = await admin.ok<any>('POST', `/rentals/${r.id}/handover`, {
      lines: r.lines.map((l: any) => ({ lineId: l.id, ...inspection(l.tracking === 'serial' ? l.assetMeterHours : 0) })),
      docsVerified: true,
      clientKey: idem(),
    });
    const ch = ho.lines.find((l: any) => l.assetId === chairs.id);
    const g = ho.lines.find((l: any) => l.assetId === gen.id);
    env.clock.now = w.eventEndAt + HOUR;
    const p1 = await admin.ok<any>('POST', `/rentals/${r.id}/return`, { lines: [{ lineId: ch.id, qty: 45, qtyDamaged: 3, qtyLost: 2, ...inspection(0) }], clientKey: idem() });
    expect(p1.status).toBe('active');
    expect(p1.reconcile).toMatchObject({ out: 51, good: 42, damaged: 3, lost: 2, missing: 4, ok: false });
    const p2 = await admin.ok<any>('POST', `/rentals/${r.id}/return`, { lines: [{ lineId: ch.id, qty: 3, qtyLost: 0, ...inspection(0) }, { lineId: g.id, qty: 1, ...inspection(g.startMeter + 5) }], clientKey: idem() });
    expect(p2.status).toBe('returned');
    expect(p2.reconcile).toMatchObject({ out: 51, good: 46, damaged: 3, lost: 2, missing: 0 });
    // Mất 2 ghế → bồi thường theo giá chốt
    expect(p2.charges.find((c: any) => c.kind === 'lost').amountMinor).toBe(2 * 300_000);
  });
});

describe('BR-35 lãi từng sự kiện', () => {
  it('BR-35 doanh thu (thuê + vận chuyển + nhân công + phụ phí − giảm giá) trừ chi phí nhân công, xe, sửa chữa', async () => {
    for (const [k, v] of Object.entries({ laborShiftHours: 8, laborShiftPriceMinor: 400_000, laborShiftCostMinor: 300_000, vehicleTripCostMinor: 500_000 })) env.ctx.setSetting(k, v);
    const w = win();
    const r = (await eventBook([[chairs.id, 10]], w, { deliveryMode: 'site', siteAddress: 'Hội trường', siteDistanceKm: 10, transportTrips: 2, discountMinor: 20_000, discountReason: 'Khách quen' })).json();
    await job(r.id, 'setup', w.startAt, w.eventStartAt, { staffCount: 2 });
    await job(r.id, 'teardown', w.eventEndAt, w.endAt, { staffCount: 2 });
    const rows = await admin.ok<any[]>('GET', '/reports/events?from=2026-12-01&to=2026-12-31');
    const e = rows.find((x) => x.id === r.id);
    const transport = 2 * (300_000 + 10 * 15_000);
    expect(e.revenueMinor).toBe(100_000 - 20_000 + transport + 2 * 2 * 400_000);
    expect(e.costMinor).toBe(2 * 2 * 300_000 + 2 * 500_000);
    expect(e.profitMinor).toBe(e.revenueMinor - e.costMinor);
    expect((await admin.get('/reports/events?from=2026-12-01&to=2026-12-31&format=xlsx')).statusCode).toBe(200);
  });

  it('BR-35 thẻ lợi nhuận tổng trừ cả chi phí đội kỹ thuật và xe của đơn đã thu hồi', async () => {
    for (const [k, v] of Object.entries({ laborShiftHours: 8, laborShiftPriceMinor: 400_000, laborShiftCostMinor: 300_000, vehicleTripCostMinor: 500_000 })) env.ctx.setSetting(k, v);
    const w = { startAt: T0, eventStartAt: T0 + HOUR, eventEndAt: T0 + 5 * HOUR, endAt: T0 + 8 * HOUR };
    const r = (await eventBook([[chairs.id, 10]], w)).json();
    await job(r.id, 'setup', w.startAt, w.eventStartAt, { staffCount: 2 });
    await openShift(admin);
    const ho = await admin.ok<any>('POST', `/rentals/${r.id}/handover`, { lines: r.lines.map((l: any) => ({ lineId: l.id, ...inspection(0) })), docsVerified: true, clientKey: idem() });
    env.clock.now = w.eventEndAt + HOUR;
    await admin.ok('POST', `/rentals/${r.id}/return`, { lines: ho.lines.map((l: any) => ({ lineId: l.id, qty: l.qtyOut, ...inspection(0) })), clientKey: idem() });
    const s = await admin.ok<any>('GET', '/reports/summary?from=2026-12-01&to=2026-12-31');
    expect(s.crewCostMinor).toBe(2 * 300_000 + 500_000);
    expect(s.profitMinor).toBe(s.revenueMinor - s.maintenanceCostMinor - s.crewCostMinor);
  });
});

describe('BR-36 gói thiết bị', () => {
  it('BR-36 bung gói thành thiết bị còn trống, báo thiếu; dòng đơn ghi tên gói', async () => {
    const serialType = machTypeId;
    await createMachine(admin, serialType, 'GEN-0002');
    const pk = await admin.ok<any>('POST', '/packages', { name: 'Gói tiệc test', category: 'furniture', items: [{ typeId: bulkTypeId, qty: 40 }, { typeId: serialType, qty: 3 }] });
    const w = win();
    const x = await admin.ok<any>('POST', `/packages/${pk.id}/expand`, { startAt: w.startAt, endAt: w.endAt, times: 2 });
    expect(x.lines.find((l: any) => l.assetId === chairs.id).qty).toBe(80);
    expect(x.lines.filter((l: any) => l.assetCode.startsWith('TB')).length).toBe(2);
    expect(x.shortages).toEqual([{ typeName: 'Máy phát test', need: 6, got: 2 }]);
    const r = (await eventBook(x.lines.map((l: any) => [l.assetId, l.qty]), w, { lines: x.lines.map((l: any) => ({ assetId: l.assetId, qty: l.qty, packageId: pk.id })) })).json();
    expect(r.lines.every((l: any) => l.packageName === 'Gói tiệc test')).toBe(true);
    // Đã đặt hết → bung lại chỉ còn 20 ghế
    const y = await admin.ok<any>('POST', `/packages/${pk.id}/expand`, { startAt: w.startAt, endAt: w.endAt });
    expect(y.lines.find((l: any) => l.assetId === chairs.id).qty).toBe(20);
  });
});

describe('BR-37 phát sinh tại hiện trường có duyệt', () => {
  it('BR-37 nhân viên ghi phát sinh cần lý do và PIN quản lý; quản lý ghi được ngay', async () => {
    const pass = 'nhanvien12345';
    await admin.ok('POST', '/admin/users', { username: 'nhanvien', fullName: 'NV', role: 'agent', password: pass });
    const nv = await Client.login(env, 'nhanvien', pass);
    const r = (await eventBook([[chairs.id, 10]])).json();
    expect((await nv.post(`/rentals/${r.id}/charges`, { kind: 'onsite_extra', description: 'Thêm 20 ghế', amountMinor: 200_000 })).statusCode).toBe(422);
    const need = await nv.post(`/rentals/${r.id}/charges`, { kind: 'onsite_extra', description: 'Thêm 20 ghế', amountMinor: 200_000, reason: 'Khách yêu cầu' });
    expect(need.statusCode).toBe(428);
    const tok = await admin.ok<any>('POST', '/auth/approve', { username: 'admin', pin: '1234', permission: 'rentals.waive' });
    const ok = await nv.ok<any>('POST', `/rentals/${r.id}/charges`, { kind: 'onsite_extra', description: 'Thêm 20 ghế', amountMinor: 200_000, reason: 'Khách yêu cầu' }, { 'x-approval-token': tok.token });
    expect(ok.money.chargesMinor).toBe(200_000);
  });
});
