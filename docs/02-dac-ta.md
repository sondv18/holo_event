# 02 · Đặc tả nghiệp vụ và kỹ thuật — HOLO Event

Tiền lưu **số nguyên đồng**. Thời gian lưu **mili-giây UTC**; hiển thị và nhập theo múi giờ cửa hàng.
Khoảng thời gian là **nửa mở** `[bắt đầu, kết thúc)`: trả 10:00 và nhận 10:00 không trùng.
Máy chủ luôn tự tính lại tiền; giá được **chốt vào từng dòng đơn** khi tạo.

Mã quy tắc `BR-xx` dùng trong tên test (`tests/rental.test.ts`, `tests/event.test.ts`, `packages/shared/src/rental.test.ts`).

---

## 1. Dữ liệu chính
| Bảng | Nội dung |
|---|---|
| `branches` | Chi nhánh / kho (mã CN01…). `users.branch_id` null = mọi chi nhánh |
| `asset_types` | Loại thiết bị + bảng giá: nhóm (âm thanh, ánh sáng, sân khấu, bàn ghế, nhà bạt, màn hình LED, máy phát điện, khác), **cách theo dõi** `serial` (từng chiếc) hoặc `bulk` (theo số lượng), đơn vị tính, công suất / quy cách; giá giờ / ngày / tuần, cọc **mỗi đơn vị**, giờ máy miễn phí / ngày, phí giờ máy vượt, phí trễ / giờ, phí nhiên liệu mỗi 1%, giá bồi thường khi mất mỗi đơn vị; kỳ bảo dưỡng theo giờ máy và / hoặc ngày, thời gian bảo dưỡng; bắt buộc kiểm định; số tháng khấu hao; phụ kiện kèm theo |
| `assets` | Tài sản: theo serial là **một chiếc** (`serial_normalized` duy nhất, `quantity = 1`, đồng hồ giờ máy, nhiên liệu %); theo số lượng là **một kho hàng** (`quantity` = tồn, ví dụ 300 ghế Chiavari). Mã tự sinh `TB0001` / `KHO0001`. Trạng thái `ready` / `on_rent` / `maintenance` / `unsafe` (không đạt an toàn) / `retired`; nguyên giá, ngày mua; mốc bảo dưỡng gần nhất (ngày, giờ máy) |
| `asset_documents` | Kiểm định an toàn, bảo hành, bảo hiểm, đăng ký, khác; số, ngày cấp, hết hạn |
| `asset_qty_moves` | Nhập thêm / ghi giảm tồn hàng số lượng (lý do, người, chứng từ nguồn: đơn thuê khi mất, phiếu sửa khi hủy) |
| `asset_holds` | Khoảng giữ lịch: nguồn (dòng đơn thuê / phiếu bảo dưỡng), **`qty`** số đơn vị giữ, `buffer_ms` chuẩn bị, `open_ended` khi thiết bị đang ở sự kiện |
| `rentals` | Đơn sự kiện: **tên sự kiện, địa điểm, người liên hệ tại chỗ**, `start_at` = bắt đầu giao lắp (khóa thiết bị từ đây), `end_at` = hạn thu hồi xong, `event_start_at` / `event_end_at` = giờ sự kiện (tính tiền thuê), nghiệm thu (`accepted_at`, người ký), `labor_minor` nhân công; trạng thái, khách, chi nhánh, thời gian hợp đồng & thực tế, tổng tiền thuê, giảm giá (lý do, người duyệt), cọc yêu cầu, **giao nhận** (`pickup` / `site`, địa chỉ địa điểm, km, số chuyến, phí vận chuyển), `client_key` |
| `rental_lines` | Từng dòng thiết bị của đơn: tài sản, gói (`package_id`, `package_name`), số lượng, **giá chốt theo dòng** (giờ / ngày / tuần, giờ máy miễn phí, phí vượt, phí trễ, nhiên liệu, bồi thường, cọc / đơn vị), số đã trả / hỏng / mất, giờ máy & nhiên liệu đầu / cuối, `root_line_id` (chuỗi đổi máy), trạng thái `quote` / `reserved` / `out` / `returned` / `swapped` / `cancelled` |
| `rental_inspections` + `photos` | Biên bản bàn giao / nhận lại **theo dòng**: số lượng, hỏng, mất, giờ máy, nhiên liệu, phụ kiện, tình trạng, người ký, ảnh |
| `rental_charges` | Phụ phí (gắn dòng nếu có): trễ, vượt giờ máy, nhiên liệu, hư hỏng, bồi thường mất, vệ sinh, vận chuyển phát sinh, sự cố, khác, điều chỉnh; hủy có lý do |
| `rental_payments` | Phiếu thu / chi: thu cọc, hoàn cọc, thu tiền, hoàn tiền, cấn trừ cọc, ghi công nợ |
| `rental_collaterals` | Giấy tờ giữ: CCCD, hộ chiếu, giấy phép kinh doanh, thư bảo lãnh, khác |
| `rental_events` | Nhật ký đơn: ai, lúc nào, làm gì, lý do |
| `maintenance_orders` | Phiếu bảo dưỡng định kỳ / sửa chữa / kiểm định / bảo trì tại sự kiện / khác: số lượng (hàng số lượng), tự động hay lập tay, đơn thuê liên quan, tiền công, phụ tùng (`parts_json`), tổng chi phí, giờ máy lúc xong, số hủy không sửa được |
| `equipment_packages` + `equipment_package_items` | Gói thiết bị (âm thanh hội nghị, tiệc cưới 200 khách…): loại thiết bị × số lượng, giá tham khảo |
| `crews`, `vehicles` | Đội kỹ thuật (đội trưởng, số người), xe (biển số chuẩn hóa không trùng, tải trọng) |
| `event_jobs` | Lịch việc của đơn: `setup` giao lắp / `operate` vận hành / `teardown` tháo dỡ thu hồi; giờ, đội, xe, số người, số ca, đơn giá ca & chi phí ca chốt, tiền nhân công, chi phí nhân công / xe; trạng thái `planned` / `done` / `cancelled` |
| `customers` (+ sổ công nợ) | Cá nhân / doanh nghiệp: CCCD, mã số thuế, địa chỉ, danh sách hạn chế, hạn mức nợ |
| `shifts` | Ca tiền mặt (một ca mở cho cả cửa hàng ở bản 0.1) |
| `audit_logs`, `idempotency_keys` | Nhật ký hệ thống, khóa chống gửi trùng |

