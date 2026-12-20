// SPDX-License-Identifier: GPL-3.0-or-later
// Lịch thiết bị: mỗi thiết bị (serial) hoặc kho hàng số lượng một dòng; các khoảng đã giữ (đặt / đang thuê /
// bảo dưỡng, sửa chữa) vẽ thành thanh theo thời gian, hàng số lượng ghi kèm số đơn vị giữ và xếp nhiều làn.
// Bấm ô trống để tạo đơn cho thiết bị đó từ ngày đó; bấm thanh để mở đơn / phiếu bảo dưỡng.
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ASSET_CATEGORIES, DAY_MS, startOfBusinessDay } from '@event/shared';
import { api } from '../lib/api.ts';
import { assetStateLabel, categoryLabel, dt, statusLabel, tz, units } from '../lib/format.ts';
import { useApp } from '../lib/store.ts';
import { getLang, t } from '../lib/i18n.ts';
import { Alert, Button, Loading, PageHeader, Select, cx } from '../components/ui.tsx';
import { BranchSelect } from './Rentals.tsx';

const COLORS: Record<string, string> = {
  quote: 'bg-slate-300 text-slate-800',
  reserved: 'bg-sky-500 text-white',
  active: 'bg-emerald-600 text-white',
  returned: 'bg-amber-400 text-slate-900',
  closed: 'bg-slate-400 text-white',
  overdue: 'bg-red-600 text-white',
  maintenance: 'bg-violet-500 text-white',
};

