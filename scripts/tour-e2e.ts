// SPDX-License-Identifier: GPL-3.0-or-later
// Kiểm thử module Hướng dẫn trên ứng dụng đang chạy (Playwright, dùng Edge/Chrome có sẵn trên máy, không tải trình duyệt).
//  1) Kiểm tra selector: mở từng màn của từng tour, BÁO LỖI nếu phần tử data-tour của bước không có trên màn hình.
//  2) Chạy thật từng tour qua giao diện (trang Hướng dẫn > Xem, bấm Tiếp tới hết) và chụp ảnh từng bước.
//  3) Hành trình liền mạch: chạy trọn từ đầu (trang Hướng dẫn > Xem toàn bộ), kiểm tra thứ tự màn, nút "Tiếp: <màn> →",
//     "Trước" quay về màn trước; dừng giữa chừng rồi "Tiếp tục từ chỗ dừng"; bấm ❓ > "Từ màn này đến hết" ở màn giữa.
// Chạy trên máy tính (1366x800) và điện thoại (390x844). Không ghi gì vào dữ liệu ngoài việc mở ca nếu chưa mở.
// Thêm: tour Đơn sự kiện mở một đơn thật ở danh sách, popover phải sang bước bên trong chi tiết đơn; tổng "Bước x/y" không đổi.
// Màn tải chậm: làm chậm API 1500 ms, phần tử data-tour của mọi bước (kể cả bước có điều kiện) phải có ngay lúc vào màn.
// Trình duyệt chạy tiếng Việt, giờ Việt Nam (--lang=vi-VN, locale vi-VN, Asia/Ho_Chi_Minh).
//
// Cách chạy (Node 26 chạy thẳng file .ts):
//   EV_E2E_URL=http://127.0.0.1:47916 EV_E2E_USER=chu EV_E2E_PASS=... \
//   [EV_E2E_USER2=kinhdoanh EV_E2E_PASS2=...] [EV_E2E_USER3=kythuat EV_E2E_PASS3=...] [EV_E2E_USER4=quanly EV_E2E_PASS4=...] [EV_E2E_SHOTS=thu-muc-anh] [EV_E2E_BROWSER=msedge|chrome|<đường dẫn exe>] \
//   node scripts/tour-e2e.ts
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page, type Route } from 'playwright-core';
import { FULL_JOURNEY, TOURS } from '../apps/web/src/onboarding/tours/index.ts';
import { journeySegments, stepsForDevice, visibleTours } from '../apps/web/src/onboarding/registry.ts';

const BASE = (process.env.EV_E2E_URL ?? 'http://127.0.0.1:48120').replace(/\/$/, '');
const SHOTS = process.env.EV_E2E_SHOTS ?? '';
const accounts = [
  { user: process.env.EV_E2E_USER, pass: process.env.EV_E2E_PASS },
  { user: process.env.EV_E2E_USER2, pass: process.env.EV_E2E_PASS2 },
  { user: process.env.EV_E2E_USER3, pass: process.env.EV_E2E_PASS3 },
  { user: process.env.EV_E2E_USER4, pass: process.env.EV_E2E_PASS4 },
].filter((a): a is { user: string; pass: string } => !!a.user && !!a.pass);
if (!accounts.length) {
  console.error('Cần EV_E2E_USER và EV_E2E_PASS (tài khoản thử).');
  process.exit(2);
}

