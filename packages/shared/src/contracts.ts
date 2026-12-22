// SPDX-License-Identifier: GPL-3.0-or-later
// Zod schemas cho input API (dùng chung server validate + web form) và kiểu DTO trả về.
import { z } from 'zod';
import type { Permission, RoleCode, DiscountLimits } from './permissions.ts';

const id = z.string().min(1).max(64);
const money = z.number().int().min(0).max(1e13);
const text = (max = 255) => z.string().trim().max(max);
const optText = (max = 255) => z.string().trim().max(max).optional().nullable();

// ---------------- Auth / setup
export const SetupInput = z.object({
  storeName: text(120).min(1),
  storePhone: optText(30),
  storeAddress: optText(255),
  adminUsername: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_.]+$/),
  adminFullName: text(80).min(1),
  adminPassword: z.string().min(8).max(128),
  adminPin: z.string().regex(/^\d{4,6}$/),
  sampleData: z.boolean().default(false),
  /** Chỉ chế độ máy chủ: mã khởi tạo in ra trong nhật ký máy chủ lần chạy đầu. */
  setupToken: z.string().trim().max(64).optional(),
});
export type SetupInput = z.infer<typeof SetupInput>;

export const LoginInput = z.object({ username: z.string().trim().min(1).max(40), password: z.string().min(1).max(128) });
export const ApproveInput = z.object({ username: z.string().trim().min(1).max(40), pin: z.string().regex(/^\d{4,6}$/), permission: z.string().max(60) });
export const ChangePasswordInput = z.object({ oldPassword: z.string().min(1), newPassword: z.string().min(8).max(128) });

export const UserInput = z.object({
  username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_.]+$/),
  fullName: text(80).min(1),
  role: z.enum(['admin', 'manager', 'agent', 'technician']),
  branchId: id.nullable().optional(),
  password: z.string().min(8).max(128).optional(),
  pin: z.string().regex(/^\d{4,6}$/).optional().nullable(),
  active: z.boolean().default(true),
});

// ---------------- Chi nhánh
export const BranchInput = z.object({ name: text(120).min(1), address: optText(255), phone: optText(30), active: z.boolean().default(true) });

// ---------------- Khách hàng
export const CustomerInput = z.object({
  name: text(120).min(1),
  phone: optText(30),
  idNo: optText(30),
  idIssuedAt: z.number().int().nullable().optional(),
  licenseNo: optText(30),
  licenseClass: optText(20),
  licenseExpiry: z.number().int().nullable().optional(),
  birthYear: z.number().int().min(1900).max(2100).nullable().optional(),
  creditLimitMinor: money.nullable().optional(),
  address: optText(255),
  taxCode: optText(20),
  note: optText(500),
  blacklisted: z.boolean().default(false),
  blacklistReason: optText(255),
  openingDebtMinor: z.number().int().min(0).max(1e13).optional(),
  active: z.boolean().default(true),
});
export type CustomerInput = z.infer<typeof CustomerInput>;

// ---------------- Loại thiết bị & tài sản
const rateMoney = money.max(1e11);
export const AssetTypeInput = z.object({
  name: text(120).min(1),
  category: z.enum(['audio', 'lighting', 'stage', 'furniture', 'tent', 'screen', 'power', 'other']),
  /** serial = theo dõi từng chiếc; bulk = theo số lượng (bàn ghế, micro, tấm sân khấu) */
  tracking: z.enum(['serial', 'bulk']),
  unit: text(20).min(1).default('cái'),
  capacity: optText(60),
  rateHourMinor: rateMoney.nullable(),
  rateDayMinor: rateMoney.refine((v) => v > 0, 'Giá ngày phải lớn hơn 0'),
  rateWeekMinor: rateMoney.nullable(),
  /** Cọc cho mỗi đơn vị */
  depositMinor: rateMoney,
  /** Giờ máy miễn phí mỗi ngày; null = không giới hạn (BR-05) */
  hoursPerDay: z.number().int().min(0).max(24).nullable(),
  extraHourFeeMinor: rateMoney,
  lateHourFeeMinor: rateMoney.nullable(),
  fuelFeePerPctMinor: rateMoney,
  /** Giá bồi thường khi mất, mỗi đơn vị (BR-25) */
  replacementCostMinor: rateMoney,
  serviceIntervalHours: z.number().int().min(1).max(100_000).nullable(),
  serviceIntervalDays: z.number().int().min(1).max(3650).nullable(),
  serviceDurationHours: z.number().int().min(1).max(24 * 30).default(4),
  inspectionRequired: z.boolean().default(false),
  usefulLifeMonths: z.number().int().min(1).max(600).nullable(),
  accessories: z.array(text(60).min(1)).max(30).default([]),
  active: z.boolean().default(true),
});
export type AssetTypeInput = z.infer<typeof AssetTypeInput>;

