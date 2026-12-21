/* @file js/api.js — gọi máy chủ Google Apps Script (cùng cách với app Metro Simulation)
   Hai máy chủ:
   - MÁY CHỦ TÀI KHOẢN = máy chủ của Metro Simulation (API_TAI_KHOAN): đăng nhập, đổi mật khẩu, đăng xuất,
     quản trị tài khoản, nhật ký tài khoản. Tài khoản dùng chung với Metro Simulation.
   - MÁY CHỦ KHO BẢN ĐỒ (API_URL): danh sách lớp, tải lớp, tải lên, xoá, phiên bản. Máy chủ này tự hỏi lại
     máy chủ Metro Simulation để kiểm tra mã phiên.
   - Mã phiên lưu trong sessionStorage với cùng khoá 'kd_phien' như Metro Simulation.
   - Mọi yêu cầu là POST, thân là chuỗi JSON, không đặt tiêu đề riêng (Content-Type mặc định text/plain)
     để trình duyệt gửi "yêu cầu đơn giản", không cần preflight CORS.
   - Mã phiên lưu trong sessionStorage: đóng thẻ trình duyệt là mất phiên.
   - Apps Script chuyển hướng sang script.googleusercontent.com và bước này thỉnh thoảng trả 404:
     hành động CHỈ ĐỌC (kể cả đăng nhập) tự thử lại tối đa 4 lần, giãn cách tăng dần;
     hành động có GHI không tự thử lại để tránh ghi hai lần.
   - Mỗi lần gọi kèm chuỗi ngẫu nhiên _n để hai lần thử không giống hệt nhau. */
(function () {
  'use strict';
  const KHOA = 'kd_phien';   // cùng khoá với Metro Simulation
  class LoiApi extends Error { constructor(ma, thongBao) { super(thongBao); this.ma = ma; } }
  function token() { try { return sessionStorage.getItem(KHOA) || ''; } catch (e) { return ''; } }
  function datToken(t) { try { if (t) sessionStorage.setItem(KHOA, t); else sessionStorage.removeItem(KHOA); } catch (e) { /* bỏ qua */ } }
  const nghi = (ms) => new Promise(r => setTimeout(r, ms));

  const CHI_DOC = { ds_lop: 1, tai_lop: 1, giai_link: 1, google_trang_thai: 1, dang_nhap: 1, toi: 1, ds_nguoi_dung: 1, nhat_ky: 1, nhat_ky_ban_do: 1, ds_phien_ban: 1, dang_xuat: 1 };
  /** Hành động gửi tới máy chủ tài khoản (Metro Simulation); còn lại gửi máy chủ kho bản đồ. */
  const TAI_KHOAN = { dang_nhap: 1, doi_mat_khau: 1, dang_xuat: 1, ds_nguoi_dung: 1, tao_nguoi_dung: 1, dat_lai_mat_khau: 1, cap_nhat_nguoi_dung: 1, nhat_ky: 1 };
  const CHO = [600, 1500, 3000, 6000];

  const MAU_URL = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
  function url(hd) { const C = window.CAU_HINH_WEB || {}; return String((TAI_KHOAN[hd] ? C.API_TAI_KHOAN : C.API_URL) || '').trim(); }
  function daCauHinh() { return MAU_URL.test(url('ds_lop')) && MAU_URL.test(url('dang_nhap')); }

  async function goiMot(hd, duLieu, choMs) {
    if (!MAU_URL.test(url(hd))) throw new LoiApi('CAU_HINH', 'Chưa cấu hình địa chỉ máy chủ ' + (TAI_KHOAN[hd] ? 'tài khoản (API_TAI_KHOAN)' : 'kho bản đồ (API_URL)') + ' trong tệp js/cau-hinh.js.');
    const than = Object.assign({ hd, token: token(), _n: Math.random().toString(36).slice(2) + Date.now().toString(36) }, duLieu || {});
    const ctl = new AbortController();
    const hen = setTimeout(() => ctl.abort(), choMs || (window.CAU_HINH_WEB || {}).THOI_GIAN_CHO_MS || 90000);
    let r;
    try { r = await fetch(url(hd), { method: 'POST', body: JSON.stringify(than), redirect: 'follow', signal: ctl.signal, cache: 'no-store' }); }
    catch (e) { throw new LoiApi('MANG', e && e.name === 'AbortError' ? 'Máy chủ phản hồi quá lâu.' : 'Không kết nối được máy chủ Google Apps Script.'); }
    finally { clearTimeout(hen); }
    if (!r.ok) throw new LoiApi('MANG', 'Máy chủ trả lỗi HTTP ' + r.status + '.');
    let j;
    try { j = await r.json(); } catch (e) { throw new LoiApi('MANG', 'Máy chủ không trả JSON (phản hồi có thể bị cắt giữa chừng).'); }
    // tai_lop trả thẳng GeoJSON (không có trường ok)
    if (hd === 'tai_lop' && j && j.type) return j;
    if (!j || !j.ok) {
      if (j && j.ma === 'PHIEN') datToken('');
      throw new LoiApi((j && j.ma) || 'MAY_CHU', (j && j.loi) || 'Lỗi không xác định.');
    }
    // POST bị đổi thành GET trên đường đi → nhận trang kiểm tra doGet thay vì kết quả: coi là lỗi đường truyền
    if (j.ung_dung && j.ban && !j.token && !j.goi && !j.phu) throw new LoiApi('DOGET', 'Máy chủ trả trang kiểm tra thay vì kết quả của «' + hd + '».');
    return j;
  }

  /** tuyChon.bao(lanThu, tongLan) — để hiện "đang thử lại".
   *  tuyChon.soLan — số lần thử lại tối đa (mặc định 4 với hành động chỉ đọc);
   *  tuyChon.choMs — thời gian chờ mỗi lần (mặc định THOI_GIAN_CHO_MS). */
  async function goi(hd, duLieu, tuyChon) {
    const t = tuyChon || {};
    const soLan = CHI_DOC[hd] ? Math.min(t.soLan ?? CHO.length, CHO.length) : 0;
    let cuoi = null;
    for (let i = 0; i <= soLan; i++) {
      if (i) { if (t.bao) try { t.bao(i, soLan); } catch (e) { /* bỏ qua */ } await nghi(CHO[i - 1]); }
      try { return await goiMot(hd, duLieu, t.choMs); }
      catch (e) { if (!e || (e.ma !== 'MANG' && e.ma !== 'DOGET')) throw e; cuoi = e; }
    }
    cuoi.message += ' Đã thử lại ' + soLan + ' lần. Nếu vẫn lỗi: trong Chrome mở Cài đặt → Quyền riêng tư và bảo mật → '
      + 'Cookie của bên thứ ba → cho phép [*.]googleusercontent.com và [*.]google.com; hoặc mở trang ở cửa sổ ẩn danh.';
    throw cuoi;
  }

  window.API = { goi, token, datToken, daCauHinh, LoiApi };
})();
