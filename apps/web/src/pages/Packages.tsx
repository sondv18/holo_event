// SPDX-License-Identifier: GPL-3.0-or-later
// Gói thiết bị mẫu (âm thanh, ánh sáng, sân khấu, bàn ghế, nhà bạt...) để báo giá nhanh (BR-36).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { ASSET_CATEGORIES } from '@event/shared';
import { api, errMsg } from '../lib/api.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { categoryLabel, money } from '../lib/format.ts';
import { Alert, Badge, Button, Checkbox, Field, Input, Modal, PageHeader, Select, Table } from '../components/ui.tsx';

export default function Packages() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const list = useQuery({ queryKey: ['packages'], queryFn: () => api.get<any[]>('/packages') });
  const types = useQuery({ queryKey: ['asset-types'], queryFn: () => api.get<any[]>('/asset-types') });
  const [edit, setEdit] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const writable = can('assets.write');

  const save = async () => {
    setErr(null);
    try {
      const body = {
        name: edit.name,
        category: edit.category,
        description: edit.description || null,
        active: edit.active,
        items: edit.items.filter((i: any) => i.typeId).map((i: any) => ({ typeId: i.typeId, qty: Number(i.qty) || 1 })),
      };
      if (edit.id) await api.put(`/packages/${edit.id}`, body);
      else await api.post('/packages', body);
      toast(t('Đã lưu gói thiết bị'));
      void qc.invalidateQueries({ queryKey: ['packages'] });
      setEdit(null);
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  const typeList = (types.data ?? []).filter((x) => x.active);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Gói thiết bị')}
        actions={
          writable && (
            <Button data-tour="packages-add" onClick={() => setEdit({ name: '', category: 'audio', description: '', active: true, items: [{ typeId: '', qty: 1 }] })}>
              <Plus size={16} /> {t('Thêm gói')}
            </Button>
          )
        }
      >
        {t('Gói gồm nhiều loại thiết bị kèm số lượng. Khi báo giá, chọn gói để tự lấy thiết bị còn trống trong thời gian khóa của sự kiện.')}
      </PageHeader>
      <Table
        rows={list.data ?? []}
        rowKey={(r) => r.id}
        onRow={writable ? (r) => setEdit({ ...r, description: r.description ?? '', items: r.items.map((i: any) => ({ typeId: i.typeId, qty: i.qty })) }) : undefined}
        empty={t('Chưa có gói thiết bị nào')}
        columns={[
          { key: 'n', header: t('Tên gói'), render: (r) => <span className="font-medium">{r.name}</span> },
          { key: 'c', header: t('Nhóm'), render: (r) => categoryLabel(r.category) },
          { key: 'i', header: t('Thiết bị trong gói'), render: (r) => r.items.map((i: any) => `${i.typeName} × ${i.qty}`).join(', ') },
          { key: 'p', header: t('Giá tham khảo / ngày'), render: (r) => money(r.dayPriceMinor) },
          { key: 's', header: '', render: (r) => (!r.active ? <Badge color="red">{t('Ngừng dùng')}</Badge> : null) },
        ]}
      />
      {edit && (
        <Modal
          open
          size="lg"
          onClose={() => setEdit(null)}
          title={edit.id ? t('Sửa gói thiết bị') : t('Thêm gói')}
          footer={
            <>
              <Button variant="outline" onClick={() => setEdit(null)}>
                {t('Đóng')}
              </Button>
              <Button onClick={() => void save()}>{t('Lưu')}</Button>
            </>
          }
        >
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('Tên gói')}>
                <Input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              </Field>
              <Field label={t('Nhóm')}>
                <Select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
                  {ASSET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {categoryLabel(c)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label={t('Mô tả')}>
              <Input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            </Field>
            <div className="space-y-2">
              <div className="text-sm font-medium text-slate-700">{t('Thiết bị trong gói')}</div>
              {edit.items.map((it: any, i: number) => (
                <div key={i} className="flex gap-2">
                  <Select
                    value={it.typeId}
                    onChange={(e) => setEdit({ ...edit, items: edit.items.map((x: any, j: number) => (j === i ? { ...x, typeId: e.target.value } : x)) })}
                  >
                    <option value="">{t('Chọn loại thiết bị')}</option>
                    {typeList.map((ty) => (
                      <option key={ty.id} value={ty.id}>
                        {ty.name} ({categoryLabel(ty.category)})
                      </option>
                    ))}
                  </Select>
                  <Input
                    className="w-24"
                    type="number"
                    min={1}
                    value={it.qty}
                    aria-label={t('Số lượng')}
                    onChange={(e) => setEdit({ ...edit, items: edit.items.map((x: any, j: number) => (j === i ? { ...x, qty: e.target.value } : x)) })}
                  />
                  <Button variant="ghost" aria-label={t('Xóa dòng')} onClick={() => setEdit({ ...edit, items: edit.items.filter((_: any, j: number) => j !== i) })}>
                    <Trash2 size={16} />
                  </Button>
                </div>
              ))}
              <Button variant="outline" size="sm" onClick={() => setEdit({ ...edit, items: [...edit.items, { typeId: '', qty: 1 }] })}>
                <Plus size={14} /> {t('Thêm dòng')}
              </Button>
            </div>
            <Checkbox checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label={t('Đang dùng')} />
            {err && <Alert kind="error">{err}</Alert>}
          </div>
        </Modal>
      )}
    </div>
  );
}
