// SPDX-License-Identifier: GPL-3.0-or-later
// Chi tiết đơn sự kiện: báo giá → đặt giữ thiết bị → lịch giao lắp – vận hành – thu hồi (đội, xe, nhân công theo ca)
// → xuất kho, giao lắp (biên bản từng dòng) → nghiệm thu → phát sinh tại hiện trường có duyệt → thu hồi từng phần
// (hỏng / mất) → đối soát → quyết toán cọc.
import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ArrowLeft, CheckCircle2, Pencil, Plus, Printer, XCircle } from 'lucide-react';
import { COLLATERAL_KINDS, extraHours, fuelFee, lateFee, rentalPrice } from '@event/shared';
import { api, errMsg, newIdemKey } from '../lib/api.ts';
import { chargeLabel, collateralLabel, dt, duration, jobKindLabel, jobStatusLabel, lineStatusLabel, meter, methodLabel, money, paymentKindLabel, units } from '../lib/format.ts';
import { printRental } from '../lib/print.ts';
import { toast, useApp } from '../lib/store.ts';
import { t, tMsg } from '../lib/i18n.ts';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Loading, Modal, MoneyInput, Select, Table, Tabs } from '../components/ui.tsx';
import { DateTimeInput } from '../components/DateTime.tsx';
import { JobDialog } from '../components/JobDialog.tsx';
import { InspectionForm, inspectionBody, newInspection, type InspectionValue } from '../components/Inspection.tsx';
import { QrImage } from '../components/QrImage.tsx';
import { confirmDialog } from '../components/dialogs.tsx';
import { StatusBadge } from './Rentals.tsx';
import { ReasonDialog } from './Assets.tsx';
import { priceText } from './RentalNew.tsx';

type Dlg = null | 'accept' | 'edit' | 'cancel' | 'handover' | 'return' | 'extend' | 'swap' | 'incident' | 'charge' | 'payment' | 'settle' | 'collateral';
const lineColor = (s: string): 'slate' | 'blue' | 'green' | 'amber' | 'red' => (s === 'out' ? 'green' : s === 'reserved' ? 'blue' : s === 'swapped' ? 'amber' : s === 'cancelled' ? 'red' : 'slate');

