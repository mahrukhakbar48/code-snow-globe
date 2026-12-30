# Code Snow Globe

An animated glass snow globe drawn entirely out of code characters. Every letter on screen comes from the program's own source, so the picture is painted with the code that paints it.

**Live:** https://mahrukhakbar48.github.io/code-snow-globe/

![Snow globe made of code](docs/preview.png)

## Make your own

Two step-by-step guides:

- **[Build it with AI prompts](guide/with-prompts.md)**: 7 prompts to copy into any AI chat, with a check list after each one. No coding needed.
- **[Build it by hand](guide/by-hand.md)**: how every part works, starting from an [80-line starter](guide/starter/) ([live](https://mahrukhakbar48.github.io/code-snow-globe/guide/starter/)).

## What it does

- **Intro.** Snowflakes fall in the dark, then fly into place and outline the glass sphere and its stand. The full scene then spreads outward from the globe.
- **Scene.** It shows a night village with blurred pines, cottages and glowing windows. Inside the globe is a cottage with a smoking chimney, a pine tree with twinkling lights and a snow mound.
- **Interaction.** Moving the mouse spins the globe a full 360° in 3D, so you can see the cottage from every side. The tree, its lights and the gold studs on the stand turn with it, and the snow lags behind the spin as water would. When the mouse is still, the globe turns slowly on its own.
- **Controls:**
  - Click or tap to shake the globe.
  - Press `Space` to shake it.
  - Press `R` to replay the intro.

![Spinning the globe](docs/spin.png)

![Intro: snow forming the globe](docs/intro.png)

## How it works

The project has no images and no libraries; it uses plain canvas only.

1. The scene is drawn with simple canvas shapes into a tiny canvas where **one pixel = one character cell**. The cottage is a small 3D model that hides its back faces.
2. The cell colors go through a contrast curve.
3. The cells are scaled up to full screen and masked by a layer of glyphs taken from `snowglobe.js` itself. Each cell becomes one colored letter.
4. Snowflakes (`* + 0 1 .`), tree lights and the gold studs on the stand are drawn on top as separate characters.

## Files

| Path | What |
|---|---|
| `index.html`, `snowglobe.js` | The live web version (GitHub Pages). |
| `python/snowglobe.py` | The original Python version, which renders the globe to an MP4 video or a PNG (numpy + Pillow + ffmpeg). |

### Python renderer

```
pip install numpy pillow
python python/snowglobe.py              # snowglobe.mp4 (needs ffmpeg on PATH)
python python/snowglobe.py --still 3    # one PNG frame
python python/snowglobe.py --live       # tkinter window
```

## Run locally

```
python -m http.server
# open http://localhost:8000
```
