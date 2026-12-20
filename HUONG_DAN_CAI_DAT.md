# Hướng dẫn cài đặt máy chủ kho bản đồ (tài khoản dùng chung Metro Simulation)

Trang bản đồ trên GitHub Pages ai cũng xem được. Đăng nhập dùng **chung tài khoản với phần mềm Metro Simulation**:
cùng tên đăng nhập, cùng mật khẩu, cùng vai trò. Đổi mật khẩu hay khoá tài khoản ở phần mềm nào cũng áp dụng cho cả hai.

Cần cài thêm **một máy chủ kho bản đồ** (Google Apps Script) để lưu các bản đồ được tải lên.
Máy chủ này **không lưu tài khoản**: khi có người tải lên, nó hỏi máy chủ Metro Simulation xem người đó là ai, vai trò gì.
Máy chủ và Google Sheet của Metro Simulation **giữ nguyên, không phải sửa gì**.

Mọi bước làm trên trình duyệt Chrome, không cần cài phần mềm, không cần gõ lệnh. Khoảng 10 phút, làm một lần.

---

## Bước 1. Tạo Google Sheet kho bản đồ

1. Mở Chrome, vào **https://sheets.google.com**. Kiểm tra góc trên bên phải đang đăng nhập
   **tunglh.mrb@gmail.com**; nếu chưa đúng: bấm ảnh đại diện → chọn đúng tài khoản.
2. Bấm ô **Trống** (dấu + nhiều màu) để tạo bảng tính mới.
   *Tạo bảng tính MỚI, không dùng bảng tính tài khoản của Metro Simulation.*
3. Bấm chữ **Bảng tính không có tiêu đề** ở góc trên bên trái, đặt tên `MRB Ban do - Kho du lieu`, nhấn Enter.

## Bước 2. Dán mã máy chủ

1. Trên thanh menu của bảng tính, bấm **Tiện ích mở rộng** → **Apps Script**
   (giao diện tiếng Anh: **Extensions** → **Apps Script**). Một thẻ mới mở ra.
2. Ở thẻ mới, bấm chữ **Dự án không có tiêu đề** ở góc trên bên trái, đặt tên `MRB Ban do - May chu kho`, bấm **Đổi tên**.
3. Mở thêm một thẻ trình duyệt, vào:
   **https://github.com/Lehtung/HanoiMetroNetwork/blob/main/apps-script/Code.gs**
   Bấm nút **Copy raw file** (biểu tượng hai tờ giấy chồng nhau, phía trên bên phải khung mã).
4. Quay lại thẻ Apps Script. Bấm vào khung soạn mã của `Code.gs`, nhấn **Ctrl + A** rồi **Delete**,
   rồi **Ctrl + V** để dán mã.
5. Nhấn **Ctrl + S** (hoặc biểu tượng đĩa mềm 💾) để lưu.

*Dòng `const METRO_API_URL = '…'` ở đầu mã đã điền sẵn địa chỉ máy chủ Metro Simulation hiện tại
(lấy từ `js/khung/cau-hinh.js` của kho Metro_Simulation).*

## Bước 3. Khởi tạo và cấp quyền

1. Quay lại thẻ Google Sheet, nhấn **F5**. Đợi vài giây, trên thanh menu xuất hiện mục **Bản đồ MRB**.
2. Bấm **Bản đồ MRB** → **1. Khởi tạo bảng tính**.
3. Lần đầu Google hỏi quyền:
   - Bấm **Tiếp tục** → chọn **tunglh.mrb@gmail.com**.
   - Nếu hiện "Google chưa xác minh ứng dụng này": bấm **Nâng cao** (Advanced) →
     **Truy cập MRB Ban do - May chu kho (không an toàn)** → **Cho phép** (Allow).
   - Danh sách quyền có "Kết nối với dịch vụ bên ngoài": đó là để hỏi máy chủ Metro Simulation về tài khoản.
4. Bấm lại **Bản đồ MRB** → **1. Khởi tạo bảng tính**. Thông báo "Đã khởi tạo xong" hiện ra;
   bảng tính có 2 tab **LopBanDo**, **NhatKy**; Google Drive có thêm thư mục **MRB_BanDo_DuLieu**.
