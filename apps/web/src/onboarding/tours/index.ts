// SPDX-License-Identifier: GPL-3.0-or-later
// Nội dung các tour của HOLO Event. Chỉ là dữ liệu: câu tiếng Việt gốc (dịch ở ../i18n.en.ts) + tên data-tour.
// Thêm tour mới: viết một TourDef, thêm vào TOURS, gắn data-tour="..." (hoặc <Card tour="...">) vào JSX của màn
// tương ứng, thêm bản dịch tiếng Anh vào ../i18n.en.ts. onboarding.test.ts tự kiểm tra selector có trong mã nguồn.
import type { ChecklistItemDef, JourneyDef, TourDef } from '../types.ts';

const welcome: TourDef = {
  id: 'welcome',
  title: 'Chào mừng đến HOLO Event',
  screen: 'Tổng quan',
  summary: 'Làm quen menu, màn tổng quan và danh sách việc cần làm.',
  routes: ['/'],
  steps: [
    {
      route: '/',
      title: 'Chào mừng đến HOLO Event',
      body: 'Hướng dẫn sẽ đi lần lượt qua các màn chính theo thứ tự công việc: chuẩn bị kho thiết bị, báo giá, giao lắp, thu hồi, thanh toán và báo cáo. Bấm "Tiếp" để xem, "Bỏ qua" để dừng; mở lại và tiếp tục bất cứ lúc nào ở mục Hướng dẫn.',
    },
    {
      target: ['nav-main', 'nav-mobile-menu'],
      title: 'Menu chính',
      body: 'Các màn được chia theo nhóm: Sự kiện, Kho thiết bị, Quản trị. Bạn chỉ thấy các màn mà tài khoản được phép dùng.',
      side: 'right',
    },
    {
      target: 'nav-quote',
      device: 'desktop',
      optional: true,
      title: 'Tạo báo giá sự kiện (F1)',
      body: 'Bấm đây hoặc phím F1 ở bất kỳ đâu để lên báo giá cho một sự kiện mới.',
      side: 'bottom',
    },
    {
      target: 'onb-checklist',
      route: '/',
      optional: true,
      title: 'Việc cần làm để bắt đầu',
      body: 'Danh sách 6 việc tự đánh dấu khi bạn làm xong (tính từ dữ liệu cửa hàng). Bấm một việc để được hướng dẫn từng bước.',
      side: 'bottom',
    },
    {
      target: 'dash-stats',
      optional: true,
      title: 'Số liệu hôm nay',
      body: 'Thiết bị đang ở sự kiện, thiết bị sẵn sàng, đơn quá hạn thu hồi và doanh thu ghi nhận hôm nay.',
      side: 'bottom',
    },
    {
      target: 'dash-lists',
      optional: true,
      title: 'Việc cần chú ý',
      body: 'Lịch giao lắp – thu hồi hôm nay, việc chưa phân đội / xe, sự kiện chưa nghiệm thu, đơn chờ quyết toán. Bấm vào một dòng để mở.',
      side: 'top',
    },
    {
      target: 'onb-help',
      title: 'Cần trợ giúp?',
      body: 'Nút ❓ ở góc màn hình mở hướng dẫn từ màn đang xem đến hết, hoặc chỉ màn đó. Trang Hướng dẫn trong menu cho xem lại toàn bộ hoặc tiếp tục từ chỗ dừng.',
      side: 'left',
    },
  ],
};

const storeInfo: TourDef = {
  id: 'store-info',
  title: 'Thông tin cửa hàng',
  screen: 'Cài đặt',
  summary: 'Tên, số điện thoại, địa chỉ in trên hợp đồng; quy định cho thuê.',
  routes: ['/settings'],
  perms: ['settings.manage'],
  steps: [
    {
      target: 'settings-store',
      route: '/settings',
      title: 'Thông tin cửa hàng',
      body: 'Điền số điện thoại, địa chỉ, mã số thuế. Các thông tin này được in trên báo giá, hợp đồng và biên bản giao nhận.',
      side: 'bottom',
    },
    {
      target: 'settings-rental',
      optional: true,
      title: 'Cho thuê và bảo mật',
      body: 'Phí vận chuyển mỗi chuyến, mỗi km, tỷ lệ cọc gợi ý và mã PIN duyệt của quản lý.',
      side: 'top',
    },
    {
      target: 'settings-save',
      title: 'Lưu cài đặt',
      body: 'Bấm "Lưu cài đặt" sau khi sửa. Việc này trong danh sách tự đánh dấu xong khi đã có số điện thoại hoặc địa chỉ.',
      side: 'bottom',
    },
  ],
};

