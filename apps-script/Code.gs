/**
 * MÁY CHỦ GOOGLE APPS SCRIPT — BẢN ĐỒ QUY HOẠCH 5 TUYẾN ĐSĐT HÀ NỘI
 * ---------------------------------------------------------------------------
 * Gắn vào Google Sheet quản lý (Tiện ích mở rộng → Apps Script), triển khai thành "Ứng dụng web".
 * Cách lưu và quản lý mật khẩu giống app Metro Simulation:
 *   - Mật khẩu chỉ lưu dạng băm SHA-256 nhiều vòng + muối riêng (cột mk_bam, muoi), không lưu bản rõ.
 *   - Quản trị viên tạo tài khoản / đặt lại mật khẩu ngay trên trang web: máy chủ sinh MẬT KHẨU TẠM,
 *     chỉ hiện một lần; người dùng BẮT BUỘC đổi mật khẩu ở lần đăng nhập tiếp theo.
 *   - Sai mật khẩu 5 lần → tạm khoá 15 phút. Quản trị viên khoá / mở khoá, đổi vai trò.
 *   - Phiên đăng nhập là mã ngẫu nhiên giữ 8 giờ trong bộ nhớ đệm của máy chủ.
 *   - Mọi thao tác ghi nhật ký vào tab NhatKy.
 *
 * Giao thức: POST, thân là chuỗi JSON {hd, token, _n, ...}; trả {ok:true, ...} hoặc {ok:false, ma, loi}.
 * Ai cũng XEM được bản đồ (hd = ds_lop, tai_lop); tải lên và quản trị cần đăng nhập.
 */

// ============================ CẤU HÌNH ============================
const PHIEN_BAN = '1.0.0';
const TAB_NGUOI_DUNG = 'NguoiDung';
const TAB_LOP = 'LopBanDo';
const TAB_NHAT_KY = 'NhatKy';
const TEN_THU_MUC = 'MRB_BanDo_DuLieu';
const GIO_PHIEN = 8;
const SO_LAN_SAI_TOI_DA = 5;
const PHUT_TAM_KHOA = 15;
const VONG_BAM = 1000;
const DO_DAI_MK_TOI_THIEU = 8;

const COT_ND = ['ten', 'ho_ten', 'vai_tro', 'trang_thai', 'phai_doi_mk', 'mk_bam', 'muoi',
  'dang_nhap_cuoi', 'doi_mk_luc', 'so_lan_sai', 'khoa_den', 'tao_luc', 'tao_boi'];
const COT_LOP = ['id', 'loai', 'ten', 'mau', 'file_id', 'kich_thuoc_kb', 'nguoi_tai', 'thoi_gian', 'trang_thai', 'ghi_chu'];
const COT_NK = ['thoi_gian', 'ten', 'hanh_dong', 'chi_tiet'];
const VAI_TRO = { bien_tap: 'Biên tập (tải bản đồ lên)', quan_tri: 'Quản trị' };

/** Hành động không cần đăng nhập. */
const CONG_KHAI = { ds_lop: 1, tai_lop: 1, dang_nhap: 1 };
/** Hành động được phép khi đang buộc đổi mật khẩu. */
const KHI_PHAI_DOI_MK = { doi_mat_khau: 1, dang_xuat: 1, toi: 1 };
/** Hành động chỉ dành cho quản trị. */
const CHI_QUAN_TRI = { ds_nguoi_dung: 1, tao_nguoi_dung: 1, dat_lai_mat_khau: 1, cap_nhat_nguoi_dung: 1, nhat_ky: 1, ds_phien_ban: 1, dung_phien_ban: 1 };

// ============================ MENU TRONG GOOGLE SHEET ============================

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Bản đồ MRB')
    .addItem('1. Khởi tạo bảng tính', 'khoiTaoBangTinh')
    .addItem('2. Tạo tài khoản quản trị', 'taoQuanTriTuBangTinh')
    .addItem('Đặt lại mật khẩu cho tài khoản đang chọn', 'datLaiMatKhauTuBangTinh')
    .addItem('Mở thư mục lưu dữ liệu bản đồ', 'moThuMucDuLieu')
    .addToUi();
}

/** Tạo 3 tab và thư mục Drive. Chạy lại không mất dữ liệu. */
function khoiTaoBangTinh() {
  const ss = SpreadsheetApp.getActive();
  const nd = damBaoTab_(ss, TAB_NGUOI_DUNG, COT_ND);
  damBaoTab_(ss, TAB_LOP, COT_LOP);
  damBaoTab_(ss, TAB_NHAT_KY, COT_NK);
  nd.hideColumns(COT_ND.indexOf('mk_bam') + 1, 2);   // ẩn cột băm và muối
  layThuMuc_();
  SpreadsheetApp.getUi().alert('Đã khởi tạo xong.\n\nTiếp theo: menu Bản đồ MRB → 2. Tạo tài khoản quản trị.');
}

