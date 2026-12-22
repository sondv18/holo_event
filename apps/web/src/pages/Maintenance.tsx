// SPDX-License-Identifier: GPL-3.0-or-later
// Bảo dưỡng / sửa chữa / kiểm định: lên lịch (giữ lịch thiết bị, hàng số lượng giữ đúng số đơn vị — BR-18), bắt đầu
// (khóa), hoàn tất (công thợ, phụ tùng, giờ máy, số hỏng không sửa được). Phiếu định kỳ do hệ thống tự lập khi
// máy đến hạn theo giờ máy hoặc ngày (BR-23); bảo trì tại sự kiện ghi từ đơn thuê (BR-28).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Plus, Trash2 } from 'lucide-react';
import { DAY_MS, MAINT_KINDS } from '@event/shared';
import { api, errMsg } from '../lib/api.ts';
import { dt, maintKindLabel, meter, money, units } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Alert, Badge, Button, Field, Input, Modal, MoneyInput, PageHeader, Select, Table } from '../components/ui.tsx';
import { DateTimeInput, nextHalfHour } from '../components/DateTime.tsx';
import { ReasonDialog } from './Assets.tsx';

const STATUS: Record<string, [string, 'slate' | 'amber' | 'green' | 'red' | 'blue']> = {
  planned: ['Đã lên lịch', 'blue'],
  in_progress: ['Đang làm', 'amber'],
  done: ['Hoàn tất', 'green'],
  cancelled: ['Đã hủy', 'red'],
};
/** Loại phiếu lập tay (onsite chỉ ghi từ đơn thuê) */
const MANUAL_KINDS = MAINT_KINDS.filter((k) => k !== 'onsite');

