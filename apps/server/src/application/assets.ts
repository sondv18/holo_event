// SPDX-License-Identifier: GPL-3.0-or-later
// Chi nhánh, loại thiết bị (bảng giá), tài sản (serial hoặc theo số lượng) và giấy tờ kiểm định.
import {
  bookValue,
  normalizeSearch,
  normalizeSerial,
  rentalPrice,
  serviceState,
  type AssetDocInput,
  type AssetInput,
  type AssetQtyInput,
  type AssetStateInput,
  type AssetTypeInput,
  type BranchInput,
} from '@event/shared';
import type { z } from 'zod';
import type { Row } from '../db/database.ts';
import { canSeeBranch, requireBranch, type Actor, type AppContext } from '../core/context.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { availableQty } from './holds.ts';

// ---------------- Chi nhánh
export function listBranches(ctx: AppContext) {
  return ctx.db
    .all<Row>('SELECT * FROM branches WHERE store_id = ? ORDER BY code', ctx.storeId())
    .map((r) => ({ id: r.id as string, code: r.code as string, name: r.name as string, address: r.address as string | null, phone: r.phone as string | null, active: !!r.active }));
}

export function saveBranch(ctx: AppContext, actor: Actor, id: string | null, input: z.infer<typeof BranchInput>): string {
  return ctx.db.tx(() => {
    if (!id) {
      id = uuidv7();
      const code = `CN${String(ctx.db.get<Row>('SELECT COUNT(*) AS n FROM branches WHERE store_id = ?', ctx.storeId())!.n + 1).padStart(2, '0')}`;
      ctx.db.run('INSERT INTO branches(id, store_id, code, name, address, phone, active, created_at) VALUES (?,?,?,?,?,?,?,?)', id, ctx.storeId(), code, input.name, input.address ?? null, input.phone ?? null, input.active, ctx.now());
    } else {
      const r = ctx.db.run('UPDATE branches SET name = ?, address = ?, phone = ?, active = ? WHERE id = ? AND store_id = ?', input.name, input.address ?? null, input.phone ?? null, input.active, id, ctx.storeId());
      if (!r.changes) throw notFound('Chi nhánh');
    }
    ctx.audit(actor, 'branch.save', 'branch', id, input);
    return id;
  });
}

// ---------------- Loại thiết bị
function typeDto(r: Row) {
  return {
    id: r.id as string,
    name: r.name as string,
    category: r.category as string,
    tracking: r.tracking as 'serial' | 'bulk',
    unit: r.unit as string,
    capacity: r.capacity as string | null,
    rateHourMinor: r.rate_hour_minor as number | null,
    rateDayMinor: r.rate_day_minor as number,
    rateWeekMinor: r.rate_week_minor as number | null,
    depositMinor: r.deposit_minor as number,
    hoursPerDay: r.hours_per_day as number | null,
    extraHourFeeMinor: r.extra_hour_fee_minor as number,
    lateHourFeeMinor: r.late_hour_fee_minor as number | null,
    fuelFeePerPctMinor: r.fuel_fee_per_pct_minor as number,
    replacementCostMinor: r.replacement_cost_minor as number,
    serviceIntervalHours: r.service_interval_hours as number | null,
    serviceIntervalDays: r.service_interval_days as number | null,
    serviceDurationHours: r.service_duration_hours as number,
    inspectionRequired: !!r.inspection_required,
    usefulLifeMonths: r.useful_life_months as number | null,
    accessories: JSON.parse(r.accessories_json) as string[],
    active: !!r.active,
    assetCount: (r.asset_count ?? 0) as number,
    totalQty: (r.total_qty ?? 0) as number,
  };
}
export type AssetTypeDto = ReturnType<typeof typeDto>;

export function listTypes(ctx: AppContext) {
  return ctx.db
    .all<Row>(
      `SELECT t.*, (SELECT COUNT(*) FROM assets a WHERE a.type_id = t.id AND a.state <> 'retired') AS asset_count,
         (SELECT COALESCE(SUM(quantity),0) FROM assets a WHERE a.type_id = t.id AND a.state <> 'retired') AS total_qty
       FROM asset_types t WHERE t.store_id = ? ORDER BY t.active DESC, t.category, t.name`,
      ctx.storeId(),
    )
    .map(typeDto);
}

