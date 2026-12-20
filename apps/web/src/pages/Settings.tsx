// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { VN_BANKS, type DiscountLimits } from '@event/shared';
import { api, errMsg } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { QrImage } from '../components/QrImage.tsx';
import { ChangePassword } from './Users.tsx';
import { Button, Card, Checkbox, Field, Input, Loading, MoneyInput, PageHeader, Select, Textarea } from '../components/ui.tsx';
import { Appearance } from '../components/Appearance.tsx';
import { OnboardingSettingsCard } from '../onboarding/index.ts';

export default function Settings() {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ['settings'], queryFn: () => api.get<any>('/settings') });
  const [f, setF] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (s.data) setF(s.data);
  }, [s.data]);
  const admin = can('settings.manage');
  if (!admin)
    return (
      <div className="space-y-4">
        <PageHeader title={t('Cài đặt')} />
        <Appearance />
        <OnboardingSettingsCard />
        <ChangePassword />
      </div>
    );
  if (!f)
    // Đang tải: giữ khung các thẻ có data-tour để bấm ❓ lúc này hướng dẫn không bỏ bước
    return (
      <div className="space-y-4">
        <PageHeader
          title={t('Cài đặt')}
          actions={
            <Button data-tour="settings-save" disabled>
              {t('Lưu cài đặt')}
            </Button>
          }
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <Card tour="settings-store" title={t('Thông tin cửa hàng (in trên hợp đồng)')}>
            <Loading />
          </Card>
          <Card tour="settings-rental" title={t('Cho thuê & bảo mật')}>
            <Loading />
          </Card>
        </div>
      </div>
    );
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, bankBin: f.bankBin || null, bankAccountNo: f.bankAccountNo?.trim() || null, sessionIdleHours: Number(f.sessionIdleHours) || 12 };
      delete body.timezone;
      await api.put('/settings', body);
      toast(t('Đã lưu cài đặt. Thay đổi về in im lặng có hiệu lực khi mở lại ứng dụng.'));
      void qc.invalidateQueries({ queryKey: ['settings'] });
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Cài đặt')}
        actions={
          <Button data-tour="settings-save" onClick={() => void save()} loading={busy}>
            {t('Lưu cài đặt')}
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Appearance />
          <OnboardingSettingsCard />
        </div>
        <Card tour="settings-store" title={t('Thông tin cửa hàng (in trên hợp đồng)')}>
          <div className="space-y-3">
            <Field label={t('Tên cửa hàng')}>
              <Input value={f.name} onChange={set('name')} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('Số điện thoại')}>
                <Input value={f.phone ?? ''} onChange={set('phone')} />
              </Field>
              <Field label={t('Mã số thuế')}>
                <Input value={f.taxCode ?? ''} onChange={set('taxCode')} />
              </Field>
            </div>
            <Field label={t('Địa chỉ')}>
              <Input value={f.address ?? ''} onChange={set('address')} />
            </Field>
            <Field label={t('Lời chào cuối phiếu')}>
              <Textarea rows={2} value={f.receiptFooter ?? ''} onChange={set('receiptFooter')} />
            </Field>
            <div className="text-xs text-slate-500">{t('Múi giờ cửa hàng: {tz} (lấy theo máy tính lúc thiết lập).', { tz: f.timezone })}</div>
          </div>
        </Card>
        <Card title={t('Hợp đồng & in ấn')}>
          <div className="space-y-3">
            <Field label={t('Điều khoản hợp đồng cho thuê thiết bị sự kiện (in trong hợp đồng)')} hint={t('Mỗi dòng một điều khoản. Để trống sẽ dùng điều khoản mẫu; hãy tự rà soát cho phù hợp pháp luật và thực tế cửa hàng.')}>
              <Textarea rows={8} value={f.contractTerms ?? ''} onChange={set('contractTerms')} />
            </Field>
            <Field label={t('Khổ giấy')}>
              <Select value={f.paperWidth} onChange={set('paperWidth')}>
                <option value="A4">A4</option>
                <option value="80">80 mm</option>
                <option value="58">58 mm</option>
              </Select>
            </Field>
            <Checkbox checked={f.kioskPrinting} onChange={(v) => setF({ ...f, kioskPrinting: v })} label={t('In im lặng ra máy in mặc định (không hiện hộp thoại in)')} />
            <Checkbox checked={f.showQrOnReceipt} onChange={(v) => setF({ ...f, showQrOnReceipt: v })} label={t('In mã VietQR trên hợp đồng (để khách chuyển khoản)')} />
          </div>
        </Card>
        <Card title={t('Tài khoản nhận chuyển khoản (VietQR)')}>
          <div className="space-y-3">
            <Field label={t('Ngân hàng')}>
              <Select value={f.bankBin ?? ''} onChange={set('bankBin')}>
                <option value="">{t('— Chưa cấu hình —')}</option>
                {VN_BANKS.map((b) => (
                  <option key={b.bin} value={b.bin}>
                    {b.name} ({b.bin})
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('Số tài khoản')}>
                <Input value={f.bankAccountNo ?? ''} onChange={set('bankAccountNo')} />
              </Field>
              <Field label={t('Tên chủ tài khoản')}>
                <Input value={f.bankAccountName ?? ''} onChange={(e) => setF({ ...f, bankAccountName: e.target.value.toUpperCase() })} />
              </Field>
            </div>
            {f.bankBin && f.bankAccountNo && <VietQrTest />}
            <div className="text-xs text-slate-500">{t('Mã QR chỉ chứa thông tin tài khoản và số tiền; phần mềm không kết nối ngân hàng. Nhân viên tự kiểm tra tiền đã về.')}</div>
          </div>
        </Card>
        <Card tour="settings-rental" title={t('Cho thuê & bảo mật')}>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('Thời gian chuẩn bị thiết bị giữa hai đơn (phút)')} hint={t('Thiết bị trả về cần bấy nhiêu phút kiểm tra, vệ sinh mới cho đơn sau nhận.')}>
                <Input type="number" min={0} max={1440} value={f.turnaroundMinutes} onChange={(e) => setF({ ...f, turnaroundMinutes: Math.max(0, Number(e.target.value) || 0) })} />
              </Field>
              <Field label={t('Thời gian ân hạn trả trễ (phút)')} hint={t('Trễ trong khoảng này không tính phí.')}>
                <Input type="number" min={0} max={1440} value={f.graceMinutes} onChange={(e) => setF({ ...f, graceMinutes: Math.max(0, Number(e.target.value) || 0) })} />
              </Field>
              <Field label={t('Phí vận chuyển mỗi chuyến')} hint={t('Giao lắp tại địa điểm: phí = số chuyến × (phí mỗi chuyến + km × phí mỗi km).')}>
                <MoneyInput value={f.transportBaseMinor ?? 0} onChange={(v) => setF({ ...f, transportBaseMinor: v ?? 0 })} />
              </Field>
              <Field label={t('Phí vận chuyển mỗi km')}>
                <MoneyInput value={f.transportPerKmMinor ?? 0} onChange={(v) => setF({ ...f, transportPerKmMinor: v ?? 0 })} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('Số giờ một ca kỹ thuật')} hint={t('Nhân công tính theo ca: số ca = làm tròn lên (thời lượng việc / giờ mỗi ca) × số người.')}>
                <Input type="number" min={1} max={24} className="w-28" value={f.laborShiftHours ?? 8} onChange={(e) => setF({ ...f, laborShiftHours: Number(e.target.value) })} />
              </Field>
              <Field label={t('Giá bán một ca / người')}>
                <MoneyInput value={f.laborShiftPriceMinor ?? 0} onChange={(v) => setF({ ...f, laborShiftPriceMinor: v ?? 0 })} />
              </Field>
              <Field label={t('Chi phí một ca / người')} hint={t('Dùng tính lãi từng sự kiện.')}>
                <MoneyInput value={f.laborShiftCostMinor ?? 0} onChange={(v) => setF({ ...f, laborShiftCostMinor: v ?? 0 })} />
              </Field>
              <Field label={t('Chi phí xe mỗi chuyến')} hint={t('Dùng tính lãi từng sự kiện.')}>
                <MoneyInput value={f.vehicleTripCostMinor ?? 0} onChange={(v) => setF({ ...f, vehicleTripCostMinor: v ?? 0 })} />
              </Field>
            </div>
            <Field label={t('Tự đăng xuất sau (giờ không thao tác)')}>
              <Input type="number" min={1} max={72} className="w-28" value={f.sessionIdleHours} onChange={set('sessionIdleHours')} />
            </Field>
            <Checkbox checked={f.updateCheckEnabled} onChange={(v) => setF({ ...f, updateCheckEnabled: v })} label={t('Tự kiểm tra phiên bản mới (chỉ gửi yêu cầu đọc thông tin phát hành, không gửi dữ liệu)')} />
          </div>
        </Card>
        <DiscountLimitsCard />
        <ChangePassword />
      </div>
    </div>
  );
}

