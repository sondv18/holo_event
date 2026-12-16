# 01 · Mô tả sản phẩm — HOLO Event

**HOLO Event** — phần mềm quản lý công ty **cho thuê thiết bị sự kiện** (âm thanh, ánh sáng, sân khấu,
màn hình LED, bàn ghế, nhà bạt, máy phát điện): nhận yêu cầu địa điểm / ngày giờ, lập **báo giá theo gói**,
kiểm tra tồn theo thời gian, **giữ thiết bị và nhân sự**; hợp đồng, cọc, danh sách xuất kho, **phân đội
kỹ thuật và xe**, **giao lắp**, **nghiệm thu** trước sự kiện; ghi **phát sinh tại hiện trường** có duyệt,
tháo dỡ, **thu hồi**, **kiểm đếm thiếu / hỏng**, vệ sinh / bảo trì; **quyết toán** dịch vụ, vận chuyển,
nhân công, bồi thường; **báo cáo lãi từng sự kiện**, lịch xung đột và công nợ.

Thuộc bộ sản phẩm HOLO (dựng từ khuôn HOLO Equipment → HOLO CarRental → HOLO POS): chạy **offline trên
một máy Windows** hoặc **trên VPS** (nhiều máy / điện thoại qua mạng), giao diện Việt / Anh, sáng / tối,
mã nguồn mở GPL-3.0-or-later.

## Lõi dùng chung và phần riêng của ngành sự kiện
| Khái niệm | Ở HOLO Event |
|---|---|
| Tài sản theo serial (`quantity = 1`) | Loa line array, bàn trộn, máy phát — từng chiếc có serial |
| Tài sản theo số lượng | 40 bộ micro, 120 tấm sân khấu, 300 ghế Chiavari, 6 bộ nhà bạt |
| Giữ lịch chống trùng theo số lượng | **Khóa cả khung giao lắp → thu hồi**, không chỉ giờ sự kiện |
| Đơn nhiều dòng | Một đơn = **một sự kiện** (tên, địa điểm, người liên hệ tại chỗ) |
| Gói thiết bị | Gói âm thanh hội nghị, tiệc cưới 200 khách, sân khấu 8×4 m… tự lấy thiết bị trống |
| Lịch việc | **Giao lắp – vận hành – thu hồi**, đội kỹ thuật + xe, không trùng giờ |
| Nhân công | Theo ca: ⌈giờ việc / giờ một ca⌉ × số người × đơn giá ca |
| Biên bản theo dòng | Xuất kho giao lắp, thu hồi; đối soát xuất = về tốt + hỏng + mất + còn ở sự kiện |
| Bảo dưỡng, khóa an toàn | Vệ sinh, sửa sau sự kiện; khóa thiết bị điện không đạt |

## Quy trình một sự kiện
1. **Báo giá**: nhập tên sự kiện, địa điểm, 4 mốc giờ (bắt đầu giao lắp, sự kiện bắt đầu, kết thúc, thu
   hồi xong); thêm theo gói hoặc từng thiết bị còn trống trong khung khóa; phí vận chuyển theo km, chuyến.
2. **Đặt sự kiện**: giữ thiết bị cả khung; thu cọc, in hợp đồng.
3. **Lên lịch việc**: giao lắp, vận hành, tháo dỡ thu hồi — phân đội, xe, số người; nhân công tính theo ca.
4. **Xuất kho, giao lắp** (biên bản từng dòng) → **nghiệm thu** với khách trước giờ sự kiện.
5. Trong sự kiện: **phát sinh tại hiện trường** (cần quản lý duyệt), **kéo dài sự kiện**, sự cố.
6. **Thu hồi** (được từng phần): ghi số hỏng / mất; **đối soát thiết bị**; hỏng tự lập phiếu sửa.
7. **Quyết toán**: tiền thuê + vận chuyển + nhân công + phát sinh + bồi thường − giảm giá, cấn cọc,
   công nợ. Sau khi đóng chỉ điều chỉnh bằng chứng từ liên kết.

## Kiểm soát chung
- Phân quyền theo **vai trò** (chủ, quản lý, nhân viên kinh doanh, kỹ thuật sự kiện) và **chi nhánh / kho**.
- Sửa / hủy / giảm giá / điều chỉnh / phát sinh / khóa an toàn ghi **ai, lúc nào, lý do**.
- Chống bấm trùng (idempotency) cho tạo đơn, lịch việc, xuất kho, thu hồi, thu chi, quyết toán.
- Tìm kiếm, lọc, **xuất Excel / CSV** (đơn sự kiện, lịch giao lắp, báo cáo); **sao lưu**; **đối soát cuối ca**.

## Phạm vi theo giai đoạn
- **0.1 (bản này):** như trên.
- **0.2:** kéo thả lịch đội / xe, lệnh điều xe, chấm công kỹ thuật viên, thuê lại thiết bị đối tác,
  checklist lắp đặt, chữ ký nghiệm thu trên điện thoại, gửi báo giá qua Zalo / email.
- **1.0:** cổng khách duyệt báo giá online, thanh toán online; phát hành bộ cài / Docker.

Chi tiết đặc tả ở [02-dac-ta.md](02-dac-ta.md); kế hoạch & màn hình ở [03-ke-hoach.md](03-ke-hoach.md).
