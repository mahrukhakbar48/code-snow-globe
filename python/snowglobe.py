"""
snowglobe.py - an animated glass snow globe drawn entirely with code characters.

Every "pixel" of the picture is a character taken from this very file, so the
scene is literally painted with the program that paints it.

    python snowglobe.py                 -> renders snowglobe.mp4 (needs ffmpeg)
    python snowglobe.py --live          -> opens a live window (tkinter)
    python snowglobe.py --still 3.0     -> saves one frame at t=3.0s as PNG
"""
import argparse
import math
import os
import re
import shutil
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# ----------------------------------------------------------------- settings
SIZE = 1080            # output is SIZE x SIZE pixels
CELL_W, CELL_H = 6, 10 # one character cell in pixels
FONT_SIZE = 10
FPS = 30
COLS, ROWS = SIZE // CELL_W, SIZE // CELL_H

# globe geometry (normalised 0..1 screen coords, y grows downward)
CX, CY, RAD = 0.5, 0.42, 0.335
STAND_TOP = 0.70
PLAQUE_TEXT = "<snow_globe/>"


# ----------------------------------------------------------------- helpers
def ss(a, b, x):
    """smoothstep from a to b (works for a > b too)."""
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def over(dst, color, alpha):
    """alpha-composite a colour (or colour field) over dst."""
    a = np.clip(alpha, 0.0, 1.0)[..., None]
    return dst * (1.0 - a) + np.asarray(color, dtype=np.float32) * a


def mix(c1, c2, t):
    t = np.asarray(t)[..., None]
    return np.asarray(c1, np.float32) * (1 - t) + np.asarray(c2, np.float32) * t


def tri(u, v, x, top, bot, halfw, soft=0.004):
    """isoceles triangle, apex at (x, top), base at y=bot."""
    k = np.clip((v - top) / (bot - top), 0, 1)
    edge = halfw * k - np.abs(u - x)
    return ss(-soft, soft, edge) * ss(top - soft, top + soft, v) * ss(bot + soft, bot - soft, v)


def box(u, v, x0, x1, y0, y1, soft=0.003):
    return (ss(x0 - soft, x0 + soft, u) * ss(x1 + soft, x1 - soft, u) *
            ss(y0 - soft, y0 + soft, v) * ss(y1 + soft, y1 - soft, v))


def para_coords(u, v, origin, e1, e2):
    """coordinates (p, q) of (u, v) in the frame origin + p*e1 + q*e2."""
    det = e1[0] * e2[1] - e1[1] * e2[0]
    du, dv = u - origin[0], v - origin[1]
    p = (du * e2[1] - dv * e2[0]) / det
    q = (e1[0] * dv - e1[1] * du) / det
    return p, q


def para(u, v, origin, e1, e2, p0=0, p1=1, q0=0, q1=1, soft=0.04):
    p, q = para_coords(u, v, origin, e1, e2)
    return ss(p0 - soft, p0 + soft, p) * ss(p1 + soft, p1 - soft, p) * \
        ss(q0 - soft, q0 + soft, q) * ss(q1 + soft, q1 - soft, q)


def glow(u, v, x, y, r):
    return np.exp(-((u - x) ** 2 + (v - y) ** 2) / (r * r))