export function getType(ctx: AppContext, id: string): AssetTypeDto {
  const r = ctx.db.get<Row>('SELECT * FROM asset_types WHERE id = ? AND store_id = ?', id, ctx.storeId());
  if (!r) throw notFound('Loại thiết bị');
  return typeDto(r);
}

const TYPE_COLS = [
  'name',
  'category',
  'tracking',
  'unit',
  'capacity',
  'rate_hour_minor',
  'rate_day_minor',
  'rate_week_minor',
  'deposit_minor',
  'hours_per_day',
  'extra_hour_fee_minor',
  'late_hour_fee_minor',
  'fuel_fee_per_pct_minor',
  'replacement_cost_minor',
  'service_interval_hours',
  'service_interval_days',
  'service_duration_hours',
  'inspection_required',
  'useful_life_months',
  'accessories_json',
  'active',
];

export function saveType(ctx: AppContext, actor: Actor, id: string | null, input: AssetTypeInput): string {
  const now = ctx.now();
  const vals = [
    input.name,
    input.category,
    input.tracking,
    input.unit,
    input.capacity ?? null,
    input.rateHourMinor,
    input.rateDayMinor,
    input.rateWeekMinor,
    input.depositMinor,
    input.hoursPerDay,
    input.extraHourFeeMinor,
    input.lateHourFeeMinor,
    input.fuelFeePerPctMinor,
    input.replacementCostMinor,
    input.serviceIntervalHours,
    input.serviceIntervalDays,
    input.serviceDurationHours,
    input.inspectionRequired,
    input.usefulLifeMonths,
    JSON.stringify(input.accessories),
    input.active,
  ];
  return ctx.db.tx(() => {
    if (!id) {
      id = uuidv7();
      ctx.db.run(
        `INSERT INTO asset_types(id, store_id, ${TYPE_COLS.join(', ')}, created_at, updated_at) VALUES (${['?', '?', ...TYPE_COLS.map(() => '?'), '?', '?'].join(',')})`,
        id,
        ctx.storeId(),
        ...vals,
        now,
        now,
      );
    } else {
      const cur = getType(ctx, id);
      // Đổi cách theo dõi khi đã có tài sản sẽ làm sai số lượng: chặn.
      if (cur.tracking !== input.tracking && cur.assetCount > 0) throw conflict('TRACKING_LOCKED', 'Loại đã có tài sản, không đổi được cách theo dõi serial / số lượng');
      const r = ctx.db.run(`UPDATE asset_types SET ${TYPE_COLS.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ? AND store_id = ?`, ...vals, now, id, ctx.storeId());
      if (!r.changes) throw notFound('Loại thiết bị');
    }
    // Đổi bảng giá không ảnh hưởng đơn đã tạo: giá đã chốt vào dòng đơn (BR-04).
    ctx.audit(actor, 'asset_type.save', 'asset_type', id, { name: input.name, rateDayMinor: input.rateDayMinor });
    return id;
  });
}

// ---------------- Tài sản
function docStatus(expiresAt: number | null, now: number): 'ok' | 'expiring' | 'expired' | 'none' {
  if (!expiresAt) return 'none';
  if (expiresAt <= now) return 'expired';
  if (expiresAt - now < 30 * 86_400_000) return 'expiring';
  return 'ok';
}

const ASSET_SELECT = `SELECT a.*, t.name AS type_name, t.category, t.tracking, t.unit, t.capacity, t.inspection_required, t.service_interval_hours, t.service_interval_days,
   t.useful_life_months, b.name AS branch_name,
   (SELECT MAX(expires_at) FROM asset_documents d WHERE d.asset_id = a.id AND d.doc_type = 'inspection') AS inspection_expiry,
   (SELECT COUNT(*) FROM asset_documents d WHERE d.asset_id = a.id AND d.doc_type = 'inspection') AS inspection_docs,
   (SELECT COALESCE(SUM(l.qty - l.qty_returned - l.qty_lost),0) FROM rental_lines l WHERE l.asset_id = a.id AND l.status = 'out') AS qty_out,
   (SELECT COALESCE(SUM(m.qty),0) FROM maintenance_orders m WHERE m.asset_id = a.id AND m.status = 'in_progress') AS qty_repair
 FROM assets a JOIN asset_types t ON t.id = a.type_id JOIN branches b ON b.id = a.branch_id`;

