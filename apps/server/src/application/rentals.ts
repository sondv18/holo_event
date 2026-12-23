// SPDX-License-Identifier: GPL-3.0-or-later
// Đơn thuê thiết bị nhiều dòng: báo giá → đặt (giữ lịch từng dòng) → bàn giao → (gia hạn / đổi thiết bị / sự cố /
// bảo trì tại chỗ / trả từng phần) → nhận lại hết → quyết toán. Mã quy tắc BR-xx: docs/02-dac-ta.md.
import {
  extraHours,
  fuelFee,
  lateFee,
  normalizeSearch,
  eventWindowProblem,
  formatMoney,
  reconcile,
  rentalMoney,
  rentalPrice,
  transportFee,
  type ChargeInput,
  type CollateralInput,
  type HandoverInput,
  type IncidentInput,
  type AcceptInput,
  type InspectionInput,
  type LineStatus,
  type PaymentKind,
  type RateCard,
  type RentalCreateInput,
  type RentalPatchInput,
  type RentalPaymentInput,
  type RentalStatus,
  type ReturnInput,
  type SettleInput,
  type SwapInput,
} from '@event/shared';
import type { z } from 'zod';
import type { Row } from '../db/database.ts';
import { permOrApproval, requireBranch, requirePerm, type Actor, type AppContext } from '../core/context.ts';
import { AppError, badRequest, conflict, forbidden, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { docProblems, getType, serviceProblem, writeOffQty } from './assets.ts';
import { findConflicts, moveHold, placeHold, releaseHold, setOpenEnded } from './holds.ts';
import { acceptRental as acceptRentalImpl, assertJobsFit, cancelJobsOfRental, jobsOfRental } from './events.ts';
import { autoRepair, ensureServiceOrders, openServiceOrder, recordOnsite } from './maintenance.ts';
import { addLedger, getCustomer } from './partners.ts';
import { getDiscountLimits } from './settings.ts';
import { requireOpenShift } from './shifts.ts';

type Approval = string | null;

// ---------------- tiện ích
function idem<T>(ctx: AppContext, scope: string, key: string | undefined, fn: () => T): T {
  if (!key) return ctx.db.tx(fn);
  return ctx.db.tx(() => {
    const prev = ctx.db.get<Row>('SELECT result_json FROM idempotency_keys WHERE key = ? AND scope = ?', key, scope);
    if (prev) return JSON.parse(prev.result_json) as T;
    const r = fn();
    ctx.db.run('INSERT INTO idempotency_keys(key, scope, result_json, created_at) VALUES (?,?,?,?)', key, scope, JSON.stringify(r ?? null), ctx.now());
    return r;
  });
}

function event(ctx: AppContext, actor: Actor | null, rentalId: string, kind: string, message: string, data?: unknown): void {
  ctx.db.run(
    'INSERT INTO rental_events(id, rental_id, kind, message, data_json, created_by, created_at) VALUES (?,?,?,?,?,?,?)',
    uuidv7(),
    rentalId,
    kind,
    message,
    data === undefined ? null : JSON.stringify(data),
    actor?.userId ?? null,
    ctx.now(),
  );
}

function loadRow(ctx: AppContext, actor: Actor | null, id: string): Row {
  const r = ctx.db.get<Row>('SELECT * FROM rentals WHERE id = ? AND store_id = ?', id, ctx.storeId());
  if (!r) throw notFound('Đơn sự kiện');
  if (actor) requireBranch(actor, r.branch_id);
  return r;
}

function requireStatus(r: Row, ...allowed: RentalStatus[]): void {
  if (!allowed.includes(r.status)) {
    throw conflict('BAD_STATUS', `Đơn ${r.code} đang ở trạng thái không cho phép thao tác này`, { status: r.status, allowed });
  }
}

const LINE_SELECT = `SELECT l.*, a.code AS asset_code, a.serial, a.state AS asset_state, a.meter_hours AS asset_meter, a.fuel_pct AS asset_fuel,
   t.name AS type_name, t.tracking, t.unit, t.accessories_json, t.capacity
 FROM rental_lines l JOIN assets a ON a.id = l.asset_id JOIN asset_types t ON t.id = l.type_id`;

function lineRows(ctx: AppContext, rentalId: string, ...statuses: LineStatus[]): Row[] {
  const st = statuses.length ? ` AND l.status IN (${statuses.map(() => '?').join(',')})` : '';
  return ctx.db.all<Row>(`${LINE_SELECT} WHERE l.rental_id = ?${st} ORDER BY l.seq`, rentalId, ...statuses);
}

function rateOf(l: Row): RateCard {
  return { rateHourMinor: l.rate_hour_minor as number | null, rateDayMinor: l.rate_day_minor as number, rateWeekMinor: l.rate_week_minor as number | null };
}

/** Số đơn vị của dòng còn ở chỗ khách. */
const remaining = (l: Row) => (l.qty as number) - (l.qty_returned as number) - (l.qty_lost as number);

function moneyOf(ctx: AppContext, r: Row) {
  const charges = ctx.db.all<Row>('SELECT amount_minor FROM rental_charges WHERE rental_id = ? AND voided_at IS NULL', r.id).map((c) => c.amount_minor as number);
  const pays = ctx.db.all<Row>('SELECT kind, amount_minor FROM rental_payments WHERE rental_id = ?', r.id).map((p) => ({ kind: p.kind as PaymentKind, amountMinor: p.amount_minor as number }));
  return rentalMoney(r.base_minor, r.discount_minor, charges, pays, r.transport_minor, r.labor_minor);
}

/** Thời lượng tính tiền thuê = giờ sự kiện diễn ra (BR-04, BR-29), không tính thời gian giao lắp / thu hồi. */
function billMs(r: Row): number {
  return (r.event_end_at as number) - (r.event_start_at as number);
}

/** Tổng tiền thuê các dòng (BR-04). */
function sumBase(ctx: AppContext, rentalId: string): number {
  return ctx.db.get<Row>("SELECT COALESCE(SUM(base_minor),0) AS s FROM rental_lines WHERE rental_id = ? AND status <> 'cancelled'", rentalId)!.s as number;
}

/** BR-16: giảm giá vượt hạn mức vai trò cần duyệt; luôn cần lý do. */
function checkDiscount(ctx: AppContext, actor: Actor, baseMinor: number, discountMinor: number, reason: string | null | undefined, approval: Approval): string | null {
  if (discountMinor <= 0) return null;
  if (discountMinor > baseMinor) throw badRequest('Giảm giá lớn hơn tiền thuê');
  if (!reason?.trim()) throw badRequest('Cần nhập lý do giảm giá');
  const lim = getDiscountLimits(ctx)[actor.role];
  const overBp = lim.orderBp !== null && discountMinor * 10000 > baseMinor * lim.orderBp;
  const overMax = lim.maxOrderMinor !== null && discountMinor > lim.maxOrderMinor;
  if (overBp || overMax) return permOrApproval(ctx, actor, 'rentals.discount', approval, 'Giảm giá vượt hạn mức, cần quản lý duyệt') ?? actor.userId;
  return actor.userId;
}

/** BR-26: phí vận chuyển theo cài đặt cửa hàng. */
function transportOf(ctx: AppContext, mode: string, km: number, trips: number): number {
  if (mode !== 'site') return 0;
  return transportFee(km, trips, ctx.getSetting<number>('transportBaseMinor', 300_000), ctx.getSetting<number>('transportPerKmMinor', 15_000));
}

function savePhotos(ctx: AppContext, actor: Actor, ownerType: string, ownerId: string, photos: string[]): string[] {
  const ids: string[] = [];
  for (const p of photos) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(p);
    if (!m) throw badRequest('Ảnh không hợp lệ');
    const bytes = Buffer.from(m[2]!, 'base64');
    if (bytes.length > 3 * 1024 * 1024) throw badRequest('Ảnh quá lớn (tối đa 3 MB)');
    const id = uuidv7();
    ctx.db.run(
      'INSERT INTO photos(id, store_id, owner_type, owner_id, mime, size, bytes, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      id,
      ctx.storeId(),
      ownerType,
      ownerId,
      m[1]!,
      bytes.length,
      bytes,
      actor.userId,
      ctx.now(),
    );
    ids.push(id);
  }
  return ids;
}