export default function Maintenance() {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const [status, setStatus] = useState('planned,in_progress');
  const [kind, setKind] = useState('');
  const [creating, setCreating] = useState(false);
  const [completing, setCompleting] = useState<any | null>(null);
  const [cancelling, setCancelling] = useState<any | null>(null);
  const list = useQuery({ queryKey: ['maintenance', status, kind], queryFn: () => api.get<any[]>(`/maintenance?status=${status}&kind=${kind}`) });
  const openId = sp.get('id');
  const sel = list.data?.find((m) => m.id === openId);
  const refresh = () => {
    for (const k of ['maintenance', 'assets', 'asset', 'calendar', 'dashboard']) void qc.invalidateQueries({ queryKey: [k] });
  };
  const start = async (m: any) => {
    try {
      await api.post(`/maintenance/${m.id}/start`);
      toast(t('Đã cập nhật phiếu bảo dưỡng'));
      refresh();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Bảo dưỡng & sửa chữa')}
        actions={
          can('maintenance.write') && (
            <Button data-tour="maint-add" onClick={() => setCreating(true)}>
              <Plus size={16} /> {t('Lập phiếu')}
            </Button>
          )
        }
      >
        {t('Thiết bị đang bảo dưỡng / sửa bị khóa lịch, không đặt hay giao được cho khách. Máy đến hạn bảo dưỡng theo giờ máy hoặc ngày được tự lập phiếu.')}
      </PageHeader>
      <div className="flex flex-wrap gap-2" data-tour="maint-filter">
        <div className="w-56">
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="planned,in_progress">{t('Chưa xong')}</option>
            <option value="done">{t('Hoàn tất')}</option>
            <option value="cancelled">{t('Đã hủy')}</option>
            <option value="">{t('Tất cả')}</option>
          </Select>
        </div>
        <div className="w-56">
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{t('Mọi loại phiếu')}</option>
            {MAINT_KINDS.map((k) => (
              <option key={k} value={k}>
                {maintKindLabel(k)}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {sel && <Alert kind="info">{t('Đang xem phiếu {code}', { code: sel.code })}</Alert>}
      <div data-tour="maint-list">
        <Table
          rows={list.data ?? []}
          rowKey={(r) => r.id}
          onRow={(r) => setSp({ id: r.id })}
          columns={[
            { key: 'c', header: t('Mã phiếu'), render: (r) => <span className={r.id === openId ? 'font-mono font-bold text-brand-700' : 'font-mono'}>{r.code}</span> },
            {
              key: 'x',
              header: t('Thiết bị'),
              render: (r) => (
                <div>
                  <div className="font-mono font-semibold">
                    {r.serial ?? r.assetCode}
                    {r.tracking === 'bulk' && <span className="font-sans font-normal"> × {units(r.qty, r.unit)}</span>}
                  </div>
                  <div className="text-xs text-slate-500">{r.typeName}</div>
                </div>
              ),
            },
            {
              key: 't',
              header: t('Nội dung'),
              render: (r) => (
                <div>
                  <div>{r.title}</div>
                  <div className="text-xs text-slate-500">
                    {maintKindLabel(r.kind)}
                    {r.auto ? ` · ${t('tự động')}` : ''}
                    {r.vendor ? ` · ${r.vendor}` : ''}
                    {r.rentalCode && (
                      <>
                        {' · '}
                        <Link className="underline" to={`/rentals/${r.rentalId}`} onClick={(e) => e.stopPropagation()}>
                          {r.rentalCode}
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              ),
            },
            { key: 's', header: t('Thời gian'), render: (r) => (r.kind === 'onsite' ? dt(r.doneAt) : `${dt(r.startAt)} → ${dt(r.endAt)}`) },
            {
              key: 'm',
              header: t('Chi phí'),
              align: 'right',
              render: (r) =>
                r.status === 'done' ? (
                  <div>
                    {money(r.costMinor)}
                    {(r.laborCostMinor > 0 || r.partsCostMinor > 0) && (
                      <div className="text-xs text-slate-500">
                        {t('công {a} · phụ tùng {b}', { a: money(r.laborCostMinor), b: money(r.partsCostMinor) })}
                      </div>
                    )}
                  </div>
                ) : (
                  `~${money(r.estimatedCostMinor)}`
                ),
            },
            { key: 'st', header: t('Trạng thái'), render: (r) => <Badge color={STATUS[r.status]?.[1] ?? 'slate'}>{t(STATUS[r.status]?.[0] ?? r.status)}</Badge> },
            {
              key: 'a',
              header: '',
              render: (r) =>
                can('maintenance.write') && ['planned', 'in_progress'].includes(r.status) ? (
                  <span className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                    {r.status === 'planned' && (
                      <Button size="sm" variant="outline" onClick={() => void start(r)}>
                        {t('Bắt đầu')}
                      </Button>
                    )}
                    <Button size="sm" onClick={() => setCompleting(r)}>
                      {t('Hoàn tất')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setCancelling(r)}>
                      {t('Hủy')}
                    </Button>
                  </span>
                ) : null,
            },
          ]}
        />
      </div>
      {creating && <CreateForm onClose={() => setCreating(false)} onDone={refresh} />}
      {completing && <CompleteForm m={completing} onClose={() => setCompleting(null)} onDone={refresh} />}
      {cancelling && (
        <ReasonDialog
          title={t('Hủy phiếu {code}', { code: cancelling.code })}
          label={t('Lý do hủy phiếu bảo dưỡng')}
          onClose={() => setCancelling(null)}
          onSubmit={async (reason) => {
            await api.post(`/maintenance/${cancelling.id}/cancel`, { reason });
            toast(t('Đã cập nhật phiếu bảo dưỡng'));
            refresh();
          }}
        />
      )}
    </div>
  );
}

function CreateForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const assets = useQuery({ queryKey: ['assets', 'maint-pick'], queryFn: () => api.get<any[]>('/assets') });
  const [assetId, setAssetId] = useState('');
  const [kind, setKind] = useState<string>('repair');
  const [title, setTitle] = useState('');
  const [qty, setQty] = useState('1');
  const [startAt, setStartAt] = useState<number | null>(nextHalfHour());
  const [endAt, setEndAt] = useState<number | null>(nextHalfHour() + DAY_MS);
  const [vendor, setVendor] = useState('');
  const [est, setEst] = useState<number | null>(0);
  const [err, setErr] = useState<string | null>(null);
  const asset = assets.data?.find((a) => a.id === assetId);
  const save = async () => {
    try {
      await api.post('/maintenance', {
        assetId,
        kind,
        title: title || maintKindLabel(kind),
        qty: asset?.tracking === 'bulk' ? Math.max(1, Math.floor(Number(qty) || 1)) : 1,
        startAt,
        endAt,
        vendor: vendor || null,
        estimatedCostMinor: est ?? 0,
      });
      toast(t('Đã lập phiếu bảo dưỡng'));
      onDone();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={t('Lập phiếu bảo dưỡng / sửa chữa')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button disabled={!assetId} onClick={() => void save()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Thiết bị')}>
          <Select value={assetId} onChange={(e) => setAssetId(e.target.value)}>
            <option value="">{t('Chọn thiết bị…')}</option>
            {assets.data
              ?.filter((a) => a.state !== 'retired')
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.serial ?? a.code} · {a.typeName} · {a.tracking === 'bulk' ? units(a.quantity, a.unit) : meter(a.meterHours)}
                </option>
              ))}
          </Select>
        </Field>
        <Field label={t('Loại công việc')}>
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            {MANUAL_KINDS.map((k) => (
              <option key={k} value={k}>
                {maintKindLabel(k)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Nội dung')} className={asset?.tracking === 'bulk' ? undefined : 'sm:col-span-2'}>
          <Input value={title} placeholder={t('Thay dầu thủy lực, thay lọc gió…')} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        {asset?.tracking === 'bulk' && (
          <Field label={t('Số lượng đưa đi sửa ({unit})', { unit: asset.unit })}>
            <Input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} />
          </Field>
        )}
        <Field label={t('Bắt đầu')}>
          <DateTimeInput value={startAt} onChange={setStartAt} />
        </Field>
        <Field label={t('Dự kiến xong')}>
          <DateTimeInput value={endAt} onChange={setEndAt} />
        </Field>
        <Field label={t('Thợ / đơn vị làm')}>
          <Input value={vendor} onChange={(e) => setVendor(e.target.value)} />
        </Field>
        <Field label={t('Chi phí dự kiến')}>
          <MoneyInput value={est} onChange={setEst} />
        </Field>
      </div>
      {err && (
        <div className="mt-3">
          <Alert kind="error">{err}</Alert>
        </div>
      )}
    </Modal>
  );
}

interface PartRow {
  name: string;
  qty: string;
  cost: number | null;
}

function CompleteForm({ m, onClose, onDone }: { m: any; onClose: () => void; onDone: () => void }) {
  const [labor, setLabor] = useState<number | null>(m.estimatedCostMinor);
  const [parts, setParts] = useState<PartRow[]>([]);
  const [meterH, setMeterH] = useState('');
  const [scrapped, setScrapped] = useState('0');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const partsTotal = parts.reduce((s, p) => s + (Math.floor(Number(p.qty)) || 0) * (p.cost ?? 0), 0);
  const save = async () => {
    try {
      await api.post(`/maintenance/${m.id}/complete`, {
        laborCostMinor: labor ?? 0,
        parts: parts.filter((p) => p.name.trim()).map((p) => ({ name: p.name.trim(), qty: Math.max(1, Math.floor(Number(p.qty)) || 1), unitCostMinor: p.cost ?? 0 })),
        meterHours: m.tracking === 'serial' && meterH.trim() ? Math.max(0, Math.floor(Number(meterH))) : null,
        qtyScrapped: m.tracking === 'bulk' ? Math.floor(Number(scrapped)) || 0 : 0,
        note: note || null,
      });
      toast(t('Đã hoàn tất, thiết bị sẵn sàng cho thuê'));
      onDone();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  const setPart = (i: number, p: Partial<PartRow>) => setParts((x) => x.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={t('Hoàn tất {code} · {asset}', { code: m.code, asset: m.serial ?? m.assetCode })}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button onClick={() => void save()}>{t('Hoàn tất')}</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Tiền công')}>
          <MoneyInput value={labor} onChange={setLabor} />
        </Field>
        {m.tracking === 'serial' ? (
          <Field label={t('Giờ máy lúc xong (để trống nếu không đổi)')}>
            <Input inputMode="numeric" value={meterH} onChange={(e) => setMeterH(e.target.value.replace(/\D/g, ''))} />
          </Field>
        ) : (
          <Field label={t('Số không sửa được, ghi giảm tồn ({unit})', { unit: m.unit })} hint={t('Đang sửa {n}', { n: m.qty })}>
            <Input inputMode="numeric" value={scrapped} onChange={(e) => setScrapped(e.target.value.replace(/\D/g, ''))} />
          </Field>
        )}
        <div className="sm:col-span-2">
          <div className="mb-1 text-sm font-semibold">{t('Phụ tùng thay thế')}</div>
          <div className="space-y-2">
            {parts.map((p, i) => (
              <div key={i} className="grid grid-cols-[1fr_5rem_9rem_auto] gap-2">
                <Input placeholder={t('Tên phụ tùng')} value={p.name} onChange={(e) => setPart(i, { name: e.target.value })} />
                <Input inputMode="numeric" placeholder={t('SL')} value={p.qty} onChange={(e) => setPart(i, { qty: e.target.value.replace(/\D/g, '') })} />
                <MoneyInput value={p.cost} onChange={(v) => setPart(i, { cost: v })} />
                <Button size="sm" variant="ghost" aria-label={t('Xóa')} onClick={() => setParts((x) => x.filter((_, j) => j !== i))}>
                  <Trash2 size={14} />
                </Button>
              </div>
            ))}
            <Button size="sm" variant="outline" onClick={() => setParts((x) => [...x, { name: '', qty: '1', cost: 0 }])}>
              <Plus size={14} /> {t('Thêm phụ tùng')}
            </Button>
          </div>
        </div>
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <div className="mt-3 text-sm">
        {t('Tổng chi phí')}: <b>{money((labor ?? 0) + partsTotal)}</b>
        {m.kind === 'periodic' && <span className="text-slate-500"> · {t('Hoàn tất bảo dưỡng định kỳ sẽ đặt lại mốc giờ máy và ngày bảo dưỡng.')}</span>}
      </div>
      {err && (
        <div className="mt-3">
          <Alert kind="error">{err}</Alert>
        </div>
      )}
    </Modal>
  );
}