function assetDto(ctx: AppContext, r: Row) {
  const now = ctx.now();
  const svc = serviceState(
    { meterHours: r.meter_hours, lastServiceMeter: r.last_service_meter, lastServiceAt: r.last_service_at ?? r.purchased_at ?? r.created_at },
    { serviceIntervalHours: r.tracking === 'serial' ? r.service_interval_hours : null, serviceIntervalDays: r.service_interval_days },
    now,
  );
  let inspection: 'ok' | 'expiring' | 'expired' | 'none' | 'missing' | 'not_required' = 'not_required';
  if (r.inspection_required) inspection = r.inspection_docs ? docStatus(r.inspection_expiry ?? null, now) : 'missing';
  return {
    id: r.id as string,
    code: r.code as string,
    serial: r.serial as string | null,
    typeId: r.type_id as string,
    typeName: r.type_name as string,
    category: r.category as string,
    tracking: r.tracking as 'serial' | 'bulk',
    unit: r.unit as string,
    capacity: r.capacity as string | null,
    branchId: r.branch_id as string,
    branchName: r.branch_name as string,
    quantity: r.quantity as number,
    /** Đang ở chỗ khách (số lượng) */
    qtyOut: r.qty_out as number,
    /** Đang sửa (số lượng) */
    qtyRepair: r.qty_repair as number,
    brand: r.brand as string | null,
    model: r.model as string | null,
    year: r.year as number | null,
    state: r.state as 'ready' | 'on_rent' | 'maintenance' | 'unsafe' | 'retired',
    stateReason: r.state_reason as string | null,
    meterHours: r.meter_hours as number,
    fuelPct: r.fuel_pct as number,
    purchaseCostMinor: r.purchase_cost_minor as number | null,
    purchasedAt: r.purchased_at as number | null,
    bookValueMinor: bookValue(r.purchase_cost_minor, r.purchased_at, r.useful_life_months, now),
    lastServiceAt: r.last_service_at as number | null,
    lastServiceMeter: r.last_service_meter as number,
    service: svc,
    /** BR-08: tình trạng kiểm định an toàn */
    inspection,
    inspectionExpiry: r.inspection_expiry as number | null,
    note: r.note as string | null,
  };
}
export type AssetDto = ReturnType<typeof assetDto>;

export function listAssets(ctx: AppContext, actor: Actor, f: { q?: string; branchId?: string; typeId?: string; state?: string; category?: string }) {
  const where = ['a.store_id = ?'];
  const params: any[] = [ctx.storeId()];
  const branch = actor.branchId ?? f.branchId;
  if (branch) {
    where.push('a.branch_id = ?');
    params.push(branch);
  }
  if (f.typeId) {
    where.push('a.type_id = ?');
    params.push(f.typeId);
  }
  if (f.state) {
    where.push('a.state = ?');
    params.push(f.state);
  }
  if (f.category) {
    where.push('t.category = ?');
    params.push(f.category);
  }
  if (f.q?.trim()) {
    where.push('(a.search_text LIKE ? OR a.serial_normalized LIKE ?)');
    params.push(`%${normalizeSearch(f.q)}%`, `%${normalizeSerial(f.q)}%`);
  }
  return ctx.db.all<Row>(`${ASSET_SELECT} WHERE ${where.join(' AND ')} ORDER BY a.state = 'retired', t.category, t.name, a.code`, ...params).map((r) => assetDto(ctx, r));
}