function addInspection(
  ctx: AppContext,
  actor: Actor,
  line: Row,
  kind: 'handover' | 'return',
  input: z.infer<typeof InspectionInput>,
  q: { qty: number; qtyDamaged?: number; qtyLost?: number; signedBy?: string | null; assetId?: string },
): string {
  const id = uuidv7();
  const serial = line.tracking === 'serial';
  ctx.db.run(
    `INSERT INTO rental_inspections(id, rental_id, line_id, asset_id, kind, at, qty, qty_damaged, qty_lost, meter_hours, fuel_pct, accessories_json, condition, note, signed_by, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    line.rental_id,
    line.id,
    q.assetId ?? line.asset_id,
    kind,
    ctx.now(),
    q.qty,
    q.qtyDamaged ?? 0,
    q.qtyLost ?? 0,
    serial ? input.meterHours : null,
    serial ? input.fuelPct : null,
    JSON.stringify(input.accessories ?? []),
    input.condition ?? null,
    input.note ?? null,
    input.signedBy ?? q.signedBy ?? null,
    actor.userId,
  );
  savePhotos(ctx, actor, 'inspection', id, input.photos ?? []);
  return id;
}

function addChargeRow(ctx: AppContext, actor: Actor, rentalId: string, kind: string, description: string, amount: number, auto: boolean, reason: string | null, lineId: string | null = null): string {
  const id = uuidv7();
  ctx.db.run(
    'INSERT INTO rental_charges(id, rental_id, line_id, kind, description, amount_minor, auto, reason, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    id,
    rentalId,
    lineId,
    kind,
    description,
    amount,
    auto,
    reason,
    actor.userId,
    ctx.now(),
  );
  return id;
}

function addPaymentRow(ctx: AppContext, actor: Actor, rentalId: string, kind: PaymentKind, method: string, amount: number, shiftId: string | null, note: string | null, key: string): string {
  const id = uuidv7();
  const docNo = ctx.nextDocNo(kind === 'deposit' || kind === 'payment' ? 'PT' : kind === 'deposit_refund' || kind === 'refund' ? 'PC' : 'CT');
  ctx.db.run(
    'INSERT INTO rental_payments(id, store_id, rental_id, doc_no, shift_id, kind, method, amount_minor, note, created_by, created_at, idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    ctx.storeId(),
    rentalId,
    docNo,
    shiftId,
    kind,
    method,
    amount,
    note,
    actor.userId,
    ctx.now(),
    key,
  );
  ctx.touchTxnTime(ctx.now());
  return id;
}

// ---------------- đọc
export function getRental(ctx: AppContext, actor: Actor | null, id: string) {
  const r = loadRow(ctx, actor, id);
  const c = getCustomer(ctx, r.customer_id);
  const branch = ctx.db.get<Row>('SELECT name, address, phone FROM branches WHERE id = ?', r.branch_id)!;
  const users = (uid: string | null) => (uid ? (ctx.db.get<Row>('SELECT full_name FROM users WHERE id = ?', uid)?.full_name ?? null) : null);
  const lines = lineRows(ctx, id).map((l) => ({
    id: l.id as string,
    seq: l.seq as number,
    rootLineId: l.root_line_id as string,
    status: l.status as LineStatus,
    assetId: l.asset_id as string,
    assetCode: l.asset_code as string,
    serial: l.serial as string | null,
    assetState: l.asset_state as string,
    assetMeterHours: l.asset_meter as number,
    assetFuelPct: l.asset_fuel as number,
    typeId: l.type_id as string,
    typeName: l.type_name as string,
    capacity: l.capacity as string | null,
    tracking: l.tracking as 'serial' | 'bulk',
    unit: l.unit as string,
    accessories: JSON.parse(l.accessories_json) as string[],
    qty: l.qty as number,
    qtyReturned: l.qty_returned as number,
    qtyLost: l.qty_lost as number,
    qtyDamaged: l.qty_damaged as number,
    qtyOut: l.status === 'out' ? remaining(l) : 0,
    rates: {
      ...rateOf(l),
      hoursPerDay: l.hours_per_day as number | null,
      extraHourFeeMinor: l.extra_hour_fee_minor as number,
      lateHourFeeMinor: l.late_hour_fee_minor as number | null,
      fuelFeePerPctMinor: l.fuel_fee_per_pct_minor as number,
      replacementCostMinor: l.replacement_cost_minor as number,
      depositUnitMinor: l.deposit_unit_minor as number,
    },
    baseMinor: l.base_minor as number,
    packageId: l.package_id as string | null,
    packageName: l.package_name as string | null,
    handedAt: l.handed_at as number | null,
    returnedAt: l.returned_at as number | null,
    startMeter: l.start_meter as number | null,
    endMeter: l.end_meter as number | null,
    startFuelPct: l.start_fuel_pct as number | null,
    endFuelPct: l.end_fuel_pct as number | null,
  }));
  const inspections = ctx.db
    .all<Row>('SELECT i.*, a.code AS asset_code, a.serial, t.name AS type_name, t.unit FROM rental_inspections i JOIN assets a ON a.id = i.asset_id JOIN asset_types t ON t.id = a.type_id WHERE i.rental_id = ? ORDER BY i.at, i.id', id)
    .map((i) => ({
      id: i.id as string,
      kind: i.kind as 'handover' | 'return',
      lineId: i.line_id as string,
      assetId: i.asset_id as string,
      assetCode: i.asset_code as string,
      serial: i.serial as string | null,
      typeName: i.type_name as string,
      unit: i.unit as string,
      at: i.at as number,
      qty: i.qty as number,
      qtyDamaged: i.qty_damaged as number,
      qtyLost: i.qty_lost as number,
      meterHours: i.meter_hours as number | null,
      fuelPct: i.fuel_pct as number | null,
      accessories: JSON.parse(i.accessories_json) as string[],
      condition: i.condition as string | null,
      note: i.note as string | null,
      signedBy: i.signed_by as string | null,
      createdBy: users(i.created_by),
      photoIds: ctx.db.all<Row>("SELECT id FROM photos WHERE owner_type = 'inspection' AND owner_id = ? ORDER BY created_at", i.id).map((p) => p.id as string),
    }));
  const charges = ctx.db.all<Row>('SELECT ch.*, u.full_name AS by_name FROM rental_charges ch JOIN users u ON u.id = ch.created_by WHERE ch.rental_id = ? ORDER BY ch.created_at, ch.id', id).map((ch) => ({
    id: ch.id as string,
    lineId: ch.line_id as string | null,
    kind: ch.kind as string,
    description: ch.description as string,
    amountMinor: ch.amount_minor as number,
    auto: !!ch.auto,
    reason: ch.reason as string | null,
    createdBy: ch.by_name as string,
    createdAt: ch.created_at as number,
    voidedAt: ch.voided_at as number | null,
    voidReason: ch.void_reason as string | null,
  }));
  const payments = ctx.db.all<Row>('SELECT p.*, u.full_name AS by_name FROM rental_payments p JOIN users u ON u.id = p.created_by WHERE p.rental_id = ? ORDER BY p.created_at, p.id', id).map((p) => ({
    id: p.id as string,
    docNo: p.doc_no as string,
    kind: p.kind as PaymentKind,
    method: p.method as string,
    amountMinor: p.amount_minor as number,
    note: p.note as string | null,
    createdBy: p.by_name as string,
    createdAt: p.created_at as number,
  }));
  const collaterals = ctx.db.all<Row>('SELECT * FROM rental_collaterals WHERE rental_id = ? ORDER BY received_at', id).map((x) => ({
    id: x.id as string,
    kind: x.kind as string,
    description: x.description as string,
    receivedAt: x.received_at as number,
    returnedAt: x.returned_at as number | null,
  }));
  const events = ctx.db.all<Row>('SELECT e.*, u.full_name AS by_name FROM rental_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.rental_id = ? ORDER BY e.created_at, e.id', id).map((e) => ({
    id: e.id as string,
    kind: e.kind as string,
    message: e.message as string,
    data: e.data_json ? JSON.parse(e.data_json) : null,
    createdBy: e.by_name as string | null,
    createdAt: e.created_at as number,
  }));
  const onsite = ctx.db
    .all<Row>("SELECT m.id, m.code, m.title, m.cost_minor, m.done_at, a.code AS asset_code FROM maintenance_orders m JOIN assets a ON a.id = m.asset_id WHERE m.rental_id = ? ORDER BY m.created_at", id)
    .map((m) => ({ id: m.id as string, code: m.code as string, title: m.title as string, costMinor: m.cost_minor as number, doneAt: m.done_at as number | null, assetCode: m.asset_code as string }));
  const now = ctx.now();
  return {
    id: r.id as string,
    code: r.code as string,
    status: r.status as RentalStatus,
    branchId: r.branch_id as string,
    branch: { name: branch.name as string, address: branch.address as string | null, phone: branch.phone as string | null },
    customer: c,
    startAt: r.start_at as number,
    endAt: r.end_at as number,
    actualStartAt: r.actual_start_at as number | null,
    actualEndAt: r.actual_end_at as number | null,
    overdue: r.status === 'active' && now > r.end_at,
    graceMinutes: r.grace_minutes as number,
    event: {
      name: r.event_name as string,
      venueName: r.venue_name as string | null,
      startAt: r.event_start_at as number,
      endAt: r.event_end_at as number,
      contactName: r.onsite_contact_name as string | null,
      contactPhone: r.onsite_contact_phone as string | null,
    },
    acceptance: r.accepted_at
      ? { at: r.accepted_at as number, signer: r.acceptance_signer as string | null, note: r.acceptance_note as string | null, by: users(r.accepted_by), late: (r.accepted_at as number) > (r.event_start_at as number) }
      : null,
    /** Bảng tính thời gian (số ngày / giờ tính tiền) theo giờ sự kiện */
    price: rentalPrice(billMs(r), { rateHourMinor: 1, rateDayMinor: 1_000_000, rateWeekMinor: null }),
    discountReason: r.discount_reason as string | null,
    depositRequiredMinor: r.deposit_required_minor as number,
    delivery: {
      mode: r.delivery_mode as 'pickup' | 'site',
      siteAddress: r.site_address as string | null,
      distanceKm: r.site_distance_km as number,
      trips: r.transport_trips as number,
      transportMinor: r.transport_minor as number,
    },
    money: moneyOf(ctx, r),
    jobs: jobsOfRental(ctx, id),
    /** BR-34: đối soát thiết bị sau thu hồi */
    reconcile: reconcile(lines),
    note: r.note as string | null,
    docsVerifiedAt: r.docs_verified_at as number | null,
    docsVerifiedBy: users(r.docs_verified_by),
    cancelReason: r.cancel_reason as string | null,
    closedAt: r.closed_at as number | null,
    createdBy: users(r.created_by),
    createdAt: r.created_at as number,
    lines,
    inspections,
    charges,
    payments,
    collaterals,
    onsite,
    events,
  };
}
export type RentalDto = ReturnType<typeof getRental>;

export interface RentalFilter {
  q?: string;
  status?: string;
  branchId?: string;
  assetId?: string;
  customerId?: string;
  from?: number;
  to?: number;
  /** 'overdue' */
  view?: string;
  limit?: number;
  offset?: number;
}

export function listRentals(ctx: AppContext, actor: Actor, f: RentalFilter) {
  const where = ['r.store_id = ?'];
  const params: any[] = [ctx.storeId()];
  const branch = actor.branchId ?? f.branchId;
  if (branch) {
    where.push('r.branch_id = ?');
    params.push(branch);
  }
  if (f.status) {
    const st = f.status.split(',').filter(Boolean);
    where.push(`r.status IN (${st.map(() => '?').join(',')})`);
    params.push(...st);
  }
  if (f.assetId) {
    where.push('r.id IN (SELECT rental_id FROM rental_lines WHERE asset_id = ?)');
    params.push(f.assetId);
  }
  if (f.customerId) {
    where.push('r.customer_id = ?');
    params.push(f.customerId);
  }
  if (f.from !== undefined && f.to !== undefined) {
    where.push('r.start_at < ? AND COALESCE(r.actual_end_at, r.end_at) >= ?');
    params.push(f.to, f.from);
  }
  const now = ctx.now();
  if (f.view === 'overdue') {
    where.push("r.status = 'active' AND r.end_at < ?");
    params.push(now);
  }
  if (f.q?.trim()) {
    const s = `%${normalizeSearch(f.q)}%`;
    where.push(
      "(r.code LIKE ? OR c.search_text LIKE ? OR r.site_address LIKE ? OR r.event_name LIKE ? OR r.venue_name LIKE ? OR r.id IN (SELECT l.rental_id FROM rental_lines l JOIN assets a ON a.id = l.asset_id WHERE a.search_text LIKE ?))",
    );
    params.push(`%${f.q.trim().toUpperCase()}%`, s, `%${f.q.trim()}%`, `%${f.q.trim()}%`, `%${f.q.trim()}%`, s);
  }
  const from = `FROM rentals r JOIN customers c ON c.id = r.customer_id JOIN branches b ON b.id = r.branch_id WHERE ${where.join(' AND ')}`;
  const total = ctx.db.get<Row>(`SELECT COUNT(*) AS n ${from}`, ...params)!.n as number;
  const rows = ctx.db.all<Row>(
    `SELECT r.*, c.name AS customer_name, c.phone AS customer_phone, b.name AS branch_name,
       (SELECT GROUP_CONCAT(x, ', ') FROM (SELECT a.code || CASE WHEN t.tracking = 'bulk' THEN ' ×' || l.qty ELSE '' END AS x FROM rental_lines l JOIN assets a ON a.id = l.asset_id
          JOIN asset_types t ON t.id = l.type_id WHERE l.rental_id = r.id AND l.status NOT IN ('cancelled','swapped') ORDER BY l.seq)) AS items,
       (SELECT COALESCE(SUM(amount_minor),0) FROM rental_charges WHERE rental_id = r.id AND voided_at IS NULL) AS charges_minor,
       (SELECT COALESCE(SUM(CASE kind WHEN 'payment' THEN amount_minor WHEN 'deposit_apply' THEN amount_minor WHEN 'to_debt' THEN amount_minor WHEN 'refund' THEN -amount_minor ELSE 0 END),0) FROM rental_payments WHERE rental_id = r.id) AS paid_minor,
       (SELECT COALESCE(SUM(CASE kind WHEN 'deposit' THEN amount_minor WHEN 'deposit_refund' THEN -amount_minor WHEN 'deposit_apply' THEN -amount_minor ELSE 0 END),0) FROM rental_payments WHERE rental_id = r.id) AS deposit_held
     ${from} ORDER BY CASE r.status WHEN 'active' THEN 0 WHEN 'reserved' THEN 1 WHEN 'returned' THEN 2 WHEN 'quote' THEN 3 ELSE 4 END, r.start_at DESC LIMIT ? OFFSET ?`,
    ...params,
    Math.min(f.limit ?? 100, 5000),
    f.offset ?? 0,
  );
  return {
    total,
    items: rows.map((r) => {
      const totalMinor = r.base_minor + r.transport_minor + r.labor_minor + r.charges_minor - r.discount_minor;
      return {
        id: r.id as string,
        code: r.code as string,
        status: r.status as RentalStatus,
        branchName: r.branch_name as string,
        customerId: r.customer_id as string,
        customerName: r.customer_name as string,
        customerPhone: r.customer_phone as string | null,
        items: (r.items as string | null) ?? '',
        siteAddress: r.site_address as string | null,
        eventName: r.event_name as string,
        venueName: r.venue_name as string | null,
        eventStartAt: r.event_start_at as number,
        eventEndAt: r.event_end_at as number,
        accepted: !!r.accepted_at,
        startAt: r.start_at as number,
        endAt: r.end_at as number,
        actualStartAt: r.actual_start_at as number | null,
        actualEndAt: r.actual_end_at as number | null,
        overdue: r.status === 'active' && now > r.end_at,
        totalMinor,
        paidMinor: r.paid_minor as number,
        balanceMinor: totalMinor - r.paid_minor,
        depositHeldMinor: r.deposit_held as number,
        createdAt: r.created_at as number,
      };
    }),
  };
}

// ---------------- dòng thiết bị
interface LinePlan {
  asset: Row;
  type: ReturnType<typeof getType>;
  qty: number;
  packageId: string | null;
  packageName: string | null;
}

/** Kiểm tra danh sách thiết bị: cùng chi nhánh, đang khai thác, serial số lượng 1, đủ tồn (BR-01, BR-19). */
function planLines(ctx: AppContext, actor: Actor, lines: { assetId: string; qty: number; packageId?: string | null }[]): { branchId: string; plans: LinePlan[] } {
  const merged = new Map<string, number>();
  const pkgOf = new Map<string, string | null>();
  for (const l of lines) {
    merged.set(l.assetId, (merged.get(l.assetId) ?? 0) + l.qty);
    if (!pkgOf.has(l.assetId) || !pkgOf.get(l.assetId)) pkgOf.set(l.assetId, l.packageId ?? null);
  }
  let branchId: string | null = null;
  const plans: LinePlan[] = [];
  for (const [assetId, qty] of merged) {
    const a = ctx.db.get<Row>('SELECT * FROM assets WHERE id = ? AND store_id = ?', assetId, ctx.storeId());
    if (!a) throw notFound('Thiết bị');
    requireBranch(actor, a.branch_id);
    if (branchId && branchId !== a.branch_id) throw badRequest('Các thiết bị trong một đơn phải cùng chi nhánh');
    branchId = a.branch_id;
    if (a.state === 'retired') throw conflict('ASSET_RETIRED', `Thiết bị ${a.code} đã ngừng khai thác`);
    if (a.state === 'unsafe') throw conflict('ASSET_UNSAFE', `Thiết bị ${a.code} đang khóa vì không đạt an toàn`);
    const t = getType(ctx, a.type_id);
    if (!t.active) throw conflict('TYPE_INACTIVE', `Loại ${t.name} đang ngừng cho thuê`);
    if (t.tracking === 'serial' && qty !== 1) throw badRequest(`Thiết bị ${a.code} theo serial chỉ thuê số lượng 1`);
    if (qty > a.quantity) throw badRequest(`Thiết bị ${a.code} chỉ có ${a.quantity} ${t.unit}`);
    const pid = pkgOf.get(assetId) ?? null;
    const pkg = pid ? ctx.db.get<Row>('SELECT id, name FROM equipment_packages WHERE id = ? AND store_id = ?', pid, ctx.storeId()) : undefined;
    plans.push({ asset: a, type: t, qty, packageId: (pkg?.id as string | undefined) ?? null, packageName: (pkg?.name as string | undefined) ?? null });
  }
  return { branchId: branchId!, plans };
}

function linePrice(plan: { qty: number }, rate: RateCard, durationMs: number): number {
  return plan.qty * rentalPrice(durationMs, rate).totalMinor;
}

/** Ghi các dòng (giá chốt theo loại, BR-04); giữ lịch nếu đặt (BR-02). Trả tổng tiền thuê và cọc gợi ý. */
function insertLines(ctx: AppContext, rentalId: string, plans: LinePlan[], status: 'quote' | 'reserved', startAt: number, endAt: number, billDuration: number, seq0 = 1) {
  let base = 0;
  let deposit = 0;
  plans.forEach((p, i) => {
    const id = uuidv7();
    const price = linePrice(p, p.type, billDuration);
    base += price;
    deposit += p.qty * p.type.depositMinor;
    ctx.db.run(
      `INSERT INTO rental_lines(id, rental_id, asset_id, type_id, root_line_id, seq, status, qty, rate_hour_minor, rate_day_minor, rate_week_minor, hours_per_day, extra_hour_fee_minor,
         late_hour_fee_minor, fuel_fee_per_pct_minor, replacement_cost_minor, deposit_unit_minor, base_minor, package_id, package_name) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      rentalId,
      p.asset.id,
      p.type.id,
      id,
      seq0 + i,
      status,
      p.qty,
      p.type.rateHourMinor,
      p.type.rateDayMinor,
      p.type.rateWeekMinor,
      p.type.hoursPerDay,
      p.type.extraHourFeeMinor,
      p.type.lateHourFeeMinor,
      p.type.fuelFeePerPctMinor,
      p.type.replacementCostMinor,
      p.type.depositMinor,
      price,
      p.packageId,
      p.packageName,
    );
    if (status === 'reserved') placeHold(ctx, p.asset.id, 'rental', id, startAt, endAt, { qty: p.qty });
  });
  return { base, deposit };
}

