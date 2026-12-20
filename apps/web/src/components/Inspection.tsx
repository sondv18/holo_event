// SPDX-License-Identifier: GPL-3.0-or-later
// Biên bản kiểm tra thiết bị khi giao / nhận (BR-09): đồng hồ giờ máy, nhiên liệu, phụ kiện, tình trạng, ảnh.
import { useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { t } from '../lib/i18n.ts';
import { Checkbox, Field, Input, Textarea } from './ui.tsx';

export interface InspectionValue {
  meterHours: number | null;
  fuelPct: number;
  accessories: string[];
  condition: string;
  note: string;
  photos: string[];
  signedBy: string;
}

export const newInspection = (meterHours: number, fuelPct: number, accessories: string[], signedBy = ''): InspectionValue => ({
  meterHours,
  fuelPct,
  accessories: [...accessories],
  condition: '',
  note: '',
  photos: [],
  signedBy,
});

export const inspectionBody = (v: InspectionValue) => ({
  meterHours: v.meterHours ?? 0,
  fuelPct: v.fuelPct,
  accessories: v.accessories,
  condition: v.condition || null,
  note: v.note || null,
  photos: v.photos,
  signedBy: v.signedBy || null,
});

/** Thu nhỏ ảnh về JPEG cạnh dài tối đa 1280px để lưu gọn trong cơ sở dữ liệu. */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = fail;
      i.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function InspectionForm({
  value,
  onChange,
  allAccessories,
  minMeter,
  meter = true,
  compact = false,
}: {
  value: InspectionValue;
  onChange: (v: InspectionValue) => void;
  allAccessories: string[];
  minMeter?: number;
  /** Thiết bị theo serial có đồng hồ giờ máy / nhiên liệu; hàng số lượng thì không */
  meter?: boolean;
  /** Bỏ phần người ký (khi biên bản nhiều dòng ký chung) */
  compact?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<InspectionValue>) => onChange({ ...value, ...p });
  const addPhotos = async (files: FileList | null) => {
    if (!files) return;
    setBusy(true);
    try {
      const out = [...value.photos];
      for (const f of Array.from(files)) {
        if (out.length >= 8) break;
        out.push(await shrink(f));
      }
      set({ photos: out });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {meter && (
        <>
          <Field
            label={t('Đồng hồ giờ máy')}
            error={minMeter !== undefined && value.meterHours !== null && value.meterHours < minMeter ? t('Không được nhỏ hơn {n} giờ máy', { n: minMeter }) : null}
          >
            <Input type="number" min={0} value={value.meterHours ?? ''} onChange={(e) => set({ meterHours: e.target.value === '' ? null : Math.max(0, Math.floor(Number(e.target.value))) })} />
          </Field>
          <Field label={t('Mức nhiên liệu: {n}%', { n: value.fuelPct })}>
            <input type="range" min={0} max={100} step={5} className="mt-2 w-full accent-brand-600" value={value.fuelPct} onChange={(e) => set({ fuelPct: Number(e.target.value) })} />
          </Field>
        </>
      )}
      {allAccessories.length > 0 && (
        <Field label={t('Phụ kiện kèm theo')} className="sm:col-span-2">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {allAccessories.map((a) => (
              <Checkbox key={a} checked={value.accessories.includes(a)} label={a} onChange={(v) => set({ accessories: v ? [...value.accessories, a] : value.accessories.filter((x) => x !== a) })} />
            ))}
          </div>
        </Field>
      )}
      <Field label={t('Tình trạng thiết bị, hư hỏng')} className="sm:col-span-2">
        <Textarea rows={2} value={value.condition} placeholder={t('Ví dụ: loa rè nhẹ, vỏ đèn trầy, thiếu 1 dây tín hiệu')} onChange={(e) => set({ condition: e.target.value })} />
      </Field>
      <Field label={t('Ảnh thiết bị (tối đa 8 ảnh)')} className="sm:col-span-2">
        <div className="flex flex-wrap gap-2">
          {value.photos.map((p, i) => (
            <div key={i} className="relative">
              <img src={p} alt="" className="h-20 w-28 rounded object-cover" />
              <button type="button" className="absolute right-1 top-1 rounded bg-black/60 p-0.5 text-white" onClick={() => set({ photos: value.photos.filter((_, j) => j !== i) })} aria-label={t('Xóa ảnh')}>
                <X size={14} />
              </button>
            </div>
          ))}
          {value.photos.length < 8 && (
            <button type="button" disabled={busy} className="flex h-20 w-28 flex-col items-center justify-center rounded border-2 border-dashed border-slate-300 text-xs text-slate-500 hover:border-brand-500" onClick={() => fileRef.current?.click()}>
              <Camera size={20} />
              {busy ? t('Đang xử lý…') : t('Thêm ảnh')}
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => (void addPhotos(e.target.files), (e.target.value = ''))} />
        </div>
      </Field>
      {!compact && (
        <Field label={t('Người ký biên bản (khách)')}>
          <Input value={value.signedBy} onChange={(e) => set({ signedBy: e.target.value })} />
        </Field>
      )}
      <Field label={t('Ghi chú')} className={compact ? 'sm:col-span-2' : undefined}>
        <Input value={value.note} onChange={(e) => set({ note: e.target.value })} />
      </Field>
    </div>
  );
}