export default function RentalDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const q = useQuery({ queryKey: ['rental', id], queryFn: () => api.get<any>(`/rentals/${id}`) });
  const [dlg, setDlg] = useState<Dlg>(null);
  const [swapLine, setSwapLine] = useState<string | null>(null);
  const [incidentLine, setIncidentLine] = useState<string | null>(null);
  const [voiding, setVoiding] = useState<any | null>(null);
  const [payKind, setPayKind] = useState<'deposit' | 'payment' | 'deposit_refund' | 'refund'>('deposit');
  const [tab, setTab] = useState<'money' | 'inspections' | 'events'>('money');
  const [jobEdit, setJobEdit] = useState<{ job?: any } | null>(null);
  const [jobCancel, setJobCancel] = useState<any | null>(null);
  const r = q.data;
  const refresh = () => {
    for (const k of ['rental', 'rentals', 'calendar', 'dashboard', 'availability', 'assets', 'asset', 'maintenance', 'shift-current']) void qc.invalidateQueries({ queryKey: [k] });
  };
  const done = (msg: string) => {
    toast(msg);
    setDlg(null);
    refresh();
  };
  if (q.isLoading) return <Loading />;
  if (q.isError || !r) return <Alert kind="error">{errMsg(q.error)}</Alert>;

  const m = r.money;
  const st = r.status as string;
  const openCollaterals = r.collaterals.filter((c: any) => !c.returnedAt);
  const visibleLines = r.lines.filter((l: any) => l.status !== 'cancelled');
  const pay = (k: typeof payKind) => (setPayKind(k), setDlg('payment'));
  const confirmQuote = async () => {
    try {
      await api.post(`/rentals/${r.id}/confirm`);
      done(t('Đã xác nhận đặt thiết bị'));
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const completeJob = async (j: any) => {
    try {
      await api.post(`/jobs/${j.id}/complete`);
      done(t('Đã đánh dấu xong'));
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const rc = r.reconcile;
  const returnCollateral = async (c: any) => {
    if (!(await confirmDialog(t('Trả giấy tờ cho khách'), `${collateralLabel(c.kind)}: ${c.description}`))) return;
    try {
      await api.post(`/rentals/${r.id}/collaterals/${c.id}/return`);
      done(t('Đã ghi nhận trả giấy tờ'));
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Link to="/rentals" className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label={t('Quay lại')}>
            <ArrowLeft size={20} />
          </Link>
          <h1 className="font-mono text-xl font-bold">{r.code}</h1>
          <StatusBadge status={st} overdue={r.overdue} />
          {r.overdue && <span className="text-sm text-red-600">{t('Quá hạn {d}', { d: duration(Date.now() - r.endAt) })}</span>}
        </div>
        <div data-tour="rental-actions" className="flex flex-wrap gap-2">
          {st === 'quote' && can('rentals.create') && <Button onClick={() => void confirmQuote()}>{t('Xác nhận đặt thiết bị')}</Button>}
          {st === 'reserved' && can('rentals.handover') && <Button onClick={() => setDlg('handover')}>{t('Xuất kho, giao lắp')}</Button>}
          {st === 'active' && !r.acceptance && can('rentals.handover') && <Button onClick={() => setDlg('accept')}>{t('Nghiệm thu với khách')}</Button>}
          {st === 'active' && can('rentals.return') && (
            <Button variant={r.acceptance ? 'primary' : 'outline'} onClick={() => setDlg('return')}>
              {t('Thu hồi thiết bị')}
            </Button>
          )}
          {st === 'returned' && can('rentals.return') && <Button onClick={() => setDlg('settle')}>{t('Quyết toán & đóng đơn')}</Button>}
          {['quote', 'reserved'].includes(st) && can('rentals.create') && (
            <Button variant="outline" onClick={() => setDlg('edit')}>
              {t('Sửa đơn')}
            </Button>
          )}
          {['reserved', 'active'].includes(st) && can('rentals.create') && (
            <Button variant="outline" onClick={() => setDlg('extend')}>
              {t('Kéo dài sự kiện')}
            </Button>
          )}
          {st === 'active' && can('rentals.handover') && (
            <Button variant="outline" onClick={() => (setIncidentLine(null), setDlg('incident'))}>
              {t('Sự cố / bảo trì tại chỗ')}
            </Button>
          )}
          {['quote', 'reserved'].includes(st) && can('rentals.create') && (
            <Button variant="danger" onClick={() => setDlg('cancel')}>
              {t('Hủy đơn')}
            </Button>
          )}
          <Button variant="outline" onClick={() => void printRental(r.id, 'contract')}>
            <Printer size={16} /> {st === 'quote' ? t('In báo giá') : t('In hợp đồng')}
          </Button>
        </div>
      </div>

      <Card tour="rental-event" title={t('Sự kiện')}>
        <div className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <div className="text-lg font-semibold">{r.event.name}</div>
            <div className="text-sm text-slate-600">{[r.event.venueName, r.delivery.siteAddress].filter(Boolean).join(' · ') || '—'}</div>
            {(r.event.contactName || r.event.contactPhone) && (
              <div className="text-sm text-slate-600">
                {t('Liên hệ tại chỗ')}: {[r.event.contactName, r.event.contactPhone].filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
          <div>
            <Info label={t('Sự kiện diễn ra')}>
              {dt(r.event.startAt)} → {dt(r.event.endAt)}
            </Info>
            <Info label={t('Tính tiền')}>
              {duration(r.event.endAt - r.event.startAt)} · {priceText(r.price)}
            </Info>
          </div>
          <div>
            <Info label={t('Khóa thiết bị')}>
              {dt(r.startAt)} → {dt(r.endAt)}
            </Info>
            <Info label={t('Nghiệm thu')}>
              {r.acceptance ? (
                <span className={r.acceptance.late ? 'text-amber-700' : 'text-green-700'}>
                  {dt(r.acceptance.at)} · {r.acceptance.signer}
                  {r.acceptance.late ? ` (${t('sau giờ bắt đầu')})` : ''}
                </span>
              ) : (
                <span className="text-slate-500">{t('Chưa nghiệm thu')}</span>
              )}
            </Info>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={t('Khách hàng')}>
          <Info label={t('Tên khách')}>
            <span className="font-semibold">{r.customer.name}</span> {r.customer.blacklisted && <Badge color="red">{t('Hạn chế')}</Badge>}
          </Info>
          <Info label={t('Điện thoại')}>{r.customer.phone ?? '—'}</Info>
          <Info label={t('CCCD / hộ chiếu')}>{r.customer.idNo ?? '—'}</Info>
          <Info label={t('Mã số thuế')}>{r.customer.taxCode ?? '—'}</Info>
          {r.customer.debtBalanceMinor > 0 && (
            <Info label={t('Công nợ')}>
              <span className="text-red-600">{money(r.customer.debtBalanceMinor)}</span>
            </Info>
          )}
        </Card>
        <Card title={t('Giao nhận')}>
          <Info label={t('Hình thức')}>{r.delivery.mode === 'site' ? t('Giao lắp tại địa điểm') : t('Khách tự nhận tại kho')}</Info>
          {r.delivery.mode === 'site' && (
            <>
              <Info label={t('Địa chỉ')}>{r.delivery.siteAddress ?? '—'}</Info>
              <Info label={t('Vận chuyển')}>
                {t('{km} km × {n} chuyến', { km: r.delivery.distanceKm, n: r.delivery.trips })} · {money(r.delivery.transportMinor)}
              </Info>
            </>
          )}
          <Info label={t('Chi nhánh')}>{r.branch.name}</Info>
        </Card>
        <Card tour="rental-reconcile" title={t('Đối soát thiết bị')}>
          {rc.out === 0 ? (
            <div className="text-sm text-slate-500">{t('Chưa xuất kho')}</div>
          ) : (
            <>
              <Info label={t('Xuất kho')}>{rc.out}</Info>
              <Info label={t('Về tốt')}>{rc.good}</Info>
              <Info label={t('Hỏng')}>{rc.damaged ? <span className="text-amber-700">{rc.damaged}</span> : 0}</Info>
              <Info label={t('Mất')}>{rc.lost ? <span className="text-red-600">{rc.lost}</span> : 0}</Info>
              <Info label={t('Còn ở sự kiện')}>{rc.missing ? <span className="font-semibold">{rc.missing}</span> : 0}</Info>
            </>
          )}
          {r.actualStartAt && <Info label={t('Giao lắp thực tế')}>{dt(r.actualStartAt)}</Info>}
          {r.actualEndAt && <Info label={t('Thu hồi xong')}>{dt(r.actualEndAt)}</Info>}
        </Card>
      </div>

      {st === 'cancelled' && <Alert kind="warn">{t('Đơn đã hủy. Lý do: {reason}', { reason: r.cancelReason ?? '' })}</Alert>}
      {r.note && <Alert kind="info">{r.note}</Alert>}

      <Card
        tour="rental-jobs"
        title={t('Lịch giao lắp – vận hành – thu hồi')}
        actions={
          ['quote', 'reserved', 'active'].includes(st) &&
          can('jobs.write') && (
            <Button size="sm" variant="outline" onClick={() => setJobEdit({})}>
              <Plus size={14} /> {t('Lên lịch việc')}
            </Button>
          )
        }
      >
        {r.jobs.length === 0 ? (
          <div className="text-sm text-slate-500">{t('Chưa có lịch việc. Lên lịch giao lắp, vận hành, thu hồi để phân đội, xe và tính nhân công.')}</div>
        ) : (
          <Table
            rows={r.jobs}
            rowKey={(j: any) => j.id}
            columns={[
              { key: 'k', header: t('Việc'), render: (j: any) => <Badge color={j.kind === 'setup' ? 'blue' : j.kind === 'operate' ? 'green' : 'amber'}>{jobKindLabel(j.kind)}</Badge> },
              { key: 't', header: t('Thời gian'), render: (j: any) => `${dt(j.startAt)} → ${dt(j.endAt)}` },
              { key: 'c', header: t('Đội kỹ thuật'), render: (j: any) => j.crewName ?? <Badge color="red">{t('Chưa phân đội')}</Badge> },
              { key: 'v', header: t('Xe'), render: (j: any) => j.vehiclePlate ?? '—' },
              { key: 'n', header: t('Nhân công'), align: 'right', render: (j: any) => `${j.staffCount} × ${j.shifts} ${t('ca')} · ${money(j.laborMinor)}` },
              { key: 's', header: t('Trạng thái'), render: (j: any) => <Badge color={j.status === 'done' ? 'green' : j.status === 'cancelled' ? 'slate' : 'blue'}>{jobStatusLabel(j.status)}</Badge> },
              {
                key: 'x',
                header: '',
                render: (j: any) =>
                  j.status === 'planned' && (
                    <div className="flex gap-1">
                      {can('jobs.complete') && (
                        <Button size="sm" variant="ghost" aria-label={t('Xong')} onClick={() => void completeJob(j)}>
                          <CheckCircle2 size={14} />
                        </Button>
                      )}
                      {can('jobs.write') && (
                        <>
                          <Button size="sm" variant="ghost" aria-label={t('Sửa')} onClick={() => setJobEdit({ job: j })}>
                            <Pencil size={14} />
                          </Button>
                          <Button size="sm" variant="ghost" aria-label={t('Hủy')} onClick={() => setJobCancel(j)}>
                            <XCircle size={14} />
                          </Button>
                        </>
                      )}
                    </div>
                  ),
              },
            ]}
          />
        )}
      </Card>

      <Card title={t('Thiết bị trong đơn')}>
        <Table
          rows={visibleLines}
          rowKey={(l: any) => l.id}
          columns={[
            {
              key: 'a',
              header: t('Thiết bị'),
              render: (l: any) => (
                <div className={l.status === 'swapped' ? 'text-slate-400' : ''}>
                  <Link to={`/assets?id=${l.assetId}`} className="font-mono font-semibold text-brand-700 hover:underline">
                    {l.serial ?? l.assetCode}
                  </Link>
                  <div className="text-xs text-slate-500">
                    {l.typeName}
                    {l.capacity ? ` · ${l.capacity}` : ''}
                  </div>
                </div>
              ),
            },
            {
              key: 'q',
              header: t('Số lượng'),
              align: 'right',
              render: (l: any) => (
                <div>
                  {units(l.qty, l.unit)}
                  {(l.qtyReturned > 0 || l.qtyLost > 0) && l.tracking === 'bulk' && (
                    <div className="text-xs text-slate-500">
                      {t('Đã trả {n}', { n: l.qtyReturned })}
                      {l.qtyDamaged ? ` · ${t('hỏng {n}', { n: l.qtyDamaged })}` : ''}
                      {l.qtyLost ? ` · ${t('mất {n}', { n: l.qtyLost })}` : ''}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: 'm',
              header: t('Giờ máy giao → nhận'),
              render: (l: any) => (l.tracking === 'serial' ? (l.startMeter !== null ? `${l.startMeter} → ${l.endMeter ?? '…'}` : meter(l.assetMeterHours)) : '—'),
            },
            { key: 'p', header: t('Tiền thuê'), align: 'right', render: (l: any) => money(l.baseMinor) },
            { key: 's', header: t('Trạng thái'), render: (l: any) => <Badge color={lineColor(l.status)}>{lineStatusLabel(l.status)}</Badge> },
            {
              key: 'x',
              header: '',
              render: (l: any) =>
                l.status === 'out' && can('rentals.handover') ? (
                  <div className="flex gap-1">
                    {l.tracking === 'serial' && (
                      <Button size="sm" variant="ghost" onClick={() => (setSwapLine(l.id), setDlg('swap'))}>
                        {t('Đổi máy')}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => (setIncidentLine(l.id), setDlg('incident'))}>
                      {t('Bảo trì tại chỗ')}
                    </Button>
                  </div>
                ) : null,
            },
          ]}
        />
        {r.onsite.length > 0 && (
          <div className="mt-3 text-sm">
            <div className="font-semibold">{t('Bảo trì, sửa chữa liên quan')}</div>
            {r.onsite.map((o: any) => (
              <div key={o.id} className="flex justify-between gap-2 text-slate-600">
                <Link to={`/maintenance?id=${o.id}`} className="hover:underline">
                  {o.code} · {o.assetCode} · {o.title}
                </Link>
                <span>{money(o.costMinor)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-7">
        <MoneyBox label={t('Tiền thuê')} value={m.baseMinor} />
        <MoneyBox label={t('Vận chuyển')} value={r.delivery.transportMinor} />
        <MoneyBox label={t('Nhân công')} value={m.laborMinor} />
        <MoneyBox label={t('Phụ phí')} value={m.chargesMinor} />
        <MoneyBox label={t('Giảm giá')} value={m.discountMinor ? -m.discountMinor : 0} sub={r.discountReason} />
        <MoneyBox label={t('Đã thanh toán')} value={m.paidMinor} />
        <MoneyBox label={t('Còn phải thu')} value={m.balanceMinor} strong={m.balanceMinor > 0} bold />
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-6">
        <MoneyBox label={t('Cọc yêu cầu')} value={r.depositRequiredMinor} />
        <MoneyBox label={t('Cọc đang giữ')} value={m.depositHeldMinor} strong={m.depositHeldMinor < r.depositRequiredMinor && ['reserved', 'active'].includes(st)} />
        <div data-tour="rental-pay" className="col-span-2 flex flex-wrap items-center gap-2 lg:col-span-4">
          {!['cancelled', 'closed'].includes(st) && can('payments.collect') && (
            <>
              <Button size="sm" variant="outline" onClick={() => pay('deposit')}>
                {t('Thu cọc')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => pay('payment')}>
                {t('Thu tiền')}
              </Button>
            </>
          )}
          {m.depositHeldMinor > 0 && can('payments.refund') && st !== 'active' && (
            <Button size="sm" variant="outline" onClick={() => pay('deposit_refund')}>
              {t('Hoàn cọc')}
            </Button>
          )}
          {m.balanceMinor < 0 && can('payments.refund') && (
            <Button size="sm" variant="outline" onClick={() => pay('refund')}>
              {t('Hoàn tiền thừa')}
            </Button>
          )}
          {['reserved', 'active'].includes(st) && can('rentals.create') && (
            <Button size="sm" variant="outline" onClick={() => setDlg('collateral')}>
              {t('Nhận giấy tờ giữ')}
            </Button>
          )}
          {['active', 'returned'].includes(st) && can('rentals.return') && (
            <Button size="sm" variant="outline" onClick={() => setDlg('charge')}>
              {t('Thêm phụ phí')}
            </Button>
          )}
          {st === 'closed' && can('rentals.adjust') && (
            <Button size="sm" variant="outline" onClick={() => setDlg('charge')}>
              {t('Điều chỉnh sau quyết toán')}
            </Button>
          )}
        </div>
      </div>

      {openCollaterals.length > 0 && (
        <Alert kind="warn">
          <div className="font-semibold">{t('Đang giữ giấy tờ của khách')}</div>
          {openCollaterals.map((c: any) => (
            <div key={c.id} className="flex items-center justify-between gap-2">
              <span>
                {collateralLabel(c.kind)}: {c.description} ({dt(c.receivedAt)})
              </span>
              {can('rentals.return') && (
                <Button size="sm" variant="outline" onClick={() => void returnCollateral(c)}>
                  {t('Trả cho khách')}
                </Button>
              )}
            </div>
          ))}
        </Alert>
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'money', label: t('Tiền & phụ phí') },
          { value: 'inspections', label: t('Biên bản giao / nhận ({n})', { n: r.inspections.length }) },
          { value: 'events', label: t('Nhật ký ({n})', { n: r.events.length }) },
        ]}
      />
      {tab === 'money' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={t('Phụ phí')}>
            <Table
              rows={r.charges}
              rowKey={(c: any) => c.id}
              empty={t('Chưa có phụ phí')}
              columns={[
                {
                  key: 'k',
                  header: t('Khoản'),
                  render: (c: any) => (
                    <div className={c.voidedAt ? 'text-slate-400 line-through' : ''}>
                      <div className="font-semibold">{chargeLabel(c.kind)}</div>
                      <div className="text-xs">{c.description}</div>
                      {c.reason && <div className="text-xs text-slate-500">{t('Lý do')}: {c.reason}</div>}
                      {c.voidedAt && <div className="text-xs text-red-600 no-underline">{t('Đã hủy: {reason}', { reason: c.voidReason ?? '' })}</div>}
                    </div>
                  ),
                },
                { key: 'a', header: t('Số tiền'), align: 'right', render: (c: any) => money(c.amountMinor) },
                {
                  key: 'x',
                  header: '',
                  render: (c: any) =>
                    !c.voidedAt && ['active', 'returned'].includes(st) && can('rentals.return') ? (
                      <Button size="sm" variant="ghost" onClick={() => setVoiding(c)}>
                        {t('Hủy')}
                      </Button>
                    ) : null,
                },
              ]}
            />
          </Card>
          <Card tour="rental-payments" title={t('Phiếu thu / chi')}>
            <Table
              rows={r.payments}
              rowKey={(p: any) => p.id}
              empty={t('Chưa có phiếu thu chi')}
              columns={[
                {
                  key: 'k',
                  header: t('Phiếu'),
                  render: (p: any) => (
                    <div>
                      <div className="font-semibold">{paymentKindLabel(p.kind)}</div>
                      <div className="text-xs text-slate-500">
                        {p.docNo} · {dt(p.createdAt)} · {p.createdBy}
                      </div>
                    </div>
                  ),
                },
                { key: 'm', header: t('Hình thức'), render: (p: any) => (p.method === 'internal' ? t('Nội bộ') : methodLabel(p.method)) },
                { key: 'a', header: t('Số tiền'), align: 'right', render: (p: any) => <span className={['deposit_refund', 'refund'].includes(p.kind) ? 'text-red-600' : ''}>{money(p.amountMinor)}</span> },
              ]}
            />
          </Card>
        </div>
      )}
      {tab === 'inspections' && (
        <div className="space-y-3">
          {r.inspections.length === 0 && <div className="py-6 text-center text-slate-500">{t('Chưa có biên bản giao / nhận thiết bị')}</div>}
          {r.inspections.map((i: any) => (
            <Card
              key={i.id}
              title={`${i.kind === 'handover' ? t('Biên bản xuất kho, giao lắp') : t('Biên bản thu hồi')} · ${i.serial ?? i.assetCode} · ${dt(i.at)}`}
              actions={
                <Button size="sm" variant="outline" onClick={() => void printRental(r.id, i.kind)}>
                  <Printer size={14} /> {t('In')}
                </Button>
              }
            >
              <div className="grid gap-x-6 sm:grid-cols-2">
                <Info label={t('Thiết bị')}>{i.typeName}</Info>
                <Info label={t('Số lượng')}>
                  {units(i.qty, i.unit)}
                  {i.qtyDamaged ? ` · ${t('hỏng {n}', { n: i.qtyDamaged })}` : ''}
                  {i.qtyLost ? ` · ${t('mất {n}', { n: i.qtyLost })}` : ''}
                </Info>
                {i.meterHours !== null && <Info label={t('Đồng hồ giờ máy')}>{meter(i.meterHours)}</Info>}
                {i.fuelPct !== null && <Info label={t('Nhiên liệu')}>{i.fuelPct}%</Info>}
                <Info label={t('Phụ kiện')}>{i.accessories.join(', ') || '—'}</Info>
                <Info label={t('Tình trạng')}>{i.condition ?? t('Bình thường')}</Info>
                <Info label={t('Khách ký')}>{i.signedBy ?? '—'}</Info>
                <Info label={t('Nhân viên')}>{i.createdBy ?? '—'}</Info>
              </div>
              {i.note && <div className="mt-2 text-sm text-slate-600">{i.note}</div>}
              {i.photoIds.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {i.photoIds.map((p: string) => (
                    <a key={p} href={`/api/v1/photos/${p}`} target="_blank" rel="noreferrer">
                      <img src={`/api/v1/photos/${p}`} alt="" className="h-24 w-32 rounded object-cover" loading="lazy" />
                    </a>
                  ))}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
      {tab === 'events' && (
        <Card>
          <ol className="space-y-2 text-sm">
            {r.events.map((e: any) => (
              <li key={e.id} className="flex gap-3">
                <span className="w-36 shrink-0 text-slate-500">{dt(e.createdAt)}</span>
                <span className="flex-1">{tMsg(e.message)}</span>
                <span className="shrink-0 text-slate-500">{e.createdBy ?? ''}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {dlg === 'edit' && <EditDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã cập nhật đơn'))} />}
      {dlg === 'cancel' && <CancelDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã hủy đơn'))} />}
      {dlg === 'handover' && <HandoverDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã bàn giao thiết bị'))} />}
      {dlg === 'return' && <ReturnDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã thu hồi thiết bị'))} />}
      {dlg === 'accept' && <AcceptDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã nghiệm thu'))} />}
      {jobEdit && <JobDialog rental={r} job={jobEdit.job} onClose={() => setJobEdit(null)} onSaved={refresh} />}
      {jobCancel && (
        <ReasonDialog
          title={t('Hủy lịch việc')}
          label={t('Lý do')}
          onClose={() => setJobCancel(null)}
          onSubmit={async (reason) => {
            await api.post(`/jobs/${jobCancel.id}/cancel`, { reason });
            toast(t('Đã hủy lịch việc'));
            refresh();
          }}
        />
      )}
      {dlg === 'extend' && <ExtendDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã đổi giờ kết thúc sự kiện'))} />}
      {dlg === 'swap' && swapLine && <SwapDialog r={r} lineId={swapLine} onClose={() => setDlg(null)} onDone={() => done(t('Đã đổi thiết bị'))} />}
      {dlg === 'incident' && <IncidentDialog r={r} lineId={incidentLine} onClose={() => setDlg(null)} onDone={() => done(t('Đã ghi nhận sự cố'))} />}
      {dlg === 'charge' && <ChargeDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã thêm phụ phí'))} />}
      {dlg === 'payment' && <PaymentDialog r={r} kind={payKind} onClose={() => setDlg(null)} onDone={() => done(t('Đã lập phiếu'))} />}
      {dlg === 'settle' && <SettleDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã quyết toán, đơn đã đóng'))} />}
      {voiding && (
        <ReasonDialog
          title={t('Hủy phụ phí')}
          label={t('Lý do hủy phụ phí')}
          onClose={() => setVoiding(null)}
          onSubmit={async (reason) => {
            await api.post(`/rentals/${r.id}/charges/${voiding.id}/void`, { reason });
            done(t('Đã hủy phụ phí'));
          }}
        />
      )}
      {dlg === 'collateral' && <CollateralDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã ghi nhận giấy tờ giữ'))} />}
    </div>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-0.5 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  );
}

function MoneyBox({ label, value, sub, strong, bold }: { label: string; value: number; sub?: string | null; strong?: boolean; bold?: boolean }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={strong ? 'text-lg font-bold text-red-600' : bold ? 'text-lg font-bold' : 'text-lg font-semibold'}>{money(value)}</div>
      {sub && <div className="truncate text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

/** Khung hộp thoại thao tác: nút xác nhận + hiển thị lỗi. */
function ActionModal({ title, onClose, onSubmit, okText, children, size = 'md', disabled }: { title: string; onClose: () => void; onSubmit: () => Promise<void>; okText: string; children: ReactNode; size?: 'md' | 'lg' | 'xl'; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      await onSubmit();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      size={size}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={busy} disabled={disabled} onClick={() => void run()}>
            {okText}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {children}
        {err && <Alert kind="error">{err}</Alert>}
      </div>
    </Modal>
  );
}

type DlgProps = { r: any; onClose: () => void; onDone: () => void };

function EditDialog({ r, onClose, onDone }: DlgProps) {
  const [startAt, setStartAt] = useState<number | null>(r.startAt);
  const [endAt, setEndAt] = useState<number | null>(r.endAt);
  const [evStart, setEvStart] = useState<number | null>(r.event.startAt);
  const [evEnd, setEvEnd] = useState<number | null>(r.event.endAt);
  const [eventName, setEventName] = useState(r.event.name);
  const [venueName, setVenueName] = useState(r.event.venueName ?? '');
  const [contactName, setContactName] = useState(r.event.contactName ?? '');
  const [contactPhone, setContactPhone] = useState(r.event.contactPhone ?? '');
  const [deposit, setDeposit] = useState<number | null>(r.depositRequiredMinor);
  const [discount, setDiscount] = useState<number | null>(r.money.discountMinor);
  const [discountReason, setDiscountReason] = useState(r.discountReason ?? '');
  const [mode, setMode] = useState<'pickup' | 'site'>(r.delivery.mode);
  const [siteAddress, setSiteAddress] = useState(r.delivery.siteAddress ?? '');
  const [siteKm, setSiteKm] = useState(String(r.delivery.distanceKm));
  const [trips, setTrips] = useState(String(r.delivery.trips || 2));
  const [note, setNote] = useState(r.note ?? '');
  const [reason, setReason] = useState('');
  return (
    <ActionModal
      title={t('Sửa đơn {code}', { code: r.code })}
      okText={t('Lưu')}
      onClose={onClose}
      size="lg"
      onSubmit={async () => {
        await api.patch(`/rentals/${r.id}`, {
          startAt: startAt ?? undefined,
          endAt: endAt ?? undefined,
          eventStartAt: evStart ?? undefined,
          eventEndAt: evEnd ?? undefined,
          eventName: eventName.trim() || undefined,
          venueName: venueName || null,
          onsiteContactName: contactName || null,
          onsiteContactPhone: contactPhone || null,
          depositRequiredMinor: deposit ?? 0,
          discountMinor: discount ?? 0,
          discountReason: discountReason || null,
          deliveryMode: mode,
          siteAddress: mode === 'site' ? siteAddress || null : null,
          siteDistanceKm: mode === 'site' ? Math.floor(Number(siteKm) || 0) : 0,
          transportTrips: mode === 'site' ? Math.floor(Number(trips) || 0) : 0,
          note: note || null,
          reason: reason || null,
        });
        onDone();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Tên sự kiện')}>
          <Input value={eventName} onChange={(e) => setEventName(e.target.value)} />
        </Field>
        <Field label={t('Địa điểm')}>
          <Input value={venueName} onChange={(e) => setVenueName(e.target.value)} />
        </Field>
        <Field label={t('Liên hệ tại chỗ')}>
          <Input value={contactName} onChange={(e) => setContactName(e.target.value)} />
        </Field>
        <Field label={t('SĐT liên hệ tại chỗ')}>
          <Input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
        </Field>
        <Field label={t('Bắt đầu giao lắp')}>
          <DateTimeInput value={startAt} onChange={setStartAt} />
        </Field>
        <Field label={t('Thu hồi xong trước')}>
          <DateTimeInput value={endAt} onChange={setEndAt} />
        </Field>
        <Field label={t('Sự kiện bắt đầu')}>
          <DateTimeInput value={evStart} onChange={setEvStart} />
        </Field>
        <Field label={t('Sự kiện kết thúc')}>
          <DateTimeInput value={evEnd} onChange={setEvEnd} />
        </Field>
        <Field label={t('Tiền cọc yêu cầu')}>
          <MoneyInput value={deposit} onChange={setDeposit} />
        </Field>
        <Field label={t('Giảm giá')}>
          <MoneyInput value={discount} onChange={setDiscount} />
        </Field>
        <Field label={t('Lý do giảm giá')} className="sm:col-span-2">
          <Input value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} />
        </Field>
        <Field label={t('Hình thức giao nhận')}>
          <Select value={mode} onChange={(e) => setMode(e.target.value as 'pickup' | 'site')}>
            <option value="site">{t('Giao lắp tại địa điểm')}</option>
            <option value="pickup">{t('Khách tự nhận tại kho')}</option>
          </Select>
        </Field>
        {mode === 'site' && (
          <>
            <Field label={t('Địa chỉ địa điểm')}>
              <Input value={siteAddress} onChange={(e) => setSiteAddress(e.target.value)} />
            </Field>
            <Field label={t('Khoảng cách (km)')}>
              <Input inputMode="numeric" value={siteKm} onChange={(e) => setSiteKm(e.target.value.replace(/\D/g, ''))} />
            </Field>
            <Field label={t('Số chuyến (giao + nhận)')}>
              <Input inputMode="numeric" value={trips} onChange={(e) => setTrips(e.target.value.replace(/\D/g, ''))} />
            </Field>
          </>
        )}
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {r.status !== 'quote' && (
          <Field label={t('Lý do sửa đơn (bắt buộc)')} className="sm:col-span-2">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </div>
    </ActionModal>
  );
}

function CancelDialog({ r, onClose, onDone }: DlgProps) {
  const [reason, setReason] = useState('');
  return (
    <ActionModal
      title={t('Hủy đơn {code}', { code: r.code })}
      okText={t('Hủy đơn')}
      onClose={onClose}
      disabled={reason.trim().length < 3}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/cancel`, { reason });
        onDone();
      }}
    >
      {r.money.depositHeldMinor > 0 && <Alert kind="warn">{t('Đơn đang giữ cọc {amount}. Hãy hoàn cọc trước khi hủy.', { amount: money(r.money.depositHeldMinor) })}</Alert>}
      <Field label={t('Lý do hủy')}>
        <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </ActionModal>
  );
}

function HandoverDialog({ r, onClose, onDone }: DlgProps) {
  const checks = useQuery({ queryKey: ['handover-checks', r.id], queryFn: () => api.get<{ problems: string[]; blocking: string[]; depositShortMinor: number }>(`/rentals/${r.id}/handover-checks`) });
  const lines = r.lines.filter((l: any) => l.status === 'reserved');
  const [vals, setVals] = useState<Record<string, InspectionValue>>(() =>
    Object.fromEntries(lines.map((l: any) => [l.id, newInspection(l.assetMeterHours, l.assetFuelPct, l.accessories, '')])),
  );
  const [signedBy, setSignedBy] = useState(r.customer.name);
  const [docsVerified, setDocsVerified] = useState(false);
  const [clientKey] = useState(newIdemKey);
  const badMeter = lines.some((l: any) => l.tracking === 'serial' && (vals[l.id]!.meterHours === null || vals[l.id]!.meterHours! < l.assetMeterHours));
  return (
    <ActionModal
      title={t('Bàn giao thiết bị cho khách')}
      okText={t('Xác nhận bàn giao')}
      size="xl"
      onClose={onClose}
      disabled={!docsVerified || badMeter || (checks.data?.blocking.length ?? 0) > 0}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/handover`, {
          lines: lines.map((l: any) => ({ lineId: l.id, ...inspectionBody(vals[l.id]!), signedBy: signedBy || null })),
          docsVerified,
          signedBy: signedBy || null,
          clientKey,
        });
        onDone();
      }}
    >
      {checks.data && checks.data.blocking.length > 0 && (
        <Alert kind="error">
          <div className="font-semibold">{t('Không thể bàn giao:')}</div>
          <ul className="ml-4 list-disc">
            {checks.data.blocking.map((p) => (
              <li key={p}>{tMsg(p)}</li>
            ))}
          </ul>
        </Alert>
      )}
      {checks.data && checks.data.problems.length > 0 && (
        <Alert kind="warn">
          <div className="font-semibold">{t('Chưa đủ điều kiện bàn giao (cần quản lý duyệt nếu vẫn giao):')}</div>
          <ul className="ml-4 list-disc">
            {checks.data.problems.map((p) => (
              <li key={p}>{tMsg(p)}</li>
            ))}
          </ul>
        </Alert>
      )}
      {lines.map((l: any) => (
        <div key={l.id} className="rounded-lg border border-slate-200 p-3">
          <div className="mb-2 font-semibold">
            {l.serial ?? l.assetCode} · {l.typeName} · {units(l.qty, l.unit)}
          </div>
          <InspectionForm
            compact
            value={vals[l.id]!}
            onChange={(v) => setVals((x) => ({ ...x, [l.id]: v }))}
            allAccessories={l.accessories}
            meter={l.tracking === 'serial'}
            minMeter={l.tracking === 'serial' ? l.assetMeterHours : undefined}
          />
        </div>
      ))}
      <Field label={t('Người nhận thiết bị (ký biên bản)')}>
        <Input value={signedBy} onChange={(e) => setSignedBy(e.target.value)} />
      </Field>
      <Checkbox checked={docsVerified} onChange={setDocsVerified} label={t('Đã kiểm tra CCCD / giấy phép kinh doanh và giấy giới thiệu của người nhận')} />
    </ActionModal>
  );
}

interface ReturnRow {
  on: boolean;
  qty: string;
  damaged: string;
  lost: string;
  damageFee: number | null;
  needsRepair: boolean;
  v: InspectionValue;
}

function ReturnDialog({ r, onClose, onDone }: DlgProps) {
  const lines = r.lines.filter((l: any) => l.status === 'out');
  const [rows, setRows] = useState<Record<string, ReturnRow>>(() =>
    Object.fromEntries(
      lines.map((l: any) => [
        l.id,
        { on: true, qty: String(l.qtyOut), damaged: '0', lost: '0', damageFee: 0, needsRepair: false, v: newInspection(l.startMeter ?? l.assetMeterHours, l.startFuelPct ?? 100, l.accessories, '') },
      ]),
    ),
  );
  const [cleaning, setCleaning] = useState<number | null>(0);
  const [signedBy, setSignedBy] = useState(r.customer.name);
  const [clientKey] = useState(newIdemKey);
  const set = (id: string, p: Partial<ReturnRow>) => setRows((x) => ({ ...x, [id]: { ...x[id]!, ...p } }));
  const n = (s: string) => Math.max(0, Math.floor(Number(s) || 0));
  // Ước tính phụ phí tự động (máy chủ tính lại khi xác nhận)
  const now = Date.now();
  let est = cleaning ?? 0;
  const notes: { label: string; value: number }[] = [];
  let invalid = false;
  for (const l of lines) {
    const x = rows[l.id]!;
    if (!x.on) continue;
    const qty = l.tracking === 'serial' ? (n(x.lost) ? 0 : 1) : n(x.qty);
    const lost = n(x.lost);
    if (qty + lost > l.qtyOut || n(x.damaged) > qty || qty + lost === 0) invalid = true;
    if (l.tracking === 'serial' && qty && (x.v.meterHours === null || x.v.meterHours < (l.startMeter ?? 0))) invalid = true;
    const rate = { rateHourMinor: l.rates.rateHourMinor, rateDayMinor: l.rates.rateDayMinor, rateWeekMinor: l.rates.rateWeekMinor };
    const late = lateFee(r.endAt, now, rate, l.rates.lateHourFeeMinor, r.graceMinutes);
    if (late.feeMinor > 0 && qty) notes.push({ label: `${l.serial ?? l.assetCode}: ${t('trả trễ {d}', { d: duration(late.lateMs) })}`, value: late.feeMinor * qty });
    if (l.tracking === 'serial' && qty && x.v.meterHours !== null) {
      const prev = r.lines
        .filter((o: any) => o.rootLineId === l.rootLineId && o.id !== l.id)
        .reduce((s: number, o: any) => s + Math.max(0, (o.endMeter ?? o.startMeter ?? 0) - (o.startMeter ?? 0)), 0);
      const used = prev + Math.max(0, x.v.meterHours - (l.startMeter ?? 0));
      const billedDays = rentalPrice(Math.max(r.endAt, now) - r.startAt, rate).billedDays;
      const eh = extraHours(used, l.rates.hoursPerDay, billedDays);
      if (eh.extraHours > 0) notes.push({ label: `${l.serial}: ${t('vượt {n} giờ máy', { n: eh.extraHours })}`, value: eh.extraHours * l.rates.extraHourFeeMinor });
      const fuel = fuelFee(l.startFuelPct ?? 100, x.v.fuelPct, l.rates.fuelFeePerPctMinor);
      if (fuel > 0) notes.push({ label: `${l.serial}: ${t('nhiên liệu thiếu {n}%', { n: (l.startFuelPct ?? 100) - x.v.fuelPct })}`, value: fuel });
    }
    if (lost) notes.push({ label: `${l.serial ?? l.assetCode}: ${t('mất {n}', { n: lost })}`, value: lost * l.rates.replacementCostMinor });
    if (x.damageFee) notes.push({ label: `${l.serial ?? l.assetCode}: ${t('Hư hỏng')}`, value: x.damageFee });
  }
  est += notes.reduce((s, x) => s + x.value, 0);
  const anyOn = lines.some((l: any) => rows[l.id]!.on);
  return (
    <ActionModal
      title={t('Thu hồi thiết bị')}
      okText={t('Xác nhận thu hồi')}
      size="xl"
      onClose={onClose}
      disabled={!anyOn || invalid}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/return`, {
          lines: lines
            .filter((l: any) => rows[l.id]!.on)
            .map((l: any) => {
              const x = rows[l.id]!;
              const lost = n(x.lost);
              return {
                lineId: l.id,
                ...inspectionBody(x.v),
                meterHours: x.v.meterHours ?? 0,
                qty: l.tracking === 'serial' ? (lost ? 0 : 1) : n(x.qty),
                qtyDamaged: l.tracking === 'serial' ? 0 : n(x.damaged),
                qtyLost: lost,
                damageFeeMinor: x.damageFee ?? 0,
                needsRepair: x.needsRepair,
                signedBy: signedBy || null,
              };
            }),
          cleaningFeeMinor: cleaning ?? 0,
          signedBy: signedBy || null,
          clientKey,
        });
        onDone();
      }}
    >
      <div className="text-sm text-slate-500">{t('Bỏ chọn dòng chưa trả. Hàng số lượng có thể trả từng phần, ghi rõ số hỏng và số mất.')}</div>
      {lines.map((l: any) => {
        const x = rows[l.id]!;
        const serial = l.tracking === 'serial';
        return (
          <div key={l.id} className="rounded-lg border border-slate-200 p-3">
            <Checkbox
              checked={x.on}
              onChange={(v) => set(l.id, { on: v })}
              label={`${l.serial ?? l.assetCode} · ${l.typeName} · ${t('còn ở sự kiện {n}', { n: units(l.qtyOut, l.unit) })}`}
            />
            {x.on && (
              <div className="mt-2 space-y-3">
                {serial ? (
                  <div className="rounded bg-slate-50 p-2 text-sm">
                    {t('Lúc giao')}: {meter(l.startMeter)} · {t('nhiên liệu')} {l.startFuelPct ?? 100}%
                    {l.rates.hoursPerDay !== null && ` · ${t('miễn phí {n} giờ máy / ngày', { n: l.rates.hoursPerDay })}`}
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label={t('Số trả lần này ({unit})', { unit: l.unit })}>
                      <Input inputMode="numeric" value={x.qty} onChange={(e) => set(l.id, { qty: e.target.value.replace(/\D/g, '') })} />
                    </Field>
                    <Field label={t('Trong đó hỏng')}>
                      <Input inputMode="numeric" value={x.damaged} onChange={(e) => set(l.id, { damaged: e.target.value.replace(/\D/g, '') })} />
                    </Field>
                    <Field label={t('Số mất (bồi thường)')}>
                      <Input inputMode="numeric" value={x.lost} onChange={(e) => set(l.id, { lost: e.target.value.replace(/\D/g, '') })} />
                    </Field>
                  </div>
                )}
                {serial && <Checkbox checked={n(x.lost) > 0} onChange={(v) => set(l.id, { lost: v ? '1' : '0' })} label={t('Khách làm mất thiết bị này (bồi thường {amount})', { amount: money(l.rates.replacementCostMinor) })} />}
                {!(serial && n(x.lost)) && (
                  <InspectionForm compact value={x.v} onChange={(v) => set(l.id, { v })} allAccessories={l.accessories} meter={serial} minMeter={serial ? (l.startMeter ?? 0) : undefined} />
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t('Phí hư hỏng')}>
                    <MoneyInput value={x.damageFee} onChange={(v) => set(l.id, { damageFee: v })} />
                  </Field>
                  {serial && !n(x.lost) && (
                    <div className="pt-6">
                      <Checkbox checked={x.needsRepair} onChange={(v) => set(l.id, { needsRepair: v })} label={t('Cần sửa chữa (khóa lịch, không cho thuê tiếp)')} />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Phí vệ sinh')}>
          <MoneyInput value={cleaning} onChange={setCleaning} />
        </Field>
        <Field label={t('Người giao trả (ký biên bản)')}>
          <Input value={signedBy} onChange={(e) => setSignedBy(e.target.value)} />
        </Field>
      </div>
      <div className="rounded-lg border border-slate-200 p-3 text-sm">
        <div className="mb-1 font-semibold">{t('Phụ phí dự kiến')}</div>
        {notes.map((x, i) => (
          <Row key={i} label={x.label} value={x.value} />
        ))}
        {(cleaning ?? 0) > 0 && <Row label={t('Vệ sinh')} value={cleaning ?? 0} />}
        <Row label={t('Tổng phụ phí')} value={est} bold />
      </div>
    </ActionModal>
  );
}

function Row({ label, value, bold }: { label: string; value: number; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? 'mt-1 border-t border-slate-200 pt-1 font-semibold' : ''}`}>
      <span>{label}</span>
      <span>{money(value)}</span>
    </div>
  );
}

function ExtendDialog({ r, onClose, onDone }: DlgProps) {
  const [evEnd, setEvEnd] = useState<number | null>(r.event.endAt + 86_400_000);
  const [reason, setReason] = useState('');
  const lines = r.lines.filter((l: any) => ['reserved', 'out'].includes(l.status));
  // BR-10: chênh giá = số còn thuê × (giá theo giờ sự kiện mới − cũ) theo giá chốt từng dòng; hạn thu hồi dời theo
  const delta =
    evEnd && evEnd > r.event.startAt
      ? lines.reduce((s: number, l: any) => {
          const rate = { rateHourMinor: l.rates.rateHourMinor, rateDayMinor: l.rates.rateDayMinor, rateWeekMinor: l.rates.rateWeekMinor };
          const left = l.status === 'out' ? l.qtyOut : l.qty;
          return s + left * (rentalPrice(evEnd - r.event.startAt, rate).totalMinor - rentalPrice(r.event.endAt - r.event.startAt, rate).totalMinor);
        }, 0)
      : 0;
  return (
    <ActionModal
      title={t('Kéo dài sự kiện {code}', { code: r.code })}
      okText={t('Lưu')}
      onClose={onClose}
      disabled={!evEnd || evEnd === r.event.endAt}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/extend`, { eventEndAt: evEnd, reason: reason || null });
        onDone();
      }}
    >
      <Field label={t('Giờ kết thúc sự kiện mới')} hint={t('Hiện tại: {at}', { at: dt(r.event.endAt) })}>
        <DateTimeInput value={evEnd} min={r.event.startAt} onChange={setEvEnd} />
      </Field>
      {evEnd && <div className="text-sm text-slate-600">{t('Hạn thu hồi mới: {at}', { at: dt(r.endAt + (evEnd - r.event.endAt)) })}</div>}
      <Field label={t('Ghi chú')}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div className="text-sm">
        {t('Chênh tiền thuê')}: <b>{money(delta)}</b>
      </div>
    </ActionModal>
  );
}

function AcceptDialog({ r, onClose, onDone }: DlgProps) {
  const [signedBy, setSignedBy] = useState(r.event.contactName ?? '');
  const [note, setNote] = useState('');
  return (
    <ActionModal
      title={t('Nghiệm thu lắp đặt')}
      okText={t('Xác nhận nghiệm thu')}
      onClose={onClose}
      disabled={!signedBy.trim()}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/accept`, { signedBy: signedBy.trim(), note: note || null });
        onDone();
      }}
    >
      <div className="text-sm text-slate-600">{t('Khách kiểm tra thiết bị đã lắp, chạy thử đạt trước giờ sự kiện.')}</div>
      <Field label={t('Người nghiệm thu phía khách')}>
        <Input value={signedBy} onChange={(e) => setSignedBy(e.target.value)} />
      </Field>
      <Field label={t('Ghi chú')}>
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </ActionModal>
  );
}

function SwapDialog({ r, lineId, onClose, onDone }: DlgProps & { lineId: string }) {
  const line = r.lines.find((l: any) => l.id === lineId);
  const avail = useQuery({
    queryKey: ['availability', 'swap', r.id],
    queryFn: () => api.get<any[]>(`/availability?startAt=${Date.now()}&endAt=${Math.max(r.endAt, Date.now() + 3_600_000)}&branchId=${r.branchId}`),
  });
  const [newAssetId, setNewAssetId] = useState('');
  const [reason, setReason] = useState('');
  const [needsRepair, setNeedsRepair] = useState(true);
  const [oldV, setOldV] = useState<InspectionValue>(() => newInspection(line.startMeter ?? line.assetMeterHours, line.startFuelPct ?? 100, line.accessories, r.customer.name));
  const target = avail.data?.find((a) => a.asset.id === newAssetId);
  const [newV, setNewV] = useState<InspectionValue | null>(null);
  const nv = newV ?? (target ? newInspection(target.asset.meterHours, target.asset.fuelPct, line.accessories, r.customer.name) : null);
  const choices = (avail.data ?? []).filter((a) => a.available && a.asset.tracking === 'serial' && a.asset.id !== line.assetId);
  // Ưu tiên cùng loại thiết bị
  choices.sort((a, b) => Number(b.asset.typeId === line.typeId) - Number(a.asset.typeId === line.typeId));
  return (
    <ActionModal
      title={t('Đổi thiết bị {code}', { code: line.serial ?? line.assetCode })}
      okText={t('Xác nhận đổi thiết bị')}
      size="xl"
      onClose={onClose}
      disabled={!newAssetId || reason.trim().length < 3 || !nv || (oldV.meterHours ?? 0) < (line.startMeter ?? 0)}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/swap`, { lineId, newAssetId, reason, needsRepair, oldReturn: inspectionBody(oldV), newHandover: inspectionBody(nv!) });
        onDone();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Thiết bị thay thế')}>
          <Select value={newAssetId} onChange={(e) => (setNewAssetId(e.target.value), setNewV(null))}>
            <option value="">{t('Chọn thiết bị còn trống…')}</option>
            {choices.map((a) => (
              <option key={a.asset.id} value={a.asset.id}>
                {a.asset.serial ?? a.asset.code} · {a.asset.typeName}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Lý do đổi')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
      <Checkbox checked={needsRepair} onChange={setNeedsRepair} label={t('Máy cũ cần sửa chữa (tự lập phiếu sửa, khóa lịch)')} />
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <div className="mb-2 font-semibold">{t('Nhận lại máy cũ {code}', { code: line.serial ?? line.assetCode })}</div>
          <InspectionForm value={oldV} onChange={setOldV} allAccessories={line.accessories} minMeter={line.startMeter ?? 0} />
        </div>
        {nv && target && (
          <div>
            <div className="mb-2 font-semibold">{t('Giao máy mới {code}', { code: target.asset.serial ?? target.asset.code })}</div>
            <InspectionForm value={nv} onChange={setNewV} allAccessories={line.accessories} minMeter={target.asset.meterHours} />
          </div>
        )}
      </div>
    </ActionModal>
  );
}

function IncidentDialog({ r, lineId, onClose, onDone }: DlgProps & { lineId: string | null }) {
  const [kind, setKind] = useState(lineId ? 'onsite_service' : 'breakdown');
  const [line, setLine] = useState(lineId ?? '');
  const [description, setDescription] = useState('');
  const [charge, setCharge] = useState<number | null>(0);
  const [cost, setCost] = useState<number | null>(0);
  const KINDS: Record<string, string> = { breakdown: 'Hỏng thiết bị tại sự kiện', onsite_service: 'Bảo trì tại sự kiện', accident: 'Tai nạn / va chạm', other: 'Khác' };
  const lines = r.lines.filter((l: any) => l.status === 'out');
  return (
    <ActionModal
      title={t('Sự cố / bảo trì tại chỗ')}
      okText={t('Ghi nhận')}
      onClose={onClose}
      disabled={description.trim().length < 3 || (kind === 'onsite_service' && !line)}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/incidents`, { kind, lineId: line || null, description, chargeMinor: charge ?? 0, costMinor: cost ?? 0 });
        onDone();
      }}
    >
      <Field label={t('Loại')}>
        <Select value={kind} onChange={(e) => setKind(e.target.value)}>
          {Object.entries(KINDS).map(([k, l]) => (
            <option key={k} value={k}>
              {t(l)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('Thiết bị')}>
        <Select value={line} onChange={(e) => setLine(e.target.value)}>
          <option value="">{t('Không gắn thiết bị')}</option>
          {lines.map((l: any) => (
            <option key={l.id} value={l.id}>
              {l.serial ?? l.assetCode} · {l.typeName}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('Mô tả')}>
        <Input value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Tiền thu khách (nếu có)')}>
          <MoneyInput value={charge} onChange={setCharge} />
        </Field>
        <Field label={t('Chi phí cửa hàng (thợ, phụ tùng)')}>
          <MoneyInput value={cost} onChange={setCost} />
        </Field>
      </div>
    </ActionModal>
  );
}

function ChargeDialog({ r, onClose, onDone }: DlgProps) {
  const closed = r.status === 'closed';
  const [kind, setKind] = useState(closed ? 'adjust' : r.status === 'active' ? 'onsite_extra' : 'damage');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const [negative, setNegative] = useState(false);
  const [reason, setReason] = useState('');
  const kinds = closed ? ['adjust'] : ['onsite_extra', 'damage', 'cleaning', 'transport', 'incident', 'other'];
  return (
    <ActionModal
      title={closed ? t('Điều chỉnh sau quyết toán') : t('Thêm phụ phí')}
      okText={t('Lưu')}
      onClose={onClose}
      disabled={!amount || !description.trim() || ((closed || kind === 'onsite_extra') && reason.trim().length < 3)}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/charges`, { kind, description, amountMinor: negative ? -(amount ?? 0) : (amount ?? 0), reason: reason || null });
        onDone();
      }}
    >
      {closed && <Alert kind="info">{t('Đơn đã đóng: chỉ điều chỉnh qua chứng từ liên kết. Đơn sẽ mở lại ở trạng thái Đã thu hồi để thu / hoàn phần chênh.')}</Alert>}
      <Field label={t('Loại')}>
        <Select value={kind} onChange={(e) => setKind(e.target.value)}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {chargeLabel(k)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('Nội dung')}>
        <Input value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label={t('Số tiền')}>
        <MoneyInput value={amount} onChange={setAmount} />
      </Field>
      {closed && <Checkbox checked={negative} onChange={setNegative} label={t('Giảm trừ cho khách (số âm)')} />}
      {kind === 'onsite_extra' && <Alert kind="info">{t('Phát sinh tại hiện trường (thêm thiết bị, giờ, dịch vụ) cần ghi người yêu cầu và quản lý duyệt.')}</Alert>}
      <Field label={closed ? t('Lý do (bắt buộc)') : kind === 'onsite_extra' ? t('Người yêu cầu / lý do (bắt buộc)') : t('Lý do')}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </ActionModal>
  );
}

function PaymentDialog({ r, kind, onClose, onDone }: DlgProps & { kind: 'deposit' | 'payment' | 'deposit_refund' | 'refund' }) {
  const m = r.money;
  const suggested = kind === 'deposit' ? Math.max(0, r.depositRequiredMinor - m.depositHeldMinor) : kind === 'payment' ? Math.max(0, m.balanceMinor) : kind === 'deposit_refund' ? m.depositHeldMinor : Math.max(0, -m.balanceMinor);
  const [amount, setAmount] = useState<number | null>(suggested || null);
  const [method, setMethod] = useState('cash');
  const [note, setNote] = useState('');
  const [key] = useState(newIdemKey);
  const qr = useQuery({
    queryKey: ['vietqr', r.id, amount],
    queryFn: () => api.get<{ payload: string }>(`/rentals/${r.id}/vietqr?amount=${amount}`),
    enabled: method === 'bank_transfer' && ['deposit', 'payment'].includes(kind) && !!amount && amount > 0,
    retry: false,
  });
  const title = { deposit: t('Thu tiền cọc'), payment: t('Thu tiền thuê'), deposit_refund: t('Hoàn cọc cho khách'), refund: t('Hoàn tiền thừa') }[kind];
  return (
    <ActionModal
      title={title}
      okText={t('Lập phiếu')}
      onClose={onClose}
      disabled={!amount || amount <= 0}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/payments`, { kind, method, amountMinor: amount, note: note || null, idempotencyKey: key });
        onDone();
      }}
    >
      <Field label={t('Số tiền')}>
        <MoneyInput autoFocus value={amount} onChange={setAmount} />
      </Field>
      <Field label={t('Hình thức')}>
        <Select value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="cash">{methodLabel('cash')}</option>
          <option value="bank_transfer">{methodLabel('bank_transfer')}</option>
          <option value="card">{methodLabel('card')}</option>
        </Select>
      </Field>
      {qr.data && (
        <div className="flex justify-center">
          <QrImage text={qr.data.payload} size={200} />
        </div>
      )}
      <Field label={t('Ghi chú')}>
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </ActionModal>
  );
}

function SettleDialog({ r, onClose, onDone }: DlgProps) {
  const can = useApp((s) => s.can);
  const m = r.money;
  const apply = Math.min(m.depositHeldMinor, Math.max(0, m.balanceMinor));
  const refundDeposit = m.depositHeldMinor - apply;
  const collect = m.balanceMinor - apply;
  const [collectMethod, setCollectMethod] = useState('cash');
  const [refundMethod, setRefundMethod] = useState('cash');
  const [key] = useState(newIdemKey);
  const open = r.collaterals.filter((c: any) => !c.returnedAt);
  return (
    <ActionModal
      title={t('Quyết toán đơn {code}', { code: r.code })}
      okText={t('Quyết toán & đóng đơn')}
      onClose={onClose}
      disabled={open.length > 0}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/settle`, { collectMethod, refundMethod, idempotencyKey: key });
        onDone();
      }}
    >
      {open.length > 0 && <Alert kind="error">{t('Còn giữ giấy tờ của khách. Trả giấy tờ trước khi đóng đơn.')}</Alert>}
      <div className="rounded-lg border border-slate-200 p-3 text-sm">
        <Row label={t('Tổng tiền đơn')} value={m.totalMinor} />
        <Row label={t('Đã thanh toán')} value={m.paidMinor} />
        <Row label={t('Cọc đang giữ')} value={m.depositHeldMinor} />
        <Row label={t('Cấn trừ từ cọc')} value={apply} />
        {refundDeposit > 0 && <Row label={t('Hoàn cọc cho khách')} value={refundDeposit} bold />}
        {collect > 0 && <Row label={t('Khách cần trả thêm')} value={collect} bold />}
        {collect < 0 && <Row label={t('Hoàn tiền thừa cho khách')} value={-collect} bold />}
      </div>
      {collect > 0 && (
        <Field label={t('Thu phần còn thiếu bằng')}>
          <Select value={collectMethod} onChange={(e) => setCollectMethod(e.target.value)}>
            <option value="cash">{methodLabel('cash')}</option>
            <option value="bank_transfer">{methodLabel('bank_transfer')}</option>
            <option value="card">{methodLabel('card')}</option>
            {can('debt.sell') && <option value="debt">{t('Ghi công nợ khách')}</option>}
          </Select>
        </Field>
      )}
      {(refundDeposit > 0 || collect < 0) && (
        <Field label={t('Hoàn tiền bằng')}>
          <Select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>
            <option value="cash">{methodLabel('cash')}</option>
            <option value="bank_transfer">{methodLabel('bank_transfer')}</option>
          </Select>
        </Field>
      )}
    </ActionModal>
  );
}

function CollateralDialog({ r, onClose, onDone }: DlgProps) {
  const [kind, setKind] = useState('id_card');
  const [description, setDescription] = useState('');
  return (
    <ActionModal
      title={t('Nhận giấy tờ / tài sản giữ của khách')}
      okText={t('Ghi nhận')}
      onClose={onClose}
      disabled={!description.trim()}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/collaterals`, { kind, description });
        onDone();
      }}
    >
      <Field label={t('Loại')}>
        <Select value={kind} onChange={(e) => setKind(e.target.value)}>
          {COLLATERAL_KINDS.map((k) => (
            <option key={k} value={k}>
              {collateralLabel(k)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('Mô tả (số giấy tờ, số bảo lãnh…)')}>
        <Input autoFocus value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
    </ActionModal>
  );
}
