// Load after hybrid-media.js. Pass manifest.frame as the last argument.
(function (root) {
  'use strict';
  const hybrid = typeof module !== 'undefined' ? require('./hybrid-media.js') : root.JACKY_HYBRID_MEDIA;
  const plates = new WeakMap();
  const stickerRims = new WeakMap();
  const papercutRims = new WeakMap();
  const mangaCache = new WeakMap();
  const neoInkCache = new WeakMap();
  const legacyPixels = new WeakMap();
  const mountedPixels = new WeakMap();

  function makeCanvas(w, h) {
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function makeDieCutRim(image, cache, fillColor, rimScale = 0.024) {
    if (cache.has(image)) return cache.get(image);
    const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
    if (!(w > 1 && h > 1)) return image;
    const pad = Math.max(8, Math.round(Math.min(w, h) * rimScale));
    const canvas = makeCanvas(w + pad * 2, h + pad * 2);
    const ctx = canvas.getContext('2d');
    const sil = makeCanvas(w, h);
    const sc = sil.getContext('2d');
    sc.drawImage(image, 0, 0);
    sc.globalCompositeOperation = 'source-in';
    sc.fillStyle = fillColor;
    sc.fillRect(0, 0, w, h);
    const steps = 16;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      ctx.drawImage(sil, pad + Math.cos(a) * pad * 0.72, pad + Math.sin(a) * pad * 0.72);
    }
    ctx.drawImage(image, pad, pad);
    cache.set(image, canvas);
    return canvas;
  }

  function stickerImage(image) {
    return makeDieCutRim(image, stickerRims, '#FFFDF8', 0.024);
  }

  function papercutImage(image) {
    return makeDieCutRim(image, papercutRims, '#F9F3E4', 0.032);
  }

  // Authentic B&W Manga 45-degree halftone screentone + Sobel ink-edge filter (deterministic, alpha-preserving).
  function mangaHalftoneImage(image) {
    if (mangaCache.has(image)) return mangaCache.get(image);
    const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
    if (!(iw > 4 && ih > 4)) return image;
    const scale = Math.min(1, 460 / Math.max(iw, ih));
    const w = Math.max(4, Math.round(iw * scale)), h = Math.max(4, Math.round(ih * scale));
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const src = imgData.data;
    const lum = new Float32Array(w * h);
    for (let i = 0, p = 0; i < src.length; i += 4, p++) {
      lum[p] = (0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]) / 255;
    }
    const cell = 5.2;
    const cos45 = 0.70710678;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        const idx = p * 4;
        const a = src[idx + 3];
        if (a < 20) { src[idx + 3] = 0; continue; }
        // Edge detection for crisp Japanese comic ink contours
        let edge = 0;
        if (x > 0 && x < w - 1 && y > 0 && y < h - 1) {
          const gx = -lum[p - w - 1] + lum[p - w + 1] - 2 * lum[p - 1] + 2 * lum[p + 1] - lum[p + w - 1] + lum[p + w + 1];
          const gy = -lum[p - w - 1] - 2 * lum[p - w] - lum[p - w + 1] + lum[p + w - 1] + 2 * lum[p + w] + lum[p + w + 1];
          edge = Math.hypot(gx, gy);
        }
        const l = lum[p];
        let ink = false;
        if (edge > 0.42 || l < 0.20) {
          ink = true;
        } else if (l < 0.80) {
          // 45-degree rotated halftone dot grid
          const rx = (x * cos45 - y * cos45) / cell;
          const ry = (x * cos45 + y * cos45) / cell;
          const fx = rx - Math.floor(rx) - 0.5;
          const fy = ry - Math.floor(ry) - 0.5;
          const dist = Math.hypot(fx, fy);
          const dotR = (0.80 - l) / 0.60 * 0.56;
          ink = dist < dotR;
        }
        if (ink) {
          src[idx] = 17; src[idx + 1] = 19; src[idx + 2] = 24;
        } else {
          src[idx] = 250; src[idx + 1] = 247; src[idx + 2] = 240;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
    mangaCache.set(image, canvas);
    return canvas;
  }

  // Warm Xuan-Paper ink-wash tonal harmonization for neo-ink-editorial (keeps 35% delicate mineral pigment).
  function neoInkImage(image) {
    if (neoInkCache.has(image)) return neoInkCache.get(image);
    const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
    if (!(iw > 4 && ih > 4)) return image;
    const scale = Math.min(1, 640 / Math.max(iw, ih));
    const w = Math.max(4, Math.round(iw * scale)), h = Math.max(4, Math.round(ih * scale));
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 12) continue;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      // Map luminance onto warm ink-wash tonal ramp (#1F1E1C -> #F4EFE4)
      const t = Math.pow(l / 255, 0.96);
      const ir = 31 + (244 - 31) * t;
      const ig = 30 + (239 - 30) * t;
      const ib = 28 + (228 - 28) * t;
      d[i] = Math.round(ir * 0.62 + r * 0.38);
      d[i + 1] = Math.round(ig * 0.62 + g * 0.38);
      d[i + 2] = Math.round(ib * 0.62 + b * 0.38);
    }
    ctx.putImageData(imgData, 0, 0);
    neoInkCache.set(image, canvas);
    return canvas;
  }
  function pixelImage(image, mounted) {
    const cache = mounted ? mountedPixels : legacyPixels;
    if (cache.has(image)) return cache.get(image);
    const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
    const scale = Math.min(1, 192 / Math.max(w, h));
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    // Average sensor noise before palette reduction. Final enlargement stays nearest-neighbor.
    ctx.imageSmoothingEnabled = Boolean(mounted);
    if (mounted) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    pixels.data.forEach((v, i, data) => {
      if (i % 4 !== 3) data[i] = Math.round(v / 51) * 51;
    });
    ctx.putImageData(pixels, 0, 0);
    cache.set(image, canvas);
    return canvas;
  }

  function drawSubjectFrame(ctx, rect, image, {style = 'neutral', ...options} = {}) {
    ctx.save();
    try {
      if (options.mounted && style === 'pixel-rpg-quest') {
        const snap = n => Math.round(n / 4) * 4;
        rect = {x: snap(rect.x), y: snap(rect.y), w: snap(rect.w), h: snap(rect.h)};
        options.grid = 4;
      }
      const {x, y, w, h} = rect;
      if (!Object.hasOwn(hybrid.STYLE_THEMES, style)) {
        ctx.fillStyle = '#f5f5f3';
        ctx.fillRect(x, y, w, h);
        const t = hybrid.computeMediaTransform(rect, image.naturalWidth || image.width,
          image.naturalHeight || image.height, {fit: 'contain'});
        ctx.drawImage(image, t.drawX, t.drawY, t.drawW, t.drawH);
        return {style: 'neutral', transform: t};
      }
      if (style === 'pixel-rpg-quest') {
        ctx.imageSmoothingEnabled = false;
        image = pixelImage(image, options.mounted);
      }
      if (options.mounted && style === 'paper-blue-sketch' && options.stickerRim !== false) {
        image = stickerImage(image);
      }
      if (options.mounted && style === 'retro-papercut' && options.papercutRim !== false) {
        image = papercutImage(image);
      }
      if (options.mounted && style === 'manga-halftone' && options.halftone !== false) {
        image = mangaHalftoneImage(image);
      }
      if (options.mounted && style === 'neo-ink-editorial' && options.inkWash !== false) {
        image = neoInkImage(image);
      }
      if (options.mounted && style === 'os-pop-collage') options.barHeight ??= 72;
      if (options.mounted && style === 'surreal-collage') {
        // Two ink plates from the same alpha mask, offset in object space.
        if (!plates.has(image)) {
          plates.set(image, ['#2940d3', '#d93860'].map(color => {
            const layer = document.createElement('canvas');
            layer.width = image.naturalWidth || image.width;
            layer.height = image.naturalHeight || image.height;
            const pen = layer.getContext('2d');
            pen.drawImage(image, 0, 0);
            pen.globalCompositeOperation = 'source-in';
            pen.fillStyle = color;
            pen.fillRect(0, 0, layer.width, layer.height);
            return layer;
          }));
        }
        options.plates = plates.get(image);
      }
      if (style === 'retro-papercut') {
        const pad = Math.min(w, h) * 0.045;
        ctx.fillStyle = '#fff9ee';
        ctx.fillRect(x - pad, y - pad, w + pad * 2, h + pad * 2);
      }
      return hybrid.drawMediaFrame(ctx, rect, image, style, {
        chrome: style === 'os-pop-collage' ? 'window' : 'none', fit: 'contain', ...options,
      });
    } finally { ctx.restore(); }
  }
  if (typeof module !== 'undefined') module.exports = {drawSubjectFrame};
  else root.drawSubjectFrame = drawSubjectFrame;
})(globalThis);
