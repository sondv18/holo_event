// SPDX-License-Identifier: GPL-3.0-or-later
// LỊCH TÀI SẢN — lõi dùng chung cho nhóm cho thuê (thiết bị, sự kiện, trang phục...).
// Mọi khoảng giữ tài sản nằm trong bảng asset_holds, có số lượng `qty`. Khoảng chiếm thực tế:
//   [start_at, MAX(end_at, now nếu open_ended) + buffer_ms)
// Tài sản theo serial có quantity = 1; hàng theo số lượng (bàn ghế, micro, tấm sân khấu) có quantity = N.
// BR-02: tại mọi thời điểm trong khoảng yêu cầu, tổng qty đang giữ + qty yêu cầu <= quantity.
// Kiểm tra và ghi giữ chỗ nằm trong cùng một transaction ghi (BEGIN IMMEDIATE của Db.tx).
import { peakLoad } from '@event/shared';
import type { Row } from '../db/database.ts';
import type { AppContext } from '../core/context.ts';
import { conflict } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';

/** 'rental' → source_id là id dòng thiết bị (rental_lines); 'maintenance' → id phiếu bảo dưỡng. */
export type HoldSource = 'rental' | 'maintenance';

export interface HoldConflict {
  holdId: string;
  sourceType: HoldSource;
  sourceId: string;
  qty: number;
  startAt: number;
  endAt: number;
  label: string;
}

/** Thời gian chuẩn bị giữa hai lượt (vệ sinh, kiểm tra máy), cấu hình trong Cài đặt. */
export function turnaroundMs(ctx: AppContext): number {
  return ctx.getSetting<number>('turnaroundMinutes', 60) * 60_000;
}

const LABEL_SQL = `CASE h.source_type
   WHEN 'rental' THEN (SELECT r.code || ' · ' || c.name FROM rental_lines l JOIN rentals r ON r.id = l.rental_id JOIN customers c ON c.id = r.customer_id WHERE l.id = REPLACE(h.source_id, ':buffer', ''))
   WHEN 'maintenance' THEN (SELECT m.code || ' · ' || m.title FROM maintenance_orders m WHERE m.id = REPLACE(h.source_id, ':buffer', ''))
 END`;

/** Các khoảng giữ đang hiệu lực của tài sản giao với [startAt, endAt + buffer). */
function overlapping(ctx: AppContext, assetId: string, startAt: number, endAt: number, buffer: number, exclude?: { sourceType: HoldSource; sourceId: string }) {
  const now = ctx.now();
  return ctx.db
    .all<Row>(
      `SELECT h.*, ${LABEL_SQL} AS label FROM asset_holds h
       WHERE h.asset_id = ? AND h.status = 'active'
         AND h.start_at < ?
         AND (CASE WHEN h.open_ended = 1 AND ? > h.end_at THEN ? ELSE h.end_at END) + h.buffer_ms > ?`,
      assetId,
      endAt + buffer,
      now,
      now,
      startAt,
    )
    .filter((r) => !(exclude && r.source_type === exclude.sourceType && r.source_id === exclude.sourceId))
    .map((r) => {
      const effEnd = r.open_ended && now > r.end_at ? now : (r.end_at as number);
      return {
        holdId: r.id as string,
        sourceType: r.source_type as HoldSource,
        sourceId: r.source_id as string,
        qty: r.qty as number,
        startAt: r.start_at as number,
        endAt: effEnd,
        occupiedUntil: effEnd + (r.buffer_ms as number),
        label: (r.label as string | null) ?? 'Thời gian chuẩn bị',
      };
    });
}

/** Tổng số lượng của tài sản (serial = 1). */
export function assetQuantity(ctx: AppContext, assetId: string): number {
  return (ctx.db.get<Row>('SELECT quantity FROM assets WHERE id = ?', assetId)?.quantity as number | undefined) ?? 0;
}

/**
 * Số lượng còn trống của tài sản trong [startAt, endAt + buffer) (BR-02).
 * Trả kèm các khoảng giữ giao nhau để hiện lý do khi không đủ.
 */
