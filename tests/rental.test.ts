// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệm thu lõi LỊCH TÀI SẢN + đơn thuê thiết bị nhiều dòng, đặt tên theo mã quy tắc trong docs/02-dac-ta.md.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  Client,
  DAY,
  HOUR,
  book,
  createBulk,
  createBulkType,
  createCustomer,
  createMachine,
  createMachineType,
  idem,
  inspection,
  makeEnv,
  openShift,
  type TestEnv,
} from './helpers.ts';

let env: TestEnv;
let admin: Client;
let T0: number;
let typeId: string;
let bulkTypeId: string;
let mach: any;
let scaf: any;
let kh: any;

beforeEach(async () => {
  env = await makeEnv();
  admin = await Client.login(env);
  T0 = env.clock.now;
  typeId = (await createMachineType(admin)).id;
  bulkTypeId = (await createBulkType(admin)).id;
  mach = await createMachine(admin, typeId, 'KX-0001');
  scaf = await createBulk(admin, bulkTypeId, 100);
  kh = await createCustomer(admin, 'Công ty Test');
});
afterEach(async () => {
  await env.close();
});

const handoverBody = (r: any, over: Record<string, unknown> = {}) => ({
  lines: r.lines.filter((l: any) => l.status === 'reserved').map((l: any) => ({ lineId: l.id, ...inspection(l.tracking === 'serial' ? l.assetMeterHours : 0) })),
  docsVerified: true,
  clientKey: idem(),
  ...over,
});
const lineOf = (r: any, assetId: string) => r.lines.find((l: any) => l.assetId === assetId && l.status !== 'swapped');
const retLine = (lineId: string, qty: number, over: Record<string, unknown> = {}) => ({ lineId, qty, ...inspection(0), ...over });

/** Đặt + thu đủ cọc + bàn giao. */
async function rented(lines: [string, number][] = [[mach.id, 1]], start = T0, end = T0 + 2 * DAY, over: Record<string, unknown> = {}) {
  const r = (await book(admin, lines, kh.id, start, end, over)).json();
  await openShift(admin);
  await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: r.depositRequiredMinor, idempotencyKey: idem() });
  return admin.ok<any>('POST', `/rentals/${r.id}/handover`, handoverBody(r));
}

describe('BR-01 tài sản serial / theo số lượng', () => {
  it('BR-01 serial trùng (khác cách viết) bị từ chối; loại serial bắt buộc nhập serial', async () => {
    const r = await admin.post('/assets', { typeId, branchId: mach.branchId, serial: 'kx 0001', meterHours: 0 });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('DUPLICATE_SERIAL');
    expect((await admin.post('/assets', { typeId, branchId: mach.branchId, meterHours: 0 })).statusCode).toBe(422);
  });
  it('BR-01 hàng theo số lượng có mã kho tự sinh, nhập thêm / ghi giảm có lý do', async () => {
    expect(scaf.code).toMatch(/^KHO\d{4}$/);
    expect(scaf.quantity).toBe(100);
    expect(mach.quantity).toBe(1);
    const a = await admin.ok<any>('POST', `/assets/${scaf.id}/quantity`, { delta: 20, reason: 'Nhập thêm lô mới' });
    expect(a.quantity).toBe(120);
    expect(a.qtyMoves[0].delta).toBe(20);
    expect((await admin.post(`/assets/${mach.id}/quantity`, { delta: 1, reason: 'Thử' })).statusCode).toBe(422);
  });
});

describe('BR-02/03 lịch chống trùng theo số lượng', () => {
  it('BR-02 máy serial: đặt trùng bị từ chối, liền kề sau thời gian chuẩn bị thì được', async () => {
    expect((await book(admin, mach.id, kh.id, T0 + DAY, T0 + 3 * DAY)).statusCode).toBe(200);
    const dup = await book(admin, mach.id, kh.id, T0 + 2 * DAY, T0 + 4 * DAY);
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('SCHEDULE_CONFLICT');
    expect((await book(admin, mach.id, kh.id, T0 + 3 * DAY + 30 * 60_000, T0 + 4 * DAY)).statusCode).toBe(409);
    expect((await book(admin, mach.id, kh.id, T0 + 3 * DAY + HOUR, T0 + 4 * DAY)).statusCode).toBe(200);
  });

  it('BR-02 hàng theo số lượng: tổng giữ cùng lúc không vượt tồn', async () => {
    expect((await book(admin, [[scaf.id, 60]], kh.id, T0, T0 + 3 * DAY)).statusCode).toBe(200);
    expect((await book(admin, [[scaf.id, 40]], kh.id, T0 + DAY, T0 + 2 * DAY)).statusCode).toBe(200);
    const over = await book(admin, [[scaf.id, 1]], kh.id, T0 + DAY + HOUR, T0 + DAY + 2 * HOUR);
    expect(over.statusCode).toBe(409);
    // Ngoài khoảng chồng thì còn 40
    expect((await book(admin, [[scaf.id, 40]], kh.id, T0 + 2 * DAY + HOUR, T0 + 4 * DAY)).statusCode).toBe(200);
    const av = await admin.ok<any[]>('GET', `/availability?startAt=${T0 + DAY}&endAt=${T0 + 2 * DAY}`);
    expect(av.find((x) => x.asset.id === scaf.id).availableQty).toBe(0);
    const av2 = await admin.ok<any[]>('GET', `/availability?startAt=${T0 + 5 * DAY}&endAt=${T0 + 6 * DAY}`);
    expect(av2.find((x) => x.asset.id === scaf.id).availableQty).toBe(100);
  });

  it('BR-02 một đơn nhiều dòng: thiếu một dòng thì cả đơn bị từ chối', async () => {
    await book(admin, [[scaf.id, 90]], kh.id, T0, T0 + DAY);
    const r = await book(admin, [[mach.id, 1], [scaf.id, 20]], kh.id, T0, T0 + DAY);
    expect(r.statusCode).toBe(409);
    expect((await book(admin, mach.id, kh.id, T0, T0 + DAY)).statusCode).toBe(200);
  });

  it('BR-02 gửi song song nhiều đơn cùng khoảng: không giữ vượt tồn', async () => {
    const rs = await Promise.all([1, 2, 3].map(() => book(admin, [[scaf.id, 40]], kh.id, T0 + DAY, T0 + 2 * DAY)));
    expect(rs.filter((r) => r.statusCode === 200)).toHaveLength(2);
  });

  it('BR-03 báo giá không giữ lịch; xác nhận mới giữ và kiểm tra trùng', async () => {
    const q = (await book(admin, mach.id, kh.id, T0 + DAY, T0 + 2 * DAY, { quoteOnly: true })).json();
    expect(q.status).toBe('quote');
    expect((await book(admin, mach.id, kh.id, T0 + DAY, T0 + 2 * DAY)).statusCode).toBe(200);
    expect((await admin.post(`/rentals/${q.id}/confirm`)).statusCode).toBe(409);
  });

  it('BR-02 máy trả trễ vẫn chiếm lịch tới khi nhận lại; lịch hiện số lượng', async () => {
    await rented([[mach.id, 1], [scaf.id, 30]], T0, T0 + DAY);
    env.clock.now = T0 + DAY + 5 * HOUR;
    expect((await book(admin, mach.id, kh.id, T0 + DAY + 5 * HOUR + 30 * 60_000, T0 + 2 * DAY)).statusCode).toBe(409);
    const cal = await admin.ok<any>('GET', `/calendar?startAt=${T0}&endAt=${T0 + 7 * DAY}`);
    const h = cal.holds.find((x: any) => x.assetId === scaf.id);
    expect(h.qty).toBe(30);
    expect(h.overdue).toBe(true);
  });
});

