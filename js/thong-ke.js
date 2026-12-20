/* @file js/thong-ke.js — thống kê ga toàn mạng lưới và kết xuất báo cáo Excel.
   Cách tính giống báo cáo "Thống kê ga 5 tuyến ĐSĐT Hà Nội" đã lập trước:
   - Khoảng cách giữa hai ga liên tiếp đo DỌC TIM TUYẾN (lý trình), không đo đường thẳng.
   - Nhánh (vd nhánh phía bắc Tuyến 1) tính từ ga rẽ nhánh trên tuyến chính.
   - Ga trung chuyển: ga có ga của tuyến khác trong bán kính 500 m (bản vẽ không ghi ga trung chuyển);
     các ga nối nhau trong bán kính này gộp thành một điểm trung chuyển.
   Dữ liệu vào: GeoJSON bản đồ chính (đối tượng kind = 'line' có branch, kind = 'station'). */
(function (root) {
  'use strict';

  // ---------- Hình học trên mặt phẳng địa phương (m) ----------
  const LAT0 = 21.03, A = 6378137.0, F = 1 / 298.257223563, E2 = F * (2 - F);
  const s0 = Math.sin(LAT0 * Math.PI / 180);
  const RM = A * (1 - E2) / Math.pow(1 - E2 * s0 * s0, 1.5), RN = A / Math.sqrt(1 - E2 * s0 * s0);
  const toXY = (c) => [(c[0] - 105.8) * Math.PI / 180 * RN * Math.cos(LAT0 * Math.PI / 180), (c[1] - LAT0) * Math.PI / 180 * RM];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  /** Lý trình (m) của điểm gần nhất trên đường gấp khúc và khoảng lệch (m). */
  function project(path, p) {
    let best = [Infinity, 0], ch = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
      const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (L * L))) : 0;
      const d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
      if (d < best[0]) best = [d, ch + t * L];
      ch += L;
    }
    return { offset: best[0], ch: best[1] };
  }
  const pathLength = (path) => { let s = 0; for (let i = 1; i < path.length; i++) s += dist(path[i - 1], path[i]); return s; };
  const cmpCode = (a, b) => a.localeCompare(b, 'en', { numeric: true });

  /**
   * Tính thống kê.
   * @param data  GeoJSON bản đồ chính
   * @param opts  {transferM: bán kính ga trung chuyển (m), mặc định 500}
   * @returns {lines:[{id,name,stations,interchange,routeKm,intervals:[…],avg,max,min,maxPair,minPair,branches}],
   *           intervals:[{lineId,lineName,section,no,from,to,chFrom,chTo,d,note}], transfers:[…], stations:[…], network:{…}}
   */
  function compute(data, opts) {
    const o = Object.assign({ transferM: 500 }, opts || {});
    const lineDefs = (data.metadata && data.metadata.lines) || [];
    const feats = data.features || [];
    const stations = feats.filter(f => f.properties && f.properties.kind === 'station').map(f => ({
      code: f.properties.code, line: f.properties.line, ward: f.properties.ward || '',
      x: f.properties.x_vn2000, y: f.properties.y_vn2000,
      lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], xy: toXY(f.geometry.coordinates)
    }));
    const byCode = Object.fromEntries(stations.map(s => [s.code, s]));

    // --- Ga trung chuyển: gộp các cặp ga khác tuyến cách nhau không quá transferM ---
    const parent = Object.fromEntries(stations.map(s => [s.code, s.code]));
    const find = (c) => { while (parent[c] !== c) { parent[c] = parent[parent[c]]; c = parent[c]; } return c; };
    const pairs = [];
    for (let i = 0; i < stations.length; i++) for (let j = i + 1; j < stations.length; j++) {
      const a = stations[i], b = stations[j];
      if (a.line === b.line) continue;
      const d = dist(a.xy, b.xy);
      if (d <= o.transferM) { pairs.push([a.code, b.code, d]); parent[find(a.code)] = find(b.code); }
    }
    const groups = {};
    pairs.forEach(([a, b]) => { [a, b].forEach(c => { (groups[find(c)] = groups[find(c)] || new Set()).add(c); }); });
    const lineOrder = lineDefs.map(l => l.id), lineName = (id) => (lineDefs.find(l => l.id === id) || { name: id }).name;
    const transfers = Object.values(groups).map(set => [...set].sort((a, b) => (lineOrder.indexOf(byCode[a].line) - lineOrder.indexOf(byCode[b].line)) || cmpCode(a, b)))
      .sort((a, b) => cmpCode(a[0], b[0])).map((codes, i) => {
        let dmax = 0;
        for (let p = 0; p < codes.length; p++) for (let q = p + 1; q < codes.length; q++) dmax = Math.max(dmax, dist(byCode[codes[p]].xy, byCode[codes[q]].xy));
        const lns = [...new Set(codes.map(c => byCode[c].line))];
        return { no: i + 1, codes, lines: lns.map(lineName), nLines: lns.length, dmax: Math.round(dmax), lat: byCode[codes[0]].lat, lon: byCode[codes[0]].lon };
      });
    const transferOf = {};
    transfers.forEach(t => t.codes.forEach(c => { transferOf[c] = t.no; }));

    // --- Từng tuyến: lý trình ga trên từng nhánh ---
    const intervals = [], lines = [];
    lineDefs.forEach(ln => {
      const sts = stations.filter(s => s.line === ln.id);
      const branches = feats.filter(f => f.properties && f.properties.kind === 'line' && f.properties.line === ln.id && f.geometry)
        .sort((a, b) => (a.properties.branch || 0) - (b.properties.branch || 0))
        .map(f => {
          // Nối các đoạn tim tuyến theo thứ tự; khe hở giữa hai đoạn tính bằng đoạn thẳng
          const path = []; f.geometry.coordinates.forEach(seg => seg.forEach(c => path.push(toXY(c))));
          return { branch: f.properties.branch || 0, path, len: pathLength(path), on: [] };
        });
      // Mỗi ga thuộc nhánh có tim tuyến gần nhất (trong 30 m; ưu tiên tuyến chính khi bằng nhau)
      const missing = [];
      sts.forEach(s => {
        let best = null;
        branches.forEach(b => { const p = project(b.path, s.xy); if (p.offset <= 30 && (!best || p.offset < best.p.offset - 0.5)) best = { b, p }; });
        if (best) best.b.on.push({ code: s.code, ch: best.p.ch }); else missing.push(s.code);
      });
      const lineIntervals = [];
      branches.forEach(b => {
        b.on.sort((p, q) => p.ch - q.ch);
        let list = b.on.slice();
        if (b.branch > 0 && list.length && branches[0].on.length) {
          // Nhánh: tính từ ga rẽ nhánh = ga tuyến chính gần đầu mút tim tuyến nhánh nhất (đầu nối vào tuyến chính)
          const ends = [b.path[0], b.path[b.path.length - 1]];
          let j = null, jd = Infinity, atStart = true;
          ends.forEach((e, k) => branches[0].on.forEach(p => { const d = dist(byCode[p.code].xy, e); if (d < jd) { jd = d; j = p; atStart = k === 0; } }));
          const jun = { code: j.code, junction: true };
          list = atStart ? [Object.assign(jun, { ch: Math.min(project(b.path, byCode[j.code].xy).ch, list[0].ch) })].concat(list)
            : list.concat([Object.assign(jun, { ch: Math.max(project(b.path, byCode[j.code].xy).ch, list[list.length - 1].ch) })]);
        }
        const section = branches.length > 1 ? (b.branch ? 'nhanh' : 'chinh') : '';
        for (let k = 1; k < list.length; k++) {
          const it = { lineId: ln.id, lineName: ln.name, section, no: k, from: list[k - 1].code, to: list[k].code,
            chFrom: list[k - 1].ch / 1000, chTo: list[k].ch / 1000, d: Math.round(list[k].ch - list[k - 1].ch),
            junction: !!list[k - 1].junction };
          intervals.push(it); lineIntervals.push(it);
        }
      });
      const ds = lineIntervals.map(i => i.d);
      const mx = lineIntervals.reduce((m, i) => (!m || i.d > m.d ? i : m), null), mn = lineIntervals.reduce((m, i) => (!m || i.d < m.d ? i : m), null);
      lines.push({ id: ln.id, name: ln.name, stations: sts.length, interchange: sts.filter(s => transferOf[s.code]).length,
        routeKm: branches.reduce((s, b) => s + b.len, 0) / 1000, n: ds.length,
        avg: ds.length ? ds.reduce((a, b) => a + b, 0) / ds.length : 0, max: mx, min: mn,
        branches: branches.map(b => ({ branch: b.branch, first: (b.on[0] || {}).code, last: (b.on[b.on.length - 1] || {}).code, n: b.on.length })),
        missing });
    });
    const all = intervals.map(i => i.d);
    const network = {
      stations: stations.length, interchangeStations: Object.keys(transferOf).length, transferPoints: transfers.length,
      routeKm: lines.reduce((s, l) => s + l.routeKm, 0), n: all.length, avg: all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0,
      max: intervals.reduce((m, i) => (!m || i.d > m.d ? i : m), null), min: intervals.reduce((m, i) => (!m || i.d < m.d ? i : m), null)
    };
    return { lines, intervals, transfers, network, transferM: o.transferM,
      stations: stations.sort((a, b) => (lineOrder.indexOf(a.line) - lineOrder.indexOf(b.line)) || cmpCode(a.code, b.code))
        .map(s => Object.assign(s, { lineName: lineName(s.line), transfer: transferOf[s.code] || '' })) };
  }

  // ---------- Nhãn hai ngôn ngữ ----------
  const T = {
    vi: {
      sSum: 'Tổng hợp', sInt: 'Khoảng cách ga', sTr: 'Ga trung chuyển', sSt: 'Danh sách ga',
      title: 'Thống kê ga – Đường sắt đô thị Hà Nội, 5 tuyến',
      sumHead: ['Tuyến', 'Số ga', 'Số ga trung chuyển', 'Khoảng cách TB (m)', 'Khoảng cách lớn nhất (m)', 'Giữa hai ga', 'Khoảng cách nhỏ nhất (m)', 'Giữa hai ga', 'Số khoảng', 'Chiều dài tuyến (km)', 'Ghi chú'],
      network: 'Toàn mạng (5 tuyến)', notes: 'Ghi chú',
      intHead: ['Tuyến', 'Đoạn', 'STT', 'Từ ga', 'Đến ga', 'Lý trình từ (km)', 'Lý trình đến (km)', 'Khoảng cách (m)', 'Ghi chú'],
      main: 'Tuyến chính', branch: 'Nhánh', fromJunction: 'Bắt đầu nhánh từ ga rẽ nhánh',
      trHead: ['STT', 'Các ga', 'Các tuyến', 'Số tuyến', 'Khoảng cách xa nhất giữa các ga (m)', 'Ghi chú', 'Toạ độ (WGS84)'],
      stHead: ['STT', 'Mã ga', 'Tuyến', 'Xã, phường', 'Điểm trung chuyển số', 'X VN-2000 (AutoCAD X)', 'Y VN-2000 (AutoCAD Y)', 'Vĩ độ (WGS84)', 'Kinh độ (WGS84)'],
      lineNote: (l) => (l.branches.length > 1 ? l.branches.map(b => (b.branch ? 'nhánh ' : 'tuyến chính ') + `${b.first || ''}–${b.last || ''} (${b.n} ga)`).join('; ') : '') +
        (l.missing.length ? (l.branches.length > 1 ? '; ' : '') + 'không nằm trên tim tuyến (không tính khoảng cách): ' + l.missing.join(', ') : ''),
      netNote: (n) => `Trung chuyển: ${n.transferPoints} điểm trung chuyển gồm ${n.interchangeStations} ga; ga tại điểm trung chuyển được tính cho từng tuyến của nó`,
      noteLines: (m) => [
        `1. Nguồn: ${m.source}. Lập từ phần mềm Bản đồ quy hoạch 5 tuyến lúc ${m.time}${m.user ? ' bởi ' + m.user : ''}.`,
        '2. Khoảng cách đo dọc tim tuyến giữa vị trí các ga (nhãn mã ga gắn lên tim tuyến); vị trí có thể lệch tâm ga vài chục mét.',
        `3. Ga trung chuyển: ga có ga của tuyến khác trong bán kính ${m.transferM} m (bản vẽ không ghi ga trung chuyển). Xem trang "Ga trung chuyển".`,
        '4. Các ô khoảng cách trung bình, lớn nhất, nhỏ nhất, số khoảng là công thức lấy từ trang "Khoảng cách ga": sửa số liệu ở đó thì bảng tổng hợp tự tính lại.'
      ]
    },
    en: {
      sSum: 'Summary', sInt: 'Station spacing', sTr: 'Interchanges', sSt: 'Stations',
      title: 'Station statistics – Hanoi urban railway, 5 lines',
      sumHead: ['Line', 'Stations', 'Interchange stations', 'Average spacing (m)', 'Max spacing (m)', 'Max between', 'Min spacing (m)', 'Min between', 'Intervals', 'Route length (km)', 'Notes'],
      network: 'Whole network (5 lines)', notes: 'Notes',
      intHead: ['Line', 'Section', 'No.', 'From station', 'To station', 'Chainage from (km)', 'Chainage to (km)', 'Spacing (m)', 'Notes'],
      main: 'Main line', branch: 'Branch', fromJunction: 'Branch starts at the junction station',
      trHead: ['No.', 'Stations', 'Lines', 'Number of lines', 'Max distance between stations (m)', 'Notes', 'Coordinates (WGS84)'],
      stHead: ['No.', 'Station', 'Line', 'Commune / ward', 'Interchange point no.', 'X VN-2000 (AutoCAD X)', 'Y VN-2000 (AutoCAD Y)', 'Latitude (WGS84)', 'Longitude (WGS84)'],
      lineNote: (l) => (l.branches.length > 1 ? l.branches.map(b => (b.branch ? 'branch ' : 'main line ') + `${b.first || ''}–${b.last || ''} (${b.n} stations)`).join('; ') : '') +
        (l.missing.length ? (l.branches.length > 1 ? '; ' : '') + 'not on the alignment (no spacing): ' + l.missing.join(', ') : ''),
      netNote: (n) => `Interchanges: ${n.transferPoints} interchange points made up of ${n.interchangeStations} stations; a station at an interchange is counted under each of its lines`,
      noteLines: (m) => [
        `1. Source: ${m.source}. Generated by the 5-line planning map at ${m.time}${m.user ? ' by ' + m.user : ''}.`,
        '2. Spacing is measured along the alignment centreline between station positions (station code labels snapped onto the alignment); positions may differ from station centres by a few tens of metres.',
        `3. Interchange station: a station that has a station of another line within ${m.transferM} m (the drawing does not mark interchanges). See the sheet "Interchanges".`,
        '4. Average, max, min spacing and the number of intervals are formulas over the sheet "Station spacing": edit the figures there and the summary recalculates.'
      ]
    }
  };
  const lineLabel = (name, lang) => lang === 'en' ? name.replace(/^Tuyến số\s*/i, 'Line ') : name;

  /** Dựng nội dung các trang tính (cho XlsxWriter.build). meta: {source, time, user} */
  function workbook(st, lang, meta) {
    const L = T[lang] || T.vi, q = (s) => "'" + s.replace(/'/g, "''") + "'";
    const ref = q(L.sInt), NR = Math.max(st.intervals.length + 1, 2);
    const rng = (c) => `${ref}!$${c}$2:$${c}$${NR}`;
    const pair = (i) => i ? `${i.from} – ${i.to}` : '';
    // --- Trang tổng hợp ---
    const sum = [[{ v: L.title, s: 'title' }], L.sumHead.map(h => ({ v: h, s: 'head' }))];
    st.lines.forEach((l, k) => {
      const r = k + 3, name = lineLabel(l.name, lang);
      sum.push([{ v: name, s: 'text' }, { v: l.stations, s: 'int' }, { v: l.interchange, s: 'int' },
        { f: `IFERROR(ROUND(AVERAGEIF(${rng('A')},A${r},${rng('H')}),0),"")`, v: Math.round(l.avg), s: 'int' },
        { f: `IFERROR(AGGREGATE(14,6,${rng('H')}/(${rng('A')}=A${r}),1),"")`, v: l.max ? l.max.d : null, s: 'int' }, { v: pair(l.max), s: 'text' },
        { f: `IFERROR(AGGREGATE(15,6,${rng('H')}/(${rng('A')}=A${r}),1),"")`, v: l.min ? l.min.d : null, s: 'int' }, { v: pair(l.min), s: 'text' },
        { f: `COUNTIF(${rng('A')},A${r})`, v: l.n, s: 'int' }, { v: Math.round(l.routeKm * 100) / 100, s: 'dec2' }, { v: L.lineNote(l), s: 'wrap' }]);
    });
    const n = st.network, last = st.lines.length + 2, tr = last + 1;
    sum.push([{ v: L.network, s: 'totalText' }, { f: `SUM(B3:B${last})`, v: n.stations, s: 'total' }, { v: n.interchangeStations, s: 'total' },
      { f: `IFERROR(ROUND(AVERAGE(${rng('H')}),0),"")`, v: Math.round(n.avg), s: 'total' }, { f: `MAX(${rng('H')})`, v: n.max ? n.max.d : 0, s: 'total' }, { v: pair(n.max), s: 'totalText' },
      { f: `MIN(${rng('H')})`, v: n.min ? n.min.d : 0, s: 'total' }, { v: pair(n.min), s: 'totalText' }, { f: `COUNT(${rng('H')})`, v: n.n, s: 'total' },
      { f: `SUM(J3:J${last})`, v: Math.round(n.routeKm * 100) / 100, s: 'total' }, { v: L.netNote(n), s: 'totalText' }]);
    sum.push([]); sum.push([{ v: L.notes, s: 'title' }]);
    L.noteLines(Object.assign({ transferM: st.transferM }, meta)).forEach(t => sum.push([{ v: t, s: 'note' }]));
    // --- Trang khoảng cách ga ---
    const ints = [L.intHead.map(h => ({ v: h, s: 'head' }))];
    st.intervals.forEach(i => ints.push([{ v: lineLabel(i.lineName, lang), s: 'text' }, { v: i.section === 'nhanh' ? L.branch : i.section === 'chinh' ? L.main : '', s: 'text' },
      { v: i.no, s: 'int' }, { v: i.from, s: 'text' }, { v: i.to, s: 'text' }, { v: Math.round(i.chFrom * 1000) / 1000, s: 'dec3' },
      { v: Math.round(i.chTo * 1000) / 1000, s: 'dec3' }, { v: i.d, s: 'int' }, { v: i.junction ? L.fromJunction : '', s: 'text' }]));
    // --- Trang ga trung chuyển ---
    const trs = [L.trHead.map(h => ({ v: h, s: 'head' }))];
    st.transfers.forEach(t => trs.push([{ v: t.no, s: 'int' }, { v: t.codes.join(', '), s: 'text' }, { v: t.lines.map(x => lineLabel(x, lang)).join(', '), s: 'text' },
      { v: t.nLines, s: 'int' }, { v: t.dmax, s: 'int' }, { v: '', s: 'text' }, { v: `${t.lat.toFixed(6)}, ${t.lon.toFixed(6)}`, s: 'text' }]));
    // --- Trang danh sách ga ---
    const sts = [L.stHead.map(h => ({ v: h, s: 'head' }))];
    st.stations.forEach((s, i) => sts.push([{ v: i + 1, s: 'int' }, { v: s.code, s: 'text' }, { v: lineLabel(s.lineName, lang), s: 'text' }, { v: s.ward, s: 'text' },
      { v: s.transfer === '' ? '' : s.transfer, s: s.transfer === '' ? 'text' : 'int' }, { v: s.x != null ? Math.round(s.x * 100) / 100 : '', s: 'dec2' },
      { v: s.y != null ? Math.round(s.y * 100) / 100 : '', s: 'dec2' }, { v: +s.lat.toFixed(6), s: 'text' }, { v: +s.lon.toFixed(6), s: 'text' }]));
    return {
      title: L.title, author: meta.user || '',
      sheets: [
        { name: L.sSum, cols: [24, 9, 12, 13, 13, 18, 13, 18, 10, 13, 60], freeze: { row: 2 }, merges: ['A1:K1'], rows: sum },
        { name: L.sInt, cols: [16, 13, 6, 11, 11, 13, 13, 13, 34], freeze: { row: 1 }, rows: ints },
        { name: L.sTr, cols: [6, 30, 34, 9, 16, 30, 24], freeze: { row: 1 }, rows: trs },
        { name: L.sSt, cols: [6, 10, 14, 30, 12, 16, 16, 13, 13], freeze: { row: 1 }, rows: sts }
      ]
    };
  }

  const api = { compute, workbook };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ThongKe = api;
})(typeof self !== 'undefined' ? self : this);
