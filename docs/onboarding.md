# Hướng dẫn trong ứng dụng (Product Tour / Onboarding)

Module `apps/web/src/onboarding/` chỉ khách từng bước ngay trên màn hình: tour Chào mừng, checklist người mới,
tour theo từng màn, trang **Hướng dẫn** để xem lại, khung **Có gì mới** theo số phiên bản. Bản mẫu viết cho HOLO POS
(`D:/ai_code/pos_local`, commit `aa83a5c` + `f1f3640`); HOLO Event chép nguyên lõi, chỉ viết lại nội dung tour,
dữ kiện checklist và chỗ nối (`adapter.ts`).

## Nguyên tắc

- **Không đụng luồng nghiệp vụ**: không sửa server, API, service, DB. Trong giao diện chỉ thêm thuộc tính
  `data-tour="..."` (hoặc `<Card tour="...">`) vào JSX, bọc `OnboardingProvider` một lần ở `App.tsx`, thêm mục menu
  **Hướng dẫn**, nút ❓, thẻ bật/tắt trong Cài đặt và checklist ở Tổng quan.
- **Lỗi không lan ra app**: mọi thành phần của module nằm trong ranh giới lỗi riêng (`Boundary.tsx`),
  bộ chạy tour bọc `try/catch`. Không tìm thấy phần tử của một bước (sau khi chờ tối đa 5 giây, bước có
  điều kiện 1,2 giây) thì bỏ qua bước đó; lỗi khác thì dừng tour. App vẫn chạy bình thường.
- **Chạy offline**: Driver.js (MIT) cài qua npm, đóng gói cùng app, không dùng CDN.
- **Lưu trên máy**: trạng thái (đã xem, sự kiện, checklist thu gọn/ẩn, công tắc, phiên bản đã thấy) lưu
  `localStorage`, khóa `holo.onb.v1:event:<storeId>:<userId>`. Không lưu gì trên server.
- **Lọc theo vai trò**: tour khai báo `perms` giống quyền của menu (`packages/shared/src/permissions.ts`). Nhân viên
  kinh doanh, kỹ thuật sự kiện chỉ thấy tour màn mình được dùng (bảng bên dưới). Checklist chỉ hiện cho người có
  `settings.manage` (chủ cửa hàng). Màn Thiết lập lần đầu và Đăng nhập nằm ngoài Provider nên không bao giờ có tour.
- **Tắt được**: Cài đặt có thẻ bật/tắt (cả với tài khoản không có quyền cài đặt), lưu theo tài khoản trên máy đó.
  Tắt hẳn khi build: `VITE_HOLO_ONBOARDING=off pnpm build` (trang Hướng dẫn vẫn còn phần chữ).

## Thành phần

| File | Vai trò |
| --- | --- |
| `adapter.ts` | **Chỗ nối duy nhất với app**: mã app (`event`), tên, số phiên bản (`__APP_VERSION__` trong `vite.config.ts`), tài khoản đang đăng nhập (`useAccount`: `me.user.id`, `me.store.id`, `me.user.role`, `me.permissions`), gọi API (`apiGet`), ngôn ngữ, màn không hiện gì (`/print/`), màn có nút ❓ đặt sẵn (Event: không có), đường dẫn trang Hướng dẫn, văn bản hướng dẫn nhanh (`docs/user-guide/HUONG-DAN-NHANH.txt`). |
| `tours/index.ts` | **Nội dung**: danh sách tour (`TOURS`), hành trình (`JOURNEYS`), checklist (`CHECKLIST`), quyền thấy checklist. Chỉ là dữ liệu. |
| `facts.ts` | Dữ kiện cho checklist, đọc từ API GET có sẵn. |
| `i18n.en.ts`, `i18n.ts` | Bản dịch tiếng Anh của module (khóa = câu tiếng Việt gốc, như i18n của app); thiếu thì dùng từ điển chung, cuối cùng giữ tiếng Việt. |
| `types.ts`, `storage.ts`, `registry.ts`, `version.ts`, `dom.ts`, `engine.ts` | Lõi chép nguyên từ HOLO POS: kiểu, localStorage, lọc vai trò và logic hành trình, Có gì mới, tìm phần tử đang hiện, bộ chạy trên Driver.js. |
| `Provider.tsx` | Tự hiện hành trình đầy đủ / Có gì mới, lưu chỗ dừng, theo dõi đổi màn cho checklist (`visit:/reports`, `print:rental`), nút ❓ nổi. |
| `components.tsx` | Nút ❓, checklist, thẻ bật/tắt trong Cài đặt, trang Hướng dẫn. |
| `Boundary.tsx`, `context.ts`, `index.ts`, `onboarding.css` | Ranh giới lỗi, context, API công khai, giao diện popover theo màu chủ đạo (`--accent-600`, dự phòng `--accent-raw-600`) + chế độ tối. |
| `onboarding.test.ts` | Unit test + kiểm tra tĩnh mọi `data-tour` / `tour=` của tour có trong mã nguồn. |
| `scripts/tour-e2e.ts` | Playwright: kiểm tra selector trên màn hình thật (máy tính + điện thoại), chạy hết từng tour, mở một đơn sự kiện thật, chạy hành trình từ đầu / từ màn giữa / tiếp tục từ chỗ dừng, chụp ảnh. |

