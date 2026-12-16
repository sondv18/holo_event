// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  DAY_MS,
  HOUR_MS,
  bookValue,
  crewOverlap,
  eventProfit,
  eventWindowProblem,
  jobWindowProblem,
  laborAmount,
  laborShifts,
  reconcile,
  depreciation,
  extraHours,
  fuelFee,
  lateFee,
  normalizeSerial,
  overlaps,
  peakLoad,
  rentalMoney,
  rentalPrice,
  serviceState,
  transportFee,
  type RateCard,
} from './index.ts';

const CAR: RateCard = { rateHourMinor: 100_000, rateDayMinor: 800_000, rateWeekMinor: 5_000_000 };
const BIKE: RateCard = { rateHourMinor: null, rateDayMinor: 150_000, rateWeekMinor: null };

describe('BR-04 giá thuê tuần → ngày → giờ', () => {
  it('BR-04 tối thiểu 1 giờ, làm tròn lên theo giờ', () => {
    expect(rentalPrice(10 * 60_000, CAR).totalMinor).toBe(100_000);
    expect(rentalPrice(HOUR_MS + 1, CAR).totalMinor).toBe(200_000);
  });
  it('BR-04 giờ lẻ không vượt giá 1 ngày', () => {
    expect(rentalPrice(7 * HOUR_MS, CAR).totalMinor).toBe(700_000);
    expect(rentalPrice(8 * HOUR_MS, CAR).totalMinor).toBe(800_000);
    expect(rentalPrice(12 * HOUR_MS, CAR).totalMinor).toBe(800_000);
    expect(rentalPrice(DAY_MS + 3 * HOUR_MS, CAR).totalMinor).toBe(1_100_000);
  });
  it('BR-04 ngày + giờ lẻ không vượt giá tuần', () => {
    expect(rentalPrice(6 * DAY_MS, CAR).totalMinor).toBe(4_800_000);
    expect(rentalPrice(6 * DAY_MS + 3 * HOUR_MS, CAR).totalMinor).toBe(5_000_000);
    expect(rentalPrice(9 * DAY_MS, CAR).totalMinor).toBe(5_000_000 + 1_600_000);
  });
  it('BR-04 không có giá giờ thì giờ lẻ tính tròn 1 ngày; không có giá tuần thì cộng ngày', () => {
    expect(rentalPrice(2 * HOUR_MS, BIKE).totalMinor).toBe(150_000);
    expect(rentalPrice(DAY_MS + HOUR_MS, BIKE).totalMinor).toBe(300_000);
    expect(rentalPrice(10 * DAY_MS, BIKE).totalMinor).toBe(1_500_000);
  });
  it('BR-04 số ngày tính km làm tròn lên', () => {
    expect(rentalPrice(DAY_MS + HOUR_MS, CAR).billedDays).toBe(2);
    expect(rentalPrice(0, CAR).totalMinor).toBe(0);
  });
});

describe('BR-05/06/07 phụ phí', () => {
  it('BR-05 giờ máy vượt theo giờ miễn phí/ngày × số ngày', () => {
    expect(extraHours(20, 8, 2)).toEqual({ allowanceHours: 16, extraHours: 4 });
    expect(extraHours(16, 8, 2).extraHours).toBe(0);
    expect(extraHours(500, null, 2)).toEqual({ allowanceHours: null, extraHours: 0 });
  });
  it('BR-06 trễ trong ân hạn không tính, quá ân hạn tính theo giờ trễ, trần theo ngày', () => {
    const due = Date.UTC(2026, 0, 1, 10);
    expect(lateFee(due, due + 30 * 60_000, CAR, null, 60).feeMinor).toBe(0);
    expect(lateFee(due, due + 90 * 60_000, CAR, null, 60).feeMinor).toBe(200_000);
    expect(lateFee(due, due + 90 * 60_000, CAR, 150_000, 60).feeMinor).toBe(300_000);
    expect(lateFee(due, due + 20 * HOUR_MS, CAR, null, 0).feeMinor).toBe(800_000);
  });
  it('BR-07 nhiên liệu thiếu tính theo % bình', () => {
    expect(fuelFee(80, 50, 10_000)).toBe(300_000);
    expect(fuelFee(50, 80, 10_000)).toBe(0);
  });
});

