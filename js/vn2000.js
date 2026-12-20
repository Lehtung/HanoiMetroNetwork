/*
 * VN-2000 (Transverse Mercator, múi 3°) -> WGS84 lat/lon.
 * Mặc định: kinh tuyến trục Hà Nội 105°00', k0 = 0.9999, false easting 500 000 m.
 * Dùng được trong trình duyệt, Web Worker và Node (để kiểm thử).
 */
(function (root) {
  'use strict';

  const A = 6378137.0;
  const F = 1 / 298.257223563;
  const E2 = F * (2 - F);
  // 7 tham số VN-2000 -> WGS84 (Quyết định 05/2007/QĐ-BTNMT): dx, dy, dz (m), rx, ry, rz (giây), ds (ppm)
  const TOWGS84 = [-191.90441429, -39.30318279, -111.45032835, -0.00928836, 0.01975479, -0.00427372, 0.252906278];

  /** Nghịch đảo phép chiếu TM trên ellipsoid WGS84 (công thức Snyder). Trả về radian. */
  function tmInverse(x, y, lon0Deg, k0, fe) {
    const ep2 = E2 / (1 - E2);
    const M = y / k0;
    const mu = M / (A * (1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256));
    const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
    const phi1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu)
      + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
      + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
    const C1 = ep2 * Math.cos(phi1) ** 2;
    const T1 = Math.tan(phi1) ** 2;
    const N1 = A / Math.sqrt(1 - E2 * Math.sin(phi1) ** 2);
    const R1 = A * (1 - E2) / (1 - E2 * Math.sin(phi1) ** 2) ** 1.5;
    const D = (x - fe) / (N1 * k0);
    const lat = phi1 - (N1 * Math.tan(phi1) / R1) * (D * D / 2
      - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24
      + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
    const lon = lon0Deg * Math.PI / 180 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6
      + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(phi1);
    return [lat, lon];
  }

  function geoToEcef(lat, lon) {
    const N = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
    return [N * Math.cos(lat) * Math.cos(lon), N * Math.cos(lat) * Math.sin(lon), N * (1 - E2) * Math.sin(lat)];
  }

  function ecefToGeo(X, Y, Z) {
    const lon = Math.atan2(Y, X);
    const p = Math.hypot(X, Y);
    let lat = Math.atan2(Z, p * (1 - E2));
    for (let i = 0; i < 6; i++) {
      const N = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
      lat = Math.atan2(Z + E2 * N * Math.sin(lat), p);
    }
    return [lat, lon];
  }

  /**
   * Đổi toạ độ VN-2000 sang WGS84.
   * @param {number} x  Hoành độ (Easting, ~5xx xxx m) — trong AutoCAD là trục X
   * @param {number} y  Tung độ (Northing, ~2 3xx xxx m) — trong AutoCAD là trục Y
   * @param {object} [opt] {lon0: kinh tuyến trục (độ), k0, fe}
   * @returns {[number, number]} [lat, lon] độ
   */
  function vn2000ToWgs84(x, y, opt) {
    const o = Object.assign({ lon0: 105.0, k0: 0.9999, fe: 500000 }, opt || {});
    const [lat0, lon0] = tmInverse(x, y, o.lon0, o.k0, o.fe);
    const [X, Y, Z] = geoToEcef(lat0, lon0);
    const [dx, dy, dz, rxs, rys, rzs, ds] = TOWGS84;
    const s = 1 + ds * 1e-6;
    const rx = rxs / 3600 * Math.PI / 180, ry = rys / 3600 * Math.PI / 180, rz = rzs / 3600 * Math.PI / 180;
    // Quy ước position-vector (EPSG 9606)
    const X2 = dx + s * (X - rz * Y + ry * Z);
    const Y2 = dy + s * (rz * X + Y - rx * Z);
    const Z2 = dz + s * (-ry * X + rx * Y + Z);
    const [lat, lon] = ecefToGeo(X2, Y2, Z2);
    return [lat * 180 / Math.PI, lon * 180 / Math.PI];
  }

  /**
   * Đổi WGS84 sang VN-2000 (ngược của vn2000ToWgs84), giải lặp Newton trên phép đổi xuôi.
   * Sai số sau 4–5 vòng lặp dưới 1 mm.
   * @param {number} lat  Vĩ độ WGS84 (độ)
   * @param {number} lon  Kinh độ WGS84 (độ)
   * @param {object} [opt] như vn2000ToWgs84
   * @returns {[number, number]} [x, y] = [Easting (AutoCAD X), Northing (AutoCAD Y)] mét
   */
  function wgs84ToVn2000(lat, lon, opt) {
    const o = Object.assign({ lon0: 105.0, k0: 0.9999, fe: 500000 }, opt || {});
    const DEG = 111320;   // mét / độ (xấp xỉ, chỉ dùng cho điểm xuất phát)
    let x = o.fe + (lon - o.lon0) * DEG * Math.cos(lat * Math.PI / 180), y = lat * 110574;
    const h = 1;          // bước sai phân 1 m để tính ma trận Jacobi
    for (let i = 0; i < 8; i++) {
      const [la, lo] = vn2000ToWgs84(x, y, o);
      const dLa = lat - la, dLo = lon - lo;
      if (Math.abs(dLa) < 1e-10 && Math.abs(dLo) < 1e-10) break;
      const [la1, lo1] = vn2000ToWgs84(x + h, y, o), [la2, lo2] = vn2000ToWgs84(x, y + h, o);
      const a = (la1 - la) / h, b = (la2 - la) / h, c = (lo1 - lo) / h, d = (lo2 - lo) / h;
      const det = a * d - b * c;
      x += (d * dLa - b * dLo) / det;
      y += (a * dLo - c * dLa) / det;
    }
    return [x, y];
  }

  const api = { vn2000ToWgs84, wgs84ToVn2000 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VN2000 = api;
})(typeof self !== 'undefined' ? self : this);