export default function Calendar() {
  const nav = useNavigate();
  const can = useApp((s) => s.can);
  const [start, setStart] = useState(() => startOfBusinessDay(Date.now(), tz()) - DAY_MS);
  const [days, setDays] = useState(14);
  const [category, setCategory] = useState('');
  const [branchId, setBranchId] = useState('');
  const end = start + days * DAY_MS;
  const q = useQuery({
    queryKey: ['calendar', start, days, category, branchId],
    queryFn: () => api.get<any>(`/calendar?startAt=${start}&endAt=${end}${category ? `&category=${category}` : ''}${branchId ? `&branchId=${branchId}` : ''}`),
    refetchInterval: 60_000,
  });
  const dayList = useMemo(() => Array.from({ length: days }, (_, i) => start + i * DAY_MS), [start, days]);
  const pct = (at: number) => ((Math.min(Math.max(at, start), end) - start) / (end - start)) * 100;
  const now = Date.now();
  const fmtDay = (d: number) => new Intl.DateTimeFormat(getLang() === 'en' ? 'en-GB' : 'vi-VN', { timeZone: tz(), weekday: 'short', day: '2-digit', month: '2-digit' }).format(d);

  return (
    <div className="space-y-3">
      <PageHeader title={t('Lịch thiết bị')}>{t('Bấm vào ô trống để đặt thiết bị, bấm vào thanh để xem đơn.')}</PageHeader>
      <div data-tour="calendar-toolbar" className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => setStart(start - Math.max(1, Math.floor(days / 2)) * DAY_MS)} aria-label={t('Lùi')}>
          <ChevronLeft size={16} />
        </Button>
        <Button variant="outline" size="sm" onClick={() => setStart(startOfBusinessDay(Date.now(), tz()) - DAY_MS)}>
          {t('Hôm nay')}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setStart(start + Math.max(1, Math.floor(days / 2)) * DAY_MS)} aria-label={t('Tới')}>
          <ChevronRight size={16} />
        </Button>
        <div className="w-32">
          <Select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>{t('{n} ngày', { n: 7 })}</option>
            <option value={14}>{t('{n} ngày', { n: 14 })}</option>
            <option value={31}>{t('{n} ngày', { n: 31 })}</option>
          </Select>
        </div>
        <div className="w-44">
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{t('Mọi nhóm thiết bị')}</option>
            {ASSET_CATEGORIES.map((k) => (
              <option key={k} value={k}>
                {categoryLabel(k)}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-48">
          <BranchSelect value={branchId} onChange={setBranchId} />
        </div>
        <div data-tour="calendar-legend" className="ml-auto flex flex-wrap gap-2 text-xs">
          {(['reserved', 'active', 'overdue', 'returned', 'maintenance'] as const).map((k) => (
            <span key={k} className={cx('rounded px-2 py-0.5', COLORS[k])}>
              {k === 'overdue' ? t('Quá hạn trả') : k === 'maintenance' ? t('Bảo dưỡng / sửa chữa') : statusLabel(k)}
            </span>
          ))}
        </div>
      </div>
      {q.isLoading && (
        <div data-tour="calendar-grid">
          <Loading />
        </div>
      )}
      {q.data && q.data.assets.length === 0 && (
        <div data-tour="calendar-grid">
          <Alert kind="info">{t('Chưa có thiết bị nào. Vào Thiết bị & kiểm định để thêm.')}</Alert>
        </div>
      )}
      {q.data && q.data.assets.length > 0 && (
        <div data-tour="calendar-grid" className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <div style={{ minWidth: 180 + days * (days > 14 ? 44 : 80) }}>
            <div className="sticky top-0 z-10 flex border-b border-slate-200 bg-slate-50 text-xs">
              <div className="w-44 shrink-0 px-2 py-2 font-semibold">{t('Thiết bị')}</div>
              <div className="flex flex-1">
                {dayList.map((d) => (
                  <div key={d} className={cx('flex-1 border-l border-slate-200 px-1 py-2 text-center', now >= d && now < d + DAY_MS && 'bg-brand-50 font-semibold text-brand-700')}>
                    {fmtDay(d)}
                  </div>
                ))}
              </div>
            </div>
            {q.data.assets.map((a: any) => {
              const holds = q.data.holds.filter((h: any) => h.assetId === a.id);
              // Xếp làn: thanh chồng thời gian nằm làn khác (hàng số lượng có nhiều đơn cùng lúc).
              const laneEnds: number[] = [];
              const lanes = holds.map((h: any) => {
                const end = h.effectiveEndAt + h.bufferMs;
                let i = laneEnds.findIndex((e) => e <= h.startAt);
                if (i < 0) i = laneEnds.push(end) - 1;
                else laneEnds[i] = end;
                return i;
              });
              const nLanes = Math.max(1, laneEnds.length);
              const bulk = a.tracking === 'bulk';
              return (
                <div key={a.id} className="flex border-b border-slate-100 last:border-0" style={{ minHeight: Math.max(48, nLanes * 24 + 8) }}>
                  <div className="w-44 shrink-0 px-2 py-1.5 text-sm">
                    <div className="font-mono font-semibold">{bulk ? a.code : (a.serial ?? a.code)}</div>
                    <div className="truncate text-xs text-slate-500">
                      {a.typeName}
                      {bulk && ` · ${units(a.quantity, a.unit)}`}
                      {(a.state === 'maintenance' || a.state === 'unsafe') && ` · ${assetStateLabel(a.state)}`}
                    </div>
                  </div>
                  <div className="relative flex flex-1">
                    {dayList.map((d) => (
                      <button
                        key={d}
                        type="button"
                        className="flex-1 border-l border-slate-100 hover:bg-brand-50"
                        title={t('Đặt {code} từ {at}', { code: a.serial ?? a.code, at: dt(Math.max(d + 8 * 3_600_000, now)) })}
                        onClick={() => can('rentals.create') && nav(`/rentals/new?assetId=${a.id}&startAt=${Math.max(d + 8 * 3_600_000, Math.ceil(now / 1_800_000) * 1_800_000)}`)}
                      />
                    ))}
                    {now > start && now < end && <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-red-500" style={{ left: `${pct(now)}%` }} />}
                    {holds.map((h: any, hi: number) => {
                      const color = h.sourceType === 'maintenance' ? COLORS.maintenance : h.overdue ? COLORS.overdue : (COLORS[h.status] ?? COLORS.reserved);
                      const left = pct(h.startAt);
                      const right = pct(h.effectiveEndAt);
                      const buf = pct(h.effectiveEndAt + h.bufferMs) - right;
                      return (
                        <div
                          key={h.id}
                          className="absolute flex"
                          style={{ left: `${left}%`, width: `${Math.max(0.5, right - left + buf)}%`, top: 4 + lanes[hi]! * 24, height: nLanes > 1 ? 20 : 'calc(100% - 8px)' }}
                        >
                          <button
                            type="button"
                            className={cx('h-full min-w-0 flex-1 truncate rounded px-1 text-left text-[11px] font-semibold shadow-sm', color)}
                            title={`${h.label}${bulk ? ` · ${units(h.qty, a.unit)}` : ''}\n${dt(h.startAt)} → ${dt(h.effectiveEndAt)}`}
                            onClick={() => nav(h.sourceType === 'rental' ? `/rentals/${h.rentalId}` : `/maintenance?id=${h.sourceId}`)}
                          >
                            {bulk ? `${h.qty} · ${h.label}` : h.label}
                          </button>
                          {buf > 0 && <div className="h-full bg-slate-200/70" style={{ width: `${(buf / Math.max(0.5, right - left + buf)) * 100}%` }} title={t('Thời gian chuẩn bị thiết bị')} />}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
