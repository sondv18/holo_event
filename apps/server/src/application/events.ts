// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệp vụ riêng của sự kiện: gói thiết bị (báo giá nhanh), đội kỹ thuật, xe, lịch giao lắp – vận hành –
// thu hồi (chống trùng đội / xe, nhân công theo ca), nghiệm thu trước sự kiện. Mã quy tắc BR-xx: docs/02-dac-ta.md.
import {
  crewOverlap,
  jobWindowProblem,
  laborAmount,
  laborShifts,
  JOB_KIND_LABELS,
  type JobKind,
  type PackageInput,
} from '@event/shared';
import type { z } from 'zod';
import type { CrewInput, JobInput, JobPatchInput, PackageExpandInput, VehicleInput, AcceptInput } from '@event/shared';
import type { Row } from '../db/database.ts';
import { canSeeBranch, requireBranch, requirePerm, type Actor, type AppContext } from '../core/context.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { listAssets } from './assets.ts';
import { availableQty } from './holds.ts';

// ---------------- Gói thiết bị
export function listPackages(ctx: AppContext) {
  const items = ctx.db.all<Row>(
    `SELECT i.package_id, i.type_id, i.qty, t.name AS type_name, t.unit, t.tracking, t.rate_day_minor FROM equipment_package_items i JOIN asset_types t ON t.id = i.type_id ORDER BY i.seq`,
  );
  return ctx.db.all<Row>('SELECT * FROM equipment_packages WHERE store_id = ? ORDER BY category, name', ctx.storeId()).map((p) => {
    const its = items
      .filter((i) => i.package_id === p.id)
      .map((i) => ({ typeId: i.type_id as string, typeName: i.type_name as string, unit: i.unit as string, tracking: i.tracking as string, qty: i.qty as number, rateDayMinor: i.rate_day_minor as number }));
    return {
      id: p.id as string,
      name: p.name as string,
      category: p.category as string,
      description: p.description as string | null,
      active: !!p.active,
      items: its,
      /** Giá tham khảo một ngày của cả gói */
      dayPriceMinor: its.reduce((a, i) => a + i.qty * i.rateDayMinor, 0),
    };
  });
}

export function savePackage(ctx: AppContext, actor: Actor, id: string | null, input: PackageInput): string {
  requirePerm(actor, 'assets.write');
  return ctx.db.tx(() => {
    const now = ctx.now();
    const typeIds = new Set<string>();
    for (const it of input.items) {
      if (typeIds.has(it.typeId)) throw badRequest('Một loại thiết bị chỉ xuất hiện một lần trong gói');
      typeIds.add(it.typeId);
      if (!ctx.db.get('SELECT 1 FROM asset_types WHERE id = ? AND store_id = ?', it.typeId, ctx.storeId())) throw notFound('Loại thiết bị');
    }
    if (!id) {
      id = uuidv7();
      ctx.db.run(
        'INSERT INTO equipment_packages(id, store_id, name, category, description, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',
        id,
        ctx.storeId(),
        input.name,
        input.category,
        input.description ?? null,
        input.active ? 1 : 0,
        now,
        now,
      );
    } else {
      const r = ctx.db.run(
        'UPDATE equipment_packages SET name = ?, category = ?, description = ?, active = ?, updated_at = ? WHERE id = ? AND store_id = ?',
        input.name,
        input.category,
        input.description ?? null,
        input.active ? 1 : 0,
        now,
        id,
        ctx.storeId(),
      );
      if (!r.changes) throw notFound('Gói thiết bị');
      ctx.db.run('DELETE FROM equipment_package_items WHERE package_id = ?', id);
    }
    input.items.forEach((it, i) => ctx.db.run('INSERT INTO equipment_package_items(package_id, type_id, qty, seq) VALUES (?,?,?,?)', id, it.typeId, it.qty, i + 1));
    ctx.audit(actor, 'package.save', 'package', id, { name: input.name, items: input.items });
    return id!;
  });
}

/**
 * BR-36: bung gói thành dòng thiết bị cụ thể còn trống trong khoảng khóa: hàng số lượng lấy từ kho còn nhiều
 * nhất; hàng serial lấy từng chiếc còn trống. Thiếu thì trả `shortages` (không tự giữ lịch).
 */
