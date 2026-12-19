// SPDX-License-Identifier: GPL-3.0-or-later
// Thiết bị: tài sản theo serial (từng chiếc, BR-01) hoặc kho theo số lượng (bàn ghế, micro, tấm sân khấu); giờ máy,
// bảo dưỡng định kỳ (BR-23), kiểm định an toàn (BR-08), khóa không đạt an toàn (BR-24), khấu hao (BR-27).
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import { Download, Plus } from 'lucide-react';
import { ASSET_CATEGORIES, ASSET_STATES, DOC_TYPES } from '@event/shared';
import { api, download, errMsg } from '../lib/api.ts';
import { assetStateLabel, categoryLabel, d, docTypeLabel, dt, maintKindLabel, meter, money, units } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Alert, Badge, Button, Field, Input, Modal, MoneyInput, PageHeader, Select, Table, Tabs } from '../components/ui.tsx';
import { DateInput } from '../components/DateTime.tsx';
import { confirmDialog } from '../components/dialogs.tsx';
import { BranchSelect, StatusBadge } from './Rentals.tsx';

const STATE_COLOR: Record<string, 'green' | 'blue' | 'amber' | 'red' | 'slate'> = { ready: 'green', on_rent: 'blue', maintenance: 'amber', unsafe: 'red', retired: 'slate' };
export function AssetStateBadge({ state }: { state: string }) {
  return <Badge color={STATE_COLOR[state] ?? 'slate'}>{assetStateLabel(state)}</Badge>;
}
export function DocBadge({ status }: { status: string }) {
  if (status === 'expired') return <Badge color="red">{t('Kiểm định hết hạn')}</Badge>;
  if (status === 'expiring') return <Badge color="amber">{t('Kiểm định sắp hết hạn')}</Badge>;
  if (status === 'missing') return <Badge color="red">{t('Thiếu kiểm định')}</Badge>;
  return null;
}
export function ServiceBadge({ service }: { service: { due: boolean; soon: boolean } }) {
  if (service.due) return <Badge color="red">{t('Đến hạn bảo dưỡng')}</Badge>;
  if (service.soon) return <Badge color="amber">{t('Sắp đến hạn bảo dưỡng')}</Badge>;
  return null;
}
/** Mô tả kỳ bảo dưỡng: còn N giờ máy / tới ngày. */
export function serviceText(s: { hoursLeft: number | null; dueAt: number | null }) {
  return [s.hoursLeft !== null ? (s.hoursLeft < 0 ? t('quá {n} giờ máy', { n: -s.hoursLeft }) : t('còn {n} giờ máy', { n: s.hoursLeft })) : null, s.dueAt ? d(s.dueAt) : null].filter(Boolean).join(' / ') || '—';
}