## 2. Trạng thái
Đơn: `quote` báo giá → `reserved` đã đặt → `active` đang thuê → `returned` đã nhận lại (hết dòng ở sự
kiện) → `closed` đã quyết toán. `cancelled` từ báo giá hoặc đã đặt. Đơn `closed` có điều chỉnh mở lại
`returned` (BR-17). "Quá hạn thu hồi" = `active` và quá hạn thu hồi xong. Hiển thị: `active` = Đang diễn ra, `returned` = Đã thu hồi.

Tài sản serial: `ready` ⇄ `on_rent` (bàn giao / nhận lại), ⇄ `maintenance` (bắt đầu / hoàn tất phiếu),
⇄ `unsafe` (khóa / mở khóa an toàn), → `retired` (ngừng khai thác, mất). Hàng số lượng luôn `ready`
(trừ khi khóa an toàn / ngừng), phần đang thuê / đang sửa tính từ lịch giữ.

## 3. Quy tắc nghiệp vụ

| Mã | Quy tắc |
|---|---|
| **BR-01** | **Serial hoặc số lượng.** Loại `serial`: mỗi chiếc một tài sản, serial chuẩn hóa (bỏ khoảng trắng / gạch / chấm, in hoa) **không trùng** trong cửa hàng, thuê số lượng 1. Loại `bulk`: một tài sản = một kho hàng có `quantity`; thuê nhiều đơn vị một dòng. Loại đã có tài sản không đổi được cách theo dõi. |
| **BR-02** | **Chống trùng theo số lượng.** Tổng `qty` các lịch giữ cùng lúc (cả thời gian chuẩn bị, cả thiết bị đang ở sự kiện quá hạn) ≤ `quantity` của tài sản (serial = 1). Kiểm tra và ghi giữ lịch **trong cùng một giao dịch ghi** (`BEGIN IMMEDIATE`) nên hai người đặt cùng lúc phần cuối cùng chỉ một người được; đơn nhiều dòng thiếu một dòng thì từ chối cả đơn. |
| **BR-03** | **Báo giá không giữ lịch.** Xác nhận báo giá mới giữ lịch và kiểm tra trùng tại thời điểm xác nhận. |
| **BR-04** | **Giá thuê** mỗi dòng = số lượng × giá theo thời lượng (tuần → ngày → giờ; làm tròn lên theo giờ, tối thiểu 1 giờ; giờ lẻ không vượt 1 ngày, ngày lẻ không vượt 1 tuần; không có giá giờ thì tính tròn ngày). Bảng giá **chốt vào từng dòng**; bàn giao sớm / sửa giờ / gia hạn tính lại theo giá chốt. |
| **BR-05** | **Giờ máy vượt** (thiết bị serial) = giờ máy đã chạy (cộng dồn các máy trong chuỗi đổi máy) − giờ miễn phí / ngày × số ngày tính tiền. Không đặt giờ / ngày = không giới hạn. |
| **BR-06** | **Phí trễ** tính theo từng lần trả: trong ân hạn (mặc định 60 phút) không tính; quá ân hạn tính toàn bộ thời gian trễ theo giá giờ trễ (hoặc giá giờ), trần theo giá ngày, **nhân số đơn vị trả trễ**. |
| **BR-07** | **Phí nhiên liệu** = (% lúc giao − % lúc nhận) × phí mỗi 1% (thiết bị serial). |
| **BR-08** | **Điều kiện bàn giao.** Chặn hẳn: thiết bị ngừng khai thác / không đạt an toàn, máy serial đang ở đơn khác hoặc đang sửa, tồn không đủ. Cần quyền `rentals.waive` hoặc PIN: kiểm định bắt buộc thiếu / hết hạn trước giờ trả, có phiếu bảo dưỡng / sửa chưa xong, chưa đủ cọc, khách hạn chế, khách thiếu CCCD và mã số thuế. Luôn phải tích đã kiểm tra giấy tờ người nhận. |
| **BR-09** | **Biên bản** bàn giao / nhận lại từng dòng: số lượng, giờ máy, nhiên liệu, phụ kiện, tình trạng, người ký, ảnh (≤ 8). Giờ máy lúc giao ≥ giờ máy hiện tại; lúc nhận ≥ lúc giao. Tài sản cập nhật giờ máy, nhiên liệu theo biên bản. |
| **BR-10** | **Gia hạn / đổi hạn** (đơn đã đặt hoặc đang thuê) chỉ khi lịch sau còn đủ số lượng; chênh tiền mỗi dòng = số còn thuê × (giá kỳ mới − giá kỳ cũ) theo giá chốt. Gia hạn qua kỳ bảo dưỡng định kỳ cần duyệt (BR-23). |
| **BR-11** | **Đổi thiết bị** (serial, đang thuê): biên bản nhận máy cũ + giao máy mới; dòng cũ `swapped`, dòng mới cùng `root_line_id`, giá giữ theo dòng gốc; máy mới phải sẵn sàng và trống tới hết hạn; máy cũ cần sửa thì tự lập phiếu sửa (khóa lịch). |
| **BR-12** | **Trả từng phần**: mỗi lần nhận lại ghi số trả (gồm hỏng) và số mất của từng dòng; phần đã trả / mất giải phóng lịch từ lúc trả (+ chuẩn bị); hết dòng ở sự kiện thì đơn `returned`. Tiền thuê giữ theo hợp đồng. |
| **BR-13** | **Quyết toán**: tổng = tiền thuê + vận chuyển + phụ phí − giảm giá. Cấn trừ cọc vào phần còn thiếu, hoàn cọc dư; thiếu thì thu thêm hoặc **ghi công nợ** (`debt.sell`); thừa thì hoàn. Sau quyết toán còn phải thu = 0 và cọc đang giữ = 0. |
| **BR-14** | **Giấy tờ giữ** phải trả hết trước khi quyết toán; chỉ trả khi thiết bị đã về hết. |
| **BR-15** | **Chống gửi trùng**: tạo đơn (`client_key`), bàn giao, nhận lại, thu chi, quyết toán (khóa idempotency). |
| **BR-16** | **Lý do & hạn mức**: sửa đơn đã đặt, hủy đơn, hủy phụ phí, điều chỉnh, khóa / mở khóa an toàn, ghi giảm tồn đều bắt buộc lý do. Giảm giá luôn cần lý do; vượt hạn mức theo vai trò cần PIN. Mọi thao tác ghi người + thời điểm. |
| **BR-17** | Đơn **đã quyết toán không sửa trực tiếp**: chỉ thêm chứng từ điều chỉnh (`rentals.adjust`, có lý do); đơn mở lại `returned` để thu / hoàn chênh rồi quyết toán lại. |
| **BR-18** | **Bảo dưỡng / sửa khóa lịch**: phiếu giữ lịch đúng số lượng (hàng số lượng chỉ khóa số đem sửa, phần còn lại vẫn cho thuê); bắt đầu → máy serial `maintenance`; hoàn tất ghi tiền công, phụ tùng, giờ máy, số hủy (ghi giảm tồn), trả máy về `ready`. |
| **BR-19** | **Chi nhánh**: người dùng gắn chi nhánh chỉ thấy và thao tác thiết bị, đơn, lịch, báo cáo của chi nhánh đó; một đơn chỉ gồm thiết bị cùng chi nhánh. |
| **BR-20** | **Đối soát ca**: tiền mặt dự kiến = đầu ca + thu cọc TM + thu tiền TM + thu nợ TM − hoàn cọc TM − hoàn tiền TM. Thu chi tiền phải có ca mở. |
| **BR-21** | Tiền số nguyên đồng; thời gian ms UTC; nhập / hiển thị theo múi giờ cửa hàng. |
| **BR-22** | **Báo cáo từng tài sản**: công suất = đơn vị·giờ ở sự kiện trong kỳ / (số lượng × giờ của kỳ); doanh thu ghi nhận khi đơn nhận lại đủ, chia cho máy trong chuỗi đổi máy theo thời lượng; lợi nhuận = doanh thu − chi phí bảo dưỡng − khấu hao trong kỳ. |
| **BR-23** | **Bảo dưỡng định kỳ** theo giờ máy và / hoặc ngày (cái nào đến trước). Đến hạn (còn ≤ 0 giờ hoặc qua ngày) mà máy đang ở kho → hệ thống **tự lập phiếu `periodic`** và khóa lịch (đè lên đơn đặt sau, đơn bị ảnh hưởng hiện ở Tổng quan); máy đang ở sự kiện thì lập khi nhận về. Chạy lúc khởi động, mỗi 15 phút, khi mở Tổng quan và sau nhận lại / đổi máy. Đặt / gia hạn máy qua ngày đến hạn cần `rentals.waive` hoặc PIN. Hoàn tất phiếu định kỳ đặt lại mốc giờ máy + ngày. Hủy phiếu định kỳ tự động cần `rentals.waive`. |
| **BR-24** | **Khóa không đạt an toàn**: kỹ thuật (`maintenance.write`) khóa máy ở kho với lý do → `unsafe`: không đặt, không bàn giao, đơn sắp giao hiện cảnh báo. Mở khóa cần lý do đã khắc phục. Máy đang ở sự kiện phải nhận về (đánh dấu cần sửa) trước. |
| **BR-25** | **Hỏng / mất khi nhận lại**: mất → phụ phí bồi thường = số mất × giá bồi thường chốt; hàng số lượng ghi giảm tồn (chứng từ: đơn thuê), máy serial chuyển `retired`. Hỏng → tự lập phiếu sửa giữ đúng số hỏng; phí hư hỏng nhập tay. |
| **BR-26** | **Phí vận chuyển** giao lắp tại địa điểm = số chuyến × (phí mỗi chuyến + km × phí mỗi km), theo Cài đặt (mặc định 300.000 đ / chuyến + 15.000 đ / km, 2 chuyến); tự tính lại khi sửa đơn. |
| **BR-27** | **Khấu hao đường thẳng**: nguyên giá / số tháng sử dụng mỗi tháng (tháng = 30 ngày), tính theo ngày trong kỳ, từ ngày mua tới hết thời gian sử dụng; giá trị còn lại = nguyên giá − khấu hao lũy kế. |
| **BR-28** | **Bảo trì tại sự kiện / sự cố**: ghi nhật ký đơn; phí thu khách (nếu có) thành phụ phí; chi phí cửa hàng thành phiếu `onsite` hoàn tất (không khóa lịch) tính vào chi phí bảo dưỡng của tài sản. |

