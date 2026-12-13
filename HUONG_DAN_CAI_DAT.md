# Hướng dẫn cài đặt máy chủ đăng nhập và tải bản đồ lên

Trang bản đồ trên GitHub Pages ai cũng xem được. Muốn có **đăng nhập**, **tải bản đồ lên**
và **quản lý tài khoản** thì phải cài một "máy chủ nhỏ" bằng Google Apps Script, gắn với một
Google Sheet trên tài khoản **tunglh.mrb@gmail.com**. Mọi bước dưới đây làm trên trình duyệt
(Chrome), không cần cài phần mềm, không cần gõ lệnh.

Toàn bộ khoảng 15 phút, chỉ làm một lần.

---

## Bước 1. Tạo Google Sheet quản lý

1. Mở Chrome, vào **https://sheets.google.com**. Kiểm tra góc trên bên phải đang đăng nhập
   **tunglh.mrb@gmail.com**. Nếu đang là tài khoản khác: bấm vào ảnh đại diện → chọn đúng tài khoản.
2. Bấm ô **Trống** (dấu + nhiều màu) để tạo bảng tính mới.
3. Bấm chữ **Bảng tính không có tiêu đề** ở góc trên bên trái, đặt tên: `MRB Ban do - Quan ly`, nhấn Enter.

## Bước 2. Dán mã máy chủ

1. Trên thanh menu của bảng tính, bấm **Tiện ích mở rộng** → **Apps Script**
   (giao diện tiếng Anh: **Extensions** → **Apps Script**). Một thẻ mới mở ra.
2. Ở thẻ mới, bấm chữ **Dự án không có tiêu đề** ở góc trên bên trái, đặt tên `MRB Ban do - May chu`, bấm **Đổi tên**.
3. Mở thêm một thẻ trình duyệt, vào địa chỉ:
   **https://github.com/Lehtung/HanoiMetroNetwork/blob/main/apps-script/Code.gs**
   Bấm nút **Copy raw file** (biểu tượng hai tờ giấy chồng nhau, phía trên bên phải khung mã).
4. Quay lại thẻ Apps Script. Bấm vào khung soạn mã của tệp `Code.gs`, nhấn **Ctrl + A** rồi **Delete**
   để xoá dòng mẫu `function myFunction()`, rồi nhấn **Ctrl + V** để dán mã vừa sao chép.
5. Nhấn **Ctrl + S** (hoặc biểu tượng đĩa mềm 💾) để lưu.

## Bước 3. Khởi tạo bảng tính và cấp quyền

1. Quay lại thẻ Google Sheet, nhấn **F5** để tải lại trang. Đợi vài giây, trên thanh menu xuất hiện
   mục mới **Bản đồ MRB** (bên phải mục *Trợ giúp*).
2. Bấm **Bản đồ MRB** → **1. Khởi tạo bảng tính**.
3. Lần đầu Google hỏi quyền:
   - Bấm **Tiếp tục** → chọn tài khoản **tunglh.mrb@gmail.com**.
   - Nếu hiện "Google chưa xác minh ứng dụng này": bấm **Nâng cao** (Advanced) →
     **Truy cập MRB Ban do - May chu (không an toàn)** → **Cho phép** (Allow).
     *Đây là mã của chính anh/chị nên Google chưa duyệt; mã chỉ đọc/ghi bảng tính này và thư mục dữ liệu bản đồ trên Drive.*
4. Bấm lại **Bản đồ MRB** → **1. Khởi tạo bảng tính** một lần nữa (lần trước chỉ để cấp quyền).
   Thông báo "Đã khởi tạo xong" hiện ra. Bảng tính có 3 tab: **NguoiDung**, **LopBanDo**, **NhatKy**,
   và Google Drive có thêm thư mục **MRB_BanDo_DuLieu**.

## Bước 4. Tạo tài khoản quản trị đầu tiên

1. Bấm **Bản đồ MRB** → **2. Tạo tài khoản quản trị**.
2. Nhập tên đăng nhập (chữ thường không dấu, ví dụ `tunglh`) → **OK**; nhập họ tên → **OK**.
3. Hộp thông báo hiện **mật khẩu tạm** (10 ký tự). **Chép lại ngay**: mật khẩu này chỉ hiện một lần.

Các tài khoản khác tạo trên trang bản đồ (Bước 7), không cần mở bảng tính.

## Bước 5. Triển khai thành Ứng dụng web

1. Sang thẻ Apps Script, bấm nút xanh **Triển khai** (Deploy) ở góc trên bên phải →
   **Tùy chọn triển khai mới** (New deployment).
2. Bên trái, cạnh chữ *Chọn loại*, bấm biểu tượng **bánh răng ⚙** → chọn **Ứng dụng web** (Web app).
3. Điền:
   - **Nội dung mô tả**: `Ban 1.0.0`
   - **Thực thi với tư cách** (Execute as): **Tôi (tunglh.mrb@gmail.com)**
   - **Người có quyền truy cập** (Who has access): **Bất kỳ ai** (Anyone)
4. Bấm **Triển khai** (Deploy). Nếu được hỏi quyền lần nữa, làm như Bước 3.3.
5. Màn hình hiện **URL ứng dụng web**, dạng `https://script.google.com/macros/s/AKfy…/exec`.
   Bấm **Sao chép** (Copy).

*Kiểm tra:* dán URL đó vào một thẻ mới và nhấn Enter. Trang hiện dòng chữ có
`"ung_dung":"Bản đồ quy hoạch 5 tuyến ĐSĐT Hà Nội"` là máy chủ đã chạy.

