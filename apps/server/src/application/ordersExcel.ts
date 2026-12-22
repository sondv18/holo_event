// SPDX-License-Identifier: GPL-3.0-or-later
// Xuất Excel danh sách đơn hằng ngày, cất cạnh bản sao lưu (tùy chọn trong Sao lưu, mặc định bật).
// File Excel đọc được bằng Excel/Google Sheets mà không cần phần mềm: phòng khi máy hỏng hoặc cần đối chiếu nhanh.
//
// KHUÔN CHUNG cho các app HOLO: phần riêng của từng ngành chỉ là hàm dailyOrderSheets() bên dưới
// (đơn là gì, cột nào). Phần còn lại (lịch xuất, tên file, giữ 5 bản, chép ra thư mục ngoài, tải về) giữ nguyên.
import fs from 'node:fs';
import path from 'node:path';
import { businessDate, PAYMENT_KIND_LABELS, RENTAL_STATUS_LABELS, zonedDateToEpoch, type PaymentKind, type RentalStatus } from '@event/shared';
import type { AppContext } from '../core/context.ts';
import { badRequest, notFound } from '../core/errors.ts';
import type { Row } from '../db/database.ts';
import { backupDir, externalBackupDir } from './backup.ts';
import { sheetToXlsx } from './io.ts';
import type { Sheet } from './reports.ts';

/** Số file Excel giữ lại (mỗi nơi lưu). */
export const ORDERS_EXCEL_KEEP = 5;
/** Khi máy tắt nhiều ngày, lúc bật lại xuất bù tối đa từng này ngày gần nhất. */
const CATCH_UP_DAYS = ORDERS_EXCEL_KEEP;
const PREFIX = 'DonHang_';
const NAME_RE = /^DonHang_\d{4}-\d{2}-\d{2}\.xlsx$/;

export function ordersExcelEnabled(ctx: AppContext): boolean {
  return ctx.getSetting<boolean>('backupOrdersExcel', true);
}

export function ordersExcelDir(ctx: AppContext): string {
  const d = path.join(backupDir(ctx), 'excel');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

const dashed = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
const fileName = (day: string) => `${PREFIX}${dashed(day)}.xlsx`;

/** Ngày kinh doanh (YYYYMMDD) cách hôm nay `back` ngày, theo múi giờ cửa hàng. */
function dayBefore(ctx: AppContext, back: number): string {
  const tz = ctx.tz();
  const today = zonedDateToEpoch(businessDate(ctx.now(), tz), tz);
  // Lùi từng ngày theo giờ cửa hàng (an toàn với giờ mùa hè): lấy giữa trưa ngày trước rồi tính lại ngày.
  return businessDate(today - back * 86400_000 + 12 * 3600_000, tz);
}

/** Ngày (YYYYMMDD) liền sau `day`. */
function nextDay(day: string): string {
  const d = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8)) + 1));
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

/**
 * PHẦN RIÊNG TỪNG APP: các trang tính cho đơn của một ngày (theo giờ cửa hàng).
 * HOLO Event: trang Đơn sự kiện (hợp đồng lập trong ngày, cả đơn đã hủy) + trang Phiếu thu chi (mọi phiếu thu cọc,
 * thu tiền, hoàn tiền, cấn trừ trong ngày).
 */
