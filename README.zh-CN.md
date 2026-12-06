# 像素泡泡 Pixel Bubbles

[English](README.md) | 简体中文

一个 WebGL2 吹泡泡玩具：真 3D 薄膜泡泡以低分辨率渲染再像素化。泡泡会折射身后的像素背景，表面是分级量化的干涉虹彩。

## 运行

```bash
python3 -m http.server 5178
```

打开 <http://localhost:5178/>。玩具本身不需要构建，也没有依赖。

## 操作

- **先蘸、再吹**：把工具头伸进底部的罐子里蘸一下，再按住鼠标或空格吹，按得越久越大，松开放飞。再去蘸另一罐会把两种配方混在一起
- `1`–`4` / 滚轮：换工具（吸管、大圆环、连珠花洒、星星魔杖）
- 右键：戳破 · `X`：全部戳破
- `B` / `V`：下一个 / 上一个背景 · `G`：背景柔化
- `M`：声音 · `D`：自动演示 · `L`：中英文切换

网址参数：`?scene=0..4`、`?soft=0..1`、`?music=synth`、`?layout=square`（480×480）、`?lang=zh`。

## 内容

- 12 种泡泡水配方，从经典皂液到黑欧泊、极光、银河（[src/film.js](src/film.js)）
- 4 种工具（[src/paint.js](src/paint.js)）
- 5 个代码绘制的场景，没有图片素材（[src/scenes.js](src/scenes.js)）
- WebAudio 程序合成的配乐和音效（[src/audio.js](src/audio.js)）。想用自己的曲子，放到 `assets/audio/natsu.m4a`（见 [assets/audio/README.md](assets/audio/README.md)）

## 原理

画面以 480×270 渲染，再用临近采样整数倍放大。每个泡泡是一个可形变的 SDF 球壳，逐像素光线步进；前后两层膜的光程差去查各配方的色表，再量化成平涂色带，只在色带边界做很窄的 Bayer 抖动。后处理用 id 缓冲描出像素轮廓。物理在 [src/sim.js](src/sim.js)，渲染在 [src/shaders.js](src/shaders.js)。

## 测试

```bash
node tools/smoke.mjs
```

## 许可

[MIT](LICENSE)