/**
 * BR-23: đặt máy theo serial mà kỳ bảo dưỡng định kỳ (theo ngày) rơi vào thời gian thuê, hoặc máy đã đến hạn,
 * cần quyền bỏ qua điều kiện hoặc PIN quản lý. Trả người duyệt (null = không cần).
 */
function checkServiceWindow(ctx: AppContext, actor: Actor, assetIds: string[], endAt: number, approval: Approval): string | null {
  const problems = assetIds.map((id) => serviceProblem(ctx, id, endAt)).filter((x): x is string => !!x);
  if (!problems.length) return null;
  return permOrApproval(ctx, actor, 'rentals.waive', approval, `Bảo dưỡng định kỳ: ${problems.join('; ')}`) ?? actor.userId;
}

function serialIds(plans: LinePlan[]): string[] {
  return plans.filter((p) => p.type.tracking === 'serial').map((p) => p.asset.id as string);
}

// ---------------- tạo / sửa / hủy
export function createRental(ctx: AppContext, actor: Actor, input: RentalCreateInput, approval: Approval) {
  return idem(ctx, 'rental.create', input.clientKey, () => {
    const prev = ctx.db.get<Row>('SELECT id, code FROM rentals WHERE client_key = ?', input.clientKey);
    if (prev) return { id: prev.id as string, code: prev.code as string };
    const wp = eventWindowProblem(input);
    if (wp) throw badRequest(wp);
    const { branchId, plans } = planLines(ctx, actor, input.lines);
    const c = getCustomer(ctx, input.customerId);
    if (!c.active) throw conflict('CUSTOMER_INACTIVE', 'Khách hàng đã ngừng giao dịch');
    let waivedBy: string | null = null;
    if (c.blacklisted) waivedBy = permOrApproval(ctx, actor, 'rentals.waive', approval, `Khách trong danh sách hạn chế: ${c.blacklistReason ?? ''}`.trim()) ?? actor.userId;
    const status: RentalStatus = input.quoteOnly ? 'quote' : 'reserved';
    let serviceBy: string | null = null;
    if (status === 'reserved') serviceBy = checkServiceWindow(ctx, actor, serialIds(plans), input.endAt, waivedBy ? null : approval);
    const id = uuidv7();
    const code = ctx.nextDocNo('HD');
    const now = ctx.now();
    const transport = transportOf(ctx, input.deliveryMode, input.siteDistanceKm, input.transportTrips);
    ctx.db.run(
      `INSERT INTO rentals(id, store_id, branch_id, code, status, customer_id, start_at, end_at, event_name, venue_name, event_start_at, event_end_at,
         onsite_contact_name, onsite_contact_phone, grace_minutes, base_minor, discount_minor, deposit_required_minor,
         delivery_mode, site_address, site_distance_km, transport_trips, transport_minor, note, client_key, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,0,?,?,?,?,?,?,?,?,?,?)`,
      id,
      ctx.storeId(),
      branchId,
      code,
      status,
      c.id,
      input.startAt,
      input.endAt,
      input.eventName,
      input.venueName ?? null,
      input.eventStartAt,
      input.eventEndAt,
      input.onsiteContactName ?? null,
      input.onsiteContactPhone ?? null,
      ctx.getSetting<number>('graceMinutes', 60),
      input.deliveryMode,
      input.siteAddress ?? null,
      input.deliveryMode === 'site' ? input.siteDistanceKm : 0,
      input.deliveryMode === 'site' ? input.transportTrips : 0,
      transport,
      input.note ?? null,
      input.clientKey,
      actor.userId,
      now,
      now,
    );
    // BR-03: báo giá không giữ lịch; đặt thì giữ lịch từng dòng, thiếu thì từ chối cả đơn (BR-02).
    const { base, deposit } = insertLines(ctx, id, plans, status, input.startAt, input.endAt, input.eventEndAt - input.eventStartAt);
    const discountBy = checkDiscount(ctx, actor, base, input.discountMinor, input.discountReason, waivedBy || serviceBy ? null : approval);
    ctx.db.run(
      'UPDATE rentals SET base_minor = ?, discount_minor = ?, discount_reason = ?, discount_by = ?, deposit_required_minor = ? WHERE id = ?',
      base,
      input.discountMinor,
      input.discountMinor > 0 ? (input.discountReason ?? null) : null,
      discountBy,
      input.depositRequiredMinor ?? deposit,
      id,
    );
    event(ctx, actor, id, 'create', status === 'quote' ? 'Tạo báo giá sự kiện' : 'Tạo đơn sự kiện, giữ thiết bị', { baseMinor: base, transportMinor: transport, discountMinor: input.discountMinor });
    if (waivedBy) event(ctx, actor, id, 'waive', 'Duyệt cho khách trong danh sách hạn chế', { approvedBy: waivedBy });
    if (serviceBy) event(ctx, actor, id, 'waive', 'Duyệt cho thuê qua kỳ bảo dưỡng định kỳ', { approvedBy: serviceBy });
    ctx.audit(actor, 'rental.create', 'rental', id, { code, status, discountMinor: input.discountMinor, discountReason: input.discountReason ?? null }, discountBy !== actor.userId ? discountBy : null);
    ctx.outbox('rental', id, 'rental.created', { rentalId: id, code });
    return { id, code };
  });
}