const VIEWPORTS = [
  { name: 'desktop', desktop: true, opts: { viewport: { width: 1366, height: 800 } } },
  { name: 'mobile', desktop: false, opts: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
];

const errors: string[] = [];
const warn: string[] = [];
const sel = (n: string) => `[data-tour="${n}"]`;

async function launch(): Promise<Browser> {
  const b = process.env.EV_E2E_BROWSER ?? 'msedge';
  if (b === 'msedge' || b === 'chrome') return chromium.launch({ channel: b, headless: true, args: ['--lang=vi-VN'] });
  return chromium.launch({ executablePath: b, headless: true, args: ['--lang=vi-VN'] });
}

async function visible(page: Page, names: string[], timeout: number): Promise<boolean> {
  const end = Date.now() + timeout;
  do {
    for (const n of names) {
      const loc = page.locator(sel(n));
      const c = await loc.count();
      for (let i = 0; i < c; i++) if (await loc.nth(i).isVisible()) return true;
    }
    await page.waitForTimeout(150);
  } while (Date.now() < end);
  return false;
}

async function login(ctx: BrowserContext, user: string, pass: string) {
  const r = await ctx.request.post(`${BASE}/api/v1/auth/login`, { data: { username: user, password: pass } });
  if (!r.ok()) throw new Error(`Đăng nhập ${user} lỗi ${r.status()}`);
  const me = await (await ctx.request.get(`${BASE}/api/v1/auth/me`)).json();
  // Ca làm việc: mở nếu chưa có (thu cọc, thu tiền cần ca đang mở)
  const cur = await ctx.request.get(`${BASE}/api/v1/shifts/current`);
  const shift = cur.ok() ? await cur.text() : '';
  if ((!shift || shift === 'null') && me.permissions.includes('shifts.open_close')) {
    await ctx.request.post(`${BASE}/api/v1/shifts/open`, { data: { openingCashMinor: 0 }, headers: { 'x-csrf-token': me.csrfToken } });
  }
  return me as { user: { id: string; role: string; username: string }; store: { id: string }; permissions: string[] };
}

/** Đánh dấu đã xem tour Chào mừng + đang ở phiên bản hiện tại để không tự bật tour khi kiểm tra. */
async function quietOnboarding(ctx: BrowserContext, storeId: string, userId: string) {
  const key = `holo.onb.v1:event:${storeId}:${userId}`;
  await ctx.addInitScript(
    ([k]) => {
      if (sessionStorage.getItem('e2e-init')) return;
      sessionStorage.setItem('e2e-init', '1');
      const v = JSON.parse(localStorage.getItem(k!) ?? '{}');
      v.seen = { ...(v.seen ?? {}), welcome: { at: 1, v: 1 }, 'journey-full': { at: 1, v: 1 } };
      v.lastVersion = '999.0.0';
      localStorage.setItem(k!, JSON.stringify(v));
    },
    [key],
  );
}

async function checkSelectors(page: Page, label: string, viewer: { role: string; permissions: string[] }, desktop: boolean) {
  for (const tour of visibleTours(TOURS, viewer)) {
    let route = tour.routes?.[0] ?? '/';
    await page.goto(BASE + route);
    for (const [i, s] of stepsForDevice(tour, desktop).entries()) {
      if (s.route && s.route !== route) {
        route = s.route;
        await page.goto(BASE + route);
      }
      if (!s.target) continue;
      const names = Array.isArray(s.target) ? s.target : [s.target];
      const ok = await visible(page, names, s.optional ? 1500 : 6000);
      const msg = `[${label}] tour "${tour.id}" bước ${i + 1}: không thấy ${names.map(sel).join(' | ')} trên ${route}`;
      if (!ok && !s.optional) errors.push(msg);
      else if (!ok) warn.push(msg + ' (bước có điều kiện, bỏ qua)');
    }
  }
}

/** API chậm (máy yếu, mạng LAN): trừ /me (khung app cần để vẽ), mọi gọi /api/ chờ 1500 ms. */
const SLOW_API = /\/api\/v1\/(?!me(\?|$)|auth\/)/;
const slow = async (route: Route) => {
  await new Promise((r) => setTimeout(r, 1500));
  await route.continue().catch(() => undefined);
};

/**
 * Bấm ❓ khi màn còn đang tải: bước nào có phần tử data-tour chỉ vẽ sau khi dữ liệu về thì engine bỏ bước đó, bộ đếm
 * "Bước x/y" lệch và nút "Xong" hiện sớm. Phần tử của bước trên màn (trừ bước trong bản ghi sau advanceWhen) phải có
 * ngay khi khung màn hiện, lúc API chưa trả.
 */
async function checkLoadingAnchors(page: Page, label: string, viewer: { role: string; permissions: string[] }, desktop: boolean) {
  for (const tour of visibleTours(TOURS, viewer)) {
    const route = tour.routes?.[0] ?? '/';
    const groups: string[][] = [];
    let inRecord = false;
    for (const s of stepsForDevice(tour, desktop)) {
      if (s.route && s.route !== route) break;
      // onb-checklist: thẻ việc cần làm của lõi chung (như HOLO POS) chỉ hiện khi đã có số liệu, không xét ở đây
      if (!inRecord && s.target && s.target !== 'onb-checklist') groups.push(Array.isArray(s.target) ? s.target : [s.target]);
      if (s.advanceWhen) inRecord = true;
    }
    if (!groups.length) continue;
    // một bước "có" khi ít nhất một phần tử của nó có (bước có nhiều đích dự phòng)
    const present = () => page.evaluate((gs) => gs.map((g) => g.some((n) => !!document.querySelector(`[data-tour="${n}"]`))), groups);
    await page.route(SLOW_API, slow);
    await page.goto(BASE + route);
    // chờ mã của màn tải xong (trang tải lười) tới khi trong <main> có phần tử của tour (thanh menu, nút ❓ thuộc khung app
    // nên có sẵn từ trước), lúc API vẫn đang chậm
    await page
      .waitForFunction((gs) => gs.flat().some((n) => !!document.querySelector(`main [data-tour="${n}"]`)), groups, { timeout: 8000 })
      .catch(() => {});
    const early = await present();
    await page.unroute(SLOW_API, slow);
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(400);
    const late = await present();
    const missing = groups.filter((_, k) => late[k] && !early[k]).map((g) => g.map(sel).join(' | '));
    if (missing.length) errors.push(`[${label}] tour "${tour.id}" lúc màn đang tải chưa có ${missing.join(', ')} (bấm ❓ lúc này sẽ bỏ bước, lệch bộ đếm)`);
  }
}

async function runTours(page: Page, label: string, viewer: { role: string; permissions: string[] }) {
  for (const tour of visibleTours(TOURS, viewer).filter((t) => !t.hidden)) {
    await page.goto(BASE + '/guide');
    const btn = page.locator(`[data-guide-tour="${tour.id}"] button`);
    await btn.waitFor({ state: 'visible', timeout: 8000 });
    await btn.click();
    let n = 0;
    for (; n < 20; n++) {
      const pop = page.locator('.driver-popover');
      try {
        await pop.waitFor({ state: 'visible', timeout: 8000 });
      } catch {
        if (n === 0) errors.push(`[${label}] tour "${tour.id}" không hiện popover`);
        break;
      }
      await page.waitForTimeout(450); // chờ hiệu ứng
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${label}-${tour.id}-${String(n + 1).padStart(2, '0')}.png`) });
      const next = page.locator('.driver-popover-next-btn');
      const step = await pop.getAttribute('data-tour-step');
      const isLast = /^(Xong|Done)$/.test(((await next.textContent()) ?? '').trim());
      await next.click();
      if (isLast) {
        n++;
        break;
      }
      // chờ sang bước khác (hoặc tour kết thúc)
      await page.waitForFunction((prev) => document.querySelector('.driver-popover')?.getAttribute('data-tour-step') !== prev, step, { timeout: 10000 }).catch(() => {});
    }
    await page.waitForTimeout(300);
    if (await page.locator('.driver-popover').isVisible()) errors.push(`[${label}] tour "${tour.id}" chưa đóng sau bước cuối`);
    if (await page.locator('.driver-overlay').isVisible().catch(() => false)) errors.push(`[${label}] tour "${tour.id}" còn lớp phủ sau khi xong`);
    console.log(`  ${label} ${tour.id}: ${n} bước`);
  }
  // Đã xem => trang Hướng dẫn hiện "Xem lại"
  await page.goto(BASE + '/guide');
  const seen = await page
    .locator('[data-guide-tour] button', { hasText: /Xem lại|Replay/ })
    .first()
    .waitFor({ state: 'visible', timeout: 8000 })
    .then(() => true, () => false);
  if (!seen) errors.push(`[${label}] trang Hướng dẫn không có tour nào ở trạng thái đã xem`);
}

type Pop = { step: string; tour: string; screen: string; next: string; progress: string; prev: boolean };

async function readPop(page: Page, timeout = 10000): Promise<Pop | null> {
  const pop = page.locator('.driver-popover');
  try {
    await pop.waitFor({ state: 'visible', timeout });
  } catch {
    return null;
  }
  await page.waitForTimeout(450);
  return pop.evaluate((el) => {
    const step = el.getAttribute('data-tour-step') ?? '';
    const prev = el.querySelector<HTMLElement>('.driver-popover-prev-btn');
    return {
      step,
      tour: step.split(':')[0]!,
      screen: el.getAttribute('data-tour-screen') ?? '',
      next: (el.querySelector('.driver-popover-next-btn')?.textContent ?? '').trim(),
      progress: (el.querySelector('.driver-popover-progress-text')?.textContent ?? '').trim(),
      prev: !!prev && prev.style.display !== 'none' && prev.offsetParent !== null,
    };
  });
}

async function clickAndWaitChange(page: Page, btn: string, prev: string) {
  await page.locator(btn).click();
  await page.waitForFunction((p) => document.querySelector('.driver-popover')?.getAttribute('data-tour-step') !== p, prev, { timeout: 15000 }).catch(() => {});
}

const isDone = (t: string) => /^(Xong|Done)$/.test(t);
const isNextScreen = (t: string) => /^(Tiếp|Next): .+ →$/.test(t);

/** Bấm Tiếp tới hết hành trình, kiểm tra thứ tự màn + nút chuyển màn; trả về danh sách màn đã đi qua. */
async function driveJourney(page: Page, label: string, tag: string, expected: string[], total = expected.length): Promise<string[]> {
  const visited: string[] = [];
  let shot = 0;
  for (let n = 0; n < 80; n++) {
    const p = await readPop(page);
    if (!p) {
      errors.push(`[${label}] ${tag}: popover biến mất giữa chừng (sau ${visited.join(' → ')})`);
      return visited;
    }
    if (visited.at(-1) !== p.tour) {
      visited.push(p.tour);
      // số màn đánh theo cả hành trình (chạy từ màn giữa vẫn là "Màn 4/6")
      const want = `${total - expected.length + visited.length}/${total}`;
      if (p.screen !== want) errors.push(`[${label}] ${tag}: data-tour-screen="${p.screen}", mong "${want}"`);
      if (!/(Màn|Screen) \d+\/\d+ · (Bước|Step) 1\//.test(p.progress)) errors.push(`[${label}] ${tag}: bước đầu màn ${p.tour} có bộ đếm "${p.progress}"`);
      if (SHOTS && shot < 40) await page.screenshot({ path: path.join(SHOTS, `${label}-${tag}-${String(++shot).padStart(2, '0')}-${p.tour}-dau.png`) });
    }
    const m = /(?:Bước|Step) (\d+)\/(\d+)/.exec(p.progress);
    if (m && Number(m[1]) > Number(m[2])) errors.push(`[${label}] ${tag}: bộ đếm sai "${p.progress}"`);
    if (isDone(p.next)) {
      await page.locator('.driver-popover-next-btn').click();
      break;
    }
    if (isNextScreen(p.next) && SHOTS && shot < 40) await page.screenshot({ path: path.join(SHOTS, `${label}-${tag}-${String(++shot).padStart(2, '0')}-${p.tour}-chuyen-man.png`) });
    await clickAndWaitChange(page, '.driver-popover-next-btn', p.step);
  }
  await page.waitForTimeout(400);
  if (await page.locator('.driver-popover').isVisible()) errors.push(`[${label}] ${tag}: hành trình chưa đóng sau bước cuối`);
  if (visited.join(',') !== expected.join(',')) errors.push(`[${label}] ${tag}: thứ tự màn ${visited.join(' → ')} ≠ ${expected.join(' → ')}`);
  console.log(`  ${label} ${tag}: ${visited.join(' → ')}`);
  return visited;
}

async function runJourney(page: Page, label: string, viewer: { role: string; permissions: string[] }, desktop: boolean) {
  const segs = journeySegments(FULL_JOURNEY, TOURS, viewer).filter((t) => stepsForDevice(t, desktop).length);
  const ids = segs.map((t) => t.id);

  // 1) Từ đầu
  await page.goto(BASE + '/guide');
  await page.locator('[data-onb-journey="begin"]').click();
  await driveJourney(page, label, 'hanh-trinh', ids);

  // 2) "Trước" ở bước đầu màn 2 quay về bước cuối màn 1; dừng ở màn 2 rồi tiếp tục từ chỗ dừng
  if (ids.length >= 2) {
    await page.goto(BASE + '/guide');
    await page.locator('[data-onb-journey="begin"]').click();
    let p = await readPop(page);
    for (let n = 0; p && p.tour === ids[0] && n < 30; n++) {
      await clickAndWaitChange(page, '.driver-popover-next-btn', p.step);
      p = await readPop(page);
    }
    if (!p || p.tour !== ids[1]) errors.push(`[${label}] không sang được màn 2 (${ids[1]})`);
    else {
      if (!p.prev) errors.push(`[${label}] bước đầu màn 2 không có nút Trước`);
      else {
        await clickAndWaitChange(page, '.driver-popover-prev-btn', p.step);
        const back = await readPop(page);
        if (back?.tour !== ids[0] || !isNextScreen(back.next)) errors.push(`[${label}] "Trước" ở màn 2 không về bước cuối màn 1 (được ${back?.step}, nút "${back?.next}")`);
        else await clickAndWaitChange(page, '.driver-popover-next-btn', back.step);
        p = await readPop(page);
      }
      const at = p?.step;
      await page.locator('.holo-tour-skip').click();
      await page.waitForTimeout(400);
      if (await page.locator('.driver-popover').isVisible()) errors.push(`[${label}] "Bỏ qua" không dừng hành trình`);
      await page.goto(BASE + '/guide');
      const resume = page.locator('[data-onb-journey="resume"]');
      if (!(await resume.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false))) errors.push(`[${label}] không có nút "Tiếp tục từ chỗ dừng"`);
      else {
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${label}-tiep-tuc-trang-huong-dan.png`) });
        await resume.click();
        const r = await readPop(page);
        if (r?.step !== at) errors.push(`[${label}] tiếp tục từ chỗ dừng mở "${r?.step}", mong "${at}"`);
        else console.log(`  ${label} tiếp tục từ chỗ dừng: ${at}`);
        await page.locator('.driver-popover-close-btn').click();
      }
    }
  }

  // 3) ❓ ở màn giữa > "Từ màn này đến hết", bấm ngay lúc dữ liệu màn còn đang tải (API chậm)
  const mid = segs[Math.min(ids.length - 1, Math.max(1, Math.floor(ids.length / 2)))]!;
  await page.route(SLOW_API, slow);
  await page.goto(BASE + (mid.routes?.[0] ?? '/'));
  const help = page.locator('[data-tour="onb-help"]:visible').first();
  await help.waitFor({ state: 'visible', timeout: 8000 }).catch(() => errors.push(`[${label}] không thấy nút ❓ trên ${mid.routes?.[0]}`));
  await help.click();
  const fromHere = page.locator('[data-onb-help="from-here"]');
  if (!(await fromHere.waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false))) errors.push(`[${label}] nút ❓ không mở menu "Từ màn này đến hết"`);
  else {
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${label}-nut-hoi-menu.png`) });
    await fromHere.click();
    await driveJourney(page, label, `tu-man-${mid.id}`, ids.slice(ids.indexOf(mid.id)), ids.length);
  }
  await page.unroute(SLOW_API, slow);
}

/**
 * Tour Đơn sự kiện đi vào trong một đơn thật: bấm một dòng ở danh sách, ngay khi chi tiết đơn vẽ xong thì popover phải
 * sang bước bên trong (không còn đứng ở "Mở một đơn"), rồi đi hết các bước.
 */
async function runRentalInOrder(page: Page, label: string, viewer: { role: string; permissions: string[] }) {
  if (!visibleTours(TOURS, viewer).some((t) => t.id === 'rental')) return;
  await page.goto(BASE + '/guide');
  await page.locator('[data-guide-tour="rental"] button').click();
  let p = await readPop(page);
  if (p?.step !== 'rental:0') return void errors.push(`[${label}] rental: không mở được bước đầu (${p?.step})`);
  await clickAndWaitChange(page, '.driver-popover-next-btn', 'rental:0');
  p = await readPop(page);
  if (p?.step !== 'rental:1') return void errors.push(`[${label}] rental: không tới bước "Mở một đơn" (${p?.step})`);
  const totalOf = (s?: string) => /(?:Bước|Step) \d+\/(\d+)/.exec(s ?? '')?.[1];
  const totalBefore = totalOf(p.progress);
  // Máy tính: bảng (tbody tr); điện thoại: thẻ (Table của app vẽ danh sách thẻ dưới lg)
  const rows = page.locator(`${sel('rentals-list')} tbody tr:visible, ${sel('rentals-list')} .space-y-2 > div:visible`);
  if (!(await rows.count())) return void warn.push(`[${label}] rental: danh sách đơn trống, không thử được phần trong đơn`);
  const done = rows.filter({ hasText: /Đã đóng|Closed|Đã thu hồi|Returned/ });
  await ((await done.count()) ? done.first() : rows.first()).click({ force: true });
  await page.locator(sel('rental-event')).first().waitFor({ state: 'visible', timeout: 10000 });
  const moved = await page
    .waitForFunction(() => {
      const st = document.querySelector('.driver-popover')?.getAttribute('data-tour-step') ?? '';
      return /^rental:\d+$/.test(st) && st !== 'rental:0' && st !== 'rental:1';
    }, null, { timeout: 800 })
    .then(() => true, () => false);
  if (!moved) return void errors.push(`[${label}] rental: đã mở đơn nhưng popover không sang bước bên trong (vẫn ${(await readPop(page, 500))?.step})`);
  const totalAfter = totalOf((await readPop(page, 1000))?.progress);
  if (totalBefore !== totalAfter) errors.push(`[${label}] rental: tổng "Bước x/y" đổi khi mở đơn (${totalBefore} → ${totalAfter})`);
  const evText = (await page.locator(sel('rental-event')).first().textContent()) ?? '';
  if (!/\b\d{2}\/\d{2}\/\d{4}\b/.test(evText)) errors.push(`[${label}] rental: ngày trong đơn không ở dạng dd/mm/yyyy`);
  const steps = TOURS.find((t) => t.id === 'rental')!.steps;
  const seen: string[] = [];
  for (let n = 0; n < 12; n++) {
    p = await readPop(page, 3000);
    if (!p) break;
    const target = String(steps[Number(p.step.split(':')[1])]?.target ?? '');
    if (!target.startsWith('rental-')) errors.push(`[${label}] rental: bước ${p.step} không nằm trong đơn`);
    seen.push(target);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${label}-rental-trong-don-${String(n + 1).padStart(2, '0')}.png`) });
    if (isDone(p.next)) {
      await page.locator('.driver-popover-next-btn').click();
      break;
    }
    await clickAndWaitChange(page, '.driver-popover-next-btn', p.step);
  }
  if (seen.length < 3) errors.push(`[${label}] rental: chỉ hiện ${seen.length} bước trong đơn (${seen.join(', ')})`);
  await page.waitForTimeout(300);
  if (await page.locator('.driver-popover').isVisible()) errors.push(`[${label}] rental: chưa đóng sau bước cuối`);
  console.log(`  ${label} rental trong đơn: ${seen.join(' → ')}`);
}

const browser = await launch();
try {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  for (const acc of accounts) {
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ ...vp.opts, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' });
      const me = await login(ctx, acc.user, acc.pass);
      await quietOnboarding(ctx, me.store.id, me.user.id);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`[${acc.user}-${vp.name}] lỗi trang: ${e.message}`));
      const label = `${me.user.role}-${vp.name}`;
      console.log(`Kiểm tra ${label}`);
      await checkSelectors(page, label, me, vp.desktop);
      await checkLoadingAnchors(page, label, me, vp.desktop);
      await runTours(page, label, me);
      await runRentalInOrder(page, label, me);
      await runJourney(page, label, me, vp.desktop);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
for (const w of warn) console.log('  lưu ý:', w);
if (errors.length) {
  console.error(`\n${errors.length} lỗi:\n` + errors.map((e) => '  ✗ ' + e).join('\n'));
  process.exit(1);
}
console.log('\nTất cả selector data-tour có trên màn hình; mọi tour và hành trình chạy hết.');