describe('BR-04 giá chốt vào từng dòng', () => {
  it('BR-04 tiền thuê = số lượng × giá; đổi bảng giá sau không ảnh hưởng đơn đã tạo', async () => {
    const r = (await book(admin, [[mach.id, 1], [scaf.id, 50]], kh.id, T0, T0 + DAY + 3 * HOUR)).json();
    // máy: 1 ngày + 3 giờ = 1.100.000; giàn giáo không có giá giờ → 2 ngày × 3.000 × 50
    expect(lineOf(r, scaf.id).baseMinor).toBe(300_000);
    expect(r.money.baseMinor).toBe(1_100_000 + 300_000);
    expect(r.depositRequiredMinor).toBe(5_000_000 + 50 * 50_000);
    const t = await admin.ok<any>('GET', '/asset-types');
    const cur = t.find((x: any) => x.id === typeId);
    await admin.ok('PUT', `/asset-types/${typeId}`, { ...cur, rateHourMinor: 1, rateDayMinor: 1, rateWeekMinor: null });
    const again = await admin.ok<any>('GET', `/rentals/${r.id}`);
    expect(again.money.baseMinor).toBe(1_400_000);
    expect(lineOf(again, mach.id).rates.rateDayMinor).toBe(800_000);
  });
});

describe('BR-08 điều kiện bàn giao', () => {
  it('BR-08 thiếu cọc cần quản lý duyệt; chưa xác minh giấy tờ thì từ chối; đủ thì bàn giao', async () => {
    const r = (await book(admin, mach.id, kh.id, T0, T0 + DAY)).json();
    await admin.ok('POST', '/admin/users', { username: 'nv1', fullName: 'Nhân viên', role: 'agent', password: 'nhanvien123', branchId: mach.branchId });
    const nv = await Client.login(env, 'nv1', 'nhanvien123');
    const chk = await nv.ok<any>('GET', `/rentals/${r.id}/handover-checks`);
    expect(chk.problems.join(' ')).toMatch(/Chưa thu đủ cọc \(còn thiếu \d{1,3}(\.\d{3})+ ₫\)/);
    const h = await nv.post(`/rentals/${r.id}/handover`, handoverBody(r));
    expect(h.statusCode).toBe(428);
    expect(h.json().details.permission).toBe('rentals.waive');
    expect((await nv.post(`/rentals/${r.id}/handover`, handoverBody(r, { docsVerified: false }))).statusCode).toBe(422);
    await openShift(nv);
    await nv.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 5_000_000, idempotencyKey: idem() });
    const ok = await nv.ok<any>('POST', `/rentals/${r.id}/handover`, handoverBody(r));
    expect(ok.status).toBe('active');
    expect(lineOf(ok, mach.id).status).toBe('out');
    expect((await admin.ok<any>('GET', `/assets/${mach.id}`)).state).toBe('on_rent');
  });

  it('BR-08 kiểm định an toàn hết hạn trước khi trả / thiếu được báo', async () => {
    const m2 = await createMachine(admin, typeId, 'KX-0002', { docs: false });
    const m3 = await createMachine(admin, typeId, 'KX-0003', { docs: false });
    await admin.ok('POST', `/assets/${m3.id}/documents`, { docType: 'inspection', expiresAt: T0 + 12 * HOUR });
    const r = (await book(admin, [[m2.id, 1], [m3.id, 1]], kh.id, T0, T0 + DAY)).json();
    const chk = await admin.ok<any>('GET', `/rentals/${r.id}/handover-checks`);
    expect(chk.problems).toContain(`${m2.code}: thiếu giấy kiểm định an toàn`);
    expect(chk.problems).toContain(`${m3.code}: kiểm định an toàn hết hạn trước khi trả`);
  });

  it('BR-08 máy đang sửa không bàn giao được (chặn cứng)', async () => {
    const r = (await book(admin, mach.id, kh.id, T0 + 3 * HOUR, T0 + DAY)).json();
    const m = await admin.ok<any>('POST', '/maintenance', { assetId: mach.id, kind: 'repair', title: 'Thay xích', startAt: T0, endAt: T0 + 2 * HOUR });
    await admin.ok('POST', `/maintenance/${m.id}/start`);
    const chk = await admin.ok<any>('GET', `/rentals/${r.id}/handover-checks`);
    expect(chk.blocking.join(' ')).toContain('đang bảo dưỡng');
    expect((await admin.post(`/rentals/${r.id}/handover`, handoverBody(r))).json().code).toBe('ASSET_NOT_READY');
  });
});