| **BR-29** | **Khung thời gian sự kiện**: bắt đầu giao lắp ≤ sự kiện bắt đầu < sự kiện kết thúc ≤ hạn thu hồi xong. Thiết bị bị **giữ lịch suốt khung giao lắp → thu hồi** (BR-02 áp cho cả khung); tiền thuê tính theo **giờ sự kiện**. Kéo dài sự kiện (BR-10) dời hạn thu hồi cùng độ lệch, kiểm tra lịch sau. |
| **BR-30** | **Đội / xe không trùng việc**: một đội hoặc một xe không nhận hai việc `planned` giao nhau (nửa mở); đội / xe ngừng dùng không được phân. Lỗi `JOB_CONFLICT`. |
| **BR-31** | **Lịch giao lắp – vận hành – thu hồi** nằm trong khung khóa của đơn; sửa giờ đơn làm việc nằm ngoài khung bị từ chối (`JOB_OUTSIDE`). Kỹ thuật (`jobs.complete`) đánh dấu xong; còn việc `planned` thì không quyết toán (`JOBS_OPEN`); hủy đơn hủy luôn các việc. |
| **BR-32** | **Nhân công theo ca** = ⌈thời lượng việc / số giờ một ca⌉ × số người × đơn giá ca (Cài đặt, mặc định 8 giờ, 500.000 đ bán, 350.000 đ chi phí); việc không tính khách thì 0. Sửa việc đã tính tiền cần lý do. Tổng nhân công cộng vào tiền đơn. |
| **BR-33** | **Nghiệm thu** trước sự kiện: đơn đang diễn ra, mọi dòng đã xuất kho; ghi người ký phía khách, ghi chú, đánh dấu nghiệm thu muộn nếu sau giờ bắt đầu. Tổng quan cảnh báo sự kiện trong 24 giờ chưa nghiệm thu. |
| **BR-34** | **Đối soát sau thu hồi**: theo từng loại thiết bị, xuất kho = về tốt + hỏng + mất + còn ở sự kiện; thiếu / hỏng sinh bồi thường và phiếu sửa như BR-25. |
| **BR-35** | **Lãi từng sự kiện** = (tiền thuê − giảm giá + vận chuyển + nhân công + phụ phí) − (chi phí nhân công + chi phí xe theo chuyến + chi phí sửa chữa của đơn); báo cáo theo kỳ, xuất Excel. |
| **BR-36** | **Báo giá theo gói**: chọn gói và số bộ, hệ thống lấy thiết bị còn trống trong khung khóa (hàng số lượng lấy kho còn nhiều trước, serial lấy từng chiếc), báo thiếu nếu không đủ. |
| **BR-37** | **Phát sinh tại hiện trường** (`onsite_extra`): bắt buộc người yêu cầu / lý do và quyền `rentals.waive` hoặc PIN quản lý (428). |