export function getAsset(ctx: AppContext, actor: Actor | null, id: string) {
  const r = ctx.db.get<Row>(`${ASSET_SELECT} WHERE a.id = ? AND a.store_id = ?`, id, ctx.storeId());
  if (!r) throw notFound('Thiết bị');
  if (actor) requireBranch(actor, r.branch_id);
  const docs = ctx.db.all<Row>('SELECT * FROM asset_documents WHERE asset_id = ? ORDER BY doc_type, expires_at', id).map((d) => ({
    id: d.id as string,
    docType: d.doc_type as string,
    number: d.number as string | null,
    issuedAt: d.issued_at as number | null,
    expiresAt: d.expires_at as number | null,
    note: d.note as string | null,
    status: docStatus(d.expires_at, ctx.now()),
  }));
  const moves = ctx.db.all<Row>('SELECT m.*, u.full_name FROM asset_qty_moves m LEFT JOIN users u ON u.id = m.created_by WHERE m.asset_id = ? ORDER BY m.created_at DESC LIMIT 100', id).map((m) => ({
    id: m.id as string,
    delta: m.delta as number,
    reason: m.reason as string,
    createdBy: m.full_name as string | null,
    createdAt: m.created_at as number,
  }));
  return { ...assetDto(ctx, r), documents: docs, qtyMoves: moves };
}

export function saveAsset(ctx: AppContext, actor: Actor, id: string | null, input: AssetInput): string {
  requireBranch(actor, input.branchId);
  const t = getType(ctx, input.typeId);
  if (!ctx.db.get('SELECT 1 FROM branches WHERE id = ? AND store_id = ?', input.branchId, ctx.storeId())) throw notFound('Chi nhánh');
  const serialN = input.serial?.trim() ? normalizeSerial(input.serial) : null;
  if (t.tracking === 'serial' && (!serialN || serialN.length < 2)) throw badRequest('Thiết bị theo serial cần nhập số serial');
  const now = ctx.now();
  return ctx.db.tx(() => {
    // BR-01: serial duy nhất trong cửa hàng
    if (serialN) {
      const dup = ctx.db.get<Row>('SELECT code FROM assets WHERE store_id = ? AND serial_normalized = ? AND id <> ?', ctx.storeId(), serialN, id ?? '');
      if (dup) throw conflict('DUPLICATE_SERIAL', `Số serial đã có ở thiết bị ${dup.code}`);
    }
    let code = input.code?.trim().toUpperCase() || null;
    if (code && ctx.db.get('SELECT 1 FROM assets WHERE store_id = ? AND code = ? AND id <> ?', ctx.storeId(), code, id ?? '')) throw conflict('DUPLICATE_CODE', `Mã thiết bị ${code} đã tồn tại`);
    const search = (c: string) => normalizeSearch(`${c} ${input.serial ?? ''} ${t.name} ${input.brand ?? ''} ${input.model ?? ''}`);
    const serial = input.serial?.trim() || null;
    if (!id) {
      id = uuidv7();
      code ??= `${t.tracking === 'bulk' ? 'KHO' : 'TB'}${String(ctx.nextCounter(t.tracking === 'bulk' ? 'KHO' : 'TB')).padStart(4, '0')}`;
      const qty = t.tracking === 'serial' ? 1 : input.quantity;
      ctx.db.run(
        `INSERT INTO assets(id, store_id, branch_id, type_id, code, serial, serial_normalized, quantity, search_text, brand, model, year, state, meter_hours, fuel_pct,
           purchase_cost_minor, purchased_at, last_service_at, last_service_meter, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'ready',?,?,?,?,?,?,?,?,?)`,
        id,
        ctx.storeId(),
        input.branchId,
        input.typeId,
        code,
        serial,
        serialN,
        qty,
        search(code),
        input.brand ?? null,
        input.model ?? null,
        input.year ?? null,
        input.meterHours,
        input.fuelPct,
        input.purchaseCostMinor ?? null,
        input.purchasedAt ?? null,
        input.lastServiceAt ?? input.purchasedAt ?? now,
        input.lastServiceMeter ?? input.meterHours,
        input.note ?? null,
        now,
        now,
      );
      if (t.tracking === 'bulk') ctx.db.run('INSERT INTO asset_qty_moves(id, asset_id, delta, reason, created_by, created_at) VALUES (?,?,?,?,?,?)', uuidv7(), id, qty, 'Khai báo ban đầu', actor.userId, now);
      ctx.audit(actor, 'asset.create', 'asset', id, { serial, code, quantity: qty });
    } else {
      const cur = ctx.db.get<Row>('SELECT * FROM assets WHERE id = ? AND store_id = ?', id, ctx.storeId());
      if (!cur) throw notFound('Thiết bị');
      requireBranch(actor, cur.branch_id);
      if (cur.type_id !== input.typeId && getType(ctx, cur.type_id).tracking !== t.tracking) throw conflict('TRACKING_LOCKED', 'Không đổi sang loại khác cách theo dõi');
      if (cur.branch_id !== input.branchId && ctx.db.get("SELECT 1 FROM asset_holds WHERE asset_id = ? AND status = 'active' AND source_type = 'rental' AND end_at > ?", id, now)) {
        throw conflict('ASSET_BOOKED', 'Thiết bị còn đơn đặt sắp tới, chưa chuyển chi nhánh được');
      }
      // Giờ máy chỉ sửa tay khi máy ở kho; khi đang cho thuê do biên bản cập nhật. Số lượng đổi qua điều chỉnh tồn.
      const meter = cur.state === 'on_rent' ? cur.meter_hours : input.meterHours;
      ctx.db.run(
        `UPDATE assets SET branch_id = ?, type_id = ?, code = ?, serial = ?, serial_normalized = ?, search_text = ?, brand = ?, model = ?, year = ?, meter_hours = ?, fuel_pct = ?,
           purchase_cost_minor = ?, purchased_at = ?, last_service_at = COALESCE(?, last_service_at), last_service_meter = COALESCE(?, last_service_meter), note = ?, updated_at = ? WHERE id = ?`,
        input.branchId,
        input.typeId,
        code ?? cur.code,
        serial,
        serialN,
        search(code ?? cur.code),
        input.brand ?? null,
        input.model ?? null,
        input.year ?? null,
        meter,
        cur.state === 'on_rent' ? cur.fuel_pct : input.fuelPct,
        input.purchaseCostMinor ?? null,
        input.purchasedAt ?? null,
        input.lastServiceAt ?? null,
        input.lastServiceMeter ?? null,
        input.note ?? null,
        now,
        id,
      );
      ctx.audit(actor, 'asset.update', 'asset', id, { serial, meterBefore: cur.meter_hours, meterAfter: meter });
    }
    return id;
  });
}