describe('BR-09/15 biên bản bàn giao / nhận lại', () => {
  it('BR-09 ghi giờ máy, nhiên liệu, phụ kiện, ảnh; giờ máy nhận lại không nhỏ hơn lúc giao', async () => {
    const r = (await book(admin, mach.id, kh.id, T0, T0 + DAY)).json();
    await openShift(admin);
    await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 5_000_000, idempotencyKey: idem() });
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const lid = r.lines[0].id;
    const a = await admin.ok<any>('POST', `/rentals/${r.id}/handover`, {
      lines: [{ lineId: lid, ...inspection(1_000, 80, { accessories: ['Chìa khóa'], photos: [png] }) }],
      docsVerified: true,
      clientKey: idem(),
    });
    const ho = a.inspections[0];
    expect(ho.kind).toBe('handover');
    expect(ho.meterHours).toBe(1_000);
    expect(ho.accessories).toEqual(['Chìa khóa']);
    expect(ho.photoIds).toHaveLength(1);
    expect((await admin.get(`/photos/${ho.photoIds[0]}`)).headers['content-type']).toBe('image/png');
    const less = await admin.post(`/rentals/${r.id}/return`, { lines: [retLine(lid, 1, { meterHours: 999 })], clientKey: idem() });
    expect(less.statusCode).toBe(422);
    const lower = await admin.post(`/rentals/${r.id}/handover`, handoverBody(r));
    expect(lower.statusCode).toBe(409); // đã giao rồi
  });

  it('BR-15 bàn giao / nhận lại gửi lại cùng khóa không tạo biên bản thứ hai', async () => {
    const r = (await book(admin, mach.id, kh.id, T0, T0 + DAY)).json();
    await openShift(admin);
    await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 5_000_000, idempotencyKey: idem() });
    const body = handoverBody(r);
    await admin.ok('POST', `/rentals/${r.id}/handover`, body);
    expect((await admin.ok<any>('POST', `/rentals/${r.id}/handover`, body)).inspections).toHaveLength(1);
    const rb = { lines: [retLine(r.lines[0].id, 1, { meterHours: 1_005 })], clientKey: idem() };
    await admin.ok('POST', `/rentals/${r.id}/return`, rb);
    expect((await admin.ok<any>('POST', `/rentals/${r.id}/return`, rb)).inspections).toHaveLength(2);
  });
});

describe('BR-05/06/07/12/13 nhận lại và quyết toán', () => {
  it('BR-06 BR-05 BR-07 trễ, vượt giờ máy, thiếu nhiên liệu tự tính; BR-13 quyết toán cấn trừ cọc', async () => {
    const r = await rented([[mach.id, 1]], T0, T0 + 2 * DAY); // tiền thuê 1.600.000
    env.clock.now = T0 + 2 * DAY + 3 * HOUR; // trễ 3 giờ (ân hạn 60 phút) → 300.000
    // 2 ngày 3 giờ → 3 ngày tính giờ máy × 8 = 24 giờ miễn phí; chạy 30 → vượt 6 × 50.000
    const ret = await admin.ok<any>('POST', `/rentals/${r.id}/return`, {
      lines: [retLine(r.lines[0].id, 1, { meterHours: 1_030, fuelPct: 70, damageFeeMinor: 200_000, condition: 'Móp gầu' })],
      clientKey: idem(),
    });
    const by = (k: string) => ret.charges.find((c: any) => c.kind === k)?.amountMinor;
    expect(by('late')).toBe(300_000);
    expect(by('extra_hours')).toBe(300_000);
    expect(by('fuel')).toBe(300_000);
    expect(by('damage')).toBe(200_000);
    expect(ret.status).toBe('returned');
    expect((await admin.ok<any>('GET', `/assets/${mach.id}`)).meterHours).toBe(1_030);
    expect(ret.money.totalMinor).toBe(1_600_000 + 900_000 + 200_000);
    const s = await admin.ok<any>('POST', `/rentals/${r.id}/settle`, { refundMethod: 'cash', idempotencyKey: idem() });
    expect(s.status).toBe('closed');
    expect(s.money.balanceMinor).toBe(0);
    expect(s.money.depositHeldMinor).toBe(0);
    expect(s.payments.find((p: any) => p.kind === 'deposit_refund').amountMinor).toBe(5_000_000 - 2_700_000);
  });

  it('BR-12 trả từng phần: phần đã trả giải phóng lịch, đơn vẫn đang thuê tới khi trả hết', async () => {
    const r = await rented([[scaf.id, 100], [mach.id, 1]], T0, T0 + 3 * DAY);
    env.clock.now = T0 + DAY;
    const sl = lineOf(r, scaf.id);
    const p1 = await admin.ok<any>('POST', `/rentals/${r.id}/return`, { lines: [retLine(sl.id, 60)], clientKey: idem() });
    expect(p1.status).toBe('active');
    expect(lineOf(p1, scaf.id).qtyOut).toBe(40);
    // 60 bộ vừa trả rảnh sau thời gian chuẩn bị
    expect((await book(admin, [[scaf.id, 60]], kh.id, T0 + DAY + 30 * 60_000, T0 + 2 * DAY)).statusCode).toBe(409);
    expect((await book(admin, [[scaf.id, 60]], kh.id, T0 + DAY + HOUR, T0 + 2 * DAY)).statusCode).toBe(200);
    expect((await book(admin, [[scaf.id, 1]], kh.id, T0 + DAY + HOUR, T0 + 2 * DAY)).statusCode).toBe(409);
    // Tiền thuê giữ theo hợp đồng
    expect(p1.money.baseMinor).toBe(r.money.baseMinor);
    const p2 = await admin.ok<any>('POST', `/rentals/${r.id}/return`, {
      lines: [retLine(sl.id, 40), retLine(lineOf(r, mach.id).id, 1, { meterHours: 1_010 })],
      clientKey: idem(),
    });
    expect(p2.status).toBe('returned');
    expect(p2.lines.every((l: any) => l.status === 'returned')).toBe(true);
  });

  it('BR-13 thiếu tiền sau cấn trừ cọc: ghi công nợ (cần quyền)', async () => {
    const r = await rented([[mach.id, 1]], T0, T0 + 7 * DAY); // 5.000.000 = đúng cọc
    env.clock.now = T0 + 7 * DAY;
    await admin.ok('POST', `/rentals/${r.id}/return`, { lines: [retLine(r.lines[0].id, 1, { meterHours: 1_040, damageFeeMinor: 1_000_000 })], clientKey: idem() });
    const s = await admin.ok<any>('POST', `/rentals/${r.id}/settle`, { collectMethod: 'debt', idempotencyKey: idem() });
    expect(s.status).toBe('closed');
    expect(s.payments.find((p: any) => p.kind === 'to_debt').amountMinor).toBe(1_000_000);
    expect((await admin.ok<any>('GET', `/customers/${kh.id}`)).debtBalanceMinor).toBe(1_000_000);
  });
});

