// SPDX-License-Identifier: GPL-3.0-or-later
// Loại thiết bị & bảng giá: serial / theo số lượng, giá giờ / ngày / tuần, cọc mỗi đơn vị, giờ máy miễn phí,
// phí vượt giờ, phí trễ, nhiên liệu, giá bồi thường, chu kỳ bảo dưỡng, kiểm định, khấu hao (BR-04..07, BR-23, BR-25, BR-27).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { ASSET_CATEGORIES, TRACKING_MODES } from '@event/shared';
import { api, errMsg } from '../lib/api.ts';
import { categoryLabel, money, trackingLabel } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Alert, Badge, Button, Checkbox, Field, Input, Modal, MoneyInput, PageHeader, Select, Table } from '../components/ui.tsx';

export default function AssetTypes() {
  const can = useApp((s) => s.can);
  const list = useQuery({ queryKey: ['asset-types'], queryFn: () => api.get<any[]>('/asset-types') });
  const [edit, setEdit] = useState<any | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Loại thiết bị & bảng giá')}
        actions={
          can('assets.write') && (
            <Button data-tour="types-add" onClick={() => setEdit({})}>
              <Plus size={16} /> {t('Thêm loại thiết bị')}
            </Button>
          )
        }
      >
        {t('Giá thuê tính theo tuần → ngày → giờ, làm tròn lên theo giờ. Giờ lẻ không vượt giá một ngày.')}
      </PageHeader>
      <Table
        rows={list.data ?? []}
        rowKey={(r) => r.id}
        onRow={can('assets.write') ? (r) => setEdit(r) : undefined}
        columns={[
          {
            key: 'n',
            header: t('Loại thiết bị'),
            render: (r) => (
              <span>
                <span className="font-semibold">{r.name}</span> {!r.active && <Badge color="red">{t('Ngừng cho thuê')}</Badge>}
                {r.capacity && <span className="block text-xs text-[var(--muted)]">{r.capacity}</span>}
              </span>
            ),
          },
          {
            key: 'k',
            header: t('Nhóm'),
            render: (r) => (
              <span>
                {categoryLabel(r.category)} <Badge color={r.tracking === 'bulk' ? 'blue' : 'slate'}>{r.tracking === 'bulk' ? t('Số lượng') : t('Serial')}</Badge>
              </span>
            ),
          },
          { key: 'h', header: t('Giá giờ'), align: 'right', render: (r) => (r.rateHourMinor === null ? '—' : money(r.rateHourMinor)) },
          { key: 'd', header: t('Giá ngày'), align: 'right', render: (r) => `${money(r.rateDayMinor)} / ${r.unit}` },
          { key: 'w', header: t('Giá tuần'), align: 'right', render: (r) => (r.rateWeekMinor === null ? '—' : money(r.rateWeekMinor)) },
          { key: 'c', header: t('Cọc / đơn vị'), align: 'right', render: (r) => money(r.depositMinor) },
          { key: 'hp', header: t('Giờ máy / ngày'), align: 'right', render: (r) => (r.tracking === 'bulk' ? '—' : r.hoursPerDay === null ? t('Không giới hạn') : r.hoursPerDay) },
          {
            key: 's',
            header: t('Bảo dưỡng'),
            render: (r) =>
              [r.serviceIntervalHours ? t('{n} giờ máy', { n: r.serviceIntervalHours }) : null, r.serviceIntervalDays ? t('{n} ngày', { n: r.serviceIntervalDays }) : null].filter(Boolean).join(' / ') ||
              '—',
          },
          { key: 'a', header: t('Tồn'), align: 'right', render: (r) => `${r.totalQty} ${r.unit}` },
        ]}
      />
      {edit && <TypeForm type={edit.id ? edit : null} onClose={() => setEdit(null)} />}
    </div>
  );
}

const numOrNull = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.floor(Number(v))));
const numStr = (v: number | null | undefined, dflt = '') => (v === null || v === undefined ? dflt : String(v));

