/*
 * Quy hoạch mạng lưới đường sắt (bản đồ quy hoạch các tuyến ĐSĐT Hà Nội) — logic trang.
 *  1. Tiện ích chung, gọi máy chủ (Google Apps Script)
 *  2. Bản đồ, nền bản đồ, nút toàn màn hình
 *  3. Vẽ bản đồ chính (tuyến + ga)
 *  4. Lớp bản đồ phụ
 *  5. Đăng nhập / đăng xuất / đổi mật khẩu
 *  6. Chuyển đổi DXF (Web Worker), xem trước, lưu lên máy chủ
 *  7. Phiên bản bản đồ chính
 *  8. Tìm ga, toạ độ chuột, khởi động
 */
(function () {
  'use strict';

  // ======================================================================
  // 1. TIỆN ÍCH CHUNG
  // ======================================================================
  const $ = (id) => document.getElementById(id);
  const HAS_API = API.daCauHinh();
  /** Khoá Google Maps Platform (js/cau-hinh.js). Có khoá: nền ảnh Google và Street View nhúng ngay trong trang. */
  const GOOGLE_KEY = String((window.CAU_HINH_WEB || {}).GOOGLE_MAPS_KEY || '').trim();

  /** Thoát ký tự HTML cho mọi dữ liệu lấy từ file/máy chủ. */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  let toastTimer = null;
  function toast(msg, ms) {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms || 3500);
  }

  function fmtTime(iso) {
    if (!iso) return '';
    const d = new Date(iso); if (isNaN(d)) return String(iso);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  // Lưu lựa chọn trên máy người xem (tuyến bật/tắt, nền...)
  function saveState(key, value) { try { localStorage.setItem('mrb-map-' + key, JSON.stringify(value)); } catch (e) { /* không lưu được */ } }
  function loadState(key, fallback) {
    try { const v = localStorage.getItem('mrb-map-' + key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
  }
  // Thông tin người đăng nhập: giữ trong thẻ trình duyệt đang mở (mã phiên do js/api.js giữ)
  function saveUser(u) { try { if (u) sessionStorage.setItem('mrb-map-user', JSON.stringify(u)); else sessionStorage.removeItem('mrb-map-user'); } catch (e) { /* bỏ qua */ } }
  function loadUser() { try { return API.token() ? JSON.parse(sessionStorage.getItem('mrb-map-user') || 'null') : null; } catch (e) { return null; } }

  /** Gọi máy chủ qua js/api.js; xử lý chung phiên hết hạn và buộc đổi mật khẩu. */
  async function goi(hd, duLieu, tuyChon) {
    try { return await API.goi(hd, duLieu, tuyChon); }
    catch (e) {
      if (e.ma === 'PHIEN') { setUser(null); }
      if (e.ma === 'PHAI_DOI_MK') openPassword(true);
      throw e;
    }
  }

  /** Tải xuống một chuỗi thành file. */
  function downloadText(text, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/geo+json' }));
    a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /** Tải về một tệp nhị phân (vd file Excel). */
  function downloadBytes(bytes, filename, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: type || 'application/octet-stream' }));
    a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // Nút [data-close] trong mọi hộp thoại
  document.querySelectorAll('dialog [data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

  // ======================================================================
  // 2. BẢN ĐỒ VÀ NỀN BẢN ĐỒ
  // ======================================================================
  const map = L.map('map', { zoomControl: true, maxZoom: 19 }).setView([21.03, 105.85], 11);
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  // Lớp chữ của nền nằm trên ảnh nền nhưng dưới tuyến
  map.createPane('baseLabels'); map.getPane('baseLabels').style.zIndex = 250; map.getPane('baseLabels').style.pointerEvents = 'none';
  const canvasRenderer = L.canvas({ padding: 0.3 });

  // Giống app Metro Simulation: toàn bộ nền lấy từ Esri ArcGIS Online, không cần khoá API
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  const BASEMAPS = [
    { id: 'street', name: 'Bản đồ nền', url: ESRI + 'World_Street_Map/MapServer/tile/{z}/{y}/{x}', opt: { maxZoom: 19, attribution: 'Tiles &copy; Esri' } },
    { id: 'light', name: 'Nền sáng', url: ESRI + 'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', opt: { maxZoom: 19, maxNativeZoom: 16, attribution: 'Tiles &copy; Esri' },
      labels: [ESRI + 'Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}'] },
    { id: 'dark', name: 'Nền tối', url: ESRI + 'Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', opt: { maxZoom: 19, maxNativeZoom: 16, attribution: 'Tiles &copy; Esri' },
      labels: [ESRI + 'Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'], dark: true },
    { id: 'sat', name: 'Ảnh vệ tinh', url: ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', opt: { maxZoom: 19, attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics' },
      labels: [ESRI + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', ESRI + 'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'], dark: true },
    { id: 'topo', name: 'Nền địa hình', url: ESRI + 'World_Topo_Map/MapServer/tile/{z}/{y}/{x}', opt: { maxZoom: 19, attribution: 'Tiles &copy; Esri' } },
    // Ảnh vệ tinh Google (cùng nguồn ảnh với Google Earth) qua Map Tiles API — cần khoá GOOGLE_MAPS_KEY
    { id: 'gsat', name: 'Google vệ tinh', google: { mapType: 'satellite' }, dark: true },
    { id: 'ghyb', name: 'Google vệ tinh + tên đường', google: { mapType: 'satellite', layerTypes: ['layerRoadmap'] }, dark: true },
    { id: 'none', name: 'Không nền', url: null },
    { id: 'custom', name: 'Nền tự khai', url: null, custom: true }
  ];
  let baseLayers = [];
  let currentBaseId = null;

  function setBasemap(id) {
    let def = BASEMAPS.find(b => b.id === id) || BASEMAPS[1];
    if (def.google && googleQuota && googleQuota.khoa) {   // hết hạn mức miễn phí tháng này: không cho dùng
      showGoogleBlocked(); def = BASEMAPS.find(b => b.id === 'sat');
    }
    if (def.google && !GOOGLE_KEY) {   // không có khoá (nền Google bị ẩn): lặng lẽ dùng ảnh vệ tinh Esri thay thế
      def = BASEMAPS.find(b => b.id === 'sat');
    }
    baseLayers.forEach(l => map.removeLayer(l)); baseLayers = [];
    currentBaseId = def.id;
    googleSessionNow = null;
    setGoogleAttribution(null);
    if (def.google) { addGoogleBasemap(def); }
    const url = def.custom ? (loadState('custom-url', '') || '') : def.url;
    if (url) {
      const opt = def.custom ? { maxZoom: 20, attribution: 'Nguồn ảnh nền do người dùng khai báo' } : def.opt;
      baseLayers.push(L.tileLayer(url, opt).addTo(map));
      (def.labels || []).forEach(u => baseLayers.push(L.tileLayer(u, { maxZoom: 19, maxNativeZoom: def.opt.maxNativeZoom || 19, pane: 'baseLabels', attribution: '' }).addTo(map)));
    }
    $('map').classList.toggle('dark', !!def.dark);
    $('custom-base').classList.toggle('show', !!def.custom);
    if (def.custom) $('custom-url').value = loadState('custom-url', '');
    $('base-select').value = def.id;
    currentBaseId = def.id;
    saveState('base', def.id);
    updateQuotaLine();
  }
  // ---------- Nền Google (Map Tiles API) ----------
  // Phiên (session) Google cấp có hạn ~2 tuần: lưu lại trên máy để không tạo phiên mới mỗi lần mở trang.
  async function googleSession(def) {
    const key = 'gsess-' + def.id;
    const old = loadState(key, null);
    if (old && old.session && old.expiry * 1000 > Date.now() + 3600 * 1000) return old.session;
    const body = Object.assign({ language: 'vi-VN', region: 'VN' }, def.google);
    const r = await fetch('https://tile.googleapis.com/v1/createSession?key=' + encodeURIComponent(GOOGLE_KEY), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.session) throw new Error((j.error && j.error.message) || ('HTTP ' + r.status));
    saveState(key, { session: j.session, expiry: Number(j.expiry) || 0 });
    return j.session;
  }
  let googleSessionNow = null;
  async function addGoogleBasemap(def) {
    try {
      const session = await googleSession(def);
      if (currentBaseId !== def.id) return;   // người dùng đã chọn nền khác trong lúc chờ
      googleSessionNow = session;
      const url = 'https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=' + encodeURIComponent(session) + '&key=' + encodeURIComponent(GOOGLE_KEY);
      // Kiểm tra hạn mức trước khi tải ảnh (máy chủ kho bản đồ đếm chung cho mọi người dùng)
      await refreshGoogleQuota(false);
      if (googleQuota && googleQuota.khoa) { setBasemap('sat'); return; }
      if (currentBaseId !== def.id) return;
      const layer = L.tileLayer(url, { maxZoom: 21, maxNativeZoom: 20, attribution: '' }).addTo(map);
      layer.on('tileload', () => { googlePending++; googleErrors = 0; });
      layer.on('tileerror', () => {
        // Nhiều ô liên tiếp bị từ chối: thường là đã chạm giới hạn theo ngày đặt trong Google Cloud, hoặc khoá lỗi
        if (++googleErrors >= 12 && currentBaseId === def.id) {
          googleErrors = 0;
          showGoogleBlocked('Google đang từ chối cấp ảnh nền (có thể đã chạm giới hạn đặt trong Google Cloud, hoặc khoá Google bị lỗi).');
          setBasemap('sat');
        }
      });
      layer.bringToBack();
      baseLayers.push(layer);
      $('google-logo').hidden = false;
      updateGoogleAttribution();
    } catch (e) {
      saveState('gsess-' + def.id, null);
      if (/quota|limit|exceed|429/i.test(e.message)) {   // Google báo vượt hạn ngạch
        showGoogleBlocked('Google báo đã vượt hạn ngạch: ' + e.message);
        if (currentBaseId === def.id) setBasemap('sat');
      } else toast('Không lấy được ảnh Google: ' + e.message + '. Kiểm tra khoá và đã bật Map Tiles API.', 8000);
    }
  }

  // ---------- Hạn mức miễn phí ảnh nền Google ----------
  // Google miễn phí 100.000 ô ảnh 2D mỗi tháng (đặt lại 0 giờ ngày 1 theo giờ Thái Bình Dương).
  // Trang đếm số ô ảnh Google đã tải, gửi về máy chủ kho bản đồ theo đợt 20 giây; máy chủ cộng chung cho mọi
  // người dùng. Gần hết (95%): chặn nền Google, bắt chuyển nền khác đến hết tháng. Quản trị viên có thể mở lại.
  let googleQuota = null, googleQuotaAt = 0, googlePending = 0, googleErrors = 0, googleWarned = false;
  const GOOGLE_FLUSH_MS = 20000;
  const isGoogleBase = (id) => !!(BASEMAPS.find(b => b.id === id) || {}).google;

  /** Hỏi máy chủ trạng thái hạn mức (nhớ 2 phút). */
  async function refreshGoogleQuota(force) {
    if (!GOOGLE_KEY || !HAS_API || !API.token()) return googleQuota;
    if (!force && googleQuota && Date.now() - googleQuotaAt < 120000) return googleQuota;
    try { applyGoogleQuota(await API.goi('google_trang_thai', null, { soLan: 1, choMs: 20000 })); }
    catch (e) { /* máy chủ chưa cập nhật bản 2.3.0 hoặc lỗi mạng: không chặn, chỉ không đếm được */ }
    return googleQuota;
  }
  /** Nhận trạng thái từ máy chủ: cập nhật dòng hạn mức, danh sách nền, cảnh báo, chặn. */
  function applyGoogleQuota(q) {
    if (!q || q.han_muc == null) return;
    googleQuota = q; googleQuotaAt = Date.now();
    [...$('base-select').options].forEach(o => {
      const b = BASEMAPS.find(x => x.id === o.value);
      if (!b || !b.google) return;
      o.disabled = !!q.khoa;
      o.textContent = b.name + (q.khoa ? ' (hết hạn mức tháng này)' : '');
    });
    updateQuotaLine();
    if (q.khoa && isGoogleBase(currentBaseId)) { showGoogleBlocked(); setBasemap('sat'); }
    else if (q.canh_bao && !googleWarned && isGoogleBase(currentBaseId)) {
      googleWarned = true;
      toast(`Ảnh nền Google đã dùng ${Math.round(q.da_dung / q.han_muc * 100)}% hạn mức miễn phí tháng này. Khi đạt ${Math.round(q.nguong_khoa / q.han_muc * 100)}% nền Google sẽ bị chặn đến hết tháng.`, 10000);
    }
  }
  function updateQuotaLine() {
    const el = $('gquota-line'), q = googleQuota;
    if (!el) return;
    if (!GOOGLE_KEY || !q) { el.hidden = true; return; }
    el.hidden = false;
    const pct = Math.min(100, Math.round(q.da_dung / q.han_muc * 100));
    el.innerHTML = `Ảnh nền Google tháng ${esc(q.thang.split('-').reverse().join('/'))}: <b>${q.da_dung.toLocaleString('vi-VN')}</b> / ${q.han_muc.toLocaleString('vi-VN')} ô (${pct}%)` +
      (q.khoa ? ' — <b style="color:var(--danger)">đã chặn đến hết tháng</b>' : q.canh_bao ? ' — <b style="color:#a15c00">sắp hết</b>' : '');
  }
  /** Gửi số ô ảnh Google đã tải về máy chủ (cộng dồn chung). */
  async function flushGoogleCount() {
    if (!googlePending || !HAS_API || !API.token()) return;
    const n = googlePending; googlePending = 0;
    try { applyGoogleQuota(await API.goi('google_dem', { so: n }, { choMs: 20000 })); }
    catch (e) { if (e.ma !== 'DU_LIEU' && e.ma !== 'QUYEN') googlePending += n; }   // lỗi mạng: gửi lại lần sau
  }
  setInterval(() => {
    // Có ô mới: gửi về máy chủ; không có mà đang dùng nền Google: hỏi lại trạng thái mỗi phút (người khác có thể đã dùng hết)
    if (googlePending) flushGoogleCount();
    else if (isGoogleBase(currentBaseId) && Date.now() - googleQuotaAt > 60000) refreshGoogleQuota(true);
  }, GOOGLE_FLUSH_MS);
  // Đóng / ẩn trang: gửi nốt số còn lại (sendBeacon vẫn gửi được khi trang đang đóng)
  const beaconGoogleCount = () => {
    if (!googlePending || !HAS_API || !API.token() || !navigator.sendBeacon) return;
    const body = JSON.stringify({ hd: 'google_dem', token: API.token(), so: googlePending, _n: Date.now().toString(36) });
    if (navigator.sendBeacon((window.CAU_HINH_WEB || {}).API_URL, new Blob([body], { type: 'text/plain' }))) googlePending = 0;
  };
  window.addEventListener('pagehide', beaconGoogleCount);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') beaconGoogleCount();
    else if (isGoogleBase(currentBaseId)) refreshGoogleQuota(true);   // quay lại trang: cập nhật trạng thái hạn mức
  });

  /** Hộp chặn: hết hạn mức miễn phí, bắt buộc chọn nền khác (không đóng được bằng Esc). */
  function showGoogleBlocked(reason) {
    if ($('dlg-gquota').open) return;
    const q = googleQuota;
    const [y, m] = (q ? q.thang : new Date().toISOString().slice(0, 7)).split('-').map(Number);
    const next = m === 12 ? `1/1/${y + 1}` : `1/${m + 1}/${y}`;
    $('gq-msg').innerHTML = (reason ? esc(reason) + '<br><br>' : '') +
      (q ? `Tháng này đã dùng <b>${q.da_dung.toLocaleString('vi-VN')}</b> ô ảnh nền Google, hạn mức <b>${q.han_muc.toLocaleString('vi-VN')}</b> ô ` +
        `(Google miễn phí ${q.mien_phi.toLocaleString('vi-VN')} ô/tháng). ` : '') +
      `Để không phát sinh chi phí, nền Google tạm khoá đến hết tháng; mở lại tự động khoảng 15 giờ ngày ${next} (giờ Việt Nam). Hãy chọn nền bản đồ khác.`;
    $('gq-base').innerHTML = BASEMAPS.filter(b => !b.google && !b.custom).map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
    $('gq-base').value = 'sat';
    $('gq-admin').hidden = !coQuyen('quan_tri');
    $('gq-more').value = q ? Math.max(0, q.han_muc - q.mien_phi) : 0;
    $('gq-err').textContent = '';
    $('dlg-gquota').showModal();
  }
  $('dlg-gquota').addEventListener('cancel', (e) => e.preventDefault());
  $('gq-apply').onclick = () => { $('dlg-gquota').close(); setBasemap($('gq-base').value); toast('Đã chuyển sang nền ' + $('gq-base').selectedOptions[0].textContent + '.', 4000); };
  $('gq-reopen').onclick = async () => {
    $('gq-err').textContent = 'Đang mở lại…';
    try {
      applyGoogleQuota(await API.goi('google_mo_lai', { them: Math.max(0, Number($('gq-more').value) || 0) }));
      if (googleQuota.khoa) { $('gq-err').textContent = 'Vẫn vượt ngưỡng: hãy cho thêm nhiều hơn.'; return; }
      $('dlg-gquota').close(); toast('Đã mở lại nền Google cho tháng này (phần vượt miễn phí sẽ bị Google tính phí).', 8000);
    } catch (e) { $('gq-err').textContent = 'Không mở lại được: ' + e.message; }
  };
  // Chú thích bản quyền ảnh Google thay đổi theo vùng đang xem (bắt buộc theo điều khoản Map Tiles API)
  let gAttrText = null, gAttrTimer = null;
  function setGoogleAttribution(text) {
    if (gAttrText) map.attributionControl.removeAttribution(gAttrText);
    gAttrText = text ? esc(text) : null;
    if (gAttrText) map.attributionControl.addAttribution(gAttrText);
    if (!text && $('google-logo')) $('google-logo').hidden = !(currentBaseId === 'gsat' || currentBaseId === 'ghyb') || !googleSessionNow;
  }
  function updateGoogleAttribution() {
    clearTimeout(gAttrTimer);
    gAttrTimer = setTimeout(async () => {
      if (!(currentBaseId === 'gsat' || currentBaseId === 'ghyb') || !googleSessionNow) return;
      const b = map.getBounds();
      const q = new URLSearchParams({ session: googleSessionNow, key: GOOGLE_KEY, zoom: Math.min(map.getZoom(), 20),
        north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest() });
      try {
        const j = await (await fetch('https://tile.googleapis.com/tile/v1/viewport?' + q)).json();
        setGoogleAttribution('Google Maps' + (j.copyright ? ' · ' + j.copyright : ''));
      } catch (e) { setGoogleAttribution('Google Maps'); }
    }, 400);
  }
  map.on('moveend', updateGoogleAttribution);

  // Danh sách thả xuống các nền bản đồ.
  // Nền Google chỉ hiện khi có khoá GOOGLE_MAPS_KEY. Tài khoản thanh toán đặt tại Việt Nam không dùng được
  // Google Maps Platform (Việt Nam thuộc danh sách lãnh thổ bị cấm), nên mặc định khoá để trống và hai mục này bị ẩn.
  BASEMAPS.filter(b => !b.google || GOOGLE_KEY).forEach(b => {
    const o = document.createElement('option');
    o.value = b.id;
    o.textContent = b.name;
    $('base-select').appendChild(o);
  });
  $('base-select').onchange = () => setBasemap($('base-select').value);
  $('custom-apply').onclick = () => {
    const u = $('custom-url').value.trim();
    if (u && !/^https:\/\/.+\{z\}.+\{[xy]\}.+\{[xy]\}/.test(u)) { toast('Địa chỉ cần có dạng https://…/{z}/{x}/{y}.png'); return; }
    saveState('custom-url', u); setBasemap('custom');
  };

  // ---- Nút toàn màn hình và ẩn/hiện bảng điều khiển ----
  const appEl = $('app');
  const fsSupported = !!(appEl.requestFullscreen || appEl.webkitRequestFullscreen);
  const MapButtons = L.Control.extend({
    options: { position: 'topleft' },
    onAdd: function () {
      const box = L.DomUtil.create('div', 'leaflet-bar');
      const fs = L.DomUtil.create('a', 'map-btn', box);
      fs.href = '#'; fs.title = 'Xem toàn màn hình'; fs.textContent = '⛶'; fs.id = 'btn-fullscreen';
      const pn = L.DomUtil.create('a', 'map-btn', box);
      pn.href = '#'; pn.title = 'Ẩn/hiện bảng điều khiển'; pn.textContent = '◧'; pn.id = 'btn-panel';
      const ms = L.DomUtil.create('a', 'map-btn', box);
      ms.href = '#'; ms.title = 'Đo khoảng cách'; ms.textContent = '📏'; ms.id = 'btn-measure';
      L.DomEvent.on(ms, 'click', (e) => { L.DomEvent.preventDefault(e); ms.blur(); setMeasureMode(measureMode === 'line' ? null : 'line'); });
      const ar = L.DomUtil.create('a', 'map-btn', box);
      ar.href = '#'; ar.title = 'Đo diện tích'; ar.textContent = '⬠'; ar.id = 'btn-area';
      L.DomEvent.on(ar, 'click', (e) => { L.DomEvent.preventDefault(e); ar.blur(); setMeasureMode(measureMode === 'area' ? null : 'area'); });
      const sv = L.DomUtil.create('a', 'map-btn', box);
      sv.href = '#'; sv.title = 'Xem Street View: bấm nút này rồi bấm vào một điểm trên bản đồ'; sv.textContent = '🚶'; sv.id = 'btn-sv';
      L.DomEvent.disableClickPropagation(box);
      L.DomEvent.on(sv, 'click', (e) => { L.DomEvent.preventDefault(e); setPickStreetView(!pickStreetView); });
      L.DomEvent.on(fs, 'click', (e) => { L.DomEvent.preventDefault(e); toggleFullscreen(); });
      L.DomEvent.on(pn, 'click', (e) => { L.DomEvent.preventDefault(e); togglePanel(); });
      return box;
    }
  });
  new MapButtons().addTo(map);

  function isFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function toggleFullscreen() {
    if (!fsSupported) { togglePanel(); toast('Trình duyệt này không hỗ trợ toàn màn hình; đã ẩn bảng điều khiển để mở rộng bản đồ.'); return; }
    if (isFullscreen()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else (appEl.requestFullscreen || appEl.webkitRequestFullscreen).call(appEl);
  }
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(ev => document.addEventListener(ev, () => {
    const b = $('btn-fullscreen');
    if (b) { b.textContent = isFullscreen() ? '✕' : '⛶'; b.title = isFullscreen() ? 'Thoát toàn màn hình (Esc)' : 'Xem toàn màn hình'; }
    setTimeout(() => map.invalidateSize(), 150);
  }));
  function togglePanel() {
    if (window.matchMedia('(max-width: 760px)').matches) { $('panel').classList.toggle('show'); return; }
    appEl.classList.toggle('panel-hidden');
    setTimeout(() => map.invalidateSize(), 50);
  }
  $('toggle-panel').onclick = () => $('panel').classList.toggle('show');

  // ---------- Đo khoảng cách, đo diện tích ----------
  // Nút 📏 (khoảng cách) hoặc ⬠ (diện tích) trên bản đồ, rồi bấm lần lượt các điểm. Bấm gần ga (15 px) thì bắt
  // dính vào ga. Bấm đúp / Enter / nút Xong để kết thúc. Mỗi lần đo xong thành một "đối tượng đo" nằm lại trên
  // bản đồ và trong danh sách "Đã đo": bấm vào đối tượng (trên bản đồ hoặc trong danh sách) để chọn, rồi bấm
  // "Xoá đối tượng đã chọn" (hoặc phím Delete, hoặc nút Xoá trong bảng thông tin của đối tượng).
  // Khoảng cách tính trên mặt cầu (map.distance); diện tích chiếu phẳng quanh trọng tâm — đủ chính xác ở quy mô thành phố.
  let measureMode = null;                 // 'line' | 'area' | null (tắt)
  let measuring = false;                  // = measureMode !== null (giữ tên cũ cho các phần khác dùng)
  const measureLayer = L.featureGroup();  // các đối tượng đo đã xong
  const measures = [];                    // [{id, type, pts:[LatLng], group, shape, value, perimeter}]
  let measureSeq = 0, selectedMeasure = null, skipMapClickUntil = 0;
  let mPts = [], mLine = null, mFill = null, mRubber = null, mVertices = [];
  const MEASURE_COLOR = '#ea580c', SELECT_COLOR = '#2563eb';

  const fmtLen = (m) => m < 1000 ? m.toFixed(m < 100 ? 1 : 0) + ' m' : (m / 1000).toLocaleString('vi-VN', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' km';
  const fmtArea = (a) => a < 1e6 ? Math.round(a).toLocaleString('vi-VN') + ' m² (' + (a / 1e4).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' ha)'
    : (a / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 3 }) + ' km² (' + (a / 1e4).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' ha)';

  /** Tổng chiều dài một dãy điểm (m). closed = true: cộng cả cạnh nối điểm cuối về điểm đầu. */
  function pathLen(pts, closed) {
    let d = 0;
    for (let i = 1; i < pts.length; i++) d += map.distance(pts[i - 1].ll, pts[i].ll);
    if (closed && pts.length > 2) d += map.distance(pts[pts.length - 1].ll, pts[0].ll);
    return d;
  }
  /** Diện tích đa giác (m²), chiếu phẳng quanh trọng tâm. */
  function polyArea(pts) {
    if (pts.length < 3) return 0;
    const lat0 = pts.reduce((s, p) => s + p.ll.lat, 0) / pts.length, k = Math.PI / 180 * 6371008.8;
    const xy = pts.map(p => [p.ll.lng * k * Math.cos(lat0 * Math.PI / 180), p.ll.lat * k]);
    let a = 0;
    for (let i = 0, j = xy.length - 1; i < xy.length; j = i++) a += (xy[j][0] + xy[i][0]) * (xy[j][1] - xy[i][1]);
    return Math.abs(a / 2);
  }
  const centerOf = (pts) => L.latLng(pts.reduce((s, p) => s + p.ll.lat, 0) / pts.length, pts.reduce((s, p) => s + p.ll.lng, 0) / pts.length);
  /** Bắt dính vào ga gần nhất trong 15 px (nếu có). */
  function snapToStation(latlng) {
    const p = map.latLngToContainerPoint ? map.latLngToContainerPoint(latlng) : null;
    let best = null, bd = 15;
    if (!p) return { ll: latlng, code: '' };
    Object.keys(stationIndex).forEach(c => {
      const s = stationIndex[c];
      if (!isVisible(s.line)) return;
      const q = map.latLngToContainerPoint(L.latLng(s.latlng[0], s.latlng[1]));
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bd) { bd = d; best = c; }
    });
    return best ? { ll: L.latLng(stationIndex[best].latlng[0], stationIndex[best].latlng[1]), code: best } : { ll: latlng, code: '' };
  }

  // ---- Lần đo đang vẽ ----
  function clearCurrentDrawing() {
    [mLine, mFill, mRubber, ...mVertices].forEach(l => l && map.removeLayer(l));
    mLine = mFill = mRubber = null; mVertices = [];
  }
  function updateMeasureBox() {
    const area = measureMode === 'area';
    $('measure-title').textContent = area ? '⬠ Đo diện tích' : '📏 Đo khoảng cách';
    $('measure-mode-line').classList.toggle('on', !area); $('measure-mode-area').classList.toggle('on', area);
    $('measure-hint').innerHTML = area
      ? 'Bấm lần lượt các đỉnh của vùng (ít nhất 3 điểm). Bấm đúp, Enter hoặc nút <b>Xong</b> để khép vùng.'
      : 'Bấm để thêm điểm (bấm gần ga sẽ bắt dính vào ga). Bấm đúp, Enter hoặc nút <b>Xong</b> để kết thúc.';
    let h;
    if (!mPts.length) h = area ? 'Bấm lên bản đồ để đặt đỉnh đầu tiên.' : 'Bấm lên bản đồ để đặt điểm đầu.';
    else if (area) {
      h = `${mPts.length} đỉnh` + (mPts.length >= 3 ? `<br>Diện tích: <b>${fmtArea(polyArea(mPts))}</b><br>Chu vi: <b>${fmtLen(pathLen(mPts, true))}</b>` : '<br><span class="sub">Cần ít nhất 3 đỉnh.</span>');
    } else {
      h = `Tổng chiều dài: <b>${fmtLen(pathLen(mPts, false))}</b><br><span class="sub">${mPts.length} điểm, ${mPts.length - 1} đoạn</span>`;
      const st = mPts.filter(p => p.code).map(p => p.code);
      if (st.length) h += `<br><span class="sub">Qua ga: ${esc(st.join(' → '))}</span>`;
    }
    $('measure-total').innerHTML = h;
    $('measure-undo').disabled = !mPts.length; $('measure-done').disabled = !mPts.length;
  }
  function redrawCurrent() {
    const lls = mPts.map(p => p.ll), area = measureMode === 'area';
    [mLine, mFill, ...mVertices].forEach(l => l && map.removeLayer(l)); mLine = mFill = null; mVertices = [];
    if (area && lls.length >= 3) mFill = L.polygon(lls, { color: MEASURE_COLOR, weight: 2.5, dashArray: '8 5', fillColor: MEASURE_COLOR, fillOpacity: 0.15, interactive: false }).addTo(map);
    else mLine = L.polyline(lls, { color: MEASURE_COLOR, weight: 3, dashArray: '8 5', interactive: false }).addTo(map);
    let cum = 0;
    mPts.forEach((p, i) => {
      if (i) cum += map.distance(mPts[i - 1].ll, p.ll);
      const v = L.circleMarker(p.ll, { radius: 4, color: MEASURE_COLOR, weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(map);
      if (!area) v.bindTooltip((p.code ? esc(p.code) + ' · ' : '') + (i ? fmtLen(cum) : 'Điểm đầu'), { permanent: true, direction: 'top', offset: [0, -6], className: 'measure-label' });
      mVertices.push(v);
    });
    updateMeasureBox();
  }

  // ---- Đối tượng đo đã xong ----
  function measureSummary(m) {
    return m.type === 'area' ? `Diện tích ${fmtArea(m.value)} · chu vi ${fmtLen(m.perimeter)}` : `Khoảng cách ${fmtLen(m.value)}`;
  }
  /** Tạo đối tượng đo từ các điểm vừa đặt (đủ điểm mới tạo). */
  function finishMeasure() {
    if (mRubber) { map.removeLayer(mRubber); mRubber = null; }
    const area = measureMode === 'area';
    if ((area && mPts.length >= 3) || (!area && mPts.length >= 2)) {
      const id = ++measureSeq, pts = mPts.slice(), lls = pts.map(p => p.ll);
      const m = { id, type: area ? 'area' : 'line', pts, group: L.featureGroup() };
      if (area) { m.value = polyArea(pts); m.perimeter = pathLen(pts, true); }
      else m.value = pathLen(pts, false);
      m.shape = area
        ? L.polygon(lls, { color: MEASURE_COLOR, weight: 2.5, dashArray: '8 5', fillColor: MEASURE_COLOR, fillOpacity: 0.15 })
        : L.polyline(lls, { color: MEASURE_COLOR, weight: 4, dashArray: '8 5' });
      m.shape.addTo(m.group);
      if (area) {
        const lab = L.circleMarker(centerOf(pts), { radius: 0, opacity: 0, fillOpacity: 0, interactive: false }).addTo(m.group);
        lab.bindTooltip(`#${id} · ${fmtArea(m.value)}`, { permanent: true, direction: 'center', className: 'measure-label' });
      } else {
        let cum = 0;
        pts.forEach((p, i) => {
          if (i) cum += map.distance(pts[i - 1].ll, p.ll);
          const v = L.circleMarker(p.ll, { radius: 3.5, color: MEASURE_COLOR, weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(m.group);
          if (i === pts.length - 1 || p.code) v.bindTooltip((p.code ? esc(p.code) + ' · ' : '') + (i ? (i === pts.length - 1 ? `#${id} · ` : '') + fmtLen(cum) : 'Điểm đầu'), { permanent: true, direction: 'top', offset: [0, -6], className: 'measure-label' });
        });
      }
      // Bấm vào đối tượng: chọn nó (không thêm điểm đo, trừ khi đang đặt điểm cho lần đo mới)
      m.shape.on('click', (e) => {
        if (measureMode && mPts.length) return;           // đang đo dở: cho bấm xuyên để thêm điểm
        skipMapClickUntil = Date.now() + 300;
        selectMeasure(id, e.latlng);
      });
      m.group.addTo(measureLayer);
      measures.push(m);
      toast('Đã đo #' + id + ': ' + measureSummary(m), 6000);
    }
    clearCurrentDrawing(); mPts = [];
    renderMeasureList(); updateMeasureBox();
  }
  function styleMeasure(m, sel) {
    m.shape.setStyle({ color: sel ? SELECT_COLOR : MEASURE_COLOR, fillColor: sel ? SELECT_COLOR : MEASURE_COLOR, weight: sel ? 5 : (m.type === 'area' ? 2.5 : 4), dashArray: sel ? null : '8 5' });
    if (sel && m.shape.bringToFront) m.shape.bringToFront();
  }
  /** Chọn một đối tượng đo; mở bảng thông tin có nút Xoá. */
  function selectMeasure(id, at) {
    measures.forEach(m => styleMeasure(m, m.id === id));
    selectedMeasure = id;
    const m = measures.find(x => x.id === id);
    renderMeasureList();
    if (!m) return;
    const pos = at || (m.type === 'area' ? centerOf(m.pts) : m.pts[Math.floor(m.pts.length / 2)].ll);
    const st = m.pts.filter(p => p.code).map(p => p.code);
    L.popup({ maxWidth: 300 }).setLatLng(pos).setContent(
      `<b>Đo #${m.id}: ${m.type === 'area' ? 'diện tích' : 'khoảng cách'}</b><br>${measureSummary(m)}` +
      `<br><span class="sub">${m.pts.length} ${m.type === 'area' ? 'đỉnh' : 'điểm'}${st.length ? ' · qua ga ' + esc(st.join(' → ')) : ''}</span>` +
      `<div style="margin-top:6px"><button class="btn danger" data-del-measure="${m.id}">🗑 Xoá đối tượng này</button></div>`).openOn(map);
  }
  function deleteMeasure(id) {
    const i = measures.findIndex(m => m.id === id);
    if (i < 0) return;
    measureLayer.removeLayer(measures[i].group);
    measures.splice(i, 1);
    if (selectedMeasure === id) { selectedMeasure = null; map.closePopup(); }
    renderMeasureList();
    toast('Đã xoá đối tượng đo #' + id + '.', 2500);
  }
  function clearAllMeasures() {
    clearCurrentDrawing(); mPts = [];
    measures.forEach(m => measureLayer.removeLayer(m.group)); measures.length = 0;
    selectedMeasure = null; map.closePopup();
    renderMeasureList(); updateMeasureBox();
  }
  /** Danh sách "Đã đo" trong hộp đo: bấm dòng để chọn, 🗑 để xoá ngay. */
  function renderMeasureList() {
    const box = $('measure-list'); box.innerHTML = '';
    measures.forEach(m => {
      const row = document.createElement('div');
      row.className = 'ml-item' + (m.id === selectedMeasure ? ' sel' : '');
      row.innerHTML = `<span>${m.type === 'area' ? '⬠' : '📏'}</span><span class="ml-txt"><b>#${m.id}</b> ${esc(measureSummary(m))}</span>` +
        `<button class="ml-del" title="Xoá đối tượng này">🗑</button>`;
      row.onclick = (e) => {
        if (e.target.closest('.ml-del')) { deleteMeasure(m.id); return; }
        selectMeasure(m.id);
        map.fitBounds(m.shape.getBounds().pad(0.3), { maxZoom: 17 });
      };
      box.appendChild(row);
    });
    $('measure-del').disabled = !measures.some(m => m.id === selectedMeasure);
    $('measure-clear').disabled = !measures.length && !mPts.length;
  }

  /** Bật chế độ đo ('line' | 'area') hoặc tắt (null). Các đối tượng đã đo vẫn nằm lại trên bản đồ. */
  function setMeasureMode(mode) {
    if (mode && pickStreetView) setPickStreetView(false);
    if (mPts.length) finishMeasure();          // đổi chế độ khi đang đo dở: kết thúc lần đo đó
    measureMode = mode; measuring = !!mode;
    $('btn-measure').classList.toggle('active', mode === 'line');
    $('btn-area').classList.toggle('active', mode === 'area');
    appEl.classList.toggle('measuring', !!mode);
    if (mode) { if (!map.hasLayer(measureLayer)) measureLayer.addTo(map); map.doubleClickZoom.disable(); }
    else map.doubleClickZoom.enable();
    updateMeasureBox(); renderMeasureList();
  }
  // Giữ tên cũ (Street View gọi khi bật chế độ chọn điểm)
  const setMeasuring = (on) => setMeasureMode(on ? (measureMode || 'line') : null);

  map.on('click', (e) => {
    if (!measureMode || Date.now() < skipMapClickUntil) return;
    map.closePopup();
    if (selectedMeasure !== null) { measures.forEach(m => styleMeasure(m, false)); selectedMeasure = null; renderMeasureList(); }
    const p = snapToStation(e.latlng);
    const last = mPts[mPts.length - 1];
    if (last && map.distance(last.ll, p.ll) < 0.01) return;   // bấm trùng điểm cuối (bấm đúp)
    mPts.push(p); redrawCurrent();
  });
  map.on('dblclick', () => { if (measureMode) finishMeasure(); });
  map.on('mousemove', (e) => {
    if (!measureMode || !mPts.length) return;
    const last = mPts[mPts.length - 1].ll, seg = map.distance(last, e.latlng);
    const area = measureMode === 'area';
    const rubberPts = area && mPts.length >= 2 ? [last, e.latlng, mPts[0].ll] : [last, e.latlng];
    if (!mRubber) {
      mRubber = L.polyline(rubberPts, { color: MEASURE_COLOR, weight: 2, opacity: 0.7, dashArray: '3 5', interactive: false }).addTo(map);
      mRubber.bindTooltip('', { sticky: true, className: 'measure-label', direction: 'right', offset: [12, 0] });
    }
    mRubber.setLatLngs(rubberPts);
    const tmp = mPts.concat([{ ll: e.latlng }]);
    const txt = area
      ? (tmp.length >= 3 ? 'Diện tích: ' + fmtArea(polyArea(tmp)) : 'Đoạn: ' + fmtLen(seg))
      : 'Đoạn: ' + fmtLen(seg) + ' · Tổng: ' + fmtLen(pathLen(mPts, false) + seg);
    if (mRubber.setTooltipContent) mRubber.setTooltipContent(txt);
  });
  $('measure-undo').onclick = () => { mPts.pop(); if (!mPts.length && mRubber) { map.removeLayer(mRubber); mRubber = null; } redrawCurrent(); };
  $('measure-done').onclick = finishMeasure;
  $('measure-del').onclick = () => { if (selectedMeasure !== null) deleteMeasure(selectedMeasure); };
  $('measure-clear').onclick = () => { if (!measures.length || confirmClear()) clearAllMeasures(); };
  const confirmClear = () => measures.length < 2 || window.confirm('Xoá tất cả ' + measures.length + ' đối tượng đã đo?');
  $('measure-close').onclick = () => setMeasureMode(null);
  $('measure-mode-line').onclick = () => setMeasureMode('line');
  $('measure-mode-area').onclick = () => setMeasureMode('area');
  // Nút "Xoá đối tượng này" trong bảng thông tin của đối tượng đo
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-del-measure]');
    if (b) { ev.preventDefault(); deleteMeasure(Number(b.getAttribute('data-del-measure'))); }
  });
  document.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target.tagName || ''))) return;
    if ((e.key === 'Delete' || (e.key === 'Backspace' && !mPts.length)) && selectedMeasure !== null) { e.preventDefault(); deleteMeasure(selectedMeasure); return; }
    if (!measureMode) return;
    if (e.key === 'Escape') { if (mPts.length) finishMeasure(); else setMeasureMode(null); }
    else if (e.key === 'Backspace') { e.preventDefault(); $('measure-undo').click(); }
    else if (e.key === 'Enter') finishMeasure();
  });
  measureLayer.addTo(map);

  // ---------- Google Street View và Google Earth ----------
  // Có khoá: nhúng Street View bằng Maps Embed API (miễn phí, không giới hạn lượt).
  // Không có khoá: mở Street View trên Google Maps ở thẻ mới (Maps URLs, không cần khoá).
  let pickStreetView = false;
  let svMarker = null;
  function setPickStreetView(on) {
    if (on && measuring) setMeasuring(false);
    pickStreetView = on;
    $('btn-sv').classList.toggle('active', on);
    $('map').classList.toggle('picking', on);
    if (on) toast('Bấm vào một điểm trên bản đồ để xem Street View tại đó (Esc để huỷ).', 4000);
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pickStreetView) setPickStreetView(false); });
  map.on('click', (e) => { if (!pickStreetView) return; setPickStreetView(false); openStreetView(e.latlng.lat, e.latlng.lng); });

  const streetViewUrl = (lat, lng, heading) => 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=' + lat.toFixed(6) + ',' + lng.toFixed(6) +
    (heading != null ? '&heading=' + Math.round(heading) : '');
  const googleEarthUrl = (lat, lng) => 'https://earth.google.com/web/@' + lat.toFixed(6) + ',' + lng.toFixed(6) + ',20a,900d,35y,0h,55t,0r';
  const googleMapsUrl = (lat, lng) => 'https://www.google.com/maps/search/?api=1&query=' + lat.toFixed(6) + ',' + lng.toFixed(6);

  /** Ba liên kết Google dùng trong cửa sổ thông tin của ga và lớp phụ. */
  function googleLinksHtml(lat, lng) {
    return `<div class="glinks"><a href="#" data-sv="${lat},${lng}">🚶 Street View</a>` +
      `<a href="${googleEarthUrl(lat, lng)}" target="_blank" rel="noopener">🌏 Google Earth</a>` +
      `<a href="${googleMapsUrl(lat, lng)}" target="_blank" rel="noopener">📍 Google Maps</a></div>`;
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[data-sv]');
    if (!a) return;
    e.preventDefault();
    const [lat, lng] = a.dataset.sv.split(',').map(Number);
    openStreetView(lat, lng);
  });

  function openStreetView(lat, lng, heading) {
    if (svMarker) map.removeLayer(svMarker);
    svMarker = L.circleMarker([lat, lng], { radius: 7, color: '#f59e0b', weight: 3, fillColor: '#fff', fillOpacity: 1 }).addTo(map);
    if (!GOOGLE_KEY) {   // không có khoá: mở Google Maps ở thẻ mới
      window.open(streetViewUrl(lat, lng, heading), '_blank', 'noopener');
      return;
    }
    const q = new URLSearchParams({ key: GOOGLE_KEY, location: lat.toFixed(6) + ',' + lng.toFixed(6), fov: 90, pitch: 0, language: 'vi', region: 'VN' });
    if (heading != null) q.set('heading', Math.round(heading));
    $('sv-frame').src = 'https://www.google.com/maps/embed/v1/streetview?' + q;
    $('sv-title').textContent = 'Street View · ' + lat.toFixed(5) + ', ' + lng.toFixed(5);
    $('sv-open').href = streetViewUrl(lat, lng, heading);
    $('sv-earth').href = googleEarthUrl(lat, lng);
    appEl.classList.add('sv-open');
    setTimeout(() => map.invalidateSize(), 60);
  }
  $('sv-close').onclick = () => {
    appEl.classList.remove('sv-open'); $('sv-frame').src = 'about:blank';
    if (svMarker) { map.removeLayer(svMarker); svMarker = null; }
    setTimeout(() => map.invalidateSize(), 60);
  };

  // ======================================================================
  // 3. BẢN ĐỒ CHÍNH: TUYẾN + GA
  // ======================================================================
  const LABEL_MIN_ZOOM = 13;
  const PLAN_MIN_ZOOM = 14;
  // Ranh giới GPMB của ga (layer có chữ "GPMB", vd "!!! Ranh GPMB", "RANH GIOI GPMB GA"): luôn vẽ đường màu đỏ
  const GPMB_COLOR = '#e3000f';
  const isGpmbLayer = (layer) => /gpmb/i.test(String(layer || ''));
  let mainData = null;          // GeoJSON đang hiển thị
  // Bản đồ rỗng: dùng khi máy chủ chưa có bản đồ chính (dữ liệu không còn để trên GitHub)
  const EMPTY_MAIN = { type: 'FeatureCollection', metadata: { lines: [] }, features: [] };
  let savedMain = null;         // { data, info } bản đang dùng (để quay lại sau khi xem trước)
  let lines = [];               // [{id, name, color}]
  let groups = {};              // id -> {track, stations, stationList, length}
  let stationIndex = {};        // mã ga -> {latlng, line, marker}
  const visible = loadState('visible', {});
  const isVisible = (id) => visible[id] !== false;
  const showStations = () => $('opt-stations').checked;

  function codeKey(code) {
    const m = code.match(/^S(\d+)(B?)\.(\d*)(.*)$/);
    return m ? [parseInt(m[1], 10), m[2] ? 1 : 0, parseInt(m[3] || '0', 10), m[4]] : [999, 0, 0, code];
  }
  function cmpCodes(a, b) {
    const ka = codeKey(a), kb = codeKey(b);
    for (let i = 0; i < 4; i++) { if (ka[i] < kb[i]) return -1; if (ka[i] > kb[i]) return 1; }
    return 0;
  }

  /** Vẽ (lại) toàn bộ tuyến và ga từ một GeoJSON. */
  function renderMain(data) {
    Object.values(groups).forEach(g => { map.removeLayer(g.track); map.removeLayer(g.stations); map.removeLayer(g.plans); });
    groups = {}; stationIndex = {}; mainData = data;
    if (typeof resetRouteWards === 'function') resetRouteWards();   // ranh giới theo hồ sơ nằm trong bản đồ chính
    lines = (data.metadata && data.metadata.lines) || [];
    const lineById = Object.fromEntries(lines.map(l => [l.id, l]));
    lines.forEach(ln => { groups[ln.id] = { track: L.featureGroup(), stations: L.featureGroup(), plans: L.featureGroup(), stationList: [], length: 0, planCount: 0 }; });

    data.features.forEach(f => {
      const p = f.properties || {}, g = groups[p.line], ln = lineById[p.line];
      if (!g || !f.geometry) return;
      if (p.kind === 'line' || p.kind === 'gap') {
        const latlngs = f.geometry.coordinates.map(ls => ls.map(c => [c[1], c[0]]));
        const dashed = p.kind === 'gap';
        if (!dashed) L.polyline(latlngs, { color: '#fff', weight: 7, opacity: 0.9, interactive: false }).addTo(g.track);
        const pl = L.polyline(latlngs, { color: ln.color, weight: 4, opacity: 0.95, dashArray: dashed ? '6 6' : null }).addTo(g.track);
        if (!dashed) {
          g.length += Number(p.length_km) || 0;
          pl.bindPopup(`<b>${esc(ln.name)}</b>${p.branch ? ' (nhánh)' : ''}<br>Chiều dài đoạn: ${(Number(p.length_km) || 0).toFixed(2)} km`);
          pl.on('mouseover', () => pl.setStyle({ weight: 7 }));
          pl.on('mouseout', () => pl.setStyle({ weight: 4 }));
        } else {
          pl.bindPopup(`<b>${esc(ln.name)}</b><br>Đoạn chưa có tim tuyến trong bản vẽ (nối thẳng giữa hai ga).`);
        }
      } else if (p.kind === 'spur') {
        // Đoạn tim tuyến ngoài các ga (đường vào depot, đoạn quay đầu sau ga đầu/cuối): cùng màu tuyến, nét mảnh hơn.
        // Không cộng vào chiều dài tuyến.
        const latlngs = f.geometry.coordinates.map(c => [c[1], c[0]]);
        L.polyline(latlngs, { color: '#fff', weight: 5, opacity: 0.9, interactive: false }).addTo(g.track);
        const pl = L.polyline(latlngs, { color: ln.color, weight: 3, opacity: 0.95 }).addTo(g.track);
        pl.bindPopup(`<b>${esc(ln.name)}</b> – đoạn ngoài ga<br>Đường vào depot hoặc đoạn quay đầu, theo tim tuyến trong bản vẽ<br>Chiều dài: ${(Number(p.length_km) || 0).toFixed(2)} km`);
        pl.on('mouseover', () => pl.setStyle({ weight: 6 }));
        pl.on('mouseout', () => pl.setStyle({ weight: 3 }));
      } else if (p.kind === 'station') {
        const ll = [f.geometry.coordinates[1], f.geometry.coordinates[0]];
        const m = L.circleMarker(ll, { radius: 5, color: ln.color, weight: 2.5, fillColor: '#fff', fillOpacity: 1 });
        m.bindTooltip(stationLabel(p.code, p.ward), { permanent: true, direction: 'right', offset: [6, 0], className: 'st-label' });
        const xy = (p.x_vn2000 != null) ? `VN-2000 (trục AutoCAD): X = ${Number(p.x_vn2000).toFixed(2)}, Y = ${Number(p.y_vn2000).toFixed(2)}<br>` : '';
        const ward = wardPopupHtml(p);
        const nearLink = (preview && preview.type === 'chinh' && preview.dxf && preview.data === data)
          ? `<div style="margin-top:4px"><a href="#" data-near-station="${esc(p.code)}">🔍 Layer có nét vẽ quanh ga này (thêm vào hình ga)</a></div>` : '';
        m.bindPopup(`<b>Ga ${esc(p.code)}</b>${p.name ? ' – ' + esc(p.name) : ''}<br>${esc(ln.name)}<br>${ward}${xy}WGS84: ${ll[0].toFixed(6)}, ${ll[1].toFixed(6)}<br>` +
          googleLinksHtml(ll[0], ll[1]) + nearLink);
        m.addTo(g.stations);
        g.stationList.push(p.code);
        stationIndex[p.code] = { latlng: ll, line: p.line, marker: m, ward: p.ward || '' };
        
      } else if (p.kind === 'station_plan') {
        // Hình vẽ mặt bằng ga (khung ga, ranh giới ga...) lấy từ bản vẽ DXF
        const c = f.geometry.coordinates;
        const gpmb = isGpmbLayer(p.layer);
        // Ranh GPMB: đường đỏ, không tô; các nét khác: màu tuyến, khung kín tô nhạt
        const style = gpmb ? { renderer: canvasRenderer, color: GPMB_COLOR, weight: 2.5, fill: false }
          : { renderer: canvasRenderer, color: ln.color, weight: 1.5, fillColor: ln.color, fillOpacity: 0.18 };
        const shape = f.geometry.type === 'Polygon'
          ? L.polygon(c[0].map(q => [q[1], q[0]]), style)
          : L.polyline(c.map(q => [q[1], q[0]]), style);
        shape.bindPopup(`<b>${gpmb ? 'Ranh giới GPMB ga' : 'Mặt bằng ga'} ${esc(p.station || '')}</b><br>${esc(ln.name)}<br><span class="sub">Layer: ${esc(p.layer)}${p.block ? ' · Khối: ' + esc(p.block) : ''}</span>`);
        shape.addTo(g.plans);
        g.planCount++;
      }
    });
    buildLineList();
    buildStationSearch();
    applyVisibility();
    buildDepotLayer(data);
  }

  // ---------- Depot ----------
  // Lấy từ bản đồ chính (đối tượng kind = 'depot' vùng đất, 'depot_point' vị trí, 'depot_link' đường vào depot),
  // nguồn: 5 file HTML so sánh hướng tuyến. Màu theo phương án: cả hai PA (cam), chỉ QH 1/2000 đã duyệt (tím),
  // PA điều chỉnh / đề xuất (xanh ngọc).
  const DEPOT_COLORS = { b: '#ea580c', o: '#7c3aed', n: '#0d9488' };
  const DEPOT_LABEL_ZOOM = 11;
  let depotLayer = null;
  const depotIndex = [];   // [{name, latlng, line}] để tìm kiếm
  const DEPOT_PLAN_MIN_ZOOM = 11;   // từ mức này hiện nét chi tiết; nhỏ hơn chỉ hiện khung bao của từng mặt bằng depot
  let depotPlanOutline = null;      // khung bao + tên từng mặt bằng depot (hiện khi phóng xa)
  /** Tên nhóm mặt bằng depot: tên depot theo hồ sơ nếu gắn được, nếu không lấy theo tên khối/xref, vd "Detot Xuan Dinh". */
  const depotPlanName = (p) => p.depot || String(p.block || p.layer || 'Depot').split('$0$')[0].split('|')[0].replace(/^detot\b/i, 'Depot').trim() || 'Depot';
  let depotPlanLayer = null;     // hình vẽ mặt bằng depot lấy từ DXF (kind = 'depot_plan')
  // Toàn bộ diện tích depot tô màu vàng (vùng đất depot theo hồ sơ và vùng bao hình vẽ mặt bằng depot)
  const DEPOT_FILL = { fillColor: '#facc15', fillOpacity: 0.5 };
  // Vùng tô vàng nằm ở lớp riêng DƯỚI các tuyến, ga (overlayPane, z-index 400) để không làm đổi màu, che khuất tuyến
  const DEPOT_PANE = (() => {
    if (!map.createPane) return undefined;
    const pane = map.createPane('depotFill');
    pane.style.zIndex = 350;
    return 'depotFill';
  })();
  const depotFillOpts = (extra) => Object.assign(DEPOT_PANE ? { pane: DEPOT_PANE } : {}, extra, DEPOT_FILL);

  /** Bao lồi của tập điểm [[lng, lat], ...] (thuật toán chuỗi đơn điệu), trả về vòng khép kín. */
  function convexHull(points) {
    const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (pts.length < 3) return pts;
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [], upper = [];
    for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
    const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
    hull.push(hull[0]);
    return hull;
  }
  /** Diện tích (đơn vị độ², chỉ dùng để so sánh) và kiểm tra điểm trong vòng. */
  const ringArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
  const pointInRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };

  /**
   * Vùng diện tích của một khu mặt bằng depot (để tô vàng):
   *  - các vòng khép kín ngoài cùng (không nằm trong vòng khác) đủ lớn (>= 10% vòng lớn nhất) — thường là ranh đất depot;
   *  - nếu các vòng đó phủ chưa tới nửa bao lồi của toàn bộ nét vẽ (ranh vẽ bằng nét hở), dùng bao lồi.
   * @param {Array} rings  các vòng khép kín [[lng, lat], ...]
   * @param {Array} points mọi điểm của các nét trong khu
   * @returns {Array} danh sách vòng cần tô
   */
  function depotAreaRings(rings, points) {
    const hull = convexHull(points);
    const hullArea = hull.length >= 4 ? ringArea(hull) : 0;
    const sorted = rings.map(r => ({ r, a: ringArea(r) })).sort((x, y) => y.a - x.a);
    const outer = [];
    for (const it of sorted) {
      if (sorted.length && it.a < 0.1 * sorted[0].a) break;
      const [x, y] = it.r[0];
      if (!outer.some(o => pointInRing(x, y, o.r))) outer.push(it);
    }
    const covered = outer.reduce((s, o) => s + o.a, 0);
    if (outer.length && covered >= 0.5 * hullArea) return outer.map(o => o.r);
    return hullArea > 0 ? [hull] : [];
  }

  /** Gắn tên depot cho từng nét hình vẽ depot: depot theo hồ sơ gần nhất trong 1,5 km (nếu có). */
  function nameDepotPlans(data) {
    const named = [];
    data.features.forEach(f => {
      const p = f.properties || {};
      if (p.kind === 'depot' || p.kind === 'depot_point') {
        const c = p.kind === 'depot' ? (p.label || f.geometry.coordinates[0][0]) : f.geometry.coordinates;
        named.push({ name: p.name, lon: c[0], lat: c[1] });
      }
    });
    data.features.forEach(f => {
      const p = f.properties || {};
      if (p.kind !== 'depot_plan' || !named.length) return;
      const c = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0][0] : f.geometry.coordinates[0];
      let best = null, bd = 1500;
      named.forEach(d => { const dd = distanceM(c[1], c[0], d.lat, d.lon); if (dd < bd) { bd = dd; best = d.name; } });
      if (best) p.depot = best;
    });
  }

  /**
   * Chia các nét mặt bằng depot thành từng khu theo vị trí: hai nét có khung bao cách nhau dưới 300 m là cùng một khu.
   * @returns {Map} chỉ số đối tượng trong data.features → mã khu
   */
  function clusterDepotPlans(data) {
    const items = [];
    (data.features || []).forEach((f, fi) => {
      const p = f.properties || {};
      if (p.kind !== 'depot_plan' || !f.geometry) return;
      const flat = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates;
      let s = 90, n = -90, w = 180, e = -180;
      flat.forEach(q => { s = Math.min(s, q[1]); n = Math.max(n, q[1]); w = Math.min(w, q[0]); e = Math.max(e, q[0]); });
      items.push({ fi, s, n, w, e });
    });
    const parent = items.map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    // Lưới ô 0,003° (khoảng 300 m): chỉ so các nét ở cùng ô hoặc ô kề
    const CELL = 0.003, GAP_LAT = 0.0027, GAP_LNG = 0.0029;   // 300 m theo vĩ độ / kinh độ ở Hà Nội
    const cells = new Map();
    items.forEach((it, i) => {
      const x0 = Math.floor(it.w / CELL), x1 = Math.floor(it.e / CELL), y0 = Math.floor(it.s / CELL), y1 = Math.floor(it.n / CELL);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) return;   // nét rất dài (hiếm): bỏ qua khi tìm cặp gần
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const k = x + ':' + y; let c = cells.get(k); if (!c) cells.set(k, c = []); c.push(i);
      }
    });
    cells.forEach((list, k) => {
      const [cx, cy] = k.split(':').map(Number);
      const near = [];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const c = cells.get((cx + dx) + ':' + (cy + dy)); if (c) near.push(...c); }
      for (const i of list) for (const j of near) {
        if (j <= i) continue;
        const a = items[i], b = items[j];
        if (Math.max(0, a.s - b.n, b.s - a.n) <= GAP_LAT && Math.max(0, a.w - b.e, b.w - a.e) <= GAP_LNG) parent[find(i)] = find(j);
      }
    });
    const out = new Map();
    items.forEach((it, i) => out.set(it.fi, find(i)));
    return out;
  }

  /** Tên một khu depot: tên depot theo hồ sơ (nếu nét gắn được), tên khối; không có thì "Depot gần ga …". */
  function depotGroupName(g, data) {
    const generic = /^(depots?|0|defpoints)$/i;
    const best = [...g.names.entries()].filter(([n]) => !generic.test(n)).sort((a, b) => b[1] - a[1])[0];
    if (best) return best[0];
    const lat = (g.s + g.n) / 2, lng = (g.w + g.e) / 2;
    let code = null, bd = Infinity;
    (data.features || []).forEach(f => {
      if (!f.properties || f.properties.kind !== 'station') return;
      const d = distanceM(lat, lng, f.geometry.coordinates[1], f.geometry.coordinates[0]);
      if (d < bd) { bd = d; code = f.properties.code; }
    });
    return code ? `Depot gần ga ${code}` : 'Depot';
  }

  function buildDepotLayer(data) {
    if (depotLayer && map.hasLayer(depotLayer)) map.removeLayer(depotLayer);
    if (depotPlanLayer && map.hasLayer(depotPlanLayer)) map.removeLayer(depotPlanLayer);
    depotLayer = L.featureGroup(); depotIndex.length = 0;
    if (depotPlanOutline && map.hasLayer(depotPlanOutline)) map.removeLayer(depotPlanOutline);
    depotPlanLayer = L.featureGroup(); depotPlanOutline = L.featureGroup();
    const planGroups = new Map();   // khu depot (cụm nét gần nhau) → {tên, bounds, count, line, rings, points}
    const clusterOf = clusterDepotPlans(data);
    (data.features || []).forEach((f, fi) => {
      const p = f.properties || {};
      if (p.kind !== 'depot_plan' || !f.geometry) return;
      const key = clusterOf.get(fi);
      let g = planGroups.get(key);
      if (!g) planGroups.set(key, g = { s: 90, n: -90, w: 180, e: -180, count: 0, line: p.line, rings: [], points: [], names: new Map() });
      const nm = depotPlanName(p); g.names.set(nm, (g.names.get(nm) || 0) + 1);
      const flat = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates;
      flat.forEach(q => { g.s = Math.min(g.s, q[1]); g.n = Math.max(g.n, q[1]); g.w = Math.min(g.w, q[0]); g.e = Math.max(g.e, q[0]); g.points.push(q); });
      if (f.geometry.type === 'Polygon') g.rings.push(flat);
      g.count++;
      const ln = lines.find(l => l.id === p.line) || { name: p.line, color: '#ea580c' };
      const c = f.geometry.coordinates;
      const shape = f.geometry.type === 'Polygon'
        ? L.polygon(c[0].map(q => [q[1], q[0]]), { renderer: canvasRenderer, color: '#9a3412', weight: 1.2, fill: false })
        : L.polyline(c.map(q => [q[1], q[0]]), { renderer: canvasRenderer, color: '#9a3412', weight: 1.2 });
      shape.bindPopup(`<b>Mặt bằng ${esc(depotPlanName(p))}</b><br>${esc(ln.name)}<br><span class="sub">Layer: ${esc(p.layer || '')}${p.block ? ' · Khối: ' + esc(p.block) : ''}</span>`);
      shape.addTo(depotPlanLayer);
    });
    // Vùng diện tích từng khu depot (tô vàng): hiện cả khi phóng xa (kèm tên, bấm để phóng tới) và khi phóng gần
    // (nằm dưới các nét chi tiết). Thêm vào đầu nhóm để vẽ trước, các nét chi tiết đè lên trên.
    const detail = depotPlanLayer.getLayers();
    depotPlanLayer.clearLayers();
    planGroups.forEach((g) => {
      const name = depotGroupName(g, data);
      // Khu lớn quá 3 km thì không phải một depot: không tô, chỉ vẽ khung
      const extentM = distanceM(g.s, g.w, g.n, g.e);
      const areaRings = extentM <= 3000 ? depotAreaRings(g.rings, g.points).map(r => r.map(q => [q[1], q[0]])) : [];
      areaRings.forEach(r => L.polygon(r, depotFillOpts({ color: '#ca8a04', weight: 1, interactive: false })).addTo(depotPlanLayer));
      const pad = 0.0004, box = [[g.s - pad, g.w - pad], [g.s - pad, g.e + pad], [g.n + pad, g.e + pad], [g.n + pad, g.w - pad]];
      const r = areaRings.length
        ? L.polygon(areaRings, depotFillOpts({ color: '#ca8a04', weight: 2 }))
        : L.polygon(box, Object.assign({ color: '#ca8a04', weight: 2, dashArray: '4 4', fill: false }));
      r.bindTooltip('🏭 Mặt bằng ' + esc(name), { permanent: true, direction: 'top', className: 'st-label depot-label' });
      r.bindPopup(`<b>Mặt bằng ${esc(name)}</b><br>${g.count.toLocaleString('vi-VN')} nét từ bản vẽ DXF<br><span class="sub">Phóng tới mức ${DEPOT_PLAN_MIN_ZOOM} trở lên để thấy nét chi tiết.</span>`);
      r.on('click', () => map.fitBounds([[g.s, g.w], [g.n, g.e]], { padding: [30, 30] }));
      r.addTo(depotPlanOutline);
      depotIndex.push({ name: 'Mặt bằng ' + name, latlng: [(g.s + g.n) / 2, (g.w + g.e) / 2], line: g.line, bounds: [[g.s, g.w], [g.n, g.e]] });
    });
    detail.forEach(l => depotPlanLayer.addLayer(l));   // nét chi tiết vẽ sau, nằm trên vùng tô vàng
    const nPlans = detail.length;
    $('depotplan-count').textContent = nPlans ? `${nPlans.toLocaleString('vi-VN')} nét, ${planGroups.size} khu` : 'bản đồ chưa có';
    const lineName = (id) => (lines.find(l => l.id === id) || { name: id }).name;
    (data.features || []).forEach(f => {
      const p = f.properties || {};
      if (!['depot', 'depot_point', 'depot_link'].includes(p.kind) || !f.geometry) return;
      const col = DEPOT_COLORS[p.plan] || DEPOT_COLORS.n;
      let layer, at;
      if (p.kind === 'depot') {
        // Vùng đất depot: tô vàng toàn bộ diện tích, viền giữ màu theo phương án
        layer = L.polygon(f.geometry.coordinates[0].map(c => [c[1], c[0]]), depotFillOpts({ color: col, weight: 2, dashArray: '7 4' }));
        at = p.label ? [p.label[1], p.label[0]] : null;
        if (!at) { const b = layer.getBounds(); at = [(b.getNorth() + b.getSouth()) / 2, (b.getEast() + b.getWest()) / 2]; }
      } else if (p.kind === 'depot_point') {
        at = [f.geometry.coordinates[1], f.geometry.coordinates[0]];
        layer = L.circleMarker(at, { radius: 8, color: '#fff', weight: 2, fillColor: col, fillOpacity: 0.95 });
      } else {
        layer = L.polyline(f.geometry.coordinates.map(c => [c[1], c[0]]), { color: col, weight: 2.5, dashArray: '6 4', opacity: 0.9 });
      }
      if (p.kind !== 'depot_link') {
        layer.bindTooltip('🏭 ' + esc(p.name), { permanent: true, direction: 'top', className: 'st-label depot-label' });
        depotIndex.push({ name: p.name, latlng: at, line: p.line });
      } else layer.bindTooltip(esc(p.name) + ' (đường vào depot)', { sticky: true, className: 'st-label' });
      const base = `<b>${esc(p.name)}</b><br>Hồ sơ ${esc(lineName(p.line))}<br>` +
        `<span style="color:${col};font-weight:600">● ${esc(p.plan_text || '')}</span>` +
        (p.area_ha ? `<br>Diện tích khoảng ${Number(p.area_ha).toLocaleString('vi-VN')} ha` : '');
      layer.bindPopup(base, { maxWidth: 320 });
      if (at) layer.on('click', async () => {
        const ward = await wardAtPoint(at[0], at[1]);
        layer.setPopupContent(base + `<br>Xã, phường: ${esc(ward || 'không xác định')}<br>` + googleLinksHtml(at[0], at[1]));
      });
      layer.addTo(depotLayer);
    });
    applyDepots();
  }
  /** Bật/tắt lớp depot; tên depot chỉ hiện từ mức phóng DEPOT_LABEL_ZOOM. */
  function applyDepots() {
    if (!depotLayer) return;
    // Hình vẽ mặt bằng depot: chỉ hiện khi phóng đủ gần cho bản đồ nhẹ
    const want = $('opt-depotplans').checked && depotPlanLayer.getLayers().length > 0;
    const near = map.getZoom() >= DEPOT_PLAN_MIN_ZOOM;
    const showPlans = want && near, showOutline = want && !near;
    if (showPlans && !map.hasLayer(depotPlanLayer)) depotPlanLayer.addTo(map);
    if (!showPlans && map.hasLayer(depotPlanLayer)) map.removeLayer(depotPlanLayer);
    if (showOutline && !map.hasLayer(depotPlanOutline)) depotPlanOutline.addTo(map);
    if (!showOutline && map.hasLayer(depotPlanOutline)) map.removeLayer(depotPlanOutline);
    const on = $('opt-depots').checked;
    if (on && !map.hasLayer(depotLayer)) depotLayer.addTo(map);
    if (!on && map.hasLayer(depotLayer)) map.removeLayer(depotLayer);
    const showLabel = map.getZoom() >= DEPOT_LABEL_ZOOM;
    depotLayer.eachLayer(l => { const t = l.getTooltip && l.getTooltip(); if (t && t.options && t.options.permanent !== false && t.setOpacity) t.setOpacity(showLabel ? 1 : 0); });
  }

  function applyVisibility() {
    lines.forEach(ln => {
      const g = groups[ln.id], on = isVisible(ln.id);
      if (on) g.track.addTo(map); else map.removeLayer(g.track);
      if (on && showStations()) g.stations.addTo(map); else map.removeLayer(g.stations);
      // Hình vẽ ga chỉ hiện khi phóng đủ gần để nhìn rõ (khung ga dài khoảng 200 m)
      if (on && $('opt-plans').checked && map.getZoom() >= PLAN_MIN_ZOOM) g.plans.addTo(map); else map.removeLayer(g.plans);
      const cb = document.querySelector(`input[data-line="${ln.id}"]`); if (cb) cb.checked = on;
    });
    updateLabels();
    saveState('visible', visible);
  }

  /** Viết gọn tên xã, phường để đặt cạnh mã ga: "Phường Hoàng Liệt" -> "P. Hoàng Liệt". */
  function shortWard(w) {
    if (!w) return '';
    return w.replace(/^Phường\s+/i, 'P. ').replace(/^Xã\s+/i, 'X. ').replace(/^Tỉnh\s+/i, '');
  }
  /** Nội dung nhãn ga: mã ga, kèm tên xã, phường nếu bật "Tên xã, phường cạnh mã ga". */
  function stationLabel(code, ward) {
    const withWard = $('opt-stward') && $('opt-stward').checked && ward;
    return esc(code) + (withWard ? ` <span class="st-ward">· ${esc(shortWard(ward))}</span>` : '');
  }
  /** Phần "Địa phận" trong bảng thông tin của ga. */
  function wardPopupHtml(p) {
    if (!p.ward) return '';
    let h = `Địa phận: <b>${esc(p.ward)}</b>`;
    if (p.ward_border) h += `<br><span class="sub">Giáp ranh ${esc(p.ward_border)}</span>`;
    if (p.ward_note) h += `<br><span class="sub">${esc(p.ward_note)}</span>`;
    if (p.ward_alt) h += `<br><span class="sub">Bộ dữ liệu 126 xã, phường ghi: ${esc(p.ward_alt)} (ga sát ranh giới)</span>`;
    if (p.ward_src === 'hs') h += `<br><span class="sub">Nguồn: ranh giới trong hồ sơ hướng tuyến</span>`;
    return h + '<br>';
  }
  /** Cập nhật lại chữ trên nhãn của mọi ga (khi bật/tắt tên xã, phường). */
  function refreshStationLabels() {
    saveState('show-stward', $('opt-stward').checked);
    Object.keys(stationIndex).forEach(c => {
      const s = stationIndex[c], t = s.marker.getTooltip && s.marker.getTooltip();
      if (t && s.marker.setTooltipContent) s.marker.setTooltipContent(stationLabel(c, s.ward));
    });
  }

  /** Nhãn mã ga và chữ lớp phụ chỉ hiện khi phóng đủ gần. */
  function updateLabels() {
    const z = map.getZoom();
    const showSt = $('opt-labels').checked && z >= LABEL_MIN_ZOOM;
    Object.values(stationIndex).forEach(s => { const t = s.marker.getTooltip(); if (t) t.setOpacity(showSt ? 1 : 0); });
    const showOv = $('opt-ovlabels').checked && z >= 15;
    Object.values(overlayLayers).forEach(o => o.layer.eachLayer(l => { const t = l.getTooltip && l.getTooltip(); if (t) t.setOpacity(showOv ? 1 : 0); }));
  }
  map.on('zoomend', () => { updateLabels(); applyPlansOnly(); updateWardNames(); applyDepots(); });
  /** Bật/tắt riêng lớp hình ga theo mức phóng (không đụng tới tuyến và ga). */
  function applyPlansOnly() {
    lines.forEach(ln => {
      const g = groups[ln.id]; if (!g) return;
      const show = isVisible(ln.id) && $('opt-plans').checked && map.getZoom() >= PLAN_MIN_ZOOM;
      if (show && !map.hasLayer(g.plans)) g.plans.addTo(map);
      if (!show && map.hasLayer(g.plans)) map.removeLayer(g.plans);
    });
  }

  function buildLineList() {
    const list = $('line-list'); list.innerHTML = '';
    lines.forEach(ln => {
      const g = groups[ln.id];
      const codes = [...new Set(g.stationList)].sort(cmpCodes);
      const item = document.createElement('div');
      item.className = 'item';
      item.innerHTML = `
        <div class="item-head">
          <input type="checkbox" data-line="${esc(ln.id)}">
          <span class="swatch" style="background:${esc(ln.color)}"></span>
          <span class="item-text"><div class="item-name">${esc(ln.name)}</div><div class="item-meta">${g.length.toFixed(1)} km · ${codes.length} ga${g.planCount ? ' · có hình ga' : ''}</div></span>
          <button class="icon-btn" data-act="zoom" title="Phóng tới tuyến">⌖</button>
          <button class="icon-btn" data-act="exp" title="Danh sách ga">▾</button>
        </div>
        <div class="stations">${codes.map(c => `<a href="#" data-code="${esc(c)}" title="${esc((stationIndex[c] || {}).ward || '')}">${esc(c)}</a>`).join('')}</div>`;
      const cb = item.querySelector('input');
      const flip = () => { cb.checked = !cb.checked; cb.onchange(); };
      cb.onchange = () => { visible[ln.id] = cb.checked; applyVisibility(); };
      item.querySelector('.item-text').onclick = flip;
      item.querySelector('.swatch').onclick = flip;
      item.querySelector('[data-act=zoom]').onclick = () => {
        if (!cb.checked) flip();
        if (g.track.getLayers().length) map.fitBounds(g.track.getBounds(), { padding: [30, 30] });
      };
      item.querySelector('[data-act=exp]').onclick = () => item.classList.toggle('open');
      item.querySelectorAll('.stations a').forEach(a => a.onclick = (e) => { e.preventDefault(); gotoStation(a.dataset.code); });
      list.appendChild(item);
    });
  }

  function setAll(on) { lines.forEach(l => { visible[l.id] = on; }); applyVisibility(); }
  $('all-on').onclick = () => setAll(true);
  $('all-off').onclick = () => setAll(false);
  function fitVisible() {
    const b = L.latLngBounds([]);
    lines.forEach(l => { if (isVisible(l.id) && groups[l.id].track.getLayers().length) b.extend(groups[l.id].track.getBounds()); });
    if (b.isValid()) map.fitBounds(b, { padding: [20, 20] });
  }
  $('fit-all').onclick = fitVisible;
  $('opt-stations').onchange = applyVisibility;
  $('opt-labels').onchange = updateLabels;
  $('opt-stward').checked = loadState('show-stward', false);
  $('opt-depots').checked = loadState('show-depots', true);
  $('opt-depotplans').checked = loadState('show-depotplans', true);
  $('opt-depotplans').onchange = () => {
    saveState('show-depotplans', $('opt-depotplans').checked); applyDepots();
    if ($('opt-depotplans').checked && depotPlanLayer && !depotPlanLayer.getLayers().length)
      toast('Bản đồ hiện tại chưa có hình vẽ mặt bằng depot. Cập nhật bản đồ từ file DXF có layer Depots để thêm.', 7000);
    else if ($('opt-depotplans').checked && map.getZoom() < DEPOT_PLAN_MIN_ZOOM) toast('Đang phóng xa: chỉ hiện khung bao từng mặt bằng depot. Phóng tới mức ' + DEPOT_PLAN_MIN_ZOOM + ' trở lên để thấy nét chi tiết.', 5000);
  };
  $('opt-depots').onchange = () => { saveState('show-depots', $('opt-depots').checked); applyDepots(); };
  $('opt-stward').onchange = refreshStationLabels;
  $('opt-ovlabels').onchange = updateLabels;
  $('opt-plans').checked = loadState('show-plans', true);
  $('opt-plans').onchange = () => { saveState('show-plans', $('opt-plans').checked); applyVisibility();
    if ($('opt-plans').checked && map.getZoom() < PLAN_MIN_ZOOM) toast('Hình vẽ mặt bằng ga hiện khi phóng tới mức ' + PLAN_MIN_ZOOM + ' trở lên.'); };

  function setSourceInfo(info) {
    const el = $('source-info');
    if (info && info.ten) {
      el.innerHTML = `Bản đồ chính: <b>${esc(info.ten)}</b><br>Tải lên bởi ${esc(info.nguoi_tai)} lúc ${esc(fmtTime(info.thoi_gian))}.` +
        (info.ghi_chu ? `<br>${esc(info.ghi_chu)}` : '') + '<br>Hệ VN-2000 Hà Nội đã chuyển sang WGS84.';
    } else {
      el.innerHTML = 'Máy chủ chưa có dữ liệu tuyến. Tài khoản Biên tập, Quản trị: bấm <b>⬆ Cập nhật dữ liệu tuyến</b> để nạp bản đồ.';
    }
  }

  // ======================================================================
  // 4. LỚP BẢN ĐỒ PHỤ
  // ======================================================================
  let overlayInfos = [];        // danh sách từ máy chủ
  const overlayLayers = {};     // id -> {layer, info}
  const overlayOn = loadState('overlays-on', {});

  function makeOverlayLayer(data, color, title) {
    return L.geoJSON(data, {
      renderer: canvasRenderer,
      style: () => ({ color: color, weight: 2, opacity: 0.9, fillColor: color, fillOpacity: 0.12 }),
      pointToLayer: (f, ll) => L.circleMarker(ll, { renderer: canvasRenderer, radius: f.properties && f.properties.text ? 2 : 4, color: color, weight: 1.5, fillColor: '#fff', fillOpacity: 1 }),
      onEachFeature: (f, layer) => {
        const p = f.properties || {};
        const rows = [`<b>${esc(title)}</b>`];
        if (p.text) rows.push(esc(p.text).replace(/\n/g, '<br>'));
        if (p.layer) rows.push(`<span style="color:#667085">Layer: ${esc(p.layer)}</span>`);
        Object.entries(p).forEach(([k, v]) => { if (!['text', 'layer', 'type'].includes(k) && v !== null && typeof v !== 'object') rows.push(`${esc(k)}: ${esc(v)}`); });
        layer.bindPopup(rows.join('<br>'));
        if (p.text && f.geometry && f.geometry.type === 'Point') {
          layer.bindTooltip(esc(String(p.text).split('\n')[0]), { permanent: true, direction: 'right', className: 'ov-label', offset: [3, 0] });
        }
      }
    });
  }

  function buildOverlayList() {
    const list = $('overlay-list'); list.innerHTML = '';
    if (!HAS_API) { list.innerHTML = '<div class="empty">Chưa kết nối máy chủ (xem js/cau-hinh.js).</div>'; return; }
    if (!overlayInfos.length) { list.innerHTML = '<div class="empty">Chưa có lớp phụ nào.</div>'; return; }
    const me = user;
    overlayInfos.forEach(info => {
      const canDelete = me && !mustChange && (me.vai_tro === 'quan_tri' || me.ten === info.nguoi_tai);
      const item = document.createElement('div');
      item.className = 'item';
      item.innerHTML = `
        <div class="item-head">
          <input type="checkbox" ${overlayOn[info.id] ? 'checked' : ''}>
          <span class="swatch area" style="background:${esc(info.mau || '#d9480f')}"></span>
          <span class="item-text"><div class="item-name" title="${esc(info.ten)}">${esc(info.ten)}</div>
            <div class="item-meta" title="${esc(info.ghi_chu || '')}">${esc(info.nguoi_tai)} · ${esc(fmtTime(info.thoi_gian))}</div></span>
          <button class="icon-btn" data-act="zoom" title="Phóng tới lớp">⌖</button>
          ${canDelete ? '<button class="icon-btn del" data-act="del" title="Xoá lớp">🗑</button>' : ''}
        </div>`;
      const cb = item.querySelector('input');
      cb.onchange = () => toggleOverlay(info, cb.checked);
      item.querySelector('.item-text').onclick = () => { cb.checked = !cb.checked; cb.onchange(); };
      item.querySelector('[data-act=zoom]').onclick = async () => {
        if (!cb.checked) { cb.checked = true; await toggleOverlay(info, true); }
        const o = overlayLayers[info.id];
        if (o && o.layer.getBounds().isValid()) map.fitBounds(o.layer.getBounds(), { padding: [30, 30] });
      };
      const del = item.querySelector('[data-act=del]');
      if (del) del.onclick = () => deleteOverlay(info);
      list.appendChild(item);
    });
  }

  async function toggleOverlay(info, on) {
    overlayOn[info.id] = on; saveState('overlays-on', overlayOn);
    if (!on) { if (overlayLayers[info.id]) map.removeLayer(overlayLayers[info.id].layer); return; }
    if (!overlayLayers[info.id]) {
      try {
        toast('Đang tải lớp ' + info.ten + '…', 2000);
        const data = await goi('tai_lop', { id: info.id });
        overlayLayers[info.id] = { layer: makeOverlayLayer(data, info.mau || '#d9480f', info.ten), info };
      } catch (e) { toast('Không tải được lớp: ' + e.message, 5000); return; }
    }
    overlayLayers[info.id].layer.addTo(map);
    updateLabels();
  }

  async function deleteOverlay(info) {
    if (!window.confirm(`Xoá lớp "${info.ten}"? Thao tác này không hoàn tác từ trang bản đồ.`)) return;
    try { await goi('xoa_lop', { id: info.id }); } catch (e) { toast(e.message, 5000); return; }
    if (overlayLayers[info.id]) { map.removeLayer(overlayLayers[info.id].layer); delete overlayLayers[info.id]; }
    toast('Đã xoá lớp.');
    await refreshServerList(false);
  }

  /** Lấy danh sách từ máy chủ; khi loadMain = true thì tải luôn bản đồ chính đang dùng. */
  async function refreshServerList(loadMain) {
    if (!HAS_API) return;
    const list = await goi('ds_lop');
    overlayInfos = list.phu || [];
    buildOverlayList();
    // Bật lại các lớp phụ người xem đã bật lần trước
    overlayInfos.forEach(info => { if (overlayOn[info.id] && !overlayLayers[info.id]) toggleOverlay(info, true); });
    if (loadMain && list.chinh) {
      const data = await goi('tai_lop', { id: list.chinh.id });
      savedMain = { data, info: list.chinh };
      if (!preview) { renderMain(data); setSourceInfo(list.chinh); }
    }
  }

  // ======================================================================
  // 5. ĐĂNG NHẬP, ĐỔI MẬT KHẨU, QUẢN TRỊ TÀI KHOẢN (cùng cách với Metro Simulation)
  // ======================================================================
  // Vai trò dùng chung với Metro Simulation. Tải bản đồ lên: từ bien_tap trở lên.
  const VAI_TRO = { xem: 'Chỉ xem và tính toán', bien_tap: 'Biên tập dữ liệu, thông số', quan_tri: 'Quản trị' };
  const CAP = { xem: 1, bien_tap: 2, quan_tri: 3 };
  const coQuyen = (v) => !!user && (CAP[user.vai_tro] || 0) >= CAP[v];
  let user = loadUser();        // {ten, ho_ten, vai_tro}
  let mustChange = false;       // đang buộc đổi mật khẩu

  function setUser(u) {
    user = u; saveUser(u);
    if (!u) {
      API.datToken(''); mustChange = false;
      // Đã vào bản đồ mà mất đăng nhập (đăng xuất, hết phiên): tải lại trang để quay về màn hình đăng nhập
      if (appStarted) { location.reload(); return; }
    }
    renderUserbar();
    buildOverlayList();
  }

  // ---------- Nhận diện MRB: màu và logo (khai báo trong js/cau-hinh.js) ----------
  (function applyBranding() {
    const th = (window.CAU_HINH_WEB || {}).THEME || {};
    const root = document.documentElement.style;
    if (th.primary) root.setProperty('--brand', th.primary);
    if (th.secondary) root.setProperty('--brand-2', th.secondary);
    root.setProperty('--brand-deep', th.deep || (th.primary ? shadeColor(th.primary, -14) : '#1f4d24'));
    if (th.accent) root.setProperty('--accent', th.accent);
    const logo = (window.CAU_HINH_WEB || {}).LOGO_URL;
    // Có file logo thì hiện logo; không có (hoặc lỗi) thì giữ chữ "MRB"
    document.querySelectorAll('.mrb-logo').forEach(img => {
      if (!logo) return;
      img.onload = () => { img.hidden = false; if (img.nextElementSibling) img.nextElementSibling.hidden = true; };
      img.onerror = () => { img.hidden = true; };
      img.src = logo;
    });
    if (logo) { const fav = document.createElement('link'); fav.rel = 'icon'; fav.href = logo; document.head.appendChild(fav); }
  })();
  /** Làm sáng (pct > 0) hoặc tối (pct < 0) một màu #RRGGBB. */
  function shadeColor(hex, pct) {
    const n = parseInt(hex.replace('#', ''), 16), f = (c) => Math.max(0, Math.min(255, Math.round(c + (pct / 100) * 255)));
    return '#' + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map(v => v.toString(16).padStart(2, '0')).join('');
  }

  // ---------- Hình đại diện và menu tài khoản ----------
  /** Chữ viết tắt trên hình đại diện: chữ đầu của họ và của tên, vd "Lê Hoàng Tùng" → "LT". */
  function initialsOf(u) {
    const words = String(u.ho_ten || u.ten || '?').trim().split(/\s+/);
    const first = words[0][0] || '?', last = words.length > 1 ? words[words.length - 1][0] : '';
    return (first + last).toUpperCase();
  }
  function closeUserMenu() { $('user-dropdown').hidden = true; $('avatar-btn').setAttribute('aria-expanded', 'false'); }
  function buildUserMenu() {
    // Biểu tượng nét mảnh giống menu người dùng của phần mềm Quản lý Hợp đồng
    const ICON = {
      lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
      gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
      logout: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4"/><path d="M6 12h10"/></svg>'
    };
    const items = [
      { ico: ICON.lock, text: 'Đổi mật khẩu', run: () => openPassword(false) },
      coQuyen('quan_tri') ? { ico: ICON.gear, text: 'Quản trị hệ thống', sub: 'Tài khoản, phân quyền, nhật ký', run: () => $('btn-admin').click() } : null,
      { ico: ICON.logout, text: 'Đăng xuất', cls: 'logout', run: async () => { goi('dang_xuat').catch(() => {}); setUser(null); toast('Đã đăng xuất.'); } }
    ].filter(Boolean);
    const dd = $('user-dropdown');
    dd.innerHTML = `<div class="dd-who"><span class="avatar lg" style="display:grid;place-items:center">${esc(initialsOf(user))}</span>` +
      `<div><b>${esc(user.ho_ten || user.ten)}</b><span>${esc(user.ten)} · ${esc(VAI_TRO[user.vai_tro] || user.vai_tro)}</span></div></div>`;
    items.forEach(it => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'dd-item' + (it.cls ? ' ' + it.cls : ''); b.setAttribute('role', 'menuitem');
      b.innerHTML = `${it.ico}<span>${esc(it.text)}${it.sub ? `<span class="sub">${esc(it.sub)}</span>` : ''}</span>`;
      b.onclick = () => { closeUserMenu(); it.run(); };
      dd.appendChild(b);
    });
  }
  $('avatar-btn').onclick = (e) => {
    e.stopPropagation();
    const open = $('user-dropdown').hidden;
    if (open) buildUserMenu();
    $('user-dropdown').hidden = !open; $('avatar-btn').setAttribute('aria-expanded', String(open));
  };
  document.addEventListener('click', (e) => { if (!$('user-dropdown').hidden && !e.target.closest('#user-menu')) closeUserMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('user-dropdown').hidden) closeUserMenu(); });

  function renderUserbar() {
    const bar = $('userbar');
    const logged = !!user && !mustChange;
    $('manage-section').hidden = !(logged && coQuyen('bien_tap'));
    $('btn-versions').hidden = !(logged && coQuyen('quan_tri'));
    $('btn-admin').hidden = true;   // mở từ menu hình đại diện
    $('user-menu').hidden = !user;
    closeUserMenu();
    if (!HAS_API) { bar.innerHTML = '<span class="sub">Chế độ chỉ xem (chưa cấu hình máy chủ)</span>'; return; }
    if (user) {
      $('avatar-btn').textContent = initialsOf(user);
      $('avatar-btn').title = (user.ho_ten || user.ten) + ' (' + (VAI_TRO[user.vai_tro] || user.vai_tro) + ') — bấm để mở menu';
      bar.innerHTML = coQuyen('bien_tap') ? '' : '<span class="sub">Tài khoản "chỉ xem": không tải bản đồ lên được.</span>';
    } else {
      bar.innerHTML = '<span class="who sub">Đăng nhập bằng tài khoản Metro Simulation để tải bản đồ lên</span><button class="btn small primary" id="btn-login">Đăng nhập</button>';
      $('btn-login').onclick = () => { $('login-err').textContent = ''; $('dlg-login').showModal(); $('login-user').focus(); };
    }
  }

  $('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('login-submit'); btn.disabled = true; $('login-err').textContent = 'Đang kiểm tra…';
    const pass = $('login-pass').value;
    try {
      const j = await API.goi('dang_nhap', { ten: $('login-user').value.trim(), mat_khau: pass },
        { bao: (k, n) => { $('login-err').textContent = `Đường truyền tới Google trục trặc, đang thử lại lần ${k}/${n}…`; } });
      if (!j.token) throw new Error('Máy chủ tài khoản trả lời nhưng thiếu mã phiên. Thử lại.');
      API.datToken(j.token);
      mustChange = !!j.phai_doi_mk;
      setUser(j.nguoi_dung);
      $('login-pass').value = '';
      $('dlg-login').close();
      if (mustChange) openPassword(true, pass);
      else { toast('Xin chào ' + (j.nguoi_dung.ho_ten || j.nguoi_dung.ten) + '.'); startApp(); }
    } catch (err) {
      $('login-err').textContent = err.message;
    } finally { btn.disabled = false; }
  });

  /** Mở hộp đổi mật khẩu. batBuoc = true: lần đăng nhập đầu / vừa được đặt lại, không cho huỷ. */
  function openPassword(batBuoc, mkCu) {
    mustChange = !!batBuoc;
    renderUserbar();
    $('form-password').reset();
    $('pw-err').textContent = '';
    $('pw-reason').textContent = batBuoc
      ? 'Đây là lần đăng nhập đầu tiên hoặc mật khẩu vừa được đặt lại. Hãy đặt mật khẩu mới để tiếp tục.'
      : 'Đổi mật khẩu cho tài khoản ' + (user ? user.ten : '') + '.';
    $('pw-cancel').textContent = batBuoc ? 'Đăng xuất' : 'Huỷ';
    if (mkCu) $('pw-old').value = mkCu;
    if (!$('dlg-password').open) $('dlg-password').showModal();
    $(mkCu ? 'pw-new' : 'pw-old').focus();
  }
  // Khi bắt buộc đổi mật khẩu thì không cho đóng bằng phím Esc
  $('dlg-password').addEventListener('cancel', (e) => { if (mustChange) e.preventDefault(); });
  $('pw-cancel').onclick = () => {
    $('dlg-password').close();
    if (mustChange) { goi('dang_xuat').catch(() => {}); setUser(null); toast('Đã đăng xuất.'); showGate(); }
  };
  $('form-password').addEventListener('submit', async (e) => {
    e.preventDefault();
    if ($('pw-new').value !== $('pw-new2').value) { $('pw-err').textContent = 'Hai lần nhập mật khẩu mới không khớp.'; return; }
    const btn = $('pw-submit'); btn.disabled = true; $('pw-err').textContent = 'Đang lưu…';
    try {
      const j = await API.goi('doi_mat_khau', { mat_khau_cu: $('pw-old').value, mat_khau_moi: $('pw-new').value });
      mustChange = false;
      $('form-password').reset();
      $('dlg-password').close();
      setUser(j.nguoi_dung || user);
      toast('Đã đổi mật khẩu.');
      startApp();   // lần đầu: đổi mật khẩu xong mới vào bản đồ
    } catch (err) {
      if (err.ma === 'PHIEN') { $('dlg-password').close(); setUser(null); toast(err.message, 5000); }
      else $('pw-err').textContent = err.message;
    } finally { btn.disabled = false; }
  });

  /** Mở lại trang: kiểm tra phiên cũ còn hiệu lực không. */
  async function checkSession() {
    if (!HAS_API || !API.token()) { if (user) setUser(null); return 'none'; }
    try {
      // Máy chủ kho bản đồ hỏi lại máy chủ Metro Simulation: phiên còn hiệu lực không, vai trò gì
      // Chờ tối đa 25 giây, thử lại 1 lần: không để màn hình "đang kiểm tra" treo lâu
      const j = await API.goi('toi', null, { soLan: 1, choMs: 25000 });
      mustChange = false;
      setUser(j.nguoi_dung);
      return 'ok';
    } catch (e) {
      if (e.ma === 'PHIEN') { setUser(null); return 'none'; }
      if (e.ma === 'PHAI_DOI_MK') { if (!user) user = { ten: '', ho_ten: '', vai_tro: 'xem' }; openPassword(true); return 'pw'; }
      throw e;   // lỗi đường truyền: báo ở màn hình đăng nhập
    }
  }

  // ---- Hộp quản trị tài khoản (chỉ quản trị; máy chủ kiểm tra lại quyền ở mọi thao tác) ----
  function admMsg(html, isErr) {
    const b = $('adm-msg'); b.innerHTML = html; b.hidden = !html;
    b.style.background = isErr ? '#fde8e6' : ''; b.style.borderColor = isErr ? '#f1b5ae' : '';
  }
  function admTab(i) {
    [1, 2, 3].forEach(k => { $('adm-p' + k).hidden = i !== k; $('adm-tab' + k).classList.toggle('primary', i === k); });
    if (i === 2) loadLog();
    if (i === 3) loadMapLog();
  }
  [1, 2, 3].forEach(k => { $('adm-tab' + k).onclick = () => admTab(k); });
  $('btn-admin').onclick = () => { admMsg(''); admTab(1); $('dlg-admin').showModal(); loadUsers(); };

  async function loadUsers() {
    const tb = $('adm-users');
    tb.innerHTML = '<tr><td colspan="7">Đang tải…</td></tr>';
    try {
      const j = await goi('ds_nguoi_dung');
      tb.innerHTML = j.nguoi_dung.map(n => {
        const doiMk = String(n.phai_doi_mk).toUpperCase() === 'TRUE';
        const tt = n.trang_thai === 'khoa' ? '<span class="tag red">Đã khoá</span>'
          : n.tam_khoa ? '<span class="tag yellow">Tạm khoá</span>'
          : doiMk ? '<span class="tag yellow">Chờ đổi mật khẩu</span>' : '<span class="tag">Hoạt động</span>';
        const minh = user && n.ten === user.ten;
        return `<tr data-ten="${esc(n.ten)}"><td><b>${esc(n.ten)}</b></td><td>${esc(n.ho_ten)}</td>
          <td><select data-hd="vai" ${minh ? 'disabled title="Không tự đổi vai trò của mình"' : ''}>${Object.keys(VAI_TRO).map(k => `<option value="${k}" ${k === n.vai_tro ? 'selected' : ''}>${VAI_TRO[k]}</option>`).join('')}</select></td>
          <td>${tt}</td><td>${esc(n.dang_nhap_cuoi)}</td><td>${esc(n.doi_mk_luc)}</td>
          <td>${minh
            // Tài khoản của chính mình: đổi mật khẩu bình thường (cần mật khẩu hiện tại), không đặt lại mật khẩu tạm
            ? '<button type="button" class="btn small" data-hd="doi_mk" title="Đổi mật khẩu của chính bạn">Đổi mật khẩu</button>'
            : '<button type="button" class="btn small" data-hd="dat_lai">Đặt lại mật khẩu</button>'}${minh ? '' :
            `<button type="button" class="btn small ${n.trang_thai === 'khoa' ? '' : 'danger'}" data-hd="${n.trang_thai === 'khoa' ? 'mo' : 'khoa'}">${n.trang_thai === 'khoa' ? 'Mở khoá' : 'Khoá'}</button>`}</td></tr>`;
      }).join('') || '<tr><td colspan="7">Chưa có tài khoản.</td></tr>';
    } catch (e) { tb.innerHTML = ''; admMsg(esc(e.message), true); }
  }

  /** Nhật ký tài khoản: lấy từ máy chủ Metro Simulation (số cột theo máy chủ đó). */
  async function loadLog() { await fillLog('adm-log', 'nhat_ky'); }
  /** Nhật ký bản đồ: tải lên, xoá, chọn phiên bản — lấy từ máy chủ kho bản đồ. */
  async function loadMapLog() { await fillLog('adm-maplog', 'nhat_ky_ban_do'); }
  async function fillLog(tbodyId, hd) {
    const tb = $(tbodyId);
    tb.innerHTML = '<tr><td>Đang tải…</td></tr>';
    try {
      const j = await goi(hd, { so_dong: 200 });
      tb.innerHTML = (j.dong || []).map(d => '<tr>' + d.map(x => `<td>${esc(x)}</td>`).join('') + '</tr>').join('') || '<tr><td>Chưa có nhật ký.</td></tr>';
    } catch (e) { tb.innerHTML = `<tr><td>${esc(e.message)}</td></tr>`; }
  }

  $('adm-users').addEventListener('change', async (e) => {
    const s = e.target; if (s.dataset.hd !== 'vai') return;
    const ten = s.closest('tr').dataset.ten;
    try { await goi('cap_nhat_nguoi_dung', { ten, vai_tro: s.value }); admMsg(`Đã đổi vai trò của <b>${esc(ten)}</b> thành ${esc(VAI_TRO[s.value])}.`); }
    catch (err) { admMsg(esc(err.message), true); }
    loadUsers();
  });
  // ---- Hộp hiện mật khẩu tạm ----
  // Mật khẩu tạm chỉ hiện một lần, nên hộp này đứng yên đến khi người dùng đánh dấu "đã lưu" rồi bấm Đóng:
  // không đóng bằng phím Esc, không có thao tác nào khác chen vào trong lúc hộp đang mở.
  let tempPwResolve = null;
  function showTempPassword(accountName, tempPassword, kind) {
    $('tp-title').textContent = kind === 'new' ? 'Đã tạo tài khoản mới' : 'Đã đặt lại mật khẩu';
    $('tp-intro').innerHTML = `Mật khẩu tạm của tài khoản <b>${esc(accountName)}</b>:`;
    $('tp-note').textContent = 'Mật khẩu này chỉ hiện MỘT LẦN, đóng hộp này là không xem lại được. ' +
      'Hãy chuyển cho người dùng qua kênh an toàn; người dùng phải đặt mật khẩu mới ở lần đăng nhập tới.';
    $('tp-value').value = tempPassword;
    $('tp-copied').textContent = '';
    $('tp-saved').checked = false;
    $('tp-close').disabled = true;
    $('dlg-temppw').showModal();
    $('tp-value').focus(); $('tp-value').select();
    return new Promise(resolve => { tempPwResolve = resolve; });
  }
  /** Sao chép mật khẩu tạm vào bộ nhớ tạm (clipboard); trình duyệt cũ: chọn sẵn chữ để bấm Ctrl+C. */
  async function copyTempPassword() {
    const box = $('tp-value');
    box.focus(); box.select();
    let copied = false;
    try { await navigator.clipboard.writeText(box.value); copied = true; }
    catch (e) { try { copied = document.execCommand('copy'); } catch (e2) { copied = false; } }
    $('tp-copied').textContent = copied ? '✓ Đã sao chép. Dán (Ctrl+V) vào nơi lưu trữ an toàn.' : 'Không tự sao chép được: chữ đã được chọn sẵn, hãy bấm Ctrl+C.';
    if (copied) { $('tp-saved').checked = true; $('tp-close').disabled = false; }
  }
  $('tp-copy').onclick = copyTempPassword;
  $('tp-saved').onchange = () => { $('tp-close').disabled = !$('tp-saved').checked; };
  $('dlg-temppw').addEventListener('cancel', (e) => e.preventDefault());   // không cho đóng bằng Esc
  $('tp-close').onclick = () => {
    if (!$('tp-saved').checked) return;
    $('tp-value').value = '';   // xoá khỏi trang sau khi đã lưu
    $('dlg-temppw').close();
    const done = tempPwResolve; tempPwResolve = null;
    if (done) done();
  };

  $('adm-users').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-hd]'); if (!b) return;
    const ten = b.closest('tr').dataset.ten, hd = b.dataset.hd;
    try {
      if (hd === 'doi_mk') { openPassword(false); return; }
      if (hd === 'dat_lai') {
        if (!window.confirm(`Đặt lại mật khẩu cho "${ten}"? Người dùng phải đổi mật khẩu ở lần đăng nhập tới.`)) return;
        // Gọi thẳng API (không qua goi) để lỗi phiên phát sinh sau đó không chen ngang hộp hiện mật khẩu
        const j = await API.goi('dat_lai_mat_khau', { ten });
        admMsg(`Đã đặt lại mật khẩu cho <b>${esc(j.ten)}</b>.`);
        await showTempPassword(j.ten, j.mat_khau_tam, 'reset');   // chờ người dùng sao chép và bấm Đóng
        if (user && j.ten === user.ten) {   // phòng trường hợp máy chủ cũ vẫn cho tự đặt lại: đổi mật khẩu ngay
          $('dlg-admin').close(); openPassword(true, j.mat_khau_tam); return;
        }
      } else {
        if (hd === 'khoa' && !window.confirm(`Khoá tài khoản "${ten}"? Phiên đang mở của tài khoản này sẽ bị chặn ngay.`)) return;
        await goi('cap_nhat_nguoi_dung', { ten, trang_thai: hd === 'khoa' ? 'khoa' : 'hoat_dong' });
        admMsg(`Đã ${hd === 'khoa' ? 'khoá' : 'mở khoá'} tài khoản <b>${esc(ten)}</b>.`);
      }
    } catch (err) { admMsg(esc(err.message), true); }
    loadUsers();
  });
  $('adm-create').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const j = await goi('tao_nguoi_dung', { ten: $('adm-ten').value.trim().toLowerCase(), ho_ten: $('adm-hoten').value.trim(), vai_tro: $('adm-vai').value });
      admMsg(`Đã tạo tài khoản <b>${esc(j.ten)}</b>.`);
      $('adm-ten').value = ''; $('adm-hoten').value = '';
      await showTempPassword(j.ten, j.mat_khau_tam, 'new');   // chờ người dùng sao chép và bấm Đóng
    } catch (err) { admMsg(esc(err.message), true); }
    loadUsers();
  });

  // ======================================================================
  // 6. CHUYỂN ĐỔI DXF, XEM TRƯỚC, LƯU
  // ======================================================================

  /** Bộ chuyển đổi: dùng Web Worker; nếu không được (mở bằng file://) thì chạy ngay trên trang. */
  const converter = (function () {
    let worker = null, pending = null, onProgress = null, parsedInline = null;
    try {
      // Gắn số phiên bản của trang (?v=...) để worker và các file nó nạp không bị lấy bản cũ trong bộ nhớ đệm
      const assetVersion = ((document.querySelector('script[src*="js/app.js"]') || {}).src || '').split('?')[1] || '';
      worker = new Worker('js/convert-worker.js' + (assetVersion ? '?' + assetVersion : ''));
      worker.onmessage = (ev) => {
        const m = ev.data;
        if (m.type === 'progress') { if (onProgress) onProgress(m.msg, m.frac); return; }
        const p = pending; pending = null;
        if (!p) return;
        if (m.type === 'error') p.reject(new Error(m.error)); else p.resolve(m);
      };
      worker.onerror = (e) => { if (pending) { pending.reject(new Error(e.message || 'Lỗi bộ chuyển đổi')); pending = null; } };
    } catch (e) { worker = null; }

    function send(msg, transfer, progress) {
      onProgress = progress;
      if (worker) return new Promise((resolve, reject) => { pending = { resolve, reject }; worker.postMessage(msg, transfer || []); });
      // Chạy trên trang (chậm hơn, trang có thể khựng vài giây)
      return new Promise((resolve, reject) => setTimeout(() => {
        try {
          if (msg.cmd === 'parse') {
            parsedInline = DxfConvert.parseDxf(DxfConvert.decodeDxfBuffer(msg.buffer));
            resolve({ layers: DxfConvert.summarizeLayers(parsedInline) });
          } else if (msg.cmd === 'main') resolve({ data: DxfConvert.convertMain(parsedInline, msg.opts) });
          else if (msg.cmd === 'near') resolve({ rows: DxfConvert.layersNear(parsedInline, msg.opts.points, msg.opts.radius, msg.opts.maxExtent) });
          else if (msg.cmd === 'stations') resolve({ data: DxfConvert.extractStationCandidates(parsedInline, msg.opts) });
          else resolve({ data: DxfConvert.convertOverlay(parsedInline, msg.opts) });
        } catch (err) { reject(err); }
      }, 50));
    }
    // Bộ chuyển đổi chỉ giữ MỘT file DXF đã đọc. parseId tăng mỗi lần đọc file mới, để biết bản xem trước
    // còn chọn lại layer được (cùng file) hay phải đọc lại file.
    let parseId = 0;
    return {
      get parseId() { return parseId; },
      parse: (buffer, progress) => { parseId++; return send({ cmd: 'parse', buffer }, [buffer], progress); },
      main: (opts, progress) => send({ cmd: 'main', opts }, null, progress),
      near: (opts) => send({ cmd: 'near', opts }, null, null),
      stations: (opts) => send({ cmd: 'stations', opts }, null, null),
      overlay: (opts, progress) => send({ cmd: 'overlay', opts }, null, progress)
    };
  })();

  function setProgress(barId, statusId, msg, frac) {
    const bar = $(barId); bar.classList.add('show');
    bar.firstElementChild.style.width = Math.round((frac || 0) * 100) + '%';
    $(statusId).textContent = msg + (frac != null ? ' (' + Math.round(frac * 100) + '%)' : '');
  }
  function hideProgress(barId) { $(barId).classList.remove('show'); }

  /** Danh sách layer có ô tích + ô lọc. */
  function renderLayerPicker(boxId, filterId, layers, checkedSet, badges) {
    const box = $(boxId);
    // badges (không bắt buộc): {tên layer: chuỗi ghi chú}, vd "quanh 85 ga"
    const badge = (n) => badges && badges[n] ? ` <span class="near-badge">${esc(badges[n])}</span>` : '';
    const typeText = (t) => Object.entries(t).map(([k, v]) => `${v} ${k}`).join(', ');
    box.innerHTML = layers.map(l => `<label data-name="${esc(l.name.toLowerCase())}"><input type="checkbox" value="${esc(l.name)}" data-cnt="${l.total}" ${checkedSet.has(l.name) ? 'checked' : ''}>
      <span>${esc(l.name || '(không tên)')}${l.inBlocks ? ' <span class="sub">(trong khối)</span>' : ''}${badge(l.name)}</span><span class="cnt" title="${esc(typeText(l.types))}">${l.total.toLocaleString('vi-VN')}</span></label>`).join('');

    // Ô "Chọn tất cả": tạo một lần, đặt ngay trên danh sách layer.
    // Khi đang lọc tên layer, ô này chỉ chọn / bỏ chọn các layer đang hiện theo bộ lọc.
    let all = $(boxId + '-all');
    if (!all) {
      const bar = document.createElement('div');
      bar.className = 'pick-all';
      bar.innerHTML = `<label><input type="checkbox" id="${boxId}-all"> <b>Chọn tất cả</b></label><span class="sub" id="${boxId}-count"></span>`;
      box.parentNode.insertBefore(bar, box);
      all = $(boxId + '-all');
    }
    const visibleInputs = () => [...box.querySelectorAll('label')].filter(lb => lb.style.display !== 'none').map(lb => lb.querySelector('input'));
    /** Cập nhật ô "Chọn tất cả" (đủ / một phần / không) và dòng đếm số layer, số nét đã chọn. */
    const refresh = () => {
      const vis = visibleInputs(), on = vis.filter(i => i.checked).length;
      all.checked = vis.length > 0 && on === vis.length;
      all.indeterminate = on > 0 && on < vis.length;
      const picked = [...box.querySelectorAll('input:checked')];
      const n = picked.reduce((s, i) => s + (Number(i.dataset.cnt) || 0), 0);
      $(boxId + '-count').textContent = `Đã chọn ${picked.length}/${layers.length} layer · ${n.toLocaleString('vi-VN')} nét`;
    };
    all.onchange = () => { visibleInputs().forEach(i => { i.checked = all.checked; }); refresh(); };
    box.onchange = refresh;
    $(filterId).value = '';
    $(filterId).oninput = () => {
      const q = $(filterId).value.trim().toLowerCase();
      box.querySelectorAll('label').forEach(lb => { lb.style.display = !q || lb.dataset.name.includes(q) ? '' : 'none'; });
      all.parentNode.querySelector('b').textContent = q ? 'Chọn tất cả layer đang lọc' : 'Chọn tất cả';
      refresh();
    };
    refresh();
  }
  const pickedLayers = (boxId) => [...$(boxId).querySelectorAll('input:checked')].map(i => i.value);

  // ---------- Gợi ý layer hình vẽ mặt bằng ga ----------
  // Tìm trong file DXF đang mở các layer có nét vẽ gần ga (300 m). Ga lấy từ bản xem trước (nếu có) hoặc bản đồ
  // đang dùng. Layer nền (tim tuyến, tên ga, quy hoạch, đường, điện nước…) không đưa vào nhóm "gợi ý chọn".
  let mainPlanLayers = [], planSuggest = null;
  const NOT_PLAN_LAYER = /^(defpoints|0|v-node)$|c-road|tenga|qhdd|qhdh|htkt|_gt_|duct|mep|hatch|noithat|furniture|ghichu|legen|hidden|text|dim|kihieu|symbols|audit|tim_|tim nut|mui ten|cao do|ncaodo|dan_cu|khong ?chon|khongchon/i;
  /** Toạ độ VN-2000 của các ga đang hiện (bản xem trước hoặc bản đồ chính). */
  function stationPoints(filterCode) {
    return (mainData || EMPTY_MAIN).features.filter(f => f.properties && f.properties.kind === 'station' && f.properties.x_vn2000 != null &&
      (!filterCode || f.properties.code === filterCode))
      .map(f => ({ x: f.properties.x_vn2000, y: f.properties.y_vn2000, code: f.properties.code }));
  }
  $('main-plan-suggest').onclick = async () => {
    const pts = stationPoints();
    if (!pts.length) { $('main-plan-suggest-info').textContent = 'Chưa có ga để dò: bấm "Chuyển đổi và xem trước" một lần, sau đó dùng nút "⚙ Chọn lại layer" rồi bấm lại nút này.'; return; }
    const btn = $('main-plan-suggest'); btn.disabled = true; $('main-plan-suggest-info').textContent = 'Đang dò các layer quanh ' + pts.length + ' ga…';
    try {
      const { rows } = await converter.near({ points: pts, radius: 300, maxExtent: 1500 });
      const keep = new Set(pickedLayers('main-plan-layers'));
      const badges = {}; rows.forEach(r => { badges[r.layer] = `quanh ${r.near} ga · ${r.count.toLocaleString('vi-VN')} nét`; });
      const rank = new Map(rows.map((r, i) => [r.layer, i]));
      const sorted = mainPlanLayers.slice().sort((a, b) => (rank.has(a.name) ? rank.get(a.name) : 1e6) - (rank.has(b.name) ? rank.get(b.name) : 1e6));
      renderLayerPicker('main-plan-layers', 'main-plan-filter', sorted, keep, badges);
      planSuggest = rows.filter(r => !NOT_PLAN_LAYER.test(r.layer) && r.layer.trim() !== '').map(r => r.layer);
      $('main-plan-suggest-info').textContent = `${rows.length} layer có nét vẽ trong 300 m quanh ga (đã đưa lên đầu danh sách, ghi số ga và số nét). ` +
        `Gợi ý chọn ${planSuggest.length} layer giống hình vẽ ga: ${planSuggest.slice(0, 12).join(', ')}${planSuggest.length > 12 ? '…' : ''}.`;
      $('main-plan-pick-suggest').hidden = !planSuggest.length;
    } catch (e) { $('main-plan-suggest-info').textContent = 'Không dò được: ' + e.message; }
    finally { btn.disabled = false; }
  };
  $('main-plan-pick-suggest').onclick = () => {
    if (!planSuggest) return;
    const want = new Set(planSuggest);
    $('main-plan-layers').querySelectorAll('input[type=checkbox]').forEach(i => { if (want.has(i.value)) i.checked = true; });
    $('main-plan-layers').dispatchEvent(new Event('change'));
  };

  // ---------- Layer quanh một ga (từ bảng thông tin ga khi đang xem trước bản DXF) ----------
  let nearStation = null;
  async function openNearStation(code) {
    if (!preview || preview.type !== 'chinh' || !preview.dxf || converter.parseId !== preview.dxf.parseId) {
      toast('Chỉ dùng được khi đang xem trước bản đồ vừa chuyển từ file DXF.', 5000); return;
    }
    nearStation = code;
    $('near-title').textContent = 'Layer có nét vẽ quanh ga ' + code;
    $('dlg-near').showModal();
    await loadNearList();
  }
  async function loadNearList() {
    const pts = stationPoints(nearStation);
    $('near-err').textContent = ''; $('near-list').innerHTML = '<div class="sub">Đang dò…</div>';
    try {
      const { rows } = await converter.near({ points: pts, radius: Number($('near-r').value), maxExtent: 2000 });
      const using = new Set(pickedLayers('main-plan-layers'));
      if (!rows.length) { $('near-list').innerHTML = '<div class="sub">Không có nét vẽ nào trong phạm vi này.</div>'; return; }
      $('near-list').innerHTML = rows.map(r => `<label><input type="checkbox" value="${esc(r.layer)}" ${using.has(r.layer) ? 'checked' : ''}>
        <span>${esc(r.layer || '(không tên)')}${using.has(r.layer) ? ' <span class="near-badge">đang dùng</span>' : NOT_PLAN_LAYER.test(r.layer) ? '' : ' <span class="near-badge">gợi ý</span>'}</span>
        <span class="cnt">${r.count.toLocaleString('vi-VN')}</span></label>`).join('');
    } catch (e) { $('near-list').innerHTML = ''; $('near-err').textContent = 'Không dò được: ' + e.message; }
  }
  $('near-r').onchange = loadNearList;
  $('near-apply').onclick = () => {
    // Đồng bộ lựa chọn vào danh sách layer hình ga (bước 3) rồi chuyển đổi lại (dùng lại hướng tuyến nên nhanh)
    const box = $('main-plan-layers');
    $('near-list').querySelectorAll('input[type=checkbox]').forEach(i => {
      const t = [...box.querySelectorAll('input[type=checkbox]')].find(x => x.value === i.value);
      if (t) t.checked = i.checked;
    });
    box.dispatchEvent(new Event('change'));
    $('dlg-near').close();
    toast('Đang cập nhật xem trước…', 3000);
    $('main-convert').click();
  };
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('[data-near-station]');
    if (a) { ev.preventDefault(); map.closePopup(); openNearStation(a.getAttribute('data-near-station')); }
  });

  // ---- Trạng thái xem trước ----
  let preview = null;   // {type:'chinh'|'phu', data, name, color, note, layer?}

  function startPreview(p) {
    cancelPreview(true);
    preview = p;
    if (p.type === 'chinh') {
      renderMain(p.data);
      if (!p.keepView) fitVisible();
      $('preview-text').textContent = 'Đang xem trước dữ liệu tuyến mới (chưa lưu)';
    } else {
      p.layer = makeOverlayLayer(p.data, p.color, p.name).addTo(map);
      if (!p.keepView && p.layer.getBounds().isValid()) map.fitBounds(p.layer.getBounds(), { padding: [30, 30] });
      $('preview-text').textContent = `Đang xem trước lớp "${p.name}" — ${p.data.features.length} đối tượng (chưa lưu)`;
      updateLabels();
    }
    $('preview-save').hidden = !(HAS_API && user && !mustChange);
    // Xem trước từ DXF: cho chọn lại layer mà không phải đọc lại file
    $('preview-layers').hidden = !p.dxf;
    $('preview-bar').classList.add('show');
  }

  function cancelPreview(silent) {
    if (!preview) return;
    if (preview.type === 'chinh') {
      if (savedMain) { renderMain(savedMain.data); setSourceInfo(savedMain.info); }
      else { renderMain(EMPTY_MAIN); setSourceInfo(null); }
    } else if (preview.layer) map.removeLayer(preview.layer);
    preview = null;
    $('preview-bar').classList.remove('show');
    if (!silent) toast('Đã huỷ xem trước.');
  }
  $('preview-cancel').onclick = () => cancelPreview(false);
  /** Mở lại hộp chọn layer của bản xem trước hiện tại (giữ nguyên file và các lựa chọn đã có). */
  $('preview-layers').onclick = () => {
    if (!preview || !preview.dxf) return;
    if (converter.parseId !== preview.dxf.parseId) {
      toast('File DXF của bản xem trước này đã được thay bằng file khác. Hãy chọn lại file.', 7000); return;
    }
    const dlg = preview.type === 'chinh' ? 'main' : 'ov';
    $(dlg + '-err').textContent = '';
    $(dlg + '-convert').textContent = 'Cập nhật xem trước';
    $(dlg + '-convert').disabled = false;
    $(dlg + '-status').textContent = 'Đánh dấu thêm hoặc bỏ bớt layer rồi bấm "Cập nhật xem trước" (không phải đọc lại file).';
    $(preview.type === 'chinh' ? 'dlg-main' : 'dlg-overlay').showModal();
  };
  $('preview-download').onclick = () => {
    if (!preview) return;
    const safe = (preview.name || 'ban-do').replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || 'ban-do';
    downloadText(JSON.stringify(preview.data), safe + '.geojson');
  };
  $('preview-save').onclick = () => {
    if (!preview) return;
    $('save-title').textContent = preview.type === 'chinh' ? 'Lưu dữ liệu tuyến mới' : 'Lưu lớp bản đồ phụ';
    $('save-name').value = preview.name || '';
    $('save-note').value = preview.note || '';
    $('save-err').textContent = '';
    $('dlg-save').showModal();
  };

  $('form-save').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!preview) return;
    const btn = $('save-submit'); btn.disabled = true; $('save-err').textContent = 'Đang gửi lên máy chủ…';
    try {
      const r = await goi('tai_len', {
        loai: preview.type, ten: $('save-name').value.trim(), ghi_chu: $('save-note').value.trim(),
        mau: preview.color || '', du_lieu: JSON.stringify(preview.data)
      });
      const wasMain = preview.type === 'chinh';
      if (preview.layer) map.removeLayer(preview.layer);
      preview = null;
      $('preview-bar').classList.remove('show');
      $('dlg-save').close();
      if (!wasMain) overlayOn[r.id] = true;
      await refreshServerList(wasMain);
      toast(wasMain ? 'Đã lưu và áp dụng dữ liệu tuyến mới.' : 'Đã lưu lớp phụ.');
    } catch (err) {
      $('save-err').textContent = err.message;
    } finally { btn.disabled = false; }
  });

  // ---- Hộp thoại: cập nhật dữ liệu tuyến ----
  let mainFileName = '';
  let mainGeo = null;   // file bản đồ .geojson đã chọn (thay cho DXF)
  $('btn-upload-main').onclick = () => {
    mainGeo = null; $('main-convert').textContent = 'Chuyển đổi và xem trước';
    $('main-file').value = ''; $('main-options').hidden = true; $('main-result').hidden = true;
    $('main-err').textContent = ''; $('main-status').textContent = ''; hideProgress('main-progress');
    $('main-convert').disabled = true;
    $('dlg-main').showModal();
  };
  $('main-file').onchange = async () => {
    const f = $('main-file').files[0]; if (!f) return;
    mainFileName = f.name; mainGeo = null;
    $('main-err').textContent = ''; $('main-convert').disabled = true; $('main-result').hidden = true;
    $('main-options').hidden = true; $('main-convert').textContent = 'Chuyển đổi và xem trước';
    // File bản đồ GeoJSON (vd. bản đồ gốc xuất từ trang này): xem trước luôn, không cần chọn layer
    if (/\.(geo)?json$/i.test(f.name)) {
      try {
        const gj = JSON.parse(await f.text());
        if (!gj || gj.type !== 'FeatureCollection' || !Array.isArray(gj.features)) throw new Error('không phải GeoJSON FeatureCollection');
        if (!gj.features.some(x => x.properties && x.properties.kind === 'line') || !(gj.metadata && Array.isArray(gj.metadata.lines)))
          throw new Error('file không phải bản đồ tuyến của phần mềm này (thiếu tim tuyến hoặc danh sách tuyến)');
        mainGeo = gj;
        const n = (k) => gj.features.filter(x => x.properties && x.properties.kind === k).length;
        $('main-status').textContent = `Đã đọc ${f.name}: ${gj.metadata.lines.length} tuyến, ${n('station')} ga, ${n('station_plan')} nét hình ga, ${n('ward')} xã, phường.`;
        $('main-convert').textContent = 'Xem trước'; $('main-convert').disabled = false;
      } catch (err) { $('main-err').textContent = 'Không đọc được file bản đồ: ' + err.message; }
      return;
    }
    try {
      setProgress('main-progress', 'main-status', 'Đang đọc file', 0);
      const buf = await f.arrayBuffer();
      const r = await converter.parse(buf, (m, fr) => setProgress('main-progress', 'main-status', m, fr));
      const lineLayers = r.layers.filter(l => l.types.LWPOLYLINE || l.types.POLYLINE || l.types.LINE || l.types.ARC || l.types.SPLINE);
      // Layer tim tuyến chọn sẵn: layer mặc định (C-ROAD-CNTR-N…) và mọi layer tên kiểu "tuyen 2", "Tuyến số 8", "Line 14"
      const defaults = new Set(DxfConvert.DEFAULT_ALIGN_LAYERS);
      lineLayers.forEach(l => { if (DxfConvert.ALIGN_LAYER_RE.test(l.name.trim())) defaults.add(l.name); });
      renderLayerPicker('main-layers', 'main-layer-filter', lineLayers, defaults);
      // Layer hình ga: mọi layer có nét vẽ, kể cả layer bên trong khối (block)
      const planLayers = r.layers.filter(l => l.total > (l.types.TEXT || 0) + (l.types.MTEXT || 0));
      mainPlanLayers = planLayers;
      $('main-plan-suggest-info').textContent = ''; $('main-plan-pick-suggest').hidden = true; planSuggest = null;
      // Layer hình ga chọn sẵn: layer mặc định và layer tên đúng là "Ga", "Nhà ga", "Station"
      const planDefaults = new Set(DxfConvert.DEFAULT_STATION_LAYERS);
      planLayers.forEach(l => { if (DxfConvert.isStationLayerName(l.name)) planDefaults.add(l.name); });
      renderLayerPicker('main-plan-layers', 'main-plan-filter', planLayers, planDefaults);
      // Layer depot: mặc định "Depots"; layer có chữ "depot" xếp lên đầu danh sách cho dễ chọn
      const depotFirst = planLayers.slice().sort((a, b) => (/depot/i.test(b.name) ? 1 : 0) - (/depot/i.test(a.name) ? 1 : 0));
      renderLayerPicker('main-depot-layers', 'main-depot-filter', depotFirst, new Set(DxfConvert.DEFAULT_DEPOT_LAYERS));
      $('main-options').hidden = false; $('main-convert').disabled = false;
      setProgress('main-progress', 'main-status', `Đã đọc ${f.name}: ${r.layers.length} layer.`, 1);
    } catch (err) { $('main-err').textContent = 'Không đọc được file: ' + err.message; hideProgress('main-progress'); }
  };
  $('main-convert').onclick = async () => {
    if (mainGeo) {
      const d = new Date(); const p = (n) => String(n).padStart(2, '0');
      startPreview({ type: 'chinh', data: mainGeo, name: `${mainFileName.replace(/\.(geo)?json$/i, '')} (${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()})`, note: '' });
      $('main-status').textContent = 'Kiểm tra trên bản đồ rồi bấm "Lưu lên máy chủ" ở thanh màu vàng phía trên.';
      setTimeout(() => $('dlg-main').close(), 800);
      return;
    }
    const layers = pickedLayers('main-layers');
    if (!layers.length) { $('main-err').textContent = 'Chọn ít nhất một layer tim tuyến.'; return; }
    $('main-err').textContent = ''; $('main-convert').disabled = true;
    try {
      const r = await converter.main({ alignLayers: layers, stationLayers: pickedLayers('main-plan-layers'), depotLayers: pickedLayers('main-depot-layers'), lon0: parseFloat($('main-lon0').value) || 105, sourceName: mainFileName },
        (m, fr) => setProgress('main-progress', 'main-status', m, fr));
      const md = r.data.metadata;
      $('main-result').hidden = false;
      // Số ga: "đã dò / nhãn trong bản vẽ"; tô đỏ khi bỏ nhiều ga (thường do chưa chọn layer tim tuyến của tuyến đó)
      const staCell = (s) => {
        const bad = s.labels >= 4 && s.skipped >= Math.max(3, s.labels * 0.25);
        const txt = s.labels && s.labels !== s.stations ? `${s.stations}/${s.labels}` : String(s.stations);
        return `<td class="n"${bad ? ' style="color:#b91c1c;font-weight:700" title="Nhiều ga bị bỏ: kiểm tra layer tim tuyến của tuyến này"' : ''}>${txt}</td>`;
      };
      $('main-result').innerHTML = `<table class="sum"><tr><th>Tuyến</th><th style="text-align:right">Chiều dài</th><th style="text-align:right">Số ga</th><th style="text-align:right">Nét hình ga</th></tr>` +
        md.summary.map(s => `<tr><td>${esc(s.name)}${s.spurs ? `<span class="sub"> · ${s.spurs} đoạn ngoài ga</span>` : ''}</td><td class="n">${s.km.toFixed(1)} km</td>${staCell(s)}<td class="n">${s.plans || 0}</td></tr>`).join('') + '</table>' +
        `<div class="sub" style="margin-top:4px">Đoạn ngoài ga = tim tuyến đi quá ga đầu/cuối hoặc rẽ khỏi tuyến (đường vào depot, đoạn quay đầu), vẽ nét mảnh cùng màu tuyến.</div>` +
        `<div class="sub" style="margin-top:4px">Nét hình vẽ depot: <b>${(md.depotPlans || 0).toLocaleString('vi-VN')}</b>${md.depotPlans ? ' (bật "Mặt bằng depot" ở mục Hiển thị; gõ "depot" vào ô tìm để phóng tới)' : ''}</div>` +
        (md.warnings.length ? `<div class="warn"><b>Lưu ý:</b><br>${md.warnings.map(esc).join('<br>')}</div>` : '');
      // Giữ ranh giới xã, phường và depot theo hồ sơ tuyến của bản đồ đang dùng (không có trong DXF)
      const keep = ((savedMain && savedMain.data) || mainData || EMPTY_MAIN).features
        .filter(x => x.properties && ['ward', 'city_boundary', 'depot', 'depot_point', 'depot_link'].includes(x.properties.kind));
      r.data.features.push(...keep);   // giữ cả depot theo hồ sơ
      nameDepotPlans(r.data);           // gắn tên depot (theo hồ sơ) cho hình vẽ depot từ DXF
      await enrichWards(r.data);   // tên xã, phường cho từng ga
      const d = new Date(); const p = (n) => String(n).padStart(2, '0');
      const again = !!(preview && preview.dxf && preview.type === 'chinh' && preview.dxf.parseId === converter.parseId);
      startPreview({ type: 'chinh', data: r.data, name: `${mainFileName.replace(/\.dxf$/i, '')} (${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()})`, note: '',
        dxf: { parseId: converter.parseId }, keepView: again });
      $('main-status').textContent = 'Đã chuyển đổi. Kiểm tra trên bản đồ rồi bấm "Lưu lên máy chủ" ở thanh màu vàng phía trên; muốn đổi layer bấm "⚙ Chọn lại layer".';
      setTimeout(() => $('dlg-main').close(), 1200);
    } catch (err) { $('main-err').textContent = 'Lỗi chuyển đổi: ' + err.message; }
    finally { $('main-convert').disabled = false; }
  };

  // ---- Hộp thoại: lớp phụ ----
  let ovSource = null;   // {kind:'dxf'} | {kind:'geojson', data}
  $('btn-upload-overlay').onclick = () => {
    $('ov-convert').textContent = 'Chuyển đổi và xem trước';
    $('ov-file').value = ''; $('ov-dxf-options').hidden = true; $('ov-err').textContent = '';
    $('ov-status').textContent = ''; hideProgress('ov-progress'); $('ov-convert').disabled = true;
    $('ov-name').value = ''; $('ov-note').value = ''; ovSource = null;
    $('dlg-overlay').showModal();
  };
  $('ov-file').onchange = async () => {
    const f = $('ov-file').files[0]; if (!f) return;
    $('ov-err').textContent = ''; $('ov-convert').disabled = true; $('ov-dxf-options').hidden = true;
    if (!$('ov-name').value) $('ov-name').value = f.name.replace(/\.[^.]+$/, '');
    const ext = f.name.split('.').pop().toLowerCase();
    try {
      if (ext === 'dxf') {
        setProgress('ov-progress', 'ov-status', 'Đang đọc file', 0);
        const r = await converter.parse(await f.arrayBuffer(), (m, fr) => setProgress('ov-progress', 'ov-status', m, fr));
        renderLayerPicker('ov-layers', 'ov-layer-filter', r.layers, new Set());
        $('ov-dxf-options').hidden = false;
        setProgress('ov-progress', 'ov-status', `Đã đọc ${f.name}: ${r.layers.length} layer. Chọn layer cần lấy.`, 1);
        ovSource = { kind: 'dxf' };
      } else {
        const text = await f.text();
        const gj = ext === 'kml' ? DxfConvert.kmlToGeojson(text) : DxfConvert.normalizeGeojson(JSON.parse(text), {});
        ovSource = { kind: 'geojson', data: gj };
        $('ov-status').textContent = `Đã đọc ${gj.features.length} đối tượng` + (gj.metadata && gj.metadata.convertedFromVn2000 ? ' (đã đổi từ VN-2000 sang WGS84).' : '.');
      }
      $('ov-convert').disabled = false;
    } catch (err) { $('ov-err').textContent = 'Không đọc được file: ' + err.message; hideProgress('ov-progress'); }
  };
  $('ov-convert').onclick = async () => {
    if (!ovSource) return;
    const name = $('ov-name').value.trim();
    if (!name) { $('ov-err').textContent = 'Đặt tên cho lớp.'; return; }
    $('ov-err').textContent = ''; $('ov-convert').disabled = true;
    try {
      let data = ovSource.data;
      if (ovSource.kind === 'dxf') {
        const layers = pickedLayers('ov-layers');
        if (!layers.length) { $('ov-err').textContent = 'Chọn ít nhất một layer.'; return; }
        const r = await converter.overlay({ layers, includeText: $('ov-text').checked, includeBlocks: $('ov-blocks').checked, lon0: 105 });
        data = r.data;
        if (data.metadata && data.metadata.skippedOutside) toast(`Bỏ qua ${data.metadata.skippedOutside} đối tượng không nằm trong toạ độ VN-2000.`, 5000);
      }
      if (!data.features.length) { $('ov-err').textContent = 'Không có đối tượng nào để hiển thị.'; return; }
      const again = !!(preview && preview.dxf && preview.type === 'phu' && preview.dxf.parseId === converter.parseId);
      startPreview({ type: 'phu', data, name, color: $('ov-color').value, note: $('ov-note').value.trim(),
        dxf: ovSource.kind === 'dxf' ? { parseId: converter.parseId } : null, keepView: again });
      $('dlg-overlay').close();
    } catch (err) { $('ov-err').textContent = 'Lỗi chuyển đổi: ' + err.message; }
    finally { $('ov-convert').disabled = false; }
  };

  // ======================================================================
  // 6b. ĐẶT THÊM GA TỪ FILE DXF
  // ======================================================================
  // Quy trình: chọn file DXF → bộ chuyển đổi tách các hình ga (cụm nét vẽ), tìm hướng chính và tâm của từng hình
  // → người dùng chọn hình ga và vị trí đặt (ga có sẵn, hoặc toạ độ = ga mới) → hình ga được xoay cho hướng chính
  // trùng hướng tuyến tại chỗ đặt → khung nổi bên phải cho chỉnh xoay / dời / kéo thả → "Xong" tạo bản xem trước
  // bản đồ chính (dùng lại thanh xem trước và nút "Lưu lên máy chủ" có sẵn).
  //
  // Toạ độ: mọi phép xoay, dời làm trong mặt phẳng cục bộ (mét) quanh chỗ đặt, rồi đổi về WGS84. Trong phạm vi
  // vài trăm mét sai số của cách đổi này dưới 1 cm.

  let stationImport = null;        // {fileName, parseId, result, selectedId}
  let placing = null;              // ga đang đặt (chưa xác nhận)
  let placedStations = [];         // các ga đã xác nhận trong lượt này (chưa lưu)
  const placeLayer = L.layerGroup();

  /** Mặt phẳng cục bộ quanh (lat0, lng0): x về phía đông, y về phía bắc, đơn vị mét. */
  function localFrame(lat0, lng0) {
    const phi = lat0 * Math.PI / 180;
    const mLat = 111132.954 - 559.822 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
    const mLng = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
    return {
      toXY: (lat, lng) => [(lng - lng0) * mLng, (lat - lat0) * mLat],
      toLatLng: (x, y) => [lat0 + y / mLat, lng0 + x / mLng]
    };
  }

  /** Bản đồ chính làm nền cho việc đặt ga: bản đang xem trước (nếu có) hoặc bản đang dùng. */
  function placementBaseData() {
    if (preview && preview.type === 'chinh') return preview.data;
    return (savedMain && savedMain.data) || mainData || EMPTY_MAIN;
  }

  /**
   * Điểm gần nhất trên tim tuyến. lineId: chỉ xét tuyến đó (null = mọi tuyến).
   * @returns {{line, lat, lng, dist, angle}|null} angle: hướng tuyến tại đó (độ, đo từ hướng đông, ngược chiều kim đồng hồ)
   */
  function nearestOnLines(lat, lng, lineId) {
    const fr = localFrame(lat, lng);
    let best = null;
    placementBaseData().features.forEach(f => {
      const p = f.properties || {};
      if (p.kind !== 'line' || !f.geometry || (lineId && p.line !== lineId)) return;
      const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
      parts.forEach(part => {
        for (let i = 0; i + 1 < part.length; i++) {
          const [ax, ay] = fr.toXY(part[i][1], part[i][0]), [bx, by] = fr.toXY(part[i + 1][1], part[i + 1][0]);
          const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
          if (!L2) continue;
          const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));   // chiếu gốc toạ độ (điểm cần tìm) lên đoạn
          const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(px, py);
          if (!best || d < best.dist) best = { line: p.line, x: px, y: py, dist: d, angle: Math.atan2(dy, dx) * 180 / Math.PI };
        }
      });
    });
    if (!best) return null;
    const [la, lo] = fr.toLatLng(best.x, best.y);
    return { line: best.line, lat: la, lng: lo, dist: best.dist, angle: best.angle };
  }

  /** Kinh tuyến trục VN-2000 mà bản đồ đang dùng: thử các kinh tuyến, chọn cái khớp toạ độ X, Y đã lưu của ga. */
  function detectLon0(data) {
    const st = data.features.find(f => f.properties && f.properties.kind === 'station' && f.properties.x_vn2000 != null && f.geometry);
    if (!st) return 105;
    const [lng, lat] = st.geometry.coordinates;
    let best = 105, bestErr = Infinity;
    [105, 105.5, 104.5, 105.75, 106, 106.25, 106.5, 104.75].forEach(lon0 => {
      const [x, y] = VN2000.wgs84ToVn2000(lat, lng, { lon0 });
      const err = Math.hypot(x - st.properties.x_vn2000, y - st.properties.y_vn2000);
      if (err < bestErr) { bestErr = err; best = lon0; }
    });
    return best;
  }

  const lineColor = (id) => ((lines.find(l => l.id === id) || {}).color) || '#c0392b';
  const lineName = (id) => ((lines.find(l => l.id === id) || {}).name) || id || '';
  const normDeg = (a) => ((a % 360) + 360) % 360;

  // ---------- Hộp thoại: chọn file, chọn hình ga, chọn vị trí ----------
  $('btn-add-station').onclick = () => openStationImport(false);

  /** Mở hộp thoại. keepFile = true: giữ file đã đọc (đặt thêm ga khác từ cùng file). */
  function openStationImport(keepFile) {
    $('as-err').textContent = '';
    if (!keepFile || !stationImport || stationImport.parseId !== converter.parseId) {
      stationImport = null;
      $('as-file').value = ''; $('as-options').hidden = true; $('as-place').disabled = true;
      $('as-status').textContent = ''; hideProgress('as-progress');
    }
    fillStationSelect(); fillLineSelect();
    $('dlg-addst').showModal();
  }

  /** Danh sách ga có sẵn (nhóm theo tuyến) cho chế độ "đặt vào ga có sẵn". */
  function fillStationSelect() {
    const data = placementBaseData(), byLine = {};
    data.features.forEach(f => {
      const p = f.properties || {};
      if (p.kind === 'station' && p.code) (byLine[p.line] = byLine[p.line] || []).push(p);
    });
    const keep = $('as-station').value;
    $('as-station').innerHTML = (data.metadata && data.metadata.lines || []).filter(l => byLine[l.id]).map(l =>
      `<optgroup label="${esc(l.name)}">` + byLine[l.id].sort((a, b) => cmpCodes(a.code, b.code)).map(p =>
        `<option value="${esc(p.code)}">${esc(p.code)}${p.name ? ' – ' + esc(p.name) : ''}${p.ward ? ' (' + esc(shortWard(p.ward)) + ')' : ''}</option>`).join('') + '</optgroup>').join('');
    if (keep) $('as-station').value = keep;
  }
  function fillLineSelect() {
    const keep = $('as-line').value;
    $('as-line').innerHTML = '<option value="">Tự chọn tuyến gần nhất</option>' +
      lines.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('');
    $('as-line').value = keep || '';
  }

  /** Bật / tắt khung của chế độ đặt (ga có sẵn / toạ độ). */
  function updatePlaceMode() {
    const mode = document.querySelector('input[name="as-mode"]:checked').value;
    $('as-box-station').classList.toggle('off', mode !== 'station');
    $('as-box-coord').classList.toggle('off', mode !== 'coord');
  }
  document.querySelectorAll('input[name="as-mode"]').forEach(r => r.addEventListener('change', updatePlaceMode));
  const setPlaceMode = (mode) => { document.querySelector(`input[name="as-mode"][value="${mode}"]`).checked = true; updatePlaceMode(); };

  function updateAsCoordForm() {
    const vn = $('as-sys').value === 'vn2000';
    $('as-ktt').hidden = !vn;
    $('as-a').placeholder = vn ? 'Hoành độ X, vd 586000.00' : 'Vĩ độ, vd 21.028511';
    $('as-b').placeholder = vn ? 'Tung độ Y, vd 2324500.00' : 'Kinh độ, vd 105.854167';
  }
  $('as-sys').onchange = updateAsCoordForm;

  $('as-file').onchange = async () => {
    const f = $('as-file').files[0]; if (!f) return;
    $('as-err').textContent = ''; $('as-options').hidden = true; $('as-place').disabled = true;
    try {
      setProgress('as-progress', 'as-status', 'Đang đọc file', 0);
      const buf = await f.arrayBuffer();
      await converter.parse(buf, (m, fr) => setProgress('as-progress', 'as-status', m, fr));
      stationImport = { fileName: f.name, parseId: converter.parseId, result: null, selectedId: null };
      $('as-group').value = 'auto';
      await extractStations(null);
    } catch (err) { $('as-err').textContent = 'Không đọc được file: ' + err.message; hideProgress('as-progress'); }
  };

  /** Tách các hình ga trong file đã đọc. layers: danh sách layer dùng (null = tự chọn: layer tên Ga/Station nếu có). */
  async function extractStations(layers) {
    setProgress('as-progress', 'as-status', 'Đang tách các hình ga', 0.9);
    const g = $('as-group').value;
    const r = await converter.stations({ layers, byLayer: g === 'layer' ? true : g === 'cluster' ? false : null });
    const res = r.data;
    stationImport.result = res;
    hideProgress('as-progress');
    const n = res.candidates.length;
    // Danh sách layer: luôn hiện để chọn lại; ghi chú layer Ga/Station tìm thấy
    renderLayerPicker('as-layers', 'as-layer-filter', res.layers.map(l => Object.assign({ types: {}, inBlocks: 0 }, l)), new Set(res.layers.filter(l => l.used).map(l => l.name)));
    $('as-layer-note').innerHTML = res.stationLayers.length
      ? (res.stationExact ? 'Layer tên Ga / Nhà ga / Station: ' : 'Không có layer tên đúng là Ga / Nhà ga / Station; các layer có chữ Ga / Station trong tên: ') +
        `<b>${res.stationLayers.map(esc).join('</b>, <b>')}</b>.` + (layers ? '' : ' Phần mềm đã chọn sẵn các layer này.')
      : 'Không có layer nào tên Ga / Nhà ga / Station: phần mềm dùng mọi layer (trừ khung tên). Bỏ bớt layer không phải hình ga rồi bấm "Tách lại".';
    $('as-pick-ga').disabled = !res.stationLayers.length;
    $('as-options').hidden = false;
    if (!n) {
      $('as-status').textContent = '';
      $('as-list').innerHTML = ''; $('as-place').disabled = true;
      $('as-err').textContent = 'Không tìm thấy hình vẽ nào trên các layer đã chọn.';
      return;
    }
    $('as-err').textContent = '';
    $('as-status').textContent = `Đã đọc ${stationImport.fileName}: ${n} hình ga ` +
      (res.byLayer ? '(mỗi layer một ga).' : '(gom theo cụm nét vẽ).') +
      (res.cut ? ` File rất nhiều nét, chỉ lấy ${res.maxItems.toLocaleString('vi-VN')} nét đầu: hãy chọn ít layer hơn.` : '');
    $('as-cand-filter').hidden = n <= 8; $('as-cand-filter').value = '';
    // Đơn vị: theo $INSUNITS trong file, không có thì phần mềm đoán theo kích thước
    $('as-unit').value = String(res.unitScale);
    if ($('as-unit').value !== String(res.unitScale)) $('as-unit').value = '1';
    $('as-unit-note').textContent = res.unitFromFile ? '(theo khai báo đơn vị trong file)' : '(phần mềm tự đoán theo kích thước; đổi nếu sai)';
    stationImport.selectedId = res.candidates[0].id;
    renderCandidateList();
    selectCandidate(res.candidates[0].id);
    $('as-options').hidden = false; $('as-place').disabled = false;
  }
  $('as-relayer').onclick = async () => {
    if (!stationImport || stationImport.parseId !== converter.parseId) { $('as-err').textContent = 'Hãy chọn lại file.'; return; }
    const ls = pickedLayers('as-layers');
    if (!ls.length) { $('as-err').textContent = 'Chọn ít nhất một layer.'; return; }
    $('as-err').textContent = '';
    try { await extractStations(ls); } catch (err) { $('as-err').textContent = err.message; }
  };
  $('as-unit').onchange = renderCandidateList;
  $('as-group').onchange = () => $('as-relayer').click();
  $('as-pick-ga').onclick = () => {
    const res = stationImport && stationImport.result; if (!res) return;
    const want = new Set(res.stationLayers);
    $('as-layers').querySelectorAll('input[type=checkbox]').forEach(i => { i.checked = want.has(i.value); });
    $('as-layers').dispatchEvent(new Event('change'));
    $('as-relayer').click();
  };
  // Lọc danh sách hình ga (khi file có nhiều ga)
  $('as-cand-filter').oninput = () => {
    const q = $('as-cand-filter').value.trim().toLowerCase();
    $('as-list').querySelectorAll('.as-item').forEach(el => { el.style.display = !q || el.dataset.q.includes(q) ? '' : 'none'; });
  };

  /** Ga có sẵn gần tâm hình ga (trong 500 m, khi hình vẽ theo toạ độ VN-2000, đơn vị mét): {code, dist} hoặc null. */
  function nearStationOfCandidate(c, unit) {
    if (unit !== 1 || !(c.cx > 100000 && c.cx < 900000 && c.cy > 900000 && c.cy < 2700000)) return null;
    let best = null;
    placementBaseData().features.forEach(f => {
      const p = f.properties || {};
      if (p.kind !== 'station' || p.x_vn2000 == null) return;
      const d = Math.hypot(p.x_vn2000 - c.cx, p.y_vn2000 - c.cy);
      if (d < 500 && (!best || d < best.dist)) best = { code: p.code, dist: d };
    });
    return best;
  }

  /** Hình thu nhỏ (SVG) của một hình ga, đã xoay cho hướng chính nằm ngang. */
  function candidateThumb(c) {
    const a = -c.angle * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const rot = (p) => [(p[0] - c.cx) * ca - (p[1] - c.cy) * sa, (p[0] - c.cx) * sa + (p[1] - c.cy) * ca];
    const hw = c.length / 2 || 1, hh = c.width / 2 || 1;
    // Lấy tối đa 400 nét dài nhất cho nhẹ
    const items = c.items.length > 400 ? c.items.slice().sort((x, y) => y.pts.length - x.pts.length).slice(0, 400) : c.items;
    const paths = items.map(it => 'M' + it.pts.map(p => { const q = rot(p); return q[0].toFixed(2) + ' ' + (-q[1]).toFixed(2); }).join('L') + (it.kind === 'ring' ? 'Z' : '')).join('');
    const pad = Math.max(hw, hh) * 0.04;
    return `<svg viewBox="${-hw - pad} ${-hh - pad} ${2 * (hw + pad)} ${2 * (hh + pad)}" preserveAspectRatio="xMidYMid meet">` +
      `<path d="${paths}" fill="none" stroke="#1f4d24" stroke-width="${(Math.max(hw, hh) / 120).toFixed(3)}"/></svg>`;
  }
  function renderCandidateList() {
    const res = stationImport && stationImport.result; if (!res) return;
    const sc = Number($('as-unit').value) || 1;
    $('as-list').innerHTML = res.candidates.map(c => { const near = nearStationOfCandidate(c, sc); return `<label class="as-item" data-q="${esc([c.code, c.name, c.layer, near && near.code].filter(Boolean).join(' ').toLowerCase())}">
      <input type="radio" name="as-cand" value="${c.id}" ${c.id === stationImport.selectedId ? 'checked' : ''}>
      ${candidateThumb(c)}
      <span><b>${esc(c.code || (near ? 'Gần ga ' + near.code : c.name))}</b>${(c.code || near) && c.name ? ' – ' + esc(c.name) : ''}
        <span class="sub">${(c.length * sc).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} × ${(c.width * sc).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} m · ${c.count.toLocaleString('vi-VN')} nét · hướng chính ${c.angle.toFixed(1)}°${c.layer && c.layer !== c.name ? ' · layer ' + esc(c.layer) : ''}</span>
        ${near ? `<span class="sub" style="color:#1f4d24">Vẽ theo VN-2000, cách ga ${esc(near.code)} ${Math.round(near.dist)} m</span>` : ''}
        ${c.length * sc > 3000 ? '<span class="sub" style="color:#b45309">Hình rất lớn: có thể không phải hình một ga (kiểm tra đơn vị hoặc bỏ bớt layer).</span>' : ''}</span></label>`; }).join('');
    $('as-list').querySelectorAll('input[name="as-cand"]').forEach(r => r.onchange = () => selectCandidate(Number(r.value)));
  }
  /** Chọn một hình ga: gợi ý vị trí đặt (mã ga có sẵn trùng tên → ga đó; hình vẽ ở toạ độ VN-2000 → toạ độ đó). */
  function selectCandidate(id) {
    stationImport.selectedId = id;
    const c = stationImport.result.candidates.find(x => x.id === id); if (!c) return;
    const sc = Number($('as-unit').value) || 1;
    const near = nearStationOfCandidate(c, sc);
    const exists = c.code && [...$('as-station').options].some(o => o.value === c.code);
    if (exists) { $('as-station').value = c.code; setPlaceMode('station'); }
    else if (near) { $('as-station').value = near.code; setPlaceMode('station'); }
    else if (sc === 1 && c.cx > 100000 && c.cx < 900000 && c.cy > 900000 && c.cy < 2700000) {
      // Hình ga vẽ sẵn theo VN-2000: điền toạ độ tâm hình ga
      $('as-sys').value = 'vn2000'; $('as-ktt').value = detectLon0(placementBaseData()) + '|3';
      if (!$('as-ktt').value) $('as-ktt').value = '105|3';
      updateAsCoordForm();
      $('as-a').value = c.cx.toFixed(2); $('as-b').value = c.cy.toFixed(2);
      $('as-coord-note').textContent = 'Đã điền toạ độ tâm hình ga trong bản vẽ (VN-2000).';
      setPlaceMode('coord');
    }
    if (!exists && c.code) $('as-code').value = c.code;
    if (c.name && !/^(Hình ga|Khối) /.test(c.name)) $('as-name').value = c.name;
  }

  // Chọn toạ độ trên bản đồ: đóng tạm hộp thoại, bấm lên bản đồ, mở lại hộp với toạ độ WGS84 vừa chọn
  $('as-pick').onclick = () => {
    $('dlg-addst').close();
    $('map').classList.add('picking-point');
    toast('Bấm lên bản đồ để chọn chỗ đặt ga. Bấm Esc để thôi.', 8000);
    const finish = (ll) => {
      $('map').classList.remove('picking-point');
      document.removeEventListener('keydown', onEsc);
      if (ll) {
        $('as-sys').value = 'wgs84'; updateAsCoordForm();
        $('as-a').value = ll.lat.toFixed(7); $('as-b').value = ll.lng.toFixed(7);
        $('as-coord-note').textContent = 'Đã lấy toạ độ điểm vừa bấm.';
        setPlaceMode('coord');
      }
      $('dlg-addst').showModal();
    };
    const onClick = (e) => finish(e.latlng);
    const onEsc = (e) => { if (e.key === 'Escape') { map.off('click', onClick); finish(null); } };
    map.once('click', onClick);
    document.addEventListener('keydown', onEsc);
  };

  /** Đọc lựa chọn trong hộp thoại, tạo ga đang đặt. Lỗi: hiện ở hộp thoại, trả về null. */
  function readPlacementForm() {
    const err = (m) => { $('as-err').textContent = m; return null; };
    const res = stationImport && stationImport.result;
    if (!res || stationImport.parseId !== converter.parseId) return err('Hãy chọn lại file DXF.');
    const cand = res.candidates.find(c => c.id === stationImport.selectedId);
    if (!cand) return err('Chọn một hình ga.');
    const unit = Number($('as-unit').value) || 1;
    const mode = document.querySelector('input[name="as-mode"]:checked').value;
    const data = placementBaseData();
    const base = { cand, unit, fileName: stationImport.fileName, rot: 0, flip: false, along: 0, across: 0 };
    if (mode === 'station') {
      const code = $('as-station').value;
      const st = data.features.find(f => f.properties && f.properties.kind === 'station' && f.properties.code === code);
      if (!st) return err('Chọn ga có sẵn.');
      if (placedStations.some(p => p.code === code)) return err(`Ga ${code} đã được đặt hình trong lượt này.`);
      const [lng, lat] = st.geometry.coordinates;
      const near = nearestOnLines(lat, lng, st.properties.line);
      return Object.assign(base, { mode, code, name: st.properties.name || '', line: st.properties.line,
        replace: $('as-replace').checked, lat, lng, tangent: near ? near.angle : 0, lineDist: near ? near.dist : null });
    }
    // Đặt theo toạ độ: ga mới
    const pt = coordToWgs($('as-a').value, $('as-b').value, { sys: $('as-sys').value, ktt: $('as-ktt').value });
    if (typeof pt === 'string') return err('Toạ độ: ' + pt + '.');
    const code = $('as-code').value.trim().toUpperCase();
    if (!code) return err('Nhập mã ga mới (vd S2.24B).');
    if (data.features.some(f => f.properties && f.properties.kind === 'station' && f.properties.code === code) || placedStations.some(p => p.code === code))
      return err(`Mã ga ${code} đã có. Muốn thay hình cho ga có sẵn thì chọn "Đặt vào vị trí một ga có sẵn".`);
    const near = nearestOnLines(pt.lat, pt.lng, $('as-line').value || null);
    if (!near) return err('Bản đồ chưa có tim tuyến để đặt ga.');
    const snap = $('as-snap').checked;
    if (snap && near.dist > 2000) return err(`Điểm đã chọn cách tim tuyến ${lineName(near.line)} ${(near.dist / 1000).toFixed(1)} km. Kiểm tra lại toạ độ, hoặc bỏ đánh dấu "Đặt vào điểm gần nhất trên tim tuyến".`);
    return Object.assign(base, { mode, code, name: $('as-name').value.trim(), line: near.line, replace: false,
      lat: snap ? near.lat : pt.lat, lng: snap ? near.lng : pt.lng, tangent: near.angle, lineDist: snap ? 0 : near.dist });
  }

  $('as-place').onclick = () => {
    const pl = readPlacementForm(); if (!pl) return;
    $('dlg-addst').close();
    startPlacing(pl);
  };

  // ---------- Khung nổi: chỉnh vị trí và hướng trên bản đồ ----------
  /** Góc xoay cuối cùng (độ) để đưa hướng chính của hình ga trùng hướng tuyến, cộng phần người dùng chỉnh thêm. */
  const placementAngle = (pl) => pl.tangent - pl.cand.angle + (pl.flip ? 180 : 0) + pl.rot;

  /** Tâm ga sau khi dời dọc / ngang (lat, lng). */
  function placementCenter(pl) {
    const t = pl.tangent * Math.PI / 180;
    const x = pl.along * Math.cos(t) - pl.across * Math.sin(t), y = pl.along * Math.sin(t) + pl.across * Math.cos(t);
    return localFrame(pl.lat, pl.lng).toLatLng(x, y);
  }

  /** Toạ độ WGS84 của các nét hình ga theo vị trí và góc hiện tại: [{kind, latlngs, layer}]. */
  function placementGeometry(pl) {
    const c = pl.cand, sc = pl.unit, a = placementAngle(pl) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const [clat, clng] = placementCenter(pl), fr = localFrame(clat, clng);
    return c.items.map(it => ({
      kind: it.kind, layer: it.layer,
      latlngs: it.pts.map(p => {
        const dx = (p[0] - c.cx) * sc, dy = (p[1] - c.cy) * sc;
        return fr.toLatLng(dx * ca - dy * sa, dx * sa + dy * ca);
      })
    }));
  }

  function startPlacing(pl) {
    placing = pl;
    if (!map.hasLayer(placeLayer)) placeLayer.addTo(map);
    appEl.classList.add('placing');
    ['ab-rot', 'ab-along', 'ab-across'].forEach(id => { $(id).value = 0; });
    drawPlacement();
    const [clat, clng] = placementCenter(pl);
    map.setView([clat, clng], Math.max(map.getZoom(), 17));
  }

  /** Vẽ lại các ga đã đặt (nét mảnh) và ga đang đặt (nét đậm, chấm kéo thả, mũi tên hướng tuyến). */
  function drawPlacement() {
    placeLayer.clearLayers();
    // Nét trên layer GPMB: đường đỏ, không tô (như trên bản đồ chính)
    const shape = (g, style) => {
      const st = isGpmbLayer(g.layer) ? Object.assign({}, style, { color: GPMB_COLOR, fill: false, weight: style.weight + 0.5 }) : style;
      return g.kind === 'ring' ? L.polygon(g.latlngs, Object.assign({ fillOpacity: 0.12 }, st)) : L.polyline(g.latlngs, st);
    };
    placedStations.forEach(pl => {
      const col = lineColor(pl.line);
      placementGeometry(pl).forEach(g => shape(g, { renderer: canvasRenderer, color: col, weight: 1, fillColor: col, interactive: false }).addTo(placeLayer));
    });
    const pl = placing;
    if (!pl) { updatePlacingPanel(); return; }
    const col = lineColor(pl.line);
    placementGeometry(pl).forEach(g => shape(g, { renderer: canvasRenderer, color: col, weight: 2, fillColor: col, interactive: false }).addTo(placeLayer));
    // Mũi tên hướng tuyến qua tâm ga (dài hơn hình ga một chút)
    const [clat, clng] = placementCenter(pl), fr = localFrame(clat, clng);
    const half = Math.max(30, pl.cand.length * pl.unit * 0.6), t = pl.tangent * Math.PI / 180;
    const tip = [half * Math.cos(t), half * Math.sin(t)];
    const wing = (s) => fr.toLatLng(tip[0] - 12 * Math.cos(t + s), tip[1] - 12 * Math.sin(t + s));
    L.polyline([fr.toLatLng(-tip[0], -tip[1]), fr.toLatLng(tip[0], tip[1])], { color: '#c0392b', weight: 2, dashArray: '6 6', interactive: false }).addTo(placeLayer);
    L.polyline([wing(0.45), fr.toLatLng(tip[0], tip[1]), wing(-0.45)], { color: '#c0392b', weight: 2, interactive: false }).addTo(placeLayer);
    // Chấm kéo thả ở tâm ga
    const handle = L.marker([clat, clng], { draggable: true, icon: L.divIcon({ className: '', html: '<div class="ab-handle"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }) });
    handle.on('dragend', () => movePlacingTo(handle.getLatLng()));
    handle.addTo(placeLayer);
    updatePlacingPanel();
  }

  /** Kéo chấm tâm ga tới điểm mới: tâm ga = điểm đó; nếu bật "bám tim tuyến" thì đưa về tim tuyến và lấy lại hướng tuyến. */
  function movePlacingTo(ll) {
    const pl = placing; if (!pl) return;
    pl.along = 0; pl.across = 0; $('ab-along').value = 0; $('ab-across').value = 0;
    if ($('ab-snap').checked) {
      const near = nearestOnLines(ll.lat, ll.lng, pl.line);
      if (near) { pl.lat = near.lat; pl.lng = near.lng; pl.tangent = near.angle; pl.lineDist = 0; drawPlacement(); return; }
    }
    pl.lat = ll.lat; pl.lng = ll.lng;
    const near = nearestOnLines(ll.lat, ll.lng, pl.line);
    pl.lineDist = near ? near.dist : null;
    drawPlacement();
  }

  function updatePlacingPanel() {
    const pl = placing;
    $('ab-list').innerHTML = placedStations.length
      ? 'Đã đặt (chưa lưu): ' + placedStations.map(p => `<b>${esc(p.code)}</b>`).join(', ') : '';
    if (!pl) { $('ab-info').textContent = ''; return; }
    const [clat, clng] = placementCenter(pl);
    $('ab-title').textContent = `🚉 ${pl.mode === 'station' ? 'Thay hình ga' : 'Thêm ga mới'} ${pl.code}`;
    $('ab-info').innerHTML = `${esc(lineName(pl.line))} · hình: ${esc(pl.cand.code || pl.cand.name)}<br>` +
      `Hướng tuyến ${normDeg(pl.tangent).toFixed(1)}° · hình ga xoay ${normDeg(placementAngle(pl)).toFixed(1)}°<br>` +
      `Tâm ga: ${clat.toFixed(6)}, ${clng.toFixed(6)}` +
      (pl.lineDist != null && pl.lineDist > 0.5 ? `<br><span style="color:#b45309">Cách tim tuyến ${pl.lineDist.toFixed(1)} m</span>` : '');
  }

  // Các nút chỉnh: đọc lại ô số rồi vẽ lại
  function readPlacingInputs() {
    if (!placing) return;
    placing.rot = Number($('ab-rot').value) || 0;
    placing.along = Number($('ab-along').value) || 0;
    placing.across = Number($('ab-across').value) || 0;
    drawPlacement();
  }
  ['ab-rot', 'ab-along', 'ab-across'].forEach(id => $(id).addEventListener('change', readPlacingInputs));
  const bump = (id, d) => () => { $(id).value = Math.round(((Number($(id).value) || 0) + d) * 100) / 100; readPlacingInputs(); };
  $('ab-rm').onclick = bump('ab-rot', -1); $('ab-rp').onclick = bump('ab-rot', 1);
  $('ab-am').onclick = bump('ab-along', -1); $('ab-ap').onclick = bump('ab-along', 1);
  $('ab-cm').onclick = bump('ab-across', -1); $('ab-cp').onclick = bump('ab-across', 1);
  $('ab-flip').onclick = () => { if (placing) { placing.flip = !placing.flip; drawPlacement(); } };

  /** Giữ ga đang đặt vào danh sách đã đặt. */
  function confirmPlacing() { if (placing) { placedStations.push(placing); placing = null; } }

  $('ab-more').onclick = () => { confirmPlacing(); drawPlacement(); openStationImport(true); };
  $('ab-close').onclick = () => {
    if (placedStations.length && !window.confirm(`Huỷ ga đang đặt và ${placedStations.length} ga đã đặt trước đó (chưa lưu)?`)) return;
    stopPlacing();
    toast('Đã huỷ đặt ga.');
  };
  function stopPlacing() {
    placing = null; placedStations = [];
    placeLayer.clearLayers(); map.removeLayer(placeLayer);
    appEl.classList.remove('placing');
  }

  /** Tạo các đối tượng GeoJSON cho một ga đã đặt: hình mặt bằng ga, và điểm ga (nếu là ga mới). */
  function placementFeatures(pl, lon0) {
    const round = (v) => Math.round(v * 1e7) / 1e7;
    const feats = placementGeometry(pl).map(g => {
      const coords = g.latlngs.map(q => [round(q[1]), round(q[0])]);
      const props = { kind: 'station_plan', line: pl.line, station: pl.code, layer: g.layer, src: 'dat_them_ga', file: pl.fileName };
      if (g.kind === 'ring' && coords.length >= 3) {
        const f0 = coords[0], fl = coords[coords.length - 1];
        if (f0[0] !== fl[0] || f0[1] !== fl[1]) coords.push(f0.slice());
        return { type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [coords] } };
      }
      return { type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords } };
    });
    if (pl.mode === 'coord') {
      const [lat, lng] = placementCenter(pl);
      const [x, y] = VN2000.wgs84ToVn2000(lat, lng, { lon0 });
      const props = { kind: 'station', line: pl.line, code: pl.code, x_vn2000: Math.round(x * 100) / 100, y_vn2000: Math.round(y * 100) / 100, src: 'dat_them_ga' };
      if (pl.name) props.name = pl.name;
      feats.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [round(lng), round(lat)] } });
    }
    return feats;
  }

  $('ab-done').onclick = async () => {
    confirmPlacing();
    if (!placedStations.length) { stopPlacing(); return; }
    const base = placementBaseData();
    const data = JSON.parse(JSON.stringify(base));   // bản sao: bản đồ đang dùng không bị đổi khi chưa lưu
    const lon0 = detectLon0(base);
    const replaced = new Set(placedStations.filter(p => p.mode === 'station' && p.replace).map(p => p.code));
    if (replaced.size) data.features = data.features.filter(f => !(f.properties && f.properties.kind === 'station_plan' && replaced.has(f.properties.station)));
    placedStations.forEach(pl => data.features.push(...placementFeatures(pl, lon0)));
    const added = placedStations.filter(p => p.mode === 'coord').map(p => p.code);
    if (added.length) await enrichWards(data, new Set(added));   // tên xã, phường cho ga mới
    const codes = placedStations.map(p => p.code);
    const d = new Date(), z = (n) => String(n).padStart(2, '0');
    const note = placedStations.map(p => `${p.mode === 'coord' ? 'Thêm ga' : 'Thay hình ga'} ${p.code} (${p.fileName})`).join('; ');
    stopPlacing();
    startPreview({ type: 'chinh', data, name: `Đặt thêm ga ${codes.join(', ')} (${z(d.getDate())}/${z(d.getMonth() + 1)}/${d.getFullYear()})`, note, keepView: true });
    toast('Kiểm tra trên bản đồ rồi bấm "Lưu lên máy chủ" ở thanh màu vàng phía trên.', 7000);
  };

  // ======================================================================
  // 7. PHIÊN BẢN BẢN ĐỒ CHÍNH (quản trị)
  // ======================================================================
  $('btn-versions').onclick = async () => {
    $('versions-list').textContent = 'Đang tải…'; $('ver-err').textContent = '';
    $('dlg-versions').showModal();
    let r;
    try { r = await goi('ds_phien_ban'); } catch (e) { $('versions-list').textContent = ''; $('ver-err').textContent = e.message; return; }
    if (!r.phien_ban.length) { $('versions-list').innerHTML = '<div class="empty">Chưa có phiên bản nào trên máy chủ. Trang đang dùng dữ liệu gốc kèm theo.</div>'; return; }
    $('versions-list').innerHTML = r.phien_ban.map(v => `<div class="ver"><div class="t"><b>${esc(v.ten)}</b> ${v.dang_dung ? '<span class="tag">đang dùng</span>' : ''}
      <div class="sub">${esc(v.nguoi_tai)} · ${esc(fmtTime(v.thoi_gian))}${v.ghi_chu ? ' · ' + esc(v.ghi_chu) : ''}</div></div>
      ${v.dang_dung ? '' : `<button class="btn small" data-id="${esc(v.id)}">Dùng bản này</button>`}</div>`).join('');
    $('versions-list').querySelectorAll('button[data-id]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { await goi('dung_phien_ban', { id: b.dataset.id }); }
      catch (e) { $('ver-err').textContent = e.message; b.disabled = false; return; }
      $('dlg-versions').close();
      await refreshServerList(true);
      toast('Đã chuyển sang phiên bản được chọn.');
    });
  };

  // ======================================================================
  // 8. TÌM GA, TOẠ ĐỘ CHUỘT, KHỞI ĐỘNG
  // ======================================================================
  function buildStationSearch() {
    const dl = $('station-codes'); dl.innerHTML = '';
    Object.keys(stationIndex).sort(cmpCodes).forEach(c => {
      const o = document.createElement('option'); o.value = c; o.label = stationIndex[c].ward || ''; dl.appendChild(o);
    });
    // Tên xã, phường có ga để tìm theo địa danh
    [...new Set(Object.values(stationIndex).map(s => s.ward).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'))
      .forEach(w => { const o = document.createElement('option'); o.value = w; dl.appendChild(o); });
  }
  function gotoStation(code) {
    const s = stationIndex[code]; if (!s) return;
    if (!isVisible(s.line)) { visible[s.line] = true; applyVisibility(); }
    if (!showStations()) { $('opt-stations').checked = true; applyVisibility(); }
    map.setView(s.latlng, 16);
    s.marker.openPopup();
    $('panel').classList.remove('show');
  }
  // ---------- TÌM GA, XÃ PHƯỜNG, ĐỊA ĐIỂM, TOẠ ĐỘ ----------
  // Thứ tự: mã ga → toạ độ (WGS84 hoặc VN-2000) → ga/xã, phường có tên khớp → địa điểm trên OpenStreetMap.
  // Tìm địa điểm dùng máy chủ Nominatim của OpenStreetMap (miễn phí, không cần khoá). Theo quy định sử dụng
  // của Nominatim: chỉ gửi khi người dùng bấm Tìm/Enter (không gợi ý theo từng chữ gõ), tối đa 1 yêu cầu/giây,
  // lưu lại kết quả đã tìm, ghi nguồn © OpenStreetMap.
  const NOMINATIM = 'https://nominatim.openstreetmap.org';
  const HANOI_VIEWBOX = '105.28,21.40,106.02,20.56';   // trái, trên, phải, dưới: ưu tiên kết quả trong Hà Nội
  const nominatimCache = new Map();
  let nominatimLast = 0;
  let placeMarker = null;
  let lastQuery = '';

  /** Bỏ dấu, viết hoa để so sánh (gõ không dấu vẫn tìm được). */
  const plainText = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toUpperCase().trim();

  /** Gọi Nominatim, giữ khoảng cách tối thiểu 1,1 giây giữa hai lần gọi và nhớ kết quả. */
  async function callNominatim(path, params) {
    const url = NOMINATIM + path + '?' + new URLSearchParams(Object.assign({ format: 'jsonv2', 'accept-language': 'vi' }, params));
    if (nominatimCache.has(url)) return nominatimCache.get(url);
    const wait = nominatimLast + 1100 - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    nominatimLast = Date.now();
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(r.status === 429 || r.status === 403 ? 'máy chủ tìm kiếm đang hạn chế, thử lại sau ít phút' : 'HTTP ' + r.status);
    const j = await r.json();
    nominatimCache.set(url, j);
    return j;
  }

  /** Nhận dạng toạ độ gõ vào ô tìm: "21.0285, 105.8542" (WGS84) hoặc "586000 2324500" (VN-2000, thứ tự nào cũng được). */
  function parseCoordinates(q) {
    const dms = parseDmsPair(q);
    if (dms) return dms;
    const nums = (q.replace(/,(?=\d{3}(?![\d.]))/g, '').match(/-?\d+(?:[.,]\d+)?/g) || []).map(t => parseFloat(t.replace(',', '.')));
    if (nums.length !== 2) return null;
    const [a, b] = nums;
    const isLat = v => v > 8 && v < 24, isLon = v => v > 102 && v < 110;
    if (isLat(a) && isLon(b)) return { lat: a, lng: b, kind: 'WGS84' };
    if (isLon(a) && isLat(b)) return { lat: b, lng: a, kind: 'WGS84' };
    const isE = v => v > 300000 && v < 800000, isN = v => v > 900000 && v < 2700000;
    let e = null, n = null;
    if (isE(a) && isN(b)) { e = a; n = b; } else if (isN(a) && isE(b)) { e = b; n = a; }
    if (e === null) return null;
    const [lat, lng] = VN2000.vn2000ToWgs84(e, n);
    return { lat, lng, kind: 'VN-2000' };
  }

  /** Đọc một góc độ-phút-giây: 21°01'42.6"N, 21 01 42.6 B, 105°51.25'E… Trả về số độ hoặc null. */
  function parseDmsAngle(t) {
    const m = String(t).trim().match(/^(-?\d+(?:[.,]\d+)?)\s*[°º:d ]\s*(?:(\d+(?:[.,]\d+)?)\s*['′’:m ]?\s*)?(?:(\d+(?:[.,]\d+)?)\s*(?:["″”]|''|s)?\s*)?([NSEWBĐTnsewbđt])?$/);
    if (!m) return null;
    const n = (x) => x ? parseFloat(x.replace(',', '.')) : 0;
    let v = Math.abs(n(m[1])) + n(m[2]) / 60 + n(m[3]) / 3600;
    if (m[1].startsWith('-') || /[SWsw]/.test(m[4] || '')) v = -v;
    return v;
  }
  /** Cặp vĩ độ, kinh độ dạng độ-phút-giây (có ký hiệu ° hoặc ' hoặc chữ N/E). */
  function parseDmsPair(q) {
    if (!/[°º'′"″]|\d\s*[NSEWBĐ]\b/i.test(q)) return null;
    // Tách hai góc: theo dấu phẩy/chấm phẩy, hoặc ngay sau chữ N/S/B
    let parts = q.split(/[;,]\s*(?=-?\d)/);
    if (parts.length !== 2) parts = q.split(/(?<=[NSBnsb])\s+/);
    if (parts.length !== 2) return null;
    const a = parseDmsAngle(parts[0]), b = parseDmsAngle(parts[1]);
    if (a === null || b === null) return null;
    if (Math.abs(a) <= 90 && Math.abs(b) > 90) return { lat: a, lng: b, kind: 'WGS84' };
    if (Math.abs(b) <= 90 && Math.abs(a) > 90) return { lat: b, lng: a, kind: 'WGS84' };
    return { lat: a, lng: b, kind: 'WGS84' };
  }

  /** Lấy toạ độ (và tên địa điểm nếu có) từ link Google Maps đầy đủ. Không có toạ độ: null.
   *  Ưu tiên !3d…!4d… (vị trí chính xác của địa điểm), sau đó q=/query=/ll=/destination=, cuối cùng @lat,lng (tâm màn hình). */
  function parseGoogleMapsLink(url) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    if (!/google\.|goo\.gl|g\.co/i.test(u.hostname)) return null;
    const full = decodeURIComponent(u.href);
    const num = '(-?\\d{1,3}\\.\\d+)';
    let lat = null, lng = null, m;
    if ((m = full.match(new RegExp('!3d' + num + '!4d' + num)))) { lat = +m[1]; lng = +m[2]; }
    if (lat === null) {
      for (const k of ['q', 'query', 'll', 'destination', 'center', 'viewpoint']) {
        const v = u.searchParams.get(k);
        if (v && (m = v.match(new RegExp('^\\s*' + num + '\\s*,\\s*' + num)))) { lat = +m[1]; lng = +m[2]; break; }
      }
    }
    if (lat === null && (m = full.match(new RegExp('@' + num + ',' + num)))) { lat = +m[1]; lng = +m[2]; }
    if (lat === null && (m = full.match(new RegExp('/(?:place|search|dir)/' + num + ',\\+?' + num)))) { lat = +m[1]; lng = +m[2]; }
    if (lat === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    const pm = u.pathname.match(/\/maps\/place\/([^/]+)/);
    let name = pm ? decodeURIComponent(pm[1]).replace(/\+/g, ' ') : '';
    if (/^-?\d+\.\d+,/.test(name)) name = '';
    if (!name && u.searchParams.get('q') && !/^-?\d/.test(u.searchParams.get('q'))) name = u.searchParams.get('q');
    return { lat, lng, name };
  }
  const isShortMapsLink = (t) => /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\//i.test(t);

  /** Mở một link Google Maps: link đầy đủ đọc ngay; link rút gọn nhờ máy chủ mở hộ (trình duyệt bị chặn). */
  async function openGoogleMapsLink(text) {
    let url = text.trim();
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    if (isShortMapsLink(url)) {
      toast('Đang mở link rút gọn của Google Maps…', 20000);
      try { url = (await API.goi('giai_link', { url }, { soLan: 1, choMs: 30000 })).url || url; }
      catch (e) {
        toast(e.ma === 'HANH_DONG' || /không hợp lệ|không hỗ trợ|hanh dong/i.test(e.message)
          ? 'Máy chủ bản đồ chưa có chức năng mở link rút gọn: cần cập nhật mã Apps Script (bản 2.2.0). Tạm thời: mở link trong trình duyệt, chép địa chỉ đầy đủ trên thanh địa chỉ rồi dán lại.'
          : 'Không mở được link rút gọn: ' + e.message + ' Mở link trong trình duyệt, chép địa chỉ đầy đủ rồi dán lại.', 12000);
        return;
      }
    }
    const r = parseGoogleMapsLink(url);
    if (!r) { toast('Link Google Maps này không có toạ độ. Trên Google Maps, bấm chuột phải vào địa điểm → bấm dòng toạ độ để chép, rồi dán vào đây.', 10000); return; }
    toast('Đã đọc toạ độ từ link Google Maps.', 3000);
    showPlace(r.lat, r.lng, r.name || 'Địa điểm từ Google Maps', '', { srcNote: 'Từ link Google Maps' });
  }

  /** Khoảng cách (m) giữa hai điểm WGS84 (đủ chính xác cho phạm vi một thành phố). */
  function distanceM(lat1, lng1, lat2, lng2) {
    const k = Math.PI / 180, x = (lng2 - lng1) * k * Math.cos((lat1 + lat2) / 2 * k), y = (lat2 - lat1) * k;
    return Math.hypot(x, y) * 6371000;
  }
  /** Khoảng cách ngắn nhất (m) từ một điểm tới một đường gấp khúc [[lng, lat], …]. */
  function distanceToPolyline(lat, lng, coords) {
    const k = Math.PI / 180, cx = Math.cos(lat * k) * 6371000 * k, cy = 6371000 * k;
    let best = Infinity;
    for (let i = 1; i < coords.length; i++) {
      const ax = (coords[i - 1][0] - lng) * cx, ay = (coords[i - 1][1] - lat) * cy;
      const bx = (coords[i][0] - lng) * cx, by = (coords[i][1] - lat) * cy;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
  }
  const fmtM = (m) => m < 1000 ? Math.round(m) + ' m' : (m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' km';

  /** Điểm (lat, lng) thuộc xã, phường nào: ranh giới theo hồ sơ trong bản đồ chính trước, sau đó bộ 126 xã, phường. */
  async function wardAtPoint(lat, lng) {
    const inRing = (r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c; } return c; };
    const find = (feats) => feats.find(w => w.geometry.coordinates.some(poly => inRing(poly[0]) && !poly.slice(1).some(inRing)));
    const hs = find(wardFeatures(mainData || EMPTY_MAIN));
    if (hs) return hs.properties.name;
    try { const ref = find(wardFeatures(await loadWards('ref'))); if (ref) return ref.properties.name; } catch (e) { return ''; }
    return 'Ngoài TP Hà Nội';
  }

  /** Nội dung bảng thông tin của một điểm: toạ độ, xã/phường, ga gần nhất, khoảng cách tới tim các tuyến. */
  async function placeInfoHtml(lat, lng, title, address) {
    const [e, n] = VN2000.wgs84ToVn2000(lat, lng);
    const near = Object.keys(stationIndex).map(c => ({ c, d: distanceM(lat, lng, stationIndex[c].latlng[0], stationIndex[c].latlng[1]) }))
      .sort((a, b) => a.d - b.d).slice(0, 3);
    const lineName = (id) => (lines.find(l => l.id === id) || { name: id }).name;
    const toLine = {};
    (mainData || EMPTY_MAIN).features.forEach(f => {
      const p = f.properties || {};
      if (p.kind !== 'line' || !f.geometry) return;
      f.geometry.coordinates.forEach(ls => { toLine[p.line] = Math.min(toLine[p.line] ?? Infinity, distanceToPolyline(lat, lng, ls)); });
    });
    const lineRows = Object.keys(toLine).filter(id => toLine[id] <= 3000).sort((a, b) => toLine[a] - toLine[b])
      .map(id => `${esc(lineName(id))}: <b>${fmtM(toLine[id])}</b>`);
    const ward = await wardAtPoint(lat, lng);
    return `<b>${esc(title)}</b>` + (address ? `<br><span class="sub">${esc(address)}</span>` : '') +
      `<table class="pi-table">
        <tr><td>Xã, phường</td><td>${esc(ward || 'không xác định')}</td></tr>
        <tr><td>WGS84</td><td>${lat.toFixed(6)}, ${lng.toFixed(6)}</td></tr>
        <tr><td>VN-2000</td><td>X = ${e.toFixed(2)}<br>Y = ${n.toFixed(2)}<br><span class="sub">KTT 105°, múi 3° · X là trục X trong AutoCAD (hoành độ)</span></td></tr>
        <tr><td>Ga gần nhất</td><td>${near.length ? near.map(s => `<a href="#" data-goto-station="${esc(s.c)}">${esc(s.c)}</a> (${esc(lineName(stationIndex[s.c].line))}): ${fmtM(s.d)}`).join('<br>') : 'chưa có dữ liệu ga'}</td></tr>
        <tr><td>Cách tim tuyến</td><td>${lineRows.length ? lineRows.join('<br>') : 'xa hơn 3 km'}</td></tr>
      </table>` + googleLinksHtml(lat, lng) +
      `<div style="margin-top:4px"><a href="#" data-clear-place>✕ Xoá điểm này</a></div>`;
  }

  /** Đặt ghim tại một điểm và mở bảng thông tin. reverse = true: tra thêm địa chỉ từ OpenStreetMap. */
  async function showPlace(lat, lng, title, address, opt) {
    const o = opt || {};
    if (placeMarker) map.removeLayer(placeMarker);
    const icon = L.divIcon({ className: '', html: '<span class="place-pin">📍</span>', iconSize: null });
    placeMarker = L.marker([lat, lng], { icon, zIndexOffset: 1000 }).addTo(map);
    placeMarker.bindPopup('Đang tra thông tin…', { maxWidth: 340 });
    if (o.zoom !== false) map.setView([lat, lng], Math.max(map.getZoom(), o.zoomLevel || 16));
    placeMarker.openPopup();
    let addr = address || '';
    if (o.reverse) {
      try { const j = await callNominatim('/reverse', { lat, lon: lng, zoom: 18 }); addr = (j && j.display_name) || ''; }
      catch (e) { addr = ''; }
    }
    const html = (o.srcNote ? `<div class="sub" style="margin-bottom:2px">${esc(o.srcNote)}</div>` : '') +
      await placeInfoHtml(lat, lng, title, addr) + (o.reverse && addr ? '<div class="sr-attr">Địa chỉ: © OpenStreetMap</div>' : '');
    if (placeMarker) placeMarker.setPopupContent(html);
  }
  function clearPlace() { if (placeMarker) { map.removeLayer(placeMarker); placeMarker = null; } }

  // Liên kết trong bảng thông tin điểm: tới ga, xoá điểm
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('[data-goto-station],[data-clear-place]');
    if (!a) return;
    ev.preventDefault();
    if (a.hasAttribute('data-clear-place')) clearPlace(); else gotoStation(a.getAttribute('data-goto-station'));
  });
  // Bấm chuột phải (giữ lâu trên điện thoại) lên bản đồ: thông tin điểm đó
  map.on('contextmenu', (e) => { if (appStarted && !measuring) showPlace(e.latlng.lat, e.latlng.lng, 'Điểm đã chọn', '', { reverse: true, zoom: false }); });

  /** Hiện danh sách kết quả dưới ô tìm. groups = [{title, items:[{label, sub, run}]}] */
  function renderResults(groups, note, attribution) {
    const box = $('search-results'); box.innerHTML = '';
    groups.filter(g => g.items.length).forEach(g => {
      const h = document.createElement('div'); h.className = 'sr-group'; h.textContent = g.title; box.appendChild(h);
      g.items.forEach(it => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'sr-item';
        b.innerHTML = esc(it.label) + (it.sub ? `<small>${esc(it.sub)}</small>` : '');
        b.onclick = () => { it.run(); if (window.innerWidth < 760) $('panel').classList.remove('show'); };
        box.appendChild(b);
      });
    });
    if (note) { const d = document.createElement('div'); d.className = 'sr-note'; d.textContent = note; box.appendChild(d); }
    if (attribution) { const d = document.createElement('div'); d.className = 'sr-attr'; d.textContent = 'Dữ liệu địa điểm © OpenStreetMap (Nominatim)'; box.appendChild(d); }
  }

  async function runSearch(force) {
    const raw = $('search').value.trim();
    if (!raw) { $('search-results').innerHTML = ''; return; }
    if (!force && raw === lastQuery) return;
    lastQuery = raw;
    const q = raw.toUpperCase(), keys = Object.keys(stationIndex);

    // 0. Link Google Maps (đầy đủ hoặc rút gọn)
    if (/^(https?:\/\/)?((www\.)?google\.[a-z.]+\/maps|maps\.google\.|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(raw)) {
      $('search-results').innerHTML = ''; openGoogleMapsLink(raw); return;
    }

    // 1. Đúng mã ga: tới thẳng ga
    const exact = keys.find(c => c.toUpperCase() === q);
    if (exact) { $('search-results').innerHTML = ''; gotoStation(exact); return; }

    // 2. Toạ độ
    const xy = parseCoordinates(raw);
    if (xy) { $('search-results').innerHTML = ''; showPlace(xy.lat, xy.lng, 'Toạ độ ' + xy.kind + ': ' + raw, ''); return; }

    // 3. Ga (mã bắt đầu bằng chuỗi gõ) và xã, phường có ga
    const pq = plainText(raw).replace(/^(PHUONG|XA)\s+/, '');
    const stationItems = keys.filter(c => c.toUpperCase().startsWith(q)).sort(cmpCodes).slice(0, 8)
      .map(c => ({ label: c, sub: [(lines.find(l => l.id === stationIndex[c].line) || {}).name, stationIndex[c].ward].filter(Boolean).join(' · '), run: () => gotoStation(c) }));
    const wardNames = [...new Set(keys.map(c => stationIndex[c].ward).filter(w => w && plainText(w).replace(/^(PHUONG|XA)\s+/, '').includes(pq)))];
    const wardItems = pq.length >= 2 ? wardNames.sort((a, b) => a.localeCompare(b, 'vi')).map(w => {
      const codes = keys.filter(c => stationIndex[c].ward === w).sort(cmpCodes);
      return { label: w, sub: `${codes.length} ga: ${codes.join(', ')}`, run: () => { map.fitBounds(L.latLngBounds(codes.map(c => stationIndex[c].latlng)).pad(0.5), { maxZoom: 15 }); } };
    }) : [];
    const depotItems = pq.length >= 2 ? depotIndex.filter(d => plainText(d.name).includes(pq) || (pq.length >= 3 && 'DEPOT'.includes(pq)))
      .map(d => ({ label: '🏭 ' + d.name, sub: (lines.find(l => l.id === d.line) || {}).name || '', run: () => {
        if (!$('opt-depots').checked) { $('opt-depots').checked = true; saveState('show-depots', true); applyDepots(); }
        if (d.bounds) { if (!$('opt-depotplans').checked) { $('opt-depotplans').checked = true; saveState('show-depotplans', true); }
          map.fitBounds(d.bounds, { padding: [30, 30] }); applyDepots(); }
        else map.setView(d.latlng, 15);
      } })) : [];
    const local = [{ title: 'Ga', items: stationItems }, { title: 'Xã, phường có ga', items: wardItems }, { title: 'Depot', items: depotItems }];
    // Gõ dạng mã ga (S…): không cần tìm địa điểm
    if (/^S\d/i.test(raw)) { renderResults(local, stationItems.length ? '' : 'Không có ga "' + raw + '".'); return; }

    // 4. Địa điểm trên OpenStreetMap
    renderResults(local, 'Đang tìm địa điểm…');
    try {
      const res = await callNominatim('/search', { q: raw, countrycodes: 'vn', viewbox: HANOI_VIEWBOX, bounded: 0, limit: 8 });
      if (lastQuery !== raw) return;   // người dùng đã tìm cái khác
      const placeItems = (res || []).map(r => {
        const parts = String(r.display_name || '').split(', ');
        return { label: r.name || parts[0], sub: parts.slice(r.name ? 0 : 1).join(', ').replace(/, Việt Nam$/, ''),
          run: () => showPlace(parseFloat(r.lat), parseFloat(r.lon), r.name || parts[0], r.display_name) };
      });
      const total = stationItems.length + wardItems.length + depotItems.length + placeItems.length;
      renderResults([...local, { title: 'Địa điểm', items: placeItems }],
        total ? '' : 'Không tìm thấy "' + raw + '". Thử gõ thêm tên quận/phường hoặc tên phố.', placeItems.length > 0);
      // Chỉ có một kết quả: mở luôn
      if (total === 1) (stationItems[0] || wardItems[0] || depotItems[0] || placeItems[0]).run();
    } catch (err) {
      if (lastQuery !== raw) return;
      renderResults(local, 'Không tìm được địa điểm: ' + err.message + '.');
    }
  }
  $('search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runSearch(true); } });
  $('search').addEventListener('change', () => {
    // Chọn một mã ga trong danh sách gợi ý: tới thẳng ga
    const v = $('search').value.trim().toUpperCase();
    if (stationIndex[Object.keys(stationIndex).find(c => c.toUpperCase() === v)]) runSearch(true);
  });
  $('search').addEventListener('search', () => { if (!$('search').value) { $('search-results').innerHTML = ''; lastQuery = ''; } });
  $('search-go').onclick = () => runSearch(true);

  // ---------- Báo cáo thống kê ga toàn mạng lưới (Excel) ----------
  // Tính từ bản đồ đang hiện (js/thong-ke.js), dựng file .xlsx ngay trên trình duyệt (js/xlsx-writer.js).
  function reportStats() { return ThongKe.compute(mainData || EMPTY_MAIN, { transferM: Math.max(50, Number($('rp-tr').value) || 500) }); }
  function showReportPreview() {
    try {
      const st = reportStats(), n = st.network, f0 = (v) => Math.round(v).toLocaleString('vi-VN');
      if (!n.stations) { $('rp-preview').innerHTML = '<div class="warn">Bản đồ đang hiện chưa có ga.</div>'; return; }
      $('rp-preview').innerHTML = '<table class="sum"><tr><th>Tuyến</th><th class="n">Số ga</th><th class="n">Trung chuyển</th><th class="n">TB (m)</th><th class="n">Lớn nhất</th><th class="n">Nhỏ nhất</th></tr>' +
        st.lines.map(l => `<tr><td>${esc(l.name)}</td><td class="n">${l.stations}</td><td class="n">${l.interchange}</td><td class="n">${f0(l.avg)}</td><td class="n">${l.max ? f0(l.max.d) : ''}</td><td class="n">${l.min ? f0(l.min.d) : ''}</td></tr>`).join('') +
        `<tr><th>Toàn mạng</th><th class="n">${n.stations}</th><th class="n">${n.interchangeStations}</th><th class="n">${f0(n.avg)}</th><th class="n">${n.max ? f0(n.max.d) : ''}</th><th class="n">${n.min ? f0(n.min.d) : ''}</th></tr></table>` +
        `<div class="hint">${n.transferPoints} điểm trung chuyển · ${n.n} khoảng cách ga · ${n.routeKm.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km tuyến.</div>`;
    } catch (e) { $('rp-preview').innerHTML = ''; $('rp-err').textContent = 'Không tính được: ' + e.message; }
  }
  $('btn-report').onclick = () => openReport();
  function openReport() {
    $('rp-err').textContent = ''; $('rp-lang').value = loadState('rp-lang', 'vi');
    showReportPreview(); $('dlg-report').showModal();
  }
  $('rp-tr').oninput = showReportPreview;
  $('rp-go').onclick = () => {
    $('rp-err').textContent = '';
    try {
      const st = reportStats();
      if (!st.network.stations) { $('rp-err').textContent = 'Bản đồ đang hiện chưa có ga.'; return; }
      const lang = $('rp-lang').value; saveState('rp-lang', lang);
      const d = new Date(), p2 = (x) => String(x).padStart(2, '0');
      const info = preview && preview.type === 'chinh' ? { ten: (preview.name || '') + ' (bản đang xem trước, chưa lưu)' } : (savedMain && savedMain.info) || {};
      const meta = {
        source: (lang === 'en' ? 'map ' : 'bản đồ ') + '"' + (info.ten || (mainData && mainData.metadata && mainData.metadata.source) || '') + '"',
        time: `${p2(d.getHours())}:${p2(d.getMinutes())} ${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`,
        user: user ? (user.ho_ten || user.ten) : ''
      };
      const bytes = XlsxWriter.build(ThongKe.workbook(st, lang, meta));
      const name = (lang === 'en' ? 'Station_statistics_5_lines_' : 'Thong_ke_ga_5_tuyen_') + `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}.xlsx`;
      downloadBytes(bytes, name, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      $('dlg-report').close();
      toast('Đã tạo ' + name + ' (' + st.network.stations + ' ga, ' + st.network.n + ' khoảng cách).', 6000);
    } catch (e) { $('rp-err').textContent = 'Lỗi: ' + e.message; }
  };

  // ---------- Hộp "Tìm theo toạ độ": một điểm hoặc danh sách, WGS84 hoặc VN-2000 (chọn kinh tuyến trục) ----------
  const coordLayer = L.featureGroup();
  function coordOpts(kttValue) {
    const [lon0, zone] = (kttValue || $('co-ktt').value).split('|').map(Number);
    return { lon0, k0: zone === 6 ? 0.9996 : 0.9999, fe: 500000, label: `VN-2000 KTT ${Math.floor(lon0)}°${String(Math.round((lon0 % 1) * 60)).padStart(2, '0')}' múi ${zone}°` };
  }
  function updateCoordForm() {
    const vn = $('co-sys').value === 'vn2000';
    $('co-vn-opts').hidden = !vn; $('co-hint-wgs').hidden = vn;
    $('co-a').placeholder = vn ? 'Hoành độ X, vd 586000.00' : 'Vĩ độ, vd 21.028511 hoặc 21°01\'42.6"N';
    $('co-b').placeholder = vn ? 'Tung độ Y, vd 2324500.00' : 'Kinh độ, vd 105.854167 hoặc 105°51\'15.0"E';
    saveState('co-sys', $('co-sys').value); saveState('co-ktt', $('co-ktt').value);
  }
  /**
   * Đổi một cặp giá trị (chuỗi) sang WGS84 theo hệ đang chọn. Lỗi: trả về chuỗi mô tả.
   * sel (không bắt buộc): {sys: 'wgs84'|'vn2000', ktt: 'kinh tuyến trục|múi'} — mặc định lấy từ hộp "Tìm theo toạ độ".
   */
  function coordToWgs(aText, bText, sel) {
    const sys = (sel && sel.sys) || $('co-sys').value;
    const num = (t) => { const v = parseFloat(String(t).trim().replace(/\s/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.')); return isFinite(v) ? v : null; };
    if (sys === 'wgs84') {
      let a = num(aText), b = num(bText);
      if (a === null || /[°'"NSEWBĐ]/i.test(aText)) a = parseDmsAngle(aText);
      if (b === null || /[°'"NSEWBĐ]/i.test(bText)) b = parseDmsAngle(bText);
      if (a === null || b === null) return 'không đọc được vĩ độ, kinh độ';
      if (Math.abs(a) > 90 && Math.abs(b) <= 90) [a, b] = [b, a];
      if (Math.abs(a) > 90 || Math.abs(b) > 180) return 'vĩ độ, kinh độ ngoài phạm vi';
      return { lat: a, lng: b, note: 'WGS84: ' + a.toFixed(6) + ', ' + b.toFixed(6) };
    }
    let e = num(aText), n = num(bText);
    if (e === null || n === null) return 'không đọc được toạ độ VN-2000';
    if (e > n) [e, n] = [n, e];   // hoành độ (~5xx xxx) luôn nhỏ hơn tung độ (~2 xxx xxx) ở Việt Nam
    if (e < 100000 || e > 900000 || n < 900000 || n > 2700000) return 'toạ độ VN-2000 ngoài phạm vi Việt Nam (hoành độ 100 000–900 000, tung độ 900 000–2 700 000)';
    const o = coordOpts(sel && sel.ktt);
    const [lat, lng] = VN2000.vn2000ToWgs84(e, n, o);
    return { lat, lng, note: `${o.label}: X = ${e.toFixed(2)}, Y = ${n.toFixed(2)}` };
  }
  /** Tách một dòng danh sách: [tên] số số. */
  function splitCoordLine(line) {
    const sep = line.includes('\t') ? /\t+/ : line.includes(';') ? /\s*;\s*/ : null;
    let cells = sep ? line.split(sep).map(c => c.trim()).filter(Boolean) : line.trim().split(/\s+/);
    if (!sep && $('co-sys').value === 'wgs84' && /[°'"]/.test(line)) {
      // Dòng độ-phút-giây cách nhau bằng dấu cách: tìm hai góc ở cuối dòng
      const m = line.match(/^(.*?)\s*(-?\d+\s*°[^,;]*?[NSBnsb]?)\s*[,;]?\s*(-?\d+\s*°.*)$/);
      if (m) return { name: m[1].trim(), a: m[2], b: m[3] };
    }
    if (!sep && cells.length === 1 && line.includes(',')) cells = line.split(/\s*,\s*/);
    if (cells.length < 2) return null;
    return { name: cells.slice(0, -2).join(' '), a: cells[cells.length - 2], b: cells[cells.length - 1] };
  }
  /** Hiện danh sách điểm: ghim đánh số, bấm vào ghim để xem thông tin điểm. */
  function showCoordList(points) {
    coordLayer.clearLayers();
    if (!map.hasLayer(coordLayer)) coordLayer.addTo(map);
    points.forEach((p, i) => {
      const label = p.name || String(i + 1);
      const icon = L.divIcon({ className: '', html: `<span class="coord-pin">${esc(label)}</span>`, iconSize: null });
      const m = L.marker([p.lat, p.lng], { icon }).addTo(coordLayer);
      m.bindPopup('Đang tra thông tin…', { maxWidth: 340 });
      m.on('click', async () => {
        m.setPopupContent(`<div class="sub" style="margin-bottom:2px">${esc(p.note)}</div>` + await placeInfoHtml(p.lat, p.lng, p.name || 'Điểm ' + (i + 1), ''));
      });
    });
    map.fitBounds(L.latLngBounds(points.map(p => [p.lat, p.lng])).pad(0.3), { maxZoom: 16 });
  }
  $('btn-coord').onclick = () => {
    $('co-err').textContent = '';
    $('co-sys').value = loadState('co-sys', 'vn2000'); $('co-ktt').value = loadState('co-ktt', '105|3');
    updateCoordForm(); $('dlg-coord').showModal(); $('co-a').focus();
  };
  $('co-sys').onchange = updateCoordForm;
  $('co-ktt').onchange = updateCoordForm;
  $('co-clear').onclick = () => { coordLayer.clearLayers(); clearPlace(); toast('Đã xoá các điểm.'); };
  $('co-go').onclick = () => {
    $('co-err').textContent = '';
    const listText = $('co-list').value.trim();
    if (listText) {
      const pts = [], bad = [];
      listText.split(/\r?\n/).slice(0, 500).forEach((line, i) => {
        if (!line.trim()) return;
        const c = splitCoordLine(line);
        const r = c ? coordToWgs(c.a, c.b) : 'thiếu toạ độ';
        if (typeof r === 'string') {
          if (i === 0 && !/\d{3}/.test(line)) return;   // dòng tiêu đề cột (dán từ Excel)
          bad.push(`dòng ${i + 1}: ${r}`);
        } else pts.push(Object.assign(r, { name: c.name }));
      });
      if (!pts.length) { $('co-err').textContent = 'Không đọc được điểm nào. ' + bad.slice(0, 3).join('; '); return; }
      showCoordList(pts);
      $('dlg-coord').close();
      toast(`Đã hiện ${pts.length} điểm` + (bad.length ? `; bỏ qua ${bad.length} dòng lỗi (${bad.slice(0, 2).join('; ')}${bad.length > 2 ? '…' : ''})` : '') + '. Bấm vào ghim để xem thông tin.', 9000);
      return;
    }
    const r = coordToWgs($('co-a').value, $('co-b').value);
    if (typeof r === 'string') { $('co-err').textContent = 'Lỗi: ' + r + '.'; return; }
    $('dlg-coord').close();
    showPlace(r.lat, r.lng, 'Điểm theo toạ độ', '', { srcNote: r.note });
  };
  [$('co-a'), $('co-b')].forEach(el => el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('co-go').click(); } }));

  // ---------- Ranh giới xã, phường (đơn vị hành chính cấp xã của Hà Nội từ 01/7/2025) ----------
  // Hai nguồn:
  //  - 'hs' : ranh giới lấy từ 5 file HTML so sánh hướng tuyến (hồ sơ QH 1/2000 và PA điều chỉnh),
  //           67 xã, phường dọc tuyến, có vị trí đặt tên và đường ranh giới TP Hà Nội; nằm trong bản đồ chính trên máy chủ
  //  - 'ref': toàn bộ 126 xã, phường của Hà Nội (data/wards.js)
  //  Ranh giới 'hs' nằm ngay trong bản đồ chính trên máy chủ (đối tượng kind = 'ward' và 'city_boundary'),
  //  không để trên GitHub.
  const WARD_SOURCES = {
    ref: { file: 'data/wards.js?v=20261221i', global: 'HANOI_WARDS' }
  };
  const WARD_NAME_MIN_ZOOM = 12;
  const wardLayers = {};      // lớp đa giác theo nguồn
  const wardNameLayers = {};  // lớp chữ tên xã, phường theo nguồn
  let hnBorderLayer = null;   // đường ranh giới TP Hà Nội

  /** Nạp một file dữ liệu ranh giới khi cần (chạy được cả khi mở trang bằng file://). */
  function loadWards(src) {
    if (src === 'hs') {
      const feats = (mainData || EMPTY_MAIN).features.filter(f => f.properties && (f.properties.kind === 'ward' || f.properties.kind === 'city_boundary'));
      if (!feats.some(f => f.properties.kind === 'ward'))
        return Promise.reject(new Error('Bản đồ chính chưa có ranh giới xã, phường theo hồ sơ tuyến. Chọn nguồn "Toàn thành phố".'));
      return Promise.resolve({ type: 'FeatureCollection', features: feats });
    }
    const cfg = WARD_SOURCES[src || 'ref'];
    if (window[cfg.global]) return Promise.resolve(window[cfg.global]);
    return new Promise((ok, fail) => {
      const sc = document.createElement('script'); sc.src = cfg.file;
      sc.onload = () => ok(window[cfg.global]); sc.onerror = () => fail(new Error('Không tải được ' + cfg.file.split('?')[0]));
      document.head.appendChild(sc);
    });
  }
  /** So sánh tên không phân biệt dấu và cách bỏ dấu (Hoà = Hòa). */
  const nameKey = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toUpperCase().trim();
  const wardFeatures = (data) => data.features.filter(f => (f.properties.kind || 'ward') === 'ward');

  /** Vị trí đặt tên: theo hồ sơ nếu có, nếu không lấy tâm khung bao của mảnh lớn nhất. */
  function wardLabelPos(f) {
    if (f.properties.label) return [f.properties.label[1], f.properties.label[0]];
    let best = null, bestA = -1;
    f.geometry.coordinates.forEach(poly => {
      const r = poly[0]; let a = 0;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
      if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = r; }
    });
    const xs = best.map(c => c[0]), ys = best.map(c => c[1]);
    return [(Math.min(...ys) + Math.max(...ys)) / 2, (Math.min(...xs) + Math.max(...xs)) / 2];
  }

  function buildWardLayer(src, data) {
    const lineName = (id) => (lines.find(l => l.id === id) || { name: id }).name;
    wardLayers[src] = L.geoJSON({ type: 'FeatureCollection', features: wardFeatures(data) }, {
      renderer: canvasRenderer, interactive: true,
      style: () => (src === 'hs'
        ? { color: '#6b7280', weight: 1.4, dashArray: '6 4', fill: true, fillColor: '#9ca3af', fillOpacity: 0.04 }
        : { color: '#6b7280', weight: 1.2, dashArray: '5 4', fill: true, fillOpacity: 0.02 }),
      onEachFeature: (f, l) => {
        const pr = f.properties;
        l.bindTooltip(esc(pr.name), { sticky: true, className: 'st-label' });
        // Nội dung dựng lúc mở để danh sách ga luôn theo bản đồ chính hiện tại
        l.bindPopup(() => { const list = Object.keys(stationIndex).filter(c => nameKey(stationIndex[c].ward) === nameKey(pr.name)).sort(cmpCodes);
          return `<b>${esc(pr.name)}</b>` + (pr.code ? `<br>Mã ĐVHC: ${esc(pr.code)}` : '') +
          (pr.area_km2 ? `<br>Diện tích: ${Number(pr.area_km2).toLocaleString('vi-VN')} km²` : '') +
          (pr.lines && pr.lines.length ? `<br>Có trong hồ sơ: ${esc(pr.lines.map(lineName).join(', '))}` : '') +
          `<br>Ga trên địa bàn: ${list.length ? esc(list.join(', ')) : 'không có'}`; });
      }
    });
    // Tên xã, phường đặt cố định trên bản đồ
    wardNameLayers[src] = L.featureGroup();
    wardFeatures(data).forEach(f => {
      const icon = L.divIcon({ className: 'ward-name', html: `<span style="display:inline-block;transform:translate(-50%,-50%)">${esc(f.properties.name)}</span>`, iconSize: null });
      L.marker(wardLabelPos(f), { icon, interactive: false, keyboard: false }).addTo(wardNameLayers[src]);
    });
  }

  /** Bản đồ chính đổi (tải từ máy chủ, xem trước): bỏ lớp ranh giới theo hồ sơ cũ, dựng lại nếu đang bật. */
  function resetRouteWards() {
    [wardLayers.hs, wardNameLayers.hs, hnBorderLayer].forEach(l => { if (l && map.hasLayer(l)) map.removeLayer(l); });
    delete wardLayers.hs; delete wardNameLayers.hs; hnBorderLayer = null;
    if ($('opt-wards').checked && appStarted) showWards(true);
  }

  /** Bật/tắt chữ tên xã, phường theo mức phóng và lựa chọn. */
  function updateWardNames() {
    const src = $('ward-src').value, on = $('opt-wards').checked;
    Object.keys(wardNameLayers).forEach(k => {
      const show = on && k === src && $('opt-wardnames').checked && map.getZoom() >= WARD_NAME_MIN_ZOOM;
      if (show && !map.hasLayer(wardNameLayers[k])) wardNameLayers[k].addTo(map);
      if (!show && map.hasLayer(wardNameLayers[k])) map.removeLayer(wardNameLayers[k]);
    });
  }

  async function showWards(on) {
    saveState('show-wards', on);
    $('ward-opts').classList.toggle('show', on);
    Object.values(wardLayers).forEach(l => map.hasLayer(l) && map.removeLayer(l));
    if (hnBorderLayer && map.hasLayer(hnBorderLayer)) map.removeLayer(hnBorderLayer);
    updateWardNames();
    if (!on) return;
    const src = $('ward-src').value;
    try {
      const data = await loadWards(src);
      if (!wardLayers[src]) buildWardLayer(src, data);
      wardLayers[src].addTo(map); wardLayers[src].bringToBack();
      // Ranh giới TP Hà Nội lấy từ hồ sơ Tuyến 1 và Tuyến 8
      if ($('opt-hnborder').checked) {
        const hs = await loadWards('hs');
        if (!hnBorderLayer) {
          hnBorderLayer = L.geoJSON({ type: 'FeatureCollection', features: hs.features.filter(f => f.properties.kind === 'city_boundary') }, {
            // Hồ sơ Tuyến 1: ranh giới hành chính (đỏ); hồ sơ Tuyến 8: ranh giới khu vực TP Hà Nội RGHN (xanh)
            style: (f) => (f.properties.from === 'L1'
              ? { color: '#b91c1c', weight: 2.5, opacity: 0.85, dashArray: '12 6 3 6' }
              : { color: '#0891b2', weight: 2.2, opacity: 0.8, dashArray: '8 5' }),
            onEachFeature: (f, l) => l.bindTooltip(esc(f.properties.name) + ' — theo hồ sơ ' + (f.properties.from === 'L1' ? 'Tuyến 1' : 'Tuyến 8'), { sticky: true, className: 'st-label' })
          });
        }
        hnBorderLayer.addTo(map);
      }
      updateWardNames();
    } catch (e) { toast(e.message, 5000); $('opt-wards').checked = false; $('ward-opts').classList.remove('show'); }
  }
  $('opt-wards').checked = loadState('show-wards', false);
  $('ward-src').value = loadState('ward-src', 'hs');
  $('opt-wardnames').checked = loadState('show-wardnames', true);
  $('opt-hnborder').checked = loadState('show-hnborder', true);
  $('opt-wards').onchange = () => showWards($('opt-wards').checked);
  $('ward-src').onchange = () => { saveState('ward-src', $('ward-src').value); showWards($('opt-wards').checked); };
  $('opt-wardnames').onchange = () => { saveState('show-wardnames', $('opt-wardnames').checked); updateWardNames(); };
  $('opt-hnborder').onchange = () => { saveState('show-hnborder', $('opt-hnborder').checked); showWards($('opt-wards').checked); };

  /** Gán tên xã, phường cho các ga của một bản đồ mới chuyển đổi từ DXF (điểm thuộc đa giác).
   *  Ưu tiên ranh giới theo hồ sơ tuyến, sau đó tới bộ 126 xã, phường; ngoài cả hai: ngoài TP Hà Nội. */
  /** Gắn tên xã, phường cho các ga. onlyCodes (không bắt buộc): chỉ xử lý các mã ga này, các ga khác giữ nguyên. */
  async function enrichWards(data, onlyCodes) {
    const sets = [];
    const own = wardFeatures(data);   // ranh giới theo hồ sơ đi kèm bản đồ mới
    if (own.length) sets.push(['hs', own]);
    try { sets.push(['ref', wardFeatures(await loadWards('ref'))]); } catch (e) { /* bỏ qua nguồn lỗi */ }
    if (!sets.length) return;
    const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    const inFeature = (w, x, y) => w.geometry.coordinates.some(poly => inRing(x, y, poly[0]) && !poly.slice(1).some(h => inRing(x, y, h)));
    data.features.forEach(f => {
      if (f.properties.kind !== 'station') return;
      if (onlyCodes && !onlyCodes.has(f.properties.code)) return;
      const [x, y] = f.geometry.coordinates;
      ['ward', 'ward_code', 'ward_border', 'ward_note', 'ward_alt', 'ward_src'].forEach(k => delete f.properties[k]);
      for (const [src, feats] of sets) {
        const w = feats.find(w => inFeature(w, x, y));
        if (w) { f.properties.ward = w.properties.name; f.properties.ward_code = w.properties.code || ''; f.properties.ward_src = src; return; }
      }
      f.properties.ward = 'Ngoài TP Hà Nội'; f.properties.ward_note = 'ngoài ranh giới TP Hà Nội';
    });
  }

  // ---------- Xuất KML để mở bằng Google Earth ----------
  function exportKml() {
    const kc = (hex) => { const h = hex.replace('#', ''); return 'ff' + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2); };
    const x = (t) => esc(t);
    const coord = (c) => c[0] + ',' + c[1] + ',0';
    let out = '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Quy hoạch mạng lưới đường sắt</name>';
    lines.forEach(ln => {
      out += `<Style id="s${ln.id}"><LineStyle><color>${kc(ln.color)}</color><width>4</width></LineStyle><PolyStyle><color>66${kc(ln.color).slice(2)}</color></PolyStyle><IconStyle><color>${kc(ln.color)}</color></IconStyle></Style>`;
    });
    out += `<Style id="sGPMB"><LineStyle><color>${kc(GPMB_COLOR)}</color><width>2.5</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>`;
    lines.forEach(ln => {
      if (!isVisible(ln.id)) return;
      out += `<Folder><name>${x(ln.name)}</name>`;
      mainData.features.filter(f => f.properties.line === ln.id).forEach(f => {
        const p = f.properties, g = f.geometry;
        if (p.kind === 'line' || p.kind === 'gap') {
          out += `<Placemark><name>${x(ln.name)}${p.branch ? ' (nhánh)' : ''}</name><styleUrl>#s${ln.id}</styleUrl><MultiGeometry>` +
            g.coordinates.map(ls => `<LineString><tessellate>1</tessellate><coordinates>${ls.map(coord).join(' ')}</coordinates></LineString>`).join('') + '</MultiGeometry></Placemark>';
        } else if (p.kind === 'spur') {
          out += `<Placemark><name>${x(ln.name)} – đoạn ngoài ga (vào depot / quay đầu)</name><styleUrl>#s${ln.id}</styleUrl>` +
            `<LineString><tessellate>1</tessellate><coordinates>${g.coordinates.map(coord).join(' ')}</coordinates></LineString></Placemark>`;
        } else if (p.kind === 'station') {
          out += `<Placemark><name>${x(p.code)}</name><description>${x(ln.name)}${p.ward ? ' – ' + x(p.ward) : ''}</description><styleUrl>#s${ln.id}</styleUrl><Point><coordinates>${coord(g.coordinates)}</coordinates></Point></Placemark>`;
        } else if (p.kind === 'station_plan') {
          const geom = g.type === 'Polygon'
            ? `<Polygon><outerBoundaryIs><LinearRing><coordinates>${g.coordinates[0].map(coord).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon>`
            : `<LineString><coordinates>${g.coordinates.map(coord).join(' ')}</coordinates></LineString>`;
          out += isGpmbLayer(p.layer)
            ? `<Placemark><name>Ranh giới GPMB ga ${x(p.station || '')}</name><styleUrl>#sGPMB</styleUrl>${geom}</Placemark>`
            : `<Placemark><name>Mặt bằng ga ${x(p.station || '')}</name><styleUrl>#s${ln.id}</styleUrl>${geom}</Placemark>`;
        }
      });
      out += '</Folder>';
    });
    out += '</Document></kml>';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out], { type: 'application/vnd.google-earth.kml+xml' }));
    a.download = 'Quy_hoach_5_tuyen_DSDT_Ha_Noi.kml'; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('Đã tải file KML. Mở Google Earth → Dự án → Mở → Nhập tệp KML từ máy tính.', 7000);
  }
  $('btn-kml').onclick = exportKml;

  map.on('mousemove', e => { $('coords').textContent = `${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)}`; });

  // ======================================================================
  // 9. KHỞI ĐỘNG: PHẢI ĐĂNG NHẬP MỚI XEM BẢN ĐỒ
  // ======================================================================
  // Chưa đăng nhập thì chỉ hiện màn hình đăng nhập; dữ liệu tuyến (data/metro.js) chỉ được tải
  // sau khi đăng nhập thành công. Máy chủ kho bản đồ cũng từ chối gửi bản đồ khi chưa đăng nhập.
  let appStarted = false;

  /** Hiện màn hình chặn với một thông báo; coNut = true thì có nút Đăng nhập và mở luôn hộp đăng nhập. */
  function showGate(msg, coNut = true) {
    document.body.classList.add('gated');
    $('gate').classList.remove('hide');
    $('gate-msg').textContent = msg || 'Đăng nhập bằng tài khoản Metro Simulation để xem bản đồ và sử dụng phần mềm.';
    $('gate-login').hidden = !coNut;
    if (coNut && !$('dlg-login').open && !$('dlg-password').open) openLogin();
  }
  function openLogin() {
    $('login-err').textContent = '';
    $('login-cancel').hidden = !appStarted;   // ở màn hình chặn không có nút Huỷ
    $('dlg-login').showModal(); $('login-user').focus();
  }
  $('gate-login').onclick = openLogin;
  // Ở màn hình chặn không cho đóng hộp đăng nhập bằng phím Esc
  $('dlg-login').addEventListener('cancel', (e) => { if (!appStarted) e.preventDefault(); });

  /** Vào bản đồ (sau khi đăng nhập và không còn phải đổi mật khẩu). Chỉ chạy một lần. */
  async function startApp() {
    if (appStarted || !user || mustChange) return;
    appStarted = true;
    $('gate-msg').textContent = 'Đang tải bản đồ từ máy chủ…'; $('gate-login').hidden = true;
    document.body.classList.remove('gated'); $('gate').classList.add('hide');
    if (map.invalidateSize) map.invalidateSize();
    if (isGoogleBase(loadState('base', 'light'))) await refreshGoogleQuota(true); else refreshGoogleQuota(true);
    setBasemap(loadState('base', 'light'));
    renderMain(EMPTY_MAIN);
    setSourceInfo(null);
    renderUserbar();
    buildOverlayList();
    // Dữ liệu tuyến chỉ lưu trên máy chủ (Google Drive), tải về sau khi đăng nhập
    toast('Đang tải dữ liệu tuyến từ máy chủ…', 60000);
    try {
      await refreshServerList(true);
      if (savedMain) { fitVisible(); toast('Đã tải bản đồ: ' + savedMain.info.ten, 4000); }
      else toast(coQuyen('bien_tap')
        ? 'Máy chủ chưa có dữ liệu tuyến. Bấm "⬆ Cập nhật dữ liệu tuyến" và chọn file bản đồ (.geojson) hoặc file DXF.'
        : 'Máy chủ chưa có dữ liệu tuyến. Đề nghị quản trị viên nạp bản đồ.', 15000);
      if ($('opt-wards').checked) showWards(true);
    } catch (err) {
      toast('Không tải được bản đồ từ máy chủ: ' + err.message + ' Nhấn F5 để thử lại.', 20000);
    }
  }

  (async function boot() {
    if (!HAS_API) { showGate('Chưa cấu hình máy chủ (API_URL, API_TAI_KHOAN trong js/cau-hinh.js) nên chưa đăng nhập được.', false); return; }
    if (!API.token()) { showGate(); return; }
    // Đã đăng nhập trong thẻ này (F5): vào bản đồ ngay, kiểm tra phiên ở nền.
    // Phiên hết hạn thì quay về màn hình đăng nhập; máy chủ chậm/lỗi thì chỉ báo, không chặn.
    if (user) {
      startApp();
      checkSession().then(r => { if (r === 'none') location.reload(); })
        .catch(e => toast('Chưa kiểm tra được phiên đăng nhập với máy chủ kho bản đồ: ' + e.message, 9000));
      return;
    }
    // Có mã phiên nhưng không rõ người dùng (vd. vừa mở Metro Simulation trong cùng thẻ): hỏi máy chủ,
    // vẫn cho bấm "Đăng nhập" ngay nếu không muốn chờ.
    showGate('Đang kiểm tra phiên đăng nhập… (có thể bấm Đăng nhập để đăng nhập lại ngay)', false);
    $('gate-login').hidden = false;
    try {
      const r = await checkSession();
      if (r === 'ok') startApp();
      else if (r === 'none') showGate();
      // r === 'pw': hộp đổi mật khẩu đang mở, đổi xong sẽ tự vào bản đồ
    } catch (e) {
      API.datToken('');
      showGate('Chưa kiểm tra được phiên với máy chủ kho bản đồ (' + e.message + '). Hãy đăng nhập lại.');
    }
  })();
})();