export const AssetInput = z.object({
  typeId: id,
  branchId: id,
  code: z.string().trim().max(30).optional().nullable(),
  /** Bắt buộc với loại theo serial */
  serial: optText(40),
  /** Hàng theo số lượng: tổng số đơn vị trong kho */
  quantity: z.number().int().min(1).max(1_000_000).default(1),
  brand: optText(60),
  model: optText(60),
  year: z.number().int().min(1950).max(2100).nullable().optional(),
  meterHours: z.number().int().min(0).max(1_000_000).default(0),
  fuelPct: z.number().int().min(0).max(100).default(100),
  purchaseCostMinor: money.nullable().optional(),
  purchasedAt: z.number().int().nullable().optional(),
  lastServiceAt: z.number().int().nullable().optional(),
  lastServiceMeter: z.number().int().min(0).max(1_000_000).nullable().optional(),
  note: optText(500),
});
export type AssetInput = z.infer<typeof AssetInput>;
export const AssetStateInput = z.object({ state: z.enum(['ready', 'retired', 'unsafe']), reason: text(255).min(3) });
/** Điều chỉnh số lượng hàng theo số lượng (nhập thêm / ghi giảm), có lý do. */
export const AssetQtyInput = z.object({ delta: z.number().int().min(-1_000_000).max(1_000_000).refine((v) => v !== 0), reason: text(255).min(3) });

export const AssetDocInput = z.object({
  docType: z.enum(['inspection', 'warranty', 'insurance', 'registration', 'other']),
  number: optText(60),
  issuedAt: z.number().int().nullable().optional(),
  expiresAt: z.number().int().nullable().optional(),
  note: optText(255),
});

// ---------------- Đơn thuê
export const RentalLineInput = z.object({ assetId: id, qty: z.number().int().min(1).max(1_000_000).default(1), packageId: id.optional().nullable() });
export const DeliveryFields = {
  /** pickup = khách tự lấy; site = giao lắp tại địa điểm sự kiện (BR-26) */
  deliveryMode: z.enum(['pickup', 'site']).default('site'),
  siteAddress: optText(255),
  siteDistanceKm: z.number().int().min(0).max(5000).default(0),
  /** 1 = chỉ giao; 2 = giao + thu hồi */
  transportTrips: z.number().int().min(0).max(20).default(2),
};
/** Thông tin sự kiện gắn với đơn (BR-29) */
export const EventFields = {
  eventName: text(160).min(1),
  venueName: optText(160),
  onsiteContactName: optText(80),
  onsiteContactPhone: optText(30),
};
export const RentalCreateInput = z
  .object({
    lines: z.array(RentalLineInput).min(1).max(80),
    customerId: id,
    /** Bắt đầu giao lắp: thiết bị bị khóa từ lúc này (BR-29) */
    startAt: z.number().int(),
    /** Hạn thu hồi xong: thiết bị khóa tới lúc này */
    endAt: z.number().int(),
    /** Giờ sự kiện diễn ra: dùng tính giá thuê (BR-04) */
    eventStartAt: z.number().int(),
    eventEndAt: z.number().int(),
    ...EventFields,
    /** true = chỉ báo giá (không giữ lịch, BR-03) */
    quoteOnly: z.boolean().default(false),
    depositRequiredMinor: money.optional(),
    discountMinor: money.default(0),
    discountReason: optText(255),
    ...DeliveryFields,
    note: optText(1000),
    clientKey: z.string().min(8).max(64),
  })
  .refine((v) => v.endAt > v.startAt, 'Hạn thu hồi phải sau giờ giao lắp')
  .refine((v) => v.eventEndAt > v.eventStartAt && v.startAt <= v.eventStartAt && v.eventEndAt <= v.endAt, 'Giờ sự kiện phải nằm trong khoảng giao lắp – thu hồi');