export function availableQty(
  ctx: AppContext,
  assetId: string,
  startAt: number,
  endAt: number,
  opts: { bufferMs?: number; exclude?: { sourceType: HoldSource; sourceId: string } } = {},
): { quantity: number; available: number; holds: HoldConflict[] } {
  const buffer = opts.bufferMs ?? turnaroundMs(ctx);
  const holds = overlapping(ctx, assetId, startAt, endAt, buffer, opts.exclude);
  const peak = peakLoad(
    holds.map((h) => ({ start: h.startAt, end: h.occupiedUntil, qty: h.qty })),
    startAt,
    endAt + buffer,
  );
  const quantity = assetQuantity(ctx, assetId);
  return { quantity, available: Math.max(0, quantity - peak), holds: holds.map(({ occupiedUntil: _o, ...h }) => h) };
}

/** Danh sách giữ lịch làm không đủ số lượng `qty` (rỗng = đặt được). */
export function findConflicts(
  ctx: AppContext,
  assetId: string,
  startAt: number,
  endAt: number,
  opts: { qty?: number; bufferMs?: number; exclude?: { sourceType: HoldSource; sourceId: string } } = {},
): HoldConflict[] {
  const qty = opts.qty ?? 1;
  const a = availableQty(ctx, assetId, startAt, endAt, opts);
  if (a.available >= qty) return [];
  return a.holds.length ? a.holds : [{ holdId: '', sourceType: 'rental', sourceId: '', qty: 0, startAt, endAt, label: `Chỉ có ${a.quantity}` }];
}

function assertFree(ctx: AppContext, assetId: string, qty: number, startAt: number, endAt: number, buffer: number, exclude?: { sourceType: HoldSource; sourceId: string }): void {
  const c = findConflicts(ctx, assetId, startAt, endAt, { qty, bufferMs: buffer, exclude });
  if (c.length) {
    const a = ctx.db.get<Row>('SELECT code FROM assets WHERE id = ?', assetId);
    throw conflict('SCHEDULE_CONFLICT', `Thiết bị ${a?.code ?? ''} không đủ lịch trống: ${c.map((x) => x.label).join(', ')}`, { assetId, conflicts: c });
  }
}

function insertHold(ctx: AppContext, assetId: string, source: HoldSource, sourceId: string, qty: number, startAt: number, endAt: number, bufferMs: number, openEnded = 0): string {
  const id = uuidv7();
  ctx.db.run(
    "INSERT INTO asset_holds(id, store_id, asset_id, source_type, source_id, qty, start_at, end_at, buffer_ms, open_ended, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,'active',?)",
    id,
    ctx.storeId(),
    assetId,
    source,
    sourceId,
    qty,
    startAt,
    endAt,
    bufferMs,
    openEnded,
    ctx.now(),
  );
  return id;
}

/**
 * Giữ lịch tài sản (BR-02). Phải gọi trong transaction.
 * `force` = ghi không kiểm tra trùng (bảo dưỡng tự khóa khi đến hạn, BR-23); đơn bị chồng sẽ hiện ở Tổng quan.
 */
export function placeHold(
  ctx: AppContext,
  assetId: string,
  source: HoldSource,
  sourceId: string,
  startAt: number,
  endAt: number,
  opts: { qty?: number; bufferMs?: number; force?: boolean } = {},
): string {
  if (!ctx.db.inTransaction) throw new Error('placeHold phải chạy trong transaction');
  const qty = opts.qty ?? 1;
  const buffer = opts.bufferMs ?? turnaroundMs(ctx);
  if (!opts.force) assertFree(ctx, assetId, qty, startAt, endAt, buffer);
  return insertHold(ctx, assetId, source, sourceId, qty, startAt, endAt, buffer);
}