/** Báo giá → đặt: giữ lịch từng dòng (BR-02, BR-03). */
export function confirmRental(ctx: AppContext, actor: Actor, id: string, approval: Approval = null) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'quote');
    if (r.end_at <= ctx.now()) throw badRequest('Báo giá đã quá thời gian, hãy đổi giờ sự kiện');
    const lines = lineRows(ctx, id, 'quote');
    for (const l of lines) {
      const a = ctx.db.get<Row>('SELECT state, code FROM assets WHERE id = ?', l.asset_id)!;
      if (a.state === 'unsafe' || a.state === 'retired') throw conflict('ASSET_UNSAFE', `Thiết bị ${a.code} đang khóa / ngừng khai thác`);
    }
    const by = checkServiceWindow(ctx, actor, lines.filter((l) => l.tracking === 'serial').map((l) => l.asset_id), r.end_at, approval);
    for (const l of lines) placeHold(ctx, l.asset_id, 'rental', l.id, r.start_at, r.end_at, { qty: l.qty });
    ctx.db.run("UPDATE rental_lines SET status = 'reserved' WHERE rental_id = ? AND status = 'quote'", id);
    ctx.db.run("UPDATE rentals SET status = 'reserved', updated_at = ? WHERE id = ?", ctx.now(), id);
    event(ctx, actor, id, 'confirm', 'Xác nhận đặt, giữ lịch thiết bị', by ? { approvedBy: by } : undefined);
    ctx.audit(actor, 'rental.confirm', 'rental', id, undefined, by !== actor.userId ? by : null);
  });
  return getRental(ctx, actor, id);
}

/** Sửa đơn chưa bàn giao (giờ, danh sách thiết bị, giao nhận, cọc, giảm giá). Ghi lý do + người + thời điểm (BR-16). */
export function updateRental(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof RentalPatchInput>, approval: Approval) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'quote', 'reserved', 'active');
    const changed: Record<string, [unknown, unknown]> = {};
    const now = ctx.now();
    if (r.status === 'active' && (input.startAt !== undefined || input.endAt !== undefined || input.lines !== undefined)) {
      throw conflict('BAD_STATUS', 'Đơn đang thuê: dùng Gia hạn hoặc Đổi thiết bị');
    }
    if (r.status === 'active' && (input.eventStartAt !== undefined || input.eventEndAt !== undefined)) {
      throw conflict('BAD_STATUS', 'Sự kiện đang diễn ra: dùng Kéo dài sự kiện');
    }
    const startAt = input.startAt ?? r.start_at;
    const endAt = input.endAt ?? r.end_at;
    const eventStartAt = input.eventStartAt ?? r.event_start_at;
    const eventEndAt = input.eventEndAt ?? r.event_end_at;
    const win = { startAt, endAt, eventStartAt, eventEndAt };
    if (endAt <= startAt) throw badRequest('Hạn thu hồi phải sau giờ giao lắp');
    const wp = eventWindowProblem(win);
    if (wp) throw badRequest(wp);
    const timeChanged = startAt !== r.start_at || endAt !== r.end_at;
    const billChanged = eventStartAt !== r.event_start_at || eventEndAt !== r.event_end_at;
    if (startAt !== r.start_at) changed.startAt = [r.start_at, startAt];
    if (endAt !== r.end_at) changed.endAt = [r.end_at, endAt];
    if (eventStartAt !== r.event_start_at) changed.eventStartAt = [r.event_start_at, eventStartAt];
    if (eventEndAt !== r.event_end_at) changed.eventEndAt = [r.event_end_at, eventEndAt];
    if (timeChanged || billChanged) assertJobsFit(ctx, win, id);
    let serviceBy: string | null = null;
    if (input.lines) {
      // Thay toàn bộ dòng: hủy giữ lịch cũ, ghi dòng mới (giá chốt theo bảng giá hiện tại).
      const old = lineRows(ctx, id, 'quote', 'reserved');
      for (const l of old) releaseHold(ctx, 'rental', l.id);
      ctx.db.run("UPDATE rental_lines SET status = 'cancelled', base_minor = 0 WHERE rental_id = ? AND status IN ('quote','reserved')", id);
      const { branchId, plans } = planLines(ctx, actor, input.lines);
      if (branchId !== r.branch_id) throw badRequest('Không đổi sang thiết bị chi nhánh khác');
      if (r.status === 'reserved') serviceBy = checkServiceWindow(ctx, actor, serialIds(plans), endAt, approval);
      const maxSeq = ctx.db.get<Row>('SELECT MAX(seq) AS m FROM rental_lines WHERE rental_id = ?', id)!.m as number;
      insertLines(ctx, id, plans, r.status === 'quote' ? 'quote' : 'reserved', startAt, endAt, eventEndAt - eventStartAt, maxSeq + 1);
      changed.lines = [old.map((l) => `${l.asset_code}×${l.qty}`), plans.map((p) => `${p.asset.code}×${p.qty}`)];
    } else if ((timeChanged || billChanged) && r.status !== 'active') {
      const lines = lineRows(ctx, id, 'quote', 'reserved');
      if (r.status === 'reserved' && timeChanged) {
        for (const l of lines) moveHold(ctx, 'rental', l.id, startAt, endAt);
        serviceBy = checkServiceWindow(ctx, actor, lines.filter((l) => l.tracking === 'serial').map((l) => l.asset_id), endAt, approval);
      }
      for (const l of lines) ctx.db.run('UPDATE rental_lines SET base_minor = ? WHERE id = ?', linePrice(l as any, rateOf(l), eventEndAt - eventStartAt), l.id);
    }
    for (const k of ['eventName', 'venueName', 'onsiteContactName', 'onsiteContactPhone'] as const) {
      const col = { eventName: 'event_name', venueName: 'venue_name', onsiteContactName: 'onsite_contact_name', onsiteContactPhone: 'onsite_contact_phone' }[k];
      if (input[k] !== undefined && (input[k] ?? null) !== r[col] && r.status !== 'quote') changed[k] = [r[col], input[k] ?? null];
    }
    const base = sumBase(ctx, id);
    let discount = r.discount_minor as number;
    let discountReason = r.discount_reason as string | null;
    let discountBy = r.discount_by as string | null;
    if (input.discountMinor !== undefined && input.discountMinor !== r.discount_minor) {
      discountBy = checkDiscount(ctx, actor, base, input.discountMinor, input.discountReason, serviceBy ? null : approval);
      changed.discount = [r.discount_minor, input.discountMinor];
      discount = input.discountMinor;
      discountReason = input.discountMinor > 0 ? (input.discountReason ?? null) : null;
    } else if (discount > base) {
      throw badRequest('Giảm giá lớn hơn tiền thuê');
    }
    if (input.depositRequiredMinor !== undefined && input.depositRequiredMinor !== r.deposit_required_minor) changed.deposit = [r.deposit_required_minor, input.depositRequiredMinor];
    const mode = input.deliveryMode ?? r.delivery_mode;
    const km = mode === 'site' ? (input.siteDistanceKm ?? r.site_distance_km) : 0;
    const trips = mode === 'site' ? (input.transportTrips ?? (r.delivery_mode === 'site' ? r.transport_trips : 2)) : 0;
    const transport = r.status === 'active' ? r.transport_minor : transportOf(ctx, mode, km, trips);
    if (transport !== r.transport_minor) changed.transport = [r.transport_minor, transport];
    if (Object.keys(changed).length && r.status !== 'quote' && !input.reason?.trim()) throw badRequest('Cần nhập lý do sửa đơn');
    ctx.db.run(
      `UPDATE rentals SET event_start_at = ?, event_end_at = ?, event_name = ?, venue_name = ?, onsite_contact_name = ?, onsite_contact_phone = ?, start_at = ?, end_at = ?, base_minor = ?, discount_minor = ?, discount_reason = ?, discount_by = ?, deposit_required_minor = ?,
         delivery_mode = ?, site_address = ?, site_distance_km = ?, transport_trips = ?, transport_minor = ?, note = ?, updated_at = ? WHERE id = ?`,
      eventStartAt,
      eventEndAt,
      input.eventName ?? r.event_name,
      input.venueName !== undefined ? input.venueName : r.venue_name,
      input.onsiteContactName !== undefined ? input.onsiteContactName : r.onsite_contact_name,
      input.onsiteContactPhone !== undefined ? input.onsiteContactPhone : r.onsite_contact_phone,
      startAt,
      endAt,
      base,
      discount,
      discountReason,
      discountBy,
      input.depositRequiredMinor ?? r.deposit_required_minor,
      mode,
      input.siteAddress !== undefined ? input.siteAddress : r.site_address,
      km,
      trips,
      transport,
      input.note !== undefined ? input.note : r.note,
      now,
      id,
    );
    if (Object.keys(changed).length) {
      event(ctx, actor, id, 'update', `Sửa đơn: ${input.reason ?? ''}`.trim(), changed);
      ctx.audit(actor, 'rental.update', 'rental', id, { changed, reason: input.reason ?? null }, discountBy && discountBy !== actor.userId ? discountBy : null);
    }
  });
  return getRental(ctx, actor, id);
}

