# Dựng ranh giới xã, phường từ 5 file HTML so sánh hướng tuyến

Chạy lần lượt (Python 3, numpy, scipy):

1. Tách đối tượng `const D={...}` của 5 file HTML vào `html_data.json` (khoá L1, L2, L8, L10, L14).
2. `georef.py` – ước lượng phép biến đổi hệ toạ độ hình vẽ → VN-2000 theo vị trí ga (khớp mã ga).
3. `icp.py` – tinh chỉnh phép đồng dạng bằng cách khớp đỉnh ranh giới với bộ 126 xã, phường chuẩn.
4. `html_wards.py` – gộp ranh giới 5 file, kiểm tra ga thuộc xã, phường nào.
5. `build_route_wards.py` (chạy ở thư mục gốc repo) – ghi `data/wards_tuyen.js`, cập nhật tên xã, phường của ga trong `data/metro.js`.

Đường dẫn trong các script đang trỏ tới thư mục làm việc lúc dựng; sửa lại khi chạy trên máy khác.