/** Tạo tài khoản quản trị đầu tiên ngay trong bảng tính (các tài khoản sau tạo trên trang web). */
function taoQuanTriTuBangTinh() {
  const ui = SpreadsheetApp.getUi();
  const a = ui.prompt('Tạo tài khoản quản trị', 'Tên đăng nhập (chữ thường, không dấu, ví dụ: tunglh):', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  const b = ui.prompt('Tạo tài khoản quản trị', 'Họ và tên:', ui.ButtonSet.OK_CANCEL);
  if (b.getSelectedButton() !== ui.Button.OK) return;
  try {
    const kq = taoNguoiDung_({ ten: 'bang_tinh' }, { ten: a.getResponseText(), ho_ten: b.getResponseText(), vai_tro: 'quan_tri' });
    ui.alert('Đã tạo tài khoản "' + kq.ten + '".\n\nMật khẩu tạm: ' + kq.mat_khau_tam +
      '\n\nMật khẩu này chỉ hiện MỘT LẦN. Đăng nhập trang bản đồ bằng mật khẩu tạm, trang sẽ yêu cầu đặt mật khẩu mới.');
  } catch (e) { ui.alert('Lỗi: ' + e.message); }
}

/** Đặt lại mật khẩu cho dòng đang chọn ở tab NguoiDung (dùng khi quản trị viên quên mật khẩu). */
function datLaiMatKhauTuBangTinh() {
  const ui = SpreadsheetApp.getUi();
  const sh = SpreadsheetApp.getActiveSheet();
  if (sh.getName() !== TAB_NGUOI_DUNG || sh.getActiveRange().getRow() < 2) { ui.alert('Hãy chọn một dòng tài khoản ở tab ' + TAB_NGUOI_DUNG + '.'); return; }
  const ten = String(sh.getRange(sh.getActiveRange().getRow(), 1).getValue()).trim();
  if (ui.alert('Đặt lại mật khẩu cho "' + ten + '"?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  try {
    const kq = datLaiMatKhau_({ ten: 'bang_tinh' }, { ten: ten });
    ui.alert('Mật khẩu tạm của "' + kq.ten + '": ' + kq.mat_khau_tam + '\n\nChỉ hiện một lần; người dùng phải đổi ở lần đăng nhập tới.');
  } catch (e) { ui.alert('Lỗi: ' + e.message); }
}

function moThuMucDuLieu() {
  const f = layThuMuc_();
  SpreadsheetApp.getUi().alert('Thư mục dữ liệu: ' + f.getName() + '\n' + f.getUrl());
}

// ============================ ĐIỂM VÀO ỨNG DỤNG WEB ============================

/** GET: trang kiểm tra máy chủ (mở địa chỉ …/exec trên trình duyệt để xem). */
function doGet() {
  return traJson_({ ok: true, ung_dung: 'Bản đồ quy hoạch 5 tuyến ĐSĐT Hà Nội', ban: PHIEN_BAN, thoi_gian: new Date().toISOString() });
}

function doPost(e) {
  let yc;
  try { yc = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return traJson_({ ok: false, ma: 'DU_LIEU', loi: 'Dữ liệu gửi lên không đọc được.' }); }
  try {
    const hd = String(yc.hd || '');
    let nd = null;
    if (!CONG_KHAI[hd]) {
      nd = kiemTraPhien_(yc.token);
      if (nd.phai_doi_mk && !KHI_PHAI_DOI_MK[hd]) throw loi_('PHAI_DOI_MK', 'Cần đổi mật khẩu trước khi tiếp tục.');
      if (CHI_QUAN_TRI[hd] && nd.vai_tro !== 'quan_tri') throw loi_('QUYEN', 'Chỉ quản trị viên được làm thao tác này.');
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
    // --- công khai ---
    case 'ds_lop': return dsLop_();
    case 'tai_lop': return taiLop_(yc.id);
    case 'dang_nhap': return dangNhap_(yc.ten, yc.mat_khau);
    // --- người dùng đã đăng nhập ---
    case 'toi': return { nguoi_dung: congKhai_(nd), phai_doi_mk: nd.phai_doi_mk };
    case 'dang_xuat': CacheService.getScriptCache().remove('phien_' + yc.token); ghiNhatKy_(nd.ten, 'dang_xuat', ''); return {};
    case 'doi_mat_khau': return doiMatKhau_(nd, yc.mat_khau_cu, yc.mat_khau_moi);
    case 'tai_len': yeuCauBienTap_(nd); return taiLen_(nd, yc);
    case 'xoa_lop': yeuCauBienTap_(nd); return xoaLop_(nd, yc.id);
    // --- quản trị ---
    case 'ds_phien_ban': return dsPhienBan_();
    case 'dung_phien_ban': return dungPhienBan_(nd, yc.id);
    case 'ds_nguoi_dung': return dsNguoiDung_();
    case 'tao_nguoi_dung': return taoNguoiDung_(nd, yc);
    case 'dat_lai_mat_khau': return datLaiMatKhau_(nd, yc);
    case 'cap_nhat_nguoi_dung': return capNhatNguoiDung_(nd, yc);
    case 'nhat_ky': return nhatKy_(yc.so_dong);
    default: throw loi_('DU_LIEU', 'Thao tác không hợp lệ: ' + hd);
  }
}

// ============================ ĐĂNG NHẬP VÀ PHIÊN ============================

function dangNhap_(ten, matKhau) {
  ten = chuanTen_(ten);
  if (!ten || !matKhau) throw loi_('DANG_NHAP', 'Nhập tên đăng nhập và mật khẩu.');
  const nd = timNguoiDung_(ten);
  const sai = () => loi_('DANG_NHAP', 'Tên đăng nhập hoặc mật khẩu không đúng.');
  if (!nd) { ghiNhatKy_(ten, 'dang_nhap_loi', 'không có tài khoản'); throw sai(); }
  if (nd.trang_thai === 'khoa') throw loi_('DANG_NHAP', 'Tài khoản đã bị khoá. Liên hệ quản trị viên.');
  if (nd.khoa_den && nd.khoa_den > new Date()) {
    throw loi_('DANG_NHAP', 'Tài khoản tạm khoá do nhập sai nhiều lần. Thử lại sau ' + Math.ceil((nd.khoa_den - new Date()) / 60000) + ' phút.');
  }
  if (bamMatKhau_(String(matKhau), nd.muoi) !== nd.mk_bam) {
    const soLan = (Number(nd.so_lan_sai) || 0) + 1;
    ghiO_(nd, 'so_lan_sai', soLan >= SO_LAN_SAI_TOI_DA ? 0 : soLan);
    if (soLan >= SO_LAN_SAI_TOI_DA) ghiO_(nd, 'khoa_den', new Date(Date.now() + PHUT_TAM_KHOA * 60000));
    ghiNhatKy_(ten, 'dang_nhap_loi', 'sai mật khẩu lần ' + soLan);
    throw sai();
  }
  ghiO_(nd, 'so_lan_sai', 0); ghiO_(nd, 'khoa_den', ''); ghiO_(nd, 'dang_nhap_cuoi', new Date());
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  CacheService.getScriptCache().put('phien_' + token, nd.ten, GIO_PHIEN * 3600);
  ghiNhatKy_(ten, 'dang_nhap', '');
  return { token: token, nguoi_dung: congKhai_(nd), phai_doi_mk: nd.phai_doi_mk };
}

/** Phiên hợp lệ → thông tin người dùng mới nhất từ bảng (khoá giữa chừng thì phiên mất hiệu lực ngay). */
function kiemTraPhien_(token) {
  const ten = token && CacheService.getScriptCache().get('phien_' + token);
  if (!ten) throw loi_('PHIEN', 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
  const nd = timNguoiDung_(ten);
  if (!nd || nd.trang_thai === 'khoa') {
    CacheService.getScriptCache().remove('phien_' + token);
    throw loi_('PHIEN', 'Tài khoản đã bị khoá hoặc không còn tồn tại.');
  }
  return nd;
}

function doiMatKhau_(nd, cu, moi) {
  moi = String(moi || '');
  if (bamMatKhau_(String(cu || ''), nd.muoi) !== nd.mk_bam) throw loi_('DU_LIEU', 'Mật khẩu hiện tại không đúng.');
  kiemTraDoManh_(moi);
  if (moi === String(cu)) throw loi_('DU_LIEU', 'Mật khẩu mới phải khác mật khẩu cũ.');
  datMatKhau_(nd, moi, false);
  ghiNhatKy_(nd.ten, 'doi_mat_khau', '');
  return { nguoi_dung: congKhai_(nd), phai_doi_mk: false };
}

function kiemTraDoManh_(mk) {
  if (mk.length < DO_DAI_MK_TOI_THIEU) throw loi_('DU_LIEU', 'Mật khẩu mới cần ít nhất ' + DO_DAI_MK_TOI_THIEU + ' ký tự.');
  if (!/[A-Za-z]/.test(mk) || !/\d/.test(mk)) throw loi_('DU_LIEU', 'Mật khẩu mới cần có cả chữ và số.');
}

function datMatKhau_(nd, mk, phaiDoi) {
  const muoi = Utilities.getUuid();
  ghiO_(nd, 'muoi', muoi);
  ghiO_(nd, 'mk_bam', bamMatKhau_(mk, muoi));
  ghiO_(nd, 'phai_doi_mk', phaiDoi);
  ghiO_(nd, 'doi_mk_luc', phaiDoi ? '' : new Date());
  ghiO_(nd, 'so_lan_sai', 0);
  ghiO_(nd, 'khoa_den', '');
}

/** SHA-256 lặp nhiều vòng với muối riêng của từng tài khoản. */
function bamMatKhau_(mk, muoi) {
  let h = String(muoi) + ':' + mk;
  for (let i = 0; i < VONG_BAM; i++) {
    const b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8);
    h = b.map(x => ('0' + (x & 0xff).toString(16)).slice(-2)).join('');
  }
  return h;
}

/** Mật khẩu tạm 10 ký tự, bỏ các ký tự dễ nhầm (0/O, 1/l/I). */
function sinhMatKhauTam_() {
  const chu = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', so = '23456789';
  const tat = chu + so;
  const ngauNhien = (s) => s.charAt(Math.floor(Math.random() * s.length));
  let mk = ngauNhien(chu) + ngauNhien(so);
  for (let i = 0; i < 8; i++) mk += ngauNhien(tat);
  return mk.split('').sort(() => Math.random() - 0.5).join('');
}

// ============================ QUẢN TRỊ TÀI KHOẢN ============================

function dsNguoiDung_() {
  const bay = new Date();
  return {
    nguoi_dung: docNguoiDung_().map(n => ({
      ten: n.ten, ho_ten: n.ho_ten, vai_tro: n.vai_tro, trang_thai: n.trang_thai,
      phai_doi_mk: n.phai_doi_mk, tam_khoa: !!(n.khoa_den && n.khoa_den > bay),
      dang_nhap_cuoi: dinhDangNgay_(n.dang_nhap_cuoi), doi_mk_luc: dinhDangNgay_(n.doi_mk_luc)
    }))
  };
}

function taoNguoiDung_(qt, yc) {
  const ten = chuanTen_(yc.ten);
  if (!/^[a-z0-9._-]{3,40}$/.test(ten)) throw loi_('DU_LIEU', 'Tên đăng nhập 3–40 ký tự: chữ thường không dấu, số, dấu chấm, gạch.');
  if (!VAI_TRO[yc.vai_tro]) throw loi_('DU_LIEU', 'Vai trò không hợp lệ.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (timNguoiDung_(ten)) throw loi_('DU_LIEU', 'Tên đăng nhập "' + ten + '" đã có.');
    const sh = SpreadsheetApp.getActive().getSheetByName(TAB_NGUOI_DUNG);
    const dong = COT_ND.map(c => ({ ten: ten, ho_ten: String(yc.ho_ten || ten).trim(), vai_tro: yc.vai_tro, trang_thai: 'hoat_dong',
      phai_doi_mk: true, so_lan_sai: 0, tao_luc: new Date(), tao_boi: qt.ten })[c] ?? '');
    sh.appendRow(dong);
    const nd = timNguoiDung_(ten);
    const mk = sinhMatKhauTam_();
    datMatKhau_(nd, mk, true);
    ghiNhatKy_(qt.ten, 'tao_nguoi_dung', ten + ' (' + yc.vai_tro + ')');
    return { ten: ten, mat_khau_tam: mk };
  } finally { lock.releaseLock(); }
}

function datLaiMatKhau_(qt, yc) {
  const nd = timNguoiDung_(chuanTen_(yc.ten));
  if (!nd) throw loi_('DU_LIEU', 'Không tìm thấy tài khoản.');
  const mk = sinhMatKhauTam_();
  datMatKhau_(nd, mk, true);
  ghiNhatKy_(qt.ten, 'dat_lai_mat_khau', nd.ten);
  return { ten: nd.ten, mat_khau_tam: mk };
}

function capNhatNguoiDung_(qt, yc) {
  const nd = timNguoiDung_(chuanTen_(yc.ten));
  if (!nd) throw loi_('DU_LIEU', 'Không tìm thấy tài khoản.');
  const minh = nd.ten === qt.ten;
  if (yc.vai_tro !== undefined) {
    if (!VAI_TRO[yc.vai_tro]) throw loi_('DU_LIEU', 'Vai trò không hợp lệ.');
    if (minh && yc.vai_tro !== 'quan_tri') throw loi_('DU_LIEU', 'Không tự hạ quyền quản trị của chính mình.');
    ghiO_(nd, 'vai_tro', yc.vai_tro);
    ghiNhatKy_(qt.ten, 'doi_vai_tro', nd.ten + ' → ' + yc.vai_tro);
  }
  if (yc.trang_thai !== undefined) {
    if (['hoat_dong', 'khoa'].indexOf(yc.trang_thai) < 0) throw loi_('DU_LIEU', 'Trạng thái không hợp lệ.');
    if (minh && yc.trang_thai === 'khoa') throw loi_('DU_LIEU', 'Không tự khoá tài khoản của chính mình.');
    ghiO_(nd, 'trang_thai', yc.trang_thai);
    if (yc.trang_thai === 'hoat_dong') { ghiO_(nd, 'so_lan_sai', 0); ghiO_(nd, 'khoa_den', ''); }
    ghiNhatKy_(qt.ten, yc.trang_thai === 'khoa' ? 'khoa_tai_khoan' : 'mo_khoa_tai_khoan', nd.ten);
  }
  return {};
}

function nhatKy_(soDong) {
  const sh = SpreadsheetApp.getActive().getSheetByName(TAB_NHAT_KY);
  const n = Math.min(Math.max(Number(soDong) || 200, 1), 1000);
  const tong = sh.getLastRow() - 1;
  if (tong < 1) return { dong: [] };
  const v = sh.getRange(Math.max(2, sh.getLastRow() - n + 1), 1, Math.min(n, tong), COT_NK.length).getValues();
  return { dong: v.reverse().map(r => [dinhDangNgay_(r[0]), r[1], r[2], r[3]]) };
}

// ============================ LỚP BẢN ĐỒ ============================

function yeuCauBienTap_(nd) {
  if (nd.vai_tro !== 'bien_tap' && nd.vai_tro !== 'quan_tri') throw loi_('QUYEN', 'Tài khoản không có quyền tải bản đồ lên.');
}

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

// ============================ ĐỌC / GHI BẢNG ============================

function docNguoiDung_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(TAB_NGUOI_DUNG);
  if (!sh) throw loi_('CAU_HINH', 'Chưa khởi tạo bảng tính (menu Bản đồ MRB → 1).');
  const v = sh.getDataRange().getValues();
  const out = [];
  for (let r = 1; r < v.length; r++) {
    if (!String(v[r][0]).trim()) continue;
    const o = { _sh: sh, _dong: r + 1 };
    COT_ND.forEach((k, i) => { o[k] = v[r][i]; });
    o.ten = chuanTen_(o.ten);
    o.ho_ten = String(o.ho_ten || o.ten);
    o.vai_tro = String(o.vai_tro || 'bien_tap');
    o.trang_thai = String(o.trang_thai || 'hoat_dong');
    o.phai_doi_mk = o.phai_doi_mk === true || String(o.phai_doi_mk).toUpperCase() === 'TRUE';
    o.mk_bam = String(o.mk_bam || ''); o.muoi = String(o.muoi || '');
    o.khoa_den = o.khoa_den instanceof Date ? o.khoa_den : null;
    out.push(o);
  }
  return out;
}

function timNguoiDung_(ten) { return docNguoiDung_().filter(n => n.ten === ten)[0] || null; }

function ghiO_(nd, cot, giaTri) {
  nd._sh.getRange(nd._dong, COT_ND.indexOf(cot) + 1).setValue(giaTri);
  nd[cot] = giaTri;
}

function congKhai_(nd) { return { ten: nd.ten, ho_ten: nd.ho_ten, vai_tro: nd.vai_tro }; }

function docLop_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(TAB_LOP);
  if (!sh) return [];
  return sh.getDataRange().getValues().slice(1).filter(r => r[0]).map(r => {
    const o = {};
    COT_LOP.forEach((k, i) => { o[k] = r[i] instanceof Date ? r[i].toISOString() : r[i]; });
    o.id = String(o.id);
    return o;
  });
}

// ============================ TIỆN ÍCH ============================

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
function chuanTen_(t) { return String(t || '').trim().toLowerCase(); }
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