export function expandPackage(ctx: AppContext, actor: Actor, packageId: string, input: z.infer<typeof PackageExpandInput>) {
  const pkg = listPackages(ctx).find((p) => p.id === packageId);
  if (!pkg) throw notFound('Gói thiết bị');
  if (!pkg.active) throw conflict('PACKAGE_INACTIVE', 'Gói thiết bị đang ngừng dùng');
  if (!(input.endAt > input.startAt)) throw badRequest('Hạn thu hồi phải sau giờ giao lắp');
  const taken = new Map<string, number>();
  for (const t of input.taken) taken.set(t.assetId, (taken.get(t.assetId) ?? 0) + t.qty);
  const lines: { assetId: string; assetCode: string; typeName: string; qty: number }[] = [];
  const shortages: { typeName: string; need: number; got: number }[] = [];
  let branchId = input.branchId ?? actor.branchId ?? null;
  for (const it of pkg.items) {
    let need = it.qty * input.times;
    const need0 = need;
    const assets = listAssets(ctx, actor, { typeId: it.typeId, branchId: branchId ?? undefined })
      .filter((a) => a.state !== 'retired' && a.state !== 'unsafe' && canSeeBranch(actor, a.branchId))
      .map((a) => ({ a, free: availableQty(ctx, a.id, input.startAt, input.endAt).available - (taken.get(a.id) ?? 0) }))
      .filter((x) => x.free > 0)
      .sort((x, y) => y.free - x.free || x.a.code.localeCompare(y.a.code));
    for (const { a, free } of assets) {
      if (need <= 0) break;
      if (branchId && a.branchId !== branchId) continue;
      branchId = a.branchId;
      const q = it.tracking === 'serial' ? 1 : Math.min(free, need);
      lines.push({ assetId: a.id, assetCode: a.code, typeName: it.typeName, qty: q });
      taken.set(a.id, (taken.get(a.id) ?? 0) + q);
      need -= q;
    }
    if (need > 0) shortages.push({ typeName: it.typeName, need: need0, got: need0 - need });
  }
  return { packageId: pkg.id, packageName: pkg.name, lines, shortages };
}

// ---------------- Đội kỹ thuật & xe
export function listCrews(ctx: AppContext) {
  return ctx.db.all<Row>('SELECT * FROM crews WHERE store_id = ? ORDER BY active DESC, name', ctx.storeId()).map((c) => ({
    id: c.id as string,
    name: c.name as string,
    leaderName: c.leader_name as string | null,
    phone: c.phone as string | null,
    members: c.members as number,
    branchId: c.branch_id as string | null,
    active: !!c.active,
  }));
}

export function saveCrew(ctx: AppContext, actor: Actor, id: string | null, input: z.infer<typeof CrewInput>): string {
  requirePerm(actor, 'jobs.write');
  return ctx.db.tx(() => {
    const now = ctx.now();
    if (!id) {
      id = uuidv7();
      ctx.db.run(
        'INSERT INTO crews(id, store_id, branch_id, name, leader_name, phone, members, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        id,
        ctx.storeId(),
        input.branchId ?? null,
        input.name,
        input.leaderName ?? null,
        input.phone ?? null,
        input.members,
        input.active ? 1 : 0,
        now,
        now,
      );
    } else {
      const r = ctx.db.run(
        'UPDATE crews SET branch_id = ?, name = ?, leader_name = ?, phone = ?, members = ?, active = ?, updated_at = ? WHERE id = ? AND store_id = ?',
        input.branchId ?? null,
        input.name,
        input.leaderName ?? null,
        input.phone ?? null,
        input.members,
        input.active ? 1 : 0,
        now,
        id,
        ctx.storeId(),
      );
      if (!r.changes) throw notFound('Đội kỹ thuật');
    }
    ctx.audit(actor, 'crew.save', 'crew', id, input);
    return id!;
  });
}

