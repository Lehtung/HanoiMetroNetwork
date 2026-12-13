/* @file js/cau-hinh.js — TỆP DUY NHẤT CẦN SỬA KHI TRIỂN KHAI
   Dán địa chỉ Ứng dụng web của Google Apps Script vào API_URL (giữa hai dấu nháy đơn).
   Địa chỉ có dạng: https://script.google.com/macros/s/XXXXXXXXXXXX/exec
   Để trống '' thì trang chỉ hiện dữ liệu gốc kèm theo, không có đăng nhập và tải lên. */
window.CAU_HINH_WEB = {
  API_URL: '',
  THOI_GIAN_CHO_MS: 90000   // chờ máy chủ tối đa 90 giây
};