## 4. Vai trò & quyền
| Quyền | Chủ | Quản lý | Nhân viên kinh doanh | Kỹ thuật sự kiện |
|---|---|---|---|---|
| Xem thiết bị, lịch, đơn | ✓ | ✓ | ✓ | ✓ |
| Sửa thiết bị, loại, bảng giá, giấy tờ, nhập / ghi giảm tồn | ✓ | ✓ | | |
| Tạo / sửa đơn, gia hạn | ✓ | ✓ | ✓ | |
| Bàn giao / nhận lại / đổi máy | ✓ | ✓ | ✓ | nhận lại |
| Thu / hoàn tiền | ✓ | ✓ | ✓ | |
| Giảm giá vượt hạn mức, hủy đơn đã đặt, giao khi thiếu điều kiện, thuê qua kỳ bảo dưỡng, điều chỉnh sau quyết toán | ✓ | ✓ | PIN | |
| Ghi công nợ | ✓ | ✓ | | |
| Gói thiết bị | ✓ | ✓ | xem | xem |
| Đội, xe, lên / sửa lịch giao lắp – thu hồi (`jobs.write`) | ✓ | ✓ | ✓ | xem |
| Đánh dấu việc xong (`jobs.complete`) | ✓ | ✓ | | ✓ |
| Duyệt phát sinh tại hiện trường | ✓ | ✓ | PIN | |
| Bảo dưỡng, sửa chữa, khóa / mở khóa an toàn | ✓ | ✓ | xem | ✓ |
| Báo cáo, xem mọi ca | ✓ | ✓ | | |
| Người dùng, cài đặt, chi nhánh, khôi phục | ✓ | | | |

