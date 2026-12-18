// SPDX-License-Identifier: GPL-3.0-or-later
// Báo cáo: tổng quan, doanh thu, công suất và lợi nhuận từng tài sản (BR-22, BR-27), dòng tiền.
import { businessDate, depreciation, eventProfit, formatDate, formatDateTime, serviceState } from '@event/shared';
import type { Row } from '../db/database.ts';
import type { Actor, AppContext } from '../core/context.ts';

export interface Range {
  from: number;
  to: number;
}

function branchFilter(actor: Actor, branchId: string | undefined, col: string): { sql: string; params: any[] } {
  const b = actor.branchId ?? branchId;
  return b ? { sql: ` AND ${col} = ?`, params: [b] } : { sql: '', params: [] };
}

/** Doanh thu ghi nhận khi thu hồi hết thiết bị: tiền thuê + vận chuyển + nhân công + phụ phí − giảm giá của đơn đã nhận lại trong kỳ. */
function recognized(ctx: AppContext, actor: Actor, r: Range, branchId?: string) {
  const bf = branchFilter(actor, branchId, 'r.branch_id');
  return ctx.db.all<Row>(
    `SELECT r.id, r.code, r.actual_end_at, r.base_minor, r.transport_minor, r.labor_minor, r.discount_minor, r.branch_id,
       (SELECT COALESCE(SUM(amount_minor),0) FROM rental_charges WHERE rental_id = r.id AND voided_at IS NULL) AS charges
     FROM rentals r WHERE r.store_id = ? AND r.status IN ('returned','closed') AND r.actual_end_at >= ? AND r.actual_end_at < ?${bf.sql}`,
    ctx.storeId(),
    r.from,
    r.to,
    ...bf.params,
  );
}

export function revenueSummary(ctx: AppContext, actor: Actor, r: Range, branchId?: string) {
  const rows = recognized(ctx, actor, r, branchId);
  const base = rows.reduce((a, x) => a + x.base_minor, 0);
  const transport = rows.reduce((a, x) => a + x.transport_minor, 0);
  const labor = rows.reduce((a, x) => a + x.labor_minor, 0);
  const charges = rows.reduce((a, x) => a + x.charges, 0);
  const discount = rows.reduce((a, x) => a + x.discount_minor, 0);
  const bf = branchFilter(actor, branchId, 'r.branch_id');
  const pays = ctx.db.all<Row>(
    `SELECT p.kind, p.method, SUM(p.amount_minor) AS amount FROM rental_payments p JOIN rentals r ON r.id = p.rental_id
     WHERE p.store_id = ? AND p.created_at >= ? AND p.created_at < ?${bf.sql} GROUP BY p.kind, p.method`,
    ctx.storeId(),
    r.from,
    r.to,
    ...bf.params,
  );
  const bf2 = branchFilter(actor, branchId, 'a.branch_id');
  const maint = ctx.db.get<Row>(
    `SELECT COALESCE(SUM(m.cost_minor),0) AS c FROM maintenance_orders m JOIN assets a ON a.id = m.asset_id WHERE m.store_id = ? AND m.status = 'done' AND m.done_at >= ? AND m.done_at < ?${bf2.sql}`,
    ctx.storeId(),
    r.from,
    r.to,
    ...bf2.params,
  )!.c as number;
  // Chi phí đội kỹ thuật (giá vốn ca) và xe của các đơn ghi nhận trong kỳ (BR-35)
  let crewCost = 0;
  for (const x of rows) {
    crewCost += ctx.db.get<Row>(
      "SELECT COALESCE(SUM(labor_cost_minor + vehicle_cost_minor),0) AS c FROM event_jobs WHERE rental_id = ? AND status <> 'cancelled'",
      x.id,
    )!.c as number;
  }
  return {
    rentals: rows.length,
    baseMinor: base,
    chargesMinor: charges,
    discountMinor: discount,
    transportMinor: transport,
    laborMinor: labor,
    revenueMinor: base + transport + labor + charges - discount,
    maintenanceCostMinor: maint,
    crewCostMinor: crewCost,
    profitMinor: base + transport + labor + charges - discount - maint - crewCost,
    cashflow: pays.map((p) => ({ kind: p.kind as string, method: p.method as string, amountMinor: p.amount as number })),
  };
}

