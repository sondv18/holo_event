# 03 · Kế hoạch xây dựng — HOLO Event

Nguyên tắc:
- **Dựng từ khuôn HOLO Equipment** (`D:/ai_code/holo_equipment`, chỉ đọc; gốc HOLO CarRental → HOLO POS):
  giữ đăng nhập, phân quyền + PIN duyệt, i18n, giao diện sáng / tối & màu, khách hàng & công nợ, ca,
  thanh toán / VietQR, sao lưu, launcher Windows, bộ cài, Docker, CI, lõi lịch tài sản theo serial / số
  lượng (giữ lịch có `qty`, đơn nhiều dòng, biên bản theo dòng, trả từng phần, bảo dưỡng, khóa an toàn).
- Đổi ngành máy móc → **thiết bị sự kiện**: đơn gắn **một sự kiện** (địa điểm, giờ, người liên hệ tại
  chỗ), báo giá theo **gói** (âm thanh, ánh sáng, sân khấu, bàn ghế, nhà bạt), **khóa thiết bị cả khung
  giao lắp → thu hồi**, lịch **giao lắp – vận hành – thu hồi** với **đội kỹ thuật và xe** không trùng,
  **nhân công theo ca**, nghiệm thu trước sự kiện, phát sinh tại hiện trường có duyệt, **đối soát thiếu /
  hỏng**, **lãi từng sự kiện**.
- Mỗi giai đoạn kết thúc bằng một bản dùng được. Quy tắc theo mã `BR-xx` ở `02-dac-ta.md`; test đặt tên
  theo mã.
- Giấy phép & miễn trừ bắt buộc: `MIEN-TRU-TRACH-NHIEM.md`, `DIEU-KHOAN-BO-SUNG.md`, `SECURITY.md`,
  ô đồng ý ở màn Thiết lập lần đầu.

## Tên

| | Giá trị |
|---|---|
| Tên hiển thị | HOLO Event |
| Tên kỹ thuật (exe, thư mục dữ liệu, registry, mutex) | `EventHoloAI` |
| Repo | GitHub `sondv18/holo_event` (thư mục máy `D:/ai_code/holo_event`) |
| Thư mục dữ liệu Windows | `%LOCALAPPDATA%\EventHoloAI\data` |
| Tiền tố biến môi trường | `EV_` (`EV_DATA_DIR`, `EV_WEB_DIR`, `EV_PORT`, `EV_MODE`, `EV_ALLOW_LAN`, `EV_PUBLIC_HOSTS`) |
| Khóa localStorage | `ev.` (`ev.lang`, `ev.theme`, `ev.accent`, `ev.menu`, `ev.nav`) |
| Gói | `@event/shared`, `@event/web`, `@event/server` |
| Cổng mặc định | 48120 (Vite dev 48121) |
| Cookie phiên | `evsid`; tệp sao lưu `.evbak`; CSDL `event.db` |

> Đã phát hành thì **không đổi tên kỹ thuật** — máy đã cài sẽ mất dữ liệu. Chỉ đổi tên hiển thị.

## Giai đoạn 0 — Dựng khung ✅
- Sao chép khung HOLO Equipment (bỏ `node_modules`, `release`, `.git`, `.devdata`), đổi tên theo bảng
  trên, 0.1.0 ở cả 4 `package.json`, cookie `evsid`.
- Migration 0001 bổ sung bảng sự kiện (chưa phát hành nên sửa thẳng).
- Favicon, biểu tượng đăng nhập / PWA, `launcher/assets/app.ico` đổi sang hình sân khấu – loa; rà chữ
  sót ngành máy móc.

**Xong khi:** typecheck, lint, test, build qua; đăng nhập được.

## Giai đoạn 1 — Thiết bị sự kiện → bản 0.1 ✅