# ----------------------------------------------------------------- scenery
def background(u, v):
    """night village behind the globe: sky, blurred pines, houses, snow."""
    col = mix((0.01, 0.03, 0.09), (0.06, 0.17, 0.34), ss(0.0, 0.62, v))
    col = col + np.array([0.04, 0.10, 0.18]) * np.exp(-((v - 0.60) / 0.10) ** 2)[..., None]

    rng = np.random.default_rng(7)
    # far pine forest, two depth layers
    for layer, (n, shade, alpha) in enumerate([(22, (0.10, 0.22, 0.34), 0.7),
                                              (12, (0.06, 0.15, 0.25), 0.9)]):
        for _ in range(n):
            x = rng.uniform(-0.05, 1.05)
            h = rng.uniform(0.14, 0.26) * (1.3 if layer else 1.0)
            base = rng.uniform(0.66, 0.73) + 0.03 * layer
            a = tri(u, v, x, base - h, base, h * 0.30, 0.010 if layer else 0.015) * alpha
            col = over(col, shade, a)
            # snow resting on the branches
            snow = a * ss(0.4, 0.9, np.sin((v - base) * 90) ) * 0.25
            col = over(col, (0.55, 0.68, 0.85), snow * 1.8)

    # cottages on the left and right edges
    houses = [(-0.02, 0.15, 0.50, 0.68, 0.40), (0.83, 1.02, 0.48, 0.68, 0.38),
              (0.74, 0.86, 0.56, 0.70, 0.49)]
    for x0, x1, y0, y1, apex in houses:
        xm, hw = (x0 + x1) / 2, (x1 - x0) / 2 + 0.02
        col = over(col, (0.06, 0.08, 0.14), box(u, v, x0, x1, y0, y1, 0.006) * 0.9)
        col = over(col, (0.42, 0.50, 0.66), tri(u, v, xm, apex, y0 + 0.01, hw, 0.008) * 0.8)
        for wx in np.linspace(x0 + 0.03, x1 - 0.03, 3):
            for wy in (y0 + 0.04, y0 + 0.10):
                col = col + np.array([0.9, 0.5, 0.15]) * (0.35 * glow(u, v, wx, wy, 0.035))[..., None]
                col = over(col, (1.0, 0.70, 0.30), box(u, v, wx - 0.012, wx + 0.012,
                                                        wy - 0.015, wy + 0.015, 0.006) * 0.9)

    # snowy ground
    ground = mix((0.28, 0.36, 0.52), (0.10, 0.15, 0.27), ss(0.74, 1.0, v))
    col = over(col, ground, ss(0.705, 0.735, v + 0.01 * np.sin(u * 20)))

    # bokeh lights
    for _ in range(14):
        x, y, r = rng.uniform(0, 1), rng.uniform(0.05, 0.6), rng.uniform(0.015, 0.04)
        tint = (0.5, 0.7, 1.0) if rng.random() < 0.6 else (1.0, 0.7, 0.4)
        col = col + np.array(tint) * (0.12 * ss(r, r * 0.7, np.hypot(u - x, v - y)))[..., None]
    return col


def mound_top(u):
    return 0.665 - 0.022 * np.clip(1 - ((u - CX) / 0.28) ** 2, 0, 1)


# house geometry (shared with the light-flicker code)
APEX = (0.575, 0.478)
GABLE_L, GABLE_R, EAVE = 0.505, 0.645, 0.585
SIDE = (-0.075, -0.014)
WINDOWS = [(0.517, 0.542, 0.602, 0.628), (0.608, 0.633, 0.602, 0.628),
           (0.564, 0.586, 0.520, 0.546)]
DOOR = (0.561, 0.589, 0.606, 0.660)


