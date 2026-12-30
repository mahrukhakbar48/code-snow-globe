/*
 * Code Snow Globe
 * A glass snow globe painted entirely with characters of this very file.
 *
 * Pipeline, every frame:
 *   1. the scene is drawn with plain canvas shapes into a tiny canvas where
 *      ONE PIXEL = ONE CHARACTER CELL;
 *   2. those cell colours go through a contrast curve;
 *   3. they are blown up to full screen and masked by a layer of glyphs
 *      (this source code), so every cell becomes a coloured letter;
 *   4. snowflakes, tree lights and lettering are drawn as extra characters.
 */
(() => {
  'use strict';

  // ------------------------------------------------------------ constants
  const TAU = Math.PI * 2;
  const FONT = '"Cascadia Code", Consolas, Menlo, "DejaVu Sans Mono", monospace';
  const PHI = 0.24;                       // camera looks down on the globe a little
  const SIN_P = Math.sin(PHI), COS_P = Math.cos(PHI);
  const Y_CUT = -0.62;                    // where the stand cuts the sphere
  const R_CUT = Math.sqrt(1 - Y_CUT * Y_CUT);
  const Y_BASE = Y_CUT + 0.07;            // top of the snow mound
  const T_REVEAL = 4.3, REVEAL_LEN = 2.2; // intro timing (seconds)
  const FLAKE_CHARS = '*+01.';

  // ------------------------------------------------------------ helpers
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const rgb = (c, k = 1, a = 1) =>
    `rgba(${clamp(c[0] * k * 255, 0, 255) | 0},${clamp(c[1] * k * 255, 0, 255) | 0},${clamp(c[2] * k * 255, 0, 255) | 0},${a})`;
  function rng(seed) {                    // mulberry32, so the village is the same every visit
    return () => {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const mk = (w, h, opts) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, w); c.height = Math.max(1, h);
    return [c, c.getContext('2d', opts)];
  };

  // ------------------------------------------------------------ state
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  const hint = document.getElementById('hint');
  let W, H, DPR, cw, chH, fontPx, cols, rows;
  let gx, gy, R;                                    // globe centre + radius in css px
  let sceneC, sctx, fxC, fxctx, fxImg, underC, uctx, underImg, bloomFull, bfctx, bloomImg, bloomC, bctx;
  let maskC, mctx, textC, tctx, staticC, stctx;
  let codeText = 'def snow(globe): return [flake for flake in globe.sky if flake.falls()] ';
  let theta = 0, thetaTarget = 0, omega = 0, lastMouse = -1e9, lastTouchX = null;
  let t0 = performance.now() / 1000, lastT = t0;
  let targets = [], introFlakes = [], outside = [], inner = null, overlays = [];
  let shaken = false;

  // ------------------------------------------------------------ the village (seeded once)
  const village = (() => {
    const r = rng(7);
    const forest = [];
    for (let layer = 0; layer < 3; layer++) {
      const n = [26, 18, 10][layer];
      for (let i = 0; i < n; i++) {
        forest.push({
          layer, x: r() * 1.2 - 0.1,
          base: 0.60 + layer * 0.035 + r() * 0.05,
          h: (0.13 + r() * 0.13) * (1 + layer * 0.25),
        });
      }
    }
    const cottages = [
      { x0: 0.015, x1: 0.115, y0: 0.50, y1: 0.66 }, { x0: 0.13, x1: 0.215, y0: 0.555, y1: 0.68 },
      { x0: 0.785, x1: 0.87, y0: 0.545, y1: 0.675 }, { x0: 0.885, x1: 0.99, y0: 0.49, y1: 0.66 },
    ];
    const bokeh = [];
    for (let i = 0; i < 18; i++) {
      bokeh.push({ x: r(), y: 0.05 + r() * 0.55, s: 0.012 + r() * 0.03, warm: r() < 0.35 });
    }
    const lights = [];
    for (let i = 0; i < 22; i++) lights.push({ tier: i % 3, a: r() * TAU, f: 0.15 + r() * 0.7, ph: r() * TAU });
    return { forest, cottages, bokeh, lights };
  })();

  // ------------------------------------------------------------ layout
  function layout() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    fontPx = clamp(Math.round(Math.min(W, H) / 86), 9, 15);
    ctx.font = `bold ${fontPx}px ${FONT}`;
    cw = Math.ceil(ctx.measureText('M').width);
    chH = Math.round(fontPx * 1.2);
    cols = Math.ceil(W / cw); rows = Math.ceil(H / chH);

    R = Math.min(W * 0.36, H * 0.335);
    gx = W / 2; gy = H * 0.43;

    [sceneC, sctx] = mk(cols, rows, { willReadFrequently: true });
    [fxC, fxctx] = mk(cols, rows); fxImg = fxctx.createImageData(cols, rows);
    [underC, uctx] = mk(cols, rows); underImg = uctx.createImageData(cols, rows);
    [bloomFull, bfctx] = mk(cols, rows); bloomImg = bfctx.createImageData(cols, rows);
    [bloomC, bctx] = mk(Math.ceil(cols / 3), Math.ceil(rows / 3));
    [maskC, mctx] = mk(canvas.width, canvas.height);
    [textC, tctx] = mk(canvas.width, canvas.height);
    [staticC, stctx] = mk(cols, rows);
    drawStatic(stctx);
    buildMask();
    buildIntro();
    buildOutsideSnow();
    if (!inner) inner = makeInner();
  }

  function buildMask() {
    const text = codeText.replace(/\s+/g, ' ');
    mctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    mctx.clearRect(0, 0, W, H);
    mctx.font = `bold ${fontPx}px ${FONT}`;
    mctx.textAlign = 'center'; mctx.textBaseline = 'middle';
    mctx.fillStyle = '#fff';
    let k = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let ch = text[k++ % text.length];
        mctx.globalAlpha = ch === ' ' ? 0.35 : 1;
        if (ch === ' ') ch = '.';
        mctx.fillText(ch, c * cw + cw / 2, r * chH + chH / 2 + 0.5);
      }
    }
    mctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ 3D projection
  // globe-local units: sphere radius 1, y up, z towards the viewer
  function proj(x, y, z) {
    const c = Math.cos(theta), s = Math.sin(theta);
    const xr = x * c + z * s, zr = -x * s + z * c;
    return [gx + xr * R, gy - (y * COS_P - zr * SIN_P) * R, y * SIN_P + zr * COS_P];
  }
  function viewNormal(nx, ny, nz) {
    const c = Math.cos(theta), s = Math.sin(theta);
    const xr = nx * c + nz * s, zr = -nx * s + nz * c;
    return [xr, ny * COS_P - zr * SIN_P, ny * SIN_P + zr * COS_P];
  }
  const LIGHT = (() => { const v = [-0.5, 0.55, 0.68], l = Math.hypot(...v); return v.map(a => a / l); })();
  const cutCentre = () => [gx, gy - Y_CUT * COS_P * R];

  // ------------------------------------------------------------ background
  function drawBackground(c, shift) {
    const sky = c.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#020713'); sky.addColorStop(0.35, '#061a3a');
    sky.addColorStop(0.62, '#12376a'); sky.addColorStop(1, '#0b1a33');
    c.fillStyle = sky; c.fillRect(-W, -H, W * 3, H * 3);

    const haze = c.createRadialGradient(W / 2, H * 0.62, 0, W / 2, H * 0.62, W * 0.7);
    haze.addColorStop(0, 'rgba(70,130,210,0.35)'); haze.addColorStop(1, 'rgba(70,130,210,0)');
    c.fillStyle = haze; c.fillRect(-W, -H, W * 3, H * 3);

    for (const b of village.bokeh) {
      const x = b.x * W + shift * 0.3, y = b.y * H, s = b.s * Math.min(W, H) * 1.4;
      const g = c.createRadialGradient(x, y, 0, x, y, s);
      const col = b.warm ? '255,190,120' : '150,200,255';
      g.addColorStop(0, `rgba(${col},0.22)`); g.addColorStop(0.7, `rgba(${col},0.12)`); g.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = g; c.beginPath(); c.arc(x, y, s, 0, TAU); c.fill();
    }

    const shades = [[0.16, 0.30, 0.45], [0.09, 0.20, 0.33], [0.05, 0.12, 0.22]];
    for (const t of village.forest) {
      if (t.layer === 2) continue;
      drawPine(c, t.x * W + shift * (0.4 + t.layer * 0.3), t.base * H, t.h * H, shades[t.layer]);
    }
    // cottages
    for (const h of village.cottages) {
      const x0 = h.x0 * W + shift * 0.6, x1 = h.x1 * W + shift * 0.6, y0 = h.y0 * H, y1 = h.y1 * H;
      const xm = (x0 + x1) / 2, hw = (x1 - x0) / 2 + W * 0.012;
      c.fillStyle = '#121a2c'; c.fillRect(x0, y0, x1 - x0, y1 - y0);
      c.fillStyle = '#8ea6c8';
      c.beginPath(); c.moveTo(xm, y0 - (x1 - x0) * 0.55); c.lineTo(xm + hw, y0 + 4); c.lineTo(xm - hw, y0 + 4); c.fill();
      const ww = (x1 - x0) * 0.16, wh = (y1 - y0) * 0.17;
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 2; j++) {
          const wx = lerp(x0, x1, 0.22 + i * 0.28), wy = lerp(y0, y1, 0.3 + j * 0.36);
          const g = c.createRadialGradient(wx, wy, 0, wx, wy, ww * 2.5);
          g.addColorStop(0, 'rgba(255,170,70,0.45)'); g.addColorStop(1, 'rgba(255,170,70,0)');
          c.fillStyle = g; c.fillRect(wx - ww * 3, wy - ww * 3, ww * 6, ww * 6);
          c.fillStyle = '#ffc56a'; c.fillRect(wx - ww / 2, wy - wh / 2, ww, wh);
        }
      }
    }
    for (const t of village.forest) {
      if (t.layer !== 2) continue;
      drawPine(c, t.x * W + shift, t.base * H, t.h * H, shades[2]);
    }
    // snowy ground
    const gr = c.createLinearGradient(0, H * 0.68, 0, H);
    gr.addColorStop(0, '#4d6690'); gr.addColorStop(1, '#152542');
    c.fillStyle = gr;
    c.beginPath(); c.moveTo(-W, H * 2);
    for (let x = -W * 0.2; x <= W * 1.2; x += W / 40) c.lineTo(x, H * 0.69 + Math.sin(x / W * 19 + 1) * H * 0.008);
    c.lineTo(W * 2, H * 2); c.fill();
  }

  function drawPine(c, x, base, h, col) {
    const hw = h * 0.3;
    c.fillStyle = rgb(col);
    c.beginPath(); c.moveTo(x, base - h); c.lineTo(x + hw, base); c.lineTo(x - hw, base); c.fill();
    c.strokeStyle = rgb(col, 2.6, 0.55); c.lineWidth = Math.max(1, h * 0.03);
    for (let k = 1; k <= 3; k++) {                 // snow resting on the branches
      const y = base - h + h * k * 0.25, w = hw * k * 0.25;
      c.beginPath(); c.moveTo(x - w, y); c.lineTo(x + w * 0.6, y - h * 0.02); c.stroke();
    }
  }

  // ------------------------------------------------------------ the cottage inside the globe
  const HS = 1.35;                        // cottage scale
  const HOUSE = { x: 0.19, z: -0.06, yaw: -0.55, w: 0.46, d: 0.34, h: 0.22, rh: 0.17, o: 0.045 };
  const TREE = { x: -0.43, z: 0.16, tiers: [[0.0, 0.31, 0.27], [0.18, 0.49, 0.21], [0.35, 0.69, 0.14]] };
  const TREE_TOP = 0.72;

  function houseToWorld(p) {
    const c = Math.cos(HOUSE.yaw), s = Math.sin(HOUSE.yaw);
    const x = p[0] * HS, y = p[1] * HS, z = p[2] * HS;
    return [HOUSE.x + x * c + z * s, Y_BASE + y, HOUSE.z - x * s + z * c];
  }
  function houseNormal(n) {
    const c = Math.cos(HOUSE.yaw), s = Math.sin(HOUSE.yaw);
    return [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
  }

  const houseFaces = (() => {
    const { w, d, h, rh, o } = HOUSE, hw = w / 2, hd = d / 2;
    const F = [];
    const wood = [0.86, 0.43, 0.19], woodSide = [0.72, 0.34, 0.15];
    const win = (pts) => pts;
    // walls: [points, outward normal, colour, decorations]
    F.push({ pts: [[-hw, 0, hd], [hw, 0, hd], [hw, h, hd], [0, h + rh, hd], [-hw, h, hd]], n: [0, 0, 1], col: wood, deco: [
      { pts: win([[-0.17, 0.06, hd], [-0.09, 0.06, hd], [-0.09, 0.145, hd], [-0.17, 0.145, hd]]), glow: true },
      { pts: win([[0.09, 0.06, hd], [0.17, 0.06, hd], [0.17, 0.145, hd], [0.09, 0.145, hd]]), glow: true },
      { pts: [[-0.04, 0, hd], [0.04, 0, hd], [0.04, 0.155, hd], [-0.04, 0.155, hd]], col: [0.95, 0.12, 0.08] },
      { pts: [[-0.03, 0.245, hd], [0.03, 0.245, hd], [0.03, 0.305, hd], [-0.03, 0.305, hd]], glow: true },
    ] });
    F.push({ pts: [[hw, 0, -hd], [-hw, 0, -hd], [-hw, h, -hd], [0, h + rh, -hd], [hw, h, -hd]], n: [0, 0, -1], col: wood, deco: [
      { pts: [[-0.04, 0.06, -hd], [0.04, 0.06, -hd], [0.04, 0.145, -hd], [-0.04, 0.145, -hd]], glow: true },
    ] });
    F.push({ pts: [[hw, 0, hd], [hw, 0, -hd], [hw, h, -hd], [hw, h, hd]], n: [1, 0, 0], col: woodSide, deco: [
      { pts: [[hw, 0.06, 0.05], [hw, 0.06, -0.05], [hw, 0.145, -0.05], [hw, 0.145, 0.05]], glow: true },
    ] });
    F.push({ pts: [[-hw, 0, -hd], [-hw, 0, hd], [-hw, h, hd], [-hw, h, -hd]], n: [-1, 0, 0], col: woodSide, deco: [
      { pts: [[-hw, 0.06, -0.05], [-hw, 0.06, 0.05], [-hw, 0.145, 0.05], [-hw, 0.145, -0.05]], glow: true },
    ] });
    const ey = h - o * rh / hw;
    const snow = [0.93, 0.96, 1.0];
    const roofR = { pts: [[0, h + rh, hd + o], [hw + o, ey, hd + o], [hw + o, ey, -hd - o], [0, h + rh, -hd - o]], col: snow, roof: true };
    const roofL = { pts: [[0, h + rh, -hd - o], [-hw - o, ey, -hd - o], [-hw - o, ey, hd + o], [0, h + rh, hd + o]], col: snow, roof: true };
    const ln = Math.hypot(rh, hw);
    roofR.n = [rh / ln, hw / ln, 0]; roofL.n = [-rh / ln, hw / ln, 0];
    // roof edges (thick snow on the gable ends) are drawn as extra slabs
    const edge = (z, nz) => ({ pts: [[-hw - o, ey, z], [0, h + rh, z], [hw + o, ey, z], [hw + o, ey - 0.03, z], [0, h + rh - 0.03, z], [-hw - o, ey - 0.03, z]],
      n: [0, 0, nz], col: [0.85, 0.9, 1.0], roof: true });
    F.push(edge(hd + o, 1), edge(-hd - o, -1), roofR, roofL);
    // chimney
    const cx0 = 0.1, cx1 = 0.16, cz0 = -0.09, cz1 = -0.03, cy0 = 0.2, cy1 = 0.43;
    const brick = [0.78, 0.24, 0.15];
    F.push({ pts: [[cx0, cy0, cz1], [cx1, cy0, cz1], [cx1, cy1, cz1], [cx0, cy1, cz1]], n: [0, 0, 1], col: brick, chimney: true });
    F.push({ pts: [[cx1, cy0, cz0], [cx0, cy0, cz0], [cx0, cy1, cz0], [cx1, cy1, cz0]], n: [0, 0, -1], col: brick, chimney: true });
    F.push({ pts: [[cx1, cy0, cz1], [cx1, cy0, cz0], [cx1, cy1, cz0], [cx1, cy1, cz1]], n: [1, 0, 0], col: brick, chimney: true });
    F.push({ pts: [[cx0, cy0, cz0], [cx0, cy0, cz1], [cx0, cy1, cz1], [cx0, cy1, cz0]], n: [-1, 0, 0], col: brick, chimney: true });
    F.push({ pts: [[cx0 - 0.01, cy1, cz1 + 0.01], [cx1 + 0.01, cy1, cz1 + 0.01], [cx1 + 0.01, cy1, cz0 - 0.01], [cx0 - 0.01, cy1, cz0 - 0.01]], n: [0, 1, 0], col: snow, chimney: true });
    return F;
  })();
  const CHIMNEY_TOP = [0.13, 0.45, -0.06];   // house-local, before HS scale

  function drawHouse(c, flick) {
    const groups = [houseFaces.filter(f => !f.roof && !f.chimney), houseFaces.filter(f => f.roof), houseFaces.filter(f => f.chimney)];
    for (const group of groups) {
      for (const f of group) {
        const nw = houseNormal(f.n), nv = viewNormal(...nw);
        if (nv[2] <= 0.0) continue;                      // facing away
        const shade = 0.42 + 0.7 * Math.max(0, nv[0] * LIGHT[0] + nv[1] * LIGHT[1] + nv[2] * LIGHT[2]);
        poly(c, f.pts.map(p => proj(...houseToWorld(p))));
        c.fillStyle = rgb(f.col, shade); c.fill();
        for (const dco of f.deco || []) {
          poly(c, dco.pts.map(p => proj(...houseToWorld(p))));
          c.fillStyle = dco.glow ? rgb([1.0, 0.8, 0.36], flick) : rgb(dco.col, shade);
          c.fill();
        }
      }
    }
  }
  function poly(c, pts) {
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath();
  }

  function drawTree(c) {
    const trunkA = proj(TREE.x, Y_BASE, TREE.z), trunkB = proj(TREE.x, Y_BASE + 0.05, TREE.z);
    c.fillStyle = '#5a3418'; c.fillRect(trunkA[0] - R * 0.018, trunkB[1], R * 0.036, trunkA[1] - trunkB[1]);
    for (const [y0, y1, r] of TREE.tiers) {
      const apex = proj(TREE.x, Y_BASE + y1, TREE.z), base = proj(TREE.x, Y_BASE + y0 + 0.03, TREE.z);
      const rx = r * R, ry = r * R * SIN_P;
      const g = c.createLinearGradient(base[0] - rx, 0, base[0] + rx, 0);
      g.addColorStop(0, '#1d8a3c'); g.addColorStop(0.45, '#0f6a2c'); g.addColorStop(1, '#063a18');
      c.fillStyle = g;
      c.beginPath(); c.moveTo(apex[0], apex[1]); c.lineTo(base[0] - rx, base[1]);
      c.ellipse(base[0], base[1], rx, ry, 0, Math.PI, 0, true); c.closePath(); c.fill();
      c.strokeStyle = 'rgba(235,245,255,0.95)'; c.lineWidth = R * 0.03;
      c.beginPath(); c.ellipse(base[0], base[1], rx * 0.97, ry, 0, Math.PI * 0.95, Math.PI * 0.05, true); c.stroke();
    }
    const top = proj(TREE.x, Y_BASE + TREE_TOP, TREE.z);
    glowDot(c, top[0], top[1], R * 0.07, '255,225,120', 0.8);
  }

  function treeLights(t) {
    const out = [];
    const palette = [[1, 0.3, 0.25], [1, 0.85, 0.3], [0.35, 0.65, 1], [0.45, 1, 0.55]];
    village.lights.forEach((L, i) => {
      const [y0, y1, r] = TREE.tiers[L.tier];
      const f = L.f, rad = r * (1 - f) * 0.92;
      const x = TREE.x + rad * Math.cos(L.a), z = TREE.z + rad * Math.sin(L.a);
      const p = proj(x, Y_BASE + y0 + 0.03 + (y1 - y0 - 0.03) * f, z);
      const n = viewNormal(Math.cos(L.a), 0, Math.sin(L.a));
      if (n[2] < -0.1) return;                          // light is on the far side of the tree
      const on = 0.5 + 0.5 * Math.sin(t * 3 + L.ph);
      out.push({ x: p[0], y: p[1], ch: 'o', col: palette[i % 4], a: 0.45 + 0.55 * on });
    });
    return out;
  }

  function glowDot(c, x, y, r, col, a) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // ------------------------------------------------------------ static layer
  // background + the darkened view through the glass never move, so draw them once
  function drawStatic(c) {
    c.setTransform(1 / cw, 0, 0, 1 / chH, 0, 0);
    drawBackground(c, 0);
    c.save();
    c.beginPath(); c.arc(gx, gy, R, 0, TAU); c.clip();
    c.translate(gx, gy); c.scale(1.28, 1.28); c.translate(-gx, -gy + H * 0.015);
    drawBackground(c, 0);
    c.restore();
    c.save();
    c.beginPath(); c.arc(gx, gy, R, 0, TAU); c.clip();
    const tint = c.createRadialGradient(gx, gy, R * 0.2, gx, gy, R);
    tint.addColorStop(0, 'rgba(2,10,30,0.45)'); tint.addColorStop(1, 'rgba(2,8,26,0.75)');
    c.fillStyle = tint; c.fillRect(gx - R, gy - R, R * 2, R * 2);
    c.restore();
  }

  // ------------------------------------------------------------ the whole globe
  function drawGlobe(c, t) {
    const flick = 0.86 + 0.14 * Math.sin(t * 7.3) * Math.sin(t * 3.1 + 1);

    c.save();
    c.beginPath(); c.arc(gx, gy, R, 0, TAU); c.clip();

    // snow mound
    const [mx, my] = cutCentre();
    const mrx = R_CUT * R, mry = mrx * SIN_P;
    const mg = c.createLinearGradient(0, my - mry - R * 0.07, 0, my + mry);
    mg.addColorStop(0, '#f2f7ff'); mg.addColorStop(1, '#93a9d4');
    c.fillStyle = mg;
    c.beginPath(); c.ellipse(mx, my - R * 0.02, mrx, mry + R * 0.02, 0, 0, TAU); c.fill();
    c.beginPath(); c.ellipse(mx, my - R * 0.05, mrx * 0.75, mry * 0.8, 0, 0, TAU); c.fill();
    glowDot(c, ...proj(HOUSE.x, Y_BASE, HOUSE.z + 0.25).slice(0, 2), R * 0.45, '255,170,80', 0.28 * flick);

    // house and tree, far one first
    const dHouse = proj(HOUSE.x, 0, HOUSE.z)[2], dTree = proj(TREE.x, 0, TREE.z)[2];
    if (dTree < dHouse) { drawTree(c); drawHouse(c, flick); } else { drawHouse(c, flick); drawTree(c); }

    // chimney smoke
    const ct = proj(...houseToWorld(CHIMNEY_TOP));
    for (let i = 0; i < 16; i++) {
      const age = (t * 0.28 + i / 16) % 1;
      const x = ct[0] + Math.sin(age * 6 + t * 1.1 + i) * R * 0.05 * age - age * R * 0.18;
      const y = ct[1] - age * R * 0.85;
      const r = R * (0.025 + 0.1 * age);
      glowDot(c, x, y, r, '200,215,240', 0.42 * (1 - age) * Math.min(1, age * 10));
    }

    // glass: fresnel rim, outline, crescent highlight, small glint
    const rim = c.createRadialGradient(gx, gy, R * 0.72, gx, gy, R);
    rim.addColorStop(0, 'rgba(110,160,255,0)'); rim.addColorStop(1, 'rgba(140,185,255,0.42)');
    c.fillStyle = rim; c.fillRect(gx - R, gy - R, R * 2, R * 2);
    c.restore();

    c.lineWidth = R * 0.022; c.strokeStyle = 'rgba(170,210,255,0.9)';
    c.beginPath(); c.arc(gx, gy, R * 0.99, 0, TAU); c.stroke();
    const cres = c.createLinearGradient(gx - R, 0, gx + R, 0);
    cres.addColorStop(0.08, 'rgba(255,255,255,0)'); cres.addColorStop(0.45, 'rgba(255,255,255,0.95)');
    cres.addColorStop(0.92, 'rgba(255,255,255,0)');
    c.strokeStyle = cres; c.lineWidth = R * 0.055; c.lineCap = 'round';
    c.beginPath(); c.arc(gx, gy, R * 0.9, -Math.PI * 0.86, -Math.PI * 0.14); c.stroke();
    c.strokeStyle = 'rgba(200,225,255,0.35)'; c.lineWidth = R * 0.025;
    c.beginPath(); c.arc(gx, gy, R * 0.86, Math.PI * 0.82, Math.PI * 1.02); c.stroke();
    glowDot(c, gx + R * 0.66, gy + R * 0.3, R * 0.07, '220,235,255', 0.55);
    c.lineCap = 'butt';

    drawStand(c);
  }

  function standGeom() {
    const [sx, ty] = cutCentre();
    const rxT = R_CUT * R * 1.04, ryT = rxT * SIN_P;
    const by = ty + R * 0.6, rxB = R_CUT * R * 1.22, ryB = rxB * SIN_P;
    return { sx, ty, rxT, ryT, by, rxB, ryB };
  }

  function drawStand(c) {
    const { sx, ty, rxT, ryT, by, rxB, ryB } = standGeom();
    // shadow on the ground
    const sh = c.createRadialGradient(sx, by + ryB, 0, sx, by + ryB, rxB * 1.5);
    sh.addColorStop(0, 'rgba(0,0,10,0.6)'); sh.addColorStop(1, 'rgba(0,0,10,0)');
    c.fillStyle = sh; c.beginPath(); c.ellipse(sx, by + ryB, rxB * 1.5, ryB * 2.2, 0, 0, TAU); c.fill();
    // base plate
    const plateH = R * 0.06, rxP = rxB * 1.07, ryP = ryB * 1.07;
    c.fillStyle = '#0a1226';
    c.beginPath(); c.moveTo(sx - rxP, by); c.lineTo(sx - rxP, by + plateH);
    c.ellipse(sx, by + plateH, rxP, ryP, 0, Math.PI, 0, true); c.lineTo(sx + rxP, by); c.closePath(); c.fill();
    c.fillStyle = '#2a3c66'; c.beginPath(); c.ellipse(sx, by, rxP, ryP, 0, 0, TAU); c.fill();
    // body: a cylinder that widens towards the bottom
    const g = c.createLinearGradient(sx - rxB, 0, sx + rxB, 0);
    g.addColorStop(0, '#060b1c'); g.addColorStop(0.22, '#1c2c5a'); g.addColorStop(0.3, '#41579a');
    g.addColorStop(0.38, '#1c2c5a'); g.addColorStop(0.7, '#0f1a3c'); g.addColorStop(1, '#040814');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(sx - rxT, ty);
    c.ellipse(sx, ty, rxT, ryT, 0, Math.PI, 0, true);
    c.lineTo(sx + rxB, by); c.ellipse(sx, by, rxB, ryB, 0, 0, Math.PI, false); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(150,185,255,0.75)'; c.lineWidth = R * 0.02;
    c.beginPath(); c.ellipse(sx, ty, rxT, ryT, 0, Math.PI, 0, true); c.stroke();
    // gold studs around the stand turn with the globe
    for (const s of standStuds()) glowDot(c, s.x, s.y, R * 0.045 * (0.5 + 0.5 * s.k), '255,200,90', 0.75 * s.k);
  }

  // points on two rings around the stand; k = how much each faces the viewer
  function standStuds() {
    const { sx, ty, rxT, ryT, by, rxB, ryB } = standGeom();
    const out = [];
    for (const [f, n, off] of [[0.3, 12, 0], [0.72, 16, 0.5]]) {
      const y = lerp(ty, by, f), rx = lerp(rxT, rxB, f), ry = lerp(ryT, ryB, f);
      for (let i = 0; i < n; i++) {
        const a = ((i + off) / n) * TAU + theta;
        const k = Math.cos(a);
        if (k <= 0.05) continue;
        out.push({ x: sx + Math.sin(a) * rx, y: y + k * ry, k, ch: f < 0.5 ? '*' : 'o' });
      }
    }
    return out;
  }

  // ------------------------------------------------------------ snow
  function makeInner() {
    const n = 340, r = rng(3);
    const s = { n, p: new Float32Array(n * 3), v: new Float32Array(n * 3), size: new Float32Array(n), since: 99 };
    for (let i = 0; i < n; i++) {
      s.size[i] = r();
      const a = r() * TAU, rad = Math.sqrt(r()) * R_CUT * 0.85;
      s.p[i * 3] = Math.cos(a) * rad; s.p[i * 3 + 1] = Y_BASE + 0.01; s.p[i * 3 + 2] = Math.sin(a) * rad;
    }
    return s;
  }
  function shake(strength = 1) {
    const s = inner, r = Math.random;
    s.since = 0;
    for (let i = 0; i < s.n; i++) {
      s.v[i * 3] += (r() - 0.5) * 2.2 * strength;
      s.v[i * 3 + 1] += (0.6 + r() * 1.8) * strength;
      s.v[i * 3 + 2] += (r() - 0.5) * 2.2 * strength;
    }
  }
  function stepInner(dt) {
    const s = inner;
    s.since += dt;
    const sw = 0.9 * Math.exp(-s.since / 1.6);
    const drag = Math.pow(0.965, dt * 30);
    for (let i = 0; i < s.n; i++) {
      const j = i * 3;
      let x = s.p[j], y = s.p[j + 1], z = s.p[j + 2];
      let vx = s.v[j], vy = s.v[j + 1], vz = s.v[j + 2];
      // swirl after a shake + water lagging behind when the globe turns
      vx += (-z * sw + z * omega * 0.6) * dt;
      vz += (x * sw - x * omega * 0.6) * dt;
      vy -= (0.12 + 0.22 * s.size[i]) * dt;
      vx += (Math.random() - 0.5) * 0.9 * dt; vy += (Math.random() - 0.5) * 0.9 * dt; vz += (Math.random() - 0.5) * 0.9 * dt;
      vx *= drag; vy *= drag; vz *= drag;
      x += vx * dt; y += vy * dt; z += vz * dt;
      const d = Math.hypot(x, y, z), lim = 0.92;
      if (d > lim) {
        const nx = x / d, ny = y / d, nz = z / d;
        x = nx * lim; y = ny * lim; z = nz * lim;
        const vn = vx * nx + vy * ny + vz * nz;
        if (vn > 0) { vx -= nx * vn * 1.6; vy -= ny * vn * 1.6; vz -= nz * vn * 1.6; }
      }
      const floor = Y_BASE - 0.02 + 0.05 * Math.max(0, 1 - (x * x + z * z) / 0.5);
      if (y < floor) { y = floor; vx *= 0.2; vy = 0; vz *= 0.2; }
      s.p[j] = x; s.p[j + 1] = y; s.p[j + 2] = z; s.v[j] = vx; s.v[j + 1] = vy; s.v[j + 2] = vz;
    }
  }

  function buildOutsideSnow() {
    const n = Math.round((W * H) / 3800), r = Math.random;
    outside = [];
    for (let i = 0; i < n; i++) outside.push({ x: r() * W, y: r() * H, depth: 0.25 + r() * 0.75, ph: r() * TAU });
  }

  // intro: flakes fall, then fly into the outline of the globe and its stand
  function buildIntro() {
    targets = [];
    const step = cw * 1.25;
    const add = (x, y) => targets.push([x, y]);
    const n = Math.floor(TAU * R / step);
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU; add(gx + Math.cos(a) * R, gy + Math.sin(a) * R); }
    for (let a = -Math.PI * 0.84; a < -Math.PI * 0.16; a += step / (R * 0.9)) add(gx + Math.cos(a) * R * 0.9, gy + Math.sin(a) * R * 0.9);
    const { sx, ty, rxT, ryT, by, rxB, ryB } = standGeom();
    const ellPts = (cx, cy, rx, ry, a0, a1) => {
      const m = Math.max(4, Math.floor(Math.abs(a1 - a0) * Math.max(rx, ry) / step));
      for (let i = 0; i <= m; i++) { const a = lerp(a0, a1, i / m); add(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry); }
    };
    ellPts(sx, ty, rxT, ryT, 0, TAU);
    ellPts(sx, by, rxB, ryB, 0, Math.PI);
    const side = Math.floor((by - ty) / (chH * 0.9));
    for (let i = 0; i <= side; i++) { const k = i / side; add(sx - lerp(rxT, rxB, k), lerp(ty, by, k)); add(sx + lerp(rxT, rxB, k), lerp(ty, by, k)); }

    const r = rng(42);
    introFlakes = targets.map(([tx, ty2]) => ({
      tx, ty: ty2, x0: r() * W, y0: -r() * H * 0.9 - 20, sp: 70 + r() * 120, ph: r() * TAU,
      delay: 0.9 + r() * 1.6 + (ty2 / H) * 0.5, dur: 1.2 + r() * 0.5,
      ch: '01{}<>/*;'[(r() * 9) | 0],
    }));
  }

  // ------------------------------------------------------------ frame
  function frame(now) {
    const T = now / 1000;
    const dt = clamp(T - lastT, 0, 1 / 20); lastT = T;
    const t = T - t0;
    const reveal = smooth(T_REVEAL, T_REVEAL + REVEAL_LEN, t);
    overlays = [];

    // rotation: mouse movement spins the globe all the way round; idle = slow spin
    if (t > T_REVEAL) {
      if (T - lastMouse > 3) thetaTarget += dt * 0.3;
      const prev = theta;
      theta += (thetaTarget - theta) * (1 - Math.pow(0.004, dt));
      omega = dt > 0 ? clamp((theta - prev) / dt, -3, 3) : 0;
    }
    if (!shaken && t > T_REVEAL + 0.4) { shaken = true; shake(1); }
    if (t > T_REVEAL) stepInner(dt);
    if (t > T_REVEAL + REVEAL_LEN + 1.5) hint.classList.add('show');
    if (t > T_REVEAL + REVEAL_LEN + 9) hint.classList.remove('show');

    // 1. scene into the cell canvas
    if (reveal > 0) {
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.drawImage(staticC, 0, 0);
      sctx.setTransform(1 / cw, 0, 0, 1 / chH, 0, 0);
      drawGlobe(sctx, t);
      // 2. contrast curve + reveal wipe + bloom source
      processCells(reveal);
    }

    // 3. compose
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const fw = cols * cw * DPR, fh = rows * chH * DPR;

    if (t > T_REVEAL) {
      treeLights(t).forEach(o => overlays.push(o));
      const [sx, sy] = proj(TREE.x, Y_BASE + TREE_TOP, TREE.z);
      overlays.push({ x: sx, y: sy, ch: '*', col: [1, 0.9, 0.45], a: 1 });
      for (const s of standStuds()) overlays.push({ x: s.x, y: s.y, ch: s.ch, col: [1, 0.82, 0.4], a: (0.3 + 0.7 * s.k) * reveal });
      pushInnerFlakes(reveal);
    }
    pushOutsideFlakes(t, dt, reveal);
    pushIntroFlakes(t, reveal);

    if (reveal > 0) {
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = 0.5; ctx.drawImage(underC, 0, 0, fw, fh); ctx.globalAlpha = 1;

      tctx.setTransform(1, 0, 0, 1, 0, 0);
      tctx.globalCompositeOperation = 'copy'; tctx.imageSmoothingEnabled = false;
      tctx.drawImage(fxC, 0, 0, fw, fh);
      tctx.globalCompositeOperation = 'destination-in';
      tctx.drawImage(maskC, 0, 0);
      tctx.globalCompositeOperation = 'source-over';
      for (const o of overlays) {               // free the cells that get their own glyph
        const c = Math.floor(o.x / cw), r = Math.floor(o.y / chH);
        tctx.clearRect(c * cw * DPR, r * chH * DPR, cw * DPR + 1, chH * DPR + 1);
      }
      ctx.drawImage(textC, 0, 0);

      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.4; ctx.drawImage(bloomC, 0, 0, fw, fh);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }

    // 4. glyph overlays: snow, lights, stand studs
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.font = `bold ${fontPx}px ${FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const o of overlays) {
      const c = Math.floor(o.x / cw), r = Math.floor(o.y / chH);
      ctx.globalAlpha = clamp(o.a, 0, 1);
      ctx.fillStyle = rgb(o.col);
      ctx.fillText(o.ch, c * cw + cw / 2, r * chH + chH / 2 + 0.5);
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(frame);
  }

  function processCells(reveal) {
    const src = sctx.getImageData(0, 0, cols, rows).data;
    const fx = fxImg.data, un = underImg.data, bl = bloomImg.data;
    const gcx = gx / cw, gcy = gy / chH;
    const aspect = chH / cw;
    const maxD = Math.hypot(Math.max(gcx, cols - gcx), Math.max(gcy, rows - gcy) * aspect);
    const soft = maxD * 0.18;
    const front = reveal * (maxD + soft);
    let k = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++, k += 4) {
        let f = 1, ring = 0;
        if (reveal < 1) {
          const d = Math.hypot(c - gcx, (r - gcy) * aspect);
          f = clamp((front - d) / soft, 0, 1);
          ring = f * (1 - f) * 4;               // bright scan line at the reveal edge
        }
        const R0 = src[k] / 255, G0 = src[k + 1] / 255, B0 = src[k + 2] / 255;
        const lum = Math.max(R0, G0, B0) + 1e-4;
        const gain = Math.pow(Math.min(lum, 1), 1.7) * 2.5 / lum * f;
        fx[k] = clamp((R0 * gain + ring * 0.5) * 255, 0, 255);
        fx[k + 1] = clamp((G0 * gain + ring * 0.75) * 255, 0, 255);
        fx[k + 2] = clamp((B0 * gain + ring) * 255, 0, 255);
        fx[k + 3] = 255;
        un[k] = src[k] * f; un[k + 1] = src[k + 1] * f; un[k + 2] = src[k + 2] * f; un[k + 3] = 255;
        const b = Math.max(0, lum - 0.6) * 2.2 * f;
        bl[k] = R0 * b * 255; bl[k + 1] = G0 * b * 255; bl[k + 2] = B0 * b * 255; bl[k + 3] = 255;
      }
    }
    fxctx.putImageData(fxImg, 0, 0);
    uctx.putImageData(underImg, 0, 0);
    bfctx.putImageData(bloomImg, 0, 0);
    bctx.imageSmoothingEnabled = true;
    bctx.clearRect(0, 0, bloomC.width, bloomC.height);
    bctx.drawImage(bloomFull, 0, 0, bloomC.width, bloomC.height);
  }

  function pushInnerFlakes(reveal) {
    const s = inner, { ty } = standGeom();
    for (let i = 0; i < s.n; i++) {
      const j = i * 3;
      const [x, y, d] = proj(s.p[j], s.p[j + 1], s.p[j + 2]);
      if (y > ty) continue;
      const sz = s.size[i];
      overlays.push({ x, y, ch: FLAKE_CHARS[Math.min(4, (sz * 5) | 0)], col: [0.92, 0.96, 1], a: (0.55 + 0.35 * d + 0.2 * sz) * reveal });
    }
  }

  function pushOutsideFlakes(t, dt, reveal) {
    const st = standGeom();
    for (const f of outside) {
      f.y += (28 + 70 * f.depth) * dt;
      f.x += Math.sin(t * 0.9 + f.ph) * 14 * dt * f.depth;
      if (f.y > H + 10) { f.y = -10; f.x = Math.random() * W; }
      if (reveal > 0.3) {
        if (Math.hypot(f.x - gx, f.y - gy) < R * 1.03) continue;
        if (f.y > st.ty && f.y < st.by + st.ryB * 3 && Math.abs(f.x - gx) < st.rxB * 1.1) continue;
      }
      overlays.push({ x: f.x, y: f.y, ch: FLAKE_CHARS[Math.min(4, ((1 - f.depth) * 5) | 0)], col: [0.78, 0.87, 1], a: 0.35 + 0.65 * f.depth });
    }
  }

  function pushIntroFlakes(t, reveal) {
    const fade = 1 - smooth(T_REVEAL + 0.5, T_REVEAL + REVEAL_LEN, t);
    if (fade <= 0) return;
    for (const f of introFlakes) {
      const fall = tt => [f.x0 + Math.sin(tt * 1.3 + f.ph) * 14, f.y0 + f.sp * tt];
      let x, y, ch = '*', a = 0.9, col = [0.85, 0.92, 1];
      if (t < f.delay) {
        [x, y] = fall(t);
      } else {
        const k = easeInOut(clamp((t - f.delay) / f.dur, 0, 1));
        const [fx, fy] = fall(f.delay);
        x = lerp(fx, f.tx, k) + Math.sin(k * Math.PI) * 40 * Math.sin(f.ph);
        y = lerp(fy, f.ty, k);
        if (k >= 1) {
          ch = f.ch; col = [0.6, 0.82, 1];
          a = 0.75 + 0.25 * Math.sin(t * 5 + f.ph);
        }
      }
      if (y < -5) continue;
      overlays.push({ x, y, ch, col, a: a * fade });
    }
  }

  // ------------------------------------------------------------ input
  // moving across the whole screen turns the globe about one full revolution
  const spin = dx => {
    if (performance.now() / 1000 - t0 < T_REVEAL) return;
    thetaTarget += (dx / W) * TAU * 1.1;
    lastMouse = performance.now() / 1000;
  };
  window.addEventListener('mousemove', e => spin(e.movementX || 0));
  window.addEventListener('touchstart', e => { if (e.touches[0]) lastTouchX = e.touches[0].clientX; }, { passive: true });
  window.addEventListener('touchmove', e => {
    if (!e.touches[0]) return;
    const x = e.touches[0].clientX;
    if (lastTouchX !== null) spin(x - lastTouchX);
    lastTouchX = x;
  }, { passive: true });
  window.addEventListener('pointerdown', () => { if (performance.now() / 1000 - t0 > T_REVEAL) shake(0.9); });
  window.addEventListener('keydown', e => {
    if (e.code === 'Space') shake(1);
    if (e.key === 'r' || e.key === 'R') { t0 = performance.now() / 1000; theta = 0; thetaTarget = 0; shaken = false; inner = makeInner(); hint.classList.remove('show'); }
  });
  let resizeTimer = 0;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(layout, 120); });

  // ------------------------------------------------------------ go
  const repo = document.getElementById('src');
  if (repo && location.hostname.endsWith('github.io')) {
    const user = location.hostname.split('.')[0], name = location.pathname.split('/')[1];
    repo.href = `https://github.com/${user}/${name}`;
  }
  layout();
  requestAnimationFrame(frame);
  // paint the picture with this very file once it has loaded
  fetch(document.currentScript ? document.currentScript.src : 'snowglobe.js')
    .then(r => (r.ok ? r.text() : Promise.reject()))
    .then(txt => { codeText = txt; buildMask(); })
    .catch(() => {});
})();