/** Đổi khoảng giữ của một nguồn (gia hạn, đổi giờ, BR-10). Kiểm tra trùng, bỏ qua chính nó. */
export function moveHold(ctx: AppContext, source: HoldSource, sourceId: string, startAt: number, endAt: number): void {
  if (!ctx.db.inTransaction) throw new Error('moveHold phải chạy trong transaction');
  const h = activeHold(ctx, source, sourceId);
  if (!h) throw conflict('NO_HOLD', 'Không tìm thấy lịch giữ');
  assertFree(ctx, h.asset_id, h.qty, startAt, endAt, h.buffer_ms, { sourceType: source, sourceId });
  ctx.db.run('UPDATE asset_holds SET start_at = ?, end_at = ? WHERE id = ?', startAt, endAt, h.id);
}

export function activeHold(ctx: AppContext, source: HoldSource, sourceId: string): Row | undefined {
  return ctx.db.get<Row>("SELECT * FROM asset_holds WHERE source_type = ? AND source_id = ? AND status = 'active'", source, sourceId);
}

/** Đánh dấu tài sản đang ở chỗ khách: trả trễ vẫn chiếm lịch tới khi nhận lại. */
export function setOpenEnded(ctx: AppContext, source: HoldSource, sourceId: string, openEnded: boolean): void {
  ctx.db.run("UPDATE asset_holds SET open_ended = ? WHERE source_type = ? AND source_id = ? AND status = 'active'", openEnded ? 1 : 0, source, sourceId);
}

/**
 * Kết thúc giữ lịch tại thời điểm `at` (trả sớm giải phóng lịch, BR-12); không truyền at = hủy giữ.
 * `qty` nhỏ hơn số đang giữ = trả từng phần: phần còn lại tiếp tục giữ.
 */
/**
 * Giải phóng hold (toàn bộ hoặc `qty` đơn vị) từ lúc `at`. `bufferQty`: số đơn vị vẫn khóa trong thời gian chuẩn bị
 * sau khi trả (mặc định bằng số vừa giải phóng); hàng mất / hỏng đã có hold khác nên không tính vào.
 */
export function releaseHold(ctx: AppContext, source: HoldSource, sourceId: string, at?: number, qty?: number, bufferQty?: number): void {
  const h = activeHold(ctx, source, sourceId);
  if (!h) return;
  const partial = qty !== undefined && qty < h.qty;
  const now = ctx.now();
  if (at !== undefined && at > h.start_at) {
    if (partial) {
      ctx.db.run('UPDATE asset_holds SET qty = qty - ? WHERE id = ?', qty, h.id);
      // Lưu lại khoảng đã dùng thật của phần đã trả (lịch sử)
      const hid = insertHold(ctx, h.asset_id, source, sourceId, qty!, h.start_at, at, 0);
      ctx.db.run("UPDATE asset_holds SET status = 'released', released_at = ? WHERE id = ?", now, hid);
    } else {
      ctx.db.run("UPDATE asset_holds SET end_at = ?, open_ended = 0, status = 'released', released_at = ? WHERE id = ?", at, now, h.id);
    }
    // Thời gian chuẩn bị sau khi trả vẫn khóa phần vừa trả.
    const keep = Math.min(bufferQty ?? (partial ? qty! : h.qty), partial ? qty! : h.qty);
    if (h.buffer_ms > 0 && keep > 0) insertHold(ctx, h.asset_id, source, sourceId + ':buffer', keep, at, at + h.buffer_ms, 0);
  } else if (partial) {
    ctx.db.run('UPDATE asset_holds SET qty = qty - ? WHERE id = ?', qty, h.id);
  } else {
    ctx.db.run("UPDATE asset_holds SET open_ended = 0, status = 'released', released_at = ? WHERE id = ?", now, h.id);
  }
}