def static_scene(u, v):
    """everything that does not move. returns colour + a few masks."""
    dx, dy = u - CX, v - CY
    d = np.hypot(dx, dy) / RAD
    inside = ss(1.0, 0.99, d)

    col = background(u, v)

    # --- inside the glass: magnified, darkened view of the village
    ru, rv = CX + dx * 0.78, CY + dy * 0.78 - 0.02
    interior = background(ru, rv) * 0.55 + np.array([0.01, 0.04, 0.11])
    interior = interior * (1.0 - 0.35 * d ** 3)[..., None]
    col = over(col, interior, inside)

    # --- the snow mound the village sits on
    mt = mound_top(u)
    snow = mix((0.90, 0.94, 1.0), (0.55, 0.65, 0.86), ss(mt, mt + 0.05, v))
    col = over(col, snow, ss(mt - 0.004, mt + 0.004, v) * inside)

    # --- the pine tree
    tx = 0.405
    tiers = [(0.470, 0.565, 0.042), (0.515, 0.615, 0.058), (0.560, 0.662, 0.074)]
    tree = np.zeros_like(u)
    for top, bot, hw in tiers:
        t = tri(u, v, tx, top, bot, hw, 0.003)
        shade = mix((0.04, 0.30, 0.12), (0.15, 0.62, 0.28), ss(tx - hw, tx + hw * 0.6, u))
        col = over(col, shade, t)
        rim = t * ss(bot - 0.018, bot - 0.004, v)          # snow on each tier
        col = over(col, (0.88, 0.93, 1.0), rim * 0.9)
        tree = np.maximum(tree, t)
    col = over(col, (0.30, 0.18, 0.10), box(u, v, tx - 0.007, tx + 0.007, 0.655, 0.668))
    col = col + np.array([1.0, 0.85, 0.3]) * (0.6 * glow(u, v, tx, 0.468, 0.010))[..., None]

    # --- the cottage: side wall + side roof (perspective), then the front
    side_o = (GABLE_L, EAVE)
    col = over(col, (0.55, 0.25, 0.12), para(u, v, side_o, (0, 0.075), SIDE))
    col = over(col, (0.95, 0.65, 0.25), para(u, v, side_o, (0, 0.075), SIDE, 0.25, 0.55, 0.30, 0.65))
    roof_o = (APEX[0], APEX[1] - 0.010)
    roof_e1 = (GABLE_L - 0.012 - roof_o[0], EAVE + 0.008 - roof_o[1])
    p, q = para_coords(u, v, roof_o, roof_e1, SIDE)
    roof = para(u, v, roof_o, roof_e1, SIDE)
    col = over(col, mix((0.95, 0.97, 1.0), (0.62, 0.72, 0.9), np.clip(q, 0, 1)), roof)

    front = box(u, v, GABLE_L, GABLE_R, EAVE, 0.662)
    col = over(col, (0.85, 0.42, 0.18), front)
    for x in np.linspace(GABLE_L, GABLE_R, 6):            # timber framing
        col = over(col, (0.40, 0.17, 0.07), front * box(u, v, x - 0.002, x + 0.002, 0, 1))
    gable = tri(u, v, APEX[0], APEX[1], EAVE, (GABLE_R - GABLE_L) / 2, 0.003)
    col = over(col, (0.95, 0.58, 0.28), gable)
    col = over(col, (0.30, 0.14, 0.07), gable * ss(0.003, 0.0, np.abs(np.abs(u - APEX[0]) - (v - APEX[1]) * 0.7)))
    # snowy roof edge over the gable
    edge = tri(u, v, APEX[0], APEX[1] - 0.012, EAVE + 0.006, (GABLE_R - GABLE_L) / 2 + 0.014, 0.003)
    col = over(col, (0.95, 0.97, 1.0), np.clip(edge - gable * 1.0, 0, 1))
    # chimney
    col = over(col, (0.80, 0.25, 0.15), box(u, v, 0.606, 0.622, 0.468, 0.525))
    col = over(col, (0.95, 0.97, 1.0), box(u, v, 0.602, 0.626, 0.462, 0.472))

    windows = np.zeros_like(u)
    for x0, x1, y0, y1 in WINDOWS:
        windows = np.maximum(windows, box(u, v, x0, x1, y0, y1))
    x0, x1, y0, y1 = DOOR
    door = box(u, v, x0, x1, y0, y1)
    col = over(col, (1.0, 0.15, 0.10), door)
    windows = np.maximum(windows, box(u, v, x0 + 0.007, x1 - 0.007, y0 + 0.008, y0 + 0.022))
    # wreath above the door
    ring = ss(0.004, 0.001, np.abs(np.hypot(u - 0.575, v - 0.596) - 0.008))
    col = over(col, (0.10, 0.45, 0.15), ring)

    # window glow spilling onto the snow
    col = col + np.array([0.45, 0.25, 0.06]) * (glow(u, v, 0.575, 0.65, 0.07) * 0.5 * inside)[..., None]

    # --- the stand
    sv = (v - STAND_TOP) / (0.905 - STAND_TOP)
    halfw = 0.198 + 0.045 * ss(0, 1, sv)
    body = ss(STAND_TOP - 0.003, STAND_TOP + 0.003, v) * ss(0.91, 0.905, v) * ss(0.003, -0.003, np.abs(dx) - halfw)
    xn = np.clip(dx / halfw, -1, 1)
    shade = 0.45 + 0.55 * (1 - xn ** 2) + 0.5 * np.exp(-((xn + 0.55) / 0.12) ** 2)
    stand_col = np.array([0.05, 0.08, 0.21]) * shade[..., None]
    stand_col = stand_col + np.array([0.15, 0.2, 0.35]) * ss(STAND_TOP + 0.02, STAND_TOP, v)[..., None]
    col = over(col, stand_col, body)
    col = over(col, (0.03, 0.05, 0.12), ss(0.004, -0.004, np.abs(dx) - 0.258) * box(u, v, -1, 2, 0.903, 0.935, 0.002))
    col = over(col, (0.20, 0.27, 0.45), ss(0.004, -0.004, np.abs(dx) - 0.258) * box(u, v, -1, 2, 0.903, 0.909, 0.002))
    # gold plaque
    plaque = box(u, v, CX - 0.085, CX + 0.085, 0.785, 0.825, 0.002)
    plaque = np.maximum(plaque, tri(u, v, CX, 0.77, 0.79, 0.04, 0.002))
    col = over(col, (0.85, 0.64, 0.25), plaque)

    return col, d, inside, tree, windows, body, plaque


