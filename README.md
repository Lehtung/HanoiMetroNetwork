# Bản đồ quy hoạch 5 tuyến đường sắt đô thị Hà Nội

Bản đồ web tương tác thể hiện hướng tuyến và nhà ga của **Tuyến 1, 2, 8, 10, 14**.
Xem tại: **https://lehtung.github.io/HanoiMetroNetwork/**

## Nhận diện MRB

Giao diện và logo giống phần mềm Quản lý Hợp đồng MRB: logo **img/logo-mrb.png**, màu xanh đo từ logo (#438C44, #82C040) — sửa ở js/cau-hinh.js, mục THEME.
Hình đại diện người dùng (góc phải thanh tiêu đề) mở menu: Đổi mật khẩu, Quản trị hệ thống (tài khoản Quản trị), Đăng xuất.

## Tính năng

**Phải đăng nhập mới xem được bản đồ.** Mở trang chỉ thấy hộp đăng nhập (tài khoản Metro Simulation, mọi vai trò);
**dữ liệu tuyến, nhà ga, hình ga và ranh giới xã, phường theo hồ sơ không để trên GitHub** mà lưu trên máy chủ kho bản đồ
(Google Drive của tài khoản chạy Apps Script); máy chủ (từ bản 2.1.0) chỉ gửi bản đồ cho người đã đăng nhập.
Lần đầu: quản trị viên nạp bản đồ bằng **⬆ Cập nhật dữ liệu tuyến** (chọn file DXF hoặc file bản đồ `.geojson`).

**Xem bản đồ (mọi tài khoản, kể cả "chỉ xem")**
- **Tìm ga, địa điểm** (đầu bảng bên trái): mã ga, tên xã/phường, tên địa điểm hoặc địa chỉ (OpenStreetMap – Nominatim,
  chỉ gửi khi nhấn Enter, tối đa 1 lần/giây), toạ độ WGS84 (`21.0285, 105.8542`) hoặc VN-2000 (`586000 2324500`).
  Bảng thông tin điểm: xã/phường, toạ độ WGS84 và VN-2000, 3 ga gần nhất, khoảng cách tới tim từng tuyến, liên kết Google.
  **Bấm chuột phải** lên bản đồ để xem thông tin một điểm bất kỳ.
- **Dán link Google Maps** vào ô tìm (link đầy đủ hoặc link chia sẻ rút gọn `maps.app.goo.gl/…`; link rút gọn do máy chủ
  kho bản đồ từ bản 2.2.0 mở hộ) → ghim đúng vị trí địa điểm. Ô tìm cũng nhận độ-phút-giây `21°01'42.6"N 105°51'15.1"E`.
- **Xuất thông tin ga** (nút dưới "Xuất file KML"): báo cáo thống kê ga toàn mạng lưới ra Excel: số ga, ga trung chuyển, khoảng cách ga trung bình /
  lớn nhất / nhỏ nhất từng tuyến và toàn mạng (đo dọc tim tuyến), kèm các trang Khoảng cách ga, Ga trung chuyển, Danh sách ga;
  tiếng Việt hoặc tiếng Anh; file .xlsx tạo ngay trên trình duyệt (js/xlsx-writer.js), bảng tổng hợp dùng công thức Excel.
- **Depot** (bật/tắt ở mục Hiển thị): 12 depot và các đường vào depot theo 5 file HTML so sánh hướng tuyến, tô màu theo
  phương án (cam: cả hai PA, tím: chỉ QH 1/2000 đã duyệt, xanh ngọc: PA điều chỉnh/đề xuất); bấm để xem diện tích, xã/phường.
  Tìm được depot theo tên trong ô tìm.
- **Mặt bằng depot** (bật/tắt ở mục Hiển thị; phóng xa chỉ hiện khung bao và tên từng khu, từ mức 11 hiện nét chi tiết): hình vẽ trên layer **Depots** của bản vẽ DXF
  (chọn layer ở bước 4 khi cập nhật bản đồ từ DXF), mỗi nét được gắn tên depot theo hồ sơ ở gần.
- **📍 Tìm theo toạ độ**: một điểm hoặc dán danh sách nhiều điểm (từ Excel), hệ WGS84 hoặc VN-2000 với lựa chọn
  kinh tuyến trục (105°00' Hà Nội, 105°30' Bắc Ninh, …, múi 3° hoặc 6°).
- **📏 Đo khoảng cách** và **⬠ Đo diện tích** (hai nút trên bản đồ): bấm lần lượt các điểm (bắt dính vào ga khi bấm gần ga),
  bấm đúp / Enter / Xong để kết thúc. Mỗi lần đo thành một đối tượng nằm lại trên bản đồ và trong danh sách "Đã đo";
  bấm vào đối tượng (trên bản đồ hoặc trong danh sách) để chọn rồi **Xoá đối tượng đã chọn** (hoặc phím Delete, hoặc 🗑).
- Bật/tắt từng tuyến; Hiện tất cả / Ẩn tất cả / Xem toàn bộ; ⌖ phóng tới tuyến; ▾ danh sách ga.
- Nền bản đồ giống app Metro Simulation (Esri ArcGIS Online, không cần khoá API):
  Bản đồ nền, Nền sáng, Nền tối, Ảnh vệ tinh (kèm tên đường, địa danh), Nền địa hình, Không nền, Nền tự khai.
- Nút **⛶ Toàn màn hình** và **◧ Ẩn/hiện bảng điều khiển** ở góc trên bên trái bản đồ.
- **Hình vẽ mặt bằng ga** (khung ga trong bản vẽ, kể cả nét nằm trong khối/block) hiện trên tuyến khi phóng to.
- **Địa danh hành chính**: mỗi ga có tên xã, phường (đơn vị mới từ 01/7/2025, ghi chú nếu ga nằm giáp ranh);
  lớp **ranh giới xã, phường** theo hồ sơ hướng tuyến 5 tuyến (67 xã, phường dọc tuyến, có tên trên bản đồ) hoặc toàn bộ
  126 xã, phường Hà Nội; đường ranh giới TP Hà Nội; tên xã, phường hiện ngay cạnh mã ga (tuỳ chọn);
  tìm ga theo mã hoặc theo tên xã, phường (gõ không dấu cũng được).
- **Google**: bấm ga để mở Street View, Google Earth, Google Maps tại ga; nút 🚶 xem Street View tại điểm bất kỳ;
  tải **KML** để mở trong Google Earth. Có khoá Google Maps Platform thì thêm nền **ảnh vệ tinh Google**
  và **Street View ngay trong trang** — xem **[HUONG_DAN_GOOGLE.md](HUONG_DAN_GOOGLE.md)**.
- Bật/tắt các lớp bản đồ phụ đã được tải lên.

**Tài khoản Biên tập, Quản trị**
- **Cập nhật dữ liệu tuyến**: chọn file DXF bản vẽ tổng hợp → trang tự tách tim tuyến, nhà ga và
  **hình vẽ mặt bằng ga** (chọn layer, bung cả khối lồng nhau), gán tên xã, phường cho ga
  → xem trước trên bản đồ → lưu lên máy chủ. Mọi phiên bản đều được giữ lại.
- **🚉 Đặt thêm ga từ file DXF**: chọn file DXF có một hoặc nhiều hình mặt bằng ga (toạ độ riêng hoặc VN-2000, đơn vị mét
  hoặc milimét). Trang chọn sẵn các layer tên **Ga**, **Nhà ga**, **Station** (không có thì layer có chữ Ga / Station trong tên; đổi được), tách từng hình ga: **mỗi layer một ga**
  hoặc **gom theo cụm nét vẽ** (tự chọn cách phù hợp, bỏ khung tên), hiện danh sách kèm hình thu nhỏ để chọn. Bản vẽ theo
  VN-2000 (kể cả bản vẽ tổng thể, vd layer "block ga") được tách thành từng ga và gợi ý ga có sẵn ở gần (trong 500 m).
  Đặt vào **vị trí một ga có sẵn** (thay hình mặt bằng cũ) hoặc **theo toạ độ** (VN-2000, WGS84 hoặc bấm trên bản đồ; thêm
  ga mới, tự bám tim tuyến gần nhất). Hình ga được xoay cho hướng chính (ke ga, đường ray) trùng hướng tuyến tại chỗ đặt;
  sau đó chỉnh được trong khung bên phải: xoay 180°, xoay thêm từng độ, dời dọc/ngang tuyến, kéo chấm tâm ga. Đặt xong một
  hoặc nhiều ga, bấm **Xong, xem trước để lưu** rồi **Lưu lên máy chủ** như khi cập nhật dữ liệu tuyến.
- **Thêm lớp bản đồ phụ** từ DXF (chọn layer), GeoJSON hoặc KML: ranh GPMB, quy hoạch, depot…
- Quản trị viên: chọn phiên bản bản đồ chính, tạo / khoá / đặt lại mật khẩu tài khoản, xem nhật ký.
- Đang xem trước bản đồ chuyển từ DXF: nút **⚙ Chọn lại layer** trên thanh vàng mở lại hộp chọn layer (giữ file và lựa chọn cũ)
  để thêm, bỏ layer rồi **Cập nhật xem trước** — không phải đọc lại file; nếu giữ nguyên layer tim tuyến thì hướng tuyến
  được dùng lại, chỉ tách lại hình ga/depot nên gần như tức thì.
- **🔍 Tìm layer có nét vẽ quanh ga** (bước 3 khi đọc DXF): dò các layer có nét vẽ trong 300 m quanh các ga, đưa lên đầu
  danh sách kèm số ga, số nét; nút **✓ Chọn các layer gợi ý** chọn nhanh các layer giống hình vẽ ga (bỏ qua layer nền).
- Khi xem trước, bảng thông tin của ga có **🔍 Layer có nét vẽ quanh ga này**: liệt kê layer quanh riêng ga đó (150/300/500 m),
  đánh dấu thêm rồi **Cập nhật xem trước** — tiện khi hình vẽ một ga hiện chưa đủ.

**Tài khoản dùng chung với phần mềm Metro Simulation**: đăng nhập, đổi mật khẩu, quản trị tài khoản gọi thẳng
máy chủ Metro Simulation; vai trò Chỉ xem / Biên tập / Quản trị giữ nguyên. Máy chủ kho bản đồ (Apps Script riêng)
chỉ lưu các lớp bản đồ và hỏi lại máy chủ Metro Simulation để kiểm tra mã phiên khi có người tải lên.
Cài đặt máy chủ kho bản đồ: xem **[HUONG_DAN_CAI_DAT.md](HUONG_DAN_CAI_DAT.md)**.

## Cấu trúc thư mục

| Đường dẫn | Nội dung |
|---|---|
| `index.html` | Trang bản đồ (Leaflet 1.9.4) |
| `js/cau-hinh.js` | **Tệp duy nhất cần sửa khi triển khai**: địa chỉ máy chủ kho bản đồ (`API_URL`) và máy chủ tài khoản Metro Simulation (`API_TAI_KHOAN`) |
| `js/app.js` | Logic trang: bản đồ, lớp phụ, đăng nhập, tải lên, quản trị |
| `js/api.js` | Gọi hai máy chủ Apps Script (tự thử lại khi đường truyền trục trặc) |
| `js/dxf-convert.js` | Đọc DXF, tách 5 tuyến, chuyển layer thành lớp phụ |
| `js/vn2000.js` | Đổi toạ độ VN-2000 → WGS84 |
| `js/convert-worker.js` | Chạy chuyển đổi DXF ở luồng riêng để trang không bị treo |
| `apps-script/Code.gs` | Mã máy chủ kho bản đồ dán vào Google Apps Script |
| `data/wards.js` | Ranh giới 126 xã, phường Hà Nội từ 01/7/2025 (dữ liệu công khai; nạp khi chọn nguồn "Toàn thành phố") |
| *(máy chủ)* | Bản đồ chính: tuyến, ga, tên xã/phường, hình ga, ranh giới 67 xã, phường theo hồ sơ và ranh giới TP Hà Nội |
| `HUONG_DAN_GOOGLE.md` | Tạo khoá Google Maps Platform cho nền ảnh Google và Street View |
| `tools/` | Mã Python dùng để tạo dữ liệu gốc |

## Cách tách tuyến từ DXF
1. Tim tuyến lấy từ layer `C-ROAD-CNTR-N` (Tuyến 1, 2, 8, 10) và `RG toankhu` (Tuyến 14); chọn lại được khi tải lên.
2. Mã ga lấy từ chữ dạng S1.xx, S2.xx, S8.xx, S8B.xx, S10.xx, S14.xx; ga được gắn lên tim tuyến gần nhất (trong 450 m).
   Ga có hậu tố chữ của Tuyến 1 (S1.16A…S1.28A) là nhánh phía Bắc.
3. Thứ tự ga xếp theo vị trí thực tế, nên ga bổ sung kiểu S2.01A, S2.24A tự vào đúng chỗ.
4. Toạ độ VN-2000 Hà Nội (kinh tuyến trục 105°00', múi 3°, k = 0,9999) chuyển sang WGS84 bằng
   7 tham số theo Quyết định 05/2007/QĐ-BTNMT.

5. Hình vẽ mặt bằng ga: nét trên layer `block ga`, `!!! Nha Ga` (mặc định), kể cả trong khối, gắn vào ga gần nhất trong 400 m.
   Bản vẽ hiện có hình ga cho 97/184 ga; các ga Tuyến 8 và một phần Tuyến 1, 14 chưa có hình ga trong bản vẽ.
6. Tên xã, phường: ga nằm trong ranh giới nào thì lấy tên đơn vị đó. Nguồn chính là ranh giới trong 5 file HTML so sánh
   hướng tuyến (Tuyen1_QH_DaDuyet_DieuChinh, Tuyen2, Tuyến_8, Tuyen10_Cu_DieuChinh, Tuyến_14; Xref "RG xã phường").
   Toạ độ trong các file này là hệ toạ độ riêng của hình vẽ; đã nắn về VN-2000 bằng phép đồng dạng, dò theo vị trí ga và
   khớp với ranh giới chuẩn (sai lệch trung vị khoảng 6–17 m tuỳ tuyến). Ga ngoài phạm vi hồ sơ: ghi "Tỉnh Bắc Ninh"
   (Tuyến 1, theo hồ sơ) hoặc "Ngoài TP Hà Nội". Bộ 126 xã, phường dùng để đối chiếu: thanglequoc/vietnamese-provinces-database
   (MIT, dựng từ sapnhap.bando.com.vn). Công cụ dựng lại: `tools/route_wards/`.

Chỗ nào bản vẽ không có tim tuyến liền giữa hai ga thì bản đồ vẽ nét đứt và ghi chú ở phần "Lưu ý" khi tải lên.
