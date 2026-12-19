// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ kiện cho checklist người mới, đọc từ API có sẵn (chỉ GET, không sửa server).
// Mỗi dữ kiện đọc riêng: lỗi/thiếu quyền => undefined (coi như chưa biết, việc đó chưa đánh dấu).
import { apiGet } from './adapter.ts';
import type { Facts, Viewer } from './types.ts';

async function safe<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}

export async function loadFacts(v: Viewer): Promise<Facts> {
  const has = (p: string) => v.permissions.includes(p);
  const [settings, assets, packages, crews, rentals] = await Promise.all([
    safe(() => apiGet<{ phone?: string | null; address?: string | null }>('/settings')),
    has('assets.read') ? safe(() => apiGet<unknown[]>('/assets')) : undefined,
    has('rentals.read') ? safe(() => apiGet<unknown[]>('/packages')) : undefined,
    has('jobs.read') ? safe(() => apiGet<unknown[]>('/crews')) : undefined,
    has('rentals.read') ? safe(() => apiGet<{ total: number }>('/rentals?limit=1')) : undefined,
  ]);
  return {
    storeInfo: settings ? !!(settings.phone?.trim() || settings.address?.trim()) : undefined,
    hasAsset: Array.isArray(assets) ? assets.length > 0 : undefined,
    hasPackage: Array.isArray(packages) ? packages.length > 0 : undefined,
    hasCrew: Array.isArray(crews) ? crews.length > 0 : undefined,
    hasRental: rentals ? rentals.total > 0 : undefined,
  };
}