5. Bấm **Bản đồ MRB** → **2. Kiểm tra kết nối máy chủ Metro Simulation**.
   Thông báo "Kết nối được máy chủ Metro Simulation" kèm số bản là đúng.

## Bước 4. Triển khai thành Ứng dụng web

1. Sang thẻ Apps Script, bấm nút xanh **Triển khai** (Deploy) ở góc trên bên phải → **Tùy chọn triển khai mới** (New deployment).
2. Cạnh chữ *Chọn loại*, bấm **bánh răng ⚙** → **Ứng dụng web** (Web app).
3. Điền:
   - **Nội dung mô tả**: `Kho ban do 2.0.0`
   - **Thực thi với tư cách** (Execute as): **Tôi (tunglh.mrb@gmail.com)**
   - **Người có quyền truy cập** (Who has access): **Bất kỳ ai** (Anyone)
4. Bấm **Triển khai** (Deploy). Màn hình hiện **URL ứng dụng web** dạng
   `https://script.google.com/macros/s/AKfy…/exec` → bấm **Sao chép** (Copy).

*Kiểm tra:* dán URL vào một thẻ mới, nhấn Enter. Trang hiện chữ có
`"ung_dung":"Kho bản đồ quy hoạch 5 tuyến ĐSĐT Hà Nội"` là máy chủ đã chạy.

## Bước 5. Khai báo địa chỉ máy chủ trên GitHub

1. Vào **https://github.com/Lehtung/HanoiMetroNetwork/blob/main/js/cau-hinh.js**.
2. Bấm biểu tượng **bút chì ✏** (Edit this file) ở góc trên bên phải khung mã.
3. Ở dòng `API_URL: '',` dán URL vừa sao chép vào giữa hai dấu nháy đơn:
   `API_URL: 'https://script.google.com/macros/s/AKfy…/exec',`
   *Dòng `API_TAI_KHOAN` (máy chủ Metro Simulation) đã điền sẵn, giữ nguyên.*
4. Bấm **Commit changes…** → **Commit changes**. Đợi 1–2 phút.

## Bước 6. Nạp bản đồ lần đầu

Dữ liệu tuyến không để trên GitHub, nên lần đầu máy chủ chưa có bản đồ (trang hiện bản đồ trống).

1. Mở **https://lehtung.github.io/HanoiMetroNetwork/**, nhấn **Ctrl + F5**, đăng nhập bằng tài khoản **Quản trị** hoặc **Biên tập**.
2. Ở bảng bên trái, mục **Quản lý dữ liệu**, bấm **⬆ Cập nhật 5 tuyến từ file DXF**.
3. Ô **1. Chọn file**: chọn file bản đồ gốc `Ban_do_5_tuyen_goc.geojson` (đã có sẵn tuyến, ga, hình ga và ranh giới
   xã, phường theo hồ sơ) → bấm **Xem trước**. Hoặc chọn file DXF bản vẽ tổng hợp → chọn layer → **Chuyển đổi và xem trước**.
4. Kiểm tra trên bản đồ, bấm **Lưu lên máy chủ** ở thanh màu vàng phía trên → đặt tên → **Lưu**.
5. Bản đồ được lưu thành file trong thư mục **MRB_BanDo_DuLieu** trên Google Drive; mọi người đăng nhập sau đó đều thấy bản này.

Khi cập nhật từ DXF lần sau, ranh giới xã, phường theo hồ sơ của bản đồ đang dùng được giữ lại tự động.

## Vai trò (theo Metro Simulation)

| Vai trò | Trên trang bản đồ |
|---|---|
| Chỉ xem và tính toán (`xem`) | Đăng nhập được, xem bản đồ; **không** tải lên |
| Biên tập dữ liệu, thông số (`bien_tap`) | Tải bản đồ 5 tuyến mới từ DXF, thêm lớp phụ, xoá lớp phụ do mình tải |
| Quản trị (`quan_tri`) | Mọi việc trên + xoá mọi lớp phụ, chọn phiên bản bản đồ chính, quản trị tài khoản, xem nhật ký |

Người không đăng nhập vẫn xem được bản đồ và các lớp phụ.

## Quản lý tài khoản và mật khẩu

