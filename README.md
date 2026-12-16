# HOLO Event

Phần mềm quản lý công ty **cho thuê thiết bị sự kiện** (âm thanh, ánh sáng, sân khấu, màn hình LED, bàn ghế, nhà bạt, máy phát điện), dùng theo một trong hai cách:

- **Cài trên một máy Windows** tại kho: không cần Internet, dữ liệu nằm trên máy của bạn.
- **Cài lên máy chủ (VPS)**: chủ, kinh doanh, kỹ thuật vào bằng trình duyệt từ bất cứ đâu, kể cả điện thoại tại địa điểm sự kiện.

Phần mềm tự do, giấy phép **GPL-3.0-or-later**, dùng miễn phí, phi thương mại.

## Tính năng chính (bản 0.1)

- **Đơn gắn một sự kiện**: tên, địa điểm, người liên hệ tại chỗ, 4 mốc giờ (giao lắp, bắt đầu, kết thúc, thu hồi xong); thiết bị **khóa cả khung giao lắp → thu hồi**, tiền thuê tính theo giờ sự kiện.
- **Báo giá theo gói** (âm thanh hội nghị, tiệc cưới, sân khấu…): tự lấy thiết bị còn trống, báo thiếu. Thiết bị theo serial hoặc theo số lượng; chống trùng theo số lượng ngay khi lưu.
- **Lịch giao lắp – vận hành – thu hồi** với **đội kỹ thuật và xe**, không trùng giờ; **nhân công theo ca**; xuất Excel.
- **Xuất kho, giao lắp, nghiệm thu** trước sự kiện; **phát sinh tại hiện trường** có quản lý duyệt; kéo dài sự kiện.
- **Thu hồi từng phần**, ghi hỏng / mất, **đối soát thiết bị** (xuất = về tốt + hỏng + mất + còn ở sự kiện); hỏng tự lập phiếu sửa.
- **Quyết toán** dịch vụ, vận chuyển, nhân công, bồi thường; cọc, công nợ, điều chỉnh bằng chứng từ.
- **Báo cáo lãi từng sự kiện**, hiệu quả tài sản, doanh thu, dòng tiền, công nợ; Excel / CSV.
- **In A4**: hợp đồng / báo giá sự kiện, biên bản xuất kho giao lắp, biên bản thu hồi đối soát.
- Bảo dưỡng, sửa chữa, khóa thiết bị không đạt an toàn; nhiều **chi nhánh / kho**; vai trò Chủ / Quản lý / Nhân viên kinh doanh / Kỹ thuật sự kiện; PIN duyệt; nhật ký ai làm gì, lúc nào, lý do.
- Ca làm việc và đối soát tiền mặt; sao lưu tự động, ra USB, mã hóa tùy chọn. Tiếng Việt / English, sáng / tối.

## Cài đặt (người dùng)

Tải tại [trang Releases](https://github.com/sondv18/holo_event/releases): `EventHoloAI-<phiên bản>-Setup.exe` (cài cho người dùng hiện tại, không cần quyền Administrator) hoặc bản `portable.zip` (giải nén và chạy `EventHoloAI.exe`). Yêu cầu Windows 10/11 64-bit có Microsoft Edge. Xem [hướng dẫn nhanh](docs/user-guide/HUONG-DAN-NHANH.txt).

## Cài lên máy chủ (VPS)

Một lệnh trên VPS Ubuntu/Debian (Docker + HTTPS tự động):

```bash
curl -fsSL https://raw.githubusercontent.com/sondv18/holo_event/main/deploy/install.sh -o install.sh
sudo bash install.sh
```

Chi tiết: [Cài HOLO Event lên máy chủ](docs/user-guide/cai-dat-may-chu-vps.md). Image: `ghcr.io/sondv18/holo_event`.

## Phát triển

Mã nguồn: https://github.com/sondv18/holo_event


Yêu cầu: Node.js ≥ 26 (dùng `node:sqlite`), pnpm 10, Windows để build launcher.

```powershell
pnpm install
pnpm test            # kiểm thử (vitest), đặt tên theo mã quy tắc BR-xx
pnpm typecheck
pnpm build           # build web (Vite) + bundle server (esbuild)
pnpm package         # đóng gói release/ (launcher C#, runtime Node, portable zip, Setup.exe nếu có NSIS)
```

Chạy thử khi phát triển: `pnpm --filter @event/server dev` (cổng 48120, dữ liệu theo `EV_DATA_DIR`) và `pnpm --filter @event/web dev` (Vite proxy `/api`).

Cấu trúc:

| Thư mục | Nội dung |
|---|---|
| `apps/server` | Fastify + node:sqlite, nghiệp vụ trong `src/application`, HTTP trong `src/http` |
| `apps/web` | React + Vite + Tailwind; lịch thiết bị `src/pages/Calendar.tsx`, đơn sự kiện `src/pages/Rental*.tsx`, lịch giao lắp `src/pages/Jobs.tsx` |
| `packages/shared` | Tiền tệ số nguyên, tính giá thuê, VietQR, phân quyền, i18n, schema zod dùng chung |
| `launcher` | Launcher C# .NET Framework 4.8 (khay hệ thống, chạy server ẩn, mở Edge `--app`) |
| `installer` | Script NSIS |
| `docs` | Mô tả sản phẩm, đặc tả (BR-xx), kế hoạch, kiến trúc, ADR, hướng dẫn |

## Giấy phép

Copyright © HOLO Event contributors. Phát hành theo [GNU GPL v3 hoặc mới hơn](LICENSE). Phần mềm cung cấp "nguyên trạng", không bảo hành. Các thành phần bên thứ ba giữ giấy phép riêng (xem `THIRD_PARTY_LICENSES.txt` trong bản phát hành).

## Miễn trừ trách nhiệm, điều khoản bổ sung, bảo mật

HOLO Event được cung cấp **nguyên trạng, không có bảo hành**. Tác giả chỉ chịu trách nhiệm về bản phát hành chính thức tại kho mã này; **bản do người khác sửa đổi, đóng gói lại hoặc tải từ nguồn khác thuộc trách nhiệm của người sửa đổi, phân phối**, kể cả lỗi bảo mật do họ gây ra.

- [MIEN-TRU-TRACH-NHIEM.md](MIEN-TRU-TRACH-NHIEM.md): miễn trừ trách nhiệm (tiếng Việt, có tóm tắt tiếng Anh).
- [DIEU-KHOAN-BO-SUNG.md](DIEU-KHOAN-BO-SUNG.md): điều khoản bổ sung theo Điều 7 GPL-3 (bản sửa đổi phải ghi rõ, không dùng tên và thương hiệu HOLO, bồi hoàn).
- [SECURITY.md](SECURITY.md): cơ chế bảo mật và cách báo lỗ hổng (báo riêng, không mở issue công khai).

The additional terms under GPLv3 section 7 in `DIEU-KHOAN-BO-SUNG.md` apply to this program and all modified versions.
