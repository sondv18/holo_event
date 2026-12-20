// SPDX-License-Identifier: GPL-3.0-or-later
// Chữ của khuôn dựng (cho thuê máy công trình, ô tô, bán hàng POS) không được sót trong giao diện, từ điển, launcher.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const walk = (d: string, out: string[] = []): string[] => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(p);
  }
  return out;
};
const LEFTOVER = /SaoLuuPOS|POSBackup|màn bán hàng|gầu|xi lanh|máy công trình|máy xúc|Máy móc, dụng cụ|cho thuê máy móc|'Ô tô'|Construction machinery|bucket teeth/i;

describe('không sót chữ của khuôn dựng', () => {
  it('giao diện web và từ điển', () => {
    const files = [...walk(path.join(root, 'apps/web/src')), ...walk(path.join(root, 'packages/shared/src'))];
    const bad = files.filter((f) => LEFTOVER.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));
    expect(bad).toEqual([]);
  });
  it('mô tả launcher (thuộc tính file .exe) đúng ngành', () => {
    for (const f of fs.readdirSync(path.join(root, 'launcher')).filter((x) => x.endsWith('.cs'))) {
      const src = fs.readFileSync(path.join(root, 'launcher', f), 'utf8');
      expect(src, f).not.toMatch(/ban hang cuc bo|cat toc|cho thue o to|may cong trinh/i);
      const m = /AssemblyDescription\("([^"]*)"\)/.exec(src);
      if (m) expect(m[1]).toMatch(/su kien - GPL-3\.0-or-later$/);
    }
  });
  it('package.json mô tả đúng ngành', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { description: string };
    expect(pkg.description).toMatch(/sự kiện/);
    expect(pkg.description).not.toMatch(/cắt tóc|cho thuê ô tô|máy công trình/);
  });
});