const assetTypes: TourDef = {
  id: 'asset-types',
  title: 'Loại thiết bị và bảng giá',
  screen: 'Bảng giá',
  summary: 'Mỗi loại thiết bị một bảng giá theo giờ, ngày, tuần.',
  routes: ['/asset-types'],
  perms: ['assets.write'],
  steps: [
    {
      target: 'types-add',
      route: '/asset-types',
      title: 'Thêm loại thiết bị',
      body: 'Mỗi loại (loa line array, bàn trộn, đèn moving head, ghế...) có giá thuê theo giờ, ngày, tuần và giá bồi thường khi mất. Giá chốt vào đơn lúc báo giá.',
      side: 'bottom',
    },
  ],
};

const assets: TourDef = {
  id: 'assets',
  title: 'Thiết bị và kiểm định',
  screen: 'Thiết bị',
  summary: 'Thiết bị theo serial hoặc theo số lượng, trạng thái, kiểm định an toàn.',
  routes: ['/assets'],
  perms: ['assets.read'],
  steps: [
    {
      target: 'assets-add',
      route: '/assets',
      optional: true,
      title: 'Thêm thiết bị',
      body: 'Thiết bị đắt tiền quản lý theo serial (từng chiếc); bàn, ghế, đèn par quản lý theo số lượng trong kho.',
      side: 'bottom',
    },
    {
      target: 'assets-filter',
      title: 'Tìm và lọc',
      body: 'Tìm theo mã, serial, hãng, model; lọc theo trạng thái, nhóm thiết bị, chi nhánh. Bấm một dòng để xem lịch sử thuê, bảo dưỡng, kiểm định.',
      side: 'bottom',
    },
  ],
};

const packages: TourDef = {
  id: 'packages',
  title: 'Gói thiết bị',
  screen: 'Gói thiết bị',
  summary: 'Gói âm thanh, ánh sáng, sân khấu, bàn ghế để báo giá nhanh.',
  routes: ['/packages'],
  perms: ['rentals.read'],
  steps: [
    {
      target: 'packages-add',
      route: '/packages',
      optional: true,
      title: 'Tạo gói thiết bị',
      body: 'Một gói gồm nhiều loại thiết bị kèm số lượng, vd. "Âm thanh hội nghị 200 khách". Khi báo giá chỉ cần chọn gói và số bộ, máy tự lấy thiết bị còn trống.',
      side: 'bottom',
    },
    {
      title: 'Báo giá theo gói',
      body: 'Thiếu thiết bị trong thời gian khóa của sự kiện thì máy báo ngay khi thêm gói vào báo giá.',
    },
  ],
};

const crews: TourDef = {
  id: 'crews',
  title: 'Đội kỹ thuật và xe',
  screen: 'Đội & xe',
  summary: 'Đội kỹ thuật, số người, xe tải để phân việc giao lắp.',
  routes: ['/crews'],
  perms: ['jobs.read'],
  steps: [
    {
      target: 'crews-list',
      route: '/crews',
      title: 'Đội kỹ thuật',
      body: 'Mỗi đội có trưởng nhóm, số điện thoại và số người. Nhân công tính theo ca, cộng vào tiền đơn.',
      side: 'bottom',
    },
    {
      target: 'vehicles-list',
      title: 'Xe',
      body: 'Biển số và tải trọng. Một đội hoặc một xe không nhận hai việc trùng giờ.',
      side: 'top',
    },
  ],
};

const customers: TourDef = {
  id: 'customers',
  title: 'Khách hàng và công nợ',
  screen: 'Khách hàng',
  summary: 'Thông tin khách, lịch sử sự kiện, công nợ.',
  routes: ['/customers'],
  perms: ['customers.read'],
  steps: [
    {
      target: 'customers-add',
      route: '/customers',
      optional: true,
      title: 'Thêm khách hàng',
      body: 'Cá nhân hoặc công ty (mã số thuế, người đại diện). Có thể thêm ngay lúc báo giá.',
      side: 'bottom',
    },
    {
      target: 'customers-filter',
      title: 'Tìm khách, xem công nợ',
      body: 'Tìm theo tên, SĐT, CCCD, mã số thuế. Đánh dấu "Chỉ khách đang nợ" để biết cần thu ai. Bấm một khách để xem các sự kiện đã làm và thu nợ.',
      side: 'bottom',
    },
  ],
};