- Tài khoản, mật khẩu, mật khẩu tạm, bắt buộc đổi mật khẩu lần đầu, tạm khoá khi nhập sai: **do máy chủ Metro Simulation lo**,
  y như khi dùng Metro Simulation.
- Quản trị viên quản lý tài khoản ở **một trong hai nơi**, kết quả như nhau:
  - trong Metro Simulation: trình đơn tài khoản → Quản trị;
  - trên trang bản đồ: **👥 Quản trị tài khoản (chung Metro Simulation)** — tạo tài khoản, đặt lại mật khẩu,
    khoá / mở khoá, đổi vai trò, xem **Nhật ký tài khoản** (của Metro Simulation) và **Nhật ký bản đồ** (tải lên, xoá, chọn phiên bản).
- Máy chủ kho bản đồ nhớ kết quả kiểm tra tài khoản **10 phút**: sau khi khoá tài khoản hay đổi vai trò,
  quyền tải bản đồ lên của người đó đổi theo trong tối đa 10 phút (đăng nhập, đổi mật khẩu thì có hiệu lực ngay).
- Đăng nhập trên trang bản đồ và Metro Simulation dùng chung mã phiên trong cùng một thẻ trình duyệt.

## Dữ liệu được lưu ở đâu

- File DXF được đọc và chuyển đổi **ngay trên máy người tải**; chỉ kết quả (GeoJSON, vài trăm KB) gửi lên.
- Mỗi lần tải lên tạo một file trong thư mục Drive **MRB_BanDo_DuLieu** và một dòng ở tab **LopBanDo**.
- Bản đồ 5 tuyến giữ **mọi phiên bản**: quản trị viên vào **🕘 Phiên bản bản đồ chính** để quay lại bản cũ.
- Xoá lớp phụ chuyển file vào Thùng rác Drive (khôi phục được trong 30 ngày).

## Khi Metro Simulation đổi địa chỉ máy chủ

Nếu Metro Simulation cập nhật bằng **Quản lý các bản triển khai → Phiên bản mới** thì địa chỉ giữ nguyên, không phải làm gì.
Nếu tạo **triển khai mới** (địa chỉ khác) thì sửa ở hai chỗ:
1. Apps Script kho bản đồ: dòng `METRO_API_URL` ở đầu `Code.gs` → Ctrl + S → **Triển khai** → **Quản lý các bản triển khai**
   → bút chì ✏ → **Phiên bản: Phiên bản mới** → **Triển khai**.
2. GitHub: dòng `API_TAI_KHOAN` trong `js/cau-hinh.js` (sửa như Bước 5).

## Khi sửa mã máy chủ kho bản đồ sau này

Dán mã mới vào Apps Script → **Ctrl + S** → **Triển khai** → **Quản lý các bản triển khai** (Manage deployments)
→ bút chì ✏ → ô **Phiên bản** chọn **Phiên bản mới** (New version) → **Triển khai**. URL giữ nguyên.

## Gặp lỗi

| Hiện tượng | Cách xử lý |
|---|---|
| "Chưa cấu hình địa chỉ máy chủ kho bản đồ (API_URL)" | Làm lại Bước 5, URL phải kết thúc bằng `/exec` |
| Đăng nhập được nhưng tải lên báo "Không kiểm tra được tài khoản với máy chủ Metro Simulation" | Mở Google Sheet kho bản đồ → **Bản đồ MRB** → **2. Kiểm tra kết nối**; nếu lỗi, kiểm tra dòng `METRO_API_URL` |
| "Tài khoản "chỉ xem" không tải bản đồ lên được" | Quản trị viên đổi vai trò sang Biên tập (có hiệu lực sau tối đa 10 phút) |
| "Không kết nối được máy chủ" / lỗi 404 sau khi đã thử lại | Chrome → Cài đặt → Quyền riêng tư và bảo mật → Cookie của bên thứ ba → cho phép `[*.]googleusercontent.com` và `[*.]google.com`; hoặc mở trang bằng cửa sổ ẩn danh |
| Menu **Bản đồ MRB** không hiện | Nhấn F5 ở thẻ Google Sheet; kiểm tra đã lưu mã ở Bước 2.5 |
