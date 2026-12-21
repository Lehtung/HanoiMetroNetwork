/**
 * MÁY CHỦ KHO BẢN ĐỒ — BẢN ĐỒ QUY HOẠCH 5 TUYẾN ĐSĐT HÀ NỘI
 * ---------------------------------------------------------------------------
 * Gắn vào một Google Sheet (Tiện ích mở rộng → Apps Script), triển khai thành "Ứng dụng web".
 *
 * TÀI KHOẢN DÙNG CHUNG VỚI PHẦN MỀM METRO SIMULATION:
 *   - Máy chủ này KHÔNG lưu tài khoản hay mật khẩu. Trang bản đồ đăng nhập, đổi mật khẩu, quản trị tài khoản
 *     bằng cách gọi thẳng máy chủ Apps Script của Metro Simulation (cùng mã phiên, cùng vai trò).
 *   - Khi có thao tác ghi (tải lên, xoá, chọn phiên bản), máy chủ này hỏi máy chủ Metro Simulation
 *     (hành động khoi_dong) xem mã phiên còn hiệu lực không và người đó có vai trò gì;
 *     kết quả được nhớ 10 phút để không hỏi lại liên tục.
 *   - Vai trò (theo Metro Simulation): xem → chỉ xem; bien_tap → tải bản đồ lên, xoá lớp mình tải;
 *     quan_tri → mọi việc + xoá mọi lớp, chọn phiên bản bản đồ chính, xem nhật ký bản đồ.
 *
 * Giao thức giống Metro Simulation: POST, thân là chuỗi JSON {hd, token, _n, ...};
 * trả {ok:true, ...} hoặc {ok:false, ma, loi}. Ai cũng XEM được bản đồ (ds_lop, tai_lop).
 */

// ============================ CẤU HÌNH ============================
/** Địa chỉ Ứng dụng web của máy chủ Metro Simulation (lấy từ js/khung/cau-hinh.js của Metro Simulation).
 *  Khi Metro Simulation đổi địa chỉ triển khai thì sửa dòng này rồi triển khai lại. */
const METRO_API_URL = 'https://script.google.com/macros/s/AKfycbxYPn814r58wJ7-IlS0HBRNqX2u6V5KLAieK8jotSPCTHadPLnXLjJSjWuKmBEvSV2h/exec';
const PHIEN_BAN = '2.3.0';
const TAB_LOP = 'LopBanDo';
const TAB_NHAT_KY = 'NhatKy';
const TEN_THU_MUC = 'MRB_BanDo_DuLieu';
const PHUT_NHO_PHIEN = 10;          // nhớ kết quả kiểm tra phiên 10 phút
const CAP = { xem: 1, bien_tap: 2, quan_tri: 3 };

/** HẠN MỨC ẢNH NỀN GOOGLE (Map Tiles API — 2D Map Tiles).
 *  Google cho miễn phí 100.000 ô ảnh (tile) mỗi tháng; hạn mức đặt lại 0 giờ ngày 1 hằng tháng theo giờ Thái Bình Dương (Mỹ).
 *  Trang bản đồ đếm số ô ảnh Google đã tải và gửi về đây; khi tổng trong tháng đạt NGUONG_KHOA_GOOGLE × HAN_MUC_GOOGLE
 *  thì mọi người dùng bị chặn nền Google đến hết tháng (chuyển sang nền khác).
 *  Số đếm là ước tính phía trình duyệt: nên đặt thêm giới hạn theo ngày trong Google Cloud Console (xem HUONG_DAN_GOOGLE.md). */
const HAN_MUC_GOOGLE = 100000;
const NGUONG_CANH_BAO_GOOGLE = 0.8;   // từ 80%: cảnh báo
const NGUONG_KHOA_GOOGLE = 0.95;      // từ 95%: chặn (chừa 5% cho số đếm chưa kịp gửi về)

