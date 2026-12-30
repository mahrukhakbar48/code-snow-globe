// Starter for the "build it by hand" guide.
// It is the whole rendering trick in ~80 lines: a picture made of the letters of this file.

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const FONT = '"Cascadia Code", Consolas, Menlo, monospace';

let W, H, DPR, cw, chH, fontPx, cols, rows;
let scene, sctx, mask, mctx, text, tctx;
let code = 'const snow = flakes.map(flake => flake.fall()); ';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w); c.height = Math.max(1, h);
  return [c, c.getContext('2d')];
}

// 1. measure one character cell and size every canvas
function layout() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);

  fontPx = Math.max(9, Math.min(15, Math.round(Math.min(W, H) / 86)));
  ctx.font = `bold ${fontPx}px ${FONT}`;
  cw = Math.ceil(ctx.measureText('M').width);   // cell width
  chH = Math.round(fontPx * 1.2);                // cell height
  cols = Math.ceil(W / cw); rows = Math.ceil(H / chH);

  [scene, sctx] = makeCanvas(cols, rows);              // 1 pixel = 1 character cell
  [mask, mctx] = makeCanvas(canvas.width, canvas.height); // white letters
  [text, tctx] = makeCanvas(canvas.width, canvas.height); // coloured letters
  buildMask();
}

// 2. write the source code into the grid, one character per cell, in white
function buildMask() {
  const src = code.replace(/\s+/g, ' ');
  mctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  mctx.clearRect(0, 0, W, H);
  mctx.font = `bold ${fontPx}px ${FONT}`;
  mctx.textAlign = 'center'; mctx.textBaseline = 'middle';
  mctx.fillStyle = '#fff';
  let k = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      mctx.fillText(src[k++ % src.length], c * cw + cw / 2, r * chH + chH / 2);
    }
  }
}

// 3. draw the picture with ordinary canvas shapes, in screen pixels
function drawScene(t) {
  sctx.setTransform(1 / cw, 0, 0, 1 / chH, 0, 0); // screen pixels in, cells out
  const sky = sctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#020713'); sky.addColorStop(0.6, '#12376a'); sky.addColorStop(1, '#0b1a33');
  sctx.fillStyle = sky; sctx.fillRect(0, 0, W, H);

  sctx.fillStyle = '#cfe3ff';
  sctx.beginPath();
  sctx.arc(W / 2, H * 0.45 + Math.sin(t) * 20, Math.min(W, H) * 0.3, 0, Math.PI * 2);
  sctx.fill();
}

// 4. turn the tiny picture into coloured letters
function frame(now) {
  drawScene(now / 1000);
  const fw = cols * cw * DPR, fh = rows * chH * DPR;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);

  // soft blurry copy underneath, so shapes read from far away
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = 0.5; ctx.drawImage(scene, 0, 0, fw, fh); ctx.globalAlpha = 1;

  // blocky copy, cut out by the letters
  tctx.globalCompositeOperation = 'copy'; tctx.imageSmoothingEnabled = false;
  tctx.drawImage(scene, 0, 0, fw, fh);
  tctx.globalCompositeOperation = 'destination-in';
  tctx.drawImage(mask, 0, 0);
  ctx.drawImage(text, 0, 0);

  requestAnimationFrame(frame);
}

window.addEventListener('resize', layout);
layout();
requestAnimationFrame(frame);
// paint with this very file (needs a web server: file:// blocks fetch)
fetch('starter.js').then(r => r.text()).then(t => { code = t; buildMask(); }).catch(() => {});