describe('BR-25 hỏng / mất khi nhận lại', () => {
  it('BR-25 hàng số lượng: mất tính bồi thường và ghi giảm tồn; hỏng tự lập phiếu sửa khóa số lượng hỏng', async () => {
    const r = await rented([[scaf.id, 50]], T0, T0 + DAY);
    env.clock.now = T0 + DAY;
    const ret = await admin.ok<any>('POST', `/rentals/${r.id}/return`, { lines: [retLine(r.lines[0].id, 48, { qtyLost: 2, qtyDamaged: 3 })], clientKey: idem() });
    expect(ret.status).toBe('returned');
    expect(ret.charges.find((c: any) => c.kind === 'lost').amountMinor).toBe(2 * 400_000);
    const a = await admin.ok<any>('GET', `/assets/${scaf.id}`);
    expect(a.quantity).toBe(98);
    expect(a.qtyRepair).toBe(3);
    const ms = await admin.ok<any[]>('GET', `/maintenance?assetId=${scaf.id}`);
    expect(ms[0]).toMatchObject({ kind: 'repair', status: 'in_progress', qty: 3, auto: true });
    // Trong thời gian chuẩn bị chỉ 45 bộ tốt vừa trả bị khóa (không đếm trùng 3 bộ hỏng, 2 bộ mất): 98 − 3 − 45 = 50
    const prep = await admin.ok<any[]>('GET', `/availability?startAt=${T0 + DAY + 10 * 60_000}&endAt=${T0 + DAY + 20 * 60_000}`);
    expect(prep.find((x) => x.asset.id === scaf.id).availableQty).toBe(50);
    // Sau thời gian chuẩn bị: còn 98 − 3 đang sửa = 95
    const av = await admin.ok<any[]>('GET', `/availability?startAt=${T0 + DAY + 2 * HOUR}&endAt=${T0 + DAY + 3 * HOUR}`);
    expect(av.find((x) => x.asset.id === scaf.id).availableQty).toBe(95);
    // Sửa xong, 1 bộ không sửa được → ghi giảm
    await admin.ok('POST', `/maintenance/${ms[0].id}/complete`, { laborCostMinor: 90_000, parts: [{ name: 'Chốt khóa', qty: 4, unitCostMinor: 5_000 }], qtyScrapped: 1 });
    const a2 = await admin.ok<any>('GET', `/assets/${scaf.id}`);
    expect(a2.quantity).toBe(97);
    expect(a2.qtyRepair).toBe(0);
  });

  it('BR-25 máy serial mất: bồi thường theo giá chốt, ngừng khai thác', async () => {
    const r = await rented([[mach.id, 1]], T0, T0 + DAY);
    env.clock.now = T0 + DAY;
    const ret = await admin.ok<any>('POST', `/rentals/${r.id}/return`, { lines: [retLine(r.lines[0].id, 0, { qtyLost: 1 })], clientKey: idem() });
    expect(ret.charges.find((c: any) => c.kind === 'lost').amountMinor).toBe(100_000_000);
    expect((await admin.ok<any>('GET', `/assets/${mach.id}`)).state).toBe('retired');
  });
});