const COT_LOP = ['id', 'loai', 'ten', 'mau', 'file_id', 'kich_thuoc_kb', 'nguoi_tai', 'thoi_gian', 'trang_thai', 'ghi_chu'];
const COT_NK = ['thoi_gian', 'ten', 'hanh_dong', 'chi_tiet'];

/** Quyền tối thiểu cho từng hành động (0 = không cần đăng nhập). */
const QUYEN = { ds_lop: 1, tai_lop: 1, toi: 1, giai_link: 1, google_dem: 1, google_trang_thai: 1, google_mo_lai: 3, tai_len: 2, xoa_lop: 2, ds_phien_ban: 3, dung_phien_ban: 3, nhat_ky_ban_do: 3 };

// ============================ MENU TRONG GOOGLE SHEET ============================

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Bản đồ MRB')
    .addItem('1. Khởi tạo bảng tính', 'khoiTaoBangTinh')
    .addItem('2. Kiểm tra kết nối máy chủ Metro Simulation', 'kiemTraKetNoiMetro')
    .addItem('Mở thư mục lưu dữ liệu bản đồ', 'moThuMucDuLieu')
    .addToUi();
}

/** Tạo 2 tab và thư mục Drive. Chạy lại không mất dữ liệu. */
function khoiTaoBangTinh() {
  const ss = SpreadsheetApp.getActive();
  damBaoTab_(ss, TAB_LOP, COT_LOP);
  damBaoTab_(ss, TAB_NHAT_KY, COT_NK);
  layThuMuc_();
  SpreadsheetApp.getUi().alert('Đã khởi tạo xong.\n\nTiếp theo: menu Bản đồ MRB → 2. Kiểm tra kết nối máy chủ Metro Simulation.');
}

/** Gọi trang kiểm tra (doGet) của máy chủ Metro Simulation để chắc chắn địa chỉ đúng. */
function kiemTraKetNoiMetro() {
  const ui = SpreadsheetApp.getUi();
  try {
    const r = UrlFetchApp.fetch(METRO_API_URL, { muteHttpExceptions: true, followRedirects: true });
    const j = JSON.parse(r.getContentText());
    ui.alert('Kết nối được máy chủ Metro Simulation.\n\nỨng dụng: ' + (j.ung_dung || '?') + '\nBản: ' + (j.ban || '?'));
  } catch (e) {
    ui.alert('Không kết nối được máy chủ Metro Simulation.\n\nKiểm tra dòng METRO_API_URL ở đầu mã.\nChi tiết: ' + e.message);
  }
}

function moThuMucDuLieu() {
  const f = layThuMuc_();
  SpreadsheetApp.getUi().alert('Thư mục dữ liệu: ' + f.getName() + '\n' + f.getUrl());
}

// ============================ ĐIỂM VÀO ỨNG DỤNG WEB ============================

/** GET: trang kiểm tra máy chủ (mở địa chỉ …/exec trên trình duyệt để xem). */
function doGet() {
  return traJson_({ ok: true, ung_dung: 'Kho bản đồ quy hoạch 5 tuyến ĐSĐT Hà Nội', ban: PHIEN_BAN,
    tai_khoan: 'dùng chung Metro Simulation', thoi_gian: new Date().toISOString() });
}

function doPost(e) {
  let yc;
  try { yc = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return traJson_({ ok: false, ma: 'DU_LIEU', loi: 'Dữ liệu gửi lên không đọc được.' }); }
  try {
    const hd = String(yc.hd || '');
    if (!(hd in QUYEN)) throw loi_('DU_LIEU', 'Thao tác không hợp lệ: ' + hd);
    let nd = null;
    if (QUYEN[hd] > 0) {
      nd = xacThuc_(yc.token);
      if ((CAP[nd.vai_tro] || 0) < QUYEN[hd]) {
        throw loi_('QUYEN', QUYEN[hd] >= 3 ? 'Chỉ quản trị viên được làm thao tác này.' : 'Tài khoản "chỉ xem" không tải bản đồ lên được.');
      }
    }
    const kq = xuLy_(hd, yc, nd);
    if (kq && kq.__text) return ContentService.createTextOutput(kq.__text).setMimeType(ContentService.MimeType.JSON);
    return traJson_(Object.assign({ ok: true }, kq || {}));
  } catch (err) {
    return traJson_({ ok: false, ma: err.ma || 'MAY_CHU', loi: String(err.message || err) });
  }
}