export function listVehicles(ctx: AppContext) {
  return ctx.db.all<Row>('SELECT * FROM vehicles WHERE store_id = ? ORDER BY active DESC, plate', ctx.storeId()).map((v) => ({
    id: v.id as string,
    plate: v.plate as string,
    name: v.name as string | null,
    capacityKg: v.capacity_kg as number,
    branchId: v.branch_id as string | null,
    active: !!v.active,
  }));
}

export function saveVehicle(ctx: AppContext, actor: Actor, id: string | null, input: z.infer<typeof VehicleInput>): string {
  requirePerm(actor, 'jobs.write');
  return ctx.db.tx(() => {
    const now = ctx.now();
    const plate = input.plate.toUpperCase().replace(/\s+/g, '');
    const dup = ctx.db.get<Row>('SELECT id FROM vehicles WHERE store_id = ? AND plate = ?', ctx.storeId(), plate);
    if (dup && dup.id !== id) throw conflict('DUPLICATE_PLATE', `Biển số ${plate} đã có`);
    if (!id) {
      id = uuidv7();
      ctx.db.run(
        'INSERT INTO vehicles(id, store_id, branch_id, plate, name, capacity_kg, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
        id,
        ctx.storeId(),
        input.branchId ?? null,
        plate,
        input.name ?? null,
        input.capacityKg,
        input.active ? 1 : 0,
        now,
        now,
      );
    } else {
      const r = ctx.db.run(
        'UPDATE vehicles SET branch_id = ?, plate = ?, name = ?, capacity_kg = ?, active = ?, updated_at = ? WHERE id = ? AND store_id = ?',
        input.branchId ?? null,
        plate,
        input.name ?? null,
        input.capacityKg,
        input.active ? 1 : 0,
        now,
        id,
        ctx.storeId(),
      );
      if (!r.changes) throw notFound('Xe');
    }
    ctx.audit(actor, 'vehicle.save', 'vehicle', id, { ...input, plate });
    return id!;
  });
}

// ---------------- Lịch việc
const JOB_SELECT = `SELECT j.*, r.code AS rental_code, r.event_name, r.venue_name, r.site_address, r.branch_id, r.status AS rental_status,
   c.name AS crew_name, v.plate AS vehicle_plate, cu.name AS customer_name
 FROM event_jobs j JOIN rentals r ON r.id = j.rental_id JOIN customers cu ON cu.id = r.customer_id
 LEFT JOIN crews c ON c.id = j.crew_id LEFT JOIN vehicles v ON v.id = j.vehicle_id`;

function jobDto(j: Row) {
  return {
    id: j.id as string,
    rentalId: j.rental_id as string,
    rentalCode: j.rental_code as string,
    rentalStatus: j.rental_status as string,
    eventName: j.event_name as string,
    venueName: j.venue_name as string | null,
    siteAddress: j.site_address as string | null,
    customerName: j.customer_name as string,
    kind: j.kind as JobKind,
    status: j.status as 'planned' | 'done' | 'cancelled',
    startAt: j.start_at as number,
    endAt: j.end_at as number,
    crewId: j.crew_id as string | null,
    crewName: j.crew_name as string | null,
    vehicleId: j.vehicle_id as string | null,
    vehiclePlate: j.vehicle_plate as string | null,
    staffCount: j.staff_count as number,
    shifts: j.shifts as number,
    billable: !!j.billable,
    shiftRateMinor: j.shift_rate_minor as number,
    laborMinor: j.labor_minor as number,
    laborCostMinor: j.labor_cost_minor as number,
    vehicleCostMinor: j.vehicle_cost_minor as number,
    note: j.note as string | null,
    doneAt: j.done_at as number | null,
    cancelReason: j.cancel_reason as string | null,
  };
}
export type JobDto = ReturnType<typeof jobDto>;

export function jobsOfRental(ctx: AppContext, rentalId: string): JobDto[] {
  return ctx.db.all<Row>(`${JOB_SELECT} WHERE j.rental_id = ? ORDER BY j.start_at, j.id`, rentalId).map(jobDto);
}