# ----------------------------------------------------------------- particles
class Snow:
    def __init__(self, rng):
        self.rng = rng
        # flakes inside the globe
        self.n_in = 260
        a = rng.uniform(0, 2 * np.pi, self.n_in)
        r = np.sqrt(rng.uniform(0, 1, self.n_in)) * RAD * 0.8
        self.p = np.stack([CX + r * np.cos(a), CY + r * np.sin(a)], 1)
        self.vel = np.zeros_like(self.p)
        self.size_in = rng.uniform(0, 1, self.n_in)
        # flakes outside (falling through the night)
        self.n_out = 380
        self.q = np.stack([rng.uniform(0, 1, self.n_out), rng.uniform(0, 1, self.n_out)], 1)
        self.depth = rng.uniform(0.3, 1.0, self.n_out)
        self.phase = rng.uniform(0, 2 * np.pi, self.n_out)
        self.since = 0.0

    def shake(self):
        n = self.n_in
        self.since = 0.0
        self.vel[:, 0] += self.rng.uniform(-0.35, 0.35, n)
        self.vel[:, 1] += self.rng.uniform(-0.5, 0.0, n)

    def step(self, t, dt):
        rng = self.rng
        rel = self.p - (CX, CY)
        self.since += dt
        swirl = np.stack([-rel[:, 1], rel[:, 0]], 1) * (0.5 * math.exp(-self.since / 1.5))
        grav = np.stack([np.zeros(self.n_in), 0.04 + 0.07 * self.size_in], 1)
        self.vel += (swirl + grav + rng.normal(0, 0.12, self.vel.shape)) * dt
        self.vel *= 0.965
        self.p += self.vel * dt
        # keep flakes inside the glass
        rel = self.p - (CX, CY)
        dist = np.linalg.norm(rel, axis=1)
        lim = RAD * 0.93
        out = dist > lim
        if out.any():
            nrm = rel[out] / dist[out, None]
            self.p[out] = (CX, CY) + nrm * lim
            vn = (self.vel[out] * nrm).sum(1, keepdims=True)
            self.vel[out] -= nrm * np.maximum(vn, 0) * 1.6
        # settle on the snow mound
        mt = mound_top(self.p[:, 0]) - 0.004
        landed = self.p[:, 1] > mt
        self.p[landed, 1] = mt[landed]
        self.vel[landed] *= 0.2

        # outside flakes
        speed = 0.05 + 0.09 * self.depth
        self.q[:, 1] += speed * dt
        self.q[:, 0] += 0.02 * np.sin(t * 0.9 + self.phase) * dt * self.depth
        wrap = self.q[:, 1] > 1.0
        self.q[wrap, 1] -= 1.0
        self.q[wrap, 0] = rng.uniform(0, 1, wrap.sum())


# ----------------------------------------------------------------- renderer
def code_text():
    """the characters we paint with: this program's own source."""
    with open(os.path.abspath(__file__), encoding="utf-8") as f:
        src = f.read()
    return re.sub(r"\s+", " ", src).strip()