export type RentalCreateInput = z.infer<typeof RentalCreateInput>;

export const RentalPatchInput = z.object({
  startAt: z.number().int().optional(),
  endAt: z.number().int().optional(),
  eventStartAt: z.number().int().optional(),
  eventEndAt: z.number().int().optional(),
  eventName: text(160).min(1).optional(),
  venueName: optText(160),
  onsiteContactName: optText(80),
  onsiteContactPhone: optText(30),
  /** Thay toàn bộ danh sách thiết bị (chỉ khi chưa bàn giao) */
  lines: z.array(RentalLineInput).min(1).max(80).optional(),
  depositRequiredMinor: money.optional(),
  discountMinor: money.optional(),
  discountReason: optText(255),
  deliveryMode: z.enum(['pickup', 'site']).optional(),
  siteAddress: optText(255),
  siteDistanceKm: z.number().int().min(0).max(5000).optional(),
  transportTrips: z.number().int().min(0).max(20).optional(),
  note: optText(1000),
  reason: optText(255),
});
export const ReasonInput = z.object({ reason: text(255).min(3) });
/** Kéo dài / đổi giờ kết thúc sự kiện (BR-10): hạn thu hồi dời theo, giữ nguyên thời gian tháo dỡ. */
export const ExtendInput = z.object({ eventEndAt: z.number().int(), reason: optText(255) });
/** Nghiệm thu trước sự kiện (BR-33) */
export const AcceptInput = z.object({ signedBy: text(120).min(1), note: optText(1000) });

const photo = z.string().max(4_000_000).regex(/^data:image\/(jpeg|png|webp);base64,/, 'Ảnh không hợp lệ');
export const InspectionInput = z.object({
  /** Đồng hồ giờ máy (chỉ tài sản theo serial) */
  meterHours: z.number().int().min(0).max(1_000_000).default(0),
  fuelPct: z.number().int().min(0).max(100).default(100),
  accessories: z.array(text(60)).max(30).default([]),
  condition: optText(1000),
  note: optText(1000),
  photos: z.array(photo).max(8).default([]),
  signedBy: optText(120),
});
export type InspectionInput = z.infer<typeof InspectionInput>;

export const HandoverInput = z.object({
  lines: z.array(InspectionInput.extend({ lineId: id })).min(1).max(80),
  docsVerified: z.boolean(),
  signedBy: optText(120),
  clientKey: z.string().min(8).max(64),
});
export const ReturnLineInput = InspectionInput.extend({
  lineId: id,
  /** Số lượng trả lần này (gồm cả hỏng, không gồm mất) */
  qty: z.number().int().min(0).max(1_000_000),
  /** Trong số trả, bao nhiêu bị hỏng (BR-25) */
  qtyDamaged: z.number().int().min(0).max(1_000_000).default(0),
  /** Số lượng báo mất: tính bồi thường, ghi giảm tồn (BR-25) */
  qtyLost: z.number().int().min(0).max(1_000_000).default(0),
  damageFeeMinor: money.default(0),
  /** Tài sản serial cần sửa: khóa bằng phiếu sửa chữa (BR-18) */
  needsRepair: z.boolean().default(false),
});
export const ReturnInput = z.object({
  lines: z.array(ReturnLineInput).min(1).max(80),
  cleaningFeeMinor: money.default(0),
  signedBy: optText(120),
  clientKey: z.string().min(8).max(64),
});
export const SwapInput = z.object({
  lineId: id,
  newAssetId: id,
  oldReturn: InspectionInput,
  newHandover: InspectionInput,
  needsRepair: z.boolean().default(true),
  reason: text(255).min(3),
});

