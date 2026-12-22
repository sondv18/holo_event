// SPDX-License-Identifier: GPL-3.0-or-later
// Bản dịch tiếng Anh của module Hướng dẫn. Khóa = câu tiếng Việt gốc (như packages/shared/src/i18n/en).
// Để riêng trong module để chép sang app HOLO khác chỉ cần chép cả thư mục onboarding/.
const en: Record<string, string> = {
  // Giao diện chung
  'Hướng dẫn': 'Guide',
  'Hướng dẫn màn này': 'Guide for this screen',
  'Tiếp': 'Next',
  'Trước': 'Back',
  'Xong': 'Done',
  'Đóng': 'Close',
  'Bước {current}/{total}': 'Step {current}/{total}',
  'Xem': 'Start',
  'Xem lại': 'Replay',
  'Đã xem': 'Viewed',
  'Có cập nhật': 'Updated',
  'Mới': 'New',
  'Tất cả hướng dẫn': 'All guides',
  'Hướng dẫn từng bước': 'Step-by-step guides',
  'Bấm "Xem" để được chỉ từng bước ngay trên màn hình. Chỉ liệt kê các màn tài khoản của bạn được dùng.':
    'Click "Start" for an on-screen walkthrough. Only screens your account can use are listed.',
  'Hiện lại hướng dẫn cho người mới': 'Show beginner guides again',
  'Đã bật lại hướng dẫn cho người mới.': 'Beginner guides are back on.',
  'Bật hướng dẫn và mẹo trên màn hình': 'Show on-screen guides and tips',
  'Tắt thì không tự hiện hướng dẫn, ẩn nút ❓ và danh sách việc cần làm. Lưu riêng trên máy này cho tài khoản của bạn.':
    'When off, guides no longer start on their own and the ❓ button and to-do list are hidden. Saved on this device for your account.',
  'Hướng dẫn đang tắt. Bật lại để dùng nút ❓ và danh sách việc cần làm.': 'Guides are turned off. Turn them on to use the ❓ button and the to-do list.',
  'Hướng dẫn đã bị tắt khi đóng gói phần mềm.': 'Guides were disabled when this build was made.',
  'Hướng dẫn nhanh (văn bản)': 'Quick guide (text)',
  'Bản hướng dẫn dạng chữ hiện có bằng tiếng Việt.': 'The text guide is currently available in Vietnamese only.',
  'Không mở được hướng dẫn trên màn này.': 'Could not open the guide on this screen.',
  'Màn này chưa có hướng dẫn từng bước. Xem tất cả hướng dẫn?': 'This screen has no walkthrough yet. See all guides?',
  'Có gì mới': "What's new",
  // Checklist
  'Việc cần làm để bắt đầu': 'Getting started',
  'Bấm một việc để được hướng dẫn từng bước.': 'Click a task for a step-by-step walkthrough.',
  '{done}/{total} việc': '{done}/{total} tasks',
  'Thu gọn': 'Collapse',
  'Mở rộng': 'Expand',
  'Ẩn': 'Hide',
  'Hiện danh sách việc cần làm': 'Show the to-do list',
  'Đã ẩn danh sách việc cần làm. Mở lại ở trang Hướng dẫn.': 'To-do list hidden. Reopen it from the Guide page.',
  'Tuyệt vời! Bạn đã hoàn thành các bước bắt đầu.': 'Great! You have finished getting started.',
  'Điền thông tin cửa hàng': 'Fill in store details',
  'Thêm thiết bị vào kho': 'Add equipment to the inventory',
  'Tạo gói thiết bị': 'Create an equipment package',
  'Thêm đội kỹ thuật': 'Add a technical crew',
  'Lên báo giá sự kiện đầu tiên': 'Make your first event quote',
  'Xem lãi từng sự kiện': 'See profit per event',
  // Tour: Chào mừng
  'Chào mừng đến HOLO Event': 'Welcome to HOLO Event',
  'Làm quen menu, màn tổng quan và danh sách việc cần làm.': 'Get to know the menu, the overview and the to-do list.',
  'Hướng dẫn sẽ đi lần lượt qua các màn chính theo thứ tự công việc: chuẩn bị kho thiết bị, báo giá, giao lắp, thu hồi, thanh toán và báo cáo. Bấm "Tiếp" để xem, "Bỏ qua" để dừng; mở lại và tiếp tục bất cứ lúc nào ở mục Hướng dẫn.':
    'The guide walks you through the main screens in working order: preparing your equipment, quoting, setup, recovery, payment and reports. Click "Next" to continue or "Skip" to stop; reopen it and continue any time from the Guide page.',
  'Menu chính': 'Main menu',
  'Các màn được chia theo nhóm: Sự kiện, Kho thiết bị, Quản trị. Bạn chỉ thấy các màn mà tài khoản được phép dùng.':
    'Screens are grouped into Events, Equipment and Administration. You only see the screens your account may use.',
  'Tạo báo giá sự kiện (F1)': 'New event quote (F1)',
  'Bấm đây hoặc phím F1 ở bất kỳ đâu để lên báo giá cho một sự kiện mới.': 'Click here or press F1 anywhere to quote a new event.',
  'Danh sách 6 việc tự đánh dấu khi bạn làm xong (tính từ dữ liệu cửa hàng). Bấm một việc để được hướng dẫn từng bước.':
    'Six tasks that tick themselves off as you complete them (based on your store data). Click a task for a step-by-step walkthrough.',
  'Số liệu hôm nay': "Today's figures",
  'Thiết bị đang ở sự kiện, thiết bị sẵn sàng, đơn quá hạn thu hồi và doanh thu ghi nhận hôm nay.':
    'Equipment out at events, equipment ready, orders overdue for recovery and revenue recognised today.',
  'Việc cần chú ý': 'Needs attention',
  'Lịch giao lắp – thu hồi hôm nay, việc chưa phân đội / xe, sự kiện chưa nghiệm thu, đơn chờ quyết toán. Bấm vào một dòng để mở.':
    "Today's setup and recovery jobs, jobs without a crew or vehicle, events not yet signed off, orders awaiting settlement. Click a row to open it.",
  'Cần trợ giúp?': 'Need help?',
  'Nút ❓ ở góc màn hình mở hướng dẫn từ màn đang xem đến hết, hoặc chỉ màn đó. Trang Hướng dẫn trong menu cho xem lại toàn bộ hoặc tiếp tục từ chỗ dừng.':
    'The ❓ button in the corner opens the guide from the current screen to the end, or for this screen only. The Guide page in the menu replays everything or continues where you left off.',
  // Tour: Cài đặt
  'Thông tin cửa hàng': 'Store details',
  'Tên, số điện thoại, địa chỉ in trên hợp đồng; quy định cho thuê.': 'Name, phone and address printed on contracts; rental rules.',
  'Điền số điện thoại, địa chỉ, mã số thuế. Các thông tin này được in trên báo giá, hợp đồng và biên bản giao nhận.':
    'Fill in the phone number, address and tax code. They are printed on quotes, contracts and handover records.',
  'Cho thuê và bảo mật': 'Rental and security',
  'Phí vận chuyển mỗi chuyến, mỗi km, tỷ lệ cọc gợi ý và mã PIN duyệt của quản lý.': 'Transport fee per trip and per km, suggested deposit rate and the manager approval PIN.',
  'Lưu cài đặt': 'Save settings',
  'Bấm "Lưu cài đặt" sau khi sửa. Việc này trong danh sách tự đánh dấu xong khi đã có số điện thoại hoặc địa chỉ.':
    'Click "Save settings" after editing. This task ticks itself off once a phone number or address is set.',
  // Tour: Bảng giá, thiết bị, gói, đội & xe
  'Loại thiết bị và bảng giá': 'Equipment types and rates',
  'Bảng giá': 'Rates',
  'Mỗi loại thiết bị một bảng giá theo giờ, ngày, tuần.': 'Each equipment type has hourly, daily and weekly rates.',
  'Thêm loại thiết bị': 'Add an equipment type',
  'Mỗi loại (loa line array, bàn trộn, đèn moving head, ghế...) có giá thuê theo giờ, ngày, tuần và giá bồi thường khi mất. Giá chốt vào đơn lúc báo giá.':
    'Each type (line array speaker, mixer, moving head, chair...) has hourly, daily and weekly rates and a replacement price. Prices are locked into the order when quoting.',
  'Thiết bị và kiểm định': 'Equipment and inspections',
  'Thiết bị': 'Equipment',
  'Thiết bị theo serial hoặc theo số lượng, trạng thái, kiểm định an toàn.': 'Serialised or bulk equipment, status, safety inspections.',
  'Thêm thiết bị': 'Add equipment',
  'Thiết bị đắt tiền quản lý theo serial (từng chiếc); bàn, ghế, đèn par quản lý theo số lượng trong kho.':
    'Expensive gear is tracked by serial number (one by one); tables, chairs and par lights are tracked by quantity in stock.',
  'Tìm và lọc': 'Search and filter',
  'Tìm theo mã, serial, hãng, model; lọc theo trạng thái, nhóm thiết bị, chi nhánh. Bấm một dòng để xem lịch sử thuê, bảo dưỡng, kiểm định.':
    'Search by code, serial, brand or model; filter by status, equipment group or branch. Click a row to see rental, maintenance and inspection history.',
  'Gói thiết bị': 'Equipment packages',
  'Gói âm thanh, ánh sáng, sân khấu, bàn ghế để báo giá nhanh.': 'Sound, lighting, stage and furniture packages for quick quotes.',
  'Một gói gồm nhiều loại thiết bị kèm số lượng, vd. "Âm thanh hội nghị 200 khách". Khi báo giá chỉ cần chọn gói và số bộ, máy tự lấy thiết bị còn trống.':
    'A package holds several equipment types with quantities, e.g. "Conference sound for 200 guests". When quoting, pick the package and the number of sets and free equipment is chosen for you.',
  'Báo giá theo gói': 'Quoting by package',
  'Thiếu thiết bị trong thời gian khóa của sự kiện thì máy báo ngay khi thêm gói vào báo giá.':
    'If equipment is short during the event hold window, you are told as soon as the package is added to the quote.',
  'Đội kỹ thuật và xe': 'Crews and vehicles',
  'Đội & xe': 'Crews & vehicles',
  'Đội kỹ thuật, số người, xe tải để phân việc giao lắp.': 'Technical crews, headcount and trucks for assigning setup jobs.',
  'Đội kỹ thuật': 'Technical crews',
  'Mỗi đội có trưởng nhóm, số điện thoại và số người. Nhân công tính theo ca, cộng vào tiền đơn.':
    'Each crew has a leader, a phone number and a headcount. Labour is billed per shift and added to the order.',
  'Xe': 'Vehicles',
  'Biển số và tải trọng. Một đội hoặc một xe không nhận hai việc trùng giờ.': 'Plate number and payload. A crew or vehicle cannot take two overlapping jobs.',
  // Tour: Khách hàng, lịch, ca
  'Khách hàng và công nợ': 'Customers and debt',
  'Khách hàng': 'Customers',
  'Thông tin khách, lịch sử sự kiện, công nợ.': 'Customer details, event history, debt.',
  'Thêm khách hàng': 'Add a customer',
  'Cá nhân hoặc công ty (mã số thuế, người đại diện). Có thể thêm ngay lúc báo giá.': 'Individuals or companies (tax code, representative). You can also add one while quoting.',
  'Tìm khách, xem công nợ': 'Find customers, check debt',
  'Tìm theo tên, SĐT, CCCD, mã số thuế. Đánh dấu "Chỉ khách đang nợ" để biết cần thu ai. Bấm một khách để xem các sự kiện đã làm và thu nợ.':
    'Search by name, phone, ID or tax code. Tick "Only customers with debt" to see who owes you. Click a customer to see their events and collect debt.',
  'Lịch thiết bị': 'Equipment calendar',
  'Xem thiết bị nào đang ở sự kiện nào, còn trống ngày nào.': 'See which equipment is at which event and when it is free.',
  'Chọn khoảng ngày': 'Pick a date range',
  'Lùi, tới, về hôm nay; xem 7, 14 hoặc 31 ngày; lọc theo nhóm thiết bị và chi nhánh.': 'Move back, forward or to today; view 7, 14 or 31 days; filter by equipment group and branch.',
  'Lịch theo từng thiết bị': 'Calendar per item',
  'Mỗi thanh là một đơn, kéo dài từ lúc giao lắp tới khi thu hồi xong. Bấm thanh để mở đơn, bấm ô trống để báo giá thiết bị đó.':
    'Each bar is an order, from setup start until recovery is done. Click a bar to open the order, or an empty cell to quote that item.',
  'Ca làm việc': 'Shifts',
  'Mở ca trước khi thu cọc, thu tiền; kết ca đối chiếu tiền mặt.': 'Open a shift before taking deposits or payments; close it to reconcile cash.',
  'Mở ca trước khi thu tiền': 'Open a shift before taking money',
  'Nhập tiền mặt đầu ca rồi bấm "Mở ca". Cuối ngày bấm "Kết ca", đếm tiền mặt để đối chiếu.':
    'Enter the opening cash and click "Open shift". At the end of the day click "Close shift" and count the cash to reconcile.',
  // Tour: Báo giá
  'Tạo báo giá sự kiện': 'New event quote',
  'Báo giá': 'Quote',
  'Giờ sự kiện, chọn gói / thiết bị, khách hàng, vận chuyển, tiền cọc.': 'Event times, packages or equipment, customer, transport, deposit.',
  'Sự kiện và thời gian': 'Event and times',
  'Tên sự kiện, địa điểm, người liên hệ tại chỗ và 4 mốc giờ. Thiết bị bị khóa từ lúc bắt đầu giao lắp tới khi thu hồi xong; tiền thuê tính theo giờ sự kiện diễn ra.':
    'Event name, venue, on-site contact and 4 time points. Equipment is held from setup start until recovery is done; rent is billed for the event hours.',
  'Thêm theo gói': 'Add by package',
  'Chọn gói và số bộ rồi bấm "Thêm gói": máy tự lấy thiết bị còn trống trong khung giờ, thiếu thì báo ngay.':
    'Pick a package and the number of sets, then click "Add package": free equipment in the time window is chosen for you, and shortages are reported at once.',
  'Hoặc chọn từng thiết bị': 'Or pick items one by one',
  'Tìm theo mã, serial, hãng. Thiết bị đang bận ở sự kiện khác trong cùng khung giờ không chọn được.':
    'Search by code, serial or brand. Equipment booked at another event in the same window cannot be picked.',
  'Tìm khách cũ hoặc thêm khách mới ngay tại đây.': 'Find an existing customer or add a new one right here.',
  'Vận chuyển, tiền cọc, giảm giá': 'Transport, deposit, discount',
  'Phí vận chuyển tự tính theo km và số chuyến. Tiền cọc gợi ý theo cài đặt. Giảm giá vượt hạn mức cần quản lý nhập PIN.':
    'Transport is calculated from distance and number of trips. The deposit is suggested from settings. Discounts above the limit need a manager PIN.',
  'Lưu báo giá hoặc đặt sự kiện': 'Save the quote or book the event',
  '"Lưu báo giá" để gửi khách xem trước (chưa giữ thiết bị). "Đặt sự kiện" giữ thiết bị ngay. Sau đó thu cọc ở chi tiết đơn.':
    '"Save quote" to send the customer a preview (equipment not held yet). "Book event" holds the equipment right away. Then take the deposit on the order page.',
  // Tour: Giao lắp
  'Lịch giao lắp – thu hồi': 'Setup and recovery schedule',
  'Giao lắp': 'Setup',
  'Việc của đội kỹ thuật theo ngày, đánh dấu xong, xuất Excel.': 'Crew jobs by day, mark done, export to Excel.',
  'Lịch việc theo ngày': 'Jobs by day',
  'Giao lắp, vận hành, tháo dỡ thu hồi của mọi sự kiện. Lọc theo khoảng ngày và đội kỹ thuật. Lên lịch việc ở chi tiết từng đơn.':
    'Setup, operation and teardown for every event. Filter by date range and crew. Schedule jobs on each order page.',
  'Việc trong ngày': "The day's jobs",
  'Mỗi dòng ghi giờ, sự kiện, đội, xe, số người và tiền công. Việc chưa có đội hoặc xe được đánh dấu để phân công.':
    'Each row shows the time, event, crew, vehicle, headcount and labour cost. Jobs without a crew or vehicle are flagged for assignment.',
  'Đánh dấu xong': 'Mark as done',
  'Đội kỹ thuật bấm "Xong" khi làm xong việc, ngay trên điện thoại.': 'The crew clicks "Done" when a job is finished, right from a phone.',
  'Xuất Excel': 'Export to Excel',
  'Gửi lịch tuần cho đội kỹ thuật.': "Send the week's schedule to your crews.",
  // Tour: Đơn sự kiện
  'Thực hiện và thanh toán sự kiện': 'Running and settling an event',
  'Đơn sự kiện': 'Event orders',
  'Xuất kho giao lắp, nghiệm thu, thu hồi, đối soát, thu tiền, quyết toán.': 'Dispatch and setup, sign-off, recovery, reconciliation, payment, settlement.',
  'Tìm đơn sự kiện': 'Find an event order',
  'Tìm theo số hợp đồng, tên sự kiện, địa điểm, khách, serial; lọc theo trạng thái, chi nhánh, ngày.':
    'Search by contract number, event name, venue, customer or serial; filter by status, branch and date.',
  'Mở một đơn': 'Open an order',
  'Bấm một dòng để mở. Hướng dẫn sẽ tự đi tiếp khi chi tiết đơn hiện ra.': 'Click a row to open it. The guide continues once the order details appear.',
  'Sự kiện và giờ khóa thiết bị': 'Event and equipment hold',
  'Giờ diễn ra (tính tiền) và khung khóa thiết bị (giao lắp → thu hồi), trạng thái nghiệm thu.':
    'Event hours (billed) and the equipment hold window (setup → recovery), plus sign-off status.',
  'Các bước của đơn': 'Order steps',
  'Nút chính đổi theo trạng thái: Xác nhận đặt → Xuất kho, giao lắp → Nghiệm thu với khách → Thu hồi → Quyết toán & đóng đơn. In báo giá, hợp đồng ở đây.':
    'The main button follows the status: Confirm booking → Dispatch and set up → Sign off with customer → Recover → Settle and close. Print the quote or contract here.',
  'Lên lịch đội và xe': 'Schedule crews and vehicles',
  'Thêm việc giao lắp, vận hành, tháo dỡ thu hồi; chọn đội, xe và số ca. Trùng giờ thì máy chặn.':
    'Add setup, operation and teardown jobs; pick the crew, vehicle and number of shifts. Overlaps are blocked.',
  'Đối soát sau thu hồi': 'Reconcile after recovery',
  'Xuất kho = về tốt + hỏng + mất + còn ở sự kiện. Mất hay hỏng tự tính bồi thường theo giá đã chốt.':
    'Dispatched = returned good + damaged + lost + still on site. Loss or damage is charged at the locked-in price.',
  'Thu cọc, thu tiền': 'Take deposits and payments',
  'Thu cọc khi đặt, thu tiền khi quyết toán; tiền mặt, chuyển khoản VietQR hoặc thẻ. Cần mở ca trước.':
    'Take the deposit when booking and payment at settlement; cash, VietQR transfer or card. A shift must be open first.',
  'Phiếu thu / chi': 'Receipts and payouts',
  'Mọi khoản cọc, thanh toán, hoàn tiền của đơn. Đơn đã đóng chỉ điều chỉnh bằng chứng từ.':
    'Every deposit, payment and refund on the order. Closed orders can only be adjusted with a document.',
  // Tour: Bảo dưỡng & sửa chữa
  'Bảo dưỡng và sửa chữa': 'Maintenance and repairs',
  'Bảo dưỡng & sửa chữa': 'Maintenance & repairs',
  'Lập phiếu bảo dưỡng, sửa chữa, kiểm định; thiết bị đang làm bị khóa lịch; phiếu định kỳ tự lập khi đến hạn.':
    'Create maintenance, repair and inspection work orders; equipment in the workshop is blocked on the calendar; routine work orders are created automatically when due.',
  'Lập phiếu': 'New work order',
  'Chọn thiết bị (hàng số lượng thì nhập số đơn vị đưa đi sửa), loại việc, thời gian bắt đầu và dự kiến xong, thợ và chi phí dự kiến. Khoảng thời gian này được giữ trên lịch nên không ai đặt trùng được.':
    'Pick the equipment (for quantity items, enter how many units go in), the type of work, start and expected finish, the technician and the estimated cost. That time is held on the calendar so nobody can book over it.',
  'Lọc phiếu': 'Filter work orders',
  'Mặc định chỉ hiện phiếu chưa xong. Lọc theo trạng thái hoặc loại phiếu: định kỳ, sửa chữa, kiểm định, bảo trì tại sự kiện.':
    'By default only unfinished work orders show. Filter by status or type: routine, repair, inspection, on-site at an event.',
  'Theo dõi phiếu': 'Track work orders',
  'Phiếu ghi tự động là do máy đến hạn theo giờ máy hoặc ngày; phiếu bảo trì tại sự kiện có mã đơn để mở lại đơn. Bấm Bắt đầu khi đưa máy đi làm: thiết bị bị khóa, không đặt hay giao được. Không làm nữa thì Hủy kèm lý do.':
    'Work orders marked automatic were created because the equipment reached its due hours or date; on-site work orders carry the rental code so you can reopen the rental. Click Start when the equipment goes in: it is locked and cannot be booked or delivered. Cancel one you no longer need, with a reason.',
  'Hoàn tất phiếu': 'Complete the work order',
  'Làm xong bấm Hoàn tất, nhập tiền công, phụ tùng, giờ máy lúc xong và số hỏng không sửa được. Thiết bị sẵn sàng cho thuê lại; chi phí bảo dưỡng được trừ khi tính lãi trong Báo cáo.':
    'When done, click Complete and enter labour, parts, the hour meter reading and any units that could not be repaired. The equipment is available again; maintenance costs are deducted when Reports calculate profit.',
  // Tour: Báo cáo
  'Báo cáo': 'Reports',
  'Lãi từng sự kiện, hiệu quả thiết bị, doanh thu, công nợ; xuất Excel.': 'Profit per event, equipment performance, revenue, debt; Excel export.',
  'Khoảng ngày và chi nhánh': 'Date range and branch',
  'Chọn hôm nay, 7 ngày, tháng này hoặc khoảng tùy ý.': 'Pick today, 7 days, this month or any range.',
  'Lãi thật': 'Real profit',
  'Doanh thu ghi nhận khi thu hồi đủ thiết bị, trừ chi phí đội, xe và bảo dưỡng.': 'Revenue is recognised once all equipment is back, minus crew, vehicle and maintenance costs.',
  'Các loại báo cáo': 'Report types',
  'Lãi từng sự kiện, hiệu quả từng tài sản, doanh thu theo ngày, công nợ khách hàng.': 'Profit per event, performance per asset, revenue by day, customer debt.',
  'Xuất Excel / CSV': 'Export to Excel / CSV',
  'Tải báo cáo về máy để gửi kế toán hoặc lưu trữ.': 'Download reports for your accountant or your records.',
  // Hành trình
  'Hướng dẫn đầy đủ': 'Complete walkthrough',
  'Đi lần lượt qua các màn chính, từ chuẩn bị kho thiết bị tới báo giá, giao lắp, thu hồi, thanh toán và báo cáo.':
    'Goes through the main screens in order, from preparing your equipment to quoting, setup, recovery, payment and reports.',
  'Tổng quan': 'Overview',
  'Cài đặt': 'Settings',
  'Tiếp: {screen} →': 'Next: {screen} →',
  'Màn {screen}/{screens} · Bước {current}/{total}': 'Screen {screen}/{screens} · Step {current}/{total}',
  'Bỏ qua': 'Skip',
  'Dừng hướng dẫn': 'Stop the guide',
  'Xem toàn bộ từ đầu': 'Start from the beginning',
  'Tiếp tục từ chỗ dừng': 'Continue where you left off',
  'Đang dừng ở: {screen}': 'Stopped at: {screen}',
  'Từ màn này đến hết': 'From this screen to the end',
  'Chỉ màn này': 'This screen only',
  'Hướng dẫn theo từng màn': 'Guides by screen',
  'Xem lại một màn riêng lẻ.': 'Replay a single screen.',
  'Chạy liền mạch qua {n} màn; màn tài khoản của bạn không dùng sẽ tự bỏ qua.': 'Runs through {n} screens in one go; screens your account cannot use are skipped.',
};

export default en;
