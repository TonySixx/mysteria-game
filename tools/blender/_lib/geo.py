"""Pure-Python 2D/3D point helpers (no bpy): outlines, curves and profiles for the mesh builders.

All functions return lists of tuples and are deterministic. 2D outlines are counter-clockwise
when seen from +Z (from above in Blender), which is what `mesh.extrude_polygon` expects.
"""

from __future__ import annotations

import math
from typing import Iterable, Sequence

Point2 = tuple[float, float]
Point3 = tuple[float, float, float]


def circle_points(radius: float, segments: int, start_deg: float = 90.0, center: Point2 = (0.0, 0.0)) -> list[Point2]:
    """Regular polygon, first vertex at `start_deg` (90 = pointing to Blender +Y = away from the player)."""
    cx, cy = center
    return [
        (cx + radius * math.cos(math.radians(start_deg) + 2 * math.pi * i / segments),
         cy + radius * math.sin(math.radians(start_deg) + 2 * math.pi * i / segments))
        for i in range(segments)
    ]


def arc_points(radius: float, start_deg: float, end_deg: float, segments: int, center: Point2 = (0.0, 0.0)) -> list[Point2]:
    """Arc including both end points (segments + 1 points)."""
    cx, cy = center
    return [
        (cx + radius * math.cos(math.radians(start_deg + (end_deg - start_deg) * i / segments)),
         cy + radius * math.sin(math.radians(start_deg + (end_deg - start_deg) * i / segments)))
        for i in range(segments + 1)
    ]


def star_points(points: int, outer: float, inner: float, start_deg: float = 90.0) -> list[Point2]:
    """Star outline with `points` tips (2 * points vertices)."""
    out = []
    for i in range(points * 2):
        r = outer if i % 2 == 0 else inner
        a = math.radians(start_deg) + math.pi * i / points
        out.append((r * math.cos(a), r * math.sin(a)))
    return out


def rounded_rect_points(width: float, depth: float, radius: float, corner_segments: int = 4) -> list[Point2]:
    """Rectangle centred on the origin with rounded corners (card shape: 1.5 x 2.1, r 0.09)."""
    hw, hd = width / 2.0, depth / 2.0
    r = max(0.0, min(radius, hw, hd))
    if r == 0.0 or corner_segments < 1:
        return [(hw, -hd), (hw, hd), (-hw, hd), (-hw, -hd)]
    corners = [((hw - r, -hd + r), -90.0), ((hw - r, hd - r), 0.0), ((-hw + r, hd - r), 90.0), ((-hw + r, -hd + r), 180.0)]
    out: list[Point2] = []
    for (cx, cy), start in corners:
        out.extend(arc_points(r, start, start + 90.0, corner_segments, (cx, cy)))
    return out


def bezier2d(p0: Point2, p1: Point2, p2: Point2, p3: Point2, steps: int) -> list[Point2]:
    """Cubic Bezier sampled into `steps + 1` points."""
    out = []
    for i in range(steps + 1):
        t = i / steps
        a, b, c, d = (1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t ** 3
        out.append((a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]))
    return out


def bezier_path(segments: Sequence[Sequence[Point2]], steps: int = 12) -> list[Point2]:
    """Chain of cubic segments [(p0, p1, p2, p3), (p3, p4, p5, p6), ...] without duplicate joints."""
    out: list[Point2] = []
    for k, seg in enumerate(segments):
        pts = bezier2d(*seg, steps)
        out.extend(pts if k == 0 else pts[1:])
    return out


def spiral_points(r_start: float, r_end: float, turns: float, steps: int, start_deg: float = 0.0, center: Point2 = (0.0, 0.0)) -> list[Point2]:
    """Archimedean spiral - the classic scroll/filigree curl."""
    cx, cy = center
    out = []
    for i in range(steps + 1):
        t = i / steps
        a = math.radians(start_deg) + 2 * math.pi * turns * t
        r = r_start + (r_end - r_start) * t
        out.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return out


def polyline_length(points: Sequence[Point2]) -> float:
    return sum(math.dist(points[i], points[i + 1]) for i in range(len(points) - 1))