function xuLy_(hd, yc, nd) {
  switch (hd) {
    case 'ds_lop': return dsLop_();
    case 'tai_lop': return taiLop_(yc.id);
    case 'toi': return { nguoi_dung: nd };
    case 'tai_len': return taiLen_(nd, yc);
    case 'xoa_lop': return xoaLop_(nd, yc.id);
    case 'ds_phien_ban': return dsPhienBan_();
    case 'dung_phien_ban': return dungPhienBan_(nd, yc.id);
    case 'nhat_ky_ban_do': return nhatKy_(yc.so_dong);
    case 'giai_link': return giaiLinkRutGon_(yc.url);
    case 'google_dem': return demGoogle_(nd, yc.so);
    case 'google_trang_thai': return trangThaiGoogle_();
    case 'google_mo_lai': return moLaiGoogle_(nd, yc.them);
  }
}

// ============================ HẠN MỨC ẢNH NỀN GOOGLE ============================

/** Tháng tính hạn mức theo giờ Thái Bình Dương (Google đặt lại hạn mức miễn phí theo giờ này), dạng "2026-12". */
function thangGoogle_() { return Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM'); }

/** Trạng thái hạn mức tháng này: số đã dùng, hạn mức, cảnh báo, chặn. */
function trangThaiGoogle_() {
  const p = PropertiesService.getScriptProperties(), thang = thangGoogle_();
  const daDung = Number(p.getProperty('GOOGLE_DEM_' + thang) || 0);
  const them = Number(p.getProperty('GOOGLE_THEM_' + thang) || 0);    // hạn mức quản trị viên cho thêm trong tháng (nếu có)
  const hanMuc = HAN_MUC_GOOGLE + them;
  return { thang: thang, da_dung: daDung, han_muc: hanMuc, mien_phi: HAN_MUC_GOOGLE,
    canh_bao: daDung >= hanMuc * NGUONG_CANH_BAO_GOOGLE, khoa: daDung >= hanMuc * NGUONG_KHOA_GOOGLE,
    nguong_khoa: Math.floor(hanMuc * NGUONG_KHOA_GOOGLE) };
}

/** Cộng số ô ảnh Google một trình duyệt vừa tải (gửi theo đợt). */
function demGoogle_(nd, so) {
  so = Math.floor(Number(so) || 0);
  if (so < 0 || so > 20000) throw loi_('DU_LIEU', 'Số ô ảnh không hợp lệ.');
  if (so > 0) {
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      const p = PropertiesService.getScriptProperties(), k = 'GOOGLE_DEM_' + thangGoogle_();
      const truoc = trangThaiGoogle_();
      p.setProperty(k, String(Number(p.getProperty(k) || 0) + so));
      const sau = trangThaiGoogle_();
      if (!truoc.khoa && sau.khoa) ghiNhatKy_(nd.ten, 'google_khoa', 'Nền Google bị chặn: đã dùng ' + sau.da_dung + '/' + sau.han_muc + ' ô ảnh tháng ' + sau.thang);
    } finally { lock.releaseLock(); }
  }
  return trangThaiGoogle_();
}

/** Quản trị viên mở lại nền Google trong tháng: cho thêm "them" ô ảnh (chấp nhận trả phí phần vượt). */
function moLaiGoogle_(nd, them) {
  them = Math.floor(Number(them) || 0);
  if (them < 0 || them > 1000000) throw loi_('DU_LIEU', 'Số ô ảnh cho thêm không hợp lệ.');
  const p = PropertiesService.getScriptProperties(), thang = thangGoogle_();
  p.setProperty('GOOGLE_THEM_' + thang, String(them));
  ghiNhatKy_(nd.ten, 'google_mo_lai', 'Hạn mức nền Google tháng ' + thang + ': cho thêm ' + them + ' ô ảnh');
  return trangThaiGoogle_();
}

