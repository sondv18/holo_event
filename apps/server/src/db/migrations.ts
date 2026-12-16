// SPDX-License-Identifier: GPL-3.0-or-later
// Migration SQL viết tay, nhúng thẳng vào bundle. KHÔNG sửa migration đã phát hành; chỉ thêm migration mới.

export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    name: '0001_init',
    sql: /* sql */ `
CREATE TABLE stores (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  tax_code TEXT,
  timezone TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE branches (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT,
  phone TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);

CREATE TABLE roles (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
CREATE TABLE permissions (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE);
CREATE TABLE role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id),
  permission_id TEXT NOT NULL REFERENCES permissions(id),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  pin_hash TEXT,
  role_id TEXT NOT NULL REFERENCES roles(id),
  branch_id TEXT REFERENCES branches(id),
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER
);
CREATE INDEX idx_users_store ON users(store_id);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  search_text TEXT NOT NULL,
  phone TEXT,
  phone_normalized TEXT,
  id_no TEXT,
  id_issued_at INTEGER,
  license_no TEXT,
  license_class TEXT,
  license_expiry INTEGER,
  birth_year INTEGER,
  credit_limit_minor INTEGER,
  debt_balance_minor INTEGER NOT NULL DEFAULT 0,
  tax_code TEXT,
  address TEXT,
  note TEXT,
  blacklisted INTEGER NOT NULL DEFAULT 0,
  blacklist_reason TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);
CREATE INDEX idx_customers_phone ON customers(store_id, phone_normalized);
CREATE INDEX idx_customers_idno ON customers(store_id, id_no);

-- Loại thiết bị: bảng giá, phụ phí, chu kỳ bảo dưỡng, khấu hao
CREATE TABLE asset_types (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  tracking TEXT NOT NULL CHECK (tracking IN ('serial','bulk')),
  unit TEXT NOT NULL DEFAULT 'cái',
  capacity TEXT,
  rate_hour_minor INTEGER CHECK (rate_hour_minor >= 0),
  rate_day_minor INTEGER NOT NULL CHECK (rate_day_minor > 0),
  rate_week_minor INTEGER CHECK (rate_week_minor >= 0),
  deposit_minor INTEGER NOT NULL DEFAULT 0,
  hours_per_day INTEGER,
  extra_hour_fee_minor INTEGER NOT NULL DEFAULT 0,
  late_hour_fee_minor INTEGER,
  fuel_fee_per_pct_minor INTEGER NOT NULL DEFAULT 0,
  replacement_cost_minor INTEGER NOT NULL DEFAULT 0,
  service_interval_hours INTEGER,
  service_interval_days INTEGER,
  service_duration_hours INTEGER NOT NULL DEFAULT 4,
  inspection_required INTEGER NOT NULL DEFAULT 0,
  useful_life_months INTEGER,
  accessories_json TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Tài sản: một chiếc (serial, quantity = 1) hoặc một lô theo số lượng (bulk, quantity = N) tại một chi nhánh
CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  branch_id TEXT NOT NULL REFERENCES branches(id),
  type_id TEXT NOT NULL REFERENCES asset_types(id),
  code TEXT NOT NULL,
  serial TEXT,
  serial_normalized TEXT,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  search_text TEXT NOT NULL,
  brand TEXT,
  model TEXT,
  year INTEGER,
  state TEXT NOT NULL CHECK (state IN ('ready','on_rent','maintenance','unsafe','retired')),
  state_reason TEXT,
  meter_hours INTEGER NOT NULL DEFAULT 0,
  fuel_pct INTEGER NOT NULL DEFAULT 100,
  purchase_cost_minor INTEGER,
  purchased_at INTEGER,
  last_service_at INTEGER,
  last_service_meter INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);
CREATE UNIQUE INDEX uq_assets_serial ON assets(store_id, serial_normalized) WHERE serial_normalized IS NOT NULL;
CREATE INDEX idx_assets_branch ON assets(store_id, branch_id, state);

CREATE TABLE asset_documents (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  doc_type TEXT NOT NULL,
  number TEXT,
  issued_at INTEGER,
  expires_at INTEGER,
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_asset_docs ON asset_documents(asset_id);

-- Nhật ký tồn của hàng theo số lượng: nhập thêm, ghi giảm (mất, thanh lý)
CREATE TABLE asset_qty_moves (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  source_type TEXT,
  source_id TEXT,
  created_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_qty_moves_asset ON asset_qty_moves(asset_id, created_at);

-- LỊCH TÀI SẢN: mọi khoảng giữ tài sản (dòng đơn thuê, bảo dưỡng) kèm số lượng. Chống trùng: BR-02.
-- Khoảng chiếm = [start_at, MAX(end_at, now nếu open_ended) + buffer_ms); tổng qty cùng lúc <= assets.quantity
CREATE TABLE asset_holds (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  source_type TEXT NOT NULL CHECK (source_type IN ('rental','maintenance')),
  source_id TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  buffer_ms INTEGER NOT NULL DEFAULT 0,
  open_ended INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('active','released')),
  created_at INTEGER NOT NULL,
  released_at INTEGER,
  CHECK (end_at > start_at)
);
CREATE INDEX idx_holds_asset ON asset_holds(asset_id, status, start_at);
CREATE INDEX idx_holds_source ON asset_holds(source_type, source_id);

CREATE TABLE shifts (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  cashier_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('open','closed')),
  opened_at INTEGER NOT NULL,
  opening_cash_minor INTEGER NOT NULL,
  closed_at INTEGER,
  expected_cash_minor INTEGER,
  counted_cash_minor INTEGER,
  diff_minor INTEGER,
  note TEXT
);
CREATE INDEX idx_shifts_status ON shifts(store_id, status);
CREATE UNIQUE INDEX uq_shifts_one_open ON shifts(store_id) WHERE status = 'open';

CREATE TABLE customer_ledger_entries (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('opening','rental_debt','debt_payment','adjust')),
  source_type TEXT,
  source_id TEXT,
  amount_minor INTEGER NOT NULL,
  shift_id TEXT REFERENCES shifts(id),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ledger_customer ON customer_ledger_entries(customer_id, created_at);

CREATE TABLE debt_payments (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  doc_no TEXT NOT NULL,
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  method TEXT NOT NULL CHECK (method IN ('cash','bank_transfer')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  note TEXT,
  paid_at INTEGER NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL UNIQUE
);
CREATE INDEX idx_debt_payments_shift ON debt_payments(shift_id);

CREATE TABLE rentals (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  branch_id TEXT NOT NULL REFERENCES branches(id),
  code TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('quote','reserved','active','returned','closed','cancelled')),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  actual_start_at INTEGER,
  actual_end_at INTEGER,
  grace_minutes INTEGER NOT NULL,
  -- Tổng tiền thuê các dòng (BR-04), tính lại khi đổi giờ / gia hạn
  base_minor INTEGER NOT NULL,
  discount_minor INTEGER NOT NULL DEFAULT 0,
  discount_reason TEXT,
  discount_by TEXT REFERENCES users(id),
  deposit_required_minor INTEGER NOT NULL DEFAULT 0,
  -- Sự kiện (BR-29): start_at = bắt đầu giao lắp, end_at = hạn thu hồi xong (khoảng khóa thiết bị);
  -- event_start_at / event_end_at = giờ sự kiện diễn ra, dùng tính giá thuê (BR-04)
  event_name TEXT NOT NULL DEFAULT '',
  venue_name TEXT,
  event_start_at INTEGER NOT NULL,
  event_end_at INTEGER NOT NULL,
  onsite_contact_name TEXT,
  onsite_contact_phone TEXT,
  -- Nghiệm thu trước sự kiện (BR-33)
  accepted_at INTEGER,
  accepted_by TEXT REFERENCES users(id),
  acceptance_signer TEXT,
  acceptance_note TEXT,
  -- Giao lắp tại địa điểm (BR-26): phí chốt khi tạo / sửa đơn
  delivery_mode TEXT NOT NULL DEFAULT 'pickup' CHECK (delivery_mode IN ('pickup','site')),
  site_address TEXT,
  site_distance_km INTEGER NOT NULL DEFAULT 0,
  transport_trips INTEGER NOT NULL DEFAULT 0,
  transport_minor INTEGER NOT NULL DEFAULT 0,
  -- Tổng nhân công kỹ thuật tính khách (cộng các việc chưa hủy, BR-32)
  labor_minor INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  docs_verified_at INTEGER,
  docs_verified_by TEXT REFERENCES users(id),
  cancel_reason TEXT,
  cancelled_at INTEGER,
  cancelled_by TEXT REFERENCES users(id),
  closed_at INTEGER,
  client_key TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);
CREATE INDEX idx_rentals_status ON rentals(store_id, status, start_at);
CREATE INDEX idx_rentals_customer ON rentals(customer_id);

-- Dòng thiết bị của đơn: một tài sản serial hoặc N đơn vị hàng theo số lượng; giá chốt theo dòng (BR-04).
-- Đổi thiết bị (BR-11) đóng dòng cũ 'swapped' và tạo dòng mới cùng root_line_id, tiền thuê 0.
CREATE TABLE rental_lines (
  id TEXT PRIMARY KEY,
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  type_id TEXT NOT NULL REFERENCES asset_types(id),
  root_line_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('quote','reserved','out','returned','swapped','cancelled')),
  qty INTEGER NOT NULL CHECK (qty > 0),
  qty_returned INTEGER NOT NULL DEFAULT 0,
  qty_lost INTEGER NOT NULL DEFAULT 0,
  qty_damaged INTEGER NOT NULL DEFAULT 0,
  -- Gói thiết bị đã dùng khi báo giá (để nhóm dòng khi in)
  package_id TEXT,
  package_name TEXT,
  rate_hour_minor INTEGER,
  rate_day_minor INTEGER NOT NULL,
  rate_week_minor INTEGER,
  hours_per_day INTEGER,
  extra_hour_fee_minor INTEGER NOT NULL,
  late_hour_fee_minor INTEGER,
  fuel_fee_per_pct_minor INTEGER NOT NULL,
  replacement_cost_minor INTEGER NOT NULL,
  deposit_unit_minor INTEGER NOT NULL,
  base_minor INTEGER NOT NULL,
  handed_at INTEGER,
  returned_at INTEGER,
  start_meter INTEGER,
  end_meter INTEGER,
  start_fuel_pct INTEGER,
  end_fuel_pct INTEGER
);
CREATE INDEX idx_lines_rental ON rental_lines(rental_id, seq);
CREATE INDEX idx_lines_asset ON rental_lines(asset_id, status);

-- Biên bản bàn giao / nhận lại từng dòng (BR-09)
CREATE TABLE rental_inspections (
  id TEXT PRIMARY KEY,
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  line_id TEXT NOT NULL REFERENCES rental_lines(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  kind TEXT NOT NULL CHECK (kind IN ('handover','return')),
  at INTEGER NOT NULL,
  qty INTEGER NOT NULL,
  qty_damaged INTEGER NOT NULL DEFAULT 0,
  qty_lost INTEGER NOT NULL DEFAULT 0,
  meter_hours INTEGER,
  fuel_pct INTEGER,
  accessories_json TEXT NOT NULL DEFAULT '[]',
  condition TEXT,
  note TEXT,
  signed_by TEXT,
  created_by TEXT NOT NULL REFERENCES users(id)
);
CREATE INDEX idx_inspections_rental ON rental_inspections(rental_id);

CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  owner_type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  bytes BLOB NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_photos_owner ON photos(owner_type, owner_id);

-- Phụ phí / điều chỉnh. Không xóa: hủy bằng voided_* (BR-16). Sau khi đóng đơn chỉ thêm dòng điều chỉnh (BR-17).
CREATE TABLE rental_charges (
  id TEXT PRIMARY KEY,
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  line_id TEXT REFERENCES rental_lines(id),
  kind TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  auto INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  voided_at INTEGER,
  voided_by TEXT REFERENCES users(id),
  void_reason TEXT
);
CREATE INDEX idx_charges_rental ON rental_charges(rental_id);

CREATE TABLE rental_payments (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  doc_no TEXT NOT NULL,
  shift_id TEXT REFERENCES shifts(id),
  kind TEXT NOT NULL CHECK (kind IN ('deposit','deposit_refund','payment','refund','deposit_apply','to_debt')),
  method TEXT NOT NULL CHECK (method IN ('cash','bank_transfer','card','internal')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE
);
CREATE INDEX idx_rpay_rental ON rental_payments(rental_id);
CREATE INDEX idx_rpay_shift ON rental_payments(shift_id);

-- Giấy tờ / tài sản khách để lại giữ (BR-14)
CREATE TABLE rental_collaterals (
  id TEXT PRIMARY KEY,
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  kind TEXT NOT NULL,
  description TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  received_by TEXT NOT NULL REFERENCES users(id),
  returned_at INTEGER,
  returned_by TEXT REFERENCES users(id)
);
CREATE INDEX idx_collaterals_rental ON rental_collaterals(rental_id);

-- Nhật ký đơn: tạo, đặt, bàn giao, gia hạn, đổi thiết bị, sự cố, trả, thu chi, hủy...
CREATE TABLE rental_events (
  id TEXT PRIMARY KEY,
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  data_json TEXT,
  created_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_events_rental ON rental_events(rental_id, created_at);

-- Bảo dưỡng / sửa chữa / kiểm định / bảo trì tại sự kiện (BR-18, BR-23, BR-28)
CREATE TABLE maintenance_orders (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  code TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK (status IN ('planned','in_progress','done','cancelled')),
  auto INTEGER NOT NULL DEFAULT 0,
  rental_id TEXT REFERENCES rentals(id),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  started_at INTEGER,
  done_at INTEGER,
  vendor TEXT,
  estimated_cost_minor INTEGER NOT NULL DEFAULT 0,
  labor_cost_minor INTEGER NOT NULL DEFAULT 0,
  parts_cost_minor INTEGER NOT NULL DEFAULT 0,
  cost_minor INTEGER NOT NULL DEFAULT 0,
  parts_json TEXT NOT NULL DEFAULT '[]',
  meter_hours INTEGER,
  qty_scrapped INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  cancel_reason TEXT,
  created_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);
CREATE INDEX idx_maint_asset ON maintenance_orders(asset_id, status);

-- Gói thiết bị mẫu (âm thanh, ánh sáng, sân khấu, bàn ghế, nhà bạt...) dùng khi báo giá
CREATE TABLE equipment_packages (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE equipment_package_items (
  package_id TEXT NOT NULL REFERENCES equipment_packages(id),
  type_id TEXT NOT NULL REFERENCES asset_types(id),
  qty INTEGER NOT NULL CHECK (qty > 0),
  seq INTEGER NOT NULL,
  PRIMARY KEY (package_id, type_id)
);

-- Đội kỹ thuật và xe dùng cho lịch giao lắp – vận hành – thu hồi (BR-30)
CREATE TABLE crews (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  branch_id TEXT REFERENCES branches(id),
  name TEXT NOT NULL,
  leader_name TEXT,
  phone TEXT,
  members INTEGER NOT NULL DEFAULT 3,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE vehicles (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  branch_id TEXT REFERENCES branches(id),
  plate TEXT NOT NULL,
  name TEXT,
  capacity_kg INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, plate)
);

-- Lịch việc của đơn sự kiện: giao lắp / vận hành / thu hồi; nhân công theo ca chốt giá (BR-31, BR-32)
CREATE TABLE event_jobs (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  kind TEXT NOT NULL CHECK (kind IN ('setup','operate','teardown')),
  status TEXT NOT NULL CHECK (status IN ('planned','done','cancelled')),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  crew_id TEXT REFERENCES crews(id),
  vehicle_id TEXT REFERENCES vehicles(id),
  staff_count INTEGER NOT NULL DEFAULT 0,
  shifts INTEGER NOT NULL DEFAULT 0,
  billable INTEGER NOT NULL DEFAULT 1,
  shift_rate_minor INTEGER NOT NULL DEFAULT 0,
  shift_cost_minor INTEGER NOT NULL DEFAULT 0,
  labor_minor INTEGER NOT NULL DEFAULT 0,
  labor_cost_minor INTEGER NOT NULL DEFAULT 0,
  vehicle_cost_minor INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  done_at INTEGER,
  done_by TEXT REFERENCES users(id),
  cancel_reason TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (end_at > start_at)
);
CREATE INDEX idx_jobs_rental ON event_jobs(rental_id);
CREATE INDEX idx_jobs_time ON event_jobs(store_id, status, start_at);
CREATE INDEX idx_jobs_crew ON event_jobs(crew_id, status);
CREATE INDEX idx_jobs_vehicle ON event_jobs(vehicle_id, status);

CREATE TABLE invoice_sequences (
  store_id TEXT NOT NULL REFERENCES stores(id),
  doc_type TEXT NOT NULL,
  business_date TEXT NOT NULL,
  last_number INTEGER NOT NULL,
  PRIMARY KEY (store_id, doc_type, business_date)
);

CREATE TABLE settings (
  store_id TEXT NOT NULL REFERENCES stores(id),
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (store_id, key)
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  actor_id TEXT,
  approver_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  metadata_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_audit_created ON audit_logs(store_id, created_at);

CREATE TABLE outbox_events (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  synced_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_outbox_pending ON outbox_events(synced_at, created_at);

CREATE TABLE idempotency_keys (
  key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`,
  },
];