## Bước 6. Khai báo địa chỉ máy chủ trên GitHub

1. Vào **https://github.com/Lehtung/HanoiMetroNetwork/blob/main/js/cau-hinh.js** (đăng nhập GitHub).
2. Bấm biểu tượng **bút chì ✏** (Edit this file) ở góc trên bên phải khung mã.
3. Ở dòng `API_URL: '',` đặt con trỏ giữa hai dấu nháy đơn và dán URL vừa sao chép, thành:
   `API_URL: 'https://script.google.com/macros/s/AKfy…/exec',`
4. Bấm nút xanh **Commit changes…** → **Commit changes**.
5. Đợi 1–2 phút để GitHub Pages cập nhật.

## Bước 7. Đăng nhập và tạo tài khoản cho cán bộ

1. Mở **https://lehtung.github.io/HanoiMetroNetwork/**, nhấn **Ctrl + F5** để tải bản mới.
2. Bấm **Đăng nhập** (góc trên bảng bên trái) → nhập tên và **mật khẩu tạm** ở Bước 4.
3. Trang yêu cầu **đặt mật khẩu mới** (ít nhất 8 ký tự, có cả chữ và số).
4. Mục **Quản lý dữ liệu** → **👥 Quản trị tài khoản và nhật ký**:
   - Nhập tên đăng nhập, họ tên, chọn vai trò → **Tạo tài khoản**. Trang hiện mật khẩu tạm một lần;
     chuyển cho cán bộ qua kênh an toàn. Cán bộ sẽ phải đổi mật khẩu ở lần đăng nhập đầu.
   - **Đặt lại mật khẩu** khi cán bộ quên; **Khoá / Mở khoá** tài khoản; đổi vai trò ngay trong bảng.
   - Thẻ **Nhật ký** xem ai đăng nhập, tải lên, xoá, đổi mật khẩu.

| Vai trò | Được làm |
|---|---|
| Biên tập (`bien_tap`) | Tải bản đồ 5 tuyến mới từ DXF, thêm lớp phụ, xoá lớp phụ do mình tải |
| Quản trị (`quan_tri`) | Mọi việc của Biên tập + xoá mọi lớp phụ, chọn phiên bản bản đồ chính, quản lý tài khoản, xem nhật ký |

Người không đăng nhập vẫn xem được bản đồ và các lớp phụ, nhưng không tải lên được.

---

## Cách lưu mật khẩu (giống app Metro Simulation)

- Mật khẩu **không** lưu dạng chữ thường ở đâu cả. Tab **NguoiDung** chỉ có cột `mk_bam`
  (mã băm SHA-256 lặp 1 000 vòng) và `muoi` (chuỗi ngẫu nhiên riêng của từng người); hai cột này được ẩn.
- Mật khẩu tạm do máy chủ sinh ngẫu nhiên, chỉ hiện một lần, người dùng **bắt buộc đổi** ở lần đăng nhập tới.
- Nhập sai **5 lần** → tài khoản **tạm khoá 15 phút**.
- Phiên đăng nhập kéo dài **8 giờ** và mất khi đóng thẻ trình duyệt. Tài khoản bị khoá thì phiên đang mở bị chặn ngay.
- **Không sửa tay** các cột `mk_bam`, `muoi` trong bảng tính. Quản trị viên quên mật khẩu: chọn dòng của mình ở
  tab **NguoiDung** → menu **Bản đồ MRB** → **Đặt lại mật khẩu cho tài khoản đang chọn**.

## Dữ liệu được lưu ở đâu

- File DXF được đọc và chuyển đổi **ngay trên máy người tải**; chỉ kết quả (GeoJSON, vài trăm KB) gửi lên.
- Mỗi lần tải lên tạo một file trong thư mục Drive **MRB_BanDo_DuLieu** và một dòng ở tab **LopBanDo**.
- Bản đồ 5 tuyến giữ **mọi phiên bản**: quản trị viên vào **🕘 Phiên bản bản đồ chính** để quay lại bản cũ.
- Xoá lớp phụ chuyển file vào Thùng rác Drive (khôi phục được trong 30 ngày).

## Khi sửa mã máy chủ sau này

Dán mã mới vào Apps Script → **Ctrl + S** → **Triển khai** → **Quản lý các bản triển khai** (Manage deployments)
→ biểu tượng **bút chì ✏** → ô **Phiên bản** chọn **Phiên bản mới** (New version) → **Triển khai**.
Làm như vậy URL giữ nguyên, không phải sửa `js/cau-hinh.js`.

## Gặp lỗi

| Hiện tượng | Cách xử lý |
|---|---|
| "Chưa cấu hình địa chỉ máy chủ" | Làm lại Bước 6, kiểm tra URL kết thúc bằng `/exec` |
| "Không kết nối được máy chủ" / lỗi 404 sau khi đã thử lại | Chrome → Cài đặt → Quyền riêng tư và bảo mật → Cookie của bên thứ ba → thêm `[*.]googleusercontent.com` và `[*.]google.com` vào danh sách được phép; hoặc mở trang bằng cửa sổ ẩn danh |
| Đăng nhập báo sai dù đúng mật khẩu | Kiểm tra trạng thái tài khoản trong hộp Quản trị (Đã khoá / Tạm khoá) |
| Menu **Bản đồ MRB** không hiện | Nhấn F5 ở thẻ Google Sheet; kiểm tra đã lưu mã ở Bước 2.5 |