/**
 * Mở link Google Maps rút gọn (maps.app.goo.gl/…, goo.gl/maps/…) để lấy link đầy đủ có toạ độ.
 * Trình duyệt không tự làm được (chặn CORS), nên máy chủ đi theo các bước chuyển hướng, tối đa 6 lần.
 * Chỉ nhận link của Google để máy chủ không bị dùng mở link tuỳ ý.
 */
function giaiLinkRutGon_(url) {
  url = String(url || '').trim();
  const laGoogle = (u) => /^https:\/\/(maps\.app\.goo\.gl|goo\.gl|g\.co|maps\.google\.[a-z.]+|(www\.)?google\.[a-z.]+)\//i.test(u);
  if (!laGoogle(url)) throw loi_('DU_LIEU', 'Chỉ mở được link Google Maps.');
  for (let i = 0; i < 6; i++) {
    const r = UrlFetchApp.fetch(url, { followRedirects: false, muteHttpExceptions: true });
    const code = r.getResponseCode();
    const h = r.getAllHeaders();
    const loc = h.Location || h.location;
    if (code >= 300 && code < 400 && loc) {
      url = String(Array.isArray(loc) ? loc[0] : loc);
      if (!laGoogle(url)) break;
      if (/[@!]3d-?\d|[@]-?\d+\.\d+,-?\d+\.\d+|[?&](q|query|ll)=-?\d/.test(url)) break;   // đã có toạ độ
      continue;
    }
    break;
  }
  return { url: url };
}

// ============================ XÁC THỰC QUA METRO SIMULATION ============================

/**
 * Hỏi máy chủ Metro Simulation: mã phiên này của ai, vai trò gì.
 * Dùng hành động khoi_dong (Metro trả lỗi PHIEN nếu phiên hết hạn / tài khoản bị khoá,
 * PHAI_DOI_MK nếu người dùng chưa đổi mật khẩu tạm). Kết quả hợp lệ được nhớ PHUT_NHO_PHIEN phút.
 */