/** Nhập thêm / ghi giảm hàng theo số lượng (có lý do). Không giảm dưới số đang giữ lịch trong tương lai. */
export function adjustQty(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof AssetQtyInput>): void {
  ctx.db.tx(() => {
    const a = getAsset(ctx, actor, id);
    if (a.tracking !== 'bulk') throw badRequest('Chỉ hàng theo số lượng mới điều chỉnh tồn');
    const next = a.quantity + input.delta;
    if (next < 0) throw badRequest('Số lượng không được âm');
    if (input.delta < 0) {
      const now = ctx.now();
      const need = availableQty(ctx, id, now, now + 365 * 86_400_000, { bufferMs: 0 });
      if (need.available < -input.delta) throw conflict('QTY_IN_USE', `Chỉ giảm được tối đa ${need.available} (phần còn lại đang cho thuê hoặc đã đặt)`);
    }
    ctx.db.run('UPDATE assets SET quantity = ?, updated_at = ? WHERE id = ?', next, ctx.now(), id);
    ctx.db.run('INSERT INTO asset_qty_moves(id, asset_id, delta, reason, created_by, created_at) VALUES (?,?,?,?,?,?)', uuidv7(), id, input.delta, input.reason, actor.userId, ctx.now());
    ctx.audit(actor, 'asset.qty', 'asset', id, input);
  });
}

