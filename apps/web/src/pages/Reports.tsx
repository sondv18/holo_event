// SPDX-License-Identifier: GPL-3.0-or-later
// Báo cáo: lãi từng sự kiện (BR-35), hiệu quả từng tài sản (công suất theo đơn vị·giờ, doanh thu, bảo dưỡng, khấu hao, lợi nhuận — BR-22, BR-27), doanh thu theo ngày, dòng tiền, công nợ.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { api, download, errMsg } from '../lib/api.ts';
import { dt, methodLabel, money, monthStartIso, paymentKindLabel, pct, todayIso, units } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { t, viDates } from '../lib/i18n.ts';
import { DateRange, rangeQs, type Range } from '../components/DateRange.tsx';
import { Button, Card, Loading, PageHeader, Stat, Table, Tabs } from '../components/ui.tsx';
import { BranchSelect } from './Rentals.tsx';

type Kind = 'events' | 'assets' | 'revenue' | 'debts';

export default function Reports() {
  const [kind, setKind] = useState<Kind>('events');
  const [range, setRange] = useState<Range>({ from: monthStartIso(), to: todayIso() });
  const [branchId, setBranchId] = useState('');
  const qs = `${rangeQs(range)}${branchId ? `&branchId=${branchId}` : ''}`;
  const summary = useQuery({ queryKey: ['report-summary', qs], queryFn: () => api.get<any>(`/reports/summary?${qs}`) });
  const data = useQuery({ queryKey: ['report', kind, qs], queryFn: () => api.get<any[]>(`/reports/${kind}?${qs}`) });
  const exp = (format: 'xlsx' | 'csv') => download(`/reports/${kind}?${qs}&format=${format}`, `bao-cao.${format}`).catch((e) => toast(errMsg(e), 'error'));
  const s = summary.data;
  const rows = data.data ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Báo cáo')}
        actions={
          <>
            <Button data-tour="reports-export" variant="outline" onClick={() => void exp('xlsx')}>
              <FileSpreadsheet size={16} /> Excel
            </Button>
            <Button variant="outline" onClick={() => void exp('csv')}>
              <FileText size={16} /> CSV
            </Button>
          </>
        }
      >
        {t('Doanh thu ghi nhận khi thu hồi đủ thiết bị: tiền thuê + vận chuyển + nhân công + phụ phí − giảm giá.')}
      </PageHeader>
      <div data-tour="reports-filter" className="flex flex-wrap items-center gap-3">
        <DateRange value={range} onChange={setRange} />
        <div className="w-56">
          <BranchSelect value={branchId} onChange={setBranchId} />
        </div>
      </div>
      {!s && (
        <div data-tour="reports-stats">
          <Loading />
        </div>
      )}
      {s && (
        <div data-tour="reports-stats" className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-4">
          <Stat label={t('Doanh thu')} value={money(s.revenueMinor)} sub={t('{n} đơn · tiền thuê {base} · phụ phí {charges}', { n: s.rentals, base: money(s.baseMinor), charges: money(s.chargesMinor) })} />
          <Stat label={t('Giảm giá')} value={money(s.discountMinor)} />
          <Stat
            label={t('Chi phí đội, xe, bảo dưỡng')}
            value={money(s.crewCostMinor + s.maintenanceCostMinor)}
            sub={t('đội, xe {crew} · bảo dưỡng {maint}', { crew: money(s.crewCostMinor), maint: money(s.maintenanceCostMinor) })}
          />
          <Stat label={t('Lợi nhuận')} value={money(s.profitMinor)} tone="green" />
        </div>
      )}
      <div data-tour="reports-tabs">
        <Tabs
          value={kind}
          onChange={setKind}
          items={[
            { value: 'events', label: t('Lãi từng sự kiện') },
            { value: 'assets', label: t('Hiệu quả từng tài sản') },
            { value: 'revenue', label: t('Doanh thu theo ngày') },
            { value: 'debts', label: t('Công nợ khách hàng') },
          ]}
        />
      </div>
      {kind === 'events' && (
        <Table
          rows={rows}
          rowKey={(r) => r.id}
          columns={[
            {
              key: 'e',
              header: t('Sự kiện'),
              render: (r) => (
                <Link className="hover:underline" to={`/rentals/${r.id}`}>
                  <span className="font-semibold">{r.eventName ?? r.code}</span>
                  <span className="block text-xs text-slate-500">{[r.code, r.customerName, r.venueName, dt(r.eventStartAt)].filter(Boolean).join(' · ')}</span>
                </Link>
              ),
            },
            { key: 'rt', header: t('Tiền thuê'), align: 'right', render: (r) => money(r.rentMinor) },
            { key: 'tr', header: t('Vận chuyển'), align: 'right', render: (r) => money(r.transportMinor) },
            { key: 'lb', header: t('Nhân công'), align: 'right', render: (r) => money(r.laborMinor) },
            { key: 'ch', header: t('Phụ phí, bồi thường'), align: 'right', render: (r) => money(r.chargesMinor) },
            { key: 'rv', header: t('Doanh thu'), align: 'right', render: (r) => <b>{money(r.revenueMinor)}</b> },
            { key: 'co', header: t('Chi phí'), align: 'right', render: (r) => money(r.costMinor) },
            { key: 'pr', header: t('Lãi'), align: 'right', render: (r) => <b className={r.profitMinor < 0 ? 'text-red-600' : 'text-emerald-700'}>{money(r.profitMinor)}</b> },
            { key: 'mg', header: t('Biên lãi'), align: 'right', render: (r) => pct(r.marginBp) },
          ]}
        />
      )}
      {kind === 'assets' && (
        <Table
          rows={rows}
          rowKey={(r) => r.assetId}
          columns={[
            {
              key: 'p',
              header: t('Tài sản'),
              render: (r) => (
                <Link to={`/assets?id=${r.assetId}`} className="hover:underline">
                  <span className="font-mono font-semibold">{r.serial ?? r.code}</span> <span className="text-xs text-slate-500">{r.typeName}</span>
                  {r.tracking === 'bulk' && <span className="block text-xs text-slate-500">{units(r.quantity, r.unit)}</span>}
                </Link>
              ),
            },
            { key: 'b', header: t('Chi nhánh'), render: (r) => r.branchName },
            { key: 'n', header: t('Số lượt thuê'), align: 'right', render: (r) => r.rentals },
            { key: 'h', header: t('Đơn vị·giờ cho thuê'), align: 'right', render: (r) => r.rentedHours.toLocaleString('vi-VN') },
            {
              key: 'u',
              header: t('Công suất'),
              render: (r) => (
                <div className="flex items-center gap-2">
                  <div className="h-2 w-24 rounded bg-slate-100">
                    <div className="h-2 rounded bg-brand-500" style={{ width: `${r.utilizationBp / 100}%` }} />
                  </div>
                  <span className="tabular text-xs">{pct(r.utilizationBp)}</span>
                </div>
              ),
            },
            { key: 'r', header: t('Doanh thu'), align: 'right', render: (r) => money(r.revenueMinor) },
            { key: 'm', header: t('Chi phí bảo dưỡng'), align: 'right', render: (r) => money(r.maintenanceCostMinor) },
            { key: 'dp', header: t('Khấu hao'), align: 'right', render: (r) => money(r.depreciationMinor) },
            { key: 'pr', header: t('Lợi nhuận'), align: 'right', render: (r) => <b className={r.profitMinor < 0 ? 'text-red-600' : 'text-emerald-700'}>{money(r.profitMinor)}</b> },
          ]}
        />
      )}
      {kind === 'revenue' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <Table
              rows={rows}
              rowKey={(r) => r.day}
              columns={[
                { key: 'd', header: t('Ngày'), render: (r) => viDates(r.day) },
                { key: 'n', header: t('Số đơn'), align: 'right', render: (r) => r.rentals },
                { key: 'c', header: t('Phụ phí'), align: 'right', render: (r) => money(r.chargesMinor) },
                { key: 'r', header: t('Doanh thu'), align: 'right', render: (r) => <b>{money(r.revenueMinor)}</b> },
              ]}
            />
          </div>
          <Card title={t('Dòng tiền trong kỳ')}>
            <div className="space-y-1 text-sm">
              {(s?.cashflow ?? []).map((c: any) => (
                <div key={`${c.kind}${c.method}`} className="flex justify-between">
                  <span>
                    {paymentKindLabel(c.kind)} · {c.method === 'internal' ? t('Nội bộ') : methodLabel(c.method)}
                  </span>
                  <span className="tabular">{money(c.amountMinor)}</span>
                </div>
              ))}
              {!s?.cashflow?.length && <div className="text-slate-400">{t('Chưa có')}</div>}
            </div>
          </Card>
        </div>
      )}
      {kind === 'debts' && (
        <Table
          rows={rows}
          rowKey={(r) => r.id}
          columns={[
            { key: 'c', header: t('Mã'), render: (r) => r.code },
            { key: 'n', header: t('Khách hàng'), render: (r) => r.name },
            { key: 'p', header: t('SĐT'), render: (r) => r.phone ?? '' },
            { key: 'b', header: t('Dư nợ'), align: 'right', render: (r) => <b className="text-red-600">{money(r.debtBalanceMinor)}</b> },
          ]}
        />
      )}
    </div>
  );
}