## Hoạt động

- **Hành trình liền mạch** (`journey-full` "Hướng dẫn đầy đủ"): chuỗi tour theo thứ tự nghiệp vụ cho thuê thiết bị
  sự kiện — cài đặt → bảng giá, thiết bị, gói, đội & xe → khách → lịch → mở ca, báo giá & cọc → giao lắp → thực
  hiện, thu hồi, thanh toán → báo cáo. Mỗi tour là một "màn"; tour vẫn chạy lẻ được. Thứ tự màn theo vai trò:

  | Vai trò | Các màn của hành trình |
  | --- | --- |
  | Chủ cửa hàng (tự hiện lần đầu) | Tổng quan → Cài đặt → Bảng giá → Thiết bị → Gói thiết bị → Đội & xe → Khách hàng → Lịch thiết bị → Ca làm việc → Báo giá → Giao lắp → Đơn sự kiện → Báo cáo |
  | Quản lý | Tổng quan → Bảng giá → Thiết bị → Gói thiết bị → Đội & xe → Khách hàng → Lịch thiết bị → Ca làm việc → Báo giá → Giao lắp → Đơn sự kiện → Báo cáo |
  | Nhân viên kinh doanh | Tổng quan → Thiết bị → Gói thiết bị → Đội & xe → Khách hàng → Lịch thiết bị → Ca làm việc → Báo giá → Giao lắp → Đơn sự kiện |
  | Kỹ thuật sự kiện | Tổng quan → Thiết bị → Gói thiết bị → Đội & xe → Lịch thiết bị → Giao lắp → Đơn sự kiện |

  - Bước cuối của mỗi màn có nút **"Tiếp: <màn kế> →"**; **"Trước"** ở bước đầu màn quay về bước cuối màn trước;
    **"Bỏ qua"** hoặc ✕ dừng cả hành trình. Bộ đếm **"Màn 3/13 · Bước 2/3"**; bước bị bỏ không tính.
  - Màn tài khoản không có quyền bị bỏ khỏi chuỗi. Màn lỗi hoặc thiếu hết phần tử được bỏ qua, hành trình đi tiếp.
  - Màn **Đơn sự kiện** chạy trong một đơn cụ thể: bước 2 chỉ vào danh sách đơn, người dùng bấm một dòng thì
    hướng dẫn tự đi tiếp khi khung Sự kiện của đơn đã vẽ xong (`advanceWhen: { appear: 'rental-event' }`, bước kế
    chính là khung đó — luôn có ở mọi đơn), rồi chỉ các nút theo trạng thái (Xuất kho giao lắp, Nghiệm thu, Thu hồi,
    Quyết toán), lịch đội & xe, đối soát thiết bị, thu cọc / thu tiền, phiếu thu chi. Không bấm thì các bước đó tự bỏ
    qua. Không dùng `advanceWhen: { route }` (đổi đường dẫn xảy ra trước khi dữ liệu tải xong).
  - Tự hiện ~1 giây sau khi chủ cửa hàng (`autoStartRoles: ['admin']`) đăng nhập lần đầu. Đóng giữa chừng cũng
    tính là đã xem nhưng **lưu chỗ dừng**. Trang Hướng dẫn: **"Xem toàn bộ từ đầu"** và **"Tiếp tục từ chỗ dừng"**.