/** Ghi giảm tồn do mất / thanh lý (gọi trong transaction). */
export function writeOffQty(ctx: AppContext, actor: Actor | null, assetId: string, qty: number, reason: string, source?: { type: string; id: string }): void {
  if (qty <= 0) return;
  ctx.db.run('UPDATE assets SET quantity = MAX(0, quantity - ?), updated_at = ? WHERE id = ?', qty, ctx.now(), assetId);
  ctx.db.run(
    'INSERT INTO asset_qty_moves(id, asset_id, delta, reason, source_type, source_id, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)',
    uuidv7(),
    assetId,
    -qty,
    reason,
    source?.type ?? null,
    source?.id ?? null,
    actor?.userId ?? null,
    ctx.now(),
  );
}

/**
 * Ngừng khai thác / khai thác lại / khóa không đạt an toàn (BR-24), có lý do.
 * Mở khóa an toàn (unsafe → ready) cần quyền bảo dưỡng.
 */
export function setAssetState(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof AssetStateInput>): void {
  ctx.db.tx(() => {
    const a = getAsset(ctx, actor, id);
    if (input.state === 'retired') {
      if (a.state === 'on_rent' || a.qtyOut > 0) throw conflict('ASSET_ON_RENT', 'Thiết bị đang cho thuê');
      if (ctx.db.get("SELECT 1 FROM asset_holds WHERE asset_id = ? AND status = 'active' AND end_at > ?", id, ctx.now())) {
        throw conflict('ASSET_BOOKED', 'Thiết bị còn lịch đặt hoặc bảo dưỡng, hãy chuyển hoặc hủy trước');
      }
    }
    if ((input.state === 'unsafe' || a.state === 'unsafe') && !actor.permissions.has('maintenance.write')) {
      throw conflict('FORBIDDEN', 'Khóa / mở khóa an toàn cần quyền kỹ thuật');
    }
    if (input.state === 'ready' && a.state === 'maintenance' && ctx.db.get("SELECT 1 FROM maintenance_orders WHERE asset_id = ? AND status = 'in_progress'", id)) {
      throw conflict('MAINTENANCE_OPEN', 'Thiết bị đang có phiếu bảo dưỡng chưa xong');
    }
    if (input.state === 'ready' && a.state === 'on_rent') throw conflict('ASSET_ON_RENT', 'Thiết bị đang cho thuê');
    if (input.state === 'unsafe' && a.state === 'on_rent') throw conflict('ASSET_ON_RENT', 'Thiết bị đang ở sự kiện: thu hồi về (đánh dấu cần sửa) rồi mới khóa');
    ctx.db.run('UPDATE assets SET state = ?, state_reason = ?, updated_at = ? WHERE id = ?', input.state, input.state === 'ready' ? null : input.reason, ctx.now(), id);
    ctx.audit(actor, 'asset.state', 'asset', id, { from: a.state, to: input.state, reason: input.reason });
  });
}

export function saveAssetDoc(ctx: AppContext, actor: Actor, assetId: string, docId: string | null, input: z.infer<typeof AssetDocInput>): string {
  getAsset(ctx, actor, assetId);
  const now = ctx.now();
  return ctx.db.tx(() => {
    if (!docId) {
      docId = uuidv7();
      ctx.db.run(
        'INSERT INTO asset_documents(id, asset_id, doc_type, number, issued_at, expires_at, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
        docId,
        assetId,
        input.docType,
        input.number ?? null,
        input.issuedAt ?? null,
        input.expiresAt ?? null,
        input.note ?? null,
        now,
        now,
      );
    } else {
      const r = ctx.db.run(
        'UPDATE asset_documents SET doc_type = ?, number = ?, issued_at = ?, expires_at = ?, note = ?, updated_at = ? WHERE id = ? AND asset_id = ?',
        input.docType,
        input.number ?? null,
        input.issuedAt ?? null,
        input.expiresAt ?? null,
        input.note ?? null,
        now,
        docId,
        assetId,
      );
      if (!r.changes) throw notFound('Giấy tờ');
    }
    ctx.audit(actor, 'asset.doc', 'asset', assetId, input);
    return docId;
  });
}

