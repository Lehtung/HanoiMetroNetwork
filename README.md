# Bản đồ quy hoạch 5 tuyến đường sắt đô thị Hà Nội

Bản đồ web tương tác thể hiện hướng tuyến và nhà ga của **Tuyến 1, 2, 8, 10, 14**.
Xem tại: **https://lehtung.github.io/HanoiMetroNetwork/**

## Tính năng

**Phải đăng nhập mới xem được bản đồ.** Mở trang chỉ thấy hộp đăng nhập (tài khoản Metro Simulation, mọi vai trò);
**dữ liệu tuyến, nhà ga, hình ga và ranh giới xã, phường theo hồ sơ không để trên GitHub** mà lưu trên máy chủ kho bản đồ
(Google Drive của tài khoản chạy Apps Script); máy chủ (từ bản 2.1.0) chỉ gửi bản đồ cho người đã đăng nhập.
Lần đầu: quản trị viên nạp bản đồ bằng **⬆ Cập nhật 5 tuyến từ file DXF** (chọn file DXF hoặc file bản đồ `.geojson`).

**Xem bản đồ (mọi tài khoản, kể cả "chỉ xem")**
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
- **Cập nhật 5 tuyến từ file DXF**: chọn file DXF bản vẽ tổng hợp → trang tự tách tim tuyến, nhà ga và
  **hình vẽ mặt bằng ga** (chọn layer, bung cả khối lồng nhau), gán tên xã, phường cho ga
  → xem trước trên bản đồ → lưu lên máy chủ. Mọi phiên bản đều được giữ lại.
- **Thêm lớp bản đồ phụ** từ DXF (chọn layer), GeoJSON hoặc KML: ranh GPMB, quy hoạch, depot…
- Quản trị viên: chọn phiên bản bản đồ chính, tạo / khoá / đặt lại mật khẩu tài khoản, xem nhật ký.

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