const calendar: TourDef = {
  id: 'calendar',
  title: 'Lịch thiết bị',
  screen: 'Lịch thiết bị',
  summary: 'Xem thiết bị nào đang ở sự kiện nào, còn trống ngày nào.',
  routes: ['/calendar'],
  perms: ['rentals.read'],
  steps: [
    {
      target: 'calendar-toolbar',
      route: '/calendar',
      title: 'Chọn khoảng ngày',
      body: 'Lùi, tới, về hôm nay; xem 7, 14 hoặc 31 ngày; lọc theo nhóm thiết bị và chi nhánh.',
      side: 'bottom',
    },
    {
      target: 'calendar-grid',
      optional: true,
      title: 'Lịch theo từng thiết bị',
      body: 'Mỗi thanh là một đơn, kéo dài từ lúc giao lắp tới khi thu hồi xong. Bấm thanh để mở đơn, bấm ô trống để báo giá thiết bị đó.',
      side: 'top',
    },
  ],
};

const shifts: TourDef = {
  id: 'shifts',
  title: 'Ca làm việc',
  screen: 'Ca làm việc',
  summary: 'Mở ca trước khi thu cọc, thu tiền; kết ca đối chiếu tiền mặt.',
  routes: ['/shifts'],
  perms: ['shifts.open_close'],
  steps: [
    {
      target: 'shift-card',
      route: '/shifts',
      title: 'Mở ca trước khi thu tiền',
      body: 'Nhập tiền mặt đầu ca rồi bấm "Mở ca". Cuối ngày bấm "Kết ca", đếm tiền mặt để đối chiếu.',
      side: 'bottom',
    },
  ],
};

const quote: TourDef = {
  id: 'quote',
  title: 'Tạo báo giá sự kiện',
  screen: 'Báo giá',
  summary: 'Giờ sự kiện, chọn gói / thiết bị, khách hàng, vận chuyển, tiền cọc.',
  routes: ['/rentals/new'],
  perms: ['rentals.create'],
  steps: [
    {
      target: 'quote-event',
      route: '/rentals/new',
      title: 'Sự kiện và thời gian',
      body: 'Tên sự kiện, địa điểm, người liên hệ tại chỗ và 4 mốc giờ. Thiết bị bị khóa từ lúc bắt đầu giao lắp tới khi thu hồi xong; tiền thuê tính theo giờ sự kiện diễn ra.',
      side: 'bottom',
    },
    {
      target: 'quote-package',
      title: 'Thêm theo gói',
      body: 'Chọn gói và số bộ rồi bấm "Thêm gói": máy tự lấy thiết bị còn trống trong khung giờ, thiếu thì báo ngay.',
      side: 'bottom',
    },
    {
      target: 'quote-equipment',
      title: 'Hoặc chọn từng thiết bị',
      body: 'Tìm theo mã, serial, hãng. Thiết bị đang bận ở sự kiện khác trong cùng khung giờ không chọn được.',
      side: 'top',
    },
    {
      target: 'quote-customer',
      title: 'Khách hàng',
      body: 'Tìm khách cũ hoặc thêm khách mới ngay tại đây.',
      side: 'top',
    },
    {
      target: 'quote-deposit',
      title: 'Vận chuyển, tiền cọc, giảm giá',
      body: 'Phí vận chuyển tự tính theo km và số chuyến. Tiền cọc gợi ý theo cài đặt. Giảm giá vượt hạn mức cần quản lý nhập PIN.',
      side: 'top',
    },
    {
      target: 'quote-submit',
      title: 'Lưu báo giá hoặc đặt sự kiện',
      body: '"Lưu báo giá" để gửi khách xem trước (chưa giữ thiết bị). "Đặt sự kiện" giữ thiết bị ngay. Sau đó thu cọc ở chi tiết đơn.',
      side: 'top',
    },
  ],
};

const jobs: TourDef = {
  id: 'jobs',
  title: 'Lịch giao lắp – thu hồi',
  screen: 'Giao lắp',
  summary: 'Việc của đội kỹ thuật theo ngày, đánh dấu xong, xuất Excel.',
  routes: ['/jobs'],
  perms: ['jobs.read'],
  steps: [
    {
      target: 'jobs-filter',
      route: '/jobs',
      title: 'Lịch việc theo ngày',
      body: 'Giao lắp, vận hành, tháo dỡ thu hồi của mọi sự kiện. Lọc theo khoảng ngày và đội kỹ thuật. Lên lịch việc ở chi tiết từng đơn.',
      side: 'bottom',
    },
    {
      target: 'jobs-day',
      optional: true,
      title: 'Việc trong ngày',
      body: 'Mỗi dòng ghi giờ, sự kiện, đội, xe, số người và tiền công. Việc chưa có đội hoặc xe được đánh dấu để phân công.',
      side: 'top',
    },
    {
      // chưa có việc cần đánh dấu (hoặc đang tải) thì khoanh danh sách việc, bước không bị bỏ
      target: ['jobs-done', 'jobs-day'],
      optional: true,
      title: 'Đánh dấu xong',
      body: 'Đội kỹ thuật bấm "Xong" khi làm xong việc, ngay trên điện thoại.',
      side: 'left',
    },
    {
      target: 'jobs-export',
      optional: true,
      title: 'Xuất Excel',
      body: 'Gửi lịch tuần cho đội kỹ thuật.',
      side: 'left',
    },
  ],
};