describe('BR-10/11 gia hạn, đổi thiết bị', () => {
  it('BR-10 gia hạn khi trống, trùng lịch thì từ chối; tiền thuê cộng theo số còn thuê', async () => {
    const r = await rented([[mach.id, 1], [scaf.id, 10]], T0, T0 + DAY);
    const other = await createCustomer(admin, 'Khách khác');
    await book(admin, mach.id, other.id, T0 + 3 * DAY, T0 + 4 * DAY);
    const e1 = await admin.ok<any>('POST', `/rentals/${r.id}/extend`, { eventEndAt: T0 + 2 * DAY });
    expect(e1.money.baseMinor).toBe(1_600_000 + 2 * 10 * 3_000);
    expect((await admin.post(`/rentals/${r.id}/extend`, { eventEndAt: T0 + 3 * DAY + HOUR })).statusCode).toBe(409);
  });

  it('BR-11 đổi máy: biên bản trả máy cũ + giao máy mới, giờ máy cộng dồn, máy cũ vào sửa', async () => {
    const r = await rented([[mach.id, 1]], T0, T0 + DAY);
    const m2 = await createMachine(admin, typeId, 'KX-0009', { meter: 2_000 });
    env.clock.now = T0 + 6 * HOUR;
    const sw = await admin.ok<any>('POST', `/rentals/${r.id}/swap`, {
      lineId: r.lines[0].id,
      newAssetId: m2.id,
      oldReturn: inspection(1_005, 90),
      newHandover: inspection(2_000, 100),
      reason: 'Máy cũ rò dầu thủy lực',
    });
    expect(sw.lines).toHaveLength(2);
    expect(sw.lines[0].status).toBe('swapped');
    expect(sw.lines[1]).toMatchObject({ assetId: m2.id, status: 'out', baseMinor: 0 });
    expect(sw.money.baseMinor).toBe(800_000);
    expect((await admin.ok<any>('GET', `/assets/${mach.id}`)).state).toBe('maintenance');
    env.clock.now = T0 + DAY - HOUR;
    const ret = await admin.ok<any>('POST', `/rentals/${r.id}/return`, { lines: [retLine(sw.lines[1].id, 1, { meterHours: 2_006 })], clientKey: idem() });
    // 5 + 6 = 11 giờ, miễn phí 8 → vượt 3; nhiên liệu thiếu 10% ở máy cũ không tính lại khi trả máy mới
    expect(ret.charges.find((c: any) => c.kind === 'extra_hours').amountMinor).toBe(150_000);
  });
});

describe('BR-14/16/17 kiểm soát', () => {
  it('BR-14 còn giấy tờ giữ thì chưa quyết toán được', async () => {
    const r = await rented([[mach.id, 1]], T0, T0 + DAY);
    const w = await admin.ok<any>('POST', `/rentals/${r.id}/collaterals`, { kind: 'business_license', description: 'Bản sao GPKD' });
    env.clock.now = T0 + DAY;
    await admin.ok('POST', `/rentals/${r.id}/return`, { lines: [retLine(r.lines[0].id, 1, { meterHours: 1_002 })], clientKey: idem() });
    expect((await admin.post(`/rentals/${r.id}/settle`, { idempotencyKey: idem() })).json().code).toBe('COLLATERAL_HELD');
    await admin.ok('POST', `/rentals/${r.id}/collaterals/${w.collaterals[0].id}/return`);
    expect((await admin.ok<any>('POST', `/rentals/${r.id}/settle`, { idempotencyKey: idem() })).status).toBe('closed');
  });

  it('BR-16 hủy đơn cần lý do; còn cọc thì phải hoàn trước; giảm giá vượt hạn mức cần duyệt', async () => {
    await admin.ok('POST', '/admin/users', { username: 'nv2', fullName: 'NV', role: 'agent', password: 'nhanvien123', branchId: mach.branchId });
    const nv = await Client.login(env, 'nv2', 'nhanvien123');
    expect((await book(nv, mach.id, kh.id, T0, T0 + DAY, { discountMinor: 100_000, discountReason: 'Khách quen' })).statusCode).toBe(428);
    expect((await book(nv, mach.id, kh.id, T0, T0 + DAY, { discountMinor: 40_000 })).statusCode).toBe(422);
    const r = (await book(nv, mach.id, kh.id, T0, T0 + DAY, { discountMinor: 40_000, discountReason: 'Khách quen' })).json();
    expect(r.money.totalMinor).toBe(760_000);
    await openShift(admin);
    await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 1_000_000, idempotencyKey: idem() });
    expect((await admin.post(`/rentals/${r.id}/cancel`, { reason: 'x' })).statusCode).toBe(422);
    expect((await admin.post(`/rentals/${r.id}/cancel`, { reason: 'Khách đổi ý' })).json().code).toBe('MONEY_HELD');
    await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit_refund', method: 'cash', amountMinor: 1_000_000, idempotencyKey: idem() });
    expect((await admin.ok<any>('POST', `/rentals/${r.id}/cancel`, { reason: 'Khách đổi ý' })).status).toBe('cancelled');
    expect((await book(admin, mach.id, kh.id, T0, T0 + DAY)).statusCode).toBe(200);
    const audit = env.ctx.db.get<any>("SELECT metadata_json FROM audit_logs WHERE action = 'rental.cancel'");
    expect(JSON.parse(audit.metadata_json).reason).toBe('Khách đổi ý');
  });

  it('BR-16 sửa danh sách thiết bị trước khi giao cần lý do, giữ lịch theo danh sách mới', async () => {
    const r = (await book(admin, [[scaf.id, 30]], kh.id, T0, T0 + DAY)).json();
    expect((await admin.patch(`/rentals/${r.id}`, { lines: [{ assetId: scaf.id, qty: 80 }] })).statusCode).toBe(422);
    const u = await admin.ok<any>('PATCH', `/rentals/${r.id}`, { lines: [{ assetId: scaf.id, qty: 80 }, { assetId: mach.id, qty: 1 }], reason: 'Khách thêm máy' });
    expect(u.lines.filter((l: any) => l.status === 'reserved')).toHaveLength(2);
    expect((await book(admin, [[scaf.id, 21]], kh.id, T0, T0 + DAY)).statusCode).toBe(409);
    expect((await book(admin, [[scaf.id, 20]], kh.id, T0, T0 + DAY)).statusCode).toBe(200);
  });

  it('BR-17 đơn đã quyết toán chỉ điều chỉnh bằng chứng từ liên kết, mở lại để quyết toán', async () => {
    const r = await rented([[mach.id, 1]], T0, T0 + DAY);
    env.clock.now = T0 + DAY;
    await admin.ok('POST', `/rentals/${r.id}/return`, { lines: [retLine(r.lines[0].id, 1, { meterHours: 1_002 })], clientKey: idem() });
    await admin.ok('POST', `/rentals/${r.id}/settle`, { idempotencyKey: idem() });
    expect((await admin.post(`/rentals/${r.id}/charges`, { kind: 'damage', description: 'Phạt', amountMinor: 100_000 })).json().code).toBe('CLOSED');
    const adj = await admin.ok<any>('POST', `/rentals/${r.id}/charges`, { kind: 'adjust', description: 'Phát hiện nứt cần', amountMinor: 1_000_000, reason: 'Kỹ thuật kiểm tra lại' });
    expect(adj.status).toBe('returned');
    expect(adj.money.balanceMinor).toBe(1_000_000);
    expect((await admin.ok<any>('POST', `/rentals/${r.id}/settle`, { collectMethod: 'cash', idempotencyKey: idem() })).status).toBe('closed');
  });
});