function TypeForm({ type, onClose }: { type: any | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(type?.name ?? '');
  const [category, setCategory] = useState(type?.category ?? 'machine');
  const [tracking, setTracking] = useState(type?.tracking ?? 'serial');
  const [unit, setUnit] = useState(type?.unit ?? 'cái');
  const [capacity, setCapacity] = useState(type?.capacity ?? '');
  const [rateHour, setRateHour] = useState<number | null>(type?.rateHourMinor ?? null);
  const [rateDay, setRateDay] = useState<number | null>(type?.rateDayMinor ?? null);
  const [rateWeek, setRateWeek] = useState<number | null>(type?.rateWeekMinor ?? null);
  const [deposit, setDeposit] = useState<number | null>(type?.depositMinor ?? 0);
  const [hoursPerDay, setHoursPerDay] = useState(type ? numStr(type.hoursPerDay) : '8');
  const [extraHour, setExtraHour] = useState<number | null>(type?.extraHourFeeMinor ?? 0);
  const [lateHour, setLateHour] = useState<number | null>(type?.lateHourFeeMinor ?? null);
  const [fuelPct, setFuelPct] = useState<number | null>(type?.fuelFeePerPctMinor ?? 0);
  const [replacement, setReplacement] = useState<number | null>(type?.replacementCostMinor ?? 0);
  const [svcHours, setSvcHours] = useState(numStr(type?.serviceIntervalHours));
  const [svcDays, setSvcDays] = useState(numStr(type?.serviceIntervalDays));
  const [svcDuration, setSvcDuration] = useState(numStr(type?.serviceDurationHours, '4'));
  const [inspection, setInspection] = useState<boolean>(type?.inspectionRequired ?? false);
  const [life, setLife] = useState(numStr(type?.usefulLifeMonths));
  const [accessories, setAccessories] = useState((type?.accessories ?? []).join(', '));
  const [active, setActive] = useState(type?.active ?? true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bulk = tracking === 'bulk';
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = {
        name,
        category,
        tracking,
        unit: unit.trim() || 'cái',
        capacity: capacity.trim() || null,
        rateHourMinor: rateHour || null,
        rateDayMinor: rateDay ?? 0,
        rateWeekMinor: rateWeek || null,
        depositMinor: deposit ?? 0,
        hoursPerDay: bulk ? null : numOrNull(hoursPerDay),
        extraHourFeeMinor: bulk ? 0 : (extraHour ?? 0),
        lateHourFeeMinor: lateHour || null,
        fuelFeePerPctMinor: bulk ? 0 : (fuelPct ?? 0),
        replacementCostMinor: replacement ?? 0,
        serviceIntervalHours: bulk ? null : numOrNull(svcHours) || null,
        serviceIntervalDays: numOrNull(svcDays) || null,
        serviceDurationHours: Math.max(1, numOrNull(svcDuration) ?? 4),
        inspectionRequired: inspection,
        usefulLifeMonths: numOrNull(life) || null,
        accessories: accessories
          .split(',')
          .map((s: string) => s.trim())
          .filter(Boolean),
        active,
      };
      if (type) await api.put(`/asset-types/${type.id}`, body);
      else await api.post('/asset-types', body);
      toast(t('Đã lưu loại thiết bị'));
      void qc.invalidateQueries({ queryKey: ['asset-types'] });
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const digits = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => set(e.target.value.replace(/\D/g, ''));
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={type ? t('Sửa loại thiết bị') : t('Thêm loại thiết bị')}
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
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label={t('Tên loại thiết bị')} className="sm:col-span-2">
          <Input autoFocus value={name} placeholder="Loa line array 12 inch" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t('Nhóm')}>
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            {ASSET_CATEGORIES.map((k) => (
              <option key={k} value={k}>
                {categoryLabel(k)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Cách theo dõi')}>
          <Select value={tracking} disabled={!!type?.assetCount} onChange={(e) => setTracking(e.target.value)}>
            {TRACKING_MODES.map((k) => (
              <option key={k} value={k}>
                {trackingLabel(k)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Đơn vị tính')}>
          <Input value={unit} placeholder="cái, bộ, tấm" onChange={(e) => setUnit(e.target.value)} />
        </Field>
        <Field label={t('Công suất / quy cách')}>
          <Input value={capacity} placeholder="1,7 tấn; 10 kVA" onChange={(e) => setCapacity(e.target.value)} />
        </Field>
        <Field label={t('Giá giờ (để trống = không thuê giờ)')}>
          <MoneyInput value={rateHour} onChange={setRateHour} />
        </Field>
        <Field label={t('Giá ngày (24 giờ)')}>
          <MoneyInput value={rateDay} onChange={setRateDay} />
        </Field>
        <Field label={t('Giá tuần (để trống = không có)')}>
          <MoneyInput value={rateWeek} onChange={setRateWeek} />
        </Field>
        <Field label={t('Cọc mỗi đơn vị')}>
          <MoneyInput value={deposit} onChange={setDeposit} />
        </Field>
        <Field label={t('Giá bồi thường khi mất (mỗi đơn vị)')}>
          <MoneyInput value={replacement} onChange={setReplacement} />
        </Field>
        <Field label={t('Phí trễ mỗi giờ (trống = theo giá giờ)')}>
          <MoneyInput value={lateHour} onChange={setLateHour} />
        </Field>
        {!bulk && (
          <>
            <Field label={t('Giờ máy miễn phí mỗi ngày (trống = không giới hạn)')}>
              <Input inputMode="numeric" value={hoursPerDay} onChange={digits(setHoursPerDay)} />
            </Field>
            <Field label={t('Phí mỗi giờ máy vượt')}>
              <MoneyInput value={extraHour} onChange={setExtraHour} />
            </Field>
            <Field label={t('Phí nhiên liệu thiếu mỗi 1%')}>
              <MoneyInput value={fuelPct} onChange={setFuelPct} />
            </Field>
            <Field label={t('Bảo dưỡng định kỳ mỗi (giờ máy)')}>
              <Input inputMode="numeric" value={svcHours} onChange={digits(setSvcHours)} />
            </Field>
          </>
        )}
        <Field label={t('Bảo dưỡng định kỳ mỗi (ngày)')}>
          <Input inputMode="numeric" value={svcDays} onChange={digits(setSvcDays)} />
        </Field>
        <Field label={t('Thời gian bảo dưỡng (giờ)')}>
          <Input inputMode="numeric" value={svcDuration} onChange={digits(setSvcDuration)} />
        </Field>
        <Field label={t('Khấu hao (số tháng sử dụng)')}>
          <Input inputMode="numeric" value={life} onChange={digits(setLife)} />
        </Field>
        <Field label={t('Phụ kiện kèm theo (cách nhau dấu phẩy)')} className="sm:col-span-2 lg:col-span-3">
          <Input value={accessories} placeholder="Chìa khóa, Gầu 30 cm, Sổ tay vận hành" onChange={(e) => setAccessories(e.target.value)} />
        </Field>
        <div className="space-y-2 sm:col-span-2 lg:col-span-3">
          <Checkbox checked={inspection} onChange={setInspection} label={t('Bắt buộc kiểm định an toàn còn hạn khi giao')} />
          <Checkbox checked={active} onChange={setActive} label={t('Đang cho thuê')} />
        </div>
      </div>
      {err && (
        <div className="mt-3">
          <Alert kind="error">{err}</Alert>
        </div>
      )}
    </Modal>
  );
}
