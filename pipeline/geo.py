"""Small distance and polygon helpers."""
import math

M_LAT = 111_320.0


def metres(a, b):
    """a, b: (lat, lng)"""
    k = math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot((a[0] - b[0]) * M_LAT, (a[1] - b[1]) * M_LAT * k)


def area_km2(ring):
    k = math.cos(math.radians(ring[0][1]))
    s = sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(ring, ring[1:]))
    return abs(s) / 2 * (M_LAT / 1000) ** 2 * k


def inside(lat, lng, ring):
    hit = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > lat) != (y2 > lat) and lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


def thin(ring, tolerance=0.00006):
    """Drop points that barely change the outline (Douglas-Peucker), to keep the map file small."""
    def walk(p):
        if len(p) < 3:
            return p
        (x1, y1), (x2, y2) = p[0], p[-1]
        d = math.hypot(x2 - x1, y2 - y1)
        best, at = 0, 0
        for i in range(1, len(p) - 1):
            x, y = p[i]
            e = abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / d if d else math.hypot(x - x1, y - y1)
            if e > best:
                best, at = e, i
        return walk(p[:at + 1])[:-1] + walk(p[at:]) if best > tolerance else [p[0], p[-1]]
    m = len(ring) // 2
    out = walk(ring[:m + 1])[:-1] + walk(ring[m:])
    return out if len(out) >= 4 else ring