const rental: TourDef = {
  id: 'rental',
  title: 'Thực hiện và thanh toán sự kiện',
  screen: 'Đơn sự kiện',
  summary: 'Xuất kho giao lắp, nghiệm thu, thu hồi, đối soát, thu tiền, quyết toán.',
  routes: ['/rentals'],
  perms: ['rentals.read'],
  steps: [
    {
      target: 'rentals-filter',
      route: '/rentals',
      title: 'Tìm đơn sự kiện',
      body: 'Tìm theo số hợp đồng, tên sự kiện, địa điểm, khách, serial; lọc theo trạng thái, chi nhánh, ngày.',
      side: 'bottom',
    },
    {
      target: 'rentals-list',
      optional: true,
      title: 'Mở một đơn',
      body: 'Bấm một dòng để mở. Hướng dẫn sẽ tự đi tiếp khi chi tiết đơn hiện ra.',
      side: 'top',
      advanceWhen: { appear: 'rental-event' },
    },
    {
      target: 'rental-event',
      optional: true,
      title: 'Sự kiện và giờ khóa thiết bị',
      body: 'Giờ diễn ra (tính tiền) và khung khóa thiết bị (giao lắp → thu hồi), trạng thái nghiệm thu.',
      side: 'bottom',
    },
    {
      target: 'rental-actions',
      optional: true,
      title: 'Các bước của đơn',
      body: 'Nút chính đổi theo trạng thái: Xác nhận đặt → Xuất kho, giao lắp → Nghiệm thu với khách → Thu hồi → Quyết toán & đóng đơn. In báo giá, hợp đồng ở đây.',
      side: 'bottom',
    },
    {
      target: 'rental-jobs',
      optional: true,
      title: 'Lên lịch đội và xe',
      body: 'Thêm việc giao lắp, vận hành, tháo dỡ thu hồi; chọn đội, xe và số ca. Trùng giờ thì máy chặn.',
      side: 'top',
    },
    {
      target: 'rental-reconcile',
      optional: true,
      title: 'Đối soát sau thu hồi',
      body: 'Xuất kho = về tốt + hỏng + mất + còn ở sự kiện. Mất hay hỏng tự tính bồi thường theo giá đã chốt.',
      side: 'left',
    },
    {
      target: 'rental-pay',
      optional: true,
      title: 'Thu cọc, thu tiền',
      body: 'Thu cọc khi đặt, thu tiền khi quyết toán; tiền mặt, chuyển khoản VietQR hoặc thẻ. Cần mở ca trước.',
      side: 'top',
    },
    {
      target: 'rental-payments',
      optional: true,
      title: 'Phiếu thu / chi',
      body: 'Mọi khoản cọc, thanh toán, hoàn tiền của đơn. Đơn đã đóng chỉ điều chỉnh bằng chứng từ.',
      side: 'top',
    },
  ],
};

const maintenance: TourDef = {
  id: 'maintenance',
  title: 'Bảo dưỡng và sửa chữa',
  screen: 'Bảo dưỡng & sửa chữa',
  summary: 'Lập phiếu bảo dưỡng, sửa chữa, kiểm định; thiết bị đang làm bị khóa lịch; phiếu định kỳ tự lập khi đến hạn.',
  routes: ['/maintenance'],
  perms: ['maintenance.read'],
  steps: [
    {
      target: 'maint-add',
      route: '/maintenance',
      optional: true, // chỉ hiện với tài khoản được ghi phiếu bảo dưỡng
      title: 'Lập phiếu',
      body: 'Chọn thiết bị (hàng số lượng thì nhập số đơn vị đưa đi sửa), loại việc, thời gian bắt đầu và dự kiến xong, thợ và chi phí dự kiến. Khoảng thời gian này được giữ trên lịch nên không ai đặt trùng được.',
      side: 'bottom',
    },
    {
      target: 'maint-filter',
      route: '/maintenance',
      title: 'Lọc phiếu',
      body: 'Mặc định chỉ hiện phiếu chưa xong. Lọc theo trạng thái hoặc loại phiếu: định kỳ, sửa chữa, kiểm định, bảo trì tại sự kiện.',
      side: 'bottom',
    },
    {
      target: 'maint-list',
      optional: true, // chỉ có khi đã có phiếu
      title: 'Theo dõi phiếu',
      body: 'Phiếu ghi tự động là do máy đến hạn theo giờ máy hoặc ngày; phiếu bảo trì tại sự kiện có mã đơn để mở lại đơn. Bấm Bắt đầu khi đưa máy đi làm: thiết bị bị khóa, không đặt hay giao được. Không làm nữa thì Hủy kèm lý do.',
      side: 'top',
    },
    {
      title: 'Hoàn tất phiếu',
      body: 'Làm xong bấm Hoàn tất, nhập tiền công, phụ tùng, giờ máy lúc xong và số hỏng không sửa được. Thiết bị sẵn sàng cho thuê lại; chi phí bảo dưỡng được trừ khi tính lãi trong Báo cáo.',
    },
  ],
};