/** Lịch việc trong khoảng thời gian (màn Lịch giao lắp), kèm cảnh báo thiếu đội / xe. */
export function listJobs(ctx: AppContext, actor: Actor, f: { from: number; to: number; crewId?: string; vehicleId?: string; includeCancelled?: boolean }) {
  const where = ['j.store_id = ?', 'j.start_at < ?', 'j.end_at > ?'];
  const p: any[] = [ctx.storeId(), f.to, f.from];
  if (!f.includeCancelled) where.push("j.status <> 'cancelled'");
  if (f.crewId) {
    where.push('j.crew_id = ?');
    p.push(f.crewId);
  }
  if (f.vehicleId) {
    where.push('j.vehicle_id = ?');
    p.push(f.vehicleId);
  }
  if (actor.branchId) {
    where.push('r.branch_id = ?');
    p.push(actor.branchId);
  }
  return ctx.db.all<Row>(`${JOB_SELECT} WHERE ${where.join(' AND ')} ORDER BY j.start_at, j.id`, ...p).map(jobDto);
}

function windowOf(r: Row) {
  return { startAt: r.start_at as number, eventStartAt: r.event_start_at as number, eventEndAt: r.event_end_at as number, endAt: r.end_at as number };
}

/** BR-30: đội / xe không được có hai việc chồng giờ. Phải gọi trong transaction ghi. */
function assertResourcesFree(ctx: AppContext, job: { id?: string; startAt: number; endAt: number; crewId: string | null; vehicleId: string | null }) {
  const check = (col: 'crew_id' | 'vehicle_id', resId: string | null, what: string) => {
    if (!resId) return;
    const others = ctx.db.all<Row>(
      `SELECT j.id, j.kind, j.start_at, j.end_at, r.code FROM event_jobs j JOIN rentals r ON r.id = j.rental_id WHERE j.${col} = ? AND j.status <> 'cancelled' AND j.id <> ?`,
      resId,
      job.id ?? '',
    );
    const hit = others.find((o) => crewOverlap(job, { startAt: o.start_at, endAt: o.end_at }));
    if (hit) throw conflict('JOB_CONFLICT', `${what} đã có lịch ${JOB_KIND_LABELS[hit.kind as JobKind].toLowerCase()} ở đơn ${hit.code} trùng giờ`, { jobId: hit.id });
  };
  check('crew_id', job.crewId, 'Đội kỹ thuật');
  check('vehicle_id', job.vehicleId, 'Xe');
}

function assertActiveResource(ctx: AppContext, actor: Actor, crewId: string | null, vehicleId: string | null) {
  if (crewId) {
    const c = ctx.db.get<Row>('SELECT active, branch_id FROM crews WHERE id = ? AND store_id = ?', crewId, ctx.storeId());
    if (!c) throw notFound('Đội kỹ thuật');
    if (!c.active) throw conflict('CREW_INACTIVE', 'Đội kỹ thuật đã ngừng hoạt động');
    if (c.branch_id) requireBranch(actor, c.branch_id);
  }
  if (vehicleId) {
    const v = ctx.db.get<Row>('SELECT active, branch_id FROM vehicles WHERE id = ? AND store_id = ?', vehicleId, ctx.storeId());
    if (!v) throw notFound('Xe');
    if (!v.active) throw conflict('VEHICLE_INACTIVE', 'Xe đã ngừng hoạt động');
    if (v.branch_id) requireBranch(actor, v.branch_id);
  }
}

/** BR-32: cộng lại nhân công tính khách vào đơn. */
export function syncLabor(ctx: AppContext, rentalId: string): number {
  const s = ctx.db.get<Row>("SELECT COALESCE(SUM(labor_minor),0) AS s FROM event_jobs WHERE rental_id = ? AND status <> 'cancelled' AND billable = 1", rentalId)!.s as number;
  ctx.db.run('UPDATE rentals SET labor_minor = ? WHERE id = ?', s, rentalId);
  return s;
}

