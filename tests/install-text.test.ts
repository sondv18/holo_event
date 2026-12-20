// SPDX-License-Identifier: GPL-3.0-or-later
// Hộp thoại gỡ cài đặt nêu đúng dữ liệu của app (đơn sự kiện, thiết bị), không mang chữ "bán hàng" của khuôn POS.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const nsi = fs.readdirSync(path.join(root, 'installer')).filter((f) => f.endsWith('.nsi'));

describe('chữ trong bộ cài', () => {
  it.each(nsi)('installer/%s: hộp thoại xóa dữ liệu nêu đúng dữ liệu của app', (f) => {
    const src = fs.readFileSync(path.join(root, 'installer', f), 'utf8');
    expect(src).toMatch(/DỮ LIỆU \([^)]*sự kiện[^)]*\)/);
    expect(src).not.toMatch(/DỮ LIỆU bán hàng|DỮ LIỆU \(phiếu, thợ/);
  });
  it('deploy/Caddyfile không nhắc bảng xoay tua', () => {
    expect(fs.readFileSync(path.join(root, 'deploy/Caddyfile'), 'utf8')).not.toMatch(/xoay tua/i);
  });
});