export default function Assets() {
  const can = useApp((s) => s.can);
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const [category, setCategory] = useState('');
  const [branchId, setBranchId] = useState('');
  const [edit, setEdit] = useState<any | null>(null);
  const openId = sp.get('id');
  const list = useQuery({
    queryKey: ['assets', q, state, category, branchId],
    queryFn: () => api.get<any[]>(`/assets?q=${encodeURIComponent(q)}&state=${state}&category=${category}&branchId=${branchId}`),
  });
  const exportXlsx = async () => {
    try {
      await download(`/assets?format=xlsx&state=${state}&category=${category}&branchId=${branchId}`, 'danh-sach-thiet-bi.xlsx');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Thiết bị & kiểm định')}
        actions={
          <>
            <Button variant="outline" onClick={() => void exportXlsx()}>
              <Download size={16} /> {t('Xuất Excel')}
            </Button>
            {can('assets.write') && (
              <Button data-tour="assets-add" onClick={() => setEdit({})}>
                <Plus size={16} /> {t('Thêm thiết bị')}
              </Button>
            )}
          </>
        }
      />
      <div data-tour="assets-filter" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Input placeholder={t('Mã, serial, hãng, model…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <Select value={state} onChange={(e) => setState(e.target.value)}>
          <option value="">{t('Mọi trạng thái')}</option>
          {ASSET_STATES.map((s) => (
            <option key={s} value={s}>
              {assetStateLabel(s)}
            </option>
          ))}
        </Select>
        <Select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">{t('Mọi nhóm thiết bị')}</option>
          {ASSET_CATEGORIES.map((k) => (
            <option key={k} value={k}>
              {categoryLabel(k)}
            </option>
          ))}
        </Select>
        <BranchSelect value={branchId} onChange={setBranchId} />
      </div>
      <Table
        rows={list.data ?? []}
        rowKey={(r) => r.id}
        onRow={(r) => setSp({ id: r.id })}
        columns={[
          {
            key: 'c',
            header: t('Mã / serial'),
            render: (r) => (
              <span>
                <span className="font-mono font-semibold">{r.code}</span>
                {r.serial && <span className="block font-mono text-xs text-[var(--muted)]">{r.serial}</span>}
              </span>
            ),
          },
          { key: 't', header: t('Loại thiết bị'), render: (r) => `${r.typeName} · ${categoryLabel(r.category)}` },
          { key: 'b', header: t('Chi nhánh'), render: (r) => r.branchName },
          {
            key: 'q',
            header: t('Số lượng / giờ máy'),
            align: 'right',
            render: (r) =>
              r.tracking === 'bulk' ? (
                <span>
                  {units(r.quantity, r.unit)}
                  <span className="block text-xs text-[var(--muted)]">
                    {t('Đang thuê {n}', { n: r.qtyOut })}
                    {r.qtyRepair ? ` · ${t('Đang sửa {n}', { n: r.qtyRepair })}` : ''}
                  </span>
                </span>
              ) : (
                meter(r.meterHours)
              ),
          },
          {
            key: 'w',
            header: t('Cảnh báo'),
            render: (r) => (
              <span className="flex flex-wrap gap-1">
                <DocBadge status={r.inspection} />
                <ServiceBadge service={r.service} />
              </span>
            ),
          },
          { key: 's', header: t('Trạng thái'), render: (r) => <AssetStateBadge state={r.state} /> },
        ]}
      />
      {openId && <AssetDetail id={openId} onClose={() => setSp({})} onEdit={(a) => setEdit(a)} />}
      {edit && <AssetForm asset={edit.id ? edit : null} onClose={() => setEdit(null)} />}
    </div>
  );
}

function AssetForm({ asset, onClose }: { asset: any | null; onClose: () => void }) {
  const qc = useQueryClient();
  const me = useApp((s) => s.me)!;
  const types = useQuery({ queryKey: ['asset-types'], queryFn: () => api.get<any[]>('/asset-types') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api.get<any[]>('/branches') });
  const [f, setF] = useState({
    typeId: asset?.typeId ?? '',
    branchId: asset?.branchId ?? me.user.branchId ?? '',
    code: asset?.code ?? '',
    serial: asset?.serial ?? '',
    quantity: String(asset?.quantity ?? 1),
    brand: asset?.brand ?? '',
    model: asset?.model ?? '',
    year: asset?.year ? String(asset.year) : '',
    meterHours: String(asset?.meterHours ?? 0),
    fuelPct: String(asset?.fuelPct ?? 100),
    lastServiceMeter: asset ? String(asset.lastServiceMeter) : '',
    note: asset?.note ?? '',
  });
  const [purchase, setPurchase] = useState<number | null>(asset?.purchaseCostMinor ?? null);
  const [purchasedAt, setPurchasedAt] = useState<number | null>(asset?.purchasedAt ?? null);
  const [lastServiceAt, setLastServiceAt] = useState<number | null>(asset?.lastServiceAt ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!f.typeId && types.data?.[0]) setF((x) => ({ ...x, typeId: types.data![0].id }));
    if (!f.branchId && branches.data?.[0]) setF((x) => ({ ...x, branchId: branches.data![0].id }));
  }, [types.data, branches.data, f.typeId, f.branchId]);
  const type = types.data?.find((x) => x.id === f.typeId);
  const bulk = type?.tracking === 'bulk';
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const intOrNull = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.floor(Number(v))));
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = {
        typeId: f.typeId,
        branchId: f.branchId,
        code: f.code || null,
        serial: bulk ? null : f.serial || null,
        quantity: bulk ? Math.max(1, intOrNull(f.quantity) ?? 1) : 1,
        brand: f.brand || null,
        model: f.model || null,
        year: intOrNull(f.year),
        meterHours: bulk ? 0 : (intOrNull(f.meterHours) ?? 0),
        fuelPct: Math.min(100, intOrNull(f.fuelPct) ?? 100),
        purchaseCostMinor: purchase,
        purchasedAt,
        lastServiceAt,
        lastServiceMeter: bulk ? null : intOrNull(f.lastServiceMeter),
        note: f.note || null,
      };
      if (asset) await api.put(`/assets/${asset.id}`, body);
      else await api.post('/assets', body);
      toast(t('Đã lưu thiết bị'));
      void qc.invalidateQueries({ queryKey: ['assets'] });
      void qc.invalidateQueries({ queryKey: ['asset'] });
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
      size="lg"
      onClose={onClose}
      title={asset ? t('Sửa thiết bị {code}', { code: asset.code }) : t('Thêm thiết bị')}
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
      {types.data?.length === 0 && <Alert kind="warn">{t('Chưa có loại thiết bị. Vào Loại thiết bị & bảng giá để tạo trước.')}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Loại thiết bị & bảng giá')}>
          <Select value={f.typeId} onChange={set('typeId')}>
            {types.data?.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Chi nhánh')}>
          <Select value={f.branchId} disabled={!!me.user.branchId} onChange={set('branchId')}>
            {branches.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        {bulk ? (
          <Field label={t('Số lượng trong kho ({unit})', { unit: type?.unit ?? '' })} hint={asset ? t('Đổi số lượng bằng nút Nhập thêm / ghi giảm') : undefined}>
            <Input inputMode="numeric" disabled={!!asset} value={f.quantity} onChange={set('quantity')} />
          </Field>
        ) : (
          <Field label={t('Số serial')}>
            <Input autoFocus value={f.serial} placeholder="KX017-0001" onChange={set('serial')} />
          </Field>
        )}
        <Field label={t('Mã thiết bị (để trống tự sinh)')}>
          <Input value={f.code} onChange={set('code')} />
        </Field>
        <Field label={t('Hãng')}>
          <Input value={f.brand} onChange={set('brand')} />
        </Field>
        <Field label={t('Model')}>
          <Input value={f.model} onChange={set('model')} />
        </Field>
        <Field label={t('Năm sản xuất')}>
          <Input inputMode="numeric" value={f.year} onChange={set('year')} />
        </Field>
        {!bulk && (
          <>
            <Field label={t('Đồng hồ giờ máy hiện tại')}>
              <Input inputMode="numeric" value={f.meterHours} onChange={set('meterHours')} />
            </Field>
            <Field label={t('Mức nhiên liệu (%)')}>
              <Input inputMode="numeric" value={f.fuelPct} onChange={set('fuelPct')} />
            </Field>
            <Field label={t('Giờ máy lần bảo dưỡng gần nhất')}>
              <Input inputMode="numeric" value={f.lastServiceMeter} placeholder={f.meterHours} onChange={set('lastServiceMeter')} />
            </Field>
          </>
        )}
        <Field label={t('Ngày bảo dưỡng gần nhất')}>
          <DateInput value={lastServiceAt} onChange={setLastServiceAt} />
        </Field>
        <Field label={t('Nguyên giá (tính khấu hao, lợi nhuận)')}>
          <MoneyInput value={purchase} onChange={setPurchase} />
        </Field>
        <Field label={t('Ngày mua')}>
          <DateInput value={purchasedAt} onChange={setPurchasedAt} />
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={f.note} onChange={set('note')} />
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

/** Hộp nhập lý do (thay window.prompt). */
export function ReasonDialog({ title, label, onClose, onSubmit }: { title: string; label: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ok = async () => {
    if (reason.trim().length < 3) return setErr(t('Cần nhập lý do (ít nhất 3 ký tự)'));
    setBusy(true);
    try {
      await onSubmit(reason.trim());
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
      size="sm"
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={busy} onClick={() => void ok()}>
            {t('Xác nhận')}
          </Button>
        </>
      }
    >
      <Field label={label} error={err}>
        <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void ok()} />
      </Field>
    </Modal>
  );
}

function QtyDialog({ asset, onClose, onSaved }: { asset: any; onClose: () => void; onSaved: () => void }) {
  const [delta, setDelta] = useState('');
  const [sign, setSign] = useState<'1' | '-1'>('1');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try {
      await api.post(`/assets/${asset.id}/quantity`, { delta: Number(sign) * Math.floor(Number(delta)), reason });
      toast(t('Đã cập nhật số lượng'));
      onSaved();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  return (
    <Modal
      open
      size="sm"
      onClose={onClose}
      title={t('Nhập thêm / ghi giảm')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button onClick={() => void save()}>{t('Lưu')}</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Select value={sign} onChange={(e) => setSign(e.target.value as '1' | '-1')}>
          <option value="1">{t('Nhập thêm')}</option>
          <option value="-1">{t('Ghi giảm (thanh lý, mất, hỏng)')}</option>
        </Select>
        <Field label={t('Số lượng ({unit})', { unit: asset.unit })}>
          <Input autoFocus inputMode="numeric" value={delta} onChange={(e) => setDelta(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label={t('Lý do')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {err && <Alert kind="error">{err}</Alert>}
      </div>
    </Modal>
  );
}

function AssetDetail({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (a: any) => void }) {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const nav = useNavigate();
  const [tab, setTab] = useState<'docs' | 'rentals' | 'maintenance' | 'moves'>('docs');
  const [doc, setDoc] = useState<any | null>(null);
  const [stateTo, setStateTo] = useState<'ready' | 'retired' | 'unsafe' | null>(null);
  const [qtyOpen, setQtyOpen] = useState(false);
  const a = useQuery({ queryKey: ['asset', id], queryFn: () => api.get<any>(`/assets/${id}`) });
  const rentals = useQuery({ queryKey: ['rentals', 'asset', id], queryFn: () => api.get<{ items: any[] }>(`/rentals?assetId=${id}&limit=100`), enabled: tab === 'rentals' });
  const maint = useQuery({ queryKey: ['maintenance', 'asset', id], queryFn: () => api.get<any[]>(`/maintenance?assetId=${id}`), enabled: tab === 'maintenance' && can('maintenance.read') });
  const x = a.data;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['asset', id] });
    void qc.invalidateQueries({ queryKey: ['assets'] });
  };
  const delDoc = async (dd: any) => {
    if (!(await confirmDialog(t('Xóa giấy tờ'), docTypeLabel(dd.docType), t('Xóa'), true))) return;
    try {
      await api.del(`/assets/${id}/documents/${dd.id}`);
      refresh();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const stateTitle: Record<string, string> = {
    retired: t('Lý do ngừng khai thác'),
    ready: x?.state === 'unsafe' ? t('Đã khắc phục gì (mở khóa an toàn)') : t('Lý do đưa trở lại cho thuê'),
    unsafe: t('Lỗi an toàn phát hiện'),
  };
  const bulk = x?.tracking === 'bulk';
  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      title={x ? `${x.code} · ${x.typeName}` : t('Thiết bị')}
      footer={
        x && (
          <>
            {can('maintenance.write') && x.state === 'ready' && (
              <Button variant="danger" onClick={() => setStateTo('unsafe')}>
                {t('Khóa không đạt an toàn')}
              </Button>
            )}
            {can('maintenance.write') && x.state === 'unsafe' && (
              <Button variant="outline" onClick={() => setStateTo('ready')}>
                {t('Mở khóa an toàn')}
              </Button>
            )}
            {can('assets.write') && (x.state === 'ready' || x.state === 'unsafe') && (
              <Button variant="outline" onClick={() => setStateTo('retired')}>
                {t('Ngừng khai thác')}
              </Button>
            )}
            {can('assets.write') && x.state === 'retired' && (
              <Button variant="outline" onClick={() => setStateTo('ready')}>
                {t('Cho thuê lại')}
              </Button>
            )}
            {can('assets.write') && bulk && (
              <Button variant="outline" onClick={() => setQtyOpen(true)}>
                {t('Nhập thêm / ghi giảm')}
              </Button>
            )}
            {can('assets.write') && (
              <Button variant="outline" onClick={() => onEdit(x)}>
                {t('Sửa thông tin')}
              </Button>
            )}
          </>
        )
      }
    >
      {x && (
        <div className="space-y-4">
          {x.state === 'unsafe' && <Alert kind="error">{t('Không đạt an toàn: {r}', { r: x.stateReason ?? '' })}</Alert>}
          <div className="grid grid-cols-2 gap-2 text-sm lg:grid-cols-4">
            <div>
              <div className="text-slate-500">{t('Trạng thái')}</div>
              <AssetStateBadge state={x.state} />
            </div>
            {bulk ? (
              <>
                <div>
                  <div className="text-slate-500">{t('Tồn kho')}</div>
                  <div className="font-semibold">{units(x.quantity, x.unit)}</div>
                </div>
                <div>
                  <div className="text-slate-500">{t('Đang cho thuê')}</div>
                  <div className="font-semibold">{units(x.qtyOut, x.unit)}</div>
                </div>
                <div>
                  <div className="text-slate-500">{t('Đang sửa')}</div>
                  <div className="font-semibold">{units(x.qtyRepair, x.unit)}</div>
                </div>
              </>
            ) : (
              <>
                <div>
                  <div className="text-slate-500">{t('Đồng hồ giờ máy')}</div>
                  <div className="font-semibold">{meter(x.meterHours)}</div>
                </div>
                <div>
                  <div className="text-slate-500">{t('Nhiên liệu')}</div>
                  <div className="font-semibold">{x.fuelPct}%</div>
                </div>
                <div>
                  <div className="text-slate-500">{t('Bảo dưỡng tiếp theo')}</div>
                  <div className={x.service.due ? 'font-semibold text-red-700' : x.service.soon ? 'font-semibold text-amber-700' : 'font-semibold'}>{serviceText(x.service)}</div>
                </div>
              </>
            )}
            <div>
              <div className="text-slate-500">{t('Serial')}</div>
              <div className="font-mono">{x.serial ?? '—'}</div>
            </div>
            <div>
              <div className="text-slate-500">{t('Hãng / model / năm')}</div>
              <div>{[x.brand, x.model, x.year].filter(Boolean).join(' / ') || '—'}</div>
            </div>
            <div>
              <div className="text-slate-500">{t('Nguyên giá / còn lại')}</div>
              <div>
                {money(x.purchaseCostMinor)} / {money(x.bookValueMinor)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">{t('Chi nhánh')}</div>
              <div>{x.branchName}</div>
            </div>
          </div>
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { value: 'docs', label: t('Kiểm định & giấy tờ') },
              { value: 'rentals', label: t('Lịch sử cho thuê') },
              { value: 'maintenance', label: t('Bảo dưỡng / sửa chữa') },
              ...(bulk ? [{ value: 'moves' as const, label: t('Nhập / ghi giảm') }] : []),
            ]}
          />
          {tab === 'docs' && (
            <>
              <Table
                rows={x.documents}
                rowKey={(r: any) => r.id}
                onRow={can('assets.write') ? (r: any) => setDoc(r) : undefined}
                empty={t('Chưa có giấy tờ')}
                columns={[
                  { key: 't', header: t('Loại giấy tờ'), render: (r: any) => docTypeLabel(r.docType) },
                  { key: 'n', header: t('Số'), render: (r: any) => r.number ?? '' },
                  { key: 'e', header: t('Hết hạn'), render: (r: any) => (r.expiresAt ? d(r.expiresAt) : t('Không thời hạn')) },
                  { key: 's', header: '', render: (r: any) => <DocBadge status={r.status} /> },
                  {
                    key: 'x',
                    header: '',
                    render: (r: any) =>
                      can('assets.write') ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={(e) => {
                            e.stopPropagation();
                            void delDoc(r);
                          }}
                        >
                          {t('Xóa')}
                        </Button>
                      ) : null,
                  },
                ]}
              />
              {can('assets.write') && (
                <Button size="sm" variant="outline" onClick={() => setDoc({})}>
                  <Plus size={14} /> {t('Thêm giấy tờ')}
                </Button>
              )}
            </>
          )}
          {tab === 'rentals' && (
            <Table
              rows={rentals.data?.items ?? []}
              rowKey={(r) => r.id}
              onRow={(r) => nav(`/rentals/${r.id}`)}
              columns={[
                { key: 'c', header: t('Số hợp đồng'), render: (r) => <span className="font-mono">{r.code}</span> },
                { key: 'k', header: t('Khách hàng'), render: (r) => r.customerName },
                { key: 's', header: t('Bắt đầu'), render: (r) => dt(r.actualStartAt ?? r.startAt) },
                { key: 'e', header: t('Kết thúc'), render: (r) => dt(r.actualEndAt ?? r.endAt) },
                { key: 't', header: t('Tổng tiền'), align: 'right', render: (r) => money(r.totalMinor) },
                { key: 'st', header: '', render: (r) => <StatusBadge status={r.status} overdue={r.overdue} /> },
              ]}
            />
          )}
          {tab === 'maintenance' && (
            <Table
              rows={maint.data ?? []}
              rowKey={(r) => r.id}
              onRow={(r) => nav(`/maintenance?id=${r.id}`)}
              columns={[
                { key: 'c', header: t('Mã phiếu'), render: (r) => <span className="font-mono">{r.code}</span> },
                { key: 'k', header: t('Loại'), render: (r) => maintKindLabel(r.kind) },
                { key: 't', header: t('Nội dung'), render: (r) => r.title },
                { key: 's', header: t('Thời gian'), render: (r) => dt(r.doneAt ?? r.startAt) },
                { key: 'm', header: t('Chi phí'), align: 'right', render: (r) => money(r.costMinor || r.estimatedCostMinor) },
              ]}
            />
          )}
          {tab === 'moves' && (
            <Table
              rows={x.qtyMoves}
              rowKey={(r: any) => r.id}
              columns={[
                { key: 'a', header: t('Thời gian'), render: (r: any) => dt(r.createdAt) },
                { key: 'd', header: t('Số lượng'), align: 'right', render: (r: any) => (r.delta > 0 ? `+${r.delta}` : r.delta) },
                { key: 'r', header: t('Lý do'), render: (r: any) => r.reason },
                { key: 'u', header: t('Người thực hiện'), render: (r: any) => r.createdBy ?? t('Hệ thống') },
              ]}
            />
          )}
        </div>
      )}
      {doc && <DocForm assetId={id} doc={doc.id ? doc : null} onClose={() => setDoc(null)} onSaved={refresh} />}
      {stateTo && (
        <ReasonDialog
          title={stateTitle[stateTo]!}
          label={t('Lý do')}
          onClose={() => setStateTo(null)}
          onSubmit={async (reason) => {
            await api.post(`/assets/${id}/state`, { state: stateTo, reason });
            toast(t('Đã cập nhật trạng thái thiết bị'));
            refresh();
          }}
        />
      )}
      {qtyOpen && x && <QtyDialog asset={x} onClose={() => setQtyOpen(false)} onSaved={refresh} />}
    </Modal>
  );
}

function DocForm({ assetId, doc, onClose, onSaved }: { assetId: string; doc: any | null; onClose: () => void; onSaved: () => void }) {
  const [docType, setDocType] = useState(doc?.docType ?? 'inspection');
  const [number, setNumber] = useState(doc?.number ?? '');
  const [issuedAt, setIssuedAt] = useState<number | null>(doc?.issuedAt ?? null);
  const [expiresAt, setExpiresAt] = useState<number | null>(doc?.expiresAt ?? null);
  const [note, setNote] = useState(doc?.note ?? '');
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try {
      const body = { docType, number: number || null, issuedAt, expiresAt, note: note || null };
      if (doc) await api.put(`/assets/${assetId}/documents/${doc.id}`, body);
      else await api.post(`/assets/${assetId}/documents`, body);
      onSaved();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={doc ? t('Sửa giấy tờ') : t('Thêm giấy tờ')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button onClick={() => void save()}>{t('Lưu')}</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Loại giấy tờ')}>
          <Select value={docType} onChange={(e) => setDocType(e.target.value)}>
            {DOC_TYPES.map((x) => (
              <option key={x} value={x}>
                {docTypeLabel(x)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Số giấy tờ')}>
          <Input value={number} onChange={(e) => setNumber(e.target.value)} />
        </Field>
        <Field label={t('Ngày cấp')}>
          <DateInput value={issuedAt} onChange={setIssuedAt} />
        </Field>
        <Field label={t('Ngày hết hạn (để trống nếu không thời hạn)')}>
          <DateInput value={expiresAt} onChange={setExpiresAt} />
        </Field>
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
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