function priceJob(ctx: AppContext, staff: number, startAt: number, endAt: number, billable: boolean, vehicleId: string | null) {
  const hours = ctx.getSetting<number>('laborShiftHours', 8);
  const rate = ctx.getSetting<number>('laborShiftPriceMinor', 500_000);
  const cost = ctx.getSetting<number>('laborShiftCostMinor', 350_000);
  const dur = endAt - startAt;
  return {
    shifts: staff > 0 ? laborShifts(dur, hours) : 0,
    rate,
    cost,
    laborMinor: billable ? laborAmount(staff, dur, hours, rate) : 0,
    laborCostMinor: laborAmount(staff, dur, hours, cost),
    vehicleCostMinor: vehicleId ? ctx.getSetting<number>('vehicleTripCostMinor', 400_000) : 0,
  };
}

function rentalEvent(ctx: AppContext, actor: Actor, rentalId: string, kind: string, message: string, data?: unknown) {
  ctx.db.run(
    'INSERT INTO rental_events(id, rental_id, kind, message, data_json, created_by, created_at) VALUES (?,?,?,?,?,?,?)',
    uuidv7(),
    rentalId,
    kind,
    message,
    data === undefined ? null : JSON.stringify(data),
    actor.userId,
    ctx.now(),
  );
}

function loadRental(ctx: AppContext, actor: Actor, id: string): Row {
  const r = ctx.db.get<Row>('SELECT * FROM rentals WHERE id = ? AND store_id = ?', id, ctx.storeId());
  if (!r) throw notFound('Đơn sự kiện');
  requireBranch(actor, r.branch_id);
  return r;
}