export function deleteAssetDoc(ctx: AppContext, actor: Actor, assetId: string, docId: string): void {
  getAsset(ctx, actor, assetId);
  ctx.db.tx(() => {
    const d = ctx.db.get<Row>('SELECT * FROM asset_documents WHERE id = ? AND asset_id = ?', docId, assetId);
    if (!d) throw notFound('Giấy tờ');
    ctx.db.run('DELETE FROM asset_documents WHERE id = ?', docId);
    ctx.audit(actor, 'asset.doc_delete', 'asset', assetId, d);
  });
}

/** BR-08: loại bắt buộc kiểm định thì giấy kiểm định phải còn hạn tới hết thời gian thuê. Rỗng = đạt. */
export function docProblems(ctx: AppContext, assetId: string, untilAt: number): string[] {
  const t = ctx.db.get<Row>('SELECT t.inspection_required, a.code FROM assets a JOIN asset_types t ON t.id = a.type_id WHERE a.id = ?', assetId);
  if (!t?.inspection_required) return [];
  const docs = ctx.db.all<Row>("SELECT expires_at FROM asset_documents WHERE asset_id = ? AND doc_type = 'inspection'", assetId);
  if (!docs.length) return [`${t.code}: thiếu giấy kiểm định an toàn`];
  if (!docs.some((d) => d.expires_at === null || d.expires_at >= untilAt)) return [`${t.code}: kiểm định an toàn hết hạn trước khi trả`];
  return [];
}

/** BR-23: bảo dưỡng định kỳ theo ngày đến hạn trước khi trả → cần duyệt. Trả mô tả vấn đề hoặc null. */
export function serviceProblem(ctx: AppContext, assetId: string, untilAt: number): string | null {
  const a = getAsset(ctx, null, assetId);
  if (a.service.due) return `${a.code}: đã đến hạn bảo dưỡng định kỳ`;
  if (a.service.dueAt !== null && a.service.dueAt < untilAt) return `${a.code}: đến hạn bảo dưỡng định kỳ trong thời gian thuê`;
  return null;
}

/** Tìm thiết bị trống trong khoảng thời gian, kèm số lượng còn và báo giá một đơn vị (BR-02, BR-03, BR-04). */
export function availability(ctx: AppContext, actor: Actor, f: { startAt: number; endAt: number; billMs?: number; branchId?: string; typeId?: string; category?: string; q?: string }) {
  if (!(f.endAt > f.startAt)) throw badRequest('Hạn thu hồi phải sau giờ giao lắp');
  const list = listAssets(ctx, actor, { branchId: f.branchId, typeId: f.typeId, category: f.category, q: f.q }).filter((a) => a.state !== 'retired');
  const types = new Map(listTypes(ctx).map((t) => [t.id, t]));
  return list
    .filter((a) => canSeeBranch(actor, a.branchId))
    .map((a) => {
      const t = types.get(a.typeId)!;
      const av = availableQty(ctx, a.id, f.startAt, f.endAt);
      const blocked = a.state === 'unsafe';
      const price = rentalPrice(f.billMs ?? f.endAt - f.startAt, t);
      const svc = a.tracking === 'serial' ? serviceProblem(ctx, a.id, f.endAt) : null;
      return {
        asset: a,
        availableQty: blocked || !t.active ? 0 : av.available,
        available: !blocked && t.active && av.available > 0,
        conflicts: av.holds,
        docProblems: docProblems(ctx, a.id, f.endAt),
        serviceProblem: svc,
        quote: {
          ...price,
          depositMinor: t.depositMinor,
          hoursAllowance: t.hoursPerDay ? t.hoursPerDay * price.billedDays : null,
        },
      };
    })
    .sort((x, y) => Number(y.available) - Number(x.available));
}

export function getPhoto(ctx: AppContext, id: string): { mime: string; bytes: Uint8Array } {
  const r = ctx.db.get<Row>('SELECT mime, bytes FROM photos WHERE id = ? AND store_id = ?', id, ctx.storeId());
  if (!r) throw notFound('Ảnh');
  return { mime: r.mime, bytes: r.bytes };
}