/** Hủy đơn chưa bàn giao. Bắt buộc lý do; đã thu cọc thì phải hoàn cọc trước (BR-16). */
export function cancelRental(ctx: AppContext, actor: Actor, id: string, reason: string, approval: Approval) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'quote', 'reserved');
    const approver = r.status === 'reserved' ? permOrApproval(ctx, actor, 'rentals.cancel', approval, 'Hủy đơn đã đặt cần quản lý duyệt') : null;
    const m = moneyOf(ctx, r);
    if (m.depositHeldMinor > 0 || m.paidMinor !== 0) throw conflict('MONEY_HELD', 'Đơn còn tiền cọc / tiền đã thu, hãy hoàn trước khi hủy');
    if (ctx.db.get('SELECT 1 FROM rental_collaterals WHERE rental_id = ? AND returned_at IS NULL', id)) throw conflict('COLLATERAL_HELD', 'Còn giấy tờ giữ của khách chưa trả');
    for (const l of lineRows(ctx, id, 'quote', 'reserved')) releaseHold(ctx, 'rental', l.id);
    ctx.db.run("UPDATE rental_lines SET status = 'cancelled' WHERE rental_id = ? AND status IN ('quote','reserved')", id);
    cancelJobsOfRental(ctx, id, `Hủy đơn: ${reason}`);
    ctx.db.run("UPDATE rentals SET status = 'cancelled', cancel_reason = ?, cancelled_at = ?, cancelled_by = ?, updated_at = ? WHERE id = ?", reason, ctx.now(), actor.userId, ctx.now(), id);
    event(ctx, actor, id, 'cancel', `Hủy đơn: ${reason}`);
    ctx.audit(actor, 'rental.cancel', 'rental', id, { reason }, approver);
    ctx.outbox('rental', id, 'rental.cancelled', { rentalId: id });
  });
  return getRental(ctx, actor, id);
}

// ---------------- bàn giao
/**
 * Kiểm tra điều kiện bàn giao (BR-08). `blocking` không bỏ qua được (máy đang ở đơn khác, đang sửa,
 * không đạt an toàn, ngừng khai thác); `problems` cần quyền / PIN quản lý.
 */
export function handoverChecks(ctx: AppContext, actor: Actor, id: string) {
  const r = loadRow(ctx, actor, id);
  const problems: string[] = [];
  const blocking: string[] = [];
  const now = ctx.now();
  for (const l of lineRows(ctx, id, 'reserved')) {
    const a = ctx.db.get<Row>('SELECT * FROM assets WHERE id = ?', l.asset_id)!;
    if (a.state === 'retired') blocking.push(`${a.code}: đã ngừng khai thác`);
    else if (a.state === 'unsafe') blocking.push(`${a.code}: không đạt an toàn${a.state_reason ? ` (${a.state_reason})` : ''}`);
    else if (l.tracking === 'serial' && a.state === 'on_rent') blocking.push(`${a.code}: đang cho thuê ở đơn khác`);
    else if (l.tracking === 'serial' && a.state === 'maintenance') blocking.push(`${a.code}: đang bảo dưỡng / sửa chữa`);
    if (l.tracking === 'bulk' && l.qty > a.quantity) blocking.push(`${a.code}: tồn chỉ còn ${a.quantity} ${l.unit}`);
    if (l.tracking === 'serial') {
      const so = openServiceOrder(ctx, a.id);
      if (so) problems.push(`${a.code}: có phiếu ${so.code} (${so.title}) chưa xong`);
      else {
        const sp = serviceProblem(ctx, a.id, Math.max(r.end_at, now));
        if (sp) problems.push(sp);
      }
    }
    problems.push(...docProblems(ctx, a.id, Math.max(r.end_at, now)));
  }
  const c = getCustomer(ctx, r.customer_id);
  if (c.blacklisted) problems.push('Khách trong danh sách hạn chế');
  if (!c.idNo && !c.taxCode) problems.push('Khách chưa có số CCCD / mã số thuế');
  const m = moneyOf(ctx, r);
  if (m.depositHeldMinor < r.deposit_required_minor) problems.push(`Chưa thu đủ cọc (còn thiếu ${formatMoney(r.deposit_required_minor - m.depositHeldMinor)})`);
  return { problems, blocking, depositShortMinor: Math.max(0, r.deposit_required_minor - m.depositHeldMinor) };
}

export function handover(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof HandoverInput>, approval: Approval) {
  idem(ctx, 'rental.handover', input.clientKey, () => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'reserved');
    if (!input.docsVerified) throw badRequest('Cần xác minh giấy tờ của khách trước khi bàn giao');
    const now = ctx.now();
    const { problems, blocking } = handoverChecks(ctx, actor, id);
    if (blocking.length) throw conflict('ASSET_NOT_READY', blocking.join('; '));
    let approver: string | null = null;
    if (problems.length) approver = permOrApproval(ctx, actor, 'rentals.waive', approval, `Chưa đủ điều kiện bàn giao: ${problems.join('; ')}`) ?? actor.userId;
    const lines = lineRows(ctx, id, 'reserved');
    const byLine = new Map(input.lines.map((x) => [x.lineId, x]));
    for (const l of lines) if (!byLine.has(l.id)) throw badRequest(`Thiếu biên bản giao cho ${l.asset_code}`);
    if (now >= r.event_end_at) throw conflict('PAST_END', 'Sự kiện đã kết thúc, hãy sửa giờ trước khi giao lắp');
    // Giao lắp sớm: dời giờ khóa về hiện tại nếu lịch trống (BR-02). Giá thuê tính theo giờ sự kiện nên không đổi.
    let startAt = r.start_at as number;
    if (now < startAt) {
      for (const l of lines) moveHold(ctx, 'rental', l.id, now, r.end_at);
      startAt = now;
    }
    const parts: string[] = [];
    for (const l of lines) {
      const ins = byLine.get(l.id)!;
      const a = ctx.db.get<Row>('SELECT * FROM assets WHERE id = ?', l.asset_id)!;
      const serial = l.tracking === 'serial';
      if (serial && ins.meterHours < a.meter_hours) throw badRequest(`${a.code}: giờ máy (${ins.meterHours}) nhỏ hơn giờ máy hiện tại (${a.meter_hours})`);
      addInspection(ctx, actor, l, 'handover', ins, { qty: l.qty, signedBy: input.signedBy });
      ctx.db.run(
        "UPDATE rental_lines SET status = 'out', handed_at = ?, start_meter = ?, start_fuel_pct = ? WHERE id = ?",
        now,
        serial ? ins.meterHours : null,
        serial ? ins.fuelPct : null,
        l.id,
      );
      setOpenEnded(ctx, 'rental', l.id, true);
      if (serial) ctx.db.run("UPDATE assets SET state = 'on_rent', meter_hours = ?, fuel_pct = ?, updated_at = ? WHERE id = ?", ins.meterHours, ins.fuelPct, now, a.id);
      parts.push(serial ? `${a.code} (${ins.meterHours} giờ máy)` : `${a.code} ×${l.qty}`);
    }
    ctx.db.run(
      "UPDATE rentals SET status = 'active', start_at = ?, actual_start_at = ?, base_minor = ?, docs_verified_at = ?, docs_verified_by = ?, updated_at = ? WHERE id = ?",
      startAt,
      now,
      sumBase(ctx, id),
      now,
      actor.userId,
      now,
      id,
    );
    event(ctx, actor, id, 'handover', `Xuất kho, giao lắp: ${parts.join(', ')}`, { waived: problems, approvedBy: approver });
    ctx.audit(actor, 'rental.handover', 'rental', id, { lines: parts, waived: problems }, approver !== actor.userId ? approver : null);
    ctx.outbox('rental', id, 'rental.handed_over', { rentalId: id });
    return { ok: true };
  });
  return getRental(ctx, actor, id);
}

