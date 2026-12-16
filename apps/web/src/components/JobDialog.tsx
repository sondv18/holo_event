// SPDX-License-Identifier: GPL-3.0-or-later
// Lên lịch / sửa một việc của sự kiện: giao lắp, vận hành, thu hồi; đội, xe, số người tính ca (BR-30, BR-31, BR-32).
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { JOB_KINDS } from '@event/shared';
import { api, errMsg, newIdemKey } from '../lib/api.ts';
import { toast } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { dt, jobKindLabel } from '../lib/format.ts';
import { Alert, Button, Checkbox, Field, Input, Modal, Select } from './ui.tsx';
import { DateTimeInput } from './DateTime.tsx';

export interface RentalWindow {
  id: string;
  code: string;
  startAt: number;
  endAt: number;
  event: { startAt: number; endAt: number };
}

/** Khung giờ gợi ý theo pha. */
function suggest(kind: string, r: RentalWindow) {
  if (kind === 'setup') return { startAt: r.startAt, endAt: r.event.startAt };
  if (kind === 'operate') return { startAt: r.event.startAt, endAt: r.event.endAt };
  return { startAt: r.event.endAt, endAt: r.endAt };
}

export function JobDialog({ rental, job, onClose, onSaved }: { rental: RentalWindow; job?: any; onClose: () => void; onSaved: () => void }) {
  const crews = useQuery({ queryKey: ['crews'], queryFn: () => api.get<any[]>('/crews') });
  const vehicles = useQuery({ queryKey: ['vehicles'], queryFn: () => api.get<any[]>('/vehicles') });
  const [f, setF] = useState<any>(() =>
    job
      ? { kind: job.kind, startAt: job.startAt, endAt: job.endAt, crewId: job.crewId ?? '', vehicleId: job.vehicleId ?? '', staffCount: job.staffCount, billable: job.billable, note: job.note ?? '', reason: '' }
      : { kind: 'setup', ...suggest('setup', rental), crewId: '', vehicleId: '', staffCount: 3, billable: true, note: '', reason: '' },
  );
  const [key] = useState(newIdemKey);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setErr(null);
    setBusy(true);
    try {
      const common = {
        startAt: f.startAt,
        endAt: f.endAt,
        crewId: f.crewId || null,
        vehicleId: f.vehicleId || null,
        staffCount: Number(f.staffCount) || 0,
        billable: f.billable,
        note: f.note || null,
      };
      if (job) await api.patch(`/jobs/${job.id}`, { ...common, reason: f.reason || null });
      else await api.post('/jobs', { rentalId: rental.id, kind: f.kind, ...common, clientKey: key });
      toast(t('Đã lưu lịch việc'));
      onSaved();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={job ? t('Sửa lịch việc') : t('Lên lịch việc')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="rounded-md bg-slate-50 p-2 text-xs text-slate-600">
          {t('Khóa thiết bị')}: {dt(rental.startAt)} → {dt(rental.endAt)} · {t('Sự kiện')}: {dt(rental.event.startAt)} → {dt(rental.event.endAt)}
        </div>
        <Field label={t('Việc')}>
          <Select disabled={!!job} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value, ...suggest(e.target.value, rental) })}>
            {JOB_KINDS.map((k) => (
              <option key={k} value={k}>
                {jobKindLabel(k)}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Bắt đầu')}>
            <DateTimeInput value={f.startAt} onChange={(v) => setF({ ...f, startAt: v })} />
          </Field>
          <Field label={t('Kết thúc')}>
            <DateTimeInput value={f.endAt} onChange={(v) => setF({ ...f, endAt: v })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Đội kỹ thuật')}>
            <Select value={f.crewId} onChange={(e) => setF({ ...f, crewId: e.target.value })}>
              <option value="">{t('Chưa phân đội')}</option>
              {(crews.data ?? [])
                .filter((c) => c.active || c.id === f.crewId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label={t('Xe')}>
            <Select value={f.vehicleId} onChange={(e) => setF({ ...f, vehicleId: e.target.value })}>
              <option value="">{t('Không dùng xe')}</option>
              {(vehicles.data ?? [])
                .filter((v) => v.active || v.id === f.vehicleId)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate}
                    {v.name ? ` · ${v.name}` : ''}
                  </option>
                ))}
            </Select>
          </Field>
        </div>
        <Field label={t('Số kỹ thuật viên tính ca')} hint={t('Nhân công = số người × số ca × đơn giá ca (Cài đặt).')}>
          <Input type="number" min={0} value={f.staffCount} onChange={(e) => setF({ ...f, staffCount: e.target.value })} />
        </Field>
        <Checkbox checked={f.billable} onChange={(v) => setF({ ...f, billable: v })} label={t('Tính nhân công cho khách')} />
        <Field label={t('Ghi chú')}>
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        {job && (
          <Field label={t('Lý do sửa')}>
            <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
          </Field>
        )}
        {err && <Alert kind="error">{err}</Alert>}
      </div>
    </Modal>
  );
}
