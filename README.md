# Bản đồ quy hoạch 5 tuyến đường sắt đô thị Hà Nội

Bản đồ web tương tác thể hiện hướng tuyến và nhà ga của **Tuyến 1, 2, 8, 10, 14**.
Dữ liệu lấy từ bản vẽ tổng hợp `03122026_TH_5_tuyen` (03/12/2026).

## Tính năng
- Bật/tắt từng tuyến (ô tích bên trái), nút **Hiện tất cả / Ẩn tất cả / Xem toàn bộ**.
- Nút ⌖ để phóng tới một tuyến; nút ▾ để xem danh sách ga của tuyến.
- Chọn nền bản đồ: Bản đồ đường phố, Ảnh vệ tinh, Nền sáng, Nền tối, Địa hình, Không nền.
- Bật/tắt nhà ga và mã ga (mã ga hiện khi phóng to từ mức 13).
- Bấm vào ga để xem tọa độ VN-2000, WGS84 và mở trên Google Maps; ô **Tìm ga** theo mã.
- Trang nhớ lựa chọn tuyến và nền bản đồ của lần xem trước.

## Cách xem
- **Trên mạng:** mở đường link GitHub Pages của kho này.
- **Trên máy:** tải kho về (nút **Code → Download ZIP**), giải nén, bấm đúp `index.html`.
  Cần có Internet để tải nền bản đồ.

## Cấu trúc thư mục
| Đường dẫn | Nội dung |
|---|---|
| `index.html` | Trang bản đồ (Leaflet 1.9.4) |
| `data/metro.js` | Dữ liệu tuyến và ga (WGS84), trang đọc file này |
| `data/metro.geojson` | Cùng dữ liệu, dạng GeoJSON để mở bằng QGIS, Google Earth... |
| `tools/` | Mã Python chuyển DXF sang GeoJSON |

## Cách tạo dữ liệu
1. Hướng tuyến lấy từ layer `C-ROAD-CNTR-N` (Tuyến 1, 2, 8, 10) và `RG toankhu` (Tuyến 14).
2. Vị trí ga lấy từ nhãn mã ga (S1.xx, S2.xx, S8.xx, S8B.xx, S10.xx, S14.xx), gắn lên tim tuyến gần nhất.
3. Tọa độ VN-2000 Hà Nội (kinh tuyến trục 105°00', múi 3°, k = 0,9999) được chuyển sang WGS84
   bằng 7 tham số theo Quyết định 05/2007/QĐ-BTNMT.

Một số điểm cần lưu ý:
- Nhãn S1.GP5, S1.GP6 và S10.12 (ga cũ bỏ) không có tim tuyến gần đó nên không đưa vào bản đồ.
- Trong bản vẽ, giữa ga S1.19 và S1.20 Tuyến 1 không có đoạn tim tuyến riêng. Bản đồ đi theo đoạn tim tuyến của Tuyến 14 gần ga S14.26 để nối hai ga này.

Khi có bản vẽ mới, lưu lại sang DXF rồi chạy:
```
python tools/dxfparse.py TH_5_tuyen.dxf work.pkl
python tools/extract_lines.py data/metro.geojson work.pkl
```
Lệnh thứ hai tạo cả `data/metro.geojson` và `data/metro.js`.