def resample(points: Sequence[Point2], count: int) -> list[Point2]:
    """Evenly spaced points along an open polyline (keeps both ends)."""
    if count < 2 or len(points) < 2:
        return list(points)
    total = polyline_length(points)
    out = [tuple(points[0])]
    seg, acc = 0, 0.0
    for i in range(1, count - 1):
        target = total * i / (count - 1)
        while seg < len(points) - 2 and acc + math.dist(points[seg], points[seg + 1]) < target:
            acc += math.dist(points[seg], points[seg + 1])
            seg += 1
        seg_len = math.dist(points[seg], points[seg + 1]) or 1e-12
        t = (target - acc) / seg_len
        out.append((points[seg][0] + (points[seg + 1][0] - points[seg][0]) * t, points[seg][1] + (points[seg + 1][1] - points[seg][1]) * t))
    out.append(tuple(points[-1]))
    return out  # type: ignore[return-value]


def stroke_outline(points: Sequence[Point2], width_start: float, width_end: float | None = None, round_cap_segments: int = 0) -> list[Point2]:
    """Turns an open polyline into a closed CCW outline of a tapered stroke (filigree, runes).

    Width tapers linearly from `width_start` to `width_end`; ends are flat (or round with
    `round_cap_segments` > 0 at the start).
    """
    if width_end is None:
        width_end = width_start
    n = len(points)
    if n < 2:
        raise ValueError("stroke needs at least 2 points")
    left, right = [], []
    for i, (x, y) in enumerate(points):
        if i == 0:
            dx, dy = points[1][0] - x, points[1][1] - y
        elif i == n - 1:
            dx, dy = x - points[i - 1][0], y - points[i - 1][1]
        else:
            dx, dy = points[i + 1][0] - points[i - 1][0], points[i + 1][1] - points[i - 1][1]
        length = math.hypot(dx, dy) or 1e-12
        nx, ny = -dy / length, dx / length
        w = (width_start + (width_end - width_start) * i / (n - 1)) / 2.0
        left.append((x + nx * w, y + ny * w))
        right.append((x - nx * w, y - ny * w))
    outline = right + list(reversed(left))
    if round_cap_segments > 0:
        x0, y0 = points[0]
        dx, dy = points[1][0] - x0, points[1][1] - y0
        base = math.degrees(math.atan2(dy, dx))
        cap = arc_points(width_start / 2.0, base + 90.0, base + 270.0, round_cap_segments + 1, (x0, y0))[1:-1]
        outline = outline + cap
    if signed_area(outline) < 0:
        outline.reverse()
    return outline


def signed_area(points: Sequence[Point2]) -> float:
    """> 0 for counter-clockwise outlines."""
    return 0.5 * sum(points[i][0] * points[(i + 1) % len(points)][1] - points[(i + 1) % len(points)][0] * points[i][1] for i in range(len(points)))


def ensure_ccw(points: Sequence[Point2]) -> list[Point2]:
    pts = list(points)
    return pts if signed_area(pts) >= 0 else list(reversed(pts))


def transform2d(points: Iterable[Point2], offset: Point2 = (0.0, 0.0), rotate_deg: float = 0.0, scale: float | Point2 = 1.0) -> list[Point2]:
    sx, sy = (scale, scale) if isinstance(scale, (int, float)) else scale
    c, s = math.cos(math.radians(rotate_deg)), math.sin(math.radians(rotate_deg))
    return [(offset[0] + (x * sx) * c - (y * sy) * s, offset[1] + (x * sx) * s + (y * sy) * c) for x, y in points]


def mirror_x(points: Sequence[Point2]) -> list[Point2]:
    return [(-x, y) for x, y in reversed(points)]


def profile_round_bevel(width: float, height: float, radius: float, segments: int = 3) -> list[Point2]:
    """Moulding profile (r, z) for `mesh.lathe`/`mesh.sweep`: a flat-topped band with rounded
    outer corners. Starts at the inner bottom, ends at the inner top."""
    r = min(radius, width / 2, height / 2)
    pts: list[Point2] = [(0.0, 0.0), (width - r, 0.0)]
    pts += arc_points(r, -90.0, 0.0, segments, (width - r, r))[1:]
    pts += arc_points(r, 0.0, 90.0, segments, (width - r, height - r))
    pts.append((0.0, height))
    return pts