// ---------------- gia hạn / đổi thiết bị / sự cố
/**
 * BR-10: gia hạn (hoặc rút ngắn) khi lịch phía sau đủ trống cho phần còn ở chỗ khách.
 * Tiền thuê mỗi dòng cộng thêm (số còn thuê × chênh lệch giá theo thời gian mới) theo giá đã chốt.
 */
export function extendRental(ctx: AppContext, actor: Actor, id: string, eventEndAt: number, reason: string | null | undefined, approval: Approval = null) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'reserved', 'active');
    if (eventEndAt <= r.event_start_at) throw badRequest('Giờ kết thúc sự kiện phải sau giờ bắt đầu');
    // Hạn thu hồi dời theo, giữ nguyên thời gian tháo dỡ đã hẹn.
    const endAt = (r.end_at as number) + (eventEndAt - (r.event_end_at as number));
    if (r.status === 'active' && endAt <= ctx.now()) throw badRequest('Hạn thu hồi mới phải sau hiện tại');
    assertJobsFit(ctx, { startAt: r.start_at, eventStartAt: r.event_start_at, eventEndAt, endAt }, id);
    const lines = lineRows(ctx, id, 'reserved', 'out');
    const by = endAt > r.end_at ? checkServiceWindow(ctx, actor, lines.filter((l) => l.tracking === 'serial').map((l) => l.asset_id), endAt, approval) : null;
    const oldBill = billMs(r);
    const newBill = eventEndAt - (r.event_start_at as number);
    for (const l of lines) {
      const h = ctx.db.get<Row>("SELECT start_at FROM asset_holds WHERE source_type = 'rental' AND source_id = ? AND status = 'active'", l.id);
      if (h) moveHold(ctx, 'rental', l.id, h.start_at, endAt);
      const left = remaining(l);
      const delta = left * (rentalPrice(newBill, rateOf(l)).totalMinor - rentalPrice(oldBill, rateOf(l)).totalMinor);
      ctx.db.run('UPDATE rental_lines SET base_minor = MAX(0, base_minor + ?) WHERE id = ?', delta, l.id);
    }
    const base = sumBase(ctx, id);
    if (r.discount_minor > base) throw badRequest('Giảm giá lớn hơn tiền thuê');
    ctx.db.run('UPDATE rentals SET event_end_at = ?, end_at = ?, base_minor = ?, updated_at = ? WHERE id = ?', eventEndAt, endAt, base, ctx.now(), id);
    event(ctx, actor, id, 'extend', `Đổi giờ kết thúc sự kiện${reason ? `: ${reason}` : ''}`, { from: r.event_end_at, to: eventEndAt, endFrom: r.end_at, endTo: endAt, baseFrom: r.base_minor, baseTo: base, approvedBy: by });
    ctx.audit(actor, 'rental.extend', 'rental', id, { from: r.event_end_at, to: eventEndAt, reason: reason ?? null }, by !== actor.userId ? by : null);
  });
  return getRental(ctx, actor, id);
}

/**
 * BR-11: đổi thiết bị theo serial khi đang thuê. Máy mới phải sẵn sàng và trống tới hết hạn; giá giữ theo dòng cũ.
 * Dòng cũ đóng ở trạng thái 'swapped'; máy cũ cần sửa thì tự lập phiếu sửa chữa (BR-25).
 */
export function swapAsset(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof SwapInput>) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'active');
    const l = lineRows(ctx, id, 'out').find((x) => x.id === input.lineId);
    if (!l) throw notFound('Dòng thiết bị đang thuê');
    if (l.tracking !== 'serial') throw badRequest('Chỉ đổi được thiết bị theo serial');
    if (input.newAssetId === l.asset_id) throw badRequest('Thiết bị mới trùng thiết bị đang thuê');
    const na = ctx.db.get<Row>('SELECT a.*, t.tracking FROM assets a JOIN asset_types t ON t.id = a.type_id WHERE a.id = ? AND a.store_id = ?', input.newAssetId, ctx.storeId());
    if (!na) throw notFound('Thiết bị');
    requireBranch(actor, na.branch_id);
    if (na.tracking !== 'serial') throw badRequest('Thiết bị mới phải theo serial');
    if (na.state !== 'ready') throw conflict('ASSET_NOT_READY', 'Thiết bị mới chưa sẵn sàng');
    if (input.newHandover.meterHours < na.meter_hours) throw badRequest(`Giờ máy (${input.newHandover.meterHours}) nhỏ hơn giờ máy hiện tại (${na.meter_hours})`);
    if (input.oldReturn.meterHours < (l.start_meter ?? 0)) throw badRequest(`Giờ máy nhận lại (${input.oldReturn.meterHours}) nhỏ hơn lúc giao (${l.start_meter})`);
    const now = ctx.now();
    const end = Math.max(r.end_at, now + 60_000);
    const conflicts = findConflicts(ctx, na.id, now, end);
    if (conflicts.length) throw conflict('SCHEDULE_CONFLICT', `Thiết bị đã có lịch trùng: ${conflicts.map((x) => x.label).join(', ')}`, { conflicts });
    addInspection(ctx, actor, l, 'return', input.oldReturn, { qty: 1 });
    ctx.db.run(
      "UPDATE rental_lines SET status = 'swapped', qty_returned = qty, returned_at = ?, end_meter = ?, end_fuel_pct = ? WHERE id = ?",
      now,
      input.oldReturn.meterHours,
      input.oldReturn.fuelPct,
      l.id,
    );
    ctx.db.run("UPDATE assets SET state = 'ready', meter_hours = ?, fuel_pct = ?, updated_at = ? WHERE id = ?", input.oldReturn.meterHours, input.oldReturn.fuelPct, now, l.asset_id);
    releaseHold(ctx, 'rental', l.id, now);
    if (input.needsRepair) autoRepair(ctx, actor, l.asset_id, 1, id, `Sửa sau khi đổi máy (${r.code}): ${input.reason}`.slice(0, 255));
    const nid = uuidv7();
    const seq = (ctx.db.get<Row>('SELECT MAX(seq) AS m FROM rental_lines WHERE rental_id = ?', id)!.m as number) + 1;
    ctx.db.run(
      `INSERT INTO rental_lines(id, rental_id, asset_id, type_id, root_line_id, seq, status, qty, rate_hour_minor, rate_day_minor, rate_week_minor, hours_per_day, extra_hour_fee_minor,
         late_hour_fee_minor, fuel_fee_per_pct_minor, replacement_cost_minor, deposit_unit_minor, base_minor, handed_at, start_meter, start_fuel_pct)
       SELECT ?, rental_id, ?, ?, root_line_id, ?, 'out', 1, rate_hour_minor, rate_day_minor, rate_week_minor, hours_per_day, extra_hour_fee_minor,
         late_hour_fee_minor, fuel_fee_per_pct_minor, ?, deposit_unit_minor, 0, ?, ?, ? FROM rental_lines WHERE id = ?`,
      nid,
      na.id,
      na.type_id,
      seq,
      getType(ctx, na.type_id).replacementCostMinor,
      now,
      input.newHandover.meterHours,
      input.newHandover.fuelPct,
      l.id,
    );
    placeHold(ctx, na.id, 'rental', nid, now, end);
    setOpenEnded(ctx, 'rental', nid, true);
    const nl = lineRows(ctx, id).find((x) => x.id === nid)!;
    addInspection(ctx, actor, nl, 'handover', input.newHandover, { qty: 1 });
    ctx.db.run("UPDATE assets SET state = 'on_rent', meter_hours = ?, fuel_pct = ?, updated_at = ? WHERE id = ?", input.newHandover.meterHours, input.newHandover.fuelPct, now, na.id);
    event(ctx, actor, id, 'swap', `Đổi thiết bị ${l.asset_code} → ${na.code}: ${input.reason}`, { from: l.asset_id, to: na.id });
    ctx.audit(actor, 'rental.swap', 'rental', id, { from: l.asset_id, to: na.id, reason: input.reason });
    ensureServiceOrders(ctx);
  });
  return getRental(ctx, actor, id);
}

/** Sự cố / bảo trì tại sự kiện (BR-28): ghi nhật ký, phí cho khách (nếu có), chi phí cửa hàng vào phiếu bảo trì. */
export function addIncident(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof IncidentInput>) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'active', 'returned');
    const labels: Record<string, string> = { breakdown: 'Hỏng máy', accident: 'Tai nạn', onsite_service: 'Bảo trì tại sự kiện', other: 'Sự cố khác' };
    const line = input.lineId ? lineRows(ctx, id).find((l) => l.id === input.lineId) : undefined;
    if (input.lineId && !line) throw notFound('Dòng thiết bị');
    if (input.kind === 'onsite_service' && !line) throw badRequest('Chọn thiết bị được bảo trì');
    const label = `${labels[input.kind]}${line ? ` ${line.asset_code}` : ''}: ${input.description}`;
    if (input.chargeMinor > 0) addChargeRow(ctx, actor, id, 'incident', label.slice(0, 255), input.chargeMinor, false, null, line?.id ?? null);
    let maintId: string | null = null;
    if (line && (input.kind === 'onsite_service' || input.costMinor > 0)) maintId = recordOnsite(ctx, actor, line.asset_id, id, label, input.costMinor);
    event(ctx, actor, id, 'incident', label, { kind: input.kind, chargeMinor: input.chargeMinor, costMinor: input.costMinor, maintenanceId: maintId });
    ctx.audit(actor, 'rental.incident', 'rental', id, input);
  });
  return getRental(ctx, actor, id);
}