const reports: TourDef = {
  id: 'reports',
  title: 'Báo cáo',
  screen: 'Báo cáo',
  summary: 'Lãi từng sự kiện, hiệu quả thiết bị, doanh thu, công nợ; xuất Excel.',
  routes: ['/reports'],
  perms: ['reports.view'],
  steps: [
    {
      target: 'reports-filter',
      route: '/reports',
      title: 'Khoảng ngày và chi nhánh',
      body: 'Chọn hôm nay, 7 ngày, tháng này hoặc khoảng tùy ý.',
      side: 'bottom',
    },
    {
      target: 'reports-stats',
      optional: true,
      title: 'Lãi thật',
      body: 'Doanh thu ghi nhận khi thu hồi đủ thiết bị, trừ chi phí đội, xe và bảo dưỡng.',
      side: 'bottom',
    },
    {
      target: 'reports-tabs',
      title: 'Các loại báo cáo',
      body: 'Lãi từng sự kiện, hiệu quả từng tài sản, doanh thu theo ngày, công nợ khách hàng.',
      side: 'bottom',
    },
    {
      target: 'reports-export',
      title: 'Xuất Excel / CSV',
      body: 'Tải báo cáo về máy để gửi kế toán hoặc lưu trữ.',
      side: 'left',
    },
  ],
};

export const TOURS: TourDef[] = [welcome, storeInfo, assetTypes, assets, packages, crews, customers, calendar, shifts, quote, jobs, rental, maintenance, reports];

/**
 * Hành trình đầy đủ theo thứ tự nghiệp vụ cho thuê thiết bị sự kiện: cài đặt → bảng giá, thiết bị, gói, đội & xe →
 * khách → lịch → mở ca, báo giá & cọc → giao lắp → thu hồi, thanh toán → bảo dưỡng → báo cáo.
 * Màn người dùng không có quyền thì tự bỏ qua (kỹ thuật: Tổng quan → Thiết bị → Gói → Đội & xe → Lịch → Giao lắp → Đơn → Bảo dưỡng).
 */
export const FULL_JOURNEY: JourneyDef = {
  id: 'journey-full',
  title: 'Hướng dẫn đầy đủ',
  summary: 'Đi lần lượt qua các màn chính, từ chuẩn bị kho thiết bị tới báo giá, giao lắp, thu hồi, thanh toán và báo cáo.',
  tourIds: ['welcome', 'store-info', 'asset-types', 'assets', 'packages', 'crews', 'customers', 'calendar', 'shifts', 'quote', 'jobs', 'rental', 'maintenance', 'reports'],
  autoStartRoles: ['admin'],
};
export const JOURNEYS: JourneyDef[] = [FULL_JOURNEY];

/** Checklist người mới (chỉ hiện cho chủ cửa hàng, xem CHECKLIST_PERM). */
export const CHECKLIST: ChecklistItemDef[] = [
  { id: 'store-info', title: 'Điền thông tin cửa hàng', tourId: 'store-info', fact: 'storeInfo' },
  { id: 'first-asset', title: 'Thêm thiết bị vào kho', tourId: 'assets', fact: 'hasAsset' },
  { id: 'package', title: 'Tạo gói thiết bị', tourId: 'packages', fact: 'hasPackage' },
  { id: 'crew', title: 'Thêm đội kỹ thuật', tourId: 'crews', fact: 'hasCrew' },
  { id: 'first-quote', title: 'Lên báo giá sự kiện đầu tiên', tourId: 'quote', fact: 'hasRental' },
  { id: 'reports', title: 'Xem lãi từng sự kiện', tourId: 'reports', events: ['visit:/reports'] },
];

/** Quyền cần có để thấy checklist người mới (chủ cửa hàng). */
export const CHECKLIST_PERM = 'settings.manage';
