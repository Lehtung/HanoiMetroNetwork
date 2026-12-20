/*
 * Web Worker: đọc và chuyển đổi DXF ở luồng riêng để trang không bị treo.
 * Lệnh nhận: {cmd:'parse', buffer, name} | {cmd:'main', opts} | {cmd:'overlay', opts} | {cmd:'near', opts}
 */
importScripts('vn2000.js', 'dxf-convert.js');

let parsed = null;

self.onmessage = (ev) => {
  const m = ev.data;
  const progress = (msg, frac) => self.postMessage({ type: 'progress', msg, frac });
  try {
    if (m.cmd === 'parse') {
      progress('Đang đọc file', 0);
      parsed = DxfConvert.parseDxf(DxfConvert.decodeDxfBuffer(m.buffer), (f) => progress('Đang đọc file', f));
      self.postMessage({ type: 'parsed', layers: DxfConvert.summarizeLayers(parsed) });
    } else if (m.cmd === 'main') {
      const out = DxfConvert.convertMain(parsed, Object.assign({}, m.opts, { progress }));
      self.postMessage({ type: 'result', data: out });
    } else if (m.cmd === 'near') {
      // Các layer có nét vẽ quanh các ga (gợi ý layer hình vẽ mặt bằng ga)
      self.postMessage({ type: 'result', rows: DxfConvert.layersNear(parsed, m.opts.points, m.opts.radius, m.opts.maxExtent) });
    } else if (m.cmd === 'overlay') {
      self.postMessage({ type: 'result', data: DxfConvert.convertOverlay(parsed, m.opts) });
    }
  } catch (err) {
    self.postMessage({ type: 'error', error: String(err.message || err) });
  }
};