class Renderer:
    SNOW_CHARS = "*+01.*"

    def __init__(self):
        text = code_text()
        n = ROWS * COLS
        stream = (text * (n // len(text) + 1))[:n]
        charset = sorted(set(stream) | set(self.SNOW_CHARS) | set(PLAQUE_TEXT) | {"=", "o", "~"})
        self.lut = {c: i for i, c in enumerate(charset)}
        self.atlas = self._atlas(charset)
        self.base_idx = np.array([self.lut[c] for c in stream], np.int32).reshape(ROWS, COLS)
        self.base_idx[self.base_idx == self.lut[" "]] = self.lut["."]

        # cell-centre coordinates
        c = (np.arange(COLS) + 0.5) * CELL_W / SIZE
        r = (np.arange(ROWS) + 0.5) * CELL_H / SIZE
        self.u, self.v = np.meshgrid(c, r)
        (self.col, self.d, self.inside, self.tree,
         self.windows, self.stand, self.plaque) = static_scene(self.u, self.v)

        rng = np.random.default_rng(11)
        # twinkle lights on the tree
        ys, xs = np.nonzero(self.tree > 0.9)
        pick = rng.choice(len(ys), size=min(18, len(ys)), replace=False)
        self.lights = list(zip(ys[pick], xs[pick], rng.uniform(0, 6.28, len(pick))))
        # plaque text cells
        pr, pc = np.nonzero(self.plaque > 0.5)
        self.plaque_cells = (pr, pc)
        row = int(np.median(pr))
        start = COLS // 2 - len(PLAQUE_TEXT) // 2
        self.plaque_text = [(row, start + i, self.lut[ch]) for i, ch in enumerate(PLAQUE_TEXT)]

        self.snow = Snow(np.random.default_rng(3))
        self.t = 0.0
        self.next_shake = 0.0

    def _atlas(self, charset):
        font = None
        for name in ("consolab.ttf", "consola.ttf", "DejaVuSansMono-Bold.ttf", "Menlo.ttc"):
            try:
                font = ImageFont.truetype(name, FONT_SIZE)
                break
            except OSError:
                continue
        font = font or ImageFont.load_default()
        tiles = []
        for ch in charset:
            im = Image.new("L", (CELL_W, CELL_H), 0)
            ImageDraw.Draw(im).text((CELL_W / 2, CELL_H / 2), ch, fill=255, font=font, anchor="mm")
            tiles.append(np.asarray(im, np.float32) / 255.0)
        return np.stack(tiles)

    def frame(self, dt=1.0 / FPS):
        t = self.t
        u, v = self.u, self.v
        col = self.col.copy()
        idx = self.base_idx.copy()

        # flickering window light
        flick = 0.85 + 0.15 * math.sin(t * 7.3) * math.sin(t * 3.1 + 1)
        col = over(col, np.array([1.0, 0.80, 0.32]) * flick, self.windows)

        # chimney smoke
        s = np.clip(0.465 - v, 0, None)
        xc = 0.614 + 0.035 * s * np.sin(s * 14 - t * 1.4) - 0.10 * s
        w = 0.006 + 0.07 * s
        smoke = np.exp(-((u - xc) / w) ** 2) * np.exp(-s * 4.0) * ss(0, 0.015, s)
        smoke *= 0.55 + 0.45 * np.sin(s * 45 - t * 3.0 + u * 25) * np.sin(s * 23 - t * 1.7)
        col = over(col, (0.78, 0.84, 0.95), np.clip(smoke, 0, 1) * 0.75 * self.inside)

        # twinkling tree lights
        palette = [(1.0, 0.25, 0.2), (1.0, 0.85, 0.3), (0.3, 0.6, 1.0), (0.4, 1.0, 0.5)]
        for k, (r, c, ph) in enumerate(self.lights):
            on = 0.5 + 0.5 * math.sin(t * 3 + ph)
            col[r, c] = np.array(palette[k % 4]) * (0.4 + 0.8 * on)
            idx[r, c] = self.lut["o"]

        # glass: fresnel rim, outline and the big crescent highlight
        d = self.d
        theta = np.arctan2(v - CY, u - CX)
        rim = ss(0.80, 1.0, d) * self.inside * 0.35
        col = col + np.array([0.45, 0.62, 0.95]) * rim[..., None]
        line = np.exp(-((d - 1.0) / 0.012) ** 2)
        col = col + np.array([0.55, 0.75, 1.0]) * (line * 0.8)[..., None]
        crescent = ss(0.84, 0.90, d) * ss(0.97, 0.93, d) * np.exp(-((theta + np.pi / 2) / 0.85) ** 2)
        col = over(col, (0.95, 0.98, 1.0), crescent * 0.95)
        spot = np.exp(-(((u - (CX + 0.26)) / 0.012) ** 2 + ((v - (CY + 0.12)) / 0.05) ** 2))
        col = over(col, (0.85, 0.92, 1.0), spot * 0.6)
        # stand sits in front of the bottom of the glass
        col = np.where(self.stand[..., None] > 0.5, self.col, col)

        # plaque lettering
        idx[self.plaque_cells] = self.lut["="]
        for r, c, i in self.plaque_text:
            idx[r, c] = i
            col[r, c] = (1.0, 0.92, 0.6)

        # snow: outside flakes (behind the globe), then the globe's own flakes
        sn = self.snow
        sn.step(t, dt)
        cs = np.clip((sn.q[:, 0] * COLS).astype(int), 0, COLS - 1)
        rs = np.clip((sn.q[:, 1] * ROWS).astype(int), 0, ROWS - 1)
        vis = (self.inside[rs, cs] < 0.5) & (self.stand[rs, cs] < 0.5)
        for r, c, dep in zip(rs[vis], cs[vis], sn.depth[vis]):
            idx[r, c] = self.lut[self.SNOW_CHARS[int(dep * 5.99)]]
            col[r, c] = np.array([0.75, 0.85, 1.0]) * (0.5 + 0.6 * dep)
        cs = np.clip((sn.p[:, 0] * COLS).astype(int), 0, COLS - 1)
        rs = np.clip((sn.p[:, 1] * ROWS).astype(int), 0, ROWS - 1)
        for r, c, sz in zip(rs, cs, sn.size_in):
            if self.stand[r, c] > 0.5:
                continue
            idx[r, c] = self.lut[self.SNOW_CHARS[int(sz * 5.99)]]
            col[r, c] = np.array([0.92, 0.96, 1.0]) * (0.75 + 0.4 * sz)

        if t >= self.next_shake:          # someone shakes the globe
            sn.shake()
            self.next_shake = t + 8.0
        self.t += dt
        return self._compose(idx, col)

    def _compose(self, idx, col):
        col = np.clip(col, 0, 1.4).astype(np.float32)
        glyphs = self.atlas[idx]                                       # R,C,h,w
        # contrast curve: dark cells fade back, bright cells pop, hue kept
        lum = col.max(axis=2, keepdims=True) + 1e-4
        fg = col / lum * np.clip(lum, 0, 1) ** 1.7 * 2.4
        img = glyphs[..., None] * fg[:, :, None, None, :]
        img = img.transpose(0, 2, 1, 3, 4).reshape(ROWS * CELL_H, COLS * CELL_W, 3)

        # soft underlay so the picture reads from far away, plus a bloom
        small = Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8))
        under = np.asarray(small.resize((SIZE, SIZE), Image.BILINEAR), np.float32) / 255
        bright = np.clip(col - 0.55, 0, 1)
        bloom = Image.fromarray((bright * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))
        bloom = np.asarray(bloom.resize((SIZE, SIZE), Image.BILINEAR), np.float32) / 255
        img = img + under * 0.5 + bloom * 0.5
        return (np.clip(img, 0, 1) * 255).astype(np.uint8)


