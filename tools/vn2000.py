"""VN-2000 (Hanoi local TM3: central meridian 105°00', k0=0.9999) -> WGS84 lat/lon."""
import math

A = 6378137.0
F = 1 / 298.257223563
E2 = F * (2 - F)
K0 = 0.9999
LON0 = math.radians(105.0)
FE = 500000.0
# VN-2000 -> WGS84 Helmert (Decision 05/2007/QĐ-BTNMT): dx,dy,dz (m), rx,ry,rz (arc-sec), ds (ppm)
TOWGS84 = (-191.90441429, -39.30318279, -111.45032835, -0.00928836, 0.01975479, -0.00427372, 0.252906278)

def _tm_inverse(x, y):
    """Transverse Mercator inverse on the WGS84 ellipsoid (Snyder)."""
    e2 = E2; ep2 = e2 / (1 - e2)
    M = y / K0
    mu = M / (A * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256))
    e1 = (1 - math.sqrt(1 - e2)) / (1 + math.sqrt(1 - e2))
    phi1 = (mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * math.sin(2 * mu)
            + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * math.sin(4 * mu)
            + (151 * e1 ** 3 / 96) * math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * math.sin(8 * mu))
    C1 = ep2 * math.cos(phi1) ** 2
    T1 = math.tan(phi1) ** 2
    N1 = A / math.sqrt(1 - e2 * math.sin(phi1) ** 2)
    R1 = A * (1 - e2) / (1 - e2 * math.sin(phi1) ** 2) ** 1.5
    D = (x - FE) / (N1 * K0)
    lat = phi1 - (N1 * math.tan(phi1) / R1) * (D ** 2 / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4 / 24
                                               + (61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6 / 720)
    lon = LON0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5 / 120) / math.cos(phi1)
    return lat, lon

def _geo_to_ecef(lat, lon, h=0.0):
    N = A / math.sqrt(1 - E2 * math.sin(lat) ** 2)
    return ((N + h) * math.cos(lat) * math.cos(lon), (N + h) * math.cos(lat) * math.sin(lon), (N * (1 - E2) + h) * math.sin(lat))

def _ecef_to_geo(X, Y, Z):
    lon = math.atan2(Y, X)
    p = math.hypot(X, Y)
    lat = math.atan2(Z, p * (1 - E2))
    for _ in range(6):
        N = A / math.sqrt(1 - E2 * math.sin(lat) ** 2)
        lat = math.atan2(Z + E2 * N * math.sin(lat), p)
    return lat, lon

def vn2000_to_wgs84(x, y):
    """x = Easting, y = Northing (VN-2000). Returns (lat, lon) in degrees WGS84."""
    lat, lon = _tm_inverse(x, y)
    X, Y, Z = _geo_to_ecef(lat, lon)
    dx, dy, dz, rx, ry, rz, ds = TOWGS84
    s = 1 + ds * 1e-6
    rx, ry, rz = (math.radians(v / 3600) for v in (rx, ry, rz))
    # Position-vector convention (EPSG 9606)
    X2 = dx + s * (X - rz * Y + ry * Z)
    Y2 = dy + s * (rz * X + Y - rx * Z)
    Z2 = dz + s * (-ry * X + rx * Y + Z)
    lat, lon = _ecef_to_geo(X2, Y2, Z2)
    return math.degrees(lat), math.degrees(lon)

if __name__ == '__main__':
    # Cầu Nhật Tân label in drawing
    print(vn2000_to_wgs84(585235, 2333661))