function VietQrTest() {
  const [show, setShow] = useState(false);
  const q = useQuery({
    queryKey: ['vietqr-test'],
    queryFn: () => api.get<{ payload: string }>('/settings/vietqr-test'),
    enabled: show,
    retry: false,
  });
  return (
    <div>
      <Button size="sm" variant="outline" onClick={() => setShow(!show)}>
        {show ? t('Ẩn') : t('Thử mã QR 10.000đ (lưu cài đặt trước)')}
      </Button>
      {show && q.data && (
        <div className="mt-2 flex items-center gap-3">
          <QrImage text={q.data.payload} size={140} />
          <div className="text-xs text-slate-500">{t('Quét bằng app ngân hàng để kiểm tra tên chủ tài khoản hiển thị đúng. Không cần chuyển tiền.')}</div>
        </div>
      )}
      {show && q.error && <div className="mt-2 text-sm text-red-600">{errMsg(q.error)}</div>}
    </div>
  );
}

function DiscountLimitsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['discount-limits'], queryFn: () => api.get<DiscountLimits>('/settings/discount-limits') });
  const [lim, setLim] = useState<DiscountLimits | null>(null);
  useEffect(() => {
    if (q.data) setLim(q.data);
  }, [q.data]);
  if (!lim) return null;
  const pct = (bp: number | null) => (bp === null ? '' : String(bp / 100));
  const setPct = (role: 'agent' | 'manager', k: 'lineBp' | 'orderBp', v: string) => {
    const n = v.trim() === '' ? null : Math.round(Math.min(100, Math.max(0, Number(v.replace(',', '.')) || 0)) * 100);
    setLim({ ...lim, [role]: { ...lim[role], [k]: n } });
  };
  const save = async () => {
    try {
      await api.put('/settings/discount-limits', lim);
      toast(t('Đã lưu hạn mức giảm giá'));
      void qc.invalidateQueries({ queryKey: ['discount-limits'] });
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <Card title={t('Hạn mức giảm giá không cần PIN')} actions={<Button size="sm" onClick={() => void save()}>{t('Lưu hạn mức')}</Button>}>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr>
            <th>{t('Vai trò')}</th>
            <th>{t('% mỗi dòng (dự phòng)')}</th>
            <th>{t('% cả đơn')}</th>
            <th>{t('Tối đa / đơn (đ)')}</th>
          </tr>
        </thead>
        <tbody>
          {(['agent', 'manager'] as const).map((role) => (
            <tr key={role} className="border-t border-slate-100">
              <td className="py-2 font-medium">{role === 'agent' ? t('Nhân viên kinh doanh') : t('Quản lý')}</td>
              <td className="pr-2">
                <Input placeholder={t('Không giới hạn')} value={pct(lim[role].lineBp)} onChange={(e) => setPct(role, 'lineBp', e.target.value)} />
              </td>
              <td className="pr-2">
                <Input placeholder={t('Không giới hạn')} value={pct(lim[role].orderBp)} onChange={(e) => setPct(role, 'orderBp', e.target.value)} />
              </td>
              <td>
                <MoneyInput placeholder={t('Không giới hạn')} value={lim[role].maxOrderMinor} onChange={(v) => setLim({ ...lim, [role]: { ...lim[role], maxOrderMinor: v } })} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 text-xs text-slate-500">
        {t('Để trống = không giới hạn; 0 = không được tự giảm. Vượt hạn mức cần người có quyền nhập PIN. Chủ cửa hàng không bị giới hạn.')}{' '}
        {t('Ví dụ hiện tại: nhân viên giảm tối đa {pct}% tiền thuê mỗi đơn', { pct: pct(lim.agent.orderBp) || '∞' })}
        {lim.agent.maxOrderMinor !== null && t(', {amount} mỗi đơn', { amount: money(lim.agent.maxOrderMinor) })}.
      </div>
    </Card>
  );
}
