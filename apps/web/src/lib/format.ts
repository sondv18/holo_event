// SPDX-License-Identifier: GPL-3.0-or-later
import {
  ASSET_CATEGORY_LABELS,
  LINE_STATUS_LABELS,
  JOB_KIND_LABELS,
  JOB_STATUS_LABELS,
  MAINT_KIND_LABELS,
  TRACKING_LABELS,
  ASSET_STATE_LABELS,
  CHARGE_KIND_LABELS,
  COLLATERAL_KIND_LABELS,
  DOC_TYPE_LABELS,
  PAYMENT_KIND_LABELS,
  PERMISSION_LABELS,
  RENTAL_STATUS_LABELS,
  ROLE_NAMES,
  formatMoney,
  formatQty,
  noNegZero,
  formatDateTime,
  formatDate,
} from '@event/shared';
import { useApp } from './store.ts';
import { t } from './i18n.ts';

export const tz = () => useApp.getState().me?.store.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
export const money = (v: number | null | undefined) => (v === null || v === undefined ? '—' : formatMoney(v));
export const qty = (v: number | null | undefined) => (v === null || v === undefined ? '—' : formatQty(v));
export const dt = (v: number | null | undefined) => (v ? formatDateTime(v, tz()) : '—');
export const d = (v: number | null | undefined) => (v ? formatDate(v, tz()) : '—');

/** 'YYYY-MM-DD' theo múi giờ cửa hàng. */
export function isoDate(epoch: number): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(epoch);
  return p;
}
export const todayIso = () => isoDate(Date.now());
export const daysAgoIso = (n: number) => isoDate(Date.now() - n * 86400_000);
export const monthStartIso = () => todayIso().slice(0, 8) + '01';

export const ROLE_LABEL: Record<string, string> = ROLE_NAMES;
export const METHOD_LABEL: Record<string, string> = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản', card: 'Thẻ', debt: 'Ghi nợ' };
export const PERMISSION_LABEL: Record<string, string> = PERMISSION_LABELS as Record<string, string>;

/** Nhãn đã dịch theo ngôn ngữ giao diện (gọi lúc render). */
export const roleLabel = (r: string): string => t(ROLE_LABEL[r] ?? r);
export const methodLabel = (m: string): string => t(METHOD_LABEL[m] ?? m);
export const permissionLabel = (p: string): string => t(PERMISSION_LABEL[p] ?? p);
export const statusLabel = (s: string): string => t((RENTAL_STATUS_LABELS as Record<string, string>)[s] ?? s);
export const assetStateLabel = (s: string): string => t((ASSET_STATE_LABELS as Record<string, string>)[s] ?? s);
export const categoryLabel = (s: string): string => t((ASSET_CATEGORY_LABELS as Record<string, string>)[s] ?? s);
export const trackingLabel = (s: string): string => t((TRACKING_LABELS as Record<string, string>)[s] ?? s);
export const lineStatusLabel = (s: string): string => t((LINE_STATUS_LABELS as Record<string, string>)[s] ?? s);
export const maintKindLabel = (s: string): string => t((MAINT_KIND_LABELS as Record<string, string>)[s] ?? s);
export const docTypeLabel = (s: string): string => t((DOC_TYPE_LABELS as Record<string, string>)[s] ?? s);
export const chargeLabel = (s: string): string => t((CHARGE_KIND_LABELS as Record<string, string>)[s] ?? s);
export const paymentKindLabel = (s: string): string => t((PAYMENT_KIND_LABELS as Record<string, string>)[s] ?? s);
export const collateralLabel = (s: string): string => t((COLLATERAL_KIND_LABELS as Record<string, string>)[s] ?? s);
export const jobKindLabel = (s: string): string => t((JOB_KIND_LABELS as Record<string, string>)[s] ?? s);
export const jobStatusLabel = (s: string): string => t((JOB_STATUS_LABELS as Record<string, string>)[s] ?? s);
export const pct = (bp: number) => `${noNegZero(Math.round(bp / 10) / 10).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
/** Giờ máy (đồng hồ hoạt động). */
export const meter = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${noNegZero(v).toLocaleString('vi-VN')} ${t('giờ máy')}`);
/** Số lượng kèm đơn vị tính: 120 bộ. */
export const units = (n: number, unit: string) => `${noNegZero(n).toLocaleString('vi-VN')} ${unit}`;
/** Thời lượng ngắn gọn: 2 ngày 3 giờ. */
export function duration(ms: number): string {
  const h = Math.max(0, Math.round(ms / 3_600_000));
  const dd = Math.floor(h / 24);
  const hh = h % 24;
  if (dd && hh) return t('{d} ngày {h} giờ', { d: dd, h: hh });
  if (dd) return t('{n} ngày', { n: dd });
  return t('{n} giờ', { n: hh });
}
