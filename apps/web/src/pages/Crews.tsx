// SPDX-License-Identifier: GPL-3.0-or-later
// Đội kỹ thuật và xe dùng cho lịch giao lắp – vận hành – thu hồi (BR-30).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Modal, PageHeader, Table } from '../components/ui.tsx';

export default function Crews() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const crews = useQuery({ queryKey: ['crews'], queryFn: () => api.get<any[]>('/crews') });
  const vehicles = useQuery({ queryKey: ['vehicles'], queryFn: () => api.get<any[]>('/vehicles') });
  const [crew, setCrew] = useState<any | null>(null);
  const [veh, setVeh] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const writable = can('jobs.write');

  const saveCrew = async () => {
    setErr(null);
    try {
      const body = { name: crew.name, leaderName: crew.leaderName || null, phone: crew.phone || null, members: Number(crew.members) || 1, active: crew.active };
      if (crew.id) await api.put(`/crews/${crew.id}`, body);
      else await api.post('/crews', body);
      toast(t('Đã lưu đội kỹ thuật'));
      void qc.invalidateQueries({ queryKey: ['crews'] });
      setCrew(null);
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  const saveVeh = async () => {
    setErr(null);
    try {
      const body = { plate: veh.plate, name: veh.name || null, capacityKg: Number(veh.capacityKg) || 0, active: veh.active };
      if (veh.id) await api.put(`/vehicles/${veh.id}`, body);
      else await api.post('/vehicles', body);
      toast(t('Đã lưu xe'));
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
      setVeh(null);
    } catch (e) {
      setErr(errMsg(e));
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('Đội kỹ thuật & xe')}>{t('Một đội hoặc một xe không nhận hai việc trùng giờ. Phân đội, xe cho từng lịch giao lắp, vận hành, thu hồi ở màn Lịch giao lắp – thu hồi.')}</PageHeader>
      <Card
        tour="crews-list"
        title={t('Đội kỹ thuật')}
        actions={
          writable && (
            <Button size="sm" onClick={() => setCrew({ name: '', leaderName: '', phone: '', members: 3, active: true })}>
              <Plus size={16} /> {t('Thêm đội')}
            </Button>
          )
        }
      >
        <Table
          rows={crews.data ?? []}
          rowKey={(r) => r.id}
          onRow={writable ? (r) => setCrew({ ...r, leaderName: r.leaderName ?? '', phone: r.phone ?? '' }) : undefined}
          columns={[
            { key: 'n', header: t('Tên đội'), render: (r) => r.name },
            { key: 'l', header: t('Đội trưởng'), render: (r) => r.leaderName ?? '' },
            { key: 'p', header: t('Điện thoại'), render: (r) => r.phone ?? '' },
            { key: 'm', header: t('Số người'), render: (r) => r.members },
            { key: 's', header: '', render: (r) => (!r.active ? <Badge color="red">{t('Ngừng hoạt động')}</Badge> : null) },
          ]}
        />
      </Card>
      <Card
        tour="vehicles-list"
        title={t('Xe')}
        actions={
          writable && (
            <Button size="sm" onClick={() => setVeh({ plate: '', name: '', capacityKg: 2500, active: true })}>
              <Plus size={16} /> {t('Thêm xe')}
            </Button>
          )
        }
      >
        <Table
          rows={vehicles.data ?? []}
          rowKey={(r) => r.id}
          onRow={writable ? (r) => setVeh({ ...r, name: r.name ?? '' }) : undefined}
          columns={[
            { key: 'p', header: t('Biển số'), render: (r) => <span className="font-mono">{r.plate}</span> },
            { key: 'n', header: t('Tên xe'), render: (r) => r.name ?? '' },
            { key: 'c', header: t('Tải trọng (kg)'), render: (r) => r.capacityKg.toLocaleString('vi-VN') },
            { key: 's', header: '', render: (r) => (!r.active ? <Badge color="red">{t('Ngừng hoạt động')}</Badge> : null) },
          ]}
        />
      </Card>
      {crew && (
        <Modal
          open
          onClose={() => setCrew(null)}
          title={crew.id ? t('Sửa đội kỹ thuật') : t('Thêm đội')}
          footer={
            <>
              <Button variant="outline" onClick={() => setCrew(null)}>
                {t('Đóng')}
              </Button>
              <Button onClick={() => void saveCrew()}>{t('Lưu')}</Button>
            </>
          }
        >
          <div className="space-y-3">
            <Field label={t('Tên đội')}>
              <Input autoFocus value={crew.name} onChange={(e) => setCrew({ ...crew, name: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('Đội trưởng')}>
                <Input value={crew.leaderName} onChange={(e) => setCrew({ ...crew, leaderName: e.target.value })} />
              </Field>
              <Field label={t('Điện thoại')}>
                <Input value={crew.phone} onChange={(e) => setCrew({ ...crew, phone: e.target.value })} />
              </Field>
            </div>
            <Field label={t('Số người')}>
              <Input type="number" min={1} value={crew.members} onChange={(e) => setCrew({ ...crew, members: e.target.value })} />
            </Field>
            <Checkbox checked={crew.active} onChange={(v) => setCrew({ ...crew, active: v })} label={t('Đang hoạt động')} />
            {err && <Alert kind="error">{err}</Alert>}
          </div>
        </Modal>
      )}
      {veh && (
        <Modal
          open
          onClose={() => setVeh(null)}
          title={veh.id ? t('Sửa xe') : t('Thêm xe')}
          footer={
            <>
              <Button variant="outline" onClick={() => setVeh(null)}>
                {t('Đóng')}
              </Button>
              <Button onClick={() => void saveVeh()}>{t('Lưu')}</Button>
            </>
          }
        >
          <div className="space-y-3">
            <Field label={t('Biển số')}>
              <Input autoFocus value={veh.plate} onChange={(e) => setVeh({ ...veh, plate: e.target.value })} />
            </Field>
            <Field label={t('Tên xe')}>
              <Input value={veh.name} onChange={(e) => setVeh({ ...veh, name: e.target.value })} />
            </Field>
            <Field label={t('Tải trọng (kg)')}>
              <Input type="number" min={0} value={veh.capacityKg} onChange={(e) => setVeh({ ...veh, capacityKg: e.target.value })} />
            </Field>
            <Checkbox checked={veh.active} onChange={(v) => setVeh({ ...veh, active: v })} label={t('Đang hoạt động')} />
            {err && <Alert kind="error">{err}</Alert>}
          </div>
        </Modal>
      )}
    </div>
  );
}