Hạn mức giảm giá mặc định: nhân viên 5% tiền thuê; kỹ thuật 0; quản lý, chủ không giới hạn (Cài đặt).

## 5. Màn hình (bản 0.1)
Tổng quan (việc hôm nay, việc chưa phân đội / xe, chưa nghiệm thu, chưa lên lịch giao lắp) · Lịch thiết bị · Lịch giao lắp – thu hồi · Đơn sự kiện · Tạo báo giá sự kiện (khung giờ, gói, nhiều dòng, giao lắp tại địa điểm) · Gói thiết bị · Đội kỹ thuật & xe · Chi
tiết đơn (xuất kho giao lắp, nghiệm thu, lịch việc, đối soát thiết bị, thu hồi, nhận lại từng phần, gia hạn, đổi máy, bảo trì tại chỗ / sự cố, phụ phí, thu chi,
giấy tờ giữ, quyết toán, in) · Thiết bị & kiểm định · Loại thiết bị & bảng giá · Bảo dưỡng & sửa chữa ·
Khách hàng & công nợ · Ca làm việc · Báo cáo · Chi nhánh · Người dùng · Cài đặt · Sao lưu · Giới thiệu.
In A4: hợp đồng / báo giá sự kiện, biên bản xuất kho giao lắp, biên bản thu hồi đối soát; phiếu kết ca, phiếu thu nợ.

## 6. API chính (`/api/v1`)
`/branches`, `/asset-types`, `/assets` (+ `/state`, `/quantity`, `/documents`),
`/availability?startAt&endAt[&category&branchId&q]`, `/calendar?startAt&endAt`, `/rentals` (+ `/confirm`,
`/cancel`, `/handover-checks`, `/handover`, `/extend`, `/swap`, `/incidents`, `/return`, `/charges`,
`/charges/:id/void`, `/collaterals`, `/payments`, `/settle`, `/vietqr`, `/accept`), `/packages` (+ `/:id/expand`),
`/crews`, `/vehicles`, `/jobs` (+ `/:id/complete`, `/:id/cancel`, `format=xlsx`), `/maintenance` (+ `/start`,
`/complete`, `/cancel`), `/photos/:id`, `/customers`, `/shifts`,
`/reports/dashboard|summary|events|assets|revenue|debts` (`format=xlsx|csv`). Lỗi dạng `{code, message,
details}`; 428 `APPROVAL_REQUIRED` ⇒ client hỏi PIN rồi gửi lại kèm `X-Approval-Token`.