/** Doanh thu theo ngày nhận lại thiết bị. */
export function revenueByDay(ctx: AppContext, actor: Actor, r: Range, branchId?: string) {
  const tz = ctx.tz();
  const map = new Map<string, { day: string; rentals: number; revenueMinor: number; chargesMinor: number }>();
  for (const x of recognized(ctx, actor, r, branchId)) {
    const day = businessDate(x.actual_end_at, tz);
    const e = map.get(day) ?? { day, rentals: 0, revenueMinor: 0, chargesMinor: 0 };
    e.rentals += 1;
    e.revenueMinor += x.base_minor + x.transport_minor + x.labor_minor + x.charges - x.discount_minor;
    e.chargesMinor += x.charges;
    map.set(day, e);
  }
  return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/**
 * BR-22: công suất = đơn vị·giờ ở chỗ khách trong kỳ / (số lượng × giờ của kỳ);
 * doanh thu đơn chia cho từng dòng theo tiền thuê dòng (dòng đổi máy chia theo thời gian);
 * lợi nhuận = doanh thu − chi phí bảo dưỡng / sửa chữa − khấu hao trong kỳ (BR-27).
 */
export function assetReport(ctx: AppContext, actor: Actor, r: Range, branchId?: string) {
  const now = ctx.now();
  const periodMs = Math.max(1, Math.min(r.to, Math.max(now, r.from + 1)) - r.from);
  const bf = branchFilter(actor, branchId, 'a.branch_id');
  const assets = ctx.db.all<Row>(
    `SELECT a.id, a.code, a.serial, a.quantity, a.state, a.purchase_cost_minor, a.purchased_at, t.name AS type_name, t.tracking, t.unit, t.useful_life_months, b.name AS branch_name
     FROM assets a JOIN asset_types t ON t.id = a.type_id JOIN branches b ON b.id = a.branch_id WHERE a.store_id = ?${bf.sql} ORDER BY t.name, a.code`,
    ctx.storeId(),
    ...bf.params,
  );
  const out = new Map(
    assets.map((a) => [
      a.id as string,
      {
        assetId: a.id as string,
        code: a.code as string,
        serial: a.serial as string | null,
        typeName: a.type_name as string,
        tracking: a.tracking as string,
        unit: a.unit as string,
        quantity: a.quantity as number,
        branchName: a.branch_name as string,
        state: a.state as string,
        rentals: 0,
        rentedHours: 0,
        utilizationBp: 0,
        revenueMinor: 0,
        maintenanceCostMinor: 0,
        depreciationMinor: depreciation(a.purchase_cost_minor, a.purchased_at, a.useful_life_months, r.from, Math.min(r.to, Math.max(now, r.from))),
        profitMinor: 0,
      },
    ]),
  );
  // Đơn vị·giờ cho thuê thực tế (cắt theo kỳ): từ lịch giữ của dòng đã bàn giao (cả phần đã trả)
  const holds = ctx.db.all<Row>(
    `SELECT h.asset_id, h.qty, h.start_at, CASE WHEN h.status = 'active' AND h.open_ended = 1 THEN MAX(h.end_at, ?) WHEN h.status = 'active' THEN MIN(h.end_at, ?) ELSE h.end_at END AS end_at
     FROM asset_holds h JOIN rental_lines l ON h.source_type = 'rental' AND l.id = h.source_id
     WHERE h.store_id = ? AND l.handed_at IS NOT NULL AND (h.status = 'released' OR l.status = 'out') AND h.start_at < ?`,
    now,
    now,
    ctx.storeId(),
    r.to,
  );
  for (const h of holds) {
    const e = out.get(h.asset_id);
    if (!e) continue;
    const ms = Math.min(h.end_at, r.to) - Math.max(h.start_at, r.from);
    if (ms > 0) e.rentedHours += (ms * h.qty) / 3_600_000;
  }
  // Doanh thu ghi nhận, chia theo tiền thuê từng dòng (dòng gốc + dòng đổi máy chia theo thời gian)
  for (const x of recognized(ctx, actor, r, branchId)) {
    const total = x.base_minor + x.transport_minor + x.labor_minor + x.charges - x.discount_minor;
    const ls = ctx.db.all<Row>("SELECT id, asset_id, root_line_id, base_minor, handed_at, returned_at FROM rental_lines WHERE rental_id = ? AND status <> 'cancelled' AND handed_at IS NOT NULL ORDER BY seq", x.id);
    const roots = new Map<string, Row[]>();
    for (const l of ls) roots.set(l.root_line_id, [...(roots.get(l.root_line_id) ?? []), l]);
    const weights: { assetId: string; w: number }[] = [];
    for (const chain of roots.values()) {
      const chainBase = chain.reduce((s, l) => s + l.base_minor, 0);
      const dur = chain.reduce((s, l) => s + Math.max(1, (l.returned_at ?? x.actual_end_at) - l.handed_at), 0);
      for (const l of chain) weights.push({ assetId: l.asset_id, w: (chainBase * Math.max(1, (l.returned_at ?? x.actual_end_at) - l.handed_at)) / dur });
    }
    const sumW = weights.reduce((s, w) => s + w.w, 0) || 1;
    let left = total;
    weights.forEach((w, i) => {
      const part = i === weights.length - 1 ? left : Math.round((total * w.w) / sumW);
      left -= part;
      const e = out.get(w.assetId);
      if (e) e.revenueMinor += part;
    });
    for (const a of new Set(ls.map((l) => l.asset_id as string))) {
      const e = out.get(a);
      if (e) e.rentals += 1;
    }
  }
  const maint = ctx.db.all<Row>(
    "SELECT asset_id, SUM(cost_minor) AS c FROM maintenance_orders WHERE store_id = ? AND status = 'done' AND done_at >= ? AND done_at < ? GROUP BY asset_id",
    ctx.storeId(),
    r.from,
    r.to,
  );
  for (const m of maint) {
    const e = out.get(m.asset_id);
    if (e) e.maintenanceCostMinor = m.c;
  }
  return [...out.values()].map((e) => ({
    ...e,
    rentedHours: Math.round(e.rentedHours * 10) / 10,
    utilizationBp: Math.min(10000, Math.round((e.rentedHours * 3_600_000 * 10000) / (periodMs * Math.max(1, e.quantity)))),
    profitMinor: e.revenueMinor - e.maintenanceCostMinor - e.depreciationMinor,
  }));
}

export function debtReport(ctx: AppContext) {
  return ctx.db
    .all<Row>('SELECT id, code, name, phone, debt_balance_minor FROM customers WHERE store_id = ? AND debt_balance_minor <> 0 ORDER BY debt_balance_minor DESC', ctx.storeId())
    .map((c) => ({ id: c.id, code: c.code, name: c.name, phone: c.phone, debtBalanceMinor: c.debt_balance_minor }));
}

/** Màn tổng quan: việc cần làm hôm nay và cảnh báo. */
export function dashboard(ctx: AppContext, actor: Actor, todayFrom: number, todayTo: number) {
  const now = ctx.now();
  const sid = ctx.storeId();
  const bf = branchFilter(actor, undefined, 'r.branch_id');
  const rentalRows = (sql: string, ...p: any[]) =>
    ctx.db
      .all<Row>(
        `SELECT r.id, r.code, r.status, r.start_at, r.end_at, r.event_name, r.venue_name, r.event_start_at, r.event_end_at, r.site_address, r.delivery_mode, c.name AS customer_name, c.phone,
           (SELECT GROUP_CONCAT(x, ', ') FROM (SELECT a.code || CASE WHEN t.tracking = 'bulk' THEN ' ×' || (l.qty - l.qty_returned - l.qty_lost) ELSE '' END AS x
              FROM rental_lines l JOIN assets a ON a.id = l.asset_id JOIN asset_types t ON t.id = l.type_id WHERE l.rental_id = r.id AND l.status IN ('quote','reserved','out') ORDER BY l.seq)) AS items
         FROM rentals r JOIN customers c ON c.id = r.customer_id
         WHERE r.store_id = ?${bf.sql} AND ${sql} ORDER BY r.start_at LIMIT 50`,
        sid,
        ...bf.params,
        ...p,
      )
      .map((r) => ({
        id: r.id as string,
        code: r.code as string,
        status: r.status as string,
        startAt: r.start_at as number,
        endAt: r.end_at as number,
        eventName: r.event_name as string,
        venueName: r.venue_name as string | null,
        eventStartAt: r.event_start_at as number,
        eventEndAt: r.event_end_at as number,
        customerName: r.customer_name as string,
        phone: r.phone as string | null,
        items: (r.items as string | null) ?? '',
        siteAddress: r.delivery_mode === 'site' ? (r.site_address as string | null) : null,
      }));
  const pickups = rentalRows("r.status = 'reserved' AND r.start_at < ?", todayTo);
  const returns = rentalRows("r.status = 'active' AND r.end_at >= ? AND r.end_at < ?", now, todayTo);
  const overdue = rentalRows("r.status = 'active' AND r.end_at < ?", now);
  const toSettle = rentalRows("r.status = 'returned'");
  // Đơn sắp giao bị ảnh hưởng: máy serial đang ở chỗ khách / đang sửa / khóa an toàn, hoặc trùng phiếu bảo dưỡng tự khóa (BR-23, BR-24)
  const blocked = rentalRows(
    `r.status = 'reserved' AND r.start_at < ? AND EXISTS (SELECT 1 FROM rental_lines l JOIN assets x ON x.id = l.asset_id JOIN asset_types t ON t.id = x.type_id
       WHERE l.rental_id = r.id AND l.status = 'reserved' AND (x.state IN ('unsafe','retired') OR (t.tracking = 'serial' AND x.state IN ('on_rent','maintenance'))
         OR EXISTS (SELECT 1 FROM asset_holds h WHERE h.asset_id = x.id AND h.source_type = 'maintenance' AND h.status = 'active' AND h.start_at < r.end_at AND h.end_at > r.start_at)))`,
    now + 3 * 86_400_000,
  );
  const abf = branchFilter(actor, undefined, 'a.branch_id');
  const states = ctx.db.all<Row>(
    `SELECT a.state, COUNT(*) AS n FROM assets a JOIN asset_types t ON t.id = a.type_id WHERE a.store_id = ? AND t.tracking = 'serial'${abf.sql} GROUP BY a.state`,
    sid,
    ...abf.params,
  );
  const docs = ctx.db
    .all<Row>(
      `SELECT d.doc_type, d.expires_at, a.id AS asset_id, a.code FROM asset_documents d JOIN assets a ON a.id = d.asset_id
       WHERE a.store_id = ?${abf.sql} AND a.state <> 'retired' AND d.expires_at IS NOT NULL AND d.expires_at < ? ORDER BY d.expires_at LIMIT 50`,
      sid,
      ...abf.params,
      now + 30 * 86_400_000,
    )
    .map((d) => ({ assetId: d.asset_id as string, code: d.code as string, docType: d.doc_type as string, expiresAt: d.expires_at as number, expired: d.expires_at <= now }));
  const service = ctx.db
    .all<Row>(
      `SELECT a.id, a.code, a.meter_hours, a.last_service_meter, a.last_service_at, a.purchased_at, a.created_at, t.service_interval_hours, t.service_interval_days,
         (SELECT m.code FROM maintenance_orders m WHERE m.asset_id = a.id AND m.kind = 'periodic' AND m.status IN ('planned','in_progress') LIMIT 1) AS order_code
       FROM assets a JOIN asset_types t ON t.id = a.type_id
       WHERE a.store_id = ?${abf.sql} AND a.state <> 'retired' AND t.tracking = 'serial' AND (t.service_interval_hours IS NOT NULL OR t.service_interval_days IS NOT NULL)`,
      sid,
      ...abf.params,
    )
    .map((a) => ({
      assetId: a.id as string,
      code: a.code as string,
      meterHours: a.meter_hours as number,
      orderCode: a.order_code as string | null,
      ...serviceState(
        { meterHours: a.meter_hours, lastServiceMeter: a.last_service_meter, lastServiceAt: a.last_service_at ?? a.purchased_at ?? a.created_at },
        { serviceIntervalHours: a.service_interval_hours, serviceIntervalDays: a.service_interval_days },
        now,
      ),
    }))
    .filter((a) => a.due || a.soon)
    .slice(0, 50);
  const unsafe = ctx.db
    .all<Row>(`SELECT a.id, a.code, a.state_reason FROM assets a WHERE a.store_id = ?${abf.sql} AND a.state = 'unsafe' LIMIT 50`, sid, ...abf.params)
    .map((a) => ({ assetId: a.id as string, code: a.code as string, reason: a.state_reason as string | null }));
  const bulk = ctx.db
    .all<Row>(
      `SELECT a.id, a.code, a.quantity, t.name AS type_name, t.unit,
         (SELECT COALESCE(SUM(l.qty - l.qty_returned - l.qty_lost),0) FROM rental_lines l WHERE l.asset_id = a.id AND l.status = 'out') AS qty_out,
         (SELECT COALESCE(SUM(m.qty),0) FROM maintenance_orders m WHERE m.asset_id = a.id AND m.status = 'in_progress') AS qty_repair
       FROM assets a JOIN asset_types t ON t.id = a.type_id WHERE a.store_id = ?${abf.sql} AND t.tracking = 'bulk' AND a.state <> 'retired' ORDER BY t.name`,
      sid,
      ...abf.params,
    )
    .map((a) => ({ assetId: a.id as string, code: a.code as string, typeName: a.type_name as string, unit: a.unit as string, quantity: a.quantity as number, qtyOut: a.qty_out as number, qtyRepair: a.qty_repair as number }));
  // Lịch việc hôm nay + việc thiếu đội / xe trong 3 ngày tới; sự kiện sắp diễn ra (24 giờ) chưa nghiệm thu (BR-30, BR-33)
  const jbf = branchFilter(actor, undefined, 'r.branch_id');
  const jobRows = (sql: string, ...p: any[]) =>
    ctx.db
      .all<Row>(
        `SELECT j.id, j.kind, j.start_at, j.end_at, j.staff_count, j.crew_id, j.vehicle_id, r.id AS rental_id, r.code, r.event_name, r.venue_name, c.name AS crew_name, v.plate
         FROM event_jobs j JOIN rentals r ON r.id = j.rental_id LEFT JOIN crews c ON c.id = j.crew_id LEFT JOIN vehicles v ON v.id = j.vehicle_id
         WHERE j.store_id = ? AND j.status = 'planned'${jbf.sql} AND ${sql} ORDER BY j.start_at LIMIT 50`,
        sid,
        ...jbf.params,
        ...p,
      )
      .map((j) => ({
        id: j.id as string,
        kind: j.kind as string,
        startAt: j.start_at as number,
        endAt: j.end_at as number,
        staffCount: j.staff_count as number,
        rentalId: j.rental_id as string,
        code: j.code as string,
        eventName: j.event_name as string,
        venueName: j.venue_name as string | null,
        crewName: j.crew_name as string | null,
        vehiclePlate: j.plate as string | null,
      }));
  const jobsToday = jobRows('j.start_at < ? AND j.end_at > ?', todayTo, todayFrom);
  const jobsUnassigned = jobRows("j.start_at < ? AND j.end_at > ? AND (j.crew_id IS NULL OR (j.vehicle_id IS NULL AND j.kind <> 'operate'))", now + 3 * 86_400_000, now);
  const notAccepted = rentalRows("r.status IN ('reserved','active') AND r.accepted_at IS NULL AND r.event_start_at < ? AND r.event_end_at > ?", now + 86_400_000, now);
  // Đơn sắp diễn ra chưa có lịch giao lắp
  const noSetup = rentalRows(
    "r.status = 'reserved' AND r.delivery_mode = 'site' AND r.start_at < ? AND NOT EXISTS (SELECT 1 FROM event_jobs j WHERE j.rental_id = r.id AND j.kind = 'setup' AND j.status <> 'cancelled')",
    now + 3 * 86_400_000,
  );
  const today = actor.permissions.has('reports.view') ? revenueSummary(ctx, actor, { from: todayFrom, to: todayTo }) : null;
  const total = states.reduce((a, s) => a + (s.n as number), 0);
  const onRent = (states.find((s) => s.state === 'on_rent')?.n ?? 0) as number;
  const retired = (states.find((s) => s.state === 'retired')?.n ?? 0) as number;
  return {
    now,
    pickups,
    returns,
    overdue,
    toSettle,
    blocked,
    assetStates: Object.fromEntries(states.map((s) => [s.state, s.n])) as Record<string, number>,
    utilizationNowBp: total - retired > 0 ? Math.round((onRent * 10000) / (total - retired)) : 0,
    docs,
    service,
    unsafe,
    bulk,
    jobsToday,
    jobsUnassigned,
    notAccepted,
    noSetup,
    today,
  };
}

/** Chuyển dữ liệu báo cáo thành bảng (tiêu đề + dòng) để xuất Excel/CSV. */
export interface Sheet {
  title: string;
  columns: { key: string; header: string; type?: 'money' | 'qty' | 'date' | 'datetime' | 'text' | 'number' }[];
  rows: Record<string, unknown>[];
}

export function fmtCell(ctx: AppContext, v: unknown, type?: string): string | number | null {
  if (v === null || v === undefined) return null;
  if (type === 'qty') return (v as number) / 1000;
  if (type === 'date') return formatDate(v as number, ctx.tz());
  if (type === 'datetime') return formatDateTime(v as number, ctx.tz());
  return v as any;
}

/**
 * BR-35: lãi từng sự kiện (sự kiện kết thúc trong kỳ, không tính báo giá / đã hủy):
 * doanh thu = thuê + vận chuyển + nhân công + phụ phí − giảm giá;
 * chi phí = nhân công (giá vốn ca) + xe (mỗi lịch có xe) + bảo trì / sửa chữa gắn đơn.
 */
export function eventReport(ctx: AppContext, actor: Actor, r: Range, branchId?: string) {
  const bf = branchFilter(actor, branchId, 'r.branch_id');
  return ctx.db
    .all<Row>(
      `SELECT r.id, r.code, r.status, r.event_name, r.venue_name, r.event_start_at, r.event_end_at, c.name AS customer_name,
         r.base_minor, r.transport_minor, r.labor_minor, r.discount_minor,
         (SELECT COALESCE(SUM(amount_minor),0) FROM rental_charges WHERE rental_id = r.id AND voided_at IS NULL) AS charges,
         (SELECT COALESCE(SUM(labor_cost_minor),0) FROM event_jobs WHERE rental_id = r.id AND status <> 'cancelled') AS labor_cost,
         (SELECT COALESCE(SUM(vehicle_cost_minor),0) FROM event_jobs WHERE rental_id = r.id AND status <> 'cancelled') AS vehicle_cost,
         (SELECT COALESCE(SUM(cost_minor),0) FROM maintenance_orders WHERE rental_id = r.id AND status = 'done') AS repair_cost
       FROM rentals r JOIN customers c ON c.id = r.customer_id
       WHERE r.store_id = ? AND r.status NOT IN ('quote','cancelled') AND r.event_end_at >= ? AND r.event_end_at < ?${bf.sql}
       ORDER BY r.event_start_at`,
      ctx.storeId(),
      r.from,
      r.to,
      ...bf.params,
    )
    .map((x) => {
      const revenueMinor = x.base_minor + x.transport_minor + x.labor_minor + x.charges - x.discount_minor;
      const p = eventProfit(revenueMinor, { laborCostMinor: x.labor_cost, vehicleCostMinor: x.vehicle_cost, repairCostMinor: x.repair_cost });
      return {
        id: x.id as string,
        code: x.code as string,
        status: x.status as string,
        eventName: x.event_name as string,
        venueName: x.venue_name as string | null,
        customerName: x.customer_name as string,
        eventStartAt: x.event_start_at as number,
        eventEndAt: x.event_end_at as number,
        rentMinor: (x.base_minor - x.discount_minor) as number,
        transportMinor: x.transport_minor as number,
        laborMinor: x.labor_minor as number,
        chargesMinor: x.charges as number,
        laborCostMinor: x.labor_cost as number,
        vehicleCostMinor: x.vehicle_cost as number,
        repairCostMinor: x.repair_cost as number,
        ...p,
        marginBp: p.revenueMinor > 0 ? Math.round((p.profitMinor * 10000) / p.revenueMinor) : 0,
      };
    });
}
