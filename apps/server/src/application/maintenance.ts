// SPDX-License-Identifier: GPL-3.0-or-later
// Bảo dưỡng / sửa chữa / kiểm định / bảo trì tại sự kiện.
// Phiếu bảo dưỡng giữ lịch tài sản như một dòng thuê (BR-18); hàng theo số lượng giữ đúng số đơn vị đem sửa.
// Bảo dưỡng định kỳ đến hạn (giờ chạy hoặc ngày) tự tạo phiếu và tự khóa lịch (BR-23).
import { serviceState, type MaintenanceDoneInput, type MaintenanceInput } from '@event/shared';
import type { z } from 'zod';
import type { Row } from '../db/database.ts';
import { requireBranch, type Actor, type AppContext } from '../core/context.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { getAsset, writeOffQty } from './assets.ts';
import { moveHold, placeHold, releaseHold } from './holds.ts';

function dto(r: Row) {
  return {
    id: r.id as string,
    code: r.code as string,
    assetId: r.asset_id as string,
    assetCode: r.asset_code as string,
    serial: r.serial as string | null,
    tracking: r.tracking as 'serial' | 'bulk',
    unit: r.unit as string,
    typeName: r.type_name as string,
    branchId: r.branch_id as string,
    kind: r.kind as string,
    title: r.title as string,
    qty: r.qty as number,
    status: r.status as 'planned' | 'in_progress' | 'done' | 'cancelled',
    auto: !!r.auto,
    rentalId: r.rental_id as string | null,
    rentalCode: r.rental_code as string | null,
    startAt: r.start_at as number,
    endAt: r.end_at as number,
    startedAt: r.started_at as number | null,
    doneAt: r.done_at as number | null,
    vendor: r.vendor as string | null,
    estimatedCostMinor: r.estimated_cost_minor as number,
    laborCostMinor: r.labor_cost_minor as number,
    partsCostMinor: r.parts_cost_minor as number,
    costMinor: r.cost_minor as number,
    parts: JSON.parse(r.parts_json) as { name: string; qty: number; unitCostMinor: number }[],
    meterHours: r.meter_hours as number | null,
    qtyScrapped: r.qty_scrapped as number,
    note: r.note as string | null,
    cancelReason: r.cancel_reason as string | null,
    createdAt: r.created_at as number,
  };
}
const SELECT = `SELECT m.*, a.code AS asset_code, a.serial, a.branch_id, t.name AS type_name, t.tracking, t.unit, r.code AS rental_code
  FROM maintenance_orders m JOIN assets a ON a.id = m.asset_id JOIN asset_types t ON t.id = a.type_id LEFT JOIN rentals r ON r.id = m.rental_id`;

