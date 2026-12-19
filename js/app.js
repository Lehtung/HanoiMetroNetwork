/*
 * Bản đồ quy hoạch 5 tuyến ĐSĐT Hà Nội — logic trang.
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
    if (def.google && !GOOGLE_KEY) {
      toast('Nền Google cần khoá Google Maps Platform trong js/cau-hinh.js (xem HUONG_DAN_GOOGLE.md). Đang dùng ảnh vệ tinh Esri.', 6000);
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
    document.querySelectorAll('.base').forEach(b => b.classList.toggle('active', b.dataset.id === def.id));
    currentBaseId = def.id;
    saveState('base', def.id);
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
      const layer = L.tileLayer(url, { maxZoom: 21, maxNativeZoom: 20, attribution: '' }).addTo(map);
      layer.bringToBack();
      baseLayers.push(layer);
      $('google-logo').hidden = false;
      updateGoogleAttribution();
    } catch (e) {
      toast('Không lấy được ảnh Google: ' + e.message + '. Kiểm tra khoá và đã bật Map Tiles API.', 8000);
      saveState('gsess-' + def.id, null);
    }
  }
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

  BASEMAPS.forEach(b => {
    const btn = document.createElement('button');
    btn.className = 'base'; btn.dataset.id = b.id; btn.textContent = b.name;
    if (b.google && !GOOGLE_KEY) { btn.classList.add('needs-key'); btn.title = 'Cần khoá Google Maps Platform (xem HUONG_DAN_GOOGLE.md)'; }
    btn.onclick = () => setBasemap(b.id);
    $('base-list').appendChild(btn);
  });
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

  // ---------- Google Street View và Google Earth ----------
  // Có khoá: nhúng Street View bằng Maps Embed API (miễn phí, không giới hạn lượt).
  // Không có khoá: mở Street View trên Google Maps ở thẻ mới (Maps URLs, không cần khoá).
  let pickStreetView = false;
  let svMarker = null;
  function setPickStreetView(on) {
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
      } else if (p.kind === 'station') {
        const ll = [f.geometry.coordinates[1], f.geometry.coordinates[0]];
        const m = L.circleMarker(ll, { radius: 5, color: ln.color, weight: 2.5, fillColor: '#fff', fillOpacity: 1 });
        m.bindTooltip(stationLabel(p.code, p.ward), { permanent: true, direction: 'right', offset: [6, 0], className: 'st-label' });
        const xy = (p.x_vn2000 != null) ? `VN-2000: X = ${Number(p.y_vn2000).toFixed(2)}, Y = ${Number(p.x_vn2000).toFixed(2)}<br>` : '';
        const ward = wardPopupHtml(p);
        m.bindPopup(`<b>Ga ${esc(p.code)}</b><br>${esc(ln.name)}<br>${ward}${xy}WGS84: ${ll[0].toFixed(6)}, ${ll[1].toFixed(6)}<br>` +
          googleLinksHtml(ll[0], ll[1]));
        m.addTo(g.stations);
        g.stationList.push(p.code);
        stationIndex[p.code] = { latlng: ll, line: p.line, marker: m, ward: p.ward || '' };
        
      } else if (p.kind === 'station_plan') {
        // Hình vẽ mặt bằng ga (khung ga, ranh giới ga...) lấy từ bản vẽ DXF
        const c = f.geometry.coordinates;
        const shape = f.geometry.type === 'Polygon'
          ? L.polygon(c[0].map(q => [q[1], q[0]]), { renderer: canvasRenderer, color: ln.color, weight: 1.5, fillColor: ln.color, fillOpacity: 0.18 })
          : L.polyline(c.map(q => [q[1], q[0]]), { renderer: canvasRenderer, color: ln.color, weight: 1.5 });
        shape.bindPopup(`<b>Mặt bằng ga ${esc(p.station || '')}</b><br>${esc(ln.name)}<br><span class="sub">Layer: ${esc(p.layer)}${p.block ? ' · Khối: ' + esc(p.block) : ''}</span>`);
        shape.addTo(g.plans);
        g.planCount++;
      }
    });
    buildLineList();
    buildStationSearch();
    applyVisibility();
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
  map.on('zoomend', () => { updateLabels(); applyPlansOnly(); updateWardNames(); });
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
      el.innerHTML = 'Máy chủ chưa có bản đồ 5 tuyến. Tài khoản Biên tập, Quản trị: bấm <b>⬆ Cập nhật 5 tuyến từ file DXF</b> để nạp bản đồ.';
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

  function renderUserbar() {
    const bar = $('userbar');
    const logged = !!user && !mustChange;
    $('manage-section').hidden = !(logged && coQuyen('bien_tap'));
    $('btn-versions').hidden = !(logged && coQuyen('quan_tri'));
    $('btn-admin').hidden = !(logged && coQuyen('quan_tri'));
    if (!HAS_API) { bar.innerHTML = '<span class="sub">Chế độ chỉ xem (chưa cấu hình máy chủ)</span>'; return; }
    if (user) {
      bar.innerHTML = `<span class="who">👤 <b>${esc(user.ho_ten || user.ten)}</b> <span class="sub">(${esc(VAI_TRO[user.vai_tro] || user.vai_tro)})</span></span>
        <button class="btn small" id="btn-chpw">Đổi mật khẩu</button><button class="btn small" id="btn-logout">Đăng xuất</button>` +
        (coQuyen('bien_tap') ? '' : '<span class="sub">Tài khoản "chỉ xem": không tải bản đồ lên được.</span>');
      $('btn-logout').onclick = async () => { goi('dang_xuat').catch(() => {}); setUser(null); toast('Đã đăng xuất.'); };
      $('btn-chpw').onclick = () => openPassword(false);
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
          <td><button type="button" class="btn small" data-hd="dat_lai">Đặt lại mật khẩu</button>${minh ? '' :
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
  $('adm-users').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-hd]'); if (!b) return;
    const ten = b.closest('tr').dataset.ten, hd = b.dataset.hd;
    try {
      if (hd === 'dat_lai') {
        if (!window.confirm(`Đặt lại mật khẩu cho "${ten}"? Người dùng phải đổi mật khẩu ở lần đăng nhập tới.`)) return;
        const j = await goi('dat_lai_mat_khau', { ten });
        admMsg(`Mật khẩu tạm của <b>${esc(j.ten)}</b>: <code>${esc(j.mat_khau_tam)}</code> — chỉ hiển thị một lần; hãy chuyển cho người dùng qua kênh an toàn.`);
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
      admMsg(`Đã tạo tài khoản <b>${esc(j.ten)}</b>. Mật khẩu tạm: <code>${esc(j.mat_khau_tam)}</code> — chỉ hiển thị một lần; người dùng phải đổi ở lần đăng nhập đầu.`);
      $('adm-ten').value = ''; $('adm-hoten').value = '';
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
      worker = new Worker('js/convert-worker.js');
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
          else resolve({ data: DxfConvert.convertOverlay(parsedInline, msg.opts) });
        } catch (err) { reject(err); }
      }, 50));
    }
    return {
      parse: (buffer, progress) => send({ cmd: 'parse', buffer }, [buffer], progress),
      main: (opts, progress) => send({ cmd: 'main', opts }, null, progress),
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
  function renderLayerPicker(boxId, filterId, layers, checkedSet) {
    const box = $(boxId);
    const typeText = (t) => Object.entries(t).map(([k, v]) => `${v} ${k}`).join(', ');
    box.innerHTML = layers.map(l => `<label data-name="${esc(l.name.toLowerCase())}"><input type="checkbox" value="${esc(l.name)}" ${checkedSet.has(l.name) ? 'checked' : ''}>
      <span>${esc(l.name || '(không tên)')}${l.inBlocks ? ' <span class="sub">(trong khối)</span>' : ''}</span><span class="cnt" title="${esc(typeText(l.types))}">${l.total.toLocaleString('vi-VN')}</span></label>`).join('');
    $(filterId).value = '';
    $(filterId).oninput = () => {
      const q = $(filterId).value.trim().toLowerCase();
      box.querySelectorAll('label').forEach(lb => { lb.style.display = !q || lb.dataset.name.includes(q) ? '' : 'none'; });
    };
  }
  const pickedLayers = (boxId) => [...$(boxId).querySelectorAll('input:checked')].map(i => i.value);

  // ---- Trạng thái xem trước ----
  let preview = null;   // {type:'chinh'|'phu', data, name, color, note, layer?}

  function startPreview(p) {
    cancelPreview(true);
    preview = p;
    if (p.type === 'chinh') {
      renderMain(p.data);
      fitVisible();
      $('preview-text').textContent = 'Đang xem trước bản đồ 5 tuyến mới (chưa lưu)';
    } else {
      p.layer = makeOverlayLayer(p.data, p.color, p.name).addTo(map);
      if (p.layer.getBounds().isValid()) map.fitBounds(p.layer.getBounds(), { padding: [30, 30] });
      $('preview-text').textContent = `Đang xem trước lớp "${p.name}" — ${p.data.features.length} đối tượng (chưa lưu)`;
      updateLabels();
    }
    $('preview-save').hidden = !(HAS_API && user && !mustChange);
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
  $('preview-download').onclick = () => {
    if (!preview) return;
    const safe = (preview.name || 'ban-do').replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || 'ban-do';
    downloadText(JSON.stringify(preview.data), safe + '.geojson');
  };
  $('preview-save').onclick = () => {
    if (!preview) return;
    $('save-title').textContent = preview.type === 'chinh' ? 'Lưu bản đồ 5 tuyến mới' : 'Lưu lớp bản đồ phụ';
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
      toast(wasMain ? 'Đã lưu và áp dụng bản đồ 5 tuyến mới.' : 'Đã lưu lớp phụ.');
    } catch (err) {
      $('save-err').textContent = err.message;
    } finally { btn.disabled = false; }
  });

  // ---- Hộp thoại: cập nhật 5 tuyến ----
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
          throw new Error('file không phải bản đồ 5 tuyến của phần mềm này (thiếu tim tuyến hoặc danh sách tuyến)');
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
      const defaults = new Set(DxfConvert.DEFAULT_ALIGN_LAYERS);
      const lineLayers = r.layers.filter(l => l.types.LWPOLYLINE || l.types.POLYLINE || l.types.LINE || l.types.ARC || l.types.SPLINE);
      renderLayerPicker('main-layers', 'main-layer-filter', lineLayers, defaults);
      // Layer hình ga: mọi layer có nét vẽ, kể cả layer bên trong khối (block)
      const planLayers = r.layers.filter(l => l.total > (l.types.TEXT || 0) + (l.types.MTEXT || 0));
      renderLayerPicker('main-plan-layers', 'main-plan-filter', planLayers, new Set(DxfConvert.DEFAULT_STATION_LAYERS));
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
      const r = await converter.main({ alignLayers: layers, stationLayers: pickedLayers('main-plan-layers'), lon0: parseFloat($('main-lon0').value) || 105, sourceName: mainFileName },
        (m, fr) => setProgress('main-progress', 'main-status', m, fr));
      const md = r.data.metadata;
      $('main-result').hidden = false;
      $('main-result').innerHTML = `<table class="sum"><tr><th>Tuyến</th><th style="text-align:right">Chiều dài</th><th style="text-align:right">Số ga</th><th style="text-align:right">Nét hình ga</th></tr>` +
        md.summary.map(s => `<tr><td>${esc(s.name)}</td><td class="n">${s.km.toFixed(1)} km</td><td class="n">${s.stations}</td><td class="n">${s.plans || 0}</td></tr>`).join('') + '</table>' +
        (md.warnings.length ? `<div class="warn"><b>Lưu ý:</b><br>${md.warnings.map(esc).join('<br>')}</div>` : '');
      // Giữ ranh giới xã, phường theo hồ sơ tuyến của bản đồ đang dùng (không có trong DXF)
      const keep = ((savedMain && savedMain.data) || mainData || EMPTY_MAIN).features
        .filter(x => x.properties && (x.properties.kind === 'ward' || x.properties.kind === 'city_boundary'));
      r.data.features.push(...keep);
      await enrichWards(r.data);   // tên xã, phường cho từng ga
      const d = new Date(); const p = (n) => String(n).padStart(2, '0');
      startPreview({ type: 'chinh', data: r.data, name: `${mainFileName.replace(/\.dxf$/i, '')} (${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()})`, note: '' });
      $('main-status').textContent = 'Đã chuyển đổi. Kiểm tra trên bản đồ rồi bấm "Lưu lên máy chủ" ở thanh màu vàng phía trên.';
      setTimeout(() => $('dlg-main').close(), 1200);
    } catch (err) { $('main-err').textContent = 'Lỗi chuyển đổi: ' + err.message; }
    finally { $('main-convert').disabled = false; }
  };

  // ---- Hộp thoại: lớp phụ ----
  let ovSource = null;   // {kind:'dxf'} | {kind:'geojson', data}
  $('btn-upload-overlay').onclick = () => {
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
      startPreview({ type: 'phu', data, name, color: $('ov-color').value, note: $('ov-note').value.trim() });
      $('dlg-overlay').close();
    } catch (err) { $('ov-err').textContent = 'Lỗi chuyển đổi: ' + err.message; }
    finally { $('ov-convert').disabled = false; }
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
  $('search').addEventListener('change', () => {
    const q = $('search').value.trim().toUpperCase(); if (!q) return;
    const keys = Object.keys(stationIndex);
    const hit = keys.find(c => c.toUpperCase() === q) || keys.find(c => c.toUpperCase().startsWith(q));
    if (hit) { gotoStation(hit); return; }
    // Không phải mã ga: tìm theo tên xã, phường (bỏ dấu để gõ không dấu vẫn tìm được)
    const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toUpperCase().replace(/^(PHUONG|XA)\s+/, '');
    const pq = plain(q);
    const inWard = keys.filter(c => stationIndex[c].ward && plain(stationIndex[c].ward).includes(pq)).sort(cmpCodes);
    if (!inWard.length) { toast('Không tìm thấy ga hoặc xã, phường "' + $('search').value + '"'); return; }
    const b = L.latLngBounds(inWard.map(c => stationIndex[c].latlng));
    map.fitBounds(b.pad(0.5), { maxZoom: 15 });
    toast(`${stationIndex[inWard[0]].ward}: ${inWard.length} ga — ${inWard.join(', ')}`, 8000);
  });

  // ---------- Ranh giới xã, phường (đơn vị hành chính cấp xã của Hà Nội từ 01/7/2025) ----------
  // Hai nguồn:
  //  - 'hs' : ranh giới lấy từ 5 file HTML so sánh hướng tuyến (hồ sơ QH 1/2000 và PA điều chỉnh),
  //           67 xã, phường dọc tuyến, có vị trí đặt tên và đường ranh giới TP Hà Nội; nằm trong bản đồ chính trên máy chủ
  //  - 'ref': toàn bộ 126 xã, phường của Hà Nội (data/wards.js)
  //  Ranh giới 'hs' nằm ngay trong bản đồ chính trên máy chủ (đối tượng kind = 'ward' và 'city_boundary'),
  //  không để trên GitHub.
  const WARD_SOURCES = {
    ref: { file: 'data/wards.js?v=20261219d', global: 'HANOI_WARDS' }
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
  async function enrichWards(data) {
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
    let out = '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Quy hoạch 5 tuyến ĐSĐT Hà Nội</name>';
    lines.forEach(ln => {
      out += `<Style id="s${ln.id}"><LineStyle><color>${kc(ln.color)}</color><width>4</width></LineStyle><PolyStyle><color>66${kc(ln.color).slice(2)}</color></PolyStyle><IconStyle><color>${kc(ln.color)}</color></IconStyle></Style>`;
    });
    lines.forEach(ln => {
      if (!isVisible(ln.id)) return;
      out += `<Folder><name>${x(ln.name)}</name>`;
      mainData.features.filter(f => f.properties.line === ln.id).forEach(f => {
        const p = f.properties, g = f.geometry;
        if (p.kind === 'line' || p.kind === 'gap') {
          out += `<Placemark><name>${x(ln.name)}${p.branch ? ' (nhánh)' : ''}</name><styleUrl>#s${ln.id}</styleUrl><MultiGeometry>` +
            g.coordinates.map(ls => `<LineString><tessellate>1</tessellate><coordinates>${ls.map(coord).join(' ')}</coordinates></LineString>`).join('') + '</MultiGeometry></Placemark>';
        } else if (p.kind === 'station') {
          out += `<Placemark><name>${x(p.code)}</name><description>${x(ln.name)}${p.ward ? ' – ' + x(p.ward) : ''}</description><styleUrl>#s${ln.id}</styleUrl><Point><coordinates>${coord(g.coordinates)}</coordinates></Point></Placemark>`;
        } else if (p.kind === 'station_plan') {
          const geom = g.type === 'Polygon'
            ? `<Polygon><outerBoundaryIs><LinearRing><coordinates>${g.coordinates[0].map(coord).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon>`
            : `<LineString><coordinates>${g.coordinates.map(coord).join(' ')}</coordinates></LineString>`;
          out += `<Placemark><name>Mặt bằng ga ${x(p.station || '')}</name><styleUrl>#s${ln.id}</styleUrl>${geom}</Placemark>`;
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
    setBasemap(loadState('base', 'light'));
    renderMain(EMPTY_MAIN);
    setSourceInfo(null);
    renderUserbar();
    buildOverlayList();
    // Dữ liệu tuyến chỉ lưu trên máy chủ (Google Drive), tải về sau khi đăng nhập
    toast('Đang tải bản đồ 5 tuyến từ máy chủ…', 60000);
    try {
      await refreshServerList(true);
      if (savedMain) { fitVisible(); toast('Đã tải bản đồ: ' + savedMain.info.ten, 4000); }
      else toast(coQuyen('bien_tap')
        ? 'Máy chủ chưa có bản đồ 5 tuyến. Bấm "⬆ Cập nhật 5 tuyến từ file DXF" và chọn file bản đồ (.geojson) hoặc file DXF.'
        : 'Máy chủ chưa có bản đồ 5 tuyến. Đề nghị quản trị viên nạp bản đồ.', 15000);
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