/** Lịch các tài sản trong khoảng [from, to) để vẽ bảng lịch. */
export function calendar(ctx: AppContext, from: number, to: number, opts: { branchId?: string | null; typeId?: string | null; category?: string | null }) {
  const now = ctx.now();
  const where = ['a.store_id = ?', "a.state <> 'retired'"];
  const params: any[] = [ctx.storeId()];
  if (opts.branchId) {
    where.push('a.branch_id = ?');
    params.push(opts.branchId);
  }
  if (opts.typeId) {
    where.push('a.type_id = ?');
    params.push(opts.typeId);
  }
  if (opts.category) {
    where.push('t.category = ?');
    params.push(opts.category);
  }
  const assets = ctx.db.all<Row>(
    `SELECT a.id, a.code, a.serial, a.quantity, a.state, a.branch_id, t.name AS type_name, t.category, t.tracking, t.unit FROM assets a JOIN asset_types t ON t.id = a.type_id
     WHERE ${where.join(' AND ')} ORDER BY t.category, t.name, a.code`,
    ...params,
  );
  const ids = assets.map((a) => a.id as string);
  const holds = ids.length
    ? ctx.db.all<Row>(
        `SELECT h.*, r.id AS rental_id, r.code AS rental_code, r.status AS rental_status, l.status AS line_status, c.name AS customer_name,
           m.code AS maint_code, m.title AS maint_title, m.status AS maint_status
         FROM asset_holds h
         LEFT JOIN rental_lines l ON h.source_type = 'rental' AND l.id = h.source_id
         LEFT JOIN rentals r ON r.id = l.rental_id
         LEFT JOIN customers c ON c.id = r.customer_id
         LEFT JOIN maintenance_orders m ON h.source_type = 'maintenance' AND m.id = h.source_id
         WHERE h.asset_id IN (${ids.map(() => '?').join(',')})
           AND (h.status = 'active' OR (h.source_type = 'rental' AND l.handed_at IS NOT NULL))
           AND h.start_at < ? AND (CASE WHEN h.open_ended = 1 AND ? > h.end_at THEN ? ELSE h.end_at END) + h.buffer_ms > ?
         ORDER BY h.start_at`,
        ...ids,
        to,
        now,
        now,
        from,
      )
    : [];
  return {
    from,
    to,
    now,
    assets: assets.map((a) => ({
      id: a.id as string,
      code: a.code as string,
      serial: a.serial as string | null,
      quantity: a.quantity as number,
      tracking: a.tracking as 'serial' | 'bulk',
      unit: a.unit as string,
      state: a.state as string,
      branchId: a.branch_id as string,
      typeName: a.type_name as string,
      category: a.category as string,
    })),
    holds: holds
      .filter((h) => !String(h.source_id).endsWith(':buffer'))
      .map((h) => ({
        id: h.id as string,
        assetId: h.asset_id as string,
        sourceType: h.source_type as HoldSource,
        sourceId: h.source_id as string,
        rentalId: (h.rental_id as string | null) ?? null,
        qty: h.qty as number,
        startAt: h.start_at as number,
        endAt: h.end_at as number,
        effectiveEndAt: h.open_ended && now > h.end_at ? now : (h.end_at as number),
        bufferMs: h.buffer_ms as number,
        overdue: !!h.open_ended && now > h.end_at,
        released: h.status === 'released',
        status: (h.source_type === 'rental' ? h.rental_status : h.maint_status) as string,
        label: h.source_type === 'rental' ? `${h.rental_code} · ${h.customer_name}` : `${h.maint_code} · ${h.maint_title}`,
      })),
  };
}

/** Kiểm tra định kỳ: tài sản serial "đang cho thuê" phải có đúng một dòng thuê đang ở chỗ khách. */
export function reconcileAssets(ctx: AppContext): { assetId: string; problem: string }[] {
  const out: { assetId: string; problem: string }[] = [];
  for (const r of ctx.db.all<Row>(
    `SELECT a.id, a.state, (SELECT COUNT(*) FROM rental_lines l WHERE l.asset_id = a.id AND l.status = 'out') AS open_lines
     FROM assets a JOIN asset_types t ON t.id = a.type_id WHERE t.tracking = 'serial'`,
  )) {
    if (r.state === 'on_rent' && r.open_lines !== 1) out.push({ assetId: r.id, problem: 'on_rent_without_rental' });
    if (r.state !== 'on_rent' && r.open_lines > 0) out.push({ assetId: r.id, problem: 'rental_open_but_not_on_rent' });
  }
  return out;
}
