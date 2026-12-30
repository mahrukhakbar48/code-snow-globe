# Build it with AI prompts

This guide rebuilds the Code Snow Globe with an AI chat assistant, using 7 prompts in a row. You do not need to write code. You copy each prompt, paste the answer into files and check the result before you move on.

**[Live demo](https://mahrukhakbar48.github.io/code-snow-globe/)** · Want to write the code yourself? See **[Build it by hand](by-hand.md)**.

---

## What you need

| Tool | Why | Free? |
|---|---|---|
| An AI chat (Claude, ChatGPT, Gemini, …) | Writes the code | Free tier works |
| [VS Code](https://code.visualstudio.com/) + the **Live Server** extension | Edit files and preview them | Yes |
| A GitHub account | Puts the site online | Yes |

**How to work:**
- **Use one conversation for all 7 prompts.** Each prompt builds on the code from the one before.
- **Ask for complete files, not snippets.** Replace the whole file each time; that's simpler than editing parts of it.
- **If an answer stops halfway** (common on free tiers), send: `Continue exactly where you stopped.` Then paste the two parts together.
- **If the AI seems to forget the code,** paste your current `snowglobe.js` back into the chat before the next prompt.
- **Preview with Live Server.** Right-click `index.html` and choose **Open with Live Server**. Double-clicking the file won't work, because the page loads its own source code with `fetch` and browsers block that for `file://` pages.

Create a folder called `code-snow-globe` with two empty files, `index.html` and `snowglobe.js`. Then start.

---

## Prompt 1: the code-letter engine

This is the core trick: draw a picture, then turn every "pixel" into a letter of the program's own source code.

```text
Build a web page with exactly two files: index.html and snowglobe.js. Plain JavaScript, no libraries, no build step.

index.html: a full-screen black canvas (id "c") that fills the window, no scrollbars, and loads snowglobe.js.

snowglobe.js, wrapped in an IIFE with 'use strict':
1. The screen is a grid of monospace character cells. Font: bold, size = clamp(round(min(width,height)/86), 9, 15) px, family "Cascadia Code", Consolas, Menlo, monospace. Cell width = ceil(measureText('M').width), cell height = round(fontSize*1.2). Support devicePixelRatio (max 2). Rebuild everything on window resize.
2. A tiny offscreen "scene" canvas of size cols x rows, where ONE PIXEL = ONE CHARACTER CELL. Draw the scene into it using normal canvas shapes in screen-pixel coordinates by setting setTransform(1/cellW, 0, 0, 1/cellH, 0, 0).
3. A full-size "mask" canvas: fill the grid row by row with white characters taken from this program's own source code (fetch('snowglobe.js'), collapse all whitespace to single spaces, draw spaces as '.' at 35% alpha). Use a short fallback string until the fetch finishes.
4. Every frame:
   a) Read the scene canvas pixels with getImageData and apply a contrast curve per cell: lum = max(r,g,b); newColor = color / lum * lum^1.7 * 2.5. Put the result into an "fx" canvas. Also make a "bloom" copy that keeps only bright cells (lum above 0.6).
   b) On the main canvas: black background, then the raw scene scaled up WITH smoothing at 50% alpha (a soft underlay), then a "text" canvas made by drawing fx scaled up WITHOUT smoothing ('copy') and then the mask with 'destination-in', so every cell becomes a coloured letter, then the bloom scaled up with 'lighter' at 40% alpha.
5. For testing, the scene is a vertical night-sky gradient (#020713 -> #12376a -> #0b1a33) with a big pale-blue circle in the centre.

Give me both complete files.
```

**Check:**
- [ ] The whole screen is made of tiny letters, and the letters are the JavaScript code itself.
- [ ] You can see a big circle, formed by brighter letters.
- [ ] Resizing the window redraws everything sharply.

**If it's broken:** `The page is black / I see an error in the console: <paste the error>. Fix it and send the full snowglobe.js.`

---

## Prompt 2: the night village background

```text
Now replace the test scene with a night village background. Keep the engine exactly as it is.

- Sky: vertical gradient #020713 -> #061a3a -> #12376a -> #0b1a33, plus a soft blue haze glow around 62% of the height.
- 18 soft "bokeh" light circles (radial gradients, mostly cool blue, some warm orange) in the upper part of the sky.
- Pine forest: three depth layers of triangle pine trees across the whole width, bases around 60-72% of the height, farther layers lighter and smaller, each tree with a few short light strokes as snow on the branches.
- Four small cottages, two on the far left and two on the far right: dark walls, pale snowy triangle roofs, warm glowing windows (#ffc56a with an orange radial glow).
- Snowy ground from about 69% of the height down, with a gently wavy top edge, gradient #4d6690 -> #152542.
- Use a seeded random generator (mulberry32) so the village looks the same on every visit.
- The background never moves. Draw it ONCE into a cached cell-sized canvas when the layout is built, and copy that canvas into the scene each frame.

Send the full snowglobe.js.
```

**Check:**
- [ ] You can make out pines, cottages with glowing windows and snowy ground, all made of letters.
- [ ] The village looks the same after a refresh.
- [ ] The centre of the screen is mostly empty; the globe will go there.

---

## Prompt 3: the glass globe and its stand

```text
Add a glass snow globe in the middle, still drawn into the same scene canvas.

- Globe centre: (width/2, height*0.43). Radius R = min(width*0.36, height*0.335).
- Inside the glass (clip to the circle): the background again, magnified 1.28x around the globe centre and darkened with a radial tint rgba(2,10,30,0.45) -> rgba(2,8,26,0.75). Add this to the cached static canvas too.
- A 3D camera, used for everything inside the globe from now on. Globe-local units: sphere radius 1, y up, z towards the viewer. A rotation angle `theta` around the vertical axis (0 for now) and a fixed downward tilt PHI = 0.24 rad. Write proj(x, y, z) that rotates by theta, tilts by PHI and returns [screenX, screenY, depth] with an orthographic projection.
- The stand cuts the sphere at y = -0.62. Draw a white-to-blue snow mound as an ellipse at that height.
- Glass on top: a fresnel rim (radial gradient, transparent -> light blue at the edge), a thin bright outline, a big white crescent highlight along the top (arc with a horizontal fading gradient) and a small glint at the lower right.
- Stand: a dark navy cylinder that gets wider towards the bottom. The top is the cut ellipse, the bottom is a wider ellipse 0.6R lower. Use a horizontal gradient with a light highlight stripe on the left, a light-blue rim along the top front edge, a darker base plate and a soft shadow on the ground.

Send the full snowglobe.js.
```

**Check:**
- [ ] A big glass ball with a bright edge and a curved highlight on top.
- [ ] A dark stand under it with a highlight stripe.
- [ ] Through the glass, the village looks bigger and darker.

---

## Prompt 4: the 3D cottage and tree

```text
Add a little 3D scene inside the globe on top of the snow mound, drawn with proj().

Cottage:
- Build it from polygons in house-local coordinates. Walls are 0.46 wide, 0.34 deep and 0.22 high; the ridge is 0.17 above the walls; the roof overhangs by 0.045. Scale it by 1.35, place it at x=0.19, z=-0.06 and turn it by yaw -0.55.
- Faces: front and back walls with a triangle gable (pentagon), two side walls, two snowy white roof panels, thick snow edges on the gable ends, and a brick chimney (4 sides plus a snowy top).
- Details drawn on the faces: glowing warm windows on every wall, a red door and a small window in the front gable.
- Each face has an outward normal. Rotate it like the vertices, skip faces that point away from the camera (back-face culling), and shade with a fixed light direction (-0.5, 0.55, 0.68) in view space. Windows are not shaded; they glow and flicker slightly.
- Draw order: walls, then roofs, then the chimney.

Tree:
- A pine at x=-0.43, z=0.16 with three cone tiers (bottom, top, radius): (0, 0.31, 0.27), (0.18, 0.49, 0.21), (0.35, 0.69, 0.14).
- Draw each tier as a triangle plus the lower half of an ellipse, with a green horizontal gradient and a white snow rim along the bottom.
- Add a small trunk and a golden glowing star on top.

Also:
- Draw whichever of the house and the tree is farther away first.
- Smoke: 16 soft puffs rising from the chimney top and drifting left, growing and fading, clipped to the glass.
- Tree lights: 22 points on the cone surface, drawn as coloured 'o' characters that twinkle. A light is hidden when it is on the far side of the tree.
- Add a way to draw single characters on top of the letter layer ("overlays"): for each overlay, clear its cell in the text canvas first, then draw the character in its own colour.

Send the full snowglobe.js.
```

**Check:**
- [ ] A small cottage with a snowy roof, a chimney, glowing windows and a red door.
- [ ] A green pine tree with a star and twinkling `o` lights.
- [ ] Smoke rises from the chimney.
- [ ] Temporarily set `theta = 1.5`: you should now see the side of the house. Set it back afterwards.

---

## Prompt 5: snow inside and outside

```text
Add snow made of characters: * + 0 1 .

Inside the globe (3D):
- 340 flakes with 3D positions and velocities in globe units.
- Each frame:
  - gravity of 0.12 to 0.34 depending on flake size;
  - a little random jitter and drag (0.965 per 1/30 s);
  - a swirl around the vertical axis that fades out over about 1.6 s after a shake;
  - keep flakes inside a sphere of radius 0.92 (push them back and bounce);
  - flakes that reach the snow mound stop and rest there.
- Project each flake with proj() and draw it as an overlay character. Flakes nearer the viewer are brighter.
- shake(): give every flake a random burst, mostly upward. Click or tap shakes the globe, and so does the Space key.

Outside the globe (2D):
- About width*height/3800 flakes falling across the screen at different speeds, with a gentle side-to-side drift. They wrap around to the top.
- Don't draw them in front of the glass ball or the stand (they are behind it).

Send the full snowglobe.js.
```

**Check:**
- [ ] Snow falls everywhere outside the globe.
- [ ] A click makes the snow inside burst up and swirl, then settle on the mound.

---

## Prompt 6: the intro (snow forms the globe)

```text
Add an intro animation that plays when the page loads:

- 0 to ~2 s: the screen is black, only falling snow characters.
- Make target points every ~1.25 cells along the globe circle, the crescent highlight, the stand's top ellipse, its two sides and its bottom front arc.
- Give every target its own flake that starts above the screen and falls. After a random delay between 0.9 and 3 s, it flies to its target with an ease-in-out curve over about 1.4 s, curving a little to one side. When it lands, it turns into one of the characters 0 1 { } < > / * ; and gently pulses. Together they draw the outline of the globe.
- At 4.3 s: reveal the real scene with a circular wipe from the globe centre over 2.2 s, with a bright blue scan ring at the edge of the wipe. Do the wipe in the per-cell contrast loop by multiplying each cell's colour by its reveal amount. Fade out the outline flakes during the reveal.
- 0.4 s after the reveal starts, shake the globe once, so the snow bursts up.
- Pressing R replays the intro.
- Add a small hint at the bottom centre: "move the mouse to spin the globe · click to shake · R to replay". Fade it in after the intro and out again about 8 s later.

Send the full snowglobe.js and index.html.
```

**Check:**
- [ ] Refresh: snow falls, then flies together into the outline of a globe on a stand.
- [ ] The scene appears with a glowing ring that grows from the globe.
- [ ] R plays the intro again.

---

## Prompt 7: spin the globe a full 360° with the mouse

```text
Make the globe spin with the mouse, all the way round:

- Mouse movement adds rotation: thetaTarget += (movementX / width) * 2*PI * 1.1. So one sweep across the screen is about one full turn, with no limit.
- Smoothly ease theta towards thetaTarget every frame.
- If the mouse hasn't moved for 3 s, slowly keep spinning (thetaTarget += 0.3 * dt).
- Touch: the same thing with touchmove deltas.
- Ignore the mouse until the intro reveal starts.
- The snow should lag behind the spin like water: add the spin speed (clamped to ±3 rad/s) as a tangential push to the inner flakes.
- The background and the view through the glass must NOT move. Only the things inside the globe and the stand turn.
- Add two rings of small gold studs around the stand that turn with theta (a point at angle a + theta is visible when cos(a + theta) > 0). Draw them as gold glows plus '*' and 'o' characters, so you can see the stand turning.

Send the full snowglobe.js.
```

**Check:**
- [ ] Moving the mouse to the right keeps turning the globe, and you see the back of the cottage.
- [ ] The tree goes round the house, and its far-side lights disappear.
- [ ] The gold studs slide around the stand.
- [ ] The background stays perfectly still.

---

## Put it online (GitHub Pages)

You don't need any command line for this:

1. On GitHub, click **New repository**. Give it a name such as `code-snow-globe`, make it **Public** and create it.
2. Click **uploading an existing file** and drag in `index.html` and `snowglobe.js`. Then click **Commit changes**.
3. Open **Settings → Pages**. Under **Source**, pick **Deploy from a branch**, choose branch `main` and folder `/ (root)`, and click **Save**.
4. Wait about a minute and refresh the Pages settings page. Your link appears there: `https://<your-username>.github.io/code-snow-globe/`.

---

## Fixing things: a prompt template

When something looks wrong, a screenshot helps the AI more than a description alone:

```text
Here is a screenshot of the current result. Problem: <what you see>.
What I expected: <what should happen>.
Keep everything else the same and send the full snowglobe.js.
```

Common fixes:

| Problem | Ask for |
|---|---|
| Picture too dark or muddy | "Raise the underlay alpha and the contrast gain, and make the house brighter." |
| Letters too small or too big | "Change the font size formula to min(width,height)/70." |
| Slow on my laptop | "Cache everything that doesn't move, and reduce the number of outside snowflakes." |
| Page is blank, no errors | Make sure you opened it with Live Server, not by double-clicking. |
