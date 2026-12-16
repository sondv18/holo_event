// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { Db } from '../apps/server/src/db/database.ts';
import { AppContext } from '../apps/server/src/core/context.ts';
import { buildApp } from '../apps/server/src/http/app.ts';
import { backupIdle } from '../apps/server/src/application/backup.ts';

export interface TestEnv {
  app: FastifyInstance;
  ctx: AppContext;
  dir: string;
  clock: { now: number };
  close: () => Promise<void>;
}

export async function makeEnv(opts: { sample?: boolean; file?: boolean } = {}): Promise<TestEnv> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evholo-'));
  const db = new Db(opts.file ? path.join(dir, 'event.db') : ':memory:');
  db.migrate();
  const clock = { now: Date.UTC(2026, 11, 14, 3, 0, 0) }; // 10:00 giờ VN
  const ctx = new AppContext(db, { dataDir: dir, version: '0.0.0-test', now: () => clock.now, launcherToken: 'launcher-test-token' });
  const app = await buildApp(ctx, { logger: false, port: 47999 });
  await app.ready();
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/setup',
    headers: { host: '127.0.0.1:47999' },
    payload: {
      storeName: 'Cửa hàng Test',
      adminUsername: 'admin',
      adminFullName: 'Chủ cửa hàng',
      adminPassword: 'admin12345',
      adminPin: '1234',
      sampleData: opts.sample ?? false,
    },
  });
  if (res.statusCode !== 200) throw new Error('setup failed: ' + res.body);
  // Kiểm thử tua đồng hồ nhiều ngày: phiên đăng nhập không hết hạn giữa chừng
  ctx.setSetting('sessionIdleHours', 24 * 60);
  return {
    app,
    ctx,
    dir,
    clock,
    close: async () => {
      await backupIdle();
      await app.close();
      ctx.db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export class Client {
  cookie = '';
  csrf = '';
  constructor(private readonly env: TestEnv) {}

  static async login(env: TestEnv, username = 'admin', password = 'admin12345'): Promise<Client> {
    const c = new Client(env);
    const r = await env.app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { host: '127.0.0.1:47999' }, payload: { username, password } });
    if (r.statusCode !== 200) throw new Error('login failed: ' + r.body);
    const sc = r.headers['set-cookie'];
    c.cookie = (Array.isArray(sc) ? sc[0] : sc)!.split(';')[0]!;
    const me = await c.get('/auth/me');
    c.csrf = me.json().csrfToken;
    return c;
  }

  async req(method: string, url: string, payload?: unknown, headers: Record<string, string> = {}) {
    return this.env.app.inject({
      method: method as any,
      url: '/api/v1' + url,
      headers: { host: '127.0.0.1:47999', cookie: this.cookie, 'x-csrf-token': this.csrf, ...headers },
      payload: payload as any,
    });
  }
  get(url: string, headers?: Record<string, string>) {
    return this.req('GET', url, undefined, headers);
  }
  post(url: string, payload?: unknown, headers?: Record<string, string>) {
    return this.req('POST', url, payload ?? {}, headers);
  }
  put(url: string, payload?: unknown, headers?: Record<string, string>) {
    return this.req('PUT', url, payload, headers);
  }
  patch(url: string, payload?: unknown, headers?: Record<string, string>) {
    return this.req('PATCH', url, payload, headers);
  }
  del(url: string, headers?: Record<string, string>) {
    return this.req('DELETE', url, undefined, headers);
  }
  /** Gọi và yêu cầu mã thành công, trả JSON. */
  async ok<T = any>(method: string, url: string, payload?: unknown, headers?: Record<string, string>): Promise<T> {
    const r = await this.req(method, url, payload ?? (method === 'GET' ? undefined : {}), headers);
    if (r.statusCode >= 300) throw new Error(`${method} ${url} -> ${r.statusCode} ${r.body}`);
    return r.json() as T;
  }
}

let keySeq = 0;
export const idem = () => `test-key-${Date.now()}-${++keySeq}`;

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export async function openShift(c: Client, cash = 500000) {
  return c.ok<any>('POST', '/shifts/open', { openingCashMinor: cash });
}

export async function mainBranch(c: Client): Promise<string> {
  return (await c.ok<any[]>('GET', '/branches'))[0].id;
}