| STT | Màn hình | Quy tắc |
|---|---|---|
| 1 | Tổng quan: việc giao lắp – thu hồi hôm nay, việc 3 ngày tới chưa phân đội / xe, sự kiện 24 giờ tới chưa nghiệm thu, sự kiện chưa lên lịch giao lắp, quá hạn thu hồi, chờ quyết toán, thiết bị khóa an toàn | BR-02, BR-30, BR-33 |
| 2 | Lịch thiết bị (hàng số lượng xếp làn) | BR-02 |
| 3 | Tạo báo giá sự kiện: tên sự kiện, địa điểm, liên hệ tại chỗ, 4 mốc giờ (giao lắp / bắt đầu / kết thúc / thu hồi xong) → thiết bị trống trong khung khóa → thêm theo gói hoặc từng dòng → khách → giao lắp → báo giá / đặt | BR-02, BR-03, BR-04, BR-29, BR-36 |
| 4 | Chi tiết đơn: xuất kho giao lắp, nghiệm thu, lịch việc (đội, xe, ca), phát sinh tại hiện trường có duyệt, kéo dài sự kiện, thu hồi từng phần (hỏng / mất), đối soát thiết bị, quyết toán | BR-08…BR-17, BR-25, BR-31…BR-34, BR-37 |
| 5 | Lịch giao lắp – thu hồi theo ngày (lọc đội / xe, Excel) | BR-30, BR-31 |
| 6 | Gói thiết bị; Đội kỹ thuật & xe | BR-30, BR-36 |
| 7 | In hợp đồng / báo giá sự kiện, biên bản xuất kho giao lắp, biên bản thu hồi đối soát | BR-09 |
| 8 | Thiết bị, loại & bảng giá, bảo dưỡng / sửa chữa, khóa an toàn (giữ từ khuôn) | BR-01, BR-18, BR-23, BR-24 |
| 9 | Báo cáo: lãi từng sự kiện, hiệu quả tài sản, doanh thu, dòng tiền, công nợ; Excel / CSV | BR-22, BR-35 |
| 10 | Cài đặt: giờ một ca, giá bán / chi phí ca, chi phí xe mỗi chuyến, phí vận chuyển, điều khoản | BR-26, BR-32 |
| 11 | Dữ liệu mẫu: kho Thủ Đức, loa line array, bàn trộn, micro, đèn, sân khấu, LED, bàn ghế, nhà bạt, máy phát; 5 gói; 2 đội, 2 xe; sự kiện đã quyết toán, đang diễn ra, sắp tới, báo giá | — |

**Xong khi:** báo giá theo gói → đặt (khóa thiết bị cả khung) → lên lịch giao lắp / vận hành / thu hồi
không trùng đội, xe → xuất kho → nghiệm thu → phát sinh có duyệt → thu hồi có thiếu / hỏng → đối soát →
quyết toán; báo cáo lãi từng sự kiện khớp. Test theo mã BR (`tests/event.test.ts`,
`tests/rental.test.ts`, `packages/shared/src/rental.test.ts`).

## Giai đoạn 2 → bản 0.2
1. Kéo thả lịch giao lắp theo đội / xe (dạng Gantt); in lệnh điều xe, danh sách xuất kho theo xe.
2. Nhân sự theo từng người (chấm công, ca thực tế), lương kỹ thuật viên ngoài theo sự kiện.
3. Thuê lại thiết bị của đối tác khi thiếu (thiết bị thuê ngoài, chi phí vào lãi sự kiện).
4. Sơ đồ bố trí / checklist lắp đặt theo gói; chữ ký nghiệm thu trên điện thoại.
5. Gửi báo giá / hợp đồng PDF qua Zalo / email; nhắc lịch tự động.
6. Ca theo chi nhánh.

## Giai đoạn 3 → bản 1.0
- Cổng khách tự xem báo giá, duyệt online; cổng thanh toán.
- Kiểm thử ở công ty sự kiện thật ≥ 1 tuần; phát hành Setup.exe, portable.zip, Docker.