describe('BR-18 bảo dưỡng / sửa chữa khóa lịch', () => {
  it('BR-18 phiếu giữ lịch; hoàn tất ghi nhân công + phụ tùng, trả máy về sẵn sàng', async () => {
    const m = await admin.ok<any>('POST', '/maintenance', { assetId: mach.id, kind: 'repair', title: 'Thay ống thủy lực', startAt: T0 + DAY, endAt: T0 + DAY + 4 * HOUR });
    expect((await book(admin, mach.id, kh.id, T0 + DAY + HOUR, T0 + 2 * DAY)).statusCode).toBe(409);
    const done = await admin.ok<any>('POST', `/maintenance/${m.id}/complete`, { laborCostMinor: 300_000, parts: [{ name: 'Ống thủy lực', qty: 2, unitCostMinor: 450_000 }], meterHours: 1_001 });
    expect(done).toMatchObject({ status: 'done', partsCostMinor: 900_000, costMinor: 1_200_000 });
    expect((await admin.ok<any>('GET', `/assets/${mach.id}`)).state).toBe('ready');
    expect((await book(admin, mach.id, kh.id, T0 + DAY + HOUR, T0 + 2 * DAY)).statusCode).toBe(200);
  });

  it('BR-18 hàng số lượng: phiếu sửa giữ đúng số lượng', async () => {
    await admin.ok<any>('POST', '/maintenance', { assetId: scaf.id, kind: 'repair', title: 'Sơn lại', qty: 30, startAt: T0, endAt: T0 + DAY });
    expect((await book(admin, [[scaf.id, 71]], kh.id, T0, T0 + DAY)).statusCode).toBe(409);
    expect((await book(admin, [[scaf.id, 70]], kh.id, T0, T0 + DAY)).statusCode).toBe(200);
  });

  it('BR-18 nhận lại máy cần sửa thì khóa bằng phiếu sửa tự tạo', async () => {
    const r = await rented([[mach.id, 1]], T0, T0 + DAY);
    env.clock.now = T0 + DAY;
    await admin.ok<any>('POST', `/rentals/${r.id}/return`, { lines: [retLine(r.lines[0].id, 1, { meterHours: 1_004, needsRepair: true, condition: 'Kêu to' })], clientKey: idem() });
    expect((await admin.ok<any>('GET', `/assets/${mach.id}`)).state).toBe('maintenance');
    expect((await book(admin, mach.id, kh.id, T0 + DAY + HOUR, T0 + DAY + 2 * HOUR)).statusCode).toBe(409);
  });
});

describe('BR-23 bảo dưỡng định kỳ tự khóa lịch', () => {
  it('BR-23 đủ giờ máy khi nhận về → tự tạo phiếu định kỳ khóa lịch; hoàn tất thì đặt lại mốc', async () => {
    const r = await rented([[mach.id, 1]], T0, T0 + 3 * DAY);
    env.clock.now = T0 + 3 * DAY;
    await admin.ok('POST', `/rentals/${r.id}/return`, { lines: [retLine(r.lines[0].id, 1, { meterHours: 1_260 })], clientKey: idem() });
    const ms = await admin.ok<any[]>('GET', `/maintenance?assetId=${mach.id}&kind=periodic`);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ status: 'planned', auto: true });
    expect((await book(admin, mach.id, kh.id, T0 + 3 * DAY + 2 * HOUR, T0 + 4 * DAY)).statusCode).toBe(409);
    const a = await admin.ok<any>('GET', `/assets/${mach.id}`);
    expect(a.service.due).toBe(true);
    const dash = await admin.ok<any>('GET', '/reports/dashboard');
    expect(dash.service.find((s: any) => s.assetId === mach.id).orderCode).toBe(ms[0].code);
    await admin.ok('POST', `/maintenance/${ms[0].id}/complete`, { laborCostMinor: 500_000, parts: [], meterHours: 1_260 });
    const a2 = await admin.ok<any>('GET', `/assets/${mach.id}`);
    expect(a2.service).toMatchObject({ due: false, hoursLeft: 250 });
    expect((await book(admin, mach.id, kh.id, T0 + 3 * DAY + 2 * HOUR, T0 + 4 * DAY)).statusCode).toBe(200);
  });

  it('BR-23 kỳ bảo dưỡng theo ngày rơi vào thời gian thuê: nhân viên cần PIN; quá hạn thì tự khóa', async () => {
    const t2 = await createMachineType(admin, { name: 'Máy phát test', inspectionRequired: false, serviceIntervalHours: null, serviceIntervalDays: 10 });
    const g = await createMachine(admin, t2.id, 'GEN-01', { docs: false, over: { lastServiceAt: T0 - 5 * DAY } });
    await admin.ok('POST', '/admin/users', { username: 'nv3', fullName: 'NV', role: 'agent', password: 'nhanvien123', branchId: mach.branchId });
    const nv = await Client.login(env, 'nv3', 'nhanvien123');
    expect((await book(nv, g.id, kh.id, T0 + DAY, T0 + 7 * DAY)).statusCode).toBe(428);
    expect((await book(nv, g.id, kh.id, T0 + DAY, T0 + 4 * DAY)).statusCode).toBe(200);
    env.clock.now = T0 + 5 * DAY + HOUR;
    await admin.ok('GET', '/reports/dashboard');
    const ms = await admin.ok<any[]>('GET', `/maintenance?assetId=${g.id}&kind=periodic`);
    expect(ms).toHaveLength(1);
    expect((await book(admin, g.id, kh.id, T0 + 5 * DAY + 2 * HOUR, T0 + 6 * DAY)).statusCode).toBe(409);
  });
});