export function listMaintenance(ctx: AppContext, actor: Actor, f: { status?: string; assetId?: string; branchId?: string; kind?: string }) {
  const where = ['m.store_id = ?'];
  const params: any[] = [ctx.storeId()];
  const branch = actor.branchId ?? f.branchId;
  if (branch) {
    where.push('a.branch_id = ?');
    params.push(branch);
  }
  if (f.status) {
    const st = f.status.split(',');
    where.push(`m.status IN (${st.map(() => '?').join(',')})`);
    params.push(...st);
  }
  if (f.assetId) {
    where.push('m.asset_id = ?');
    params.push(f.assetId);
  }
  if (f.kind) {
    where.push('m.kind = ?');
    params.push(f.kind);
  }
  return ctx.db.all<Row>(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY CASE m.status WHEN 'in_progress' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END, m.start_at DESC LIMIT 500`, ...params).map(dto);
}

function loadRaw(ctx: AppContext, id: string): Row {
  const r = ctx.db.get<Row>(`${SELECT} WHERE m.id = ? AND m.store_id = ?`, id, ctx.storeId());
  if (!r) throw notFound('Phiếu bảo dưỡng');
  return r;
}
function load(ctx: AppContext, actor: Actor, id: string): Row {
  const r = loadRaw(ctx, id);
  requireBranch(actor, r.branch_id);
  return r;
}

function insertOrder(
  ctx: AppContext,
  actor: Actor | null,
  o: { assetId: string; kind: string; title: string; qty: number; status: string; startAt: number; endAt: number; auto?: boolean; rentalId?: string | null; vendor?: string | null; estimatedCostMinor?: number; costMinor?: number; note?: string | null },
): string {
  const id = uuidv7();
  const now = ctx.now();
  ctx.db.run(
    `INSERT INTO maintenance_orders(id, store_id, asset_id, code, kind, title, qty, status, auto, rental_id, start_at, end_at, started_at, done_at, vendor, estimated_cost_minor,
       labor_cost_minor, cost_minor, note, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    ctx.storeId(),
    o.assetId,
    ctx.nextDocNo('BD'),
    o.kind,
    o.title,
    o.qty,
    o.status,
    o.auto ? 1 : 0,
    o.rentalId ?? null,
    o.startAt,
    o.endAt,
    o.status === 'in_progress' || o.status === 'done' ? now : null,
    o.status === 'done' ? now : null,
    o.vendor ?? null,
    o.estimatedCostMinor ?? 0,
    o.costMinor ?? 0,
    o.costMinor ?? 0,
    o.note ?? null,
    actor?.userId ?? null,
    now,
    now,
  );
  return id;
}

export function createMaintenance(ctx: AppContext, actor: Actor, input: z.infer<typeof MaintenanceInput>) {
  return ctx.db.tx(() => {
    const a = getAsset(ctx, actor, input.assetId);
    if (a.state === 'retired') throw conflict('ASSET_RETIRED', 'Thiết bị đã ngừng khai thác');
    const qty = a.tracking === 'serial' ? 1 : input.qty;
    if (qty > a.quantity) throw badRequest(`Số lượng vượt tồn (${a.quantity})`);
    const id = insertOrder(ctx, actor, { ...input, qty, status: 'planned' });
    // BR-18: giữ lịch tài sản (đúng số lượng), không cho đặt chồng; không đệm thời gian chuẩn bị.
    placeHold(ctx, a.id, 'maintenance', id, input.startAt, input.endAt, { qty, bufferMs: 0 });
    ctx.audit(actor, 'maintenance.create', 'maintenance', id, { assetId: a.id, title: input.title, qty });
    return dto(load(ctx, actor, id));
  });
}

/** Bắt đầu làm: khóa tài sản serial (trạng thái bảo dưỡng). Máy đang ở sự kiện thì chưa bắt đầu được. */
export function startMaintenance(ctx: AppContext, actor: Actor, id: string) {
  return ctx.db.tx(() => {
    const m = load(ctx, actor, id);
    if (m.status !== 'planned') throw conflict('BAD_STATUS', 'Phiếu không ở trạng thái chờ');
    const a = getAsset(ctx, actor, m.asset_id);
    if (a.state === 'on_rent') throw conflict('ASSET_ON_RENT', 'Thiết bị đang ở sự kiện, chưa bảo dưỡng được');
    const now = ctx.now();
    if (now < m.start_at) moveHold(ctx, 'maintenance', id, now, Math.max(m.end_at, now + 60_000));
    ctx.db.run("UPDATE maintenance_orders SET status = 'in_progress', started_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    if (a.tracking === 'serial') ctx.db.run("UPDATE assets SET state = 'maintenance', updated_at = ? WHERE id = ? AND state = 'ready'", now, m.asset_id);
    ctx.audit(actor, 'maintenance.start', 'maintenance', id);
    return dto(load(ctx, actor, id));
  });
}

/**
 * Hoàn tất: ghi nhân công + phụ tùng, giờ máy; bảo dưỡng định kỳ đặt lại mốc (BR-23).
 * Hàng theo số lượng: phần không sửa được ghi giảm tồn. Tài sản về sẵn sàng (trừ khi đang khóa an toàn), giải phóng lịch.
 */
export function completeMaintenance(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof MaintenanceDoneInput>) {
  return ctx.db.tx(() => {
    const m = load(ctx, actor, id);
    if (m.status !== 'in_progress' && m.status !== 'planned') throw conflict('BAD_STATUS', 'Phiếu đã kết thúc');
    const a = getAsset(ctx, actor, m.asset_id);
    if (a.state === 'on_rent') throw conflict('ASSET_ON_RENT', 'Thiết bị đang ở sự kiện');
    if (input.meterHours != null && input.meterHours < a.meterHours) throw badRequest(`Giờ máy (${input.meterHours}) nhỏ hơn giờ máy hiện tại (${a.meterHours})`);
    if (input.qtyScrapped > m.qty) throw badRequest('Số lượng hủy lớn hơn số đem sửa');
    const now = ctx.now();
    const parts = input.parts.reduce((s, p) => s + p.qty * p.unitCostMinor, 0);
    const meter = input.meterHours ?? a.meterHours;
    ctx.db.run(
      `UPDATE maintenance_orders SET status = 'done', started_at = COALESCE(started_at, ?), done_at = ?, labor_cost_minor = ?, parts_cost_minor = ?, cost_minor = ?, parts_json = ?,
         meter_hours = ?, qty_scrapped = ?, note = COALESCE(?, note), updated_at = ? WHERE id = ?`,
      now,
      now,
      input.laborCostMinor,
      parts,
      input.laborCostMinor + parts,
      JSON.stringify(input.parts),
      meter,
      input.qtyScrapped,
      input.note ?? null,
      now,
      id,
    );
    const resetService = m.kind === 'periodic';
    ctx.db.run(
      `UPDATE assets SET state = CASE WHEN state IN ('maintenance') THEN 'ready' ELSE state END, meter_hours = ?,
         last_service_at = CASE WHEN ? THEN ? ELSE last_service_at END, last_service_meter = CASE WHEN ? THEN ? ELSE last_service_meter END, updated_at = ? WHERE id = ?`,
      meter,
      resetService ? 1 : 0,
      now,
      resetService ? 1 : 0,
      meter,
      now,
      m.asset_id,
    );
    if (input.qtyScrapped > 0 && a.tracking === 'bulk') writeOffQty(ctx, actor, a.id, input.qtyScrapped, `Hỏng không sửa được (${m.code})`, { type: 'maintenance', id });
    releaseHold(ctx, 'maintenance', id, now > m.start_at ? now : undefined);
    ctx.audit(actor, 'maintenance.done', 'maintenance', id, { laborCostMinor: input.laborCostMinor, partsCostMinor: parts, qtyScrapped: input.qtyScrapped });
    ensureServiceOrders(ctx);
    return dto(load(ctx, actor, id));
  });
}

export function cancelMaintenance(ctx: AppContext, actor: Actor, id: string, reason: string) {
  return ctx.db.tx(() => {
    const m = load(ctx, actor, id);
    if (m.status !== 'planned' && m.status !== 'in_progress') throw conflict('BAD_STATUS', 'Phiếu đã kết thúc');
    if (m.auto && m.kind === 'periodic' && !actor.permissions.has('rentals.waive')) throw conflict('FORBIDDEN', 'Hủy bảo dưỡng định kỳ đến hạn cần quản lý');
    const now = ctx.now();
    ctx.db.run("UPDATE maintenance_orders SET status = 'cancelled', cancel_reason = ?, updated_at = ? WHERE id = ?", reason, now, id);
    if (m.status === 'in_progress') ctx.db.run("UPDATE assets SET state = 'ready', updated_at = ? WHERE id = ? AND state = 'maintenance'", now, m.asset_id);
    releaseHold(ctx, 'maintenance', id);
    ctx.audit(actor, 'maintenance.cancel', 'maintenance', id, { reason });
    return dto(load(ctx, actor, id));
  });
}

/** Phiếu sửa chữa tự tạo khi nhận về thiết bị hỏng (BR-25): đang sửa ngay, khóa đúng số lượng hỏng. */
export function autoRepair(ctx: AppContext, actor: Actor, assetId: string, qty: number, rentalId: string, title: string): string {
  const a = getAsset(ctx, null, assetId);
  const now = ctx.now();
  const end = now + Math.max(1, ctx.db.get<Row>('SELECT service_duration_hours AS h FROM asset_types WHERE id = ?', a.typeId)!.h as number) * 3_600_000;
  const id = insertOrder(ctx, actor, { assetId, kind: 'repair', title, qty, status: 'in_progress', startAt: now, endAt: end, auto: true, rentalId });
  placeHold(ctx, assetId, 'maintenance', id, now, end, { qty, bufferMs: 0, force: true });
  if (a.tracking === 'serial') ctx.db.run("UPDATE assets SET state = 'maintenance', updated_at = ? WHERE id = ?", now, assetId);
  return id;
}

/** Bảo trì tại sự kiện (BR-28): ghi chi phí, không khóa lịch vì máy vẫn ở chỗ khách. */
export function recordOnsite(ctx: AppContext, actor: Actor, assetId: string, rentalId: string, description: string, costMinor: number): string {
  const now = ctx.now();
  return insertOrder(ctx, actor, { assetId, kind: 'onsite', title: description.slice(0, 255), qty: 1, status: 'done', startAt: now, endAt: now + 60_000, rentalId, costMinor });
}

/**
 * BR-23: bảo dưỡng định kỳ tự khóa lịch. Với mỗi tài sản serial đang khai thác đã đến hạn (giờ chạy hoặc ngày)
 * mà chưa có phiếu định kỳ mở → tạo phiếu "chờ làm" giữ lịch từ bây giờ (hoặc từ lúc máy về nếu đang ở sự kiện)
 * trong thời gian bảo dưỡng chuẩn của loại. Ghi đè lịch (force): đơn đặt bị chồng hiện ở Tổng quan để xử lý.
 * Gọi trong transaction hoặc tự mở.
 */
export function ensureServiceOrders(ctx: AppContext): number {
  const run = () => {
    const now = ctx.now();
    const rows = ctx.db.all<Row>(
      `SELECT a.id, a.code, a.meter_hours, a.last_service_meter, a.last_service_at, a.purchased_at, a.created_at, a.state,
         t.service_interval_hours, t.service_interval_days, t.service_duration_hours
       FROM assets a JOIN asset_types t ON t.id = a.type_id
       WHERE a.store_id = ? AND t.tracking = 'serial' AND a.state NOT IN ('retired')
         AND (t.service_interval_hours IS NOT NULL OR t.service_interval_days IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM maintenance_orders m WHERE m.asset_id = a.id AND m.kind = 'periodic' AND m.status IN ('planned','in_progress'))`,
      ctx.storeId(),
    );
    let n = 0;
    for (const a of rows) {
      const s = serviceState(
        { meterHours: a.meter_hours, lastServiceMeter: a.last_service_meter, lastServiceAt: a.last_service_at ?? a.purchased_at ?? a.created_at },
        { serviceIntervalHours: a.service_interval_hours, serviceIntervalDays: a.service_interval_days },
        now,
      );
      if (!s.due) continue;
      // Máy đang ở sự kiện: khóa từ hạn trả của dòng thuê (máy về mới làm được).
      const out = ctx.db.get<Row>(
        "SELECT MAX(CASE WHEN h.end_at > ? THEN h.end_at ELSE ? END) AS until FROM rental_lines l JOIN asset_holds h ON h.source_type = 'rental' AND h.source_id = l.id AND h.status = 'active' WHERE l.asset_id = ? AND l.status = 'out'",
        now,
        now,
        a.id,
      );
      const start = (out?.until as number | null) ?? now;
      const end = start + Math.max(1, a.service_duration_hours) * 3_600_000;
      const reason = s.hoursLeft !== null && s.hoursLeft <= 0 ? `đủ ${a.service_interval_hours} giờ máy` : `đủ ${a.service_interval_days} ngày`;
      const id = insertOrder(ctx, null, { assetId: a.id, kind: 'periodic', title: `Bảo dưỡng định kỳ (${reason})`, qty: 1, status: 'planned', startAt: start, endAt: end, auto: true });
      placeHold(ctx, a.id, 'maintenance', id, start, end, { qty: 1, bufferMs: 0, force: true });
      ctx.audit(null, 'maintenance.auto', 'maintenance', id, { assetId: a.id, reason });
      n++;
    }
    return n;
  };
  return ctx.db.inTransaction ? run() : ctx.db.tx(run);
}

/** Phiếu bảo dưỡng đang mở (chờ / đang làm) của tài sản, dùng chặn bàn giao. */
export function openServiceOrder(ctx: AppContext, assetId: string): Row | undefined {
  return ctx.db.get<Row>("SELECT * FROM maintenance_orders WHERE asset_id = ? AND status IN ('planned','in_progress') AND kind IN ('periodic','repair','inspection') AND start_at <= ? ORDER BY start_at LIMIT 1", assetId, ctx.now() + 60_000);
}