- **Nút ❓** (nổi ở góc dưới phải mọi màn) trên màn thuộc hành trình mở menu: **"Từ màn này đến hết"**,
  **"Chỉ màn này"**, "Tất cả hướng dẫn". `/rentals/new` thuộc màn Báo giá (đứng trước Đơn sự kiện trong hành
  trình); `/rentals/<id>` thuộc màn Đơn sự kiện (khớp tiền tố `/rentals`).
- Hộp giữa màn hình (bước không có `target`) có nền mờ phía sau.
- **Checklist 6 việc** (Tổng quan + trang Hướng dẫn), **tính từ dữ liệu thật**: thông tin cửa hàng (đã có SĐT
  hoặc địa chỉ — `GET /settings`), thiết bị (`GET /assets`), gói thiết bị (`GET /packages`), đội kỹ thuật
  (`GET /crews`), báo giá / đơn đầu tiên (`GET /rentals?limit=1`). *Xem lãi từng sự kiện* xong khi xem tour Báo
  cáo hoặc đã mở `/reports`. Bấm một việc chạy tour của việc đó. Thu gọn / ẩn được; mở lại ở trang Hướng dẫn.
- **Có gì mới**: tour có `whatsNewVersion`, hiện một lần sau khi số phiên bản tăng qua mốc đó. Bản 0.1.0 là bản đầu
  tiên nên chưa có tour Có gì mới.

## Thêm một tour

1. Gắn `data-tour="ten-moi"` vào phần tử trong JSX (phần tử có khung hiển thị). `Card` của app nhận `tour="..."`
   (ghi thành `data-tour` trên khung thẻ); `Table` không nhận thuộc tính lạ thì bọc một `<div data-tour="...">`. Cùng tên có thể gắn ở cả bố cục máy tính và điện thoại:
   bộ chạy lấy phần tử **đang hiện** đầu tiên. `target` cũng nhận mảng tên để dự phòng
   (vd. `['nav-main', 'nav-mobile-menu']`).
2. Thêm `TourDef` vào `tours/index.ts`:

   ```ts
   const customers: TourDef = {
     id: 'customers',
     title: 'Khách hàng và công nợ',
     summary: 'Thêm khách, xem công nợ, thu nợ.',
     routes: ['/customers'],          // nút ❓ ở màn này chạy tour
     perms: ['customers.read'],       // ai được thấy
     steps: [
       { target: 'customers-add', route: '/customers', title: 'Thêm khách', body: '...', side: 'bottom' },
       { target: 'customer-form', optional: true, title: '...', body: '...' },
     ],
   };
   ```

   Trường của bước: `target`, `route`, `title`, `body`, `side`, `optional` (bước có điều kiện, thiếu không
   báo lỗi), `device: 'desktop' | 'mobile'`, `advanceWhen`. Sửa nội dung lớn: tăng `version` của tour để người
   đã xem thấy nhãn "Có cập nhật".
3. Thêm bản dịch tiếng Anh cho mọi câu vào `i18n.en.ts` (test báo câu thiếu).
4. Muốn tour nằm trong hành trình: đặt `screen: 'Tên màn ngắn'` (hiện ở nút "Tiếp: Tên màn →"; thiếu thì dùng
   `title`) và thêm `id` vào `tourIds` của hành trình trong `tours/index.ts`, đúng vị trí theo thứ tự nghiệp vụ:

   ```ts
   export const FULL_JOURNEY: JourneyDef = {
     id: 'journey-full',
     title: 'Hướng dẫn đầy đủ',
     summary: '...',
     tourIds: ['welcome', 'store-info', 'asset-types', 'assets', 'packages', 'crews', 'customers', 'calendar', 'shifts', 'quote', 'jobs', 'rental', 'reports'],
     autoStartRoles: ['admin'],
   };
   ```

   Hành trình khác (vd. riêng cho kỹ thuật) là một `JourneyDef` nữa trong `JOURNEYS`. Bước đầu của tour nên có `route`
   (để chạy từ màn khác thì chuyển màn được); tour trong hành trình không cần `autoStartRoles` riêng.
5. `TZ=UTC pnpm test` (kiểm tra tĩnh selector + bản dịch), rồi chạy `scripts/tour-e2e.ts` trên app đang chạy.