describe('BR-24 khóa không đạt an toàn', () => {
  it('BR-24 kỹ thuật khóa máy có lý do; không đặt / giao được; mở khóa cần quyền kỹ thuật', async () => {
    const r = (await book(admin, mach.id, kh.id, T0 + DAY, T0 + 2 * DAY)).json();
    await admin.ok('POST', '/admin/users', { username: 'kt1', fullName: 'Kỹ thuật', role: 'technician', password: 'kythuat123', branchId: null });
    await admin.ok('POST', '/admin/users', { username: 'nv4', fullName: 'NV', role: 'agent', password: 'nhanvien123', branchId: null });
    const kt = await Client.login(env, 'kt1', 'kythuat123');
    const nv = await Client.login(env, 'nv4', 'nhanvien123');
    expect((await nv.post(`/assets/${mach.id}/state`, { state: 'unsafe', reason: 'Phanh hỏng' })).statusCode).toBe(403);
    await kt.ok('POST', `/assets/${mach.id}/state`, { state: 'unsafe', reason: 'Phanh tay không ăn' });
    expect((await book(admin, mach.id, kh.id, T0 + 3 * DAY, T0 + 4 * DAY)).json().code).toBe('ASSET_UNSAFE');
    const chk = await admin.ok<any>('GET', `/rentals/${r.id}/handover-checks`);
    expect(chk.blocking.join(' ')).toContain('không đạt an toàn');
    const dash = await admin.ok<any>('GET', '/reports/dashboard');
    expect(dash.unsafe[0].reason).toBe('Phanh tay không ăn');
    expect(dash.blocked.map((x: any) => x.id)).toContain(r.id);
    await kt.ok('POST', `/assets/${mach.id}/state`, { state: 'ready', reason: 'Đã thay cáp phanh' });
    expect((await book(admin, mach.id, kh.id, T0 + 3 * DAY, T0 + 4 * DAY)).statusCode).toBe(200);
  });
});

describe('BR-26 giao tận công trình', () => {
  it('BR-26 phí vận chuyển theo km và số lượt, cộng vào tổng tiền; sửa lại khi đổi khoảng cách', async () => {
    const r = (await book(admin, [[scaf.id, 10]], kh.id, T0, T0 + DAY, { deliveryMode: 'site', siteAddress: 'Lô A1 KCN', siteDistanceKm: 10, transportTrips: 2 })).json();
    // mặc định 300.000 + 15.000/km
    expect(r.delivery.transportMinor).toBe(2 * (300_000 + 150_000));
    expect(r.money.totalMinor).toBe(30_000 + 900_000);
    const u = await admin.ok<any>('PATCH', `/rentals/${r.id}`, { siteDistanceKm: 20, reason: 'Đổi công trình' });
    expect(u.delivery.transportMinor).toBe(2 * (300_000 + 300_000));
    const p = await admin.ok<any>('PATCH', `/rentals/${r.id}`, { deliveryMode: 'pickup', reason: 'Khách tự chở' });
    expect(p.delivery.transportMinor).toBe(0);
  });
});

describe('BR-28 bảo trì tại công trình', () => {
  it('BR-28 ghi chi phí bảo trì tại chỗ vào máy, không khóa lịch; phí khách chịu vào đơn', async () => {
    const r = await rented([[mach.id, 1]], T0, T0 + 2 * DAY);
    const x = await admin.ok<any>('POST', `/rentals/${r.id}/incidents`, { kind: 'onsite_service', lineId: r.lines[0].id, description: 'Thay lọc nhiên liệu', costMinor: 250_000, chargeMinor: 100_000 });
    expect(x.onsite[0]).toMatchObject({ costMinor: 250_000 });
    expect(x.money.chargesMinor).toBe(100_000);
    const ms = await admin.ok<any[]>('GET', `/maintenance?assetId=${mach.id}`);
    expect(ms[0]).toMatchObject({ kind: 'onsite', status: 'done', costMinor: 250_000 });
    expect((await admin.ok<any>('GET', `/assets/${mach.id}`)).state).toBe('on_rent');
  });
});

describe('BR-19 chi nhánh', () => {
  it('BR-19 nhân viên chi nhánh khác không thấy / không thao tác thiết bị và đơn', async () => {
    const b2 = (await admin.ok<any>('POST', '/branches', { name: 'CN2' })).id;
    await admin.ok('POST', '/admin/users', { username: 'nvb2', fullName: 'NV CN2', role: 'agent', password: 'nhanvien123', branchId: b2 });
    const nv = await Client.login(env, 'nvb2', 'nhanvien123');
    expect(await nv.ok<any[]>('GET', '/assets')).toHaveLength(0);
    expect((await nv.get(`/assets/${mach.id}`)).statusCode).toBe(403);
    expect((await book(nv, mach.id, kh.id, T0, T0 + DAY)).statusCode).toBe(403);
    const r = (await book(admin, mach.id, kh.id, T0, T0 + DAY)).json();
    expect((await nv.get(`/rentals/${r.id}`)).statusCode).toBe(403);
    expect((await nv.ok<any>('GET', '/rentals')).total).toBe(0);
    // Thiết bị khác chi nhánh không chung một đơn
    const s2 = await createBulk(admin, bulkTypeId, 50, { branchId: b2 });
    expect((await book(admin, [[mach.id, 1], [s2.id, 5]], kh.id, T0 + 3 * DAY, T0 + 4 * DAY)).statusCode).toBe(422);
  });
});

