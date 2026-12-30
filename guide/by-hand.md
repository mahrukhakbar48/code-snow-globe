# Build it by hand

This guide explains how the Code Snow Globe works, one step at a time, so you can write it yourself. Each step adds one idea. The finished code is [`snowglobe.js`](../snowglobe.js), and the function names below match it, so you can always check the real version.

**[Live demo](https://mahrukhakbar48.github.io/code-snow-globe/)** · Prefer to use AI? See **[Build it with prompts](with-prompts.md)**.

**You should know:** basic JavaScript (functions, arrays, loops) and the basics of `<canvas>` (`fillRect`, `arc`, gradients). Everything else is explained here.

---

## Step 0: Set up

1. Make a folder with `index.html` and `snowglobe.js`.
2. Serve it with a local web server, because the page loads its own source with `fetch` and browsers block that for `file://` pages. Either of these works:
   - In VS Code, use the **Live Server** extension.
   - In a terminal, run `python -m http.server` and open `http://localhost:8000`.

---

## Step 1–3: The core trick (code letters as pixels)

Start from the working starter: **[`guide/starter/`](starter/)** ([see it run](https://mahrukhakbar48.github.io/code-snow-globe/guide/starter/)). Copy its two files into your folder. It's about 80 lines, and the rest of the project is built on it.

The trick uses **three canvases**:

| Canvas | Size | Holds |
|---|---|---|
| `scene` | `cols × rows` (tiny) | The picture, where **1 pixel = 1 character cell** |
| `mask` | Full screen | White letters of the source code, one per cell |
| `text` | Full screen | `scene` scaled up and cut out by `mask` → coloured letters |

### 1. Measure a cell

A monospace font makes every character the same width, so the screen becomes a neat grid:

```js
ctx.font = `bold ${fontPx}px ${FONT}`;
cw  = Math.ceil(ctx.measureText('M').width); // cell width
chH = Math.round(fontPx * 1.2);              // cell height
cols = Math.ceil(W / cw); rows = Math.ceil(H / chH);
```

### 2. Write the source code into the grid

`buildMask()` fetches the program's own file, squashes the whitespace and writes it cell by cell in white:

```js
fetch('snowglobe.js').then(r => r.text()).then(t => { code = t; buildMask(); });
// in buildMask: fillText(src[k++ % src.length], c * cw + cw / 2, r * chH + chH / 2)
```

### 3. Draw in screen pixels, land in cells

The useful line is the transform on the tiny canvas:

```js
sctx.setTransform(1 / cw, 0, 0, 1 / chH, 0, 0);
```

Now you can draw with normal screen coordinates (`arc(W/2, H/2, 300, …)`), and the canvas shrinks everything so that one cell becomes one pixel.

### 4. Colour the letters

```js
tctx.globalCompositeOperation = 'copy';
tctx.imageSmoothingEnabled = false;          // blocky: one solid colour per cell
tctx.drawImage(scene, 0, 0, fw, fh);         // scale the tiny picture up
tctx.globalCompositeOperation = 'destination-in';
tctx.drawImage(mask, 0, 0);                  // keep it only where letters are
ctx.drawImage(text, 0, 0);
```

`destination-in` keeps the existing pixels only where the new drawing has ink. The coloured blocks survive only in the shape of the letters, so every letter takes the colour of its cell.

The same `scene` is also drawn first **with** smoothing at 50% alpha. That gives a soft, blurry underlay, so shapes still read from a distance.

✅ **Checkpoint:** a circle made of code. Change the circle's colour or size and watch the letters follow.

---

## Step 4: Contrast and glow: `processCells()`

Thin letters only cover about a fifth of their cell, so colours come out dull. Fix this per cell before scaling up:

```js
const lum  = Math.max(R0, G0, B0) + 1e-4;
const gain = Math.pow(Math.min(lum, 1), 1.7) * 2.5 / lum;
// new colour = old colour * gain
```

Dark cells get darker and bright cells get brighter, so the house and the snow stand out from the night sky.

**Bloom:** copy only the bright cells (`lum > 0.6`) into another small canvas. Shrink it to a third of its size and scale it back up with smoothing, which acts as a cheap blur. Then draw it with `globalCompositeOperation = 'lighter'` so bright things glow.

To make this possible, `processCells` reads the tiny canvas with `getImageData`. Create that canvas with `{ willReadFrequently: true }` so the reads stay fast.

---

## Step 5: The village background: `drawBackground()`, `drawPine()`, `drawStatic()`

Everything here is plain canvas drawing:

- **Sky:** a vertical `createLinearGradient`, plus a radial "haze" glow near the horizon.
- **Bokeh:** soft circles made with `createRadialGradient`, fading to transparent.
- **Pines:** triangles in three depth layers (farther = lighter and smaller), with a few short light strokes as snow.
- **Cottages:** dark rectangles with pale triangle roofs and warm windows, each with a radial glow.
- **Ground:** a wavy path filled with a gradient.

Two important details:

1. **Seeded randomness.** `rng(7)` (mulberry32) returns the same "random" numbers every time, so the village looks identical on every visit.
2. **Draw it once.** The background never moves, so `drawStatic()` renders it, plus the magnified view through the glass, into a cached cell canvas when the layout is built. Each frame only copies that canvas.

---

## Step 6: The glass globe and stand: `drawGlobe()`, `drawStand()`

```js
R  = Math.min(W * 0.36, H * 0.335);
gx = W / 2; gy = H * 0.43;
```

- **Through the glass:** `clip()` to the circle, scale the background by 1.28 around the centre, then darken it with a radial tint. (This lives in `drawStatic()` because it never changes.)
- **Glass on top:**
  - a radial gradient that is transparent in the middle and light blue at the rim (the fresnel effect);
  - a bright outline;
  - a thick white arc across the top with a horizontal fading gradient: the crescent highlight that makes it look like glass.
- **Stand:** a shape bounded by the top ellipse (where the stand cuts the sphere), straight sides and a wider bottom ellipse. A horizontal gradient with one light stripe makes it look round.

---

## Step 7: A tiny 3D engine: `proj()`, `viewNormal()`

Inside the globe the cottage and tree are real 3D. The units are: sphere radius = 1, y up, z towards you.

```js
function proj(x, y, z) {
  const c = Math.cos(theta), s = Math.sin(theta);
  const xr = x * c + z * s, zr = -x * s + z * c;        // spin around the vertical axis
  return [gx + xr * R,                                   // screen x
          gy - (y * COS_P - zr * SIN_P) * R,             // screen y (camera tilted down by PHI)
          y * SIN_P + zr * COS_P];                       // depth: bigger = closer to you
}
```

- `theta` is the spin angle, which the mouse controls later.
- `PHI = 0.24` tilts the camera so you look slightly down onto the snow mound.
- It's **orthographic** (no perspective), so the glass sphere always stays a perfect circle.

---

## Step 8: The cottage: `houseFaces`, `drawHouse()`

The house is a list of flat polygons (faces). Each face has corner points, an outward normal, a colour and optional details (windows, the door):

```js
{ pts: [[-hw,0,hd], [hw,0,hd], [hw,h,hd], [0,h+rh,hd], [-hw,h,hd]],  // front wall + gable
  n: [0, 0, 1], col: wood, deco: [ /* windows, door */ ] }
```

To draw it:

```js
// simplified — see drawHouse() for the real code
const nv = viewNormal(...houseNormal(f.n));
if (nv[2] <= 0) continue;                        // back-face culling: facing away → skip
const shade = 0.42 + 0.7 * Math.max(0, dot(nv, LIGHT)); // simple lighting
poly(c, f.pts.map(p => proj(...houseToWorld(p))));
c.fillStyle = rgb(f.col, shade); c.fill();
```

- **Back-face culling** means you never draw the faces turned away from you. For a box-like house, that alone stops faces from overlapping wrongly.
- Draw **walls, then roofs, then the chimney**. Seen from above, the roofs always cover the tops of the walls.
- `houseToWorld()` scales, turns (yaw) and places the house on the mound.

---

## Step 9: The tree, lights and smoke: `drawTree()`, `treeLights()`

- **Cone tiers:** a cone looks the same from every side, so each tier is drawn as a triangle from its tip to a half-ellipse at its base. A white stroke along that base half-ellipse is the snow.
- **Lights:** these are points on the cone surface. A light faces you when `viewNormal(cos a, 0, sin a)[2] > 0`. When it's on the far side, it's hidden, which is what makes the spin look real.
- **Depth order:** compare `proj(...)[2]` for the house and the tree, and draw the farther one first (the painter's algorithm).
- **Smoke:** 16 soft radial-gradient puffs. Each one's `age = (t * 0.28 + i / 16) % 1` moves it up, sideways and bigger while it fades out.

---

## Step 10: Snow: `makeInner()`, `stepInner()`, `shake()`, overlays

Snowflakes are **overlays**: single characters drawn on top of the letter layer. For each one, first clear its cell in the `text` canvas (`clearRect`) so the code letter disappears, then `fillText('*')`. That way a flake replaces a letter instead of piling on top of it.

**Snow inside the globe**, 3D physics each frame:

```js
// simplified — see stepInner() for the real code
vy -= (0.12 + 0.22 * size) * dt;                 // gravity (heavier flakes fall faster)
vx += -z * swirl * dt; vz += x * swirl * dt;     // swirl around the vertical axis
v  *= 0.965 ** (dt * 30);                        // water drag
if (|p| > 0.92) push back inside and bounce;     // the glass
if (y < mound) { rest on the snow }              // settle
```

- `swirl` fades out over about 1.6 s after each `shake()`, which gives the flakes a random, mostly upward kick.
- **Snow outside** is simple 2D: flakes fall, drift with `sin()` and wrap to the top. They're skipped where they would cover the globe or the stand.

---

## Step 11: The intro: `buildIntro()`, `pushIntroFlakes()`

1. **Targets.** Points about every 1.25 cells along the globe circle, the crescent highlight and the outline of the stand.
2. **One flake per target.** It falls from above the screen. After a random `delay`, it flies to its target:
   ```js
   const k = easeInOut((t - f.delay) / f.dur);
   x = lerp(fallX, f.tx, k) + Math.sin(k * Math.PI) * 40 * Math.sin(f.ph);  // curved path
   y = lerp(fallY, f.ty, k);
   ```
   When it lands, it turns into a code character (`0 1 { } < > /`).
3. **Reveal.** In `processCells`, each cell's colour is multiplied by `f = clamp((front - distance) / soft, 0, 1)`, where `front` grows from the globe centre. Then `f * (1 - f) * 4` peaks exactly at the edge, which draws the glowing scan ring.

---

## Step 12: Spin with the mouse

```js
const spin = dx => { thetaTarget += (dx / W) * TAU * 1.1; lastMouse = now; };
window.addEventListener('mousemove', e => spin(e.movementX || 0));
// every frame:
if (now - lastMouse > 3) thetaTarget += dt * 0.3;               // idle: slow spin
theta += (thetaTarget - theta) * (1 - Math.pow(0.004, dt));      // smooth easing
```

- **Movement, not position.** Using how far the mouse moved (`movementX`) instead of where it is means there's no left or right limit, so the globe turns a full 360°.
- **Smooth at any frame rate.** `1 - 0.004^dt` eases by the same amount per second however fast the screen refreshes.
- **Only the inside turns.** The background and the view through the glass are cached, so they stay still.
- **Snow lags behind.** The spin speed `omega` is added to the flakes' tangential velocity, so the "water" trails behind.
- **Gold studs** on the stand sit at angles `a + theta` and are visible when `cos(a + theta) > 0`. That's how you can see the stand turning.

---

## Step 13: Put it online

1. Create a **public** repository on GitHub and upload `index.html` and `snowglobe.js`.
2. Open **Settings → Pages → Deploy from a branch**, choose `main` and `/ (root)`, and click **Save**.
3. After about a minute, the site is live at `https://<your-username>.github.io/<repo-name>/`.

---

## Ideas to try next

- Change the scene: a lighthouse, a rocket or your own logo in the globe.
- Use a different text, such as a poem or your own name, instead of the source code.
- Add vertical tilt: let the mouse's Y position change `PHI`.
- Make it react to sound with the Web Audio API, so music shakes the snow.
