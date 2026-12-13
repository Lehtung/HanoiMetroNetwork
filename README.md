# Bản đồ quy hoạch 5 tuyến đường sắt đô thị Hà Nội

Bản đồ web tương tác thể hiện hướng tuyến và nhà ga của **Tuyến 1, 2, 8, 10, 14**.
Xem tại: **https://lehtung.github.io/HanoiMetroNetwork/**

## Tính năng

**Xem bản đồ (ai cũng dùng được)**
- Bật/tắt từng tuyến; Hiện tất cả / Ẩn tất cả / Xem toàn bộ; ⌖ phóng tới tuyến; ▾ danh sách ga.
- Nền bản đồ giống app Metro Simulation (Esri ArcGIS Online, không cần khoá API):
  Bản đồ nền, Nền sáng, Nền tối, Ảnh vệ tinh (kèm tên đường, địa danh), Nền địa hình, Không nền, Nền tự khai.
- Nút **⛶ Toàn màn hình** và **◧ Ẩn/hiện bảng điều khiển** ở góc trên bên trái bản đồ.
- Bấm ga xem toạ độ VN-2000, WGS84, mở trên Google Maps; ô Tìm ga theo mã.
- Bật/tắt các lớp bản đồ phụ đã được tải lên.

**Sau khi đăng nhập**
- **Cập nhật 5 tuyến từ file DXF**: chọn file DXF bản vẽ tổng hợp → trang tự tách tim tuyến và nhà ga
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
| `data/metro.js`, `data/metro.geojson` | Dữ liệu gốc kèm trang (dùng khi chưa có bản trên máy chủ) |
| `tools/` | Mã Python dùng để tạo dữ liệu gốc |

## Cách tách tuyến từ DXF
1. Tim tuyến lấy từ layer `C-ROAD-CNTR-N` (Tuyến 1, 2, 8, 10) và `RG toankhu` (Tuyến 14); chọn lại được khi tải lên.
2. Mã ga lấy từ chữ dạng S1.xx, S2.xx, S8.xx, S8B.xx, S10.xx, S14.xx; ga được gắn lên tim tuyến gần nhất (trong 450 m).
   Ga có hậu tố chữ của Tuyến 1 (S1.16A…S1.28A) là nhánh phía Bắc.
3. Thứ tự ga xếp theo vị trí thực tế, nên ga bổ sung kiểu S2.01A, S2.24A tự vào đúng chỗ.
4. Toạ độ VN-2000 Hà Nội (kinh tuyến trục 105°00', múi 3°, k = 0,9999) chuyển sang WGS84 bằng
   7 tham số theo Quyết định 05/2007/QĐ-BTNMT.

Chỗ nào bản vẽ không có tim tuyến liền giữa hai ga thì bản đồ vẽ nét đứt và ghi chú ở phần "Lưu ý" khi tải lên.
