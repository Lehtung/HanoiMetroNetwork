/* @file js/cau-hinh.js — TỆP DUY NHẤT CẦN SỬA KHI TRIỂN KHAI
   API_URL        : địa chỉ Ứng dụng web của máy chủ KHO BẢN ĐỒ (Google Apps Script của trang này,
                    mã nằm ở apps-script/Code.gs). Dạng https://script.google.com/macros/s/XXXX/exec
   API_TAI_KHOAN  : địa chỉ máy chủ của phần mềm METRO SIMULATION — tài khoản, mật khẩu, quản trị tài khoản
                    dùng chung với Metro Simulation. Lấy đúng giá trị API_URL trong js/khung/cau-hinh.js
                    của kho Metro_Simulation; Metro Simulation đổi địa chỉ thì sửa theo.
   Để trống API_URL thì trang chỉ hiện dữ liệu gốc kèm theo, không có đăng nhập và tải lên.
   GOOGLE_MAPS_KEY: khoá Google Maps Platform. Để trống: hai nền Google bị ẩn khỏi danh sách nền bản đồ;
                    Street View và Google Earth vẫn mở được ở thẻ mới. Lưu ý: Google không cho tài khoản thanh
                    toán đặt tại Việt Nam dùng Google Maps Platform, nên thường để trống (xem HUONG_DAN_GOOGLE.md). */
window.CAU_HINH_WEB = {
  API_URL: 'https://script.google.com/macros/s/AKfycbxrScG9PVyYGXb1-psegvYLoN-PThCqUGJTDVhiFWFhaJEsNuVqygReOCGWUc_xMDNk/exec',
  API_TAI_KHOAN: 'https://script.google.com/macros/s/AKfycbxYPn814r58wJ7-IlS0HBRNqX2u6V5KLAieK8jotSPCTHadPLnXLjJSjWuKmBEvSV2h/exec',
  GOOGLE_MAPS_KEY: '',
  THOI_GIAN_CHO_MS: 90000,  // chờ máy chủ tối đa 90 giây
  // Nhận diện MRB — giống phần mềm Quản lý Hợp đồng MRB (màu đo từ logo MRB). Logo: img/logo-mrb.png
  LOGO_URL: 'img/logo-mrb.png',
  THEME: {
    primary: '#438C44',   // xanh đậm của logo (vòng cung, nét M): nền thanh tiêu đề
    secondary: '#82C040', // xanh lá (mặt sáng chữ M): vạch dưới thanh tiêu đề, điểm nhấn
    deep: '#1F4D24',      // xanh rất đậm: đầu dải chuyển màu
    accent: '#357A39'     // nút chính, liên kết, ô đánh dấu
  }
};