describe('BR-01/02 serial, chống trùng lịch theo số lượng', () => {
  it('BR-01 chuẩn hóa số serial', () => {
    expect(normalizeSerial('kx017-0001')).toBe('KX0170001');
    expect(normalizeSerial(' MT 55 / 01 ')).toBe('MT5501');
  });
  it('BR-02 số lượng giữ cao nhất cùng lúc', () => {
    const hs = [
      { start: 0, end: 10, qty: 100 },
      { start: 5, end: 20, qty: 50 },
      { start: 10, end: 30, qty: 200 },
    ];
    expect(peakLoad(hs, 0, 30)).toBe(250);
    expect(peakLoad(hs, 0, 9)).toBe(150);
    expect(peakLoad(hs, 20, 30)).toBe(200);
    expect(peakLoad(hs, 30, 40)).toBe(0);
    // liền kề: trả 10 và giữ 10 không cộng dồn
    expect(peakLoad([{ start: 0, end: 10, qty: 1 }, { start: 10, end: 20, qty: 1 }], 0, 20)).toBe(1);
  });
  it('BR-02 khoảng nửa mở: liền kề không trùng', () => {
    expect(overlaps(0, 10, 10, 20)).toBe(false);
    expect(overlaps(0, 11, 10, 20)).toBe(true);
    expect(overlaps(5, 6, 0, 20)).toBe(true);
  });
});

describe('BR-23/26/27 bảo dưỡng định kỳ, vận chuyển, khấu hao', () => {
  it('BR-23 đến hạn theo giờ máy hoặc theo ngày, cái nào tới trước', () => {
    const now = Date.UTC(2026, 5, 1);
    const t = { serviceIntervalHours: 250, serviceIntervalDays: 180 };
    expect(serviceState({ meterHours: 1000, lastServiceMeter: 800, lastServiceAt: now - 10 * DAY_MS }, t, now)).toMatchObject({ hoursLeft: 50, due: false, soon: false });
    expect(serviceState({ meterHours: 1030, lastServiceMeter: 800, lastServiceAt: now - 10 * DAY_MS }, t, now)).toMatchObject({ hoursLeft: 20, due: false, soon: true });
    expect(serviceState({ meterHours: 1050, lastServiceMeter: 800, lastServiceAt: now - 10 * DAY_MS }, t, now).due).toBe(true);
    expect(serviceState({ meterHours: 900, lastServiceMeter: 800, lastServiceAt: now - 180 * DAY_MS }, t, now).due).toBe(true);
    expect(serviceState({ meterHours: 900, lastServiceMeter: 800, lastServiceAt: now - 175 * DAY_MS }, t, now)).toMatchObject({ due: false, soon: true });
    expect(serviceState({ meterHours: 9999, lastServiceMeter: 0, lastServiceAt: null }, { serviceIntervalHours: null, serviceIntervalDays: null }, now).due).toBe(false);
  });
  it('BR-26 phí vận chuyển = số lượt × (cơ bản + km × đơn giá)', () => {
    expect(transportFee(12, 2, 300_000, 15_000)).toBe(2 * (300_000 + 180_000));
    expect(transportFee(12.2, 1, 300_000, 15_000)).toBe(300_000 + 13 * 15_000);
    expect(transportFee(50, 0, 300_000, 15_000)).toBe(0);
  });
  it('BR-27 khấu hao đường thẳng theo ngày, không vượt nguyên giá', () => {
    const buy = Date.UTC(2026, 0, 1);
    // 360 triệu, 12 tháng (360 ngày) → 1 triệu / ngày
    expect(depreciation(360_000_000, buy, 12, buy, buy + 30 * DAY_MS)).toBe(30_000_000);
    expect(depreciation(360_000_000, buy, 12, buy - 10 * DAY_MS, buy + 5 * DAY_MS)).toBe(5_000_000);
    expect(depreciation(360_000_000, buy, 12, buy + 350 * DAY_MS, buy + 400 * DAY_MS)).toBe(10_000_000);
    expect(depreciation(360_000_000, buy, null, buy, buy + 30 * DAY_MS)).toBe(0);
    expect(bookValue(360_000_000, buy, 12, buy + 90 * DAY_MS)).toBe(270_000_000);
    expect(bookValue(360_000_000, buy, 12, buy + 900 * DAY_MS)).toBe(0);
  });
});

