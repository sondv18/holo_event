// SPDX-License-Identifier: GPL-3.0-or-later
// In hợp đồng / báo giá sự kiện, biên bản xuất kho giao lắp và biên bản thu hồi đối soát, khổ A4.
import { useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.ts';
import { chargeLabel, collateralLabel, dt, money, paymentKindLabel, units } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import { PrintShell } from './PrintShell.tsx';
import { priceText } from '../pages/RentalNew.tsx';

/** Điều khoản mẫu khi cửa hàng chưa tự soạn. Cửa hàng cần tự rà soát cho phù hợp. */
const DEFAULT_TERMS = [
  'Bên thuê bố trí mặt bằng, nguồn điện và lối vận chuyển tại địa điểm sự kiện đúng giờ giao lắp; bên cho thuê lắp đặt, chạy thử và cùng bên thuê nghiệm thu trước giờ sự kiện.',
  'Bên thuê không tự ý tháo lắp, di chuyển thiết bị khỏi địa điểm hoặc cho bên khác sử dụng; thêm thiết bị, giờ, dịch vụ tại hiện trường phải ghi người yêu cầu và được bên cho thuê duyệt.',
  'Kéo dài sự kiện tính thêm tiền thuê; thu hồi trễ do bên thuê tính phí theo giờ; nhân công kỹ thuật tính theo ca.',
  'Sau thu hồi hai bên kiểm đếm; thiết bị thiếu, hỏng do lỗi bên thuê bồi thường theo chi phí sửa chữa thực tế hoặc giá ghi trong hợp đồng.',
  'Tiền cọc được cấn trừ các khoản phát sinh và hoàn lại phần còn dư khi quyết toán.',
];

export default function PrintRental() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const kind = (sp.get('kind') ?? 'contract') as 'contract' | 'handover' | 'return';
  const q = useQuery({ queryKey: ['print-rental', id], queryFn: () => api.get<any>(`/rentals/${id}`) });
  const r = q.data;
  return (
    <PrintShell ready={!!r} a4>
      {(s) => {
        if (!r) return null;
        const terms = ((s.contractTerms as string | null)?.split('\n').map((x) => x.trim()).filter(Boolean) ?? []).length
          ? (s.contractTerms as string).split('\n').map((x) => x.trim()).filter(Boolean)
          : DEFAULT_TERMS.map((x) => t(x));
        // Biên bản gần nhất: các dòng cùng một lần giao / nhận (cùng thời điểm)
        const last = r.inspections.filter((i: any) => i.kind === kind).at(-1);
        const insps = last ? r.inspections.filter((i: any) => i.kind === kind && i.at === last.at) : [];
        const lines = r.lines.filter((l: any) => !['cancelled', 'swapped'].includes(l.status));
        if (kind !== 'contract')
          return (
            <>
              <div className="c big">{kind === 'handover' ? t('BIÊN BẢN XUẤT KHO, GIAO LẮP') : t('BIÊN BẢN THU HỒI, ĐỐI SOÁT')}</div>
              <div className="c">
                {t('Hợp đồng số {code}', { code: r.code })}
                {last ? ` · ${dt(last.at)}` : ''}
              </div>
              <hr />
              <Party r={r} s={s} />
              <EventInfo r={r} />
              {r.delivery.mode === 'site' && r.delivery.siteAddress && (
                <div>
                  {t('Địa điểm')}: {r.delivery.siteAddress}
                </div>
              )}
              {insps.length ? (
                <table className="grid" style={{ marginTop: 8 }}>
                  <thead>
                    <tr>
                      <th>{t('Thiết bị')}</th>
                      <th>{t('Số lượng')}</th>
                      <th>{t('Giờ máy')}</th>
                      <th>{t('Nhiên liệu')}</th>
                      <th>{t('Phụ kiện')}</th>
                      <th>{t('Tình trạng')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {insps.map((i: any) => (
                      <tr key={i.id}>
                        <td>
                          {i.serial ?? i.assetCode} · {i.typeName}
                        </td>
                        <td>
                          {units(i.qty, i.unit)}
                          {i.qtyDamaged ? ` · ${t('hỏng {n}', { n: i.qtyDamaged })}` : ''}
                          {i.qtyLost ? ` · ${t('mất {n}', { n: i.qtyLost })}` : ''}
                        </td>
                        <td>{i.meterHours ?? '—'}</td>
                        <td>{i.fuelPct !== null ? `${i.fuelPct}%` : '—'}</td>
                        <td>{i.accessories.join(', ') || '—'}</td>
                        <td>
                          {i.condition ?? t('Bình thường')}
                          {i.note ? ` · ${i.note}` : ''}
                          {i.photoIds.length ? ` · ${t('{n} ảnh', { n: i.photoIds.length })}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div>{t('Chưa có biên bản.')}</div>
              )}
              {kind === 'return' && r.charges.some((c: any) => !c.voidedAt) && (
                <>
                  <h3>{t('Phụ phí phát sinh')}</h3>
                  <Charges r={r} />
                </>
              )}
              <Signs left={t('Bên thuê ký, ghi rõ họ tên')} right={t('Nhân viên {name}', { name: last?.createdBy ?? '' })} />
            </>
          );
        return (
          <>
            <div className="c">
              <b>{t('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM')}</b>
              <div>{t('Độc lập - Tự do - Hạnh phúc')}</div>
            </div>
            <div className="c big" style={{ marginTop: 12 }}>
              {r.status === 'quote' ? t('BÁO GIÁ THIẾT BỊ SỰ KIỆN') : t('HỢP ĐỒNG CHO THUÊ THIẾT BỊ SỰ KIỆN')}
            </div>
            <div className="c">
              {t('Số: {code}', { code: r.code })} · {dt(r.createdAt)}
            </div>
            <Party r={r} s={s} />
            <EventInfo r={r} />
            <h3>{t('Thiết bị cho thuê')}</h3>
            <table className="grid">
              <thead>
                <tr>
                  <th>{t('Thiết bị')}</th>
                  <th>{t('Số lượng')}</th>
                  <th>{t('Đơn giá ngày')}</th>
                  <th>{t('Giờ máy miễn phí')}</th>
                  <th>{t('Bồi thường mất / đơn vị')}</th>
                  <th>{t('Tiền thuê')}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l: any) => (
                  <tr key={l.id}>
                    <td>
                      {l.packageName ? `[${l.packageName}] ` : ''}
                      {l.serial ?? l.assetCode} · {l.typeName}
                      {l.capacity ? ` · ${l.capacity}` : ''}
                    </td>
                    <td>{units(l.qty, l.unit)}</td>
                    <td className="r">{money(l.rates.rateDayMinor)}</td>
                    <td>{l.tracking === 'serial' ? (l.rates.hoursPerDay !== null ? t('{n} giờ / ngày, vượt {fee} / giờ', { n: l.rates.hoursPerDay, fee: money(l.rates.extraHourFeeMinor) }) : t('Không giới hạn')) : '—'}</td>
                    <td className="r">{money(l.rates.replacementCostMinor)}</td>
                    <td className="r">{money(l.baseMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3>{t('Thời gian và giá thuê')}</h3>
            <table className="grid">
              <tbody>
                <tr>
                  <th>{t('Bắt đầu giao lắp')}</th>
                  <td>
                    {dt(r.startAt)} · {r.delivery.mode === 'site' ? `${t('Giao lắp tại địa điểm')}: ${r.delivery.siteAddress ?? ''}` : t('Khách tự nhận tại kho')}
                  </td>
                </tr>
                <tr>
                  <th>{t('Thu hồi xong')}</th>
                  <td>{dt(r.endAt)}</td>
                </tr>
                <tr>
                  <th>{t('Tiền thuê')}</th>
                  <td>
                    {money(r.money.baseMinor)} ({priceText(r.price)})
                  </td>
                </tr>
                {r.delivery.transportMinor > 0 && (
                  <tr>
                    <th>{t('Vận chuyển')}</th>
                    <td>
                      {money(r.delivery.transportMinor)} ({t('{km} km × {n} chuyến', { km: r.delivery.distanceKm, n: r.delivery.trips })})
                    </td>
                  </tr>
                )}
                {r.money.laborMinor > 0 && (
                  <tr>
                    <th>{t('Nhân công kỹ thuật')}</th>
                    <td>{money(r.money.laborMinor)}</td>
                  </tr>
                )}
                {r.money.discountMinor > 0 && (
                  <tr>
                    <th>{t('Giảm giá')}</th>
                    <td>{money(r.money.discountMinor)}</td>
                  </tr>
                )}
                <tr>
                  <th>{t('Tiền cọc')}</th>
                  <td>{money(r.depositRequiredMinor)}</td>
                </tr>
                <tr>
                  <th>{t('Trả trễ')}</th>
                  <td>{t('Ân hạn {n} phút, sau đó tính theo giờ trên từng đơn vị trả trễ', { n: r.graceMinutes })}</td>
                </tr>
              </tbody>
            </table>
            {r.collaterals.length > 0 && (
              <>
                <h3>{t('Giấy tờ / tài sản bên thuê để lại')}</h3>
                <ul>
                  {r.collaterals.map((c: any) => (
                    <li key={c.id}>
                      {collateralLabel(c.kind)}: {c.description}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {r.charges.some((c: any) => !c.voidedAt) && (
              <>
                <h3>{t('Phụ phí')}</h3>
                <Charges r={r} />
              </>
            )}
            {r.payments.length > 0 && (
              <>
                <h3>{t('Đã thu / chi')}</h3>
                <table className="grid">
                  <tbody>
                    {r.payments.map((p: any) => (
                      <tr key={p.id}>
                        <td>{p.docNo}</td>
                        <td>{paymentKindLabel(p.kind)}</td>
                        <td>{dt(p.createdAt)}</td>
                        <td className="r">{money(p.amountMinor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <h3>{t('Điều khoản')}</h3>
            <ol style={{ paddingLeft: 18, margin: 0 }}>
              {terms.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
            <Signs left={t('BÊN THUÊ')} right={t('BÊN CHO THUÊ')} />
          </>
        );
      }}
    </PrintShell>
  );
}

function EventInfo({ r }: { r: any }) {
  if (!r.event) return null;
  return (
    <>
      <h3>{t('Sự kiện')}</h3>
      <div>
        <b>{r.event.name ?? '—'}</b>
        {r.event.venueName ? ` · ${r.event.venueName}` : ''}
      </div>
      <div>
        {t('Diễn ra')}: {dt(r.event.startAt)} – {dt(r.event.endAt)}
      </div>
      {(r.event.contactName || r.event.contactPhone) && (
        <div>
          {t('Liên hệ tại hiện trường')}: {r.event.contactName ?? ''} {r.event.contactPhone ?? ''}
        </div>
      )}
    </>
  );
}

function Party({ r, s }: { r: any; s: any }) {
  return (
    <>
      <h3>{t('Bên cho thuê')}</h3>
      <div>
        <b>{s.name}</b> · {r.branch.name}
      </div>
      <div>
        {r.branch.address ?? s.address ?? ''}
        {(r.branch.phone ?? s.phone) ? ` · ${t('ĐT')} ${r.branch.phone ?? s.phone}` : ''}
        {s.taxCode ? ` · ${t('MST')} ${s.taxCode}` : ''}
      </div>
      <h3>{t('Bên thuê')}</h3>
      <div>
        <b>{r.customer.name}</b>
        {r.customer.phone ? ` · ${t('ĐT')} ${r.customer.phone}` : ''}
      </div>
      <div>
        {t('CCCD / hộ chiếu')}: {r.customer.idNo ?? '……………'}
        {r.customer.taxCode ? ` · ${t('MST')} ${r.customer.taxCode}` : ''}
      </div>
      {r.customer.address && <div>{r.customer.address}</div>}
    </>
  );
}

function Charges({ r }: { r: any }) {
  return (
    <table className="grid">
      <tbody>
        {r.charges
          .filter((c: any) => !c.voidedAt)
          .map((c: any) => (
            <tr key={c.id}>
              <td>{chargeLabel(c.kind)}</td>
              <td>{c.description}</td>
              <td className="r">{money(c.amountMinor)}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

function Signs({ left, right }: { left: string; right: string }) {
  return (
    <div className="row" style={{ marginTop: 24, textAlign: 'center' }}>
      <div style={{ width: '45%' }}>
        <b>{left}</b>
        <div style={{ height: 70 }} />
      </div>
      <div style={{ width: '45%' }}>
        <b>{right}</b>
        <div style={{ height: 70 }} />
      </div>
    </div>
  );
}