**Tour Có gì mới** cho bản mới: thêm `TourDef` với `whatsNewVersion: 'x.y.z'` (bằng số phiên bản sẽ phát hành),
bước đầu không có `target` (hộp giữa màn hình), các bước sau chỉ vào tính năng mới.

## Kiểm thử

```bash
TZ=UTC pnpm test        # gồm apps/web/src/onboarding/onboarding.test.ts
pnpm typecheck && pnpm lint && pnpm build

# Trên app đang chạy (Edge hoặc Chrome có sẵn trên máy; tài khoản thử, không dùng dữ liệu thật):
EV_E2E_URL=http://127.0.0.1:47916 EV_E2E_USER=<chủ> EV_E2E_PASS=<mk> \
EV_E2E_USER2=<kinh doanh> EV_E2E_PASS2=<mk> [EV_E2E_USER3=<kỹ thuật> EV_E2E_PASS3=<mk>] \
[EV_E2E_USER4=<quản lý> EV_E2E_PASS4=<mk>] \
EV_E2E_SHOTS=./tour-shots node scripts/tour-e2e.ts
```

Kịch bản e2e báo lỗi (thoát mã 1) nếu phần tử của một bước không có trên màn hình tương ứng (trừ bước `optional`),
tour không hiện popover, còn lớp phủ sau bước cuối; với hành trình: thứ tự màn khác `journeySegments` theo quyền,
số "Màn x/y" sai, "Trước" / "Bỏ qua" / "Tiếp tục từ chỗ dừng" / ❓ > "Từ màn này đến hết" sai. Với tour Đơn sự
kiện, nó mở một đơn thật và báo lỗi nếu khi khung Sự kiện đã hiện mà sau 800 ms popover chưa sang bước bên trong,
hoặc hiện ít hơn 3 bước trong đơn, hoặc tổng "Bước x/y" đổi khi đơn mở ra.

Trình duyệt chạy tiếng Việt, giờ Việt Nam (`--lang=vi-VN`, locale `vi-VN`, `Asia/Ho_Chi_Minh`); ngày trong đơn phải ở
dạng dd/mm/yyyy. Màn tải chậm: kịch bản làm chậm API 1500 ms rồi kiểm tra phần tử của mọi bước trên màn đã có ngay
(nếu chỉ vẽ sau khi dữ liệu về thì bấm ❓ lúc đó engine bỏ bước, lệch bộ đếm); bước ❓ > "Từ màn này đến hết" cũng
chạy lúc API chậm. Cách giữ: đặt `data-tour` lên khung có sẵn cả khi đang tải (Tổng quan, Cài đặt, Lịch thiết bị,
Giao lắp, Báo cáo), bước "Đánh dấu xong" có đích dự phòng `['jobs-done', 'jobs-day']`. Ngoài việc mở ca (nếu chưa mở) kịch bản không ghi dữ liệu.

## Khác khuôn POS (để ý khi chép tiếp)

- `Card` nhận thêm `tour?: string` (ghi `data-tour` lên khung thẻ); test tĩnh quét cả `tour="..."`.
- Màu chủ đạo: `onboarding.css` dùng `var(--accent-600, var(--accent-raw-600, #0d9488))`.
- `tests/i18n-coverage.test.ts` quét mọi `t('...')` trong `apps/web/src` (kể cả file test), nên trong
  `onboarding.test.ts` hàm phụ lấy tour đặt tên `tour(...)`.
- Không có màn bán hàng toàn màn hình: `INLINE_HELP_ROUTES = []`, nút ❓ nổi ở mọi màn.

## Giới hạn hiện tại

- Trạng thái lưu theo máy: đổi máy/trình duyệt thì hành trình hiện lại và mất chỗ dừng.
- Tour Đơn sự kiện cần người dùng tự mở một đơn; nút trong đơn hiện theo trạng thái, bước không có nút tự bỏ qua.
- Nút ❓ ở màn chi tiết đơn bắt đầu từ màn Đơn sự kiện; ở `/rentals/new` danh sách "Chỉ màn này" có cả Báo giá và
  Đơn sự kiện (lõi khớp màn theo tiền tố đường dẫn).
- Hướng dẫn dạng chữ chỉ có tiếng Việt.