export function dailyOrderSheets(ctx: AppContext, day: string): Sheet[] {
  const sid = ctx.storeId();
  const from = zonedDateToEpoch(day, ctx.tz());
  const to = zonedDateToEpoch(nextDay(day), ctx.tz());
  const rentals = ctx.db.all<Row>(
    `SELECT r.code, r.created_at, r.status, c.name AS customer_name, c.phone AS customer_phone, r.event_name, r.venue_name,
            r.event_start_at, r.event_end_at, r.base_minor, r.discount_minor, r.transport_minor, r.labor_minor,
            (SELECT COALESCE(SUM(ch.amount_minor), 0) FROM rental_charges ch WHERE ch.rental_id = r.id AND ch.voided_at IS NULL) AS charges_minor,
            r.deposit_required_minor, u.full_name AS created_by_name, r.note, r.cancel_reason
     FROM rentals r JOIN customers c ON c.id = r.customer_id JOIN users u ON u.id = r.created_by
     WHERE r.store_id = ? AND r.created_at >= ? AND r.created_at < ? ORDER BY r.created_at, r.code`,
    sid,
    from,
    to,
  );
  const pays = ctx.db.all<Row>(
    `SELECT p.doc_no, p.created_at, r.code, c.name AS customer_name, p.kind, p.method, p.amount_minor, u.full_name AS created_by_name, p.note
     FROM rental_payments p JOIN rentals r ON r.id = p.rental_id JOIN customers c ON c.id = r.customer_id JOIN users u ON u.id = p.created_by
     WHERE p.store_id = ? AND p.created_at >= ? AND p.created_at < ? ORDER BY p.created_at, p.doc_no`,
    sid,
    from,
    to,
  );
  const method: Record<string, string> = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản', card: 'Thẻ', internal: 'Nội bộ' };
  return [
    {
      title: 'Đơn sự kiện',
      columns: [
        { key: 'code', header: 'Mã đơn' },
        { key: 'createdAt', header: 'Lập lúc', type: 'datetime' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'phone', header: 'Điện thoại' },
        { key: 'event', header: 'Sự kiện' },
        { key: 'venue', header: 'Địa điểm' },
        { key: 'eventStart', header: 'Bắt đầu sự kiện', type: 'datetime' },
        { key: 'eventEnd', header: 'Kết thúc sự kiện', type: 'datetime' },
        { key: 'base', header: 'Tiền thuê', type: 'money' },
        { key: 'transport', header: 'Vận chuyển', type: 'money' },
        { key: 'labor', header: 'Nhân công', type: 'money' },
        { key: 'charges', header: 'Phụ phí', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'total', header: 'Tổng tiền', type: 'money' },
        { key: 'deposit', header: 'Tiền cọc', type: 'money' },
        { key: 'createdBy', header: 'Người lập' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: rentals.map((r) => ({
        code: r.code,
        createdAt: r.created_at,
        status: RENTAL_STATUS_LABELS[r.status as RentalStatus] ?? r.status,
        customer: r.customer_name,
        phone: r.customer_phone ?? '',
        event: r.event_name ?? '',
        venue: r.venue_name ?? '',
        eventStart: r.event_start_at,
        eventEnd: r.event_end_at,
        base: r.base_minor,
        transport: r.transport_minor,
        labor: r.labor_minor,
        charges: r.charges_minor,
        discount: r.discount_minor,
        total: r.base_minor + r.transport_minor + r.labor_minor + r.charges_minor - r.discount_minor,
        deposit: r.deposit_required_minor,
        createdBy: r.created_by_name,
        note: r.status === 'cancelled' ? r.cancel_reason ?? '' : r.note ?? '',
      })),
    },
    {
      title: 'Phiếu thu chi',
      columns: [
        { key: 'docNo', header: 'Số chứng từ' },
        { key: 'at', header: 'Lúc', type: 'datetime' },
        { key: 'code', header: 'Mã đơn' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'kind', header: 'Loại' },
        { key: 'method', header: 'Hình thức' },
        { key: 'amount', header: 'Số tiền', type: 'money' },
        { key: 'createdBy', header: 'Người lập' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: pays.map((p) => ({
        docNo: p.doc_no,
        at: p.created_at,
        code: p.code,
        customer: p.customer_name,
        kind: PAYMENT_KIND_LABELS[p.kind as PaymentKind] ?? p.kind,
        method: method[p.method] ?? p.method,
        amount: p.amount_minor,
        createdBy: p.created_by_name,
        note: p.note ?? '',
      })),
    },
  ];
}

function prune(dir: string): void {
  const files = fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse();
  for (const f of files.slice(ORDERS_EXCEL_KEEP)) fs.rmSync(path.join(dir, f), { force: true });
}

/** Ghi file Excel của một ngày (ghi đè nếu đã có). Ngày không có đơn thì không tạo file. Trả tên file hoặc null. */
export async function exportOrdersExcel(ctx: AppContext, day: string): Promise<string | null> {
  const sheets = dailyOrderSheets(ctx, day);
  if (sheets.every((s) => s.rows.length === 0)) return null;
  const name = fileName(day);
  const buf = await sheetToXlsx(ctx, sheets);
  const dir = ordersExcelDir(ctx);
  fs.writeFileSync(path.join(dir, name), buf);
  prune(dir);
  const ext = externalBackupDir(ctx);
  if (ext) {
    try {
      const extDir = path.join(ext, 'excel');
      fs.mkdirSync(extDir, { recursive: true });
      fs.copyFileSync(path.join(dir, name), path.join(extDir, name));
      prune(extDir);
    } catch (e) {
      ctx.setMeta('last_orders_excel_error', (e as Error).message);
    }
  }
  return name;
}

/**
 * Gọi định kỳ (cùng nhịp sao lưu hằng ngày). Xuất các ngày đã kết thúc chưa xuất, tối đa CATCH_UP_DAYS ngày gần nhất.
 * Ngày hôm nay chưa xuất vì còn đang bán.
 */
export async function runDailyOrdersExcel(ctx: AppContext): Promise<string[]> {
  if (!ordersExcelEnabled(ctx)) return [];
  const yesterday = dayBefore(ctx, 1);
  const last = ctx.getMeta('orders_excel_last_day') ?? '';
  if (last >= yesterday) return [];
  const done: string[] = [];
  for (let back = CATCH_UP_DAYS; back >= 1; back--) {
    const day = dayBefore(ctx, back);
    if (day <= last) continue;
    const name = await exportOrdersExcel(ctx, day);
    if (name) done.push(name);
  }
  ctx.setMeta('orders_excel_last_day', yesterday);
  return done;
}

export function listOrdersExcel(ctx: AppContext) {
  const dir = ordersExcelDir(ctx);
  return fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse()
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { name: f, size: st.size, createdAt: st.mtimeMs };
    });
}

export function readOrdersExcel(ctx: AppContext, name: string): Buffer {
  if (!NAME_RE.test(name)) throw badRequest('Tên file không hợp lệ');
  const f = path.join(ordersExcelDir(ctx), name);
  if (!fs.existsSync(f)) throw notFound('File');
  return fs.readFileSync(f);
}
