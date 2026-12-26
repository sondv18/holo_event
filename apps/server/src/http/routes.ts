// SPDX-License-Identifier: GPL-3.0-or-later
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  ASSET_STATE_LABELS,
  AcceptInput,
  ApproveInput,
  CrewInput,
  JOB_KIND_LABELS,
  JobInput,
  JobPatchInput,
  PackageExpandInput,
  PackageInput,
  VehicleInput,
  AssetDocInput,
  AssetInput,
  AssetQtyInput,
  AssetStateInput,
  AssetTypeInput,
  BranchInput,
  ChangePasswordInput,
  ChargeInput,
  CollateralInput,
  CustomerInput,
  DebtPaymentInput,
  ExtendInput,
  HandoverInput,
  IncidentInput,
  LoginInput,
  MaintenanceDoneInput,
  MaintenanceInput,
  RENTAL_STATUS_LABELS,
  ReasonInput,
  RentalCreateInput,
  RentalPatchInput,
  RentalPaymentInput,
  ReturnInput,
  SettleInput,
  SetupInput,
  ShiftCloseInput,
  ShiftOpenInput,
  StoreSettingsInput,
  SwapInput,
  UserInput,
  businessDate,
  startOfBusinessDay,
  zonedDateToEpoch,
  type Permission,
  buildVietQr,
  translate,
  translateMessage,
  type Lang,
} from '@event/shared';
import type { Actor, AppContext } from '../core/context.ts';
import { requirePerm } from '../core/context.ts';
import { AppError, badRequest, forbidden } from '../core/errors.ts';
import { safeEqual } from '../core/security.ts';
import { SESSION_COOKIE, reqLang } from './app.ts';
import * as auth from '../application/auth.ts';
import { resetTopPassword, topAccounts } from '../application/recovery.ts';
import * as assets from '../application/assets.ts';
import * as holds from '../application/holds.ts';
import * as rentals from '../application/rentals.ts';
import * as events from '../application/events.ts';
import * as maintenance from '../application/maintenance.ts';
import * as partners from '../application/partners.ts';
import * as shifts from '../application/shifts.ts';
import * as reports from '../application/reports.ts';
import * as settings from '../application/settings.ts';
import * as backup from '../application/backup.ts';
import * as ordersExcel from '../application/ordersExcel.ts';
import * as io from '../application/io.ts';
import { writeLauncherConfig, checkForUpdate, diagnostics } from '../application/system.ts';
import { EXIT_INSTALL_UPDATE, prepareInstall, startUpdate, updateState } from '../application/selfUpdate.ts';

const LIMIT = z.object({ lineBp: z.number().int().min(0).max(10000).nullable(), orderBp: z.number().int().min(0).max(10000).nullable(), maxOrderMinor: z.number().int().min(0).nullable() });
const DISCOUNT_LIMITS = z.object({ admin: LIMIT, manager: LIMIT, agent: LIMIT, technician: LIMIT });

function nextDay(d: string): string {
  const s = d.replace(/-/g, '');
  const t = new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)) + 1));
  return `${t.getUTCFullYear()}${String(t.getUTCMonth() + 1).padStart(2, '0')}${String(t.getUTCDate()).padStart(2, '0')}`;
}

