// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ liệu mẫu để dùng thử (chọn trong màn Thiết lập lần đầu). Tên khách / giấy tờ đều là dữ liệu giả, có chữ "(mẫu)".
import type { Row } from '../db/database.ts';
import type { AppContext } from '../core/context.ts';
import { DAY_MS, HOUR_MS } from '@event/shared';
import { loadActor } from './auth.ts';
import { saveAsset, saveAssetDoc, saveBranch, saveType } from './assets.ts';
import { createMaintenance } from './maintenance.ts';
import { saveCustomer } from './partners.ts';
import { acceptRental, addCharge, addPayment, createRental, getRental, handover, returnRental, settleRental } from './rentals.ts';
import { completeJob, createJob, saveCrew, savePackage, saveVehicle } from './events.ts';
import { openShift } from './shifts.ts';

/** Chạy fn như thể đồng hồ đang ở thời điểm `at` (để dựng lịch sử mẫu). */
function at<T>(ctx: AppContext, t: number, fn: () => T): T {
  const old = ctx.opts.now;
  (ctx.opts as { now?: () => number }).now = () => t;
  try {
    return fn();
  } finally {
    (ctx.opts as { now?: () => number }).now = old;
  }
}

export function seedSampleData(ctx: AppContext, adminId: string): void {
  const actor = loadActor(ctx, adminId, 'seed')!;
  const now = ctx.now();
  const hourStart = now - (now % HOUR_MS);
  const main = ctx.db.get<Row>('SELECT id FROM branches WHERE store_id = ? ORDER BY code LIMIT 1', ctx.storeId())!.id as string;
  const b2 = saveBranch(ctx, actor, null, { name: 'Kho Thủ Đức (mẫu)', address: null, phone: null, active: true });
  const yearMs = 365 * DAY_MS;

  const T = (name: string, o: Partial<Parameters<typeof saveType>[3]>) =>
    saveType(ctx, actor, null, {
      name,
      category: 'audio',
      tracking: 'bulk',
      unit: 'cái',
      capacity: null,
      rateHourMinor: null,
      rateDayMinor: 100_000,
      rateWeekMinor: null,
      depositMinor: 0,
      hoursPerDay: null,
      extraHourFeeMinor: 0,
      lateHourFeeMinor: null,
      fuelFeePerPctMinor: 0,
      replacementCostMinor: 0,
      serviceIntervalHours: null,
      serviceIntervalDays: null,
      serviceDurationHours: 4,
      inspectionRequired: false,
      usefulLifeMonths: 60,
      accessories: [],
      active: true,
      ...o,
    });
  const speaker = T('Loa line array 12 inch (mẫu)', { tracking: 'serial', capacity: '2 × 12 inch, 1.400 W', rateDayMinor: 900_000, depositMinor: 3_000_000, replacementCostMinor: 45_000_000, serviceIntervalDays: 90, serviceDurationHours: 3, accessories: ['Dây Speakon 10 m', 'Khung treo'] });
  const mixer = T('Bàn trộn âm thanh số 32 kênh (mẫu)', { tracking: 'serial', capacity: '32 kênh', rateDayMinor: 1_500_000, depositMinor: 5_000_000, replacementCostMinor: 80_000_000, serviceIntervalDays: 180, accessories: ['Hộp đựng', 'Dây nguồn'] });
  const mic = T('Micro không dây cầm tay (mẫu)', { unit: 'bộ', rateDayMinor: 150_000, depositMinor: 500_000, replacementCostMinor: 6_500_000, accessories: ['Pin AA'] });
  const moving = T('Đèn moving head beam 230 W (mẫu)', { category: 'lighting', rateDayMinor: 350_000, depositMinor: 1_000_000, replacementCostMinor: 18_000_000 });
  const par = T('Đèn par LED 54 bóng (mẫu)', { category: 'lighting', rateDayMinor: 80_000, depositMinor: 200_000, replacementCostMinor: 2_500_000 });
  const stage = T('Sàn sân khấu lắp ghép 1,22 × 2,44 m (mẫu)', { category: 'stage', unit: 'tấm', rateDayMinor: 120_000, depositMinor: 300_000, replacementCostMinor: 3_200_000, usefulLifeMonths: 96 });
  const led = T('Màn hình LED P3.9 trong nhà 0,5 × 0,5 m (mẫu)', { category: 'screen', unit: 'tấm', rateDayMinor: 90_000, depositMinor: 500_000, replacementCostMinor: 7_000_000 });
  const table = T('Bàn tròn 10 khách kèm khăn (mẫu)', { category: 'furniture', rateDayMinor: 60_000, depositMinor: 100_000, replacementCostMinor: 1_200_000 });
  const chair = T('Ghế Chiavari kèm nệm (mẫu)', { category: 'furniture', rateDayMinor: 15_000, depositMinor: 30_000, replacementCostMinor: 450_000 });
  const tent = T('Nhà bạt khung nhôm 10 × 20 m (mẫu)', { category: 'tent', unit: 'bộ', rateDayMinor: 6_000_000, depositMinor: 10_000_000, replacementCostMinor: 180_000_000, usefulLifeMonths: 120 });
  const genset = T('Máy phát điện 60 kVA (mẫu)', {
    category: 'power',
    tracking: 'serial',
    capacity: '60 kVA, 3 pha, cách âm',
    rateHourMinor: 400_000,
    rateDayMinor: 3_500_000,
    depositMinor: 10_000_000,
    hoursPerDay: 12,
    extraHourFeeMinor: 250_000,
    fuelFeePerPctMinor: 40_000,
    replacementCostMinor: 450_000_000,
    serviceIntervalHours: 250,
    serviceIntervalDays: 180,
    serviceDurationHours: 6,
    inspectionRequired: true,
    usefulLifeMonths: 96,
    accessories: ['Tủ điện ATS', 'Cáp 50 m'],
  });

  const S = (typeId: string, serial: string, o: Partial<Parameters<typeof saveAsset>[3]> = {}) =>
    saveAsset(ctx, actor, null, {
      typeId,
      branchId: main,
      serial,
      quantity: 1,
      brand: null,
      model: null,
      year: 2024,
      meterHours: 0,
      fuelPct: 100,
      purchaseCostMinor: null,
      purchasedAt: now - yearMs,
      lastServiceAt: now - 30 * DAY_MS,
      lastServiceMeter: 0,
      note: 'Thiết bị mẫu',
      ...o,
    });
  const spk = [1, 2, 3, 4, 5, 6].map((n) => S(speaker, `LA12-DEMO-0${n}`, { brand: 'RCF', purchaseCostMinor: 42_000_000 }));
  const mx1 = S(mixer, 'MX32-DEMO-01', { brand: 'Yamaha', purchaseCostMinor: 78_000_000 });
  const mx2 = S(mixer, 'MX32-DEMO-02', { brand: 'Yamaha', purchaseCostMinor: 78_000_000 });
  const gs1 = S(genset, 'GEN60-DEMO-01', { brand: 'Denyo', meterHours: 1_240, lastServiceMeter: 1_100, purchaseCostMinor: 420_000_000, purchasedAt: now - 2 * yearMs });
  // Một loa bị khóa vì không đạt an toàn (khung treo nứt)
  const spkBad = S(speaker, 'LA12-DEMO-07', { brand: 'RCF', purchaseCostMinor: 42_000_000 });
  ctx.db.run("UPDATE assets SET state = 'unsafe', state_reason = 'Khung treo nứt, chờ thay (mẫu)' WHERE id = ?", spkBad);
  const B = (typeId: string, quantity: number, branchId = main, unitCost: number | null = null) =>
    saveAsset(ctx, actor, null, { typeId, branchId, serial: null, quantity, year: null, meterHours: 0, fuelPct: 100, purchaseCostMinor: unitCost ? unitCost * quantity : null, purchasedAt: now - yearMs, note: 'Kho mẫu' });
  const micS = B(mic, 20, main, 6_000_000);
  const movS = B(moving, 24, main, 16_000_000);
  const parS = B(par, 40, main, 2_200_000);
  const stgS = B(stage, 60, main, 3_000_000);
  const ledS = B(led, 200, main, 6_500_000);
  const tblS = B(table, 80, main, 1_100_000);
  const chrS = B(chair, 600, main, 400_000);
  B(chair, 300, b2, 400_000);
  const tntS = B(tent, 4, main, 170_000_000);
  saveAssetDoc(ctx, actor, gs1, null, { docType: 'inspection', number: 'KĐ-DEMO', issuedAt: now - 160 * DAY_MS, expiresAt: now + 20 * DAY_MS, note: 'Trung tâm kiểm định (mẫu)' });

  // Gói thiết bị dùng khi báo giá
  const P = (name: string, category: Parameters<typeof savePackage>[3]['category'], description: string, items: [string, number][]) =>
    savePackage(ctx, actor, null, { name, category, description, items: items.map(([typeId, qty]) => ({ typeId, qty })), active: true });
  const pkAudio = P('Âm thanh hội nghị 200 khách (mẫu)', 'audio', '4 loa, 1 bàn trộn, 6 micro', [
    [speaker, 4],
    [mixer, 1],
    [mic, 6],
  ]);
  const pkLight = P('Ánh sáng sân khấu cơ bản (mẫu)', 'lighting', '8 moving head, 16 par LED', [
    [moving, 8],
    [par, 16],
  ]);
  P('Sân khấu 6 × 7 m kèm màn LED 4 × 2,5 m (mẫu)', 'stage', '14 tấm sàn, 40 tấm LED', [
    [stage, 14],
    [led, 40],
  ]);
  const pkWedding = P('Tiệc cưới 30 bàn (mẫu)', 'furniture', '30 bàn tròn, 300 ghế', [
    [table, 30],
    [chair, 300],
  ]);
  P('Nhà bạt 10 × 20 m (mẫu)', 'tent', 'Một bộ nhà bạt kèm máy phát', [
    [tent, 1],
    [genset, 1],
  ]);

  const crewA = saveCrew(ctx, actor, null, { name: 'Đội kỹ thuật A (mẫu)', leaderName: 'Anh Tuấn', phone: '0900000101', members: 5, active: true });
  const crewB = saveCrew(ctx, actor, null, { name: 'Đội kỹ thuật B (mẫu)', leaderName: 'Anh Phong', phone: '0900000102', members: 4, active: true });
  const truck1 = saveVehicle(ctx, actor, null, { plate: '51C-000.01', name: 'Xe tải 2,5 tấn (mẫu)', capacityKg: 2500, active: true });
  const truck2 = saveVehicle(ctx, actor, null, { plate: '51D-000.02', name: 'Xe tải 5 tấn (mẫu)', capacityKg: 5000, active: true });

  const C = (name: string, phone: string, n: string, taxCode: string | null = null) =>
    saveCustomer(ctx, actor, null, {
      name,
      phone,
      idNo: taxCode ? null : `DEMO${n}`,
      taxCode,
      address: 'TP. Hồ Chí Minh (mẫu)',
      note: 'Khách mẫu',
      blacklisted: false,
      active: true,
    });
  const kh1 = C('Công ty Truyền thông Sao Việt (mẫu)', '0900000001', '0001', '0300000001');
  const kh2 = C('Chị Lan, tiệc cưới (mẫu)', '0900000002', '0002');
  const kh3 = C('Công ty Tổ chức sự kiện Ánh Dương (mẫu)', '0900000003', '0003', '0300000003');

  const lineIds = (rid: string) => getRental(ctx, null, rid).lines.filter((l) => l.status === 'reserved' || l.status === 'out');
  const insp = (meter: number, fuel = 100) => ({ meterHours: meter, fuelPct: fuel, accessories: [], condition: 'Hoạt động tốt', note: null, photos: [], signedBy: null });
  const handAll = (rid: string, key: string) =>
    handover(
      ctx,
      actor,
      rid,
      {
        lines: lineIds(rid).map((l) => ({ lineId: l.id, ...insp(l.tracking === 'serial' ? l.assetMeterHours : 0), accessories: l.accessories })),
        docsVerified: true,
        clientKey: key,
      },
      null,
    );
  const venue = (name: string, addr: string, km: number) => ({ venueName: name, deliveryMode: 'site' as const, siteAddress: addr, siteDistanceKm: km, transportTrips: 2 });
  const job = (rentalId: string, kind: 'setup' | 'operate' | 'teardown', startAt: number, endAt: number, crewId: string | null, vehicleId: string | null, staffCount: number) =>
    createJob(ctx, actor, { rentalId, kind, startAt, endAt, crewId, vehicleId, staffCount, billable: true, note: null });

  // 1) Hội nghị tuần trước: đã thu hồi, mất 1 micro, hỏng 2 đèn par, đã quyết toán
  const e1 = hourStart - 8 * DAY_MS;
  at(ctx, e1 - 3 * DAY_MS, () => openShift(ctx, actor, 0));
  const r1 = at(ctx, e1 - 3 * DAY_MS, () =>
    createRental(
      ctx,
      actor,
      {
        lines: [...spk.slice(0, 4).map((assetId) => ({ assetId, qty: 1, packageId: pkAudio })), { assetId: mx1, qty: 1, packageId: pkAudio }, { assetId: micS, qty: 6, packageId: pkAudio }, { assetId: movS, qty: 8, packageId: pkLight }, { assetId: parS, qty: 16, packageId: pkLight }],
        customerId: kh1,
        startAt: e1 - 6 * HOUR_MS,
        endAt: e1 + 14 * HOUR_MS,
        eventStartAt: e1,
        eventEndAt: e1 + 9 * HOUR_MS,
        eventName: 'Hội nghị khách hàng Sao Việt (mẫu)',
        onsiteContactName: 'Chị Mai (mẫu)',
        onsiteContactPhone: '0900000011',
        quoteOnly: false,
        discountMinor: 0,
        ...venue('Trung tâm hội nghị Bến Thành (mẫu)', 'Quận 1, TP. Hồ Chí Minh', 8),
        clientKey: 'seed-r1-create',
      },
      null,
    ),
  ).id;
  at(ctx, e1 - 3 * DAY_MS, () => {
    job(r1, 'setup', e1 - 6 * HOUR_MS, e1 - 2 * HOUR_MS, crewA, truck1, 4);
    job(r1, 'operate', e1, e1 + 9 * HOUR_MS, crewB, null, 2);
    job(r1, 'teardown', e1 + 9 * HOUR_MS, e1 + 13 * HOUR_MS, crewA, truck1, 4);
    addPayment(ctx, actor, r1, { kind: 'deposit', method: 'bank_transfer', amountMinor: 30_000_000, idempotencyKey: 'seed-r1-dep' });
  });
  at(ctx, e1 - 6 * HOUR_MS, () => handAll(r1, 'seed-r1-ho'));
  at(ctx, e1 - 90 * 60_000, () => acceptRental(ctx, actor, r1, { signedBy: 'Chị Mai (mẫu)', note: 'Âm thanh, ánh sáng chạy thử đạt' }));
  at(ctx, e1 + 12 * HOUR_MS, () => {
    const ls = lineIds(r1);
    returnRental(ctx, actor, r1, {
      lines: ls.map((l) => ({
        lineId: l.id,
        ...insp(0),
        qty: l.assetId === micS ? l.qtyOut - 1 : l.qtyOut,
        qtyDamaged: l.assetId === parS ? 2 : 0,
        qtyLost: l.assetId === micS ? 1 : 0,
        damageFeeMinor: l.assetId === parS ? 600_000 : 0,
        needsRepair: false,
        condition: l.assetId === parS ? '2 đèn vỡ kính' : null,
      })),
      cleaningFeeMinor: 0,
      clientKey: 'seed-r1-ret',
    });
    for (const j of getRental(ctx, null, r1).jobs) completeJob(ctx, actor, j.id);
  });
  at(ctx, e1 + 14 * HOUR_MS, () => settleRental(ctx, actor, r1, { collectMethod: 'bank_transfer', refundMethod: 'bank_transfer', idempotencyKey: 'seed-r1-settle' }));
  ctx.db.run("UPDATE shifts SET status = 'closed', closed_at = ?, expected_cash_minor = 0, counted_cash_minor = 0, diff_minor = 0 WHERE store_id = ? AND status = 'open'", e1 + 15 * HOUR_MS, ctx.storeId());
  ctx.db.run("UPDATE maintenance_orders SET status = 'done', done_at = ?, labor_cost_minor = 300000, cost_minor = 300000 WHERE rental_id = ? AND kind = 'repair'", e1 + 2 * DAY_MS, r1);
  ctx.db.run("UPDATE asset_holds SET status = 'released', released_at = ? WHERE source_type = 'maintenance' AND source_id IN (SELECT id FROM maintenance_orders WHERE rental_id = ?)", e1 + 2 * DAY_MS, r1);

  openShift(ctx, actor, 2_000_000);
  // 2) Tiệc cưới tối nay: đã giao lắp, chưa nghiệm thu; vận hành + thu hồi đã lên lịch
  const e2 = hourStart + 4 * HOUR_MS;
  const r2 = at(ctx, hourStart - DAY_MS, () =>
    createRental(
      ctx,
      actor,
      {
        lines: [
          { assetId: tblS, qty: 30, packageId: pkWedding },
          { assetId: chrS, qty: 300, packageId: pkWedding },
          { assetId: spk[4]!, qty: 1 },
          { assetId: spk[5]!, qty: 1 },
          { assetId: mx2, qty: 1 },
          { assetId: micS, qty: 4 },
          { assetId: parS, qty: 12 },
          { assetId: tntS, qty: 2 },
          { assetId: gs1, qty: 1 },
        ],
        customerId: kh2,
        startAt: hourStart - 4 * HOUR_MS,
        endAt: e2 + 10 * HOUR_MS,
        eventStartAt: e2,
        eventEndAt: e2 + 5 * HOUR_MS,
        eventName: 'Tiệc cưới Lan & Minh (mẫu)',
        onsiteContactName: 'Anh Minh (mẫu)',
        onsiteContactPhone: '0900000022',
        quoteOnly: false,
        discountMinor: 0,
        ...venue('Sân vườn Hoa Sứ (mẫu)', 'TP. Thủ Đức, TP. Hồ Chí Minh', 15),
        clientKey: 'seed-r2-create',
      },
      null,
    ),
  ).id;
  at(ctx, hourStart - DAY_MS, () => {
    job(r2, 'setup', hourStart - 4 * HOUR_MS, e2 - HOUR_MS, crewA, truck2, 5);
    job(r2, 'operate', e2, e2 + 5 * HOUR_MS, crewB, null, 2);
    job(r2, 'teardown', e2 + 5 * HOUR_MS, e2 + 9 * HOUR_MS, crewA, truck2, 5);
    addPayment(ctx, actor, r2, { kind: 'deposit', method: 'cash', amountMinor: 25_000_000, idempotencyKey: 'seed-r2-dep' });
  });
  at(ctx, hourStart - 4 * HOUR_MS, () => handAll(r2, 'seed-r2-ho'));
  at(ctx, hourStart - HOUR_MS, () => {
    completeJob(ctx, actor, getRental(ctx, null, r2).jobs.find((j) => j.kind === 'setup')!.id);
    addCharge(ctx, actor, r2, { kind: 'onsite_extra', description: 'Thêm 1 cổng hoa lối vào', amountMinor: 1_500_000, reason: 'Anh Minh yêu cầu tại chỗ (mẫu)' }, null);
  });

  // 3) Ra mắt sản phẩm 2 ngày tới: đã đặt, có lịch giao lắp; thu hồi chưa phân đội (hiện cảnh báo)
  const e3 = hourStart + 2 * DAY_MS;
  const r3 = createRental(
    ctx,
    actor,
    {
      lines: [{ assetId: stgS, qty: 14 }, { assetId: ledS, qty: 40 }, { assetId: spk[0]!, qty: 1 }, { assetId: spk[1]!, qty: 1 }, { assetId: mx1, qty: 1 }, { assetId: movS, qty: 8 }],
      customerId: kh3,
      startAt: e3 - DAY_MS,
      endAt: e3 + 12 * HOUR_MS,
      eventStartAt: e3,
      eventEndAt: e3 + 4 * HOUR_MS,
      eventName: 'Ra mắt sản phẩm Ánh Dương (mẫu)',
      onsiteContactName: 'Anh Khoa (mẫu)',
      onsiteContactPhone: '0900000033',
      quoteOnly: false,
      discountMinor: 0,
      ...venue('Khách sạn Riverside, sảnh Lotus (mẫu)', 'Quận 7, TP. Hồ Chí Minh', 10),
      clientKey: 'seed-r3-create',
    },
    null,
  ).id;
  job(r3, 'setup', e3 - DAY_MS, e3 - DAY_MS + 8 * HOUR_MS, crewB, truck1, 4);
  job(r3, 'teardown', e3 + 4 * HOUR_MS, e3 + 10 * HOUR_MS, null, null, 4);
  addPayment(ctx, actor, r3, { kind: 'deposit', method: 'bank_transfer', amountMinor: 15_000_000, idempotencyKey: 'seed-r3-dep' });

  // 4) Tiệc công ty ngày mai: đã đặt, chưa có lịch giao lắp (hiện cảnh báo)
  const e4 = hourStart + DAY_MS + 6 * HOUR_MS;
  createRental(
    ctx,
    actor,
    {
      lines: [{ assetId: tblS, qty: 20 }, { assetId: chrS, qty: 200 }, { assetId: tntS, qty: 1 }],
      customerId: kh1,
      startAt: e4 - 6 * HOUR_MS,
      endAt: e4 + 10 * HOUR_MS,
      eventStartAt: e4,
      eventEndAt: e4 + 5 * HOUR_MS,
      eventName: 'Tiệc tất niên Sao Việt (mẫu)',
      quoteOnly: false,
      discountMinor: 0,
      ...venue('Bãi cỏ Công viên Gia Định (mẫu)', 'Gò Vấp, TP. Hồ Chí Minh', 12),
      clientKey: 'seed-r4-create',
    },
    null,
  );
  // 5) Báo giá tuần sau theo gói
  const e5 = hourStart + 9 * DAY_MS;
  createRental(
    ctx,
    actor,
    {
      lines: [...spk.slice(2, 6).map((assetId) => ({ assetId, qty: 1, packageId: pkAudio })), { assetId: mx2, qty: 1, packageId: pkAudio }, { assetId: micS, qty: 6, packageId: pkAudio }],
      customerId: kh3,
      startAt: e5 - 5 * HOUR_MS,
      endAt: e5 + 12 * HOUR_MS,
      eventStartAt: e5,
      eventEndAt: e5 + 8 * HOUR_MS,
      eventName: 'Hội thảo khoa học (mẫu)',
      quoteOnly: true,
      discountMinor: 0,
      ...venue('Hội trường Đại học (mẫu)', 'Quận 5, TP. Hồ Chí Minh', 6),
      clientKey: 'seed-r5-create',
    },
    null,
  );
  // Kiểm định máy phát định kỳ
  createMaintenance(ctx, actor, { assetId: gs1, kind: 'inspection', title: 'Kiểm định an toàn máy phát (mẫu)', qty: 1, startAt: hourStart + 5 * DAY_MS, endAt: hourStart + 5 * DAY_MS + 4 * HOUR_MS, vendor: 'Trung tâm kiểm định mẫu', estimatedCostMinor: 1_500_000 });
}