# ----------------------------------------------------------------- outputs
def render_video(path, seconds):
    ffmpeg = shutil.which("ffmpeg") or r"C:\ffmpeg\ffmpeg.exe"
    cmd = [ffmpeg, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
           "-s", f"{SIZE}x{SIZE}", "-r", str(FPS), "-i", "-",
           "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", "-preset", "slow", path]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    rend = Renderer()
    total = int(seconds * FPS)
    for i in range(total):
        proc.stdin.write(rend.frame().tobytes())
        if i % FPS == 0:
            print(f"\rrendering {i / FPS:5.1f}s / {seconds:.0f}s", end="", flush=True)
    proc.stdin.close()
    proc.wait()
    print(f"\nsaved {path}")


def render_still(path, at):
    rend = Renderer()
    img = None
    for _ in range(int(at * FPS) + 1):
        img = rend.frame()
    Image.fromarray(img).save(path)
    print(f"saved {path}")


def run_live():
    import tkinter as tk
    from PIL import ImageTk
    rend = Renderer()
    root = tk.Tk()
    root.title("snow globe")
    root.configure(bg="black")
    label = tk.Label(root, bg="black")
    label.pack()
    view = min(SIZE, root.winfo_screenheight() - 120)

    def tick():
        img = Image.fromarray(rend.frame())
        if view != SIZE:
            img = img.resize((view, view), Image.LANCZOS)
        label.photo = ImageTk.PhotoImage(img)
        label.configure(image=label.photo)
        root.after(1, tick)

    root.bind("<space>", lambda e: rend.snow.shake())
    root.bind("<Escape>", lambda e: root.destroy())
    tick()
    root.mainloop()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="ASCII-code snow globe")
    ap.add_argument("--live", action="store_true", help="open a live window (space = shake)")
    ap.add_argument("--still", type=float, metavar="T", help="save a single frame at T seconds")
    ap.add_argument("--seconds", type=float, default=18.0, help="video length")
    ap.add_argument("--out", default=None, help="output file")
    args = ap.parse_args()
    here = os.path.dirname(os.path.abspath(__file__))
    if args.live:
        run_live()
    elif args.still is not None:
        render_still(args.out or os.path.join(here, "snowglobe_still.png"), args.still)
    else:
        render_video(args.out or os.path.join(here, "snowglobe.mp4"), args.seconds)
