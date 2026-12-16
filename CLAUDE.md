# HOLO Event — ghi chú cho Claude

- Phần mềm quản lý **cho thuê thiết bị sự kiện** (âm thanh, ánh sáng, sân khấu, LED, bàn ghế, nhà bạt, máy
  phát). **Bản 0.1 = Giai đoạn 1** (`docs/release-notes/v0.1.0.md`); đặc tả ở `docs/01-mo-ta-san-pham.md`,
  `docs/02-dac-ta.md` (quy tắc `BR-01…BR-37`), `docs/03-ke-hoach.md`.
- Dựng từ khuôn HOLO Equipment (`D:/ai_code/holo_equipment`, **chỉ đọc**). Lõi giữ nguyên: `assets`
  (serial `quantity = 1` hoặc kho số lượng), `asset_types`, `asset_holds` (giữ lịch có `qty`), `rentals` +
  `rental_lines`, `rental_inspections`, `rental_charges`, `rental_payments`, `maintenance_orders`.
- **Mô hình sự kiện**: `rentals.start_at` = bắt đầu giao lắp, `end_at` = hạn thu hồi xong (khung **khóa
  thiết bị**); `event_start_at` / `event_end_at` = giờ sự kiện, dùng **tính tiền thuê** (`billMs(r)` ở
  `application/rentals.ts`). BR-29: giao lắp ≤ sự kiện bắt đầu < kết thúc ≤ thu hồi.
- Phần riêng ngành ở `apps/server/src/application/events.ts`: gói (`equipment_packages`, `expandPackage`
  BR-36), `crews`, `vehicles`, `event_jobs` (setup / operate / teardown; không trùng đội / xe BR-30, trong
  khung đơn BR-31, nhân công theo ca BR-32 cache vào `rentals.labor_minor`), nghiệm thu `acceptRental`
  (BR-33). Hàm thuần ở `packages/shared/src/rental.ts` (`eventWindowProblem`, `jobWindowProblem`,
  `laborAmount`, `crewOverlap`, `reconcile`, `eventProfit`). Báo cáo `eventReport` (BR-35). Phát sinh
  `onsite_extra` cần lý do + `rentals.waive` / PIN (BR-37).
- **Chống trùng theo số lượng (BR-02)**: kiểm tra + ghi `asset_holds` trong **cùng** `db.tx`
  (`BEGIN IMMEDIATE`). Đừng tách ra hai giao dịch. Lịch việc cũng kiểm tra trùng trong cùng giao dịch.
- Giá chốt vào từng `rental_lines`; máy chủ tự tính lại tiền (`rentalMoney(..., transport, labor)`). Thao
  tác ghi có idempotency (`client_key` / `Idempotency-Key`). Sửa / hủy / giảm giá / điều chỉnh / phát sinh
  bắt buộc lý do; đơn `closed` chỉ điều chỉnh bằng chứng từ (BR-17).
- Monorepo pnpm: `apps/server` (Fastify 5 + node:sqlite), `apps/web` (React 19 + Vite + Tailwind 4 +
  TanStack Query), `packages/shared` (`@event/shared`), `launcher` (C#), `installer` (NSIS).
- Tên kỹ thuật `EventHoloAI`; tiền tố biến `EV_`; cổng 48120 (Vite 48121); localStorage `ev.`; cookie
  `evsid`; sao lưu `.evbak`; CSDL `event.db`; repo `sondv18/holo_event`.
- Node portable: `export PATH="/d/ai_code/pos_local/.tools/node:$PATH"` (dùng `pnpm exec`, không `npx`).
- Trước khi commit: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`. Test đặt tên theo mã BR
  (`tests/event.test.ts`, `tests/rental.test.ts`, `packages/shared/src/rental.test.ts`).
- i18n: khóa là câu tiếng Việt trong `t('...')`; `node scripts/i18n.mjs missing` liệt kê câu thiếu,
  `merge <file.json> <nhóm>` thêm bản dịch vào `packages/shared/src/i18n/en/rental.ts`.
  `tests/i18n-coverage.test.ts` chặn câu thiếu (cả nhãn gián tiếp: menu, trạng thái, nhóm thiết bị, loại
  việc, điều khoản mẫu `DEFAULT_TERMS` trong `print/PrintRental.tsx`).
- Tiền số nguyên đồng; thời gian ms UTC, nhập / hiển thị theo múi giờ cửa hàng (`DateTimeInput`).
  Migration chỉ thêm mới (0001 chưa phát hành). Lỗi API `{code,message,details}`; 428 ⇒ client hỏi PIN,
  gửi lại `X-Approval-Token`.
- Giao diện: không `font-weight` 800 (dùng 700); tiếng Việt không bọc dấu nháy; hỏi lý do bằng
  `ReasonDialog`, không dùng `window.prompt`.
- Giấy phép & miễn trừ bắt buộc: `MIEN-TRU-TRACH-NHIEM.md`, `DIEU-KHOAN-BO-SUNG.md`, `SECURITY.md`, ô đồng ý
  ở Thiết lập lần đầu. Không nhúng khóa / mật khẩu mặc định. Dữ liệu thử ở `.devdata/` (gitignore); tài
  khoản thử chỉ ghi `.devdata/test-credentials.txt`.