function xacThuc_(token) {
  token = String(token || '');
  if (!/^\S{8,500}$/.test(token)) throw loi_('PHIEN', 'Chưa đăng nhập hoặc phiên đã hết hạn. Vui lòng đăng nhập lại.');
  const cache = CacheService.getScriptCache();
  const khoa = 'xt_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  const nho = cache.get(khoa);
  if (nho) return JSON.parse(nho);

  let j;
  try {
    const r = UrlFetchApp.fetch(METRO_API_URL, {
      method: 'post', contentType: 'text/plain', muteHttpExceptions: true, followRedirects: true,
      payload: JSON.stringify({ hd: 'khoi_dong', token: token, _n: Utilities.getUuid() })
    });
    j = JSON.parse(r.getContentText());
  } catch (e) {
    throw loi_('MAY_CHU_TK', 'Không kiểm tra được tài khoản với máy chủ Metro Simulation. Thử lại sau ít phút.');
  }
  if (!j || !j.ok) {
    if (j && j.ma === 'PHAI_DOI_MK') throw loi_('PHAI_DOI_MK', 'Cần đổi mật khẩu trước khi tiếp tục.');
    if (j && j.ma === 'PHIEN') throw loi_('PHIEN', j.loi || 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    throw loi_('MAY_CHU_TK', 'Máy chủ Metro Simulation báo lỗi: ' + ((j && j.loi) || 'không rõ'));
  }
  const n = j.nguoi_dung || {};
  if (!n.ten) throw loi_('MAY_CHU_TK', 'Máy chủ Metro Simulation không trả thông tin người dùng.');
  const nd = { ten: String(n.ten), ho_ten: String(n.ho_ten || n.ten), vai_tro: String(n.vai_tro || 'xem') };
  cache.put(khoa, JSON.stringify(nd), PHUT_NHO_PHIEN * 60);
  return nd;
}

// ============================ LỚP BẢN ĐỒ ============================

function dsLop_() {
  const rows = docLop_();
  const gon = r => ({ id: r.id, loai: r.loai, ten: r.ten, mau: r.mau, kich_thuoc_kb: r.kich_thuoc_kb, nguoi_tai: r.nguoi_tai, thoi_gian: r.thoi_gian, ghi_chu: r.ghi_chu });
  return {
    chinh: rows.filter(r => r.loai === 'chinh' && r.trang_thai === 'dang_dung').map(gon)[0] || null,
    phu: rows.filter(r => r.loai === 'phu' && r.trang_thai === 'hien').map(gon)
  };
}

/** Trả nguyên văn GeoJSON của một lớp. */
function taiLop_(id) {
  const r = docLop_().filter(x => x.id === String(id) && x.trang_thai !== 'da_xoa')[0];
  if (!r) throw loi_('DU_LIEU', 'Không tìm thấy lớp bản đồ.');
  return { __text: DriveApp.getFileById(r.file_id).getBlob().getDataAsString('UTF-8') };
}

function taiLen_(nd, yc) {
  const loai = yc.loai === 'chinh' ? 'chinh' : 'phu';
  const ten = String(yc.ten || '').trim().slice(0, 120);
  if (!ten) throw loi_('DU_LIEU', 'Cần đặt tên cho lớp bản đồ.');
  let gj;
  try { gj = JSON.parse(yc.du_lieu); } catch (e) { throw loi_('DU_LIEU', 'Dữ liệu bản đồ không hợp lệ.'); }
  if (!gj || gj.type !== 'FeatureCollection' || !Array.isArray(gj.features)) throw loi_('DU_LIEU', 'Dữ liệu phải là GeoJSON FeatureCollection.');
  if (loai === 'chinh' && !gj.features.some(f => f.properties && f.properties.kind === 'line')) throw loi_('DU_LIEU', 'Bản đồ chính phải có tim tuyến.');

  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const id = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyyMMdd-HHmmss') + '-' + Utilities.getUuid().slice(0, 4);
    const file = layThuMuc_().createFile(id + '_' + loai + '.geojson', yc.du_lieu, 'application/json');
    const sh = SpreadsheetApp.getActive().getSheetByName(TAB_LOP);
    if (loai === 'chinh') danhDauBanChinh_(sh, null);
    sh.appendRow([id, loai, ten, String(yc.mau || ''), file.getId(), Math.round(yc.du_lieu.length / 1024),
      nd.ten, new Date(), loai === 'chinh' ? 'dang_dung' : 'hien', String(yc.ghi_chu || '').slice(0, 500)]);
    ghiNhatKy_(nd.ten, 'tai_len_' + loai, ten + ' (' + id + ')');
    return { id: id };
  } finally { lock.releaseLock(); }
}

function xoaLop_(nd, id) {
  const sh = SpreadsheetApp.getActive().getSheetByName(TAB_LOP);
  const v = sh.getDataRange().getValues();
  const c = chiSo_(COT_LOP);
  for (let r = 1; r < v.length; r++) {
    if (String(v[r][c.id]) !== String(id)) continue;
    if (v[r][c.loai] === 'chinh') throw loi_('DU_LIEU', 'Không xoá bản đồ chính; quản trị viên có thể chuyển sang phiên bản khác.');
    if (nd.vai_tro !== 'quan_tri' && v[r][c.nguoi_tai] !== nd.ten) throw loi_('QUYEN', 'Chỉ người tải lên hoặc quản trị viên được xoá lớp này.');
    sh.getRange(r + 1, c.trang_thai + 1).setValue('da_xoa');
    try { DriveApp.getFileById(v[r][c.file_id]).setTrashed(true); } catch (e) { /* file đã mất */ }
    ghiNhatKy_(nd.ten, 'xoa_lop', v[r][c.ten] + ' (' + id + ')');
    return {};
  }
  throw loi_('DU_LIEU', 'Không tìm thấy lớp bản đồ.');
}