describe('BR-13 tổng hợp tiền đơn thuê', () => {
  it('BR-13 vận chuyển cộng vào tổng tiền', () => {
    expect(rentalMoney(1_000_000, 0, [], [], 600_000).totalMinor).toBe(1_600_000);
  });
  it('BR-13 cấn trừ cọc, hoàn cọc, số còn phải thu', () => {
    const m = rentalMoney(1_000_000, 100_000, [200_000], [
      { kind: 'deposit', amountMinor: 3_000_000 },
      { kind: 'payment', amountMinor: 500_000 },
      { kind: 'deposit_apply', amountMinor: 600_000 },
      { kind: 'deposit_refund', amountMinor: 2_400_000 },
    ]);
    expect(m.totalMinor).toBe(1_100_000);
    expect(m.paidMinor).toBe(1_100_000);
    expect(m.balanceMinor).toBe(0);
    expect(m.depositHeldMinor).toBe(0);
  });
});

describe('BR-21: giờ cửa hàng <-> epoch ms UTC', () => {
  it('đổi qua lại datetime-local theo múi giờ', async () => {
    const { zonedDateTimeToEpoch, epochToZonedInput } = await import('./time.ts');
    const e = zonedDateTimeToEpoch('2026-03-05T08:30', 'Asia/Ho_Chi_Minh');
    expect(e).toBe(Date.UTC(2026, 2, 5, 1, 30));
    expect(epochToZonedInput(e, 'Asia/Ho_Chi_Minh')).toBe('2026-03-05T08:30');
  });
});

describe('Sự kiện: hàm thuần', () => {
  const H = 3_600_000;
  const w = { startAt: 0, eventStartAt: 6 * H, eventEndAt: 14 * H, endAt: 20 * H };
  it('BR-29 khung giờ sự kiện nằm trong khoảng giao lắp – thu hồi', () => {
    expect(eventWindowProblem(w)).toBeNull();
    expect(eventWindowProblem({ ...w, startAt: 7 * H })).toMatch(/giao lắp/);
    expect(eventWindowProblem({ ...w, endAt: 13 * H })).toMatch(/thu hồi/);
    expect(eventWindowProblem({ ...w, eventEndAt: 6 * H })).toMatch(/kết thúc/);
  });
  it('BR-31 lịch việc đúng pha', () => {
    expect(jobWindowProblem('setup', { startAt: 0, endAt: 6 * H }, w)).toBeNull();
    expect(jobWindowProblem('setup', { startAt: 0, endAt: 7 * H }, w)).not.toBeNull();
    expect(jobWindowProblem('operate', { startAt: 6 * H, endAt: 14 * H }, w)).toBeNull();
    expect(jobWindowProblem('operate', { startAt: 5 * H, endAt: 14 * H }, w)).not.toBeNull();
    expect(jobWindowProblem('teardown', { startAt: 14 * H, endAt: 20 * H }, w)).toBeNull();
    expect(jobWindowProblem('teardown', { startAt: 14 * H, endAt: 21 * H }, w)).not.toBeNull();
  });
  it('BR-32 số ca làm tròn lên, tối thiểu 1; tiền = người × ca × đơn giá', () => {
    expect(laborShifts(1, 8)).toBe(1);
    expect(laborShifts(8 * H, 8)).toBe(1);
    expect(laborShifts(8 * H + 1, 8)).toBe(2);
    expect(laborShifts(0, 8)).toBe(0);
    expect(laborAmount(3, 9 * H, 8, 400_000)).toBe(3 * 2 * 400_000);
  });
  it('BR-30 trùng giờ đội / xe theo khoảng nửa mở', () => {
    expect(crewOverlap({ startAt: 0, endAt: 2 }, { startAt: 2, endAt: 4 })).toBe(false);
    expect(crewOverlap({ startAt: 0, endAt: 3 }, { startAt: 2, endAt: 4 })).toBe(true);
  });
  it('BR-34 đối soát sau thu hồi', () => {
    const r = reconcile([
      { qty: 50, qtyReturned: 45, qtyDamaged: 3, qtyLost: 2, status: 'out' },
      { qty: 1, qtyReturned: 1, qtyDamaged: 0, qtyLost: 0, status: 'returned' },
      { qty: 9, qtyReturned: 0, qtyDamaged: 0, qtyLost: 0, status: 'cancelled' },
    ]);
    expect(r).toEqual({ out: 51, good: 43, damaged: 3, lost: 2, missing: 3, ok: false });
  });
  it('BR-35 lãi sự kiện = doanh thu − chi phí', () => {
    expect(eventProfit(10_000_000, { laborCostMinor: 2_000_000, vehicleCostMinor: 800_000, repairCostMinor: 200_000 })).toEqual({ revenueMinor: 10_000_000, costMinor: 3_000_000, profitMinor: 7_000_000 });
  });
});