describe('BR-20/22/27 ca, báo cáo, khấu hao', () => {
  it('BR-20 đối soát ca: tiền mặt dự kiến gồm cọc, tiền thuê, trừ hoàn cọc', async () => {
    const r = await rented([[mach.id, 1]], T0, T0 + DAY); // mở ca 500.000, thu cọc 5.000.000 tiền mặt
    env.clock.now = T0 + DAY;
    await admin.ok('POST', `/rentals/${r.id}/return`, { lines: [retLine(r.lines[0].id, 1, { meterHours: 1_002 })], clientKey: idem() });
    await admin.ok('POST', `/rentals/${r.id}/settle`, { refundMethod: 'cash', idempotencyKey: idem() });
    const cur = await admin.ok<any>('GET', '/shifts/current');
    expect(cur.depositCashMinor).toBe(5_000_000);
    expect(cur.depositRefundCashMinor).toBe(4_200_000);
    expect(cur.expectedCashMinor).toBe(500_000 + 5_000_000 - 4_200_000);
    expect((await admin.post(`/shifts/${cur.id}/close`, { countedCashMinor: 1_000_000 })).statusCode).toBe(422);
    expect((await admin.ok<any>('POST', `/shifts/${cur.id}/close`, { countedCashMinor: 1_300_000 })).diffMinor).toBe(0);
  });

  it('BR-22 BR-27 công suất theo số lượng, lợi nhuận trừ bảo dưỡng và khấu hao; xuất Excel', async () => {
    await admin.ok('PUT', `/assets/${mach.id}`, { typeId, branchId: mach.branchId, serial: 'KX-0001', meterHours: 1_000, purchaseCostMinor: 360_000_000, purchasedAt: T0 - 30 * DAY });
    const r = await rented([[mach.id, 1], [scaf.id, 50]], T0, T0 + DAY);
    env.clock.now = T0 + DAY;
    await admin.ok('POST', `/rentals/${r.id}/return`, { lines: r.lines.map((l: any) => retLine(l.id, l.qty, { meterHours: l.tracking === 'serial' ? 1_005 : 0 })), clientKey: idem() });
    const m = await admin.ok<any>('POST', '/maintenance', { assetId: mach.id, kind: 'repair', title: 'Vệ sinh', startAt: T0 + DAY + 2 * HOUR, endAt: T0 + DAY + 3 * HOUR });
    env.clock.now = T0 + DAY + 3 * HOUR;
    await admin.ok('POST', `/maintenance/${m.id}/complete`, { laborCostMinor: 100_000 });
    const rows = await admin.ok<any[]>('GET', `/reports/assets?from=2026-12-14&to=2026-12-15`);
    const x = rows.find((a) => a.assetId === mach.id);
    const s = rows.find((a) => a.assetId === scaf.id);
    expect(x.revenueMinor + s.revenueMinor).toBe(800_000 + 150_000);
    expect(x.revenueMinor).toBe(800_000);
    expect(x.rentedHours).toBe(24);
    expect(s.rentedHours).toBe(24 * 50);
    expect(s.utilizationBp).toBeLessThan(x.utilizationBp);
    expect(x.depreciationMinor).toBeGreaterThan(0);
    expect(x.profitMinor).toBe(800_000 - 100_000 - x.depreciationMinor);
    const xl = await admin.get('/reports/assets?from=2026-12-14&to=2026-12-15&format=xlsx');
    expect(xl.statusCode).toBe(200);
    expect(String(xl.headers['content-type'])).toContain('spreadsheet');
    expect((await admin.get('/rentals?format=xlsx')).statusCode).toBe(200);
    expect((await admin.get('/assets?format=csv')).statusCode).toBe(200);
  });
});

describe('Dữ liệu mẫu', () => {
  it('thiết lập kèm dữ liệu mẫu chạy được và có đủ các trạng thái', async () => {
    const e2 = await makeEnv({ sample: true });
    try {
      const c = await Client.login(e2);
      const list = await c.ok<any>('GET', '/rentals');
      const st = new Set(list.items.map((i: any) => i.status));
      for (const s of ['closed', 'active', 'reserved', 'quote']) expect(st.has(s)).toBe(true);
      const dash = await c.ok<any>('GET', '/reports/dashboard');
      expect(dash.docs.length).toBeGreaterThan(0);
      expect(dash.unsafe.length).toBe(1);
      expect(dash.bulk.length).toBeGreaterThan(0);
      // Sự kiện: lịch việc hôm nay, việc thiếu đội / xe, sự kiện chưa nghiệm thu, đơn chưa có lịch giao lắp
      expect(dash.jobsToday.length).toBeGreaterThan(0);
      expect(dash.jobsUnassigned.length).toBeGreaterThan(0);
      expect(dash.notAccepted.length).toBe(1);
      expect(dash.noSetup.length).toBe(1);
      const ev = await c.ok<any[]>('GET', '/reports/events?from=2026-01-01&to=2027-12-31');
      const closed = ev.find((x) => x.status === 'closed');
      expect(closed.revenueMinor).toBeGreaterThan(closed.costMinor);
      expect((await c.ok<any[]>('GET', '/packages')).length).toBe(5);
    } finally {
      await e2.close();
    }
  });
});