export const ChargeInput = z.object({
  kind: z.enum(['damage', 'lost', 'cleaning', 'transport', 'incident', 'onsite_extra', 'other', 'adjust']),
  description: text(255).min(1),
  amountMinor: z.number().int().min(-1e11).max(1e11).refine((v) => v !== 0, 'Số tiền phải khác 0'),
  reason: optText(255),
});
export const IncidentInput = z.object({
  kind: z.enum(['breakdown', 'accident', 'onsite_service', 'other']),
  /** Dòng thiết bị liên quan (bảo trì tại chỗ cần chọn) */
  lineId: id.optional().nullable(),
  description: text(1000).min(3),
  /** Phí tính cho khách */
  chargeMinor: money.default(0),
  /** Chi phí của cửa hàng (bảo trì tại chỗ, BR-28) */
  costMinor: money.default(0),
});

export const PaymentMethod = z.enum(['cash', 'bank_transfer', 'card']);
export type PaymentMethod = z.infer<typeof PaymentMethod>;
export const RentalPaymentInput = z.object({
  kind: z.enum(['deposit', 'deposit_refund', 'payment', 'refund']),
  method: PaymentMethod,
  amountMinor: money.refine((v) => v > 0, 'Số tiền phải lớn hơn 0'),
  note: optText(255),
  idempotencyKey: z.string().min(8).max(64),
});
export const SettleInput = z.object({
  /** Cách thu phần còn thiếu sau khi cấn trừ cọc */
  collectMethod: z.union([PaymentMethod, z.literal('debt')]).default('cash'),
  /** Cách hoàn phần cọc / tiền thừa */
  refundMethod: PaymentMethod.default('cash'),
  idempotencyKey: z.string().min(8).max(64),
});
export const CollateralInput = z.object({
  kind: z.enum(['id_card', 'passport', 'business_license', 'guarantee', 'other']),
  description: text(255).min(1),
});

// ---------------- Gói thiết bị, đội kỹ thuật, xe, lịch giao lắp
export const PackageInput = z.object({
  name: text(120).min(1),
  category: z.enum(['audio', 'lighting', 'stage', 'furniture', 'tent', 'screen', 'power', 'other']),
  description: optText(500),
  items: z.array(z.object({ typeId: id, qty: z.number().int().min(1).max(100_000) })).min(1).max(40),
  active: z.boolean().default(true),
});
export type PackageInput = z.infer<typeof PackageInput>;
export const PackageExpandInput = z.object({
  startAt: z.number().int(),
  endAt: z.number().int(),
  branchId: id.optional().nullable(),
  /** Số bộ gói */
  times: z.number().int().min(1).max(100).default(1),
  /** Rút bớt thiết bị đã chọn trong giỏ (tránh lấy trùng) */
  taken: z.array(z.object({ assetId: id, qty: z.number().int().min(1) })).max(200).default([]),
});
export const CrewInput = z.object({
  name: text(80).min(1),
  leaderName: optText(80),
  phone: optText(30),
  members: z.number().int().min(1).max(100).default(3),
  branchId: id.nullable().optional(),
  active: z.boolean().default(true),
});
export const VehicleInput = z.object({
  plate: text(20).min(3),
  name: optText(80),
  capacityKg: z.number().int().min(0).max(100_000).default(0),
  branchId: id.nullable().optional(),
  active: z.boolean().default(true),
});
export const JobInput = z
  .object({
    rentalId: id,
    kind: z.enum(['setup', 'operate', 'teardown']),
    startAt: z.number().int(),
    endAt: z.number().int(),
    crewId: id.nullable().optional(),
    vehicleId: id.nullable().optional(),
    /** Số kỹ thuật viên tính tiền theo ca (BR-32) */
    staffCount: z.number().int().min(0).max(200).default(0),
    /** Có tính nhân công cho khách không */
    billable: z.boolean().default(true),
    note: optText(500),
    clientKey: z.string().min(8).max(64).optional(),
  })
  .refine((v) => v.endAt > v.startAt, 'Giờ kết thúc phải sau giờ bắt đầu');
