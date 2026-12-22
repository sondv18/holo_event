// SPDX-License-Identifier: GPL-3.0-or-later
// Excel đơn hàng hằng ngày: tùy chọn trong Sao lưu, mặc định bật, giữ 5 bản gần nhất.
// HOLO Event: trang Đơn sự kiện (hợp đồng lập trong ngày) + trang Phiếu thu chi.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Client, DAY, HOUR, book, createBulk, createBulkType, createCustomer, idem, makeEnv, openShift, type TestEnv } from './helpers.ts';
import { exportOrdersExcel, ordersExcelDir, runDailyOrdersExcel } from '../apps/server/src/application/ordersExcel.ts';

let env: TestEnv;
let admin: Client;
// exceljs là phụ thuộc của apps/server, nạp từ đó để đọc lại file đã xuất.
const ExcelJS = createRequire(new URL('../apps/server/package.json', import.meta.url))('exceljs') as typeof import('exceljs');

beforeEach(async () => {
  env = await makeEnv();
  admin = await Client.login(env);
});
afterEach(async () => {
  await env.close();
});

/** Một đơn sự kiện 10 ghế + thu cọc tiền mặt, và một đơn bị hủy, cùng ngày. */
async function bookTwo() {
  const type = await createBulkType(admin, { name: 'Ghế test', unit: 'cái', rateDayMinor: 10_000, depositMinor: 20_000, replacementCostMinor: 300_000 });
  const chairs = await createBulk(admin, type.id, 100);
  const kh = await createCustomer(admin, 'Công ty Sự kiện Test');
  const t0 = env.clock.now + DAY;
  const r = (await book(admin, [[chairs.id, 10]], kh.id, t0, t0 + 8 * HOUR, { eventName: 'Hội nghị test', venueName: 'Hội trường A' })).json();
  await openShift(admin);
  await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: r.depositRequiredMinor, idempotencyKey: idem() });
  const r2 = (await book(admin, [[chairs.id, 5]], kh.id, t0 + 2 * DAY, t0 + 2 * DAY + 8 * HOUR)).json();
  await admin.ok('POST', `/rentals/${r2.id}/cancel`, { reason: 'Khách đổi ngày' });
  return { r, r2 };
}

describe('Excel đơn hàng hằng ngày', () => {
  it('mặc định bật; hôm nay chưa xuất, qua ngày thì xuất đúng 1 file có đơn và phiếu thu; chạy lại không xuất trùng', async () => {
    const settings = await admin.ok<any>('GET', '/settings');
    expect(settings.backupOrdersExcel).toBe(true);
    const { r } = await bookTwo();
    expect(await runDailyOrdersExcel(env.ctx)).toEqual([]); // ngày đang làm chưa xuất
    env.clock.now += DAY;
    expect(await runDailyOrdersExcel(env.ctx)).toEqual(['DonHang_2026-12-14.xlsx']);
    expect(await runDailyOrdersExcel(env.ctx)).toEqual([]);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(ordersExcelDir(env.ctx), 'DonHang_2026-12-14.xlsx'));
    const orders = wb.getWorksheet('Đơn sự kiện')!;
    expect(orders.rowCount).toBe(3);
    expect(orders.getRow(2).getCell(1).value).toBe(r.code);
    expect(orders.getRow(2).getCell(6).value).toBe('Hội nghị test');
    expect(orders.getRow(2).getCell(10).value).toBe(100_000); // 10 ghế × 10.000 đ
    expect(orders.getRow(2).getCell(15).value).toBe(100_000); // Tổng tiền
    expect(orders.getRow(2).getCell(10).numFmt).toBe('#,##0');
    expect(orders.getRow(3).getCell(3).value).toBe('Đã hủy');
    expect(orders.getRow(3).getCell(18).value).toBe('Khách đổi ngày');
    const pays = wb.getWorksheet('Phiếu thu chi')!;
    expect(pays.rowCount).toBe(2);
    expect(pays.getRow(2).getCell(5).value).toBe('Thu cọc');
    expect(pays.getRow(2).getCell(6).value).toBe('Tiền mặt');
    expect(pays.getRow(2).getCell(7).value).toBe(r.depositRequiredMinor);
  });

  it('API liệt kê và tải về; nhân viên không có quyền; tên file lạ bị chặn', async () => {
    await bookTwo();
    env.clock.now += DAY;
    await runDailyOrdersExcel(env.ctx);
    const list = await admin.ok<any>('GET', '/admin/orders-excel');
    expect(list.enabled).toBe(true);
    expect(list.keep).toBe(5);
    expect(list.items.map((f: any) => f.name)).toEqual(['DonHang_2026-12-14.xlsx']);
    const dl = await admin.get('/admin/orders-excel/DonHang_2026-12-14.xlsx/download');
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['content-type']).toContain('spreadsheetml');
    expect((await admin.get('/admin/orders-excel/..%2Fevent.db/download')).statusCode).toBe(422);
    await admin.ok('POST', '/admin/users', { username: 'nhanvien', fullName: 'NV', role: 'agent', password: 'nhanvien123' });
    const agent = await Client.login(env, 'nhanvien', 'nhanvien123');
    expect((await agent.get('/admin/orders-excel')).statusCode).toBe(403);
  });

  it('giữ 5 bản gần nhất, cả ở thư mục sao lưu ngoài', async () => {
    const ext = path.join(env.dir, 'usb');
    env.ctx.setSetting('backupExternalDir', ext);
    await bookTwo();
    const dir = ordersExcelDir(env.ctx);
    fs.mkdirSync(path.join(ext, 'excel'), { recursive: true });
    for (let d = 1; d <= 6; d++) {
      const n = `DonHang_2026-12-0${d}.xlsx`;
      fs.writeFileSync(path.join(dir, n), 'x');
      fs.writeFileSync(path.join(ext, 'excel', n), 'x');
    }
    fs.writeFileSync(path.join(dir, 'ghi-chu.txt'), 'không phải file Excel đơn, không được xóa');
    expect(await exportOrdersExcel(env.ctx, '20261214')).toBe('DonHang_2026-12-14.xlsx');
    const kept = fs.readdirSync(dir).filter((f) => f.startsWith('DonHang_')).sort();
    expect(kept).toEqual(['DonHang_2026-12-03.xlsx', 'DonHang_2026-12-04.xlsx', 'DonHang_2026-12-05.xlsx', 'DonHang_2026-12-06.xlsx', 'DonHang_2026-12-14.xlsx']);
    expect(fs.readdirSync(path.join(ext, 'excel')).sort()).toEqual(kept);
    expect(fs.existsSync(path.join(dir, 'ghi-chu.txt'))).toBe(true);
  });

  it('ngày không có đơn không tạo file; tắt tùy chọn thì không xuất', async () => {
    expect(await exportOrdersExcel(env.ctx, '20261214')).toBeNull();
    const s = await admin.ok<any>('GET', '/settings');
    await admin.ok('PUT', '/settings', { ...s, backupOrdersExcel: false, timezone: undefined, sessionIdleHours: 12 });
    expect((await admin.ok<any>('GET', '/settings')).backupOrdersExcel).toBe(false);
    await bookTwo();
    env.clock.now += DAY;
    expect(await runDailyOrdersExcel(env.ctx)).toEqual([]);
    expect(fs.readdirSync(ordersExcelDir(env.ctx))).toEqual([]);
  });
});
