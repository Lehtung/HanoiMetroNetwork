# Hướng dẫn bật nền ảnh Google và Street View trong trang

> **Lưu ý quan trọng:** Việt Nam nằm trong danh sách lãnh thổ bị cấm của Google Maps Platform
> (https://cloud.google.com/maps-platform/terms/maps-prohibited-territories). Tài khoản thanh toán đặt tại
> Việt Nam không bật được Map Tiles API hay Maps Embed API, Google báo "Maps Platform unavailable in this region".
> Vì vậy `GOOGLE_MAPS_KEY` trong `js/cau-hinh.js` để trống, và hai nền **Google vệ tinh** bị ẩn khỏi danh sách
> nền bản đồ. Dùng nền **Ảnh vệ tinh** (Esri) thay thế. Phần dưới chỉ áp dụng nếu sau này Google bỏ hạn chế.

Không cần khoá, trang vẫn dùng được Google theo cách sau:
- Bấm vào một ga, chọn **🚶 Street View**, **🌏 Google Earth** hoặc **📍 Google Maps**: trang mở Google ở thẻ mới, tại đúng vị trí ga.
- Bấm nút **🚶** ở góc trái bản đồ rồi bấm vào một điểm bất kỳ để mở Street View tại điểm đó.
- Bấm **Tải KML để mở bằng Google Earth** để xem các tuyến, ga và khung ga trên Google Earth, có ảnh 3D.

Có **khoá Google Maps Platform** thì thêm được hai thứ:
- Nền **Google vệ tinh** và **Google vệ tinh + tên đường** ngay trong trang. Đây là ảnh vệ tinh cùng nguồn với Google Earth, dùng qua Map Tiles API.
- **Street View mở ngay trong trang**, ở khung bên phải bản đồ, dùng Maps Embed API.

Trang dùng Google đúng điều khoản của Google Maps Platform. Trang không lấy ảnh qua các địa chỉ không chính thức kiểu `mt1.google.com`.

## Chi phí

| Dịch vụ | Dùng cho | Miễn phí | Vượt mức |
|---|---|---|---|
| Maps Embed API | Street View trong trang | Không giới hạn lượt | Không thu phí |
| Map Tiles API – 2D Map Tiles | Nền ảnh Google | 100.000 ô ảnh mỗi tháng | Khoảng 0,60 USD cho 1.000 ô ảnh |

Mỗi lần mở hoặc kéo bản đồ tải khoảng 20–40 ô ảnh. 100.000 ô ảnh tương đương khoảng 3.000 lượt xem nền Google mỗi tháng. Ngoài ra Google đặt mặc định tối đa 15.000 ô ảnh mỗi ngày cho mỗi dự án. Nên **đặt cảnh báo ngân sách** như ở Bước 5.

## Bước 1. Tạo dự án Google Cloud

1. Mở Chrome, vào **https://console.cloud.google.com**. Đăng nhập bằng tài khoản sẽ quản lý khoá.
   Nên dùng tài khoản Google Workspace **@mrb.hn.vn** để dự án thuộc tổ chức của Ban (xem mục cuối).
2. Bấm ô chọn dự án ở thanh trên cùng, chọn **Dự án mới** (New project). Đặt tên `MRB Ban do 5 tuyen`, bấm **Tạo**.
3. Vào **https://console.cloud.google.com/billing**, liên kết dự án với một **tài khoản thanh toán** (Billing account). Google bắt buộc có tài khoản thanh toán, kể cả khi chỉ dùng trong mức miễn phí.

## Bước 2. Bật hai API

1. Vào **https://console.cloud.google.com/apis/library**, kiểm tra ô dự án ở trên cùng đúng là `MRB Ban do 5 tuyen`.
2. Gõ **Map Tiles API** vào ô tìm kiếm → bấm vào kết quả → bấm **Bật** (Enable).
3. Quay lại thư viện, tìm **Maps Embed API** → **Bật**.

## Bước 3. Tạo khoá và khoá chặt khoá

Khoá sẽ nằm công khai trong mã trang trên GitHub. Vì vậy **bắt buộc giới hạn** khoá: chỉ trang của Ban được dùng, và chỉ dùng được hai API trên.

1. Vào **https://console.cloud.google.com/google/maps-apis/credentials** → **Tạo thông tin xác thực** (Create credentials) → **Khoá API** (API key). Sao chép khoá, dạng `AIza…`.
2. Bấm vào tên khoá vừa tạo để sửa:
   - **Hạn chế ứng dụng** (Application restrictions): chọn **Trang web** (Websites), bấm **Thêm**, nhập `https://lehtung.github.io/*`.
   - **Hạn chế API** (API restrictions): chọn **Hạn chế khoá**, tích **Map Tiles API** và **Maps Embed API**.
   - Bấm **Lưu**.

## Bước 4. Dán khoá vào trang

1. Vào **https://github.com/Lehtung/HanoiMetroNetwork/blob/main/js/cau-hinh.js**, bấm biểu tượng **bút chì ✏**.
2. Ở dòng `GOOGLE_MAPS_KEY: '',` dán khoá vào giữa hai dấu nháy đơn: `GOOGLE_MAPS_KEY: 'AIza…',`
3. Bấm **Commit changes…** → **Commit changes**. Đợi 1–2 phút, mở lại trang và nhấn **Ctrl + F5**.
4. Ở mục **Nền bản đồ**, chọn **Google vệ tinh**. Bấm nút **🚶** rồi bấm vào một con đường để thử Street View.

## Bước 5. Đặt cảnh báo ngân sách

Vào **https://console.cloud.google.com/billing/budgets** → **Tạo ngân sách** (Create budget):
- Phạm vi: dự án `MRB Ban do 5 tuyen`.
- Số tiền: ví dụ `5 USD`.
- Mức cảnh báo: 50 %, 90 %, 100 %, gửi email cho người quản lý.

## Bước 6. Hai lớp chặn để không vượt mức miễn phí

**Lớp 1 — phần mềm tự đếm và chặn (đã có sẵn):**
- Trang đếm số ô ảnh Google mỗi người tải, gửi về máy chủ kho bản đồ 20 giây một lần; máy chủ cộng chung cho mọi người
  theo tháng (tháng tính theo giờ Thái Bình Dương như Google, đặt lại khoảng 15 giờ ngày 1 theo giờ Việt Nam).
- Mục **Nền bản đồ** hiện dòng "Ảnh nền Google tháng …: đã dùng / hạn mức".
- Đạt **80 %** (80.000 ô): cảnh báo. Đạt **95 %** (95.000 ô): mọi người bị chặn nền Google đến hết tháng, trang hiện hộp
  thông báo và bắt chọn nền khác; hai nền Google trong danh sách bị khoá.
- Tài khoản Quản trị thấy thêm ô "cho dùng thêm" trong hộp thông báo để mở lại khi cần (phần vượt miễn phí sẽ bị tính phí).
- Cần máy chủ kho bản đồ **bản 2.3.0** trở lên: chép lại `apps-script/Code.gs` vào Apps Script → **Triển khai** →
  **Quản lý các tác vụ triển khai** → bút chì → **Phiên bản mới** → **Triển khai**.
- Ngưỡng sửa ở đầu `apps-script/Code.gs`: `HAN_MUC_GOOGLE`, `NGUONG_CANH_BAO_GOOGLE`, `NGUONG_KHOA_GOOGLE`.

**Lớp 2 — giới hạn cứng trong Google Cloud (nên làm, vì số đếm của trang chỉ là ước tính):**
1. Vào **https://console.cloud.google.com/google/maps-apis/quotas**, chọn dự án `MRB Ban do 5 tuyen`.
2. Ô chọn API ở trên: chọn **Map Tiles API**.
3. Tìm dòng hạn mức theo ngày của 2D Map Tiles (dạng "… requests per day"), đánh dấu ô bên trái, bấm **Sửa** (Edit).
4. Nhập **3200** (≈ 100.000 ô / 31 ngày) → **Gửi** (Submit request).
Khi chạm giới hạn này Google từ chối cấp ảnh; trang nhận ra và tự chuyển sang nền khác kèm thông báo.

---

## Tài khoản Google Workspace của Ban dùng được gì

Gói Google Workspace **không kèm** hạn mức hay tín dụng Google Maps Platform. Riêng tổ chức phi lợi nhuận có chương trình tín dụng riêng. Khoá Maps vẫn tính theo tài khoản thanh toán Google Cloud ở Bước 1, với mức miễn phí hằng tháng như bảng trên.

Workspace vẫn có ích ở các điểm sau:

| Lợi ích | Dùng thế nào |
|---|---|
| Dự án Cloud thuộc tổ chức `mrb.hn.vn` | Tạo dự án ở Bước 1 bằng tài khoản @mrb.hn.vn: khoá và hoá đơn thuộc Ban, không phụ thuộc tài khoản cá nhân, chuyển giao được khi đổi người phụ trách |
| Google Earth trên web + Google Drive | Tải KML từ trang bản đồ → mở **https://earth.google.com** → **Dự án** → **Mở** → **Nhập tệp KML**. Dự án Earth lưu trong Drive của Ban và chia sẻ được cho đồng nghiệp trong `mrb.hn.vn` |
| Google Sheets, Apps Script, Drive | Máy chủ tài khoản (Metro Simulation) và kho bản đồ đang chạy trên Apps Script. Chạy dưới tài khoản Workspace thì hạn mức hằng ngày cao hơn tài khoản Gmail thường |
| Kiểm soát quyền truy cập | Quản trị viên Workspace giữ quyền với dự án Cloud, khoá API và thư mục dữ liệu bản đồ trên Drive |

## Nguồn dữ liệu xã, phường

Tên và ranh giới 126 xã, phường của Hà Nội (từ 01/7/2025) lấy từ bộ dữ liệu
[thanglequoc/vietnamese-provinces-database](https://github.com/thanglequoc/vietnamese-provinces-database) (giấy phép MIT).
Bộ dữ liệu này dựng từ **Bản đồ tra cứu các đơn vị hành chính Việt Nam** (https://sapnhap.bando.com.vn) của
Nhà xuất bản Tài nguyên, Môi trường và Bản đồ Việt Nam. Ranh giới đã được đơn giản hoá (sai lệch tối đa khoảng 8 m) để trang nhẹ.

Với ga nằm sát ranh giới, trang ghi thêm "Giáp ranh …" kèm khoảng cách. Thường đó là ga đặt trên trục đường làm ranh giới giữa hai phường.