export const JobPatchInput = z.object({
  startAt: z.number().int().optional(),
  endAt: z.number().int().optional(),
  crewId: id.nullable().optional(),
  vehicleId: id.nullable().optional(),
  staffCount: z.number().int().min(0).max(200).optional(),
  billable: z.boolean().optional(),
  note: optText(500),
  reason: optText(255),
});

// ---------------- Bảo dưỡng / sửa chữa
export const PartLine = z.object({ name: text(120).min(1), qty: z.number().int().min(1).max(100_000), unitCostMinor: money });
export const MaintenanceInput = z
  .object({
    assetId: id,
    kind: z.enum(['periodic', 'repair', 'inspection', 'other']),
    title: text(255).min(1),
    /** Hàng theo số lượng: số đơn vị đưa đi sửa */
    qty: z.number().int().min(1).max(1_000_000).default(1),
    startAt: z.number().int(),
    endAt: z.number().int(),
    vendor: optText(120),
    estimatedCostMinor: money.default(0),
    note: optText(1000),
  })
  .refine((v) => v.endAt > v.startAt, 'Thời gian kết thúc phải sau thời gian bắt đầu');
export const MaintenanceDoneInput = z.object({
  laborCostMinor: money.default(0),
  parts: z.array(PartLine).max(50).default([]),
  meterHours: z.number().int().min(0).max(1_000_000).nullable().optional(),
  /** Hàng theo số lượng: số đơn vị không sửa được, ghi giảm tồn */
  qtyScrapped: z.number().int().min(0).max(1_000_000).default(0),
  note: optText(1000),
});

// ---------------- Ca
export const ShiftOpenInput = z.object({ openingCashMinor: money });
export const ShiftCloseInput = z.object({ countedCashMinor: money, note: optText(500) });
export const DebtPaymentInput = z.object({ amountMinor: money.refine((v) => v > 0), method: z.enum(['cash', 'bank_transfer']), note: optText(500) });

// ---------------- Settings
export const StoreSettingsInput = z.object({
  name: text(120).min(1),
  phone: optText(30),
  address: optText(255),
  taxCode: optText(20),
  receiptFooter: optText(300),
  contractTerms: optText(5000),
  paperWidth: z.enum(['58', '80', 'A4']),
  kioskPrinting: z.boolean(),
  turnaroundMinutes: z.number().int().min(0).max(7 * 24 * 60),
  transportBaseMinor: money.max(1e10),
  transportPerKmMinor: money.max(1e9),
  /** Nhân công theo ca (BR-32) */
  laborShiftHours: z.number().int().min(1).max(24),
  laborShiftPriceMinor: money.max(1e10),
  laborShiftCostMinor: money.max(1e10),
  /** Chi phí mỗi chuyến xe (báo cáo lãi sự kiện, BR-35) */
  vehicleTripCostMinor: money.max(1e10),
  graceMinutes: z.number().int().min(0).max(24 * 60),
  bankBin: z.string().regex(/^\d{6}$/).nullable().optional(),
  bankAccountNo: z.string().regex(/^[0-9A-Za-z]{1,19}$/).nullable().optional(),
  bankAccountName: optText(80),
  showQrOnReceipt: z.boolean(),
  backupExternalDir: optText(400),
  backupPasswordEnabled: z.boolean().optional(),
  backupOrdersExcel: z.boolean().optional(),
  updateCheckEnabled: z.boolean(),
  sessionIdleHours: z.number().int().min(1).max(72),
});
export type StoreSettingsInput = z.infer<typeof StoreSettingsInput>;

// ---------------- DTOs
export interface MeDto {
  user: { id: string; username: string; fullName: string; role: RoleCode; branchId: string | null; branchName: string | null };
  permissions: Permission[];
  csrfToken: string;
  store: { id: string; name: string; timezone: string };
}

export interface DiscountLimitsDto {
  limits: DiscountLimits;
}

export interface ApiErrorDto {
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}