export async function registerRoutes(app: FastifyInstance, ctx: AppContext, opts: { port: number }): Promise<void> {
  /** Đóng máy chủ sau khi trả lời xong; launcher đọc mã thoát để biết việc tiếp theo. */
  const exitSoon = (code: number) => {
    if (ctx.opts.exit) return ctx.opts.exit(code);
    setTimeout(() => {
      app.close().finally(() => {
        ctx.db.close();
        process.exit(code);
      });
    }, 100);
  };
  const A = (req: FastifyRequest): Actor => req.actor!;
  const need = (req: FastifyRequest, p: Permission) => requirePerm(A(req), p);
  const q = (req: FastifyRequest) => req.query as Record<string, string | undefined>;
  const p = (req: FastifyRequest) => req.params as Record<string, string>;
  const approval = (req: FastifyRequest) => (req.headers['x-approval-token'] as string | undefined) ?? null;
  const range = (req: FastifyRequest) => {
    const tz = ctx.tz();
    const today = businessDate(ctx.now(), tz);
    const from = q(req).from ?? today;
    const to = q(req).to ?? from;
    if (!/^\d{4}-?\d{2}-?\d{2}$/.test(from) || !/^\d{4}-?\d{2}-?\d{2}$/.test(to)) throw badRequest('Khoảng ngày không hợp lệ');
    return { from: zonedDateToEpoch(from, tz), to: zonedDateToEpoch(nextDay(to), tz) };
  };
  const num = (v: string | undefined, d: number) => (v && /^\d+$/.test(v) ? Number(v) : d);
  const send = async (reply: any, buf: Buffer | string, filename: string, type: string) =>
    reply.header('Content-Type', type).header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`).send(buf);
  /** Tên file tải về theo ngôn ngữ (khóa từ điển là tên gốc tiếng Việt không dấu). */
  const fname = (lang: Lang, viName: string) => translate(lang, viName);

  const base = '/api/v1';

  // ---------- Health / setup / auth
  app.get(`${base}/health/ready`, async () => ({
    ok: true,
    version: ctx.opts.version,
    setup: auth.isSetupDone(ctx),
    schema: ctx.db.schemaVersion(),
    clockWarning: auth.isSetupDone(ctx) ? ctx.clockWarning() : null,
  }));
  app.get(`${base}/setup/status`, async () => ({
    setup: auth.isSetupDone(ctx),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    mode: ctx.isServer ? 'server' : 'desktop',
    needSetupToken: ctx.isServer && !auth.isSetupDone(ctx),
  }));
  app.post(`${base}/setup`, async (req) => {
    const input = SetupInput.parse(req.body);
    if (ctx.opts.server && !auth.isSetupDone(ctx) && !safeEqual(input.setupToken ?? '', ctx.opts.server.setupToken)) {
      throw new AppError(403, 'BAD_SETUP_TOKEN', 'Mã khởi tạo không đúng. Xem mã trong nhật ký máy chủ (docker compose logs event).');
    }
    auth.runSetup(ctx, input);
    writeLauncherConfig(ctx);
    if (ctx.opts.server) fs.rmSync(path.join(ctx.opts.dataDir, 'setup-token.txt'), { force: true });
    return { ok: true };
  });

  app.post(`${base}/auth/login`, async (req, reply) => {
    auth.requireSetup(ctx);
    const input = LoginInput.parse(req.body);
    const r = auth.login(ctx, input.username, input.password, req.ip);
    reply.setCookie(SESSION_COOKIE, r.token, { httpOnly: true, sameSite: 'strict', path: '/', secure: !!ctx.opts.server?.secureCookie });
    return { ok: true };
  });
  app.post(`${base}/auth/logout`, async (req, reply) => {
    auth.logout(ctx, A(req));
    reply.clearCookie(SESSION_COOKIE, { path: '/', secure: !!ctx.opts.server?.secureCookie });
    return { ok: true };
  });
  app.get(`${base}/auth/me`, async (req) => {
    const a = A(req);
    const store = ctx.store()!;
    return {
      user: {
        id: a.userId,
        username: a.username,
        fullName: a.fullName,
        role: a.role,
        branchId: a.branchId,
        branchName: a.branchId ? ((ctx.db.get<{ name: string }>('SELECT name FROM branches WHERE id = ?', a.branchId)?.name ?? null) as string | null) : null,
      },
      permissions: [...a.permissions],
      csrfToken: req.csrf,
      store: { id: store.id, name: store.name, timezone: store.timezone },
    };
  });
  app.post(`${base}/auth/approve`, async (req) => {
    const input = ApproveInput.parse(req.body);
    return auth.approve(ctx, input.username, input.pin, input.permission);
  });
  app.get(`${base}/auth/approvers`, async (req) => auth.approvers(ctx, String(q(req).permission ?? '')));
  app.post(`${base}/auth/change-password`, async (req) => {
    const input = ChangePasswordInput.parse(req.body);
    auth.changePassword(ctx, A(req), input.oldPassword, input.newPassword);
    return { ok: true };
  });

  // ---------- Users
  app.get(`${base}/admin/users`, async (req) => {
    need(req, 'users.manage');
    return auth.listUsers(ctx);
  });
  app.post(`${base}/admin/users`, async (req) => {
    need(req, 'users.manage');
    return { id: auth.saveUser(ctx, A(req), null, UserInput.parse(req.body)) };
  });
  app.put(`${base}/admin/users/:id`, async (req) => {
    need(req, 'users.manage');
    return { id: auth.saveUser(ctx, A(req), p(req).id!, UserInput.parse(req.body)) };
  });

  // ---------- Settings
  app.get(`${base}/settings`, async () => settings.getStoreSettings(ctx));
  app.put(`${base}/settings`, async (req) => {
    need(req, 'settings.manage');
    settings.saveStoreSettings(ctx, A(req), StoreSettingsInput.parse(req.body));
    writeLauncherConfig(ctx);
    return settings.getStoreSettings(ctx);
  });
  app.get(`${base}/settings/vietqr-test`, async (req) => {
    need(req, 'settings.manage');
    const bin = ctx.getSetting<string | null>('bankBin', null);
    const acc = ctx.getSetting<string | null>('bankAccountNo', null);
    if (!bin || !acc) throw new AppError(409, 'BANK_NOT_CONFIGURED', 'Chưa cấu hình tài khoản ngân hàng');
    return { payload: buildVietQr({ bankBin: bin, accountNo: acc, amountMinor: 10000, content: 'TT THU QR' }) };
  });
  app.get(`${base}/settings/discount-limits`, async () => settings.getDiscountLimits(ctx));
  app.put(`${base}/settings/discount-limits`, async (req) => {
    need(req, 'settings.manage');
    settings.saveDiscountLimits(ctx, A(req), DISCOUNT_LIMITS.parse(req.body));
    return settings.getDiscountLimits(ctx);
  });

  // ---------- Chi nhánh
  app.get(`${base}/branches`, async () => assets.listBranches(ctx));
  app.post(`${base}/branches`, async (req) => {
    need(req, 'settings.manage');
    return { id: assets.saveBranch(ctx, A(req), null, BranchInput.parse(req.body)) };
  });
  app.put(`${base}/branches/:id`, async (req) => {
    need(req, 'settings.manage');
    return { id: assets.saveBranch(ctx, A(req), p(req).id!, BranchInput.parse(req.body)) };
  });

  // ---------- Loại thiết bị & thiết bị
  app.get(`${base}/asset-types`, async (req) => {
    need(req, 'assets.read');
    return assets.listTypes(ctx);
  });
  app.post(`${base}/asset-types`, async (req) => {
    need(req, 'assets.write');
    return assets.getType(ctx, assets.saveType(ctx, A(req), null, AssetTypeInput.parse(req.body)));
  });
  app.put(`${base}/asset-types/:id`, async (req) => {
    need(req, 'assets.write');
    return assets.getType(ctx, assets.saveType(ctx, A(req), p(req).id!, AssetTypeInput.parse(req.body)));
  });
  app.get(`${base}/assets`, async (req, reply) => {
    need(req, 'assets.read');
    const x = q(req);
    const items = assets.listAssets(ctx, A(req), { q: x.q, branchId: x.branchId, typeId: x.typeId, state: x.state, category: x.category });
    if (x.format) {
      const lang = reqLang(req);
      const sheet: reports.Sheet = {
        title: 'Danh sách thiết bị',
        columns: [
          { key: 'code', header: 'Mã thiết bị' },
          { key: 'serial', header: 'Số serial' },
          { key: 'typeName', header: 'Loại thiết bị' },
          { key: 'branchName', header: 'Chi nhánh' },
          { key: 'stateLabel', header: 'Trạng thái' },
          { key: 'quantity', header: 'Số lượng', type: 'number' },
          { key: 'qtyOut', header: 'Đang cho thuê', type: 'number' },
          { key: 'meterHours', header: 'Giờ máy', type: 'number' },
          { key: 'serviceHoursLeft', header: 'Còn tới bảo dưỡng (giờ)', type: 'number' },
          { key: 'serviceDueAt', header: 'Bảo dưỡng tới (ngày)', type: 'date' },
          { key: 'purchaseCostMinor', header: 'Nguyên giá', type: 'money' },
          { key: 'bookValueMinor', header: 'Giá trị còn lại', type: 'money' },
        ],
        rows: items.map((i) => ({ ...i, stateLabel: translate(lang, ASSET_STATE_LABELS[i.state]), serviceHoursLeft: i.service.hoursLeft, serviceDueAt: i.service.dueAt })),
      };
      return exportSheet(reply, sheet, x.format, fname(lang, 'danh-sach-thiet-bi'), lang);
    }
    return items;
  });
  app.get(`${base}/assets/:id`, async (req) => {
    need(req, 'assets.read');
    return assets.getAsset(ctx, A(req), p(req).id!);
  });
  app.post(`${base}/assets`, async (req) => {
    need(req, 'assets.write');
    return assets.getAsset(ctx, A(req), assets.saveAsset(ctx, A(req), null, AssetInput.parse(req.body)));
  });
  app.put(`${base}/assets/:id`, async (req) => {
    need(req, 'assets.write');
    return assets.getAsset(ctx, A(req), assets.saveAsset(ctx, A(req), p(req).id!, AssetInput.parse(req.body)));
  });
  app.post(`${base}/assets/:id/state`, async (req) => {
    // BR-24: khóa / mở khóa an toàn do kỹ thuật (maintenance.write); ngừng / khai thác lại cần assets.write
    const body = AssetStateInput.parse(req.body);
    const cur = assets.getAsset(ctx, A(req), p(req).id!);
    need(req, body.state === 'unsafe' || cur.state === 'unsafe' ? 'maintenance.write' : 'assets.write');
    assets.setAssetState(ctx, A(req), p(req).id!, AssetStateInput.parse(req.body));
    return assets.getAsset(ctx, A(req), p(req).id!);
  });
  app.post(`${base}/assets/:id/quantity`, async (req) => {
    need(req, 'assets.write');
    assets.adjustQty(ctx, A(req), p(req).id!, AssetQtyInput.parse(req.body));
    return assets.getAsset(ctx, A(req), p(req).id!);
  });
  app.post(`${base}/assets/:id/documents`, async (req) => {
    need(req, 'assets.write');
    assets.saveAssetDoc(ctx, A(req), p(req).id!, null, AssetDocInput.parse(req.body));
    return assets.getAsset(ctx, A(req), p(req).id!);
  });
  app.put(`${base}/assets/:id/documents/:docId`, async (req) => {
    need(req, 'assets.write');
    assets.saveAssetDoc(ctx, A(req), p(req).id!, p(req).docId!, AssetDocInput.parse(req.body));
    return assets.getAsset(ctx, A(req), p(req).id!);
  });
  app.delete(`${base}/assets/:id/documents/:docId`, async (req) => {
    need(req, 'assets.write');
    assets.deleteAssetDoc(ctx, A(req), p(req).id!, p(req).docId!);
    return assets.getAsset(ctx, A(req), p(req).id!);
  });
  const timeRange = (req: FastifyRequest) => {
    const x = q(req);
    const startAt = Number(x.startAt);
    const endAt = Number(x.endAt);
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) throw badRequest('Khoảng thời gian không hợp lệ');
    if (endAt - startAt > 400 * 86_400_000) throw badRequest('Khoảng thời gian quá dài');
    return { startAt, endAt };
  };
  app.get(`${base}/availability`, async (req) => {
    need(req, 'rentals.read');
    const x = q(req);
    const billMs = x.eventStartAt && x.eventEndAt ? Number(x.eventEndAt) - Number(x.eventStartAt) : undefined;
    return assets.availability(ctx, A(req), { ...timeRange(req), billMs: billMs && billMs > 0 ? billMs : undefined, branchId: x.branchId, typeId: x.typeId, category: x.category, q: x.q });
  });
  app.get(`${base}/calendar`, async (req) => {
    need(req, 'rentals.read');
    const x = q(req);
    const r = timeRange(req);
    return holds.calendar(ctx, r.startAt, r.endAt, { branchId: A(req).branchId ?? x.branchId, typeId: x.typeId, category: x.category });
  });
  app.get(`${base}/photos/:id`, async (req, reply) => {
    need(req, 'rentals.read');
    const ph = assets.getPhoto(ctx, p(req).id!);
    return reply.header('Content-Type', ph.mime).header('Cache-Control', 'private, max-age=86400').send(Buffer.from(ph.bytes));
  });

  // ---------- Đơn thuê
  app.get(`${base}/rentals`, async (req, reply) => {
    need(req, 'rentals.read');
    const x = q(req);
    const hasRange = !!(x.from || x.to);
    const r = hasRange ? range(req) : null;
    const f: rentals.RentalFilter = {
      q: x.q,
      status: x.status,
      branchId: x.branchId,
      assetId: x.assetId,
      customerId: x.customerId,
      view: x.view,
      from: r?.from,
      to: r?.to,
      limit: x.format ? 5000 : num(x.limit, 100),
      offset: num(x.offset, 0),
    };
    const data = rentals.listRentals(ctx, A(req), f);
    if (x.format) {
      const lang = reqLang(req);
      const sheet: reports.Sheet = {
        title: 'Đơn sự kiện',
        columns: [
          { key: 'code', header: 'Số hợp đồng' },
          { key: 'eventName', header: 'Sự kiện' },
          { key: 'statusLabel', header: 'Trạng thái' },
          { key: 'branchName', header: 'Chi nhánh' },
          { key: 'customerName', header: 'Khách hàng' },
          { key: 'customerPhone', header: 'SĐT' },
          { key: 'items', header: 'Thiết bị' },
          { key: 'venueName', header: 'Địa điểm' },
          { key: 'siteAddress', header: 'Địa chỉ' },
          { key: 'eventStartAt', header: 'Bắt đầu sự kiện', type: 'datetime' },
          { key: 'eventEndAt', header: 'Kết thúc sự kiện', type: 'datetime' },
          { key: 'startAt', header: 'Giao lắp', type: 'datetime' },
          { key: 'endAt', header: 'Hạn thu hồi', type: 'datetime' },
          { key: 'actualEndAt', header: 'Thu hồi xong', type: 'datetime' },
          { key: 'totalMinor', header: 'Tổng tiền', type: 'money' },
          { key: 'paidMinor', header: 'Đã thanh toán', type: 'money' },
          { key: 'balanceMinor', header: 'Còn lại', type: 'money' },
          { key: 'depositHeldMinor', header: 'Cọc đang giữ', type: 'money' },
        ],
        rows: data.items.map((i) => ({ ...i, statusLabel: translate(lang, RENTAL_STATUS_LABELS[i.status]) })),
      };
      return exportSheet(reply, sheet, x.format, fname(lang, 'don-su-kien'), lang);
    }
    return data;
  });
  app.get(`${base}/rentals/:id`, async (req) => {
    need(req, 'rentals.read');
    return rentals.getRental(ctx, A(req), p(req).id!);
  });
  app.post(`${base}/rentals`, async (req) => {
    need(req, 'rentals.create');
    const r = rentals.createRental(ctx, A(req), RentalCreateInput.parse(req.body), approval(req));
    return rentals.getRental(ctx, A(req), r.id);
  });
  app.patch(`${base}/rentals/:id`, async (req) => {
    need(req, 'rentals.create');
    return rentals.updateRental(ctx, A(req), p(req).id!, RentalPatchInput.parse(req.body), approval(req));
  });
  app.post(`${base}/rentals/:id/confirm`, async (req) => {
    need(req, 'rentals.create');
    return rentals.confirmRental(ctx, A(req), p(req).id!, approval(req));
  });
  app.post(`${base}/rentals/:id/cancel`, async (req) => {
    need(req, 'rentals.create');
    return rentals.cancelRental(ctx, A(req), p(req).id!, ReasonInput.parse(req.body).reason, approval(req));
  });
  app.get(`${base}/rentals/:id/handover-checks`, async (req) => {
    need(req, 'rentals.read');
    return rentals.handoverChecks(ctx, A(req), p(req).id!);
  });
  app.post(`${base}/rentals/:id/handover`, { bodyLimit: 40 * 1024 * 1024 }, async (req) => {
    need(req, 'rentals.handover');
    return rentals.handover(ctx, A(req), p(req).id!, HandoverInput.parse(req.body), approval(req));
  });
  app.post(`${base}/rentals/:id/extend`, async (req) => {
    need(req, 'rentals.create');
    const input = ExtendInput.parse(req.body);
    return rentals.extendRental(ctx, A(req), p(req).id!, input.eventEndAt, input.reason, approval(req));
  });
  app.post(`${base}/rentals/:id/accept`, async (req) => {
    need(req, 'rentals.handover');
    return rentals.acceptRental(ctx, A(req), p(req).id!, AcceptInput.parse(req.body));
  });

  // ---------- Gói thiết bị, đội, xe, lịch việc
  app.get(`${base}/packages`, async (req) => {
    need(req, 'rentals.read');
    return events.listPackages(ctx);
  });
  app.post(`${base}/packages`, async (req) => ({ id: events.savePackage(ctx, A(req), null, PackageInput.parse(req.body)) }));
  app.put(`${base}/packages/:id`, async (req) => ({ id: events.savePackage(ctx, A(req), p(req).id!, PackageInput.parse(req.body)) }));
  app.post(`${base}/packages/:id/expand`, async (req) => {
    need(req, 'rentals.read');
    return events.expandPackage(ctx, A(req), p(req).id!, PackageExpandInput.parse(req.body));
  });
  app.get(`${base}/crews`, async (req) => {
    need(req, 'jobs.read');
    return events.listCrews(ctx);
  });
  app.post(`${base}/crews`, async (req) => ({ id: events.saveCrew(ctx, A(req), null, CrewInput.parse(req.body)) }));
  app.put(`${base}/crews/:id`, async (req) => ({ id: events.saveCrew(ctx, A(req), p(req).id!, CrewInput.parse(req.body)) }));
  app.get(`${base}/vehicles`, async (req) => {
    need(req, 'jobs.read');
    return events.listVehicles(ctx);
  });
  app.post(`${base}/vehicles`, async (req) => ({ id: events.saveVehicle(ctx, A(req), null, VehicleInput.parse(req.body)) }));
  app.put(`${base}/vehicles/:id`, async (req) => ({ id: events.saveVehicle(ctx, A(req), p(req).id!, VehicleInput.parse(req.body)) }));
  app.get(`${base}/jobs`, async (req, reply) => {
    need(req, 'jobs.read');
    const x = q(req);
    const r = range(req);
    const items = events.listJobs(ctx, A(req), { from: r.from, to: r.to, crewId: x.crewId, vehicleId: x.vehicleId, includeCancelled: x.cancelled === '1' });
    if (x.format) {
      const lang = reqLang(req);
      const sheet: reports.Sheet = {
        title: 'Lịch giao lắp',
        columns: [
          { key: 'kindLabel', header: 'Việc' },
          { key: 'startAt', header: 'Bắt đầu', type: 'datetime' },
          { key: 'endAt', header: 'Kết thúc', type: 'datetime' },
          { key: 'rentalCode', header: 'Số hợp đồng' },
          { key: 'eventName', header: 'Sự kiện' },
          { key: 'venueName', header: 'Địa điểm' },
          { key: 'crewName', header: 'Đội kỹ thuật' },
          { key: 'vehiclePlate', header: 'Xe' },
          { key: 'staffCount', header: 'Số người', type: 'number' },
          { key: 'shifts', header: 'Số ca', type: 'number' },
          { key: 'laborMinor', header: 'Nhân công', type: 'money' },
        ],
        rows: items.map((i) => ({ ...i, kindLabel: translate(lang, JOB_KIND_LABELS[i.kind]) })),
      };
      return exportSheet(reply, sheet, x.format, fname(lang, 'lich-giao-lap'), lang);
    }
    return items;
  });
  app.post(`${base}/jobs`, async (req) => events.createJob(ctx, A(req), JobInput.parse(req.body)));
  app.patch(`${base}/jobs/:id`, async (req) => events.updateJob(ctx, A(req), p(req).id!, JobPatchInput.parse(req.body)));
  app.post(`${base}/jobs/:id/complete`, async (req) => events.completeJob(ctx, A(req), p(req).id!));
  app.post(`${base}/jobs/:id/cancel`, async (req) => events.cancelJob(ctx, A(req), p(req).id!, ReasonInput.parse(req.body).reason));
  app.post(`${base}/rentals/:id/swap`, { bodyLimit: 40 * 1024 * 1024 }, async (req) => {
    need(req, 'rentals.handover');
    return rentals.swapAsset(ctx, A(req), p(req).id!, SwapInput.parse(req.body));
  });
  app.post(`${base}/rentals/:id/incidents`, async (req) => {
    need(req, 'rentals.handover');
    return rentals.addIncident(ctx, A(req), p(req).id!, IncidentInput.parse(req.body));
  });
  app.post(`${base}/rentals/:id/return`, { bodyLimit: 40 * 1024 * 1024 }, async (req) => {
    need(req, 'rentals.return');
    return rentals.returnRental(ctx, A(req), p(req).id!, ReturnInput.parse(req.body));
  });
  app.post(`${base}/rentals/:id/charges`, async (req) => {
    need(req, 'rentals.return');
    return rentals.addCharge(ctx, A(req), p(req).id!, ChargeInput.parse(req.body), approval(req));
  });
  app.post(`${base}/rentals/:id/charges/:chargeId/void`, async (req) => {
    need(req, 'rentals.return');
    return rentals.voidCharge(ctx, A(req), p(req).id!, p(req).chargeId!, ReasonInput.parse(req.body).reason, approval(req));
  });
  app.post(`${base}/rentals/:id/collaterals`, async (req) => {
    need(req, 'rentals.create');
    return rentals.addCollateral(ctx, A(req), p(req).id!, CollateralInput.parse(req.body));
  });
  app.post(`${base}/rentals/:id/collaterals/:cid/return`, async (req) => {
    need(req, 'rentals.return');
    return rentals.returnCollateral(ctx, A(req), p(req).id!, p(req).cid!);
  });
  app.post(`${base}/rentals/:id/payments`, async (req) => rentals.addPayment(ctx, A(req), p(req).id!, RentalPaymentInput.parse(req.body)));
  app.post(`${base}/rentals/:id/settle`, async (req) => {
    need(req, 'rentals.return');
    return rentals.settleRental(ctx, A(req), p(req).id!, SettleInput.parse(req.body));
  });
  app.get(`${base}/rentals/:id/vietqr`, async (req) => {
    need(req, 'rentals.read');
    const r = rentals.getRental(ctx, A(req), p(req).id!);
    const bin = ctx.getSetting<string | null>('bankBin', null);
    const acc = ctx.getSetting<string | null>('bankAccountNo', null);
    if (!bin || !acc) throw new AppError(409, 'BANK_NOT_CONFIGURED', 'Chưa cấu hình tài khoản ngân hàng');
    const amount = Number(q(req).amount ?? Math.max(0, r.money.balanceMinor));
    if (!Number.isInteger(amount) || amount <= 0) throw badRequest('Số tiền không hợp lệ');
    return { payload: buildVietQr({ bankBin: bin, accountNo: acc, amountMinor: amount, content: `TT ${r.code}` }), amountMinor: amount };
  });

  // ---------- Bảo dưỡng
  app.get(`${base}/maintenance`, async (req) => {
    need(req, 'maintenance.read');
    const x = q(req);
    return maintenance.listMaintenance(ctx, A(req), { status: x.status, assetId: x.assetId, branchId: x.branchId, kind: x.kind });
  });
  app.post(`${base}/maintenance`, async (req) => {
    need(req, 'maintenance.write');
    return maintenance.createMaintenance(ctx, A(req), MaintenanceInput.parse(req.body));
  });
  app.post(`${base}/maintenance/:id/start`, async (req) => {
    need(req, 'maintenance.write');
    return maintenance.startMaintenance(ctx, A(req), p(req).id!);
  });
  app.post(`${base}/maintenance/:id/complete`, async (req) => {
    need(req, 'maintenance.write');
    return maintenance.completeMaintenance(ctx, A(req), p(req).id!, MaintenanceDoneInput.parse(req.body));
  });
  app.post(`${base}/maintenance/:id/cancel`, async (req) => {
    need(req, 'maintenance.write');
    return maintenance.cancelMaintenance(ctx, A(req), p(req).id!, ReasonInput.parse(req.body).reason);
  });

  // ---------- Khách hàng & công nợ
  app.get(`${base}/customers`, async (req) => {
    need(req, 'customers.read');
    const x = q(req);
    return partners.searchCustomers(ctx, x.q ?? '', { onlyDebt: x.onlyDebt === '1', limit: num(x.limit, 50), offset: num(x.offset, 0) });
  });
  app.get(`${base}/customers/:id`, async (req) => {
    need(req, 'customers.read');
    return partners.getCustomer(ctx, p(req).id!);
  });
  app.post(`${base}/customers`, async (req) => {
    need(req, 'customers.write');
    const input = CustomerInput.parse(req.body);
    if (input.creditLimitMinor != null || input.openingDebtMinor) need(req, 'debt.sell');
    return partners.getCustomer(ctx, partners.saveCustomer(ctx, A(req), null, input));
  });
  app.put(`${base}/customers/:id`, async (req) => {
    need(req, 'customers.write');
    const input = CustomerInput.parse(req.body);
    const cur = partners.getCustomer(ctx, p(req).id!);
    if ((input.creditLimitMinor ?? null) !== cur.creditLimitMinor) need(req, 'debt.sell');
    if (input.blacklisted !== cur.blacklisted) need(req, 'rentals.waive');
    return partners.getCustomer(ctx, partners.saveCustomer(ctx, A(req), p(req).id!, input));
  });
  app.get(`${base}/customers/:id/ledger`, async (req) => {
    need(req, 'customers.read');
    return partners.customerLedger(ctx, p(req).id!);
  });
  app.post(`${base}/customers/:id/debt-payments`, async (req) => {
    need(req, 'debt.collect');
    const key = String(req.headers['idempotency-key'] ?? '');
    if (key.length < 8) throw badRequest('Thiếu Idempotency-Key');
    return partners.collectDebt(ctx, A(req), p(req).id!, DebtPaymentInput.parse(req.body), key);
  });
  app.get(`${base}/debt-payments/:id`, async (req) => {
    need(req, 'customers.read');
    return partners.getDebtPayment(ctx, p(req).id!);
  });

  // ---------- Shifts
  app.get(`${base}/shifts/current`, async () => {
    const s = shifts.currentShift(ctx);
    return s ? shifts.shiftSummary(ctx, s.id) : null;
  });
  app.post(`${base}/shifts/open`, async (req) => {
    need(req, 'shifts.open_close');
    const id = shifts.openShift(ctx, A(req), ShiftOpenInput.parse(req.body).openingCashMinor);
    return shifts.shiftSummary(ctx, id);
  });
  app.post(`${base}/shifts/:id/close`, async (req) => {
    need(req, 'shifts.open_close');
    const input = ShiftCloseInput.parse(req.body);
    const r = shifts.closeShift(ctx, A(req), p(req).id!, input.countedCashMinor, input.note);
    backup.createBackup(ctx, 'ket-ca', A(req)).catch((e) => req.log.error(e, 'auto backup after shift close failed'));
    return r;
  });
  app.get(`${base}/shifts`, async (req) => {
    const r = range(req);
    return shifts.listShifts(ctx, A(req), r.from, r.to);
  });
  app.get(`${base}/shifts/:id`, async (req) => {
    const s = shifts.shiftSummary(ctx, p(req).id!);
    if (s.cashierId !== A(req).userId) need(req, 'shifts.view_all');
    return s;
  });

  // ---------- Reports
  const exportSheet = async (reply: any, sheet: reports.Sheet, format: string, name: string, lang: Lang) => {
    if (format === 'csv') return send(reply, io.sheetToCsv(ctx, sheet, lang), `${name}.csv`, 'text/csv; charset=utf-8');
    return send(reply, await io.sheetToXlsx(ctx, [sheet], lang), `${name}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };
  app.get(`${base}/reports/dashboard`, async (req) => {
    const from = startOfBusinessDay(ctx.now(), ctx.tz());
    const to = zonedDateToEpoch(nextDay(businessDate(ctx.now(), ctx.tz())), ctx.tz());
    // BR-23: kiểm tra bảo dưỡng định kỳ đến hạn (theo ngày) mỗi lần mở Tổng quan
    maintenance.ensureServiceOrders(ctx);
    return reports.dashboard(ctx, A(req), from, to);
  });
  app.get(`${base}/reports/summary`, async (req) => {
    need(req, 'reports.view');
    return reports.revenueSummary(ctx, A(req), range(req), q(req).branchId);
  });
  app.get(`${base}/reports/:kind`, async (req, reply) => {
    need(req, 'reports.view');
    const kind = p(req).kind!;
    const r = range(req);
    const lang = reqLang(req);
    const branchId = q(req).branchId;
    let sheet: reports.Sheet;
    if (kind === 'assets') {
      sheet = {
        title: 'Hiệu quả từng tài sản',
        columns: [
          { key: 'code', header: 'Mã thiết bị' },
          { key: 'serial', header: 'Số serial' },
          { key: 'typeName', header: 'Loại thiết bị' },
          { key: 'branchName', header: 'Chi nhánh' },
          { key: 'quantity', header: 'Số lượng', type: 'number' },
          { key: 'rentals', header: 'Số lượt thuê', type: 'number' },
          { key: 'rentedHours', header: 'Đơn vị · giờ cho thuê', type: 'number' },
          { key: 'utilizationPct', header: 'Công suất (%)', type: 'number' },
          { key: 'revenueMinor', header: 'Doanh thu', type: 'money' },
          { key: 'maintenanceCostMinor', header: 'Chi phí bảo dưỡng', type: 'money' },
          { key: 'depreciationMinor', header: 'Khấu hao', type: 'money' },
          { key: 'profitMinor', header: 'Lợi nhuận', type: 'money' },
        ],
        rows: reports.assetReport(ctx, A(req), r, branchId).map((x) => ({ ...x, utilizationPct: x.utilizationBp / 100 })),
      };
    } else if (kind === 'events') {
      sheet = {
        title: 'Lãi từng sự kiện',
        columns: [
          { key: 'code', header: 'Số hợp đồng' },
          { key: 'eventName', header: 'Sự kiện' },
          { key: 'customerName', header: 'Khách hàng' },
          { key: 'eventStartAt', header: 'Bắt đầu sự kiện', type: 'datetime' },
          { key: 'rentMinor', header: 'Tiền thuê', type: 'money' },
          { key: 'transportMinor', header: 'Vận chuyển', type: 'money' },
          { key: 'laborMinor', header: 'Nhân công', type: 'money' },
          { key: 'chargesMinor', header: 'Phụ phí', type: 'money' },
          { key: 'revenueMinor', header: 'Doanh thu', type: 'money' },
          { key: 'laborCostMinor', header: 'Chi phí nhân công', type: 'money' },
          { key: 'vehicleCostMinor', header: 'Chi phí xe', type: 'money' },
          { key: 'repairCostMinor', header: 'Chi phí sửa chữa', type: 'money' },
          { key: 'profitMinor', header: 'Lãi', type: 'money' },
          { key: 'marginPct', header: 'Biên lãi (%)', type: 'number' },
        ],
        rows: reports.eventReport(ctx, A(req), r, branchId).map((x) => ({ ...x, marginPct: x.marginBp / 100 })),
      };
    } else if (kind === 'revenue') {
      sheet = {
        title: 'Doanh thu',
        columns: [
          { key: 'day', header: 'Ngày' },
          { key: 'rentals', header: 'Số đơn', type: 'number' },
          { key: 'chargesMinor', header: 'Phụ phí', type: 'money' },
          { key: 'revenueMinor', header: 'Doanh thu', type: 'money' },
        ],
        rows: reports.revenueByDay(ctx, A(req), r, branchId) as any,
      };
    } else if (kind === 'debts') {
      sheet = {
        title: 'Công nợ',
        columns: [
          { key: 'code', header: 'Mã KH' },
          { key: 'name', header: 'Khách hàng' },
          { key: 'phone', header: 'SĐT' },
          { key: 'debtBalanceMinor', header: 'Dư nợ', type: 'money' },
        ],
        rows: reports.debtReport(ctx) as any,
      };
    } else throw badRequest('Loại báo cáo không hợp lệ');
    if (q(req).format) return exportSheet(reply, sheet, q(req).format!, `${fname(lang, 'bao-cao')}-${kind}`, lang);
    return sheet.rows;
  });

  // ---------- Backup
  app.get(`${base}/admin/backups`, async (req) => {
    need(req, 'backup.create');
    return { items: backup.listBackups(ctx), status: backup.backupStatus(ctx) };
  });
  app.post(`${base}/admin/backups`, async (req) => {
    need(req, 'backup.create');
    const r = await backup.createBackup(ctx, 'thu-cong', A(req));
    return { ...r, file: path.basename(r.file) };
  });
  app.get(`${base}/admin/backups/:name/download`, async (req, reply) => {
    need(req, 'backup.create');
    return send(reply, backup.readBackupFile(ctx, p(req).name!), p(req).name!, 'application/octet-stream');
  });
  app.get(`${base}/admin/orders-excel`, async (req) => {
    need(req, 'backup.create');
    return { enabled: ordersExcel.ordersExcelEnabled(ctx), keep: ordersExcel.ORDERS_EXCEL_KEEP, items: ordersExcel.listOrdersExcel(ctx) };
  });
  app.get(`${base}/admin/orders-excel/:name/download`, async (req, reply) => {
    need(req, 'backup.create');
    return send(reply, ordersExcel.readOrdersExcel(ctx, p(req).name!), p(req).name!, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  app.put(`${base}/admin/backup-password`, async (req) => {
    need(req, 'settings.manage');
    const b = z.object({ password: z.string().min(8).max(128).nullable() }).parse(req.body);
    backup.setBackupPassword(ctx, A(req), b.password);
    return backup.backupStatus(ctx);
  });
  const restoreBody = (req: FastifyRequest): Buffer => {
    const name = q(req).file;
    if (name) return backup.readBackupFile(ctx, name);
    if (!Buffer.isBuffer(req.body)) throw badRequest('Cần gửi file sao lưu');
    return req.body;
  };
  app.post(`${base}/admin/restore/validate`, async (req) => {
    need(req, 'backup.restore');
    const v = backup.validateBackup(ctx, restoreBody(req), (req.headers['x-backup-password'] as string) || undefined);
    return { manifest: v.manifest, warnings: v.warnings.map((w) => translateMessage(reqLang(req), w)) };
  });
  app.post(`${base}/admin/restore`, async (req) => {
    need(req, 'backup.restore');
    const r = await backup.restoreBackup(ctx, A(req), restoreBody(req), (req.headers['x-backup-password'] as string) || undefined);
    return r;
  });

  // ---------- System
  app.get(`${base}/system/info`, async (req) => ({
    version: ctx.opts.version,
    node: process.versions.node,
    sqlite: process.versions.sqlite,
    schema: ctx.db.schemaVersion(),
    dataDir: A(req).permissions.has('settings.manage') ? ctx.opts.dataDir : null,
    backup: backup.backupStatus(ctx),
    clockWarning: ctx.clockWarning(),
    integrity: ctx.getMeta('last_integrity_check'),
    platform: process.platform,
    mode: ctx.isServer ? 'server' : 'desktop',
  }));
  // Cập nhật ngay (bản cài Windows): tải, sao lưu, rồi thoát để launcher mở bộ cài
  app.post(`${base}/system/update/start`, async (req) => {
    need(req, 'settings.manage');
    return startUpdate(ctx);
  });
  app.get(`${base}/system/update/status`, async (req) => {
    need(req, 'settings.manage');
    return updateState(ctx);
  });
  app.post(`${base}/system/update/install`, async (req, reply) => {
    need(req, 'settings.manage');
    const r = await prepareInstall(ctx, A(req));
    reply.send({ ok: true, ...r });
    exitSoon(EXIT_INSTALL_UPDATE);
    return reply;
  });
  app.get(`${base}/system/update-check`, async (req) => {
    const r: Awaited<ReturnType<typeof checkForUpdate>> = await checkForUpdate(ctx);
    return 'error' in r && typeof r.error === 'string' ? { ...r, error: translateMessage(reqLang(req), r.error) } : r;
  });
  app.get(`${base}/system/diagnostics`, async (req, reply) => {
    need(req, 'settings.manage');
    return send(reply, JSON.stringify(diagnostics(ctx), null, 2), fname(reqLang(req), 'chan-doan-event-holoai') + '.json', 'application/json');
  });
  app.post(`${base}/system/open-external`, async (req) => {
    // Mở trình duyệt TRÊN MÁY CHẠY SERVER: chỉ có nghĩa khi chạy trên một máy.
    if (ctx.isServer) throw forbidden('Chức năng này chỉ dùng khi chạy trên một máy');
    const b = z.object({ path: z.string().regex(/^\/[\w\-/?=&.%]*$/) }).parse(req.body);
    const url = `http://127.0.0.1:${opts.port}${b.path}`;
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true, url };
  });

  // ---------- Launcher (xác thực bằng token file cục bộ)
  app.get(`${base}/launcher/status`, async () => {
    const setup = auth.isSetupDone(ctx);
    return {
      version: ctx.opts.version,
      openDrafts: setup ? (ctx.db.get<any>("SELECT COUNT(*) AS n FROM draft_orders WHERE status = 'open' AND EXISTS (SELECT 1 FROM draft_order_items i WHERE i.draft_order_id = draft_orders.id)")!.n as number) : 0,
      shiftOpen: setup ? !!shifts.currentShift(ctx) : false,
    };
  });
  app.post(`${base}/launcher/backup`, async () => {
    if (!auth.isSetupDone(ctx)) return { ok: false };
    const r = await backup.createBackup(ctx, 'thu-cong', null);
    return { ok: true, file: path.basename(r.file), external: r.external, externalError: r.externalError };
  });
  // Đặt lại mật khẩu khi chủ quên (biểu tượng cạnh đồng hồ). Danh sách dạng văn bản: mỗi dòng tên đăng nhập<TAB>họ tên.
  app.get(`${base}/launcher/accounts`, async (_req, reply) => {
    const list = auth.isSetupDone(ctx) ? topAccounts(ctx) : [];
    return reply.type('text/plain; charset=utf-8').send(list.map((a) => `${a.username}\t${a.fullName.replace(/\s+/g, ' ')}\n`).join(''));
  });
  app.post(`${base}/launcher/reset-password`, async (req) => {
    const b = (req.body ?? {}) as { username?: unknown; password?: unknown };
    resetTopPassword(ctx, String(b.username ?? ''), String(b.password ?? ''), 'launcher');
    return { ok: true };
  });
  app.post(`${base}/launcher/shutdown`, async (_req, reply) => {
    if (auth.isSetupDone(ctx)) {
      try {
        await backup.createBackup(ctx, 'thoat', null);
      } catch (e) {
        app.log.error(e);
      }
    }
    reply.send({ ok: true });
    exitSoon(0);
    return reply;
  });

}