export function createJob(ctx: AppContext, actor: Actor, input: z.infer<typeof JobInput>): JobDto {
  requirePerm(actor, 'jobs.write');
  const run = () => {
    const r = loadRental(ctx, actor, input.rentalId);
    if (!['quote', 'reserved', 'active'].includes(r.status)) throw conflict('BAD_STATUS', `Đơn ${r.code} đã thu hồi / đóng, không thêm lịch việc`);
    const wp = jobWindowProblem(input.kind, input, windowOf(r));
    if (wp) throw badRequest(wp);
    const crewId = input.crewId ?? null;
    const vehicleId = input.vehicleId ?? null;
    assertActiveResource(ctx, actor, crewId, vehicleId);
    const id = uuidv7();
    assertResourcesFree(ctx, { id, startAt: input.startAt, endAt: input.endAt, crewId, vehicleId });
    const pr = priceJob(ctx, input.staffCount, input.startAt, input.endAt, input.billable, vehicleId);
    const now = ctx.now();
    ctx.db.run(
      `INSERT INTO event_jobs(id, store_id, rental_id, kind, status, start_at, end_at, crew_id, vehicle_id, staff_count, shifts, billable, shift_rate_minor, shift_cost_minor,
         labor_minor, labor_cost_minor, vehicle_cost_minor, note, created_by, created_at, updated_at) VALUES (?,?,?,?,'planned',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      ctx.storeId(),
      r.id,
      input.kind,
      input.startAt,
      input.endAt,
      crewId,
      vehicleId,
      input.staffCount,
      pr.shifts,
      input.billable ? 1 : 0,
      pr.rate,
      pr.cost,
      pr.laborMinor,
      pr.laborCostMinor,
      pr.vehicleCostMinor,
      input.note ?? null,
      actor.userId,
      now,
      now,
    );
    syncLabor(ctx, r.id);
    rentalEvent(ctx, actor, r.id, 'job', `Lên lịch ${JOB_KIND_LABELS[input.kind].toLowerCase()}`, { jobId: id, staff: input.staffCount, shifts: pr.shifts, laborMinor: pr.laborMinor });
    ctx.audit(actor, 'job.create', 'job', id, { rentalId: r.id, kind: input.kind, crewId, vehicleId, staff: input.staffCount });
    return id;
  };
  let id: string;
  if (input.clientKey) {
    id = ctx.db.tx(() => {
      const prev = ctx.db.get<Row>("SELECT result_json FROM idempotency_keys WHERE key = ? AND scope = 'job.create'", input.clientKey);
      if (prev) return JSON.parse(prev.result_json) as string;
      const x = run();
      ctx.db.run("INSERT INTO idempotency_keys(key, scope, result_json, created_at) VALUES (?, 'job.create', ?, ?)", input.clientKey, JSON.stringify(x), ctx.now());
      return x;
    });
  } else id = ctx.db.tx(run);
  return getJob(ctx, id);
}

export function getJob(ctx: AppContext, id: string): JobDto {
  const j = ctx.db.get<Row>(`${JOB_SELECT} WHERE j.id = ? AND j.store_id = ?`, id, ctx.storeId());
  if (!j) throw notFound('Lịch việc');
  return jobDto(j);
}

export function updateJob(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof JobPatchInput>): JobDto {
  requirePerm(actor, 'jobs.write');
  ctx.db.tx(() => {
    const j = ctx.db.get<Row>('SELECT * FROM event_jobs WHERE id = ? AND store_id = ?', id, ctx.storeId());
    if (!j) throw notFound('Lịch việc');
    if (j.status !== 'planned') throw conflict('BAD_STATUS', 'Chỉ sửa được lịch việc chưa xong');
    const r = loadRental(ctx, actor, j.rental_id);
    const next = {
      startAt: input.startAt ?? (j.start_at as number),
      endAt: input.endAt ?? (j.end_at as number),
      crewId: input.crewId !== undefined ? input.crewId : (j.crew_id as string | null),
      vehicleId: input.vehicleId !== undefined ? input.vehicleId : (j.vehicle_id as string | null),
      staff: input.staffCount ?? (j.staff_count as number),
      billable: input.billable ?? !!j.billable,
    };
    const wp = jobWindowProblem(j.kind, next, windowOf(r));
    if (wp) throw badRequest(wp);
    assertActiveResource(ctx, actor, next.crewId, next.vehicleId);
    assertResourcesFree(ctx, { id, ...next });
    const pr = priceJob(ctx, next.staff, next.startAt, next.endAt, next.billable, next.vehicleId);
    if (pr.laborMinor !== j.labor_minor && r.status !== 'quote' && !input.reason?.trim()) throw badRequest('Cần nhập lý do sửa nhân công');
    ctx.db.run(
      `UPDATE event_jobs SET start_at = ?, end_at = ?, crew_id = ?, vehicle_id = ?, staff_count = ?, shifts = ?, billable = ?, shift_rate_minor = ?, shift_cost_minor = ?,
         labor_minor = ?, labor_cost_minor = ?, vehicle_cost_minor = ?, note = ?, updated_at = ? WHERE id = ?`,
      next.startAt,
      next.endAt,
      next.crewId,
      next.vehicleId,
      next.staff,
      pr.shifts,
      next.billable ? 1 : 0,
      pr.rate,
      pr.cost,
      pr.laborMinor,
      pr.laborCostMinor,
      pr.vehicleCostMinor,
      input.note !== undefined ? input.note : j.note,
      ctx.now(),
      id,
    );
    syncLabor(ctx, r.id);
    rentalEvent(ctx, actor, r.id, 'job', `Sửa lịch ${JOB_KIND_LABELS[j.kind as JobKind].toLowerCase()}${input.reason ? `: ${input.reason}` : ''}`, { jobId: id });
    ctx.audit(actor, 'job.update', 'job', id, { input, reason: input.reason ?? null });
  });
  return getJob(ctx, id);
}

export function completeJob(ctx: AppContext, actor: Actor, id: string): JobDto {
  requirePerm(actor, 'jobs.complete');
  ctx.db.tx(() => {
    const j = ctx.db.get<Row>('SELECT * FROM event_jobs WHERE id = ? AND store_id = ?', id, ctx.storeId());
    if (!j) throw notFound('Lịch việc');
    loadRental(ctx, actor, j.rental_id);
    if (j.status === 'done') return;
    if (j.status !== 'planned') throw conflict('BAD_STATUS', 'Lịch việc đã hủy');
    ctx.db.run("UPDATE event_jobs SET status = 'done', done_at = ?, done_by = ?, updated_at = ? WHERE id = ?", ctx.now(), actor.userId, ctx.now(), id);
    rentalEvent(ctx, actor, j.rental_id, 'job', `Xong ${JOB_KIND_LABELS[j.kind as JobKind].toLowerCase()}`, { jobId: id });
    ctx.audit(actor, 'job.complete', 'job', id);
  });
  return getJob(ctx, id);
}

export function cancelJob(ctx: AppContext, actor: Actor, id: string, reason: string): JobDto {
  requirePerm(actor, 'jobs.write');
  ctx.db.tx(() => {
    const j = ctx.db.get<Row>('SELECT * FROM event_jobs WHERE id = ? AND store_id = ?', id, ctx.storeId());
    if (!j) throw notFound('Lịch việc');
    loadRental(ctx, actor, j.rental_id);
    if (j.status !== 'planned') throw conflict('BAD_STATUS', 'Chỉ hủy được lịch việc chưa xong');
    ctx.db.run("UPDATE event_jobs SET status = 'cancelled', cancel_reason = ?, updated_at = ? WHERE id = ?", reason, ctx.now(), id);
    syncLabor(ctx, j.rental_id);
    rentalEvent(ctx, actor, j.rental_id, 'job', `Hủy lịch ${JOB_KIND_LABELS[j.kind as JobKind].toLowerCase()}: ${reason}`, { jobId: id });
    ctx.audit(actor, 'job.cancel', 'job', id, { reason });
  });
  return getJob(ctx, id);
}

/** Hủy các lịch việc chưa xong khi đơn bị hủy. */
export function cancelJobsOfRental(ctx: AppContext, rentalId: string, reason: string) {
  ctx.db.run("UPDATE event_jobs SET status = 'cancelled', cancel_reason = ?, updated_at = ? WHERE rental_id = ? AND status = 'planned'", reason, ctx.now(), rentalId);
  syncLabor(ctx, rentalId);
}

/** Kiểm tra lịch việc còn nằm trong khoảng khóa mới của đơn (khi sửa giờ / kéo dài sự kiện). */
export function assertJobsFit(ctx: AppContext, w: { startAt: number; eventStartAt: number; eventEndAt: number; endAt: number }, rentalId: string) {
  for (const j of ctx.db.all<Row>("SELECT kind, start_at, end_at FROM event_jobs WHERE rental_id = ? AND status = 'planned'", rentalId)) {
    const p = jobWindowProblem(j.kind, { startAt: j.start_at, endAt: j.end_at }, w);
    if (p) throw conflict('JOB_OUTSIDE', `Lịch ${JOB_KIND_LABELS[j.kind as JobKind].toLowerCase()} không còn hợp lệ: ${p}. Hãy sửa lịch việc trước`);
  }
}

// ---------------- Nghiệm thu
/** BR-33: nghiệm thu lắp đặt với khách trước giờ sự kiện, chỉ khi đơn đang diễn ra (đã giao lắp). */
export function acceptRental(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof AcceptInput>) {
  requirePerm(actor, 'rentals.handover');
  ctx.db.tx(() => {
    const r = loadRental(ctx, actor, id);
    if (r.status !== 'active') throw conflict('BAD_STATUS', 'Chỉ nghiệm thu được đơn đã giao lắp');
    if (r.accepted_at) throw conflict('ALREADY_ACCEPTED', 'Đơn đã nghiệm thu');
    const pending = ctx.db.get<Row>("SELECT COUNT(*) AS n FROM rental_lines WHERE rental_id = ? AND status = 'reserved'", id)!.n as number;
    if (pending > 0) throw conflict('NOT_ALL_OUT', 'Còn thiết bị chưa giao lắp');
    const now = ctx.now();
    ctx.db.run('UPDATE rentals SET accepted_at = ?, accepted_by = ?, acceptance_signer = ?, acceptance_note = ?, updated_at = ? WHERE id = ?', now, actor.userId, input.signedBy, input.note ?? null, now, id);
    rentalEvent(ctx, actor, id, 'accept', `Nghiệm thu với ${input.signedBy}${now > r.event_start_at ? ' (sau giờ bắt đầu sự kiện)' : ''}`, { late: now > r.event_start_at });
    ctx.audit(actor, 'rental.accept', 'rental', id, { signedBy: input.signedBy, late: now > r.event_start_at });
  });
}