// ---------------- nhận lại (trả từng phần)
/**
 * Nhận lại một hoặc nhiều dòng, mỗi dòng có thể trả một phần (BR-12). Tự tính: trễ (BR-06) theo số trả,
 * vượt giờ máy (BR-05) và nhiên liệu (BR-07) cho máy serial, bồi thường mất (BR-25). Hỏng → phiếu sửa tự khóa lịch.
 * Hết dòng còn ở chỗ khách thì đơn chuyển "đã nhận lại".
 */
export function returnRental(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof ReturnInput>) {
  idem(ctx, 'rental.return', input.clientKey, () => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'active');
    const now = ctx.now();
    const outLines = new Map(lineRows(ctx, id, 'out').map((l) => [l.id as string, l]));
    const parts: string[] = [];
    for (const x of input.lines) {
      const l = outLines.get(x.lineId);
      if (!l) throw notFound('Dòng thiết bị đang thuê');
      const left = remaining(l);
      const serial = l.tracking === 'serial';
      if (x.qty + x.qtyLost <= 0) continue;
      if (x.qty + x.qtyLost > left) throw badRequest(`${l.asset_code}: trả + mất (${x.qty + x.qtyLost}) lớn hơn số còn ở sự kiện (${left})`);
      if (x.qtyDamaged > x.qty) throw badRequest(`${l.asset_code}: số hỏng lớn hơn số trả`);
      if (serial && x.qty > 0 && x.meterHours < (l.start_meter ?? 0)) throw badRequest(`${l.asset_code}: giờ máy nhận lại (${x.meterHours}) nhỏ hơn lúc giao (${l.start_meter})`);
      addInspection(ctx, actor, l, 'return', x, { qty: x.qty, qtyDamaged: x.qtyDamaged, qtyLost: x.qtyLost, signedBy: input.signedBy });
      const done = x.qty + x.qtyLost === left;
      ctx.db.run(
        `UPDATE rental_lines SET qty_returned = qty_returned + ?, qty_lost = qty_lost + ?, qty_damaged = qty_damaged + ?, status = ?, returned_at = ?,
           end_meter = COALESCE(?, end_meter), end_fuel_pct = COALESCE(?, end_fuel_pct) WHERE id = ?`,
        x.qty,
        x.qtyLost,
        x.qtyDamaged,
        done ? 'returned' : 'out',
        now,
        serial && x.qty > 0 ? x.meterHours : null,
        serial && x.qty > 0 ? x.fuelPct : null,
        l.id,
      );
      // BR-12: phần đã trả giải phóng lịch từ lúc trả; chỉ hàng tốt vừa trả bị khóa thêm thời gian chuẩn bị
      // (hàng mất đã ghi giảm tồn, hàng hỏng / máy cần sửa do phiếu sửa giữ lịch).
      const repairSerial = serial && (x.needsRepair || x.qtyDamaged > 0);
      const prepQty = serial ? (x.qty > 0 && x.qtyLost === 0 && !repairSerial ? 1 : 0) : x.qty - x.qtyDamaged;
      releaseHold(ctx, 'rental', l.id, now, done ? undefined : x.qty + x.qtyLost, prepQty);
      // BR-06: phí trễ theo số lượng trả lần này
      const late = lateFee(r.end_at, now, rateOf(l), l.late_hour_fee_minor, r.grace_minutes);
      if (late.feeMinor > 0 && x.qty > 0) {
        addChargeRow(ctx, actor, id, 'late', `${l.asset_code}: trả trễ ${Math.ceil(late.lateMs / 60_000)} phút${x.qty > 1 ? ` × ${x.qty}` : ''}`, late.feeMinor * x.qty, true, null, l.id);
      }
      if (serial && x.qty > 0) {
        // BR-05: giờ máy cộng dồn các dòng cùng gốc (đổi máy), giờ miễn phí theo số ngày tính tiền của hợp đồng
        const chain = ctx.db.all<Row>('SELECT start_meter, end_meter FROM rental_lines WHERE root_line_id = ? AND id <> ?', l.root_line_id, l.id);
        const used = chain.reduce((s, c) => s + Math.max(0, (c.end_meter ?? c.start_meter ?? 0) - (c.start_meter ?? 0)), 0) + Math.max(0, x.meterHours - (l.start_meter ?? 0));
        const billedDays = rentalPrice(billMs(r) + Math.max(0, now - r.end_at), rateOf(l)).billedDays;
        const eh = extraHours(used, l.hours_per_day, billedDays);
        if (eh.extraHours > 0 && l.extra_hour_fee_minor > 0) {
          addChargeRow(ctx, actor, id, 'extra_hours', `${l.asset_code}: vượt ${eh.extraHours} giờ máy (chạy ${used} / miễn phí ${eh.allowanceHours} giờ)`, eh.extraHours * l.extra_hour_fee_minor, true, null, l.id);
        }
        const fuel = fuelFee(l.start_fuel_pct ?? 100, x.fuelPct, l.fuel_fee_per_pct_minor);
        if (fuel > 0) addChargeRow(ctx, actor, id, 'fuel', `${l.asset_code}: nhiên liệu thiếu ${(l.start_fuel_pct ?? 100) - x.fuelPct}%`, fuel, true, null, l.id);
        const repair = x.needsRepair || x.qtyDamaged > 0;
        ctx.db.run('UPDATE assets SET state = ?, meter_hours = ?, fuel_pct = ?, updated_at = ? WHERE id = ?', repair ? 'maintenance' : 'ready', x.meterHours, x.fuelPct, now, l.asset_id);
        if (repair) autoRepair(ctx, actor, l.asset_id, 1, id, `Sửa sau khi nhận về (${r.code})${x.condition ? `: ${x.condition}` : ''}`.slice(0, 255));
      } else if (x.qtyDamaged > 0) {
        autoRepair(ctx, actor, l.asset_id, x.qtyDamaged, id, `Sửa ${x.qtyDamaged} ${l.unit} hỏng (${r.code})`);
      }
      // BR-25: mất → bồi thường theo giá chốt, ghi giảm tồn; serial mất thì ngừng khai thác
      if (x.qtyLost > 0) {
        if (l.replacement_cost_minor > 0) addChargeRow(ctx, actor, id, 'lost', `${l.asset_code}: mất ${x.qtyLost} ${l.unit}`, x.qtyLost * l.replacement_cost_minor, true, null, l.id);
        if (serial) ctx.db.run("UPDATE assets SET state = 'retired', state_reason = ?, updated_at = ? WHERE id = ?", `Khách làm mất (${r.code})`, now, l.asset_id);
        else writeOffQty(ctx, actor, l.asset_id, x.qtyLost, `Khách làm mất (${r.code})`, { type: 'rental', id });
      }
      if (x.damageFeeMinor > 0) addChargeRow(ctx, actor, id, 'damage', `${l.asset_code}: hư hỏng ${x.condition ?? ''}`.trim().slice(0, 255), x.damageFeeMinor, false, null, l.id);
      parts.push(serial ? (x.qtyLost ? `${l.asset_code} (mất)` : `${l.asset_code} (${x.meterHours} giờ máy)`) : `${l.asset_code} ×${x.qty}${x.qtyLost ? `, mất ${x.qtyLost}` : ''}${x.qtyDamaged ? `, hỏng ${x.qtyDamaged}` : ''}`);
    }
    if (!parts.length) throw badRequest('Chưa nhập số lượng trả');
    if (input.cleaningFeeMinor > 0) addChargeRow(ctx, actor, id, 'cleaning', 'Phí vệ sinh thiết bị', input.cleaningFeeMinor, false, null);
    const stillOut = ctx.db.get<Row>("SELECT COUNT(*) AS n FROM rental_lines WHERE rental_id = ? AND status = 'out'", id)!.n as number;
    if (!stillOut) ctx.db.run("UPDATE rentals SET status = 'returned', actual_end_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    else ctx.db.run('UPDATE rentals SET updated_at = ? WHERE id = ?', now, id);
    event(ctx, actor, id, 'return', `${stillOut ? 'Nhận lại một phần' : 'Nhận lại'}: ${parts.join(', ')}`, { partial: !!stillOut });
    ctx.audit(actor, 'rental.return', 'rental', id, { lines: parts, partial: !!stillOut });
    if (!stillOut) ctx.outbox('rental', id, 'rental.returned', { rentalId: id });
    // BR-23: giờ máy vừa cập nhật có thể làm đến hạn bảo dưỡng → tự khóa lịch
    ensureServiceOrders(ctx);
    return { ok: true };
  });
  return getRental(ctx, actor, id);
}

