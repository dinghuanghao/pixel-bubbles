# Pixel Bubbles

English | [简体中文](README.zh-CN.md)

A WebGL2 soap-bubble toy with real 3D thin-film bubbles rendered at low resolution and pixelated. Bubbles refract the pixel-art scene behind them and shimmer with quantized interference colors.

## Run

```bash
python3 -m http.server 5178
```

Open <http://localhost:5178/>. No build step and no dependencies for the toy itself.

## Controls

- **Dip, then blow**: dip the tool into a jar at the bottom, then hold the mouse button or Space to blow. Hold longer for a bigger bubble, then release to let it go. Dipping into a second jar mixes the recipes.
- `1`–`4` / scroll: switch tools (straw, big ring, bubble shower, star wand)
- Right-click: pop · `X`: pop all
- `B` / `V`: next / previous scene · `G`: soften the background
- `M`: sound · `D`: auto demo · `L`: switch between English and Chinese

URL parameters: `?scene=0..4`, `?soft=0..1`, `?music=synth`, `?layout=square` (480×480), `?lang=zh`.

## What's inside

- 12 bubble recipes, from classic soap film to opal, aurora and galaxy ([src/film.js](src/film.js))
- 4 tools ([src/paint.js](src/paint.js))
- 5 code-drawn scenes, no image assets ([src/scenes.js](src/scenes.js))
- Procedural music and sound effects in WebAudio ([src/audio.js](src/audio.js)). To use your own track, put it at `assets/audio/natsu.m4a` (see [assets/audio/README.md](assets/audio/README.md))

## How it works

The scene renders at 480×270 and is scaled up with nearest-neighbor sampling. Each bubble is ray-marched as a deformable SDF shell. The optical path difference of its front and back films is looked up in a per-recipe color table, then quantized into flat color bands with narrow Bayer dithering at the edges. A post pass adds pixel outlines from an ID buffer. Physics lives in [src/sim.js](src/sim.js), rendering in [src/shaders.js](src/shaders.js).

## Test

```bash
node tools/smoke.mjs
```

## License

[MIT](LICENSE)