/** Loại máy (serial): giờ 100k, ngày 800k, tuần 5tr, cọc 5tr, 8 giờ máy/ngày, vượt 50k/giờ, nhiên liệu 10k/%, bồi thường 100tr, bảo dưỡng 250 giờ, bắt buộc kiểm định. */
export async function createMachineType(c: Client, over: Record<string, unknown> = {}) {
  return c.ok<any>('POST', '/asset-types', {
    name: 'Máy xúc test',
    category: 'power',
    tracking: 'serial',
    unit: 'cái',
    rateHourMinor: 100_000,
    rateDayMinor: 800_000,
    rateWeekMinor: 5_000_000,
    depositMinor: 5_000_000,
    hoursPerDay: 8,
    extraHourFeeMinor: 50_000,
    lateHourFeeMinor: null,
    fuelFeePerPctMinor: 10_000,
    replacementCostMinor: 100_000_000,
    serviceIntervalHours: 250,
    serviceIntervalDays: null,
    serviceDurationHours: 4,
    inspectionRequired: true,
    usefulLifeMonths: 12,
    accessories: ['Chìa khóa', 'Gầu 30 cm'],
    ...over,
  });
}

/** Loại hàng theo số lượng: giàn giáo ngày 3k/bộ, cọc 50k/bộ, bồi thường 400k/bộ. */
export async function createBulkType(c: Client, over: Record<string, unknown> = {}) {
  return c.ok<any>('POST', '/asset-types', {
    name: 'Giàn giáo test',
    category: 'furniture',
    tracking: 'bulk',
    unit: 'bộ',
    rateHourMinor: null,
    rateDayMinor: 3_000,
    rateWeekMinor: null,
    depositMinor: 50_000,
    hoursPerDay: null,
    extraHourFeeMinor: 0,
    lateHourFeeMinor: null,
    fuelFeePerPctMinor: 0,
    replacementCostMinor: 400_000,
    serviceIntervalHours: null,
    serviceIntervalDays: null,
    usefulLifeMonths: null,
    ...over,
  });
}

/** Máy theo serial, có giấy kiểm định còn hạn. */
export async function createMachine(c: Client, typeId: string, serial: string, opts: { branchId?: string; meter?: number; docs?: boolean; over?: Record<string, unknown> } = {}) {
  const a = await c.ok<any>('POST', '/assets', { typeId, branchId: opts.branchId ?? (await mainBranch(c)), serial, meterHours: opts.meter ?? 1_000, fuelPct: 100, ...opts.over });
  if (opts.docs !== false) await c.ok('POST', `/assets/${a.id}/documents`, { docType: 'inspection', number: 'KĐ', expiresAt: Date.UTC(2030, 0, 1) });
  return a;
}

export async function createBulk(c: Client, typeId: string, quantity: number, opts: { branchId?: string } = {}) {
  return c.ok<any>('POST', '/assets', { typeId, branchId: opts.branchId ?? (await mainBranch(c)), quantity });
}

export async function createCustomer(c: Client, name = 'Khách test', over: Record<string, unknown> = {}) {
  const n = String(++keySeq).padStart(4, '0');
  return c.ok<any>('POST', '/customers', { name, idNo: `ID${n}`, ...over });
}

export const inspection = (meter: number, fuel = 100, over: Record<string, unknown> = {}) => ({ meterHours: meter, fuelPct: fuel, accessories: [], photos: [], ...over });

/** Tạo đơn đặt (giữ lịch). lines: [assetId, qty][] */
export async function book(c: Client, lines: [string, number][] | string, customerId: string, startAt: number, endAt: number, over: Record<string, unknown> = {}) {
  const ls = typeof lines === 'string' ? [[lines, 1] as [string, number]] : lines;
  // Mặc định giờ sự kiện trùng khoảng khóa (không có thời gian giao lắp / thu hồi riêng)
  return c.req('POST', '/rentals', { lines: ls.map(([assetId, qty]) => ({ assetId, qty })), customerId, startAt, endAt, eventStartAt: startAt, eventEndAt: endAt, eventName: 'Sự kiện test', deliveryMode: 'pickup', clientKey: idem(), ...over });
}
