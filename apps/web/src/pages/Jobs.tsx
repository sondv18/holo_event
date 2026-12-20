// SPDX-License-Identifier: GPL-3.0-or-later
// Lịch giao lắp – vận hành – thu hồi theo ngày: đội, xe, số người, cảnh báo thiếu đội / xe (BR-30, BR-31).
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, Pencil, XCircle } from 'lucide-react';
import { businessDate } from '@event/shared';
import { api, errMsg } from '../lib/api.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { d, dt, isoDate, jobKindLabel, jobStatusLabel, money, todayIso, tz } from '../lib/format.ts';
import { Badge, Button, Card, Field, Input, Loading, PageHeader, Select } from '../components/ui.tsx';
import { JobDialog } from '../components/JobDialog.tsx';
import { ReasonDialog } from './Assets.tsx';

const KIND_COLOR: Record<string, 'blue' | 'green' | 'amber'> = { setup: 'blue', operate: 'green', teardown: 'amber' };

export default function Jobs() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState(isoDate(Date.now() + 6 * 86_400_000));
  const [crewId, setCrewId] = useState('');
  const [editing, setEditing] = useState<any | null>(null);
  const [cancelling, setCancelling] = useState<any | null>(null);
  const crews = useQuery({ queryKey: ['crews'], queryFn: () => api.get<any[]>('/crews') });
  const qs = `from=${from}&to=${to}${crewId ? `&crewId=${crewId}` : ''}`;
  const list = useQuery({ queryKey: ['jobs', qs], queryFn: () => api.get<any[]>(`/jobs?${qs}`) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['jobs'] });
  const days = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const j of list.data ?? []) {
      const k = businessDate(j.startAt, tz());
      m.set(k, [...(m.get(k) ?? []), j]);
    }
    return [...m.entries()];
  }, [list.data]);
  const complete = async (j: any) => {
    try {
      await api.post(`/jobs/${j.id}/complete`);
      toast(t('Đã đánh dấu xong'));
      refresh();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const loadRental = async (j: any) => {
    const r = await api.get<any>(`/rentals/${j.rentalId}`);
    setEditing({ job: j, rental: r });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Lịch giao lắp – thu hồi')}
        actions={
          <Button data-tour="jobs-export" variant="outline" onClick={() => window.open(`/api/v1/jobs?${qs}&format=xlsx`, '_blank')}>
            <Download size={16} /> {t('Xuất Excel')}
          </Button>
        }
      >
        {t('Việc của đội kỹ thuật theo ngày. Thiết bị bị khóa suốt từ lúc giao lắp tới khi thu hồi xong.')}
      </PageHeader>
      <div data-tour="jobs-filter" className="flex flex-wrap items-end gap-3">
        <Field label={t('Từ ngày')}>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={t('Đến ngày')}>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label={t('Đội kỹ thuật')}>
          <Select value={crewId} onChange={(e) => setCrewId(e.target.value)}>
            <option value="">{t('Tất cả')}</option>
            {(crews.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {/* Khung data-tour luôn có (cả lúc đang tải / trống): bấm ❓ lúc nào bộ đếm bước cũng không đổi */}
      <div data-tour="jobs-day" className="space-y-4">
      {list.isLoading && <Loading />}
      {!list.isLoading && !days.length && <div className="text-sm text-slate-500">{t('Không có lịch việc trong khoảng này')}</div>}
      {days.map(([day, jobs]) => (
        <Card key={day} title={d(jobs[0].startAt)}>
          <div className="divide-y divide-slate-100">
            {jobs.map((j) => (
              <div key={j.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
                <div className="w-40 shrink-0 tabular-nums">
                  {dt(j.startAt).slice(0, 5)} → {dt(j.endAt)}
                </div>
                <Badge color={KIND_COLOR[j.kind]}>{jobKindLabel(j.kind)}</Badge>
                <div className="min-w-48 flex-1">
                  <Link className="font-medium text-brand-700 hover:underline" to={`/rentals/${j.rentalId}`}>
                    {j.eventName}
                  </Link>
                  <span className="text-slate-500">
                    {' '}
                    · {j.rentalCode}
                    {j.venueName ? ` · ${j.venueName}` : ''}
                  </span>
                </div>
                <div className="w-40">{j.crewName ?? <Badge color="red">{t('Chưa phân đội')}</Badge>}</div>
                <div className="w-28">{j.vehiclePlate ? <span className="font-mono">{j.vehiclePlate}</span> : (j.kind === 'operate' ? '' : <Badge color="amber">{t('Chưa có xe')}</Badge>)}</div>
                <div className="w-36 text-slate-600">
                  {j.staffCount} {t('người')} × {j.shifts} {t('ca')}
                  {j.laborMinor ? ` · ${money(j.laborMinor)}` : ''}
                </div>
                <div className="flex items-center gap-1">
                  {j.status !== 'planned' && <Badge color={j.status === 'done' ? 'green' : 'slate'}>{jobStatusLabel(j.status)}</Badge>}
                  {j.status === 'planned' && can('jobs.complete') && (
                    <Button data-tour="jobs-done" size="sm" variant="outline" onClick={() => void complete(j)}>
                      <CheckCircle2 size={14} /> {t('Xong')}
                    </Button>
                  )}
                  {j.status === 'planned' && can('jobs.write') && (
                    <>
                      <Button size="sm" variant="ghost" aria-label={t('Sửa')} onClick={() => void loadRental(j)}>
                        <Pencil size={14} />
                      </Button>
                      <Button size="sm" variant="ghost" aria-label={t('Hủy')} onClick={() => setCancelling(j)}>
                        <XCircle size={14} />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      ))}
      </div>
      {editing && <JobDialog rental={editing.rental} job={editing.job} onClose={() => setEditing(null)} onSaved={refresh} />}
      {cancelling && (
        <ReasonDialog
          title={t('Hủy lịch việc')}
          label={t('Lý do')}
          onClose={() => setCancelling(null)}
          onSubmit={async (reason) => {
            await api.post(`/jobs/${cancelling.id}/cancel`, { reason });
            toast(t('Đã hủy lịch việc'));
            refresh();
          }}
        />
      )}
    </div>
  );
}