// ---------------- phụ phí
/** Thêm phụ phí / điều chỉnh. Đơn đã đóng chỉ nhận dòng điều chỉnh có lý do, mở lại để quyết toán (BR-17). */
export function addCharge(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof ChargeInput>, approval: Approval) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'reserved', 'active', 'returned', 'closed');
    let approver: string | null = null;
    if (input.amountMinor < 0 && input.kind !== 'adjust') throw badRequest('Chỉ dòng điều chỉnh mới được âm');
    if (input.kind === 'adjust' && !input.reason?.trim()) throw badRequest('Cần nhập lý do điều chỉnh');
    if (input.amountMinor < 0) approver = permOrApproval(ctx, actor, 'rentals.discount', approval, 'Giảm trừ cần quản lý duyệt');
    // BR-37: phát sinh tại hiện trường (thêm thiết bị, giờ, dịch vụ khách yêu cầu) phải có lý do và quản lý duyệt
    if (input.kind === 'onsite_extra') {
      if (!input.reason?.trim()) throw badRequest('Cần ghi lý do / người yêu cầu phát sinh');
      approver = permOrApproval(ctx, actor, 'rentals.waive', approval, 'Phát sinh tại hiện trường cần quản lý duyệt') ?? actor.userId;
    }
    if (r.status === 'closed') {
      if (input.kind !== 'adjust') throw conflict('CLOSED', 'Đơn đã quyết toán: chỉ thêm chứng từ điều chỉnh');
      approver = permOrApproval(ctx, actor, 'rentals.adjust', approval, 'Điều chỉnh đơn đã quyết toán cần quản lý duyệt') ?? approver;
      ctx.db.run("UPDATE rentals SET status = 'returned', closed_at = NULL, updated_at = ? WHERE id = ?", ctx.now(), id);
      event(ctx, actor, id, 'reopen', `Mở lại đơn để điều chỉnh: ${input.reason}`);
    }
    const m = moneyOf(ctx, r);
    if (m.totalMinor + input.amountMinor < 0) throw badRequest('Tổng tiền đơn không được âm');
    const cid = addChargeRow(ctx, actor, id, input.kind, input.description, input.amountMinor, false, input.reason ?? null);
    event(ctx, actor, id, 'charge', `${input.description}: ${formatMoney(input.amountMinor)}`, { chargeId: cid, reason: input.reason ?? null });
    ctx.audit(actor, 'rental.charge', 'rental', id, { ...input, chargeId: cid }, approver);
  });
  return getRental(ctx, actor, id);
}

export function voidCharge(ctx: AppContext, actor: Actor, id: string, chargeId: string, reason: string, approval: Approval) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'reserved', 'active', 'returned');
    const ch = ctx.db.get<Row>('SELECT * FROM rental_charges WHERE id = ? AND rental_id = ?', chargeId, id);
    if (!ch) throw notFound('Phụ phí');
    if (ch.voided_at) throw conflict('ALREADY_VOIDED', 'Phụ phí đã hủy');
    const approver = permOrApproval(ctx, actor, 'rentals.discount', approval, 'Hủy phụ phí cần quản lý duyệt');
    const m = moneyOf(ctx, r);
    if (m.totalMinor - ch.amount_minor < 0) throw badRequest('Tổng tiền đơn không được âm');
    ctx.db.run('UPDATE rental_charges SET voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?', ctx.now(), actor.userId, reason, chargeId);
    event(ctx, actor, id, 'charge_void', `Hủy phụ phí ${ch.description}: ${reason}`, { chargeId });
    ctx.audit(actor, 'rental.charge_void', 'rental', id, { chargeId, amount: ch.amount_minor, reason }, approver);
  });
  return getRental(ctx, actor, id);
}

// ---------------- cọc giấy tờ
export function addCollateral(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof CollateralInput>) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'reserved', 'active');
    const cid = uuidv7();
    ctx.db.run('INSERT INTO rental_collaterals(id, rental_id, kind, description, received_at, received_by) VALUES (?,?,?,?,?,?)', cid, id, input.kind, input.description, ctx.now(), actor.userId);
    event(ctx, actor, id, 'collateral', `Nhận giữ: ${input.description}`, { collateralId: cid });
    ctx.audit(actor, 'rental.collateral_in', 'rental', id, input);
  });
  return getRental(ctx, actor, id);
}

export function returnCollateral(ctx: AppContext, actor: Actor, id: string, collateralId: string) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    if (r.status === 'active') throw conflict('BAD_STATUS', 'Thiết bị chưa nhận lại hết, chưa trả giấy tờ giữ');
    const x = ctx.db.get<Row>('SELECT * FROM rental_collaterals WHERE id = ? AND rental_id = ?', collateralId, id);
    if (!x) throw notFound('Giấy tờ giữ');
    if (x.returned_at) throw conflict('ALREADY_RETURNED', 'Giấy tờ đã trả');
    ctx.db.run('UPDATE rental_collaterals SET returned_at = ?, returned_by = ? WHERE id = ?', ctx.now(), actor.userId, collateralId);
    event(ctx, actor, id, 'collateral', `Trả lại khách: ${x.description}`, { collateralId });
    ctx.audit(actor, 'rental.collateral_out', 'rental', id, { collateralId });
  });
  return getRental(ctx, actor, id);
}

// ---------------- thu chi
export function addPayment(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof RentalPaymentInput>) {
  idem(ctx, 'rental.payment', input.idempotencyKey, () => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'reserved', 'active', 'returned');
    requirePerm(actor, input.kind === 'deposit' || input.kind === 'payment' ? 'payments.collect' : 'payments.refund');
    const shift = requireOpenShift(ctx);
    const m = moneyOf(ctx, r);
    if (input.kind === 'deposit_refund') {
      if (r.status === 'active') throw conflict('BAD_STATUS', 'Thiết bị chưa nhận lại hết, chưa hoàn cọc được');
      if (input.amountMinor > m.depositHeldMinor) throw badRequest(`Số hoàn lớn hơn tiền cọc đang giữ (${formatMoney(m.depositHeldMinor)})`);
    }
    if (input.kind === 'payment' && input.amountMinor > Math.max(0, m.balanceMinor)) throw badRequest(`Số thu lớn hơn số còn phải thu (${formatMoney(Math.max(0, m.balanceMinor))})`);
    if (input.kind === 'refund' && input.amountMinor > Math.max(0, -m.balanceMinor)) throw badRequest(`Số hoàn lớn hơn số khách trả thừa (${formatMoney(Math.max(0, -m.balanceMinor))})`);
    const pid = addPaymentRow(ctx, actor, id, input.kind, input.method, input.amountMinor, shift.id, input.note ?? null, input.idempotencyKey);
    event(ctx, actor, id, 'payment', `${input.kind}: ${input.amountMinor}`, { paymentId: pid, method: input.method });
    ctx.audit(actor, 'rental.payment', 'rental', id, { kind: input.kind, method: input.method, amount: input.amountMinor });
    ctx.outbox('rental', id, 'rental.payment', { rentalId: id, paymentId: pid });
    return { paymentId: pid };
  });
  return getRental(ctx, actor, id);
}

/**
 * BR-13/BR-14: quyết toán — cấn trừ cọc vào số còn nợ, hoàn phần cọc thừa, thu phần còn thiếu (hoặc ghi công nợ),
 * hoàn tiền khách trả thừa. Giấy tờ giữ phải trả hết. Xong thì đóng đơn.
 */
export function settleRental(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof SettleInput>) {
  idem(ctx, 'rental.settle', input.idempotencyKey, () => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'returned');
    if (ctx.db.get('SELECT 1 FROM rental_collaterals WHERE rental_id = ? AND returned_at IS NULL', id)) throw conflict('COLLATERAL_HELD', 'Còn giấy tờ giữ của khách chưa trả');
    // BR-31: lịch việc (thu hồi) phải xong hoặc hủy trước khi quyết toán
    if (ctx.db.get("SELECT 1 FROM event_jobs WHERE rental_id = ? AND status = 'planned'", id)) throw conflict('JOBS_OPEN', 'Còn lịch giao lắp / thu hồi chưa xong');
    let m = moneyOf(ctx, r);
    const key = input.idempotencyKey;
    let shiftId: string | null = null;
    const shift = () => (shiftId ??= requireOpenShift(ctx).id);
    let n = 0;
    const k = () => `${key}:${++n}`;
    const apply = Math.min(m.depositHeldMinor, Math.max(0, m.balanceMinor));
    if (apply > 0) addPaymentRow(ctx, actor, id, 'deposit_apply', 'internal', apply, null, 'Cấn trừ cọc', k());
    m = moneyOf(ctx, r);
    if (m.depositHeldMinor > 0) {
      requirePerm(actor, 'payments.refund');
      addPaymentRow(ctx, actor, id, 'deposit_refund', input.refundMethod, m.depositHeldMinor, shift(), 'Hoàn cọc', k());
    }
    if (m.balanceMinor > 0) {
      if (input.collectMethod === 'debt') {
        requirePerm(actor, 'debt.sell');
        addPaymentRow(ctx, actor, id, 'to_debt', 'internal', m.balanceMinor, null, 'Ghi công nợ', k());
        addLedger(ctx, actor, r.customer_id, 'rental_debt', 'rental', id, m.balanceMinor, null, `Đơn thuê ${r.code}`);
      } else {
        requirePerm(actor, 'payments.collect');
        addPaymentRow(ctx, actor, id, 'payment', input.collectMethod, m.balanceMinor, shift(), 'Thu tiền thuê', k());
      }
    } else if (m.balanceMinor < 0) {
      requirePerm(actor, 'payments.refund');
      addPaymentRow(ctx, actor, id, 'refund', input.refundMethod, -m.balanceMinor, shift(), 'Hoàn tiền thừa', k());
    }
    const fin = moneyOf(ctx, r);
    if (fin.balanceMinor !== 0 || fin.depositHeldMinor !== 0) throw new AppError(500, 'SETTLE_MISMATCH', 'Quyết toán không cân');
    ctx.db.run("UPDATE rentals SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ?", ctx.now(), ctx.now(), id);
    event(ctx, actor, id, 'settle', 'Quyết toán, đóng đơn', { totalMinor: fin.totalMinor });
    ctx.audit(actor, 'rental.settle', 'rental', id, { totalMinor: fin.totalMinor, collectMethod: input.collectMethod, refundMethod: input.refundMethod });
    ctx.outbox('rental', id, 'rental.closed', { rentalId: id });
    return { ok: true };
  });
  return getRental(ctx, actor, id);
}

export function assertCanRead(actor: Actor): void {
  if (!actor.permissions.has('rentals.read')) throw forbidden();
}

/** BR-33: nghiệm thu lắp đặt trước sự kiện. */
export function acceptRental(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof AcceptInput>) {
  acceptRentalImpl(ctx, actor, id, input);
  return getRental(ctx, actor, id);
}
