/*
 * Đọc file DXF (dạng văn bản) và chuyển thành GeoJSON WGS84.
 *  - convertMain():    tách 5 tuyến ĐSĐT (tim tuyến + nhà ga) từ bản vẽ tổng hợp
 *  - convertOverlay(): chuyển các layer được chọn thành lớp bản đồ phụ
 * Chạy được trong trình duyệt, trong Web Worker và trong Node (kiểm thử).
 */
(function (root) {
  'use strict';

  const VN = (typeof module !== 'undefined' && module.exports) ? require('./vn2000.js') : root.VN2000;

  // ======================================================================
  // 1. ĐỌC DXF
  // ======================================================================

  /** Giải mã chuỗi văn bản DXF: \U+XXXX và định dạng MTEXT. */
  function cleanText(s) {
    return String(s || '')
      .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\P/g, '\n')
      .replace(/\\[ACFHQTW][^;]*;/gi, '')     // \fArial|b0;  \H2.5;  ...
      .replace(/\\[LlOoKk]/g, '')
      .replace(/[{}]/g, '')
      .replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±')
      .trim();
  }

  /**
   * Đọc nội dung DXF: ENTITIES (không gian Model), BLOCKS (định nghĩa khối) và bảng LAYER.
   * Mỗi entity: {type, layer, g: [code, value, code, value, ...]}
   * Mỗi khối: blocks[tên] = {base: [x, y], entities: [...]}
   */
  function parseDxf(text, progress) {
    const lines = text.split(/\r?\n/);
    const entities = [];
    const layers = {};
    const blocks = {};
    let section = null, cur = null;
    let blockName = null, blockEnts = null;   // khối đang đọc trong mục BLOCKS
    const n = lines.length - 1;
    const flush = () => {
      if (!cur) return;
      if (section === 'ENTITIES') entities.push(cur);
      else if (section === 'BLOCKS') {
        if (cur.type === 'BLOCK') {
          blockName = get(cur, 2) || '';
          blockEnts = [];
          blocks[blockName] = { base: [num(cur, 10), num(cur, 20)], entities: blockEnts, rawEntities: blockEnts };
        } else if (cur.type === 'ENDBLK') {
          if (blockName !== null) blocks[blockName].entities = mergeOldPolylines(blockEnts);
          blockName = null; blockEnts = null;
        } else if (blockEnts) blockEnts.push(cur);
      } else if (section === 'TABLES' && cur.type === 'LAYER') {
        const name = get(cur, 2);
        if (name) layers[name] = { color: Math.abs(parseInt(get(cur, 62) || '7', 10)) };
      }
      cur = null;
    };
    for (let i = 0; i < n; i += 2) {
      const code = parseInt(lines[i], 10);
      const val = lines[i + 1];
      if (code === 0) {
        flush();
        const t = val.trim();
        if (t === 'SECTION') { section = '?'; continue; }
        if (t === 'ENDSEC') { section = null; continue; }
        if (t === 'EOF') break;
        if (section === 'ENTITIES' || section === 'BLOCKS' || (section === 'TABLES' && t === 'LAYER')) {
          cur = { type: t, layer: '', g: [] };
        }
        continue;
      }
      if (section === '?' && code === 2) { section = val.trim(); continue; }
      if (cur) {
        if (code === 8) cur.layer = val.trim();
        cur.g.push(code, val);
      }
      if (progress && (i & 0x3ffff) === 0) progress(i / n);
    }
    flush();
    Object.values(blocks).forEach(b => { delete b.rawEntities; });
    return { entities: mergeOldPolylines(entities), layers, blocks };
  }

  /** POLYLINE + VERTEX... + SEQEND (kiểu cũ) -> một entity POLYLINE có danh sách đỉnh. */
  function mergeOldPolylines(ents) {
    const out = [];
    for (let i = 0; i < ents.length; i++) {
      const e = ents[i];
      if (e.type === 'POLYLINE') {
        e.verts = [];
        while (i + 1 < ents.length && ents[i + 1].type === 'VERTEX') {
          const v = ents[++i];
          e.verts.push([num(v, 10), num(v, 20), num(v, 42)]);
        }
        if (i + 1 < ents.length && ents[i + 1].type === 'SEQEND') i++;
        out.push(e);
      } else if (e.type !== 'VERTEX' && e.type !== 'SEQEND') {
        out.push(e);
      }
    }
    return out;
  }

  /** Giá trị đầu tiên của mã nhóm `code`. */
  function get(e, code) {
    const g = e.g;
    for (let i = 0; i < g.length; i += 2) if (g[i] === code) return g[i + 1];
    return undefined;
  }
  function num(e, code) { const v = get(e, code); return v === undefined ? 0 : parseFloat(v); }

  /** Điểm trên cung tròn xác định bởi bulge (không gồm điểm đầu). */
  function bulgePoints(p1, p2, b, step) {
    if (Math.abs(b) < 1e-9) return [p2];
    const theta = 4 * Math.atan(b);
    const chord = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    if (chord === 0) return [p2];
    const r = chord / (2 * Math.sin(theta / 2));
    const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
    const dx = (p2[0] - p1[0]) / chord, dy = (p2[1] - p1[1]) / chord;
    const h = r * Math.cos(theta / 2);
    const cx = mx - dy * h, cy = my + dx * h;
    const a1 = Math.atan2(p1[1] - cy, p1[0] - cx);
    const R = Math.abs(r);
    const n = Math.max(2, Math.floor(Math.abs(theta * r) / step));
    const pts = [];
    for (let i = 1; i <= n; i++) pts.push([cx + R * Math.cos(a1 + theta * i / n), cy + R * Math.sin(a1 + theta * i / n)]);
    pts[pts.length - 1] = p2;
    return pts;
  }

  function vertsToPoints(verts, closed, step) {
    if (!verts.length) return [];
    const seq = closed ? verts.concat([verts[0]]) : verts;
    const pts = [[seq[0][0], seq[0][1]]];
    for (let i = 0; i + 1 < seq.length; i++) {
      for (const q of bulgePoints([seq[i][0], seq[i][1]], [seq[i + 1][0], seq[i + 1][1]], seq[i][2], step)) pts.push(q);
    }
    return pts;
  }

  /**
   * Hình học của một entity trong toạ độ bản vẽ.
   * Trả về {kind:'line'|'ring'|'point', pts, text?} hoặc null nếu không hỗ trợ.
   */
  function geometry(e, step) {
    step = step || 5;
    switch (e.type) {
      case 'LWPOLYLINE': {
        const verts = []; let cur = null;
        const g = e.g;
        for (let i = 0; i < g.length; i += 2) {
          if (g[i] === 10) { cur = [parseFloat(g[i + 1]), 0, 0]; verts.push(cur); }
          else if (g[i] === 20 && cur) cur[1] = parseFloat(g[i + 1]);
          else if (g[i] === 42 && cur) cur[2] = parseFloat(g[i + 1]);
        }
        const closed = (parseInt(get(e, 70) || '0', 10) & 1) === 1;
        const pts = vertsToPoints(verts, closed, step);
        return pts.length > 1 ? { kind: closed ? 'ring' : 'line', pts } : null;
      }
      case 'POLYLINE': {
        const closed = (parseInt(get(e, 70) || '0', 10) & 1) === 1;
        const pts = vertsToPoints(e.verts || [], closed, step);
        return pts.length > 1 ? { kind: closed ? 'ring' : 'line', pts } : null;
      }
      case 'LINE':
        return { kind: 'line', pts: [[num(e, 10), num(e, 20)], [num(e, 11), num(e, 21)]] };
      case 'ARC': case 'CIRCLE': {
        const cx = num(e, 10), cy = num(e, 20), r = num(e, 40);
        let a0 = 0, a1 = 2 * Math.PI;
        if (e.type === 'ARC') {
          a0 = num(e, 50) * Math.PI / 180; a1 = num(e, 51) * Math.PI / 180;
          if (a1 < a0) a1 += 2 * Math.PI;
        }
        const n = Math.max(8, Math.min(720, Math.floor((a1 - a0) * r / step)));
        const pts = [];
        for (let i = 0; i <= n; i++) pts.push([cx + r * Math.cos(a0 + (a1 - a0) * i / n), cy + r * Math.sin(a0 + (a1 - a0) * i / n)]);
        return { kind: e.type === 'CIRCLE' ? 'ring' : 'line', pts };
      }
      case 'SPLINE': {
        // Ưu tiên điểm khớp (11/21), không có thì dùng điểm điều khiển (10/20)
        const fit = [], ctl = []; const g = e.g; let cf = null, cc = null;
        for (let i = 0; i < g.length; i += 2) {
          if (g[i] === 11) { cf = [parseFloat(g[i + 1]), 0]; fit.push(cf); }
          else if (g[i] === 21 && cf) cf[1] = parseFloat(g[i + 1]);
          else if (g[i] === 10) { cc = [parseFloat(g[i + 1]), 0]; ctl.push(cc); }
          else if (g[i] === 20 && cc) cc[1] = parseFloat(g[i + 1]);
        }
        const pts = fit.length > 1 ? fit : ctl;
        return pts.length > 1 ? { kind: 'line', pts } : null;
      }
      case 'TEXT': case 'MTEXT': case 'ATTRIB': {
        let txt = '';
        if (e.type === 'MTEXT') { // MTEXT dài: nối các mã 3 rồi mã 1
          const g = e.g; let t3 = '', t1 = '';
          for (let i = 0; i < g.length; i += 2) { if (g[i] === 3) t3 += g[i + 1]; if (g[i] === 1) t1 = g[i + 1]; }
          txt = t3 + t1;
        } else txt = get(e, 1) || '';
        return { kind: 'point', pts: [[num(e, 10), num(e, 20)]], text: cleanText(txt) };
      }
      case 'INSERT': case 'POINT':
        return { kind: 'point', pts: [[num(e, 10), num(e, 20)]], text: e.type === 'INSERT' ? cleanText(get(e, 2)) : '' };
      default:
        return null;
    }
  }

  const SUPPORTED = new Set(['LWPOLYLINE', 'POLYLINE', 'LINE', 'ARC', 'CIRCLE', 'SPLINE', 'TEXT', 'MTEXT', 'INSERT', 'POINT']);

  // ---------- Bung khối (INSERT) ----------
  // Ma trận affine 2D [a, b, c, d, e, f]: x' = a·x + c·y + e ; y' = b·x + d·y + f
  const IDENTITY = [1, 0, 0, 1, 0, 0];
  function mul(m, n) {   // m · n (áp n trước, rồi m)
    return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
      m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
      m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  }
  const apply = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
  /** Đối tượng vẽ với trục Z ngược (mã 230 = -1): toạ độ OCS có X đảo dấu so với WCS. */
  const isMirroredOcs = (e) => { const z = get(e, 230); return z !== undefined && parseFloat(z) < 0; };
  const MIRROR_X = [-1, 0, 0, 1, 0, 0];

  /** Ma trận của một lần chèn khối (kể cả từng ô của mảng MINSERT). */
  function insertMatrix(e, base, col, row) {
    const sx = parseFloat(get(e, 41) || '1'), sy = parseFloat(get(e, 42) || '1');
    const rot = num(e, 50) * Math.PI / 180;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    // Ô mảng: dịch theo khoảng cách cột/hàng trong hệ đã xoay
    const dx = col * num(e, 44), dy = row * num(e, 45);
    const ix = num(e, 10) + cs * dx - sn * dy, iy = num(e, 20) + sn * dx + cs * dy;
    let m = [cs * sx, sn * sx, -sn * sy, cs * sy, ix, iy];
    m = mul(m, [1, 0, 0, 1, -base[0], -base[1]]);
    return isMirroredOcs(e) ? mul(MIRROR_X, m) : m;
  }

  /**
   * Duyệt mọi hình (đã đổi sang toạ độ bản vẽ) của không gian Model, bung các khối lồng nhau.
   * cb({kind, pts, text, layer, type, block}) — `block` là tên khối ngoài cùng chứa hình (null nếu vẽ trực tiếp).
   * opts: {expand: true, step: 5, layerFilter: (layer) => bool, maxItems}
   * Đối tượng trên layer "0" trong khối lấy layer của lệnh chèn (quy tắc AutoCAD).
   */
  function forEachGeometry(parsed, cb, opts) {
    opts = opts || {};
    const expand = opts.expand !== false, step = opts.step || 5, filter = opts.layerFilter;
    const maxItems = opts.maxItems || 3000000;
    let count = 0;
    function visit(e, m, parentLayer, topBlock, depth) {
      if (count >= maxItems) return;
      const layer = (e.layer === '0' || !e.layer) && parentLayer ? parentLayer : e.layer;
      if (e.type === 'INSERT') {
        const blk = parsed.blocks && parsed.blocks[get(e, 2)];
        if (expand && blk && depth < 10 && blk.entities.length) {
          const cols = Math.max(1, parseInt(get(e, 70) || '1', 10)), rows = Math.max(1, parseInt(get(e, 71) || '1', 10));
          for (let c = 0; c < Math.min(cols, 50); c++) for (let r = 0; r < Math.min(rows, 50); r++) {
            const mm = mul(m, insertMatrix(e, blk.base, c, r));
            for (const ch of blk.entities) visit(ch, mm, layer, topBlock || get(e, 2), depth + 1);
          }
          return;
        }
      }
      if (!SUPPORTED.has(e.type) && e.type !== 'SOLID' && e.type !== 'TRACE') return;
      if (filter && !filter(layer)) return;
      let g;
      if (e.type === 'SOLID' || e.type === 'TRACE') {
        // 4 góc theo thứ tự DXF 1-2-4-3
        const q = [0, 1, 3, 2].map(k => [num(e, 10 + k), num(e, 20 + k)]);
        g = { kind: 'ring', pts: q.concat([q[0]]) };
      } else g = geometry(e, step);
      if (!g) return;
      let pts = g.pts;
      if (isMirroredOcs(e) && e.type !== 'LINE' && e.type !== 'POINT' && e.type !== 'SPLINE') pts = pts.map(p => [-p[0], p[1]]);
      if (m !== IDENTITY) pts = pts.map(p => apply(m, p));
      count++;
      cb({ kind: g.kind, pts, text: g.text, layer, type: e.type, block: topBlock });
    }
    for (const e of parsed.entities) visit(e, IDENTITY, null, null, 0);
    return count;
  }

  /** Danh sách layer có đối tượng hiển thị được (kể cả bên trong khối), kèm số lượng theo loại. */
  function summarizeLayers(parsed) {
    const m = {};
    forEachGeometry(parsed, (g) => {
      const L = m[g.layer] || (m[g.layer] = { name: g.layer, total: 0, inBlocks: 0, types: {} });
      L.total++; L.types[g.type] = (L.types[g.type] || 0) + 1;
      if (g.block) L.inBlocks++;
    }, { step: 50 });
    return Object.values(m).sort((a, b) => a.name.localeCompare(b.name));
  }

  // ======================================================================
  // 2. TIỆN ÍCH HÌNH HỌC
  // ======================================================================

  /** Đơn giản hoá đường (Douglas–Peucker), dung sai theo mét. */
  // ---- Làm phẳng chỗ "gấp khúc" của tim tuyến ----
  // Bản vẽ có nhiều bản tim tuyến song song (tim tuyến và tim hai đường ray, cách nhau 4–8 m), mỗi bản lại bị
  // cắt thành nhiều đoạn. Khi dò đường, tuyến có thể nhảy ngang từ bản này sang bản kia tại khe hở, tạo bậc
  // vuông góc vài mét. Hàm dưới tìm các bậc đó (đoạn ngắn 2–15 m, lệch hướng > 35° so với hai đoạn song song
  // trước và sau) và thay bằng đoạn chuyển tiếp thẳng dài 2 × 60 m; cũng bỏ các mũi nhọn quay ngược < 3 m.
  const JOG_MAX = 15, JOG_SPAN = 60, JOG_PARALLEL = 12;
  const headingDeg = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
  const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

  /** Bỏ mũi nhọn quay ngược: điểm có góc ngoặt > 100° kề đoạn ngắn hơn 3 m. */
  function removeSpikes(pts) {
    const out = pts.slice();
    for (let i = 1; i < out.length - 1;) {
      const a = out[i - 1], b = out[i], c = out[i + 1];
      const short = Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1])) < 3;
      if (short && angleDiff(headingDeg(a, b), headingDeg(b, c)) > 100) { out.splice(i, 1); i = Math.max(1, i - 1); }
      else i++;
    }
    return out;
  }
  /** Chia lại điểm đều 5 m. */
  function resamplePts(pts, step) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    return out;
  }
  /** Tìm và làm phẳng các bậc nhảy ngang giữa hai bản tim tuyến song song. */
  function removeJogs(input) {
    let pts = resamplePts(removeSpikes(input), 5);
    for (let guard = 0; guard < 500; guard++) {
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      // Bậc có thể gồm nhiều đoạn ngắn liền nhau (nhảy qua hai bản song song liên tiếp): xét mọi đoạn
      // i → i+m có chiều dài đường đi không quá 30 m, dây cung dài 2–20 m
      let jog = -1, jogEnd = -1;
      for (let i = 0; i < pts.length - 1 && jog < 0; i++) {
        for (let m = 1; jog < 0 && i + m < pts.length && cum[i + m] - cum[i] <= 30; m++) {
          const seg = Math.hypot(pts[i + m][0] - pts[i][0], pts[i + m][1] - pts[i][1]);
          if (seg < 2 || seg > (m === 1 ? JOG_MAX : 20)) continue;
          let b0 = i; while (b0 > 0 && cum[i] - cum[b0] < 40) b0--;
          let a1 = i + m; while (a1 < pts.length - 1 && cum[a1] - cum[i + m] < 40) a1++;
          if (cum[i] - cum[b0] < 25 || cum[a1] - cum[i + m] < 25) continue;
          const hin = headingDeg(pts[b0], pts[i]), hout = headingDeg(pts[i + m], pts[a1]), hseg = headingDeg(pts[i], pts[i + m]);
          if (angleDiff(hin, hout) < JOG_PARALLEL && angleDiff(hseg, hin) > 35) { jog = i; jogEnd = i + m; }
        }
      }
      if (jog < 0) break;
      let lo = jog; while (lo > 0 && cum[jog] - cum[lo] < JOG_SPAN) lo--;
      let hi = jogEnd; while (hi < pts.length - 1 && cum[hi] - cum[jogEnd] < JOG_SPAN) hi++;
      pts = pts.slice(0, lo + 1).concat(pts.slice(hi));
    }
    return pts;
  }

  function simplify(pts, tol) {
    if (pts.length < 3) return pts.slice();
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [i0, i1] = stack.pop();
      const ax = pts[i0][0], ay = pts[i0][1], bx = pts[i1][0], by = pts[i1][1];
      const L = Math.hypot(bx - ax, by - ay);
      let best = -1, bi = -1;
      for (let i = i0 + 1; i < i1; i++) {
        const d = L === 0 ? Math.hypot(pts[i][0] - ax, pts[i][1] - ay)
          : Math.abs((bx - ax) * (pts[i][1] - ay) - (by - ay) * (pts[i][0] - ax)) / L;
        if (d > best) { best = d; bi = i; }
      }
      if (best > tol) { keep[bi] = 1; stack.push([i0, bi], [bi, i1]); }
    }
    return pts.filter((_, i) => keep[i]);
  }

  function pathLength(pts) {
    let s = 0;
    for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return s;
  }

  /** Toạ độ có giống VN-2000 (múi 3°, khu vực Việt Nam) không. */
  function looksLikeVn2000(x, y) { return x > 100000 && x < 900000 && y > 900000 && y < 2700000; }

  function makeProjector(opt) {
    return (p) => {
      const [lat, lon] = VN.vn2000ToWgs84(p[0], p[1], opt);
      return [Math.round(lon * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7];
    };
  }

  /** Lưới chỉ mục không gian đơn giản để tìm điểm lân cận nhanh. */
  class Grid {
    constructor(xs, ys, cell) {
      this.xs = xs; this.ys = ys; this.cell = cell; this.map = new Map();
      for (let i = 0; i < xs.length; i++) {
        const k = this.key(Math.floor(xs[i] / cell), Math.floor(ys[i] / cell));
        let a = this.map.get(k); if (!a) this.map.set(k, a = []); a.push(i);
      }
    }
    key(cx, cy) { return cx * 1000003 + cy; }
    /** Các chỉ số điểm trong bán kính r quanh (x, y). */
    within(x, y, r) {
      const c = this.cell, out = [];
      const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
      const y0 = Math.floor((y - r) / c), y1 = Math.floor((y + r) / c);
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
        const a = this.map.get(this.key(cx, cy)); if (!a) continue;
        for (const i of a) if (Math.hypot(this.xs[i] - x, this.ys[i] - y) <= r) out.push(i);
      }
      return out;
    }
  }

  /** Hàng đợi ưu tiên (min-heap) cho Dijkstra. */
  class Heap {
    constructor() { this.k = []; this.v = []; }
    get size() { return this.k.length; }
    push(key, val) {
      const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
      while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
      k[i] = key; v[i] = val;
    }
    pop() {
      const k = this.k, v = this.v; const topK = k[0], topV = v[0];
      const lk = k.pop(), lv = v.pop();
      if (k.length) {
        let i = 0; const n = k.length;
        for (;;) {
          let c = 2 * i + 1; if (c >= n) break;
          if (c + 1 < n && k[c + 1] < k[c]) c++;
          if (k[c] >= lk) break;
          k[i] = k[c]; v[i] = v[c]; i = c;
        }
        k[i] = lk; v[i] = lv;
      }
      return [topK, topV];
    }
  }

  // ======================================================================
  // 3. TÁCH 5 TUYẾN
  // ======================================================================

  /**
   * Cấu hình các tuyến. Mỗi nhánh là một biểu thức chọn mã ga.
   * join: nhánh rẽ từ nhánh chính — tự nối vào ga gần nhất của nhánh chính.
   */
  const DEFAULT_LINES = [
    { id: 'L1', name: 'Tuyến số 1', color: '#e11d2e', branches: [{ re: '^S1\\.\\d+$' }, { re: '^S1\\.\\d+[A-Z]$', join: true }] },
    { id: 'L2', name: 'Tuyến số 2', color: '#1d4ed8', branches: [{ re: '^S2\\.\\d+[A-Z]?$' }] },
    { id: 'L8', name: 'Tuyến số 8', color: '#f59e0b', branches: [{ re: '^S8B?\\.\\d+[A-Z]?$' }] },
    { id: 'L10', name: 'Tuyến số 10', color: '#16a34a', branches: [{ re: '^S10\\.\\d+[A-Z]?$' }] },
    { id: 'L14', name: 'Tuyến số 14', color: '#9333ea', branches: [{ re: '^S14\\.\\d+[A-Z]?$' }] }
  ];
  const DEFAULT_ALIGN_LAYERS = ['C-ROAD-CNTR-N', 'RG toankhu'];
  const LABEL_RE = /^(?:Ga\s+)?(S(?:1|2|8|8B|10|14)\.[0-9A-Za-z]+)/;

  /** Khoá sắp xếp tự nhiên cho mã ga: S8B.03 sau S8.28; S2.24A sau S2.24. */
  function codeKey(code) {
    const m = code.match(/^S(\d+)(B?)\.(\d*)(.*)$/);
    if (!m) return [999, 1, 0, code];
    return [parseInt(m[1], 10), m[2] ? 1 : 0, m[3] ? parseInt(m[3], 10) : 0, m[4].toUpperCase()];
  }
  function cmpCode(a, b) {
    const ka = codeKey(a), kb = codeKey(b);
    for (let i = 0; i < 4; i++) { if (ka[i] < kb[i]) return -1; if (ka[i] > kb[i]) return 1; }
    return 0;
  }

  /**
   * Sắp thứ tự ga theo hình học: bắt đầu từ thứ tự mã ga, rồi cải thiện (2-opt + chuyển đoạn)
   * để tổng chiều dài đường nối ngắn nhất. Xử lý được ga bổ sung kiểu S2.01A, S2.24A.
   */
  function orderStations(codes, pos) {
    let ord = codes.slice().sort(cmpCode);
    if (ord.length < 3) return ord;
    const d = (a, b) => Math.hypot(pos[a][0] - pos[b][0], pos[a][1] - pos[b][1]);
    const total = (o) => { let s = 0; for (let i = 1; i < o.length; i++) s += d(o[i - 1], o[i]); return s; };
    let best = total(ord), improved = true, guard = 0;
    while (improved && guard++ < 200) {
      improved = false;
      // 2-opt: đảo đoạn i..j (cho phép đảo cả đầu/cuối vì đường mở)
      for (let i = 0; i < ord.length - 1; i++) {
        for (let j = i + 1; j < ord.length; j++) {
          const cand = ord.slice(0, i).concat(ord.slice(i, j + 1).reverse(), ord.slice(j + 1));
          const t = total(cand);
          if (t < best - 1e-6) { ord = cand; best = t; improved = true; }
        }
      }
      // chuyển một đoạn 1..3 ga sang vị trí khác (có thể đảo chiều)
      for (let len = 1; len <= 3; len++) {
        for (let i = 0; i + len <= ord.length; i++) {
          const seg = ord.slice(i, i + len), rest = ord.slice(0, i).concat(ord.slice(i + len));
          for (let k = 0; k <= rest.length; k++) {
            for (const s of [seg, seg.slice().reverse()]) {
              const cand = rest.slice(0, k).concat(s, rest.slice(k));
              const t = total(cand);
              if (t < best - 1e-6) { ord = cand; best = t; improved = true; }
            }
          }
        }
      }
    }
    // Chiều: ga có mã nhỏ hơn ở đầu
    if (cmpCode(ord[0], ord[ord.length - 1]) > 0) ord.reverse();
    return ord;
  }

  /** Layer chứa hình vẽ mặt bằng ga trong bản vẽ tổng hợp (khung ga đặt trên tuyến). */
  const DEFAULT_STATION_LAYERS = ['block ga', 'GA T10', '!!! Nha Ga'];
  const PLAN_NEAR_M = 400;        // hình vẽ cách ga gần nhất quá 400 m thì không gắn vào ga nào
  const PLAN_MAX_ITEMS = 60000;   // giới hạn số nét để bản đồ không quá nặng
  // Hình vẽ mặt bằng depot: mặc định layer "Depots" (hoặc "Depot"), kể cả nét trong khối
  const DEFAULT_DEPOT_LAYERS = ['Depots', 'Depot', 'DEPOTS', 'DEPOT'];
  const DEPOT_MAX_ITEMS = 60000;
  const DEPOT_NEAR_M = 5000;      // nét cách ga gần nhất quá 5 km: không thuộc tuyến nào trong bản vẽ, bỏ

  /**
   * Lấy hình vẽ mặt bằng ga (kể cả trong khối) trên các layer đã chọn, gắn vào ga gần nhất để biết thuộc tuyến nào.
   * Thêm vào `features` các đối tượng kind = 'station_plan'. Trả về số hình theo tuyến.
   */
  function extractStationPlans(parsed, layerList, features, proj, warnings) {
    const want = new Set(layerList || []);
    const stations = features.filter(f => f.properties.kind === 'station')
      .map(f => ({ code: f.properties.code, line: f.properties.line, x: f.properties.x_vn2000, y: f.properties.y_vn2000 }));
    const count = {};
    if (!want.size || !stations.length) return count;
    const sGrid = new Grid(stations.map(s => s.x), stations.map(s => s.y), PLAN_NEAR_M);
    let n = 0, cut = false, far = 0;
    forEachGeometry(parsed, (g) => {
      if (g.kind === 'point') return;                       // bỏ chữ và điểm
      if (n >= PLAN_MAX_ITEMS) { cut = true; return; }
      let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity, sx = 0, sy = 0;
      for (const p of g.pts) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); sx += p[0]; sy += p[1]; }
      if (maxx - minx > 2000 || maxy - miny > 2000) return;  // nét quá dài: không phải hình ga
      if (!looksLikeVn2000(minx, miny)) return;
      const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
      let best = null, bd = Infinity;
      for (const i of sGrid.within(cx, cy, PLAN_NEAR_M)) {
        const d = Math.hypot(stations[i].x - cx, stations[i].y - cy);
        if (d < bd) { bd = d; best = stations[i]; }
      }
      if (!best) { far++; return; }
      const pts = simplify(g.pts, 0.05).map(proj);
      const props = { kind: 'station_plan', line: best.line, station: best.code, layer: g.layer };
      if (g.block) props.block = g.block;
      const closed = g.kind === 'ring' || (pts.length >= 4 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]);
      features.push({ type: 'Feature', properties: props,
        geometry: closed && pts.length >= 4 ? { type: 'Polygon', coordinates: [pts] } : { type: 'LineString', coordinates: pts } });
      count[best.line] = (count[best.line] || 0) + 1; n++;
    }, { step: 1, layerFilter: (l) => want.has(l) });
    if (cut) warnings.push(`Hình vẽ mặt bằng ga quá nhiều nét, chỉ lấy ${PLAN_MAX_ITEMS} nét đầu. Hãy chọn ít layer hơn.`);
    if (far) warnings.push(`${far} nét hình ga cách mọi ga hơn ${PLAN_NEAR_M} m, đã bỏ qua.`);
    if (!n) warnings.push('Không tìm thấy hình vẽ mặt bằng ga trên các layer đã chọn.');
    return count;
  }

  /**
   * Lấy hình vẽ mặt bằng depot (đường ray trong depot, nhà xưởng, ranh đất…) trên các layer đã chọn.
   * Mỗi nét gắn với tuyến của ga gần nhất (để biết depot thuộc tuyến nào); tên depot do trang web gắn
   * sau theo depot trong hồ sơ ở gần (nếu có).
   * @returns {number} số nét đã lấy
   */
  function extractDepotPlans(parsed, layerList, features, proj, warnings) {
    const want = new Set(layerList || []);
    const stations = features.filter(f => f.properties.kind === 'station')
      .map(f => ({ line: f.properties.line, x: f.properties.x_vn2000, y: f.properties.y_vn2000 }));
    if (!want.size || !stations.length) return 0;
    const sGrid = new Grid(stations.map(s => s.x), stations.map(s => s.y), 1000);
    let n = 0, cut = false, far = 0;
    forEachGeometry(parsed, (g) => {
      if (g.kind === 'point') return;
      if (n >= DEPOT_MAX_ITEMS) { cut = true; return; }
      let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
      for (const p of g.pts) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); }
      if (maxx - minx > 6000 || maxy - miny > 6000) return;   // nét quá lớn (khung bản vẽ…): bỏ
      if (!looksLikeVn2000(minx, miny)) return;
      const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
      let best = null, bd = Infinity;
      for (const i of sGrid.within(cx, cy, DEPOT_NEAR_M)) {
        const d = Math.hypot(stations[i].x - cx, stations[i].y - cy);
        if (d < bd) { bd = d; best = stations[i]; }
      }
      if (!best) { far++; return; }
      const pts = simplify(g.pts, 0.05).map(proj);
      const props = { kind: 'depot_plan', line: best.line, layer: g.layer, cx: Math.round(cx), cy: Math.round(cy) };
      if (g.block) props.block = g.block;
      const closed = g.kind === 'ring' || (pts.length >= 4 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]);
      features.push({ type: 'Feature', properties: props,
        geometry: closed && pts.length >= 4 ? { type: 'Polygon', coordinates: [pts] } : { type: 'LineString', coordinates: pts } });
      n++;
    }, { step: 2, layerFilter: (l) => want.has(l) });
    if (cut) warnings.push(`Hình vẽ depot quá nhiều nét, chỉ lấy ${DEPOT_MAX_ITEMS} nét đầu. Hãy chọn ít layer hơn.`);
    if (far) warnings.push(`${far} nét trên layer depot cách mọi ga hơn ${DEPOT_NEAR_M / 1000} km, đã bỏ qua.`);
    if (!n) warnings.push('Không tìm thấy hình vẽ depot trên các layer đã chọn (' + [...want].join(', ') + ').');
    return n;
  }

  /**
   * Tách 5 tuyến từ bản vẽ.
   * @param parsed  kết quả parseDxf
   * @param opts    {alignLayers, lon0, lines, sourceName, progress(msg, frac)}
   */
  /**
   * Thống kê các layer có nét vẽ quanh các điểm cho trước (thường là các ga), để gợi ý layer hình vẽ mặt bằng ga.
   * Nét được tính khi tâm khung bao nằm trong bán kính radius (m) quanh một điểm và kích thước không quá maxExtent.
   * @param points  [{x, y, code}] toạ độ VN-2000
   * @returns [{layer, count, near: số điểm có nét của layer, codes: [tối đa 8 mã]}] sắp theo near giảm dần
   */
  function layersNear(parsed, points, radius, maxExtent) {
    const r = radius || 300, ext = maxExtent || 1500;
    if (!points || !points.length) return [];
    const grid = new Grid(points.map(p => p.x), points.map(p => p.y), Math.max(r, 50));
    const stat = new Map();
    forEachGeometry(parsed, (g) => {
      if (g.kind === 'point') return;
      let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
      for (const p of g.pts) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); }
      if (maxx - minx > ext || maxy - miny > ext) return;
      const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
      let best = -1, bd = r;
      for (const i of grid.within(cx, cy, r)) { const d = Math.hypot(points[i].x - cx, points[i].y - cy); if (d < bd) { bd = d; best = i; } }
      if (best < 0) return;
      let s = stat.get(g.layer);
      if (!s) stat.set(g.layer, s = { layer: g.layer, count: 0, set: new Set() });
      s.count++; s.set.add(best);
    }, { step: 2 });
    return [...stat.values()].map(s => ({ layer: s.layer, count: s.count, near: s.set.size,
      codes: [...s.set].slice(0, 8).map(i => points[i].code || '') }))
      .sort((a, b) => b.near - a.near || b.count - a.count);
  }

  let routeCache = null;   // kết quả dò hướng tuyến gần nhất (xem convertMain)
  function convertMain(parsed, opts) {
    opts = opts || {};
    const report = (m, f) => opts.progress && opts.progress(m, f);
    const alignLayers = new Set(opts.alignLayers || DEFAULT_ALIGN_LAYERS);
    const lineDefs = opts.lines || DEFAULT_LINES;
    const proj = makeProjector({ lon0: opts.lon0 || 105.0 });
    const warnings = [];

    // Dò hướng tuyến (3.1–3.5) là bước lâu nhất. Kết quả được nhớ lại: khi chỉ đổi layer hình vẽ ga/depot
    // trên cùng một file DXF (cùng layer tim tuyến, cùng kinh tuyến trục), lần chuyển đổi sau dùng lại ngay.
    function routeLines() {
    // ---- 3.1 Các đường tim tuyến ----
    report('Đọc tim tuyến', 0.05);
    const polys = [];
    // Tim tuyến có thể vẽ trực tiếp hoặc nằm trong khối: duyệt cả hai
    forEachGeometry(parsed, (g) => {
      if (['LWPOLYLINE', 'POLYLINE', 'LINE', 'ARC', 'SPLINE'].includes(g.type) && g.pts.length > 1) polys.push(g.pts);
    }, { step: 5, layerFilter: (l) => alignLayers.has(l) });
    if (!polys.length) throw new Error('Không tìm thấy tim tuyến trên các layer: ' + [...alignLayers].join(', '));

    // ---- 3.2 Đồ thị: làm dày điểm mỗi 10 m ----
    report('Dựng mạng tim tuyến', 0.15);
    const STEP = 10;
    const xs = [], ys = [], nodePoly = [], firstOf = [], lastOf = [];
    const adj = [];
    const link = (a, b, w) => { adj[a].push(b, w); adj[b].push(a, w); };
    polys.forEach((pts, pid) => {
      let prev = -1;
      for (let s = 0; s + 1 < pts.length; s++) {
        const a = pts[s], b = pts[s + 1];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const n = Math.max(1, Math.floor(L / STEP));
        for (let k = (prev < 0 ? 0 : 1); k <= n; k++) {
          const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n;
          const idx = xs.length; xs.push(x); ys.push(y); nodePoly.push(pid); adj.push([]);
          if (prev >= 0) link(prev, idx, Math.hypot(x - xs[prev], y - ys[prev]));
          else firstOf[pid] = idx;
          prev = idx;
        }
      }
      lastOf[pid] = prev;
    });
    const grid = new Grid(xs, ys, 50);
    const dist = (i, j) => Math.hypot(xs[i] - xs[j], ys[i] - ys[j]);

    // Nối khe hở nhỏ: ĐẦU MÚT của mỗi đoạn với điểm gần nhất của đoạn khác trong 8 m
    // (chỉ đầu mút, để hai tuyến giao khác mức không bị nối vào nhau)
    const GAP = 8, END_GAP = 150;
    for (let pid = 0; pid < polys.length; pid++) {
      for (const e of [firstOf[pid], lastOf[pid]]) {
        if (e === undefined || e < 0) continue;
        const near = new Map();
        for (const j of grid.within(xs[e], ys[e], GAP)) {
          if (nodePoly[j] === pid) continue;
          const d = dist(e, j);
          const cur = near.get(nodePoly[j]);
          if (!cur || d < cur[0]) near.set(nodePoly[j], [d, j]);
        }
        for (const [d, j] of near.values()) link(e, j, d + 0.01);
      }
    }
    // Khe hở lớn hơn do vẽ (đến 150 m): chỉ nối đầu mút với đầu mút, có hệ số phạt
    const ends = [];
    for (let pid = 0; pid < polys.length; pid++) ends.push(firstOf[pid], lastOf[pid]);
    const endGrid = new Grid(ends.map(i => xs[i]), ends.map(i => ys[i]), END_GAP);
    for (let a = 0; a < ends.length; a++) {
      for (const b of endGrid.within(xs[ends[a]], ys[ends[a]], END_GAP)) {
        if (b <= a) continue;
        const i = ends[a], j = ends[b];
        if (nodePoly[i] === nodePoly[j]) continue;
        const d = dist(i, j);
        if (d > GAP) link(i, j, d * 3);
      }
    }

    // ---- 3.3 Nhãn ga ----
    report('Đọc nhãn ga', 0.3);
    const occ = {}; // mã ga -> [{x, y, layer}]
    for (const e of parsed.entities) {
      if (e.type !== 'TEXT' && e.type !== 'MTEXT') continue;
      const g = geometry(e);
      const m = g && g.text.replace(/\s+/g, ' ').match(LABEL_RE);
      if (!m) continue;
      (occ[m[1]] || (occ[m[1]] = [])).push({ x: g.pts[0][0], y: g.pts[0][1], layer: e.layer });
    }
    // Nhãn trùng: ưu tiên nhãn không nằm trên layer "thuộc" tuyến khác (vd 1_Tenga_L1 chứa S8.22)
    const labels = {};
    for (const [code, list] of Object.entries(occ)) {
      const lineNo = code.match(/^S(\d+)/)[1];
      const score = (o) => { const m = o.layer.match(/_L(\d+)$/); return m && m[1] !== lineNo ? 1 : 0; };
      list.sort((a, b) => score(a) - score(b));
      labels[code] = [list[0].x, list[0].y];
    }

    // ---- 3.4 Gắn ga lên tim tuyến và dò đường ----
    const SNAP_R = 450;
    function candidates(p) {
      const best = new Map();
      for (const i of grid.within(p[0], p[1], SNAP_R)) {
        const d = Math.hypot(xs[i] - p[0], ys[i] - p[1]);
        const cur = best.get(nodePoly[i]);
        if (!cur || d < cur[0]) best.set(nodePoly[i], [d, i]);
      }
      return [...best.values()].sort((a, b) => a[0] - b[0]).slice(0, 40);
    }

    function dijkstra(src, targets, limit) {
      const dmap = new Map([[src, 0]]), prev = new Map(), found = new Map();
      const tset = new Set(targets);
      const h = new Heap(); h.push(0, src);
      while (h.size) {
        const [d, u] = h.pop();
        if (d > dmap.get(u)) continue;
        if (tset.has(u)) { found.set(u, d); if (found.size === tset.size) break; }
        if (d > limit) break;
        const a = adj[u];
        for (let k = 0; k < a.length; k += 2) {
          const v = a[k], nd = d + a[k + 1];
          const old = dmap.get(v);
          if (old === undefined || nd < old) { dmap.set(v, nd); prev.set(v, u); h.push(nd, v); }
        }
      }
      return { found, prev };
    }
    const pathNodes = (prev, s, t) => { const out = [t]; while (out[out.length - 1] !== s) out.push(prev.get(out[out.length - 1])); return out.reverse(); };

    /** Viterbi: chọn điểm gắn ga sao cho cả chuỗi đi liền trên một đường tim tuyến. */
    function viterbiBlock(stas, cands) {
      let score = new Map(cands[0].map(([d, i]) => [i, d * 2]));
      const backs = [], paths = new Map();
      let k = 1;
      for (; k < stas.length; k++) {
        const sc = new Map(), bk = new Map();
        const e = Math.hypot(labels[stas[k - 1]][0] - labels[stas[k]][0], labels[stas[k - 1]][1] - labels[stas[k]][1]);
        const tgt = cands[k].map(c => c[1]);
        for (const [u, su] of score) {
          const { found, prev } = dijkstra(u, tgt, 3 * e + 2000);
          for (const [d, v] of cands[k]) {
            if (!found.has(v)) continue;
            const s = su + found.get(v) + d * 2;
            if (!sc.has(v) || s < sc.get(v)) { sc.set(v, s); bk.set(v, u); paths.set(k + ':' + u + ':' + v, pathNodes(prev, u, v)); }
          }
        }
        if (!sc.size) break;
        backs.push(bk); score = sc;
      }
      let v = [...score.entries()].sort((a, b) => a[1] - b[1])[0][0];
      const chain = [v];
      for (let j = backs.length - 1; j >= 0; j--) { v = backs[j].get(v); chain.push(v); }
      chain.reverse();
      const pts = [];
      for (let j = 1; j < chain.length; j++) {
        const seg = paths.get(j + ':' + chain[j - 1] + ':' + chain[j]).map(i => [xs[i], ys[i]]);
        for (let q = pts.length ? 1 : 0; q < seg.length; q++) pts.push(seg[q]);
      }
      return { chain, pts, n: chain.length };
    }

    function route(stas) {
      const cands = stas.map(n => candidates(labels[n]));
      const snapped = [], segs = [], gaps = [], used = [];
      let k = 0;
      while (k < stas.length) {
        if (!cands[k].length) { warnings.push(`Ga ${stas[k]}: không có tim tuyến trong ${SNAP_R} m, bỏ qua.`); k++; continue; }
        const r = viterbiBlock(stas.slice(k), cands.slice(k));
        r.chain.forEach((i, j) => { snapped.push([xs[i], ys[i]]); used.push(stas[k + j]); });
        if (r.pts.length > 1) segs.push(removeJogs(r.pts));   // bỏ bậc nhảy ngang giữa các bản tim tuyến
        k += r.n;
        if (k < stas.length && cands[k].length) {
          warnings.push(`Giữa ga ${stas[k - 1]} và ${stas[k]} không có tim tuyến liền: vẽ nét đứt.`);
          gaps.push(snapped.length - 1);
        }
      }
      const gapLines = gaps.filter(i => i + 1 < snapped.length).map(i => [snapped[i], snapped[i + 1]]);
      return { stas: used, snapped, segs, gapLines };
    }

    // ---- 3.5 Từng tuyến ----
    const features = [], summary = [];
    const allCodes = Object.keys(labels);
    const claimed = new Set();
    lineDefs.forEach((ln, li) => {
      report('Dò hướng ' + ln.name, 0.35 + 0.6 * li / lineDefs.length);
      const seen = new Set();
      let mainOrder = null;
      let lineKm = 0, nSta = 0;
      ln.branches.forEach((br, bi) => {
        const re = new RegExp(br.re, 'i');
        let codes = allCodes.filter(c => re.test(c) && candidates(labels[c]).length);
        allCodes.filter(c => re.test(c) && !candidates(labels[c]).length)
          .forEach(c => warnings.push(`Ga ${c}: không có tim tuyến trong ${SNAP_R} m, bỏ qua.`));
        if (codes.length < 2) return;
        codes.forEach(c => claimed.add(c));
        let ord = orderStations(codes, labels);
        if (br.join && mainOrder) {
          // nối nhánh vào ga gần nhất của nhánh chính, ở đầu gần hơn
          const near = (p) => mainOrder.reduce((b, c) => {
            const d = Math.hypot(labels[c][0] - p[0], labels[c][1] - p[1]); return d < b[0] ? [d, c] : b;
          }, [Infinity, null]);
          const a = near(labels[ord[0]]), z = near(labels[ord[ord.length - 1]]);
          if (z[0] < a[0]) { ord.reverse(); ord.unshift(z[1]); } else ord.unshift(a[1]);
        }
        if (bi === 0) mainOrder = ord;
        const r = route(ord);
        const km = r.segs.reduce((s, p) => s + pathLength(p), 0) / 1000;
        lineKm += km;
        features.push({
          type: 'Feature',
          properties: { kind: 'line', line: ln.id, name: ln.name, color: ln.color, branch: bi, length_km: Math.round(km * 100) / 100 },
          geometry: { type: 'MultiLineString', coordinates: r.segs.map(s => simplify(s, 1.0).map(proj)) }
        });
        if (r.gapLines.length) features.push({
          type: 'Feature', properties: { kind: 'gap', line: ln.id, color: ln.color },
          geometry: { type: 'MultiLineString', coordinates: r.gapLines.map(s => s.map(proj)) }
        });
        r.stas.forEach((code, j) => {
          if (seen.has(code)) return;
          seen.add(code); nSta++;
          const p = r.snapped[j];
          features.push({
            type: 'Feature',
            properties: { kind: 'station', line: ln.id, code, x_vn2000: Math.round(p[0] * 100) / 100, y_vn2000: Math.round(p[1] * 100) / 100 },
            geometry: { type: 'Point', coordinates: proj(p) }
          });
        });
      });
      summary.push({ id: ln.id, name: ln.name, km: Math.round(lineKm * 10) / 10, stations: nSta });
      if (!nSta) warnings.push(`${ln.name}: không tìm thấy ga nào.`);
    });
    allCodes.filter(c => !claimed.has(c) && candidates(labels[c]).length)
      .forEach(c => warnings.push(`Nhãn ${c} không thuộc tuyến nào trong cấu hình, bỏ qua.`));

      return { features, summary };
    }
    const routeKey = JSON.stringify([[...alignLayers].sort(), opts.lon0 || 105.0, lineDefs.map(l => [l.id, l.color, l.branches])]);
    let features, summary;
    if (routeCache && routeCache.parsed === parsed && routeCache.key === routeKey) {
      report('Dùng lại hướng tuyến đã dò', 0.6);
      features = JSON.parse(routeCache.features); summary = JSON.parse(routeCache.summary);
      warnings.push(...routeCache.warnings);
    } else {
      ({ features, summary } = routeLines());
      routeCache = { parsed, key: routeKey, features: JSON.stringify(features), summary: JSON.stringify(summary), warnings: warnings.slice() };
    }

    // ---- 3.6 Hình vẽ mặt bằng ga ----
    const planCount = extractStationPlans(parsed, opts.stationLayers || DEFAULT_STATION_LAYERS, features, proj, warnings);
    summary.forEach(s => { s.plans = planCount[s.id] || 0; });

    // ---- 3.7 Hình vẽ mặt bằng depot ----
    const depotLayers = opts.depotLayers || DEFAULT_DEPOT_LAYERS;
    const depotPlanCount = depotLayers.length ? extractDepotPlans(parsed, depotLayers, features, proj, warnings) : 0;

    report('Hoàn tất', 1);
    return {
      type: 'FeatureCollection',
      metadata: {
        lines: lineDefs.map(l => ({ id: l.id, name: l.name, color: l.color })),
        source: opts.sourceName || '', lon0: opts.lon0 || 105.0, alignLayers: [...alignLayers],
        stationLayers: opts.stationLayers || DEFAULT_STATION_LAYERS, depotLayers, depotPlans: depotPlanCount,
        convertedAt: new Date().toISOString(), summary, warnings: [...new Set(warnings)]
      },
      features
    };
  }

  // ======================================================================
  // 4. LỚP BẢN ĐỒ PHỤ
  // ======================================================================

  /**
   * Chuyển các layer được chọn thành GeoJSON.
   * @param opts {layers: [tên layer], lon0, includeText, includeBlocks}
   */
  function convertOverlay(parsed, opts) {
    const want = new Set(opts.layers || []);
    const proj = makeProjector({ lon0: opts.lon0 || 105.0 });
    const features = []; let outside = 0;
    // Bung khối: nội dung khối trên các layer đã chọn cũng được lấy
    forEachGeometry(parsed, (g) => {
      if ((g.type === 'TEXT' || g.type === 'MTEXT') && opts.includeText === false) return;
      if (g.type === 'INSERT' && !opts.includeBlocks) return;   // khối không bung được (rỗng): chỉ là một điểm
      if (!g.pts.every(p => looksLikeVn2000(p[0], p[1]))) { outside++; return; }
      const props = { layer: g.layer, type: g.type };
      if (g.block) props.block = g.block;
      if (g.kind === 'point') {
        if (!g.text && g.type !== 'POINT' && g.type !== 'INSERT') return;
        if (g.text) props.text = g.text;
        features.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: proj(g.pts[0]) } });
      } else {
        const pts = simplify(g.pts, 0.1).map(proj);
        if (g.kind === 'ring' && pts.length >= 4) {
          features.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [pts] } });
        } else {
          features.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: pts } });
        }
      }
    }, { step: 2, layerFilter: (l) => want.has(l) });
    return {
      type: 'FeatureCollection', features,
      metadata: { skippedOutside: outside, layers: [...want] }
    };
  }

  /**
   * Chuẩn hoá GeoJSON người dùng tải lên: nếu toạ độ là VN-2000 thì đổi sang WGS84.
   */
  function normalizeGeojson(gj, opts) {
    if (gj.type === 'Feature') gj = { type: 'FeatureCollection', features: [gj] };
    if (gj.type !== 'FeatureCollection' || !Array.isArray(gj.features)) throw new Error('File không phải GeoJSON hợp lệ.');
    let sample = null;
    const walk = (c, fn) => (typeof c[0] === 'number' ? fn(c) : c.map(x => walk(x, fn)));
    for (const f of gj.features) { if (f.geometry) { walk(f.geometry.coordinates, c => { sample = sample || c; return c; }); if (sample) break; } }
    if (sample && looksLikeVn2000(sample[0], sample[1])) {
      const proj = makeProjector({ lon0: (opts && opts.lon0) || 105.0 });
      for (const f of gj.features) if (f.geometry) f.geometry.coordinates = walk(f.geometry.coordinates, c => proj(c));
      gj.metadata = Object.assign({}, gj.metadata, { convertedFromVn2000: true });
    }
    return gj;
  }

  /** Đọc KML (Point / LineString / Polygon) thành GeoJSON. Cần DOMParser (trình duyệt). */
  function kmlToGeojson(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const coords = (el) => el.textContent.trim().split(/\s+/).map(t => t.split(',').slice(0, 2).map(Number)).filter(c => c.length === 2 && !isNaN(c[0]));
    const features = [];
    for (const pm of doc.getElementsByTagName('Placemark')) {
      const name = (pm.getElementsByTagName('name')[0] || {}).textContent || '';
      const props = name ? { text: name.trim() } : {};
      for (const p of pm.getElementsByTagName('Point')) {
        const c = coords(p.getElementsByTagName('coordinates')[0]);
        if (c.length) features.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: c[0] } });
      }
      for (const l of pm.getElementsByTagName('LineString')) {
        features.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords(l.getElementsByTagName('coordinates')[0]) } });
      }
      for (const pg of pm.getElementsByTagName('Polygon')) {
        const rings = [...pg.getElementsByTagName('coordinates')].map(coords);
        features.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: rings } });
      }
    }
    return { type: 'FeatureCollection', features };
  }

  /** DXF từ AutoCAD 2007 trở lên là UTF-8; bản cũ hơn dùng bảng mã $DWGCODEPAGE (vd ANSI_1258). */
  function decodeDxfBuffer(buffer) {
    const head = new TextDecoder('latin1').decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 4000)));
    const ver = (head.match(/\$ACADVER\s*\r?\n\s*1\s*\r?\n(AC\d+)/) || [])[1] || 'AC1032';
    const cp = (head.match(/\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*ANSI_(\d+)/) || [])[1];
    let enc = 'utf-8';
    if (ver < 'AC1021' && cp) enc = 'windows-' + cp;
    try { return new TextDecoder(enc).decode(buffer); } catch (e) { return new TextDecoder('utf-8').decode(buffer); }
  }

  const api = {
    decodeDxfBuffer, parseDxf, summarizeLayers, convertMain, convertOverlay, normalizeGeojson, kmlToGeojson,
    orderStations, cmpCode, forEachGeometry, removeJogs, layersNear, DEFAULT_LINES, DEFAULT_ALIGN_LAYERS, DEFAULT_STATION_LAYERS, DEFAULT_DEPOT_LAYERS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DxfConvert = api;
})(typeof self !== 'undefined' ? self : this);