function dsPhienBan_() {
  return {
    phien_ban: docLop_().filter(r => r.loai === 'chinh').map(r => ({
      id: r.id, ten: r.ten, nguoi_tai: r.nguoi_tai, thoi_gian: r.thoi_gian, dang_dung: r.trang_thai === 'dang_dung', ghi_chu: r.ghi_chu
    })).reverse()
  };
}

function dungPhienBan_(nd, id) {
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    if (!danhDauBanChinh_(SpreadsheetApp.getActive().getSheetByName(TAB_LOP), String(id))) throw loi_('DU_LIEU', 'Không tìm thấy phiên bản.');
    ghiNhatKy_(nd.ten, 'dung_phien_ban', id);
    return {};
  } finally { lock.releaseLock(); }
}

/** Bản chính có id = idDung là "dang_dung", các bản chính khác là "cu". idDung = null: tất cả thành "cu". */
function danhDauBanChinh_(sh, idDung) {
  const v = sh.getDataRange().getValues();
  const c = chiSo_(COT_LOP);
  let thay = false;
  for (let r = 1; r < v.length; r++) {
    if (v[r][c.loai] !== 'chinh') continue;
    const dung = String(v[r][c.id]) === idDung;
    if (dung) thay = true;
    sh.getRange(r + 1, c.trang_thai + 1).setValue(dung ? 'dang_dung' : 'cu');
  }
  return idDung === null || thay;
}

function nhatKy_(soDong) {
  const sh = SpreadsheetApp.getActive().getSheetByName(TAB_NHAT_KY);
  const n = Math.min(Math.max(Number(soDong) || 200, 1), 1000);
  const tong = sh.getLastRow() - 1;
  if (tong < 1) return { dong: [] };
  const v = sh.getRange(Math.max(2, sh.getLastRow() - n + 1), 1, Math.min(n, tong), COT_NK.length).getValues();
  return { dong: v.reverse().map(r => [dinhDangNgay_(r[0]), r[1], r[2], r[3]]) };
}

// ============================ TIỆN ÍCH ============================

function docLop_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(TAB_LOP);
  if (!sh) throw loi_('CAU_HINH', 'Chưa khởi tạo bảng tính (menu Bản đồ MRB → 1).');
  return sh.getDataRange().getValues().slice(1).filter(r => r[0]).map(r => {
    const o = {};
    COT_LOP.forEach((k, i) => { o[k] = r[i] instanceof Date ? r[i].toISOString() : r[i]; });
    o.id = String(o.id);
    return o;
  });
}

function layThuMuc_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('THU_MUC_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* tạo lại */ } }
  const f = DriveApp.createFolder(TEN_THU_MUC);
  p.setProperty('THU_MUC_ID', f.getId());
  return f;
}

function damBaoTab_(ss, ten, cot) {
  const sh = ss.getSheetByName(ten) || ss.insertSheet(ten);
  sh.getRange(1, 1, 1, cot.length).setValues([cot]).setFontWeight('bold').setBackground('#e8eef7');
  sh.setFrozenRows(1);
  return sh;
}

function chiSo_(cot) { const o = {}; cot.forEach((h, i) => { o[h] = i; }); return o; }
function loi_(ma, thongBao) { const e = new Error(thongBao); e.ma = ma; return e; }

function dinhDangNgay_(d) {
  return d instanceof Date ? Utilities.formatDate(d, 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm') : String(d || '');
}

function ghiNhatKy_(ten, hanhDong, chiTiet) {
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(TAB_NHAT_KY);
    if (sh) sh.appendRow([new Date(), ten, hanhDong, chiTiet]);
  } catch (e) { /* nhật ký không bắt buộc */ }
}

function traJson_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
