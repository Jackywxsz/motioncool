/* 深林纸雕剧场（Paper Diorama Theater · library/styles/retro-papercut/engine.js）
 *
 * 原创手工纸雕剧场运行时底座：
 *   - 原创深林纸雕色板：棉白暖纸 #F5EFE4 / 叠层米卡 #E7DCCB / 牛皮厚纸 #D8C3A5 / 画纸高光 #FBF7F0
 *     深松绿 #1B4332 / 森林翠绿 #2D6A4F / 火漆珊瑚红 #C84B31 / 孔雀钴青 #1F6F78 / 琥珀金黄 #E2A03F
 *   - 12fps 手工定格步进（stepTime）与确定性微抖（jitter）
 *   - 多层纸雕剧场拱门与折扇视差背景（drawDioramaBackdrop / drawPaperFanLayer）
 *   - 3 大专属纸艺物理原语：
 *       1) drawOrigamiFoldCard(ctx, rect, opts)   立体折纸翻折展开
 *       2) drawPaperSlotReveal(ctx, rect, opts)   纸雕卡槽抽拉滑出
 *       3) drawWaxSealBadge(ctx, cx, cy, text, opts) 火漆印章定格压落
 *   - 3 种纸雕专属转场：arch-curtain / fan-fold-sweep / slot-slide-cut（同种不连 3 次）
 *   - 兼容四态角色插槽（yazai / neutral / custom / none）、character-acting.js 与 mechanisms.js
 *
 * 工程红线：零外部依赖、零 ctx.strokeText、零 Math.random()、严格等比刚体缩放、跨序 seek(t) 确定性 3/3。
 */
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const STEP_FPS = 12;
  const SUBTITLE_SAFE_BOTTOM = 172;
  const TRANSITION_KINDS = Object.freeze([
    'arch-curtain',
    'fan-fold-sweep',
    'slot-slide-cut',
  ]);

  /* ---------------- 1. 原创深林纸雕色板与字体栈 ---------------- */
  const PALETTE = Object.freeze({
    paper: '#F5EFE4',
    paperCard: '#E7DCCB',
    kraft: '#D8C3A5',
    paperHi: '#FBF7F0',
    forestDark: '#1B4332',
    forestMid: '#2D6A4F',
    accentA: '#C84B31',
    accentB: '#1F6F78',
    amber: '#E2A03F',
    ink: '#1C1917',
    muted: '#665B50',
    crease: '#B9AB99',
    leaf: '#52796F',
    shadow: '#2A2118',
    shadowRgba: 'rgba(42,33,24,0.28)',
  });

  const FONTS = Object.freeze({
    display: '"Songti SC", "PingFang SC", "Xiaolai", serif',
    heading: '"PingFang SC", "Hiragino Sans GB", "Xiaolai", sans-serif',
    body: '"PingFang SC", "Hiragino Sans GB", "Xiaolai", sans-serif',
    label: '"DIN Condensed", "Excalifont", "PingFang SC", sans-serif',
    subtitle: '"PingFang SC", "Hiragino Sans GB", "Xiaolai", sans-serif',
  });

  const HIGHLIGHTS = Object.freeze({
    A: Object.freeze({bg: PALETTE.accentA, fg: PALETTE.paperHi, name: '火漆珊瑚红'}),
    B: Object.freeze({bg: PALETTE.accentB, fg: PALETTE.paperHi, name: '孔雀钴青'}),
    emphasis: Object.freeze({bg: PALETTE.amber, fg: PALETTE.ink, name: '琥珀金黄'}),
  });

  /* ---------------- 2. 三画幅预设兼容（h / h43 / v34） ---------------- */
  const FALLBACK_FORMATS = Object.freeze({
    h: Object.freeze({id: 'h', alias: '16:9', w: 1920, h: 1080, subTop: 908, subH: 172, safe: Object.freeze({x: 80, y: 56, w: 1760, h: 832}), focal: Object.freeze({x: 960, y: 455})}),
    h43: Object.freeze({id: 'h43', alias: '4:3', w: 1440, h: 1080, subTop: 908, subH: 172, safe: Object.freeze({x: 64, y: 56, w: 1312, h: 832}), focal: Object.freeze({x: 720, y: 455})}),
    v34: Object.freeze({id: 'v34', alias: '3:4', w: 1080, h: 1440, subTop: 1236, subH: 204, safe: Object.freeze({x: 56, y: 76, w: 968, h: 1132}), focal: Object.freeze({x: 540, y: 620})}),
  });

  function getFmtHelper() {
    if (root && root.JACKY_FORMAT) return root.JACKY_FORMAT;
    if (typeof require === 'function') {
      try { return require('../_shared/format.js'); } catch { /* ignore */ }
    }
    return null;
  }

  const FMT = getFmtHelper();
  const FORMAT_PRESETS = FMT ? FMT.FORMAT_PRESETS : FALLBACK_FORMATS;

  function resolveRatio(input) {
    if (FMT && typeof FMT.resolveRatio === 'function') return FMT.resolveRatio(input);
    const k = String(input || 'h').trim().toLowerCase();
    if (k === '4:3' || k === 'h43' || k === '4x3') return 'h43';
    if (k === '3:4' || k === 'v34' || k === '3x4') return 'v34';
    return 'h';
  }

  function getFormatPreset(ratio) {
    if (FMT && typeof FMT.getFormatPreset === 'function') return FMT.getFormatPreset(ratio);
    return FORMAT_PRESETS[resolveRatio(ratio)] || FALLBACK_FORMATS.h;
  }

  function resolvePageFormat(search) {
    if (FMT && typeof FMT.resolvePageFormat === 'function') return FMT.resolvePageFormat(search);
    const s = typeof search === 'string' ? search : (typeof location !== 'undefined' && location ? location.search : '');
    const p = new URLSearchParams(s);
    return getFormatPreset(p.get('ratio') || 'h');
  }

  function applyPageFormat(preset, canvasEl) {
    if (FMT && typeof FMT.applyPageFormat === 'function') return FMT.applyPageFormat(preset, canvasEl);
    const pr = preset || FALLBACK_FORMATS.h;
    if (canvasEl) {
      canvasEl.width = pr.w;
      canvasEl.height = pr.h;
    }
    return pr;
  }

  /* ---------------- 3. 确定性数学、12fps 定格与缓动 ---------------- */
  function clamp(v, lo = 0, hi = 1) {
    return Math.max(lo, Math.min(hi, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function prog(t, t0, dur) {
    return clamp((t - t0) / Math.max(1e-4, dur), 0, 1);
  }

  function deg(d) {
    return (d * Math.PI) / 180;
  }

  function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  function mulberry32(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const ease = Object.freeze({
    linear: (t) => clamp(t),
    outCubic: (t) => 1 - Math.pow(1 - clamp(t), 3),
    inOutCubic: (t) => {
      const k = clamp(t);
      return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    },
    outBack: (t, s = 1.45) => {
      const k = clamp(t) - 1;
      return 1 + (s + 1) * k * k * k + s * k * k;
    },
    outQuart: (t) => 1 - Math.pow(1 - clamp(t), 4),
  });

  function hexToRgb(hex) {
    const h = String(hex || '#1C1917').replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(full, 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgba(hex, a = 1) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r},${g},${b},${clamp(a, 0, 1)})`;
  }

  /** 12fps 手工定格时间步进（同帧格内完全静止，跨格干脆切换）。 */
  function stepTime(t, fps = STEP_FPS) {
    const f = Math.max(1, Number(fps) || STEP_FPS);
    const val = Math.max(0, Number(t) || 0);
    return Math.floor(val * f) / f;
  }

  /** 定格微抖（严格按 12fps 离散格确定性计算）。 */
  function jitter(t, seed = 1, amp = 1.1) {
    const tick = Math.floor(stepTime(t) * STEP_FPS);
    const h1 = hash(tick * 13.7 + seed * 41.3) - 0.5;
    const h2 = hash(tick * 29.1 + seed * 73.9) - 0.5;
    const h3 = hash(tick * 53.3 + seed * 19.7) - 0.5;
    return {
      dx: h1 * 2 * amp,
      dy: h2 * 2 * amp,
      rot: h3 * 0.016 * amp,
    };
  }

  function sway(t, freq = 1.2, amp = 0.025, phase = 0) {
    return Math.sin(stepTime(t) * freq * TAU + phase) * amp;
  }

  function shake(t, t0, dur = 0.24, amp = 7) {
    const dt = t - t0;
    if (dt < 0 || dt > dur) return {dx: 0, dy: 0};
    const decay = Math.exp(-8 * (dt / dur));
    const tick = Math.floor(dt * 30);
    return {
      dx: (hash(tick * 17.1 + t0 * 9.3) - 0.5) * 2 * amp * decay,
      dy: (hash(tick * 31.7 + t0 * 5.7) - 0.5) * 2 * amp * decay,
    };
  }

  /** 火漆/纸片定格压落曲线（替代旧同名函数）。 */
  function stampImpact(t, t0, dur = 0.28, overshoot = 0.2) {
    const p = prog(stepTime(t), t0, dur);
    if (p <= 0) return {scale: 1 + overshoot, alpha: 0, lift: 22, p: 0};
    const k = ease.outBack(p, 1.35);
    return {
      scale: lerp(1 + overshoot, 1, clamp(k, 0, 1.08)),
      alpha: clamp(p * 3.5, 0, 1),
      lift: lerp(22, 0, ease.outCubic(p)),
      p,
    };
  }

  /** 折纸展开 / 卡槽抽拉进度曲线（替代旧同名函数）。 */
  function unfoldReveal(t, t0, dur = 0.42) {
    const p = prog(stepTime(t), t0, dur);
    return ease.outCubic(p);
  }

  /* ---------------- 4. 图形路径与字体辅助（严格零 strokeText） ---------------- */
  function resetCtx(ctx) {
    if (!ctx) return;
    ctx.setTransform?.(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
  }

  function roundedRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(Math.abs(r), Math.abs(w) * 0.5, Math.abs(h) * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  /** 生成手工纸雕微起伏轮廓点集（完全原创实现）。 */
  function craftPaperContour(w, h, seed = 1, jag = 1.6) {
    const rnd = mulberry32(seed);
    const pts = [];
    const step = 36;
    const addEdge = (x1, y1, x2, y2) => {
      const dist = Math.hypot(x2 - x1, y2 - y1);
      const n = Math.max(2, Math.round(dist / step));
      const nx = -(y2 - y1) / (dist || 1);
      const ny = (x2 - x1) / (dist || 1);
      for (let i = 0; i < n; i++) {
        const u = i / n;
        const offset = i === 0 ? 0 : (rnd() - 0.5) * 2 * jag;
        pts.push([lerp(x1, x2, u) + nx * offset, lerp(y1, y2, u) + ny * offset]);
      }
    };
    addEdge(0, 0, w, 0);
    addEdge(w, 0, w, h);
    addEdge(w, h, 0, h);
    addEdge(0, h, 0, 0);
    return pts;
  }

  function traceContourPath(ctx, pts, ox = 0, oy = 0) {
    if (!pts || !pts.length) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0] + ox, pts[i][1] + oy);
    }
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxW, maxLines = 3) {
    const raw = String(text || '').trim();
    if (!raw) return [];
    const lines = [];
    let cur = '';
    for (const ch of raw) {
      if (ch === '\n') {
        lines.push(cur);
        cur = '';
        continue;
      }
      const next = cur + ch;
      const w = typeof ctx.measureText === 'function' ? ctx.measureText(next).width : next.length * 24;
      if (w > maxW && cur) {
        lines.push(cur);
        cur = ch;
        if (lines.length >= maxLines) break;
      } else {
        cur = next;
      }
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    return lines;
  }

  /* ---------------- 5. 多层纸雕剧场拱门与折扇背景 ---------------- */
  /** 绘制折叠纸扇纹饰（带放射折痕与暖纸高光）。 */
  function drawPaperFanLayer(ctx, cx, cy, outerR, startAng, endAng, opts = {}) {
    const pleats = Math.max(5, Number(opts.pleats) || 9);
    const fillA = opts.fillA || PALETTE.forestMid;
    const fillB = opts.fillB || PALETTE.forestDark;
    const rim = opts.rim || PALETTE.paperHi;
    const innerR = outerR * (opts.innerRatio ?? 0.24);
    const step = (endAng - startAng) / pleats;

    ctx.save();
    // 暖褐投影
    ctx.save();
    ctx.translate(4, 10);
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, startAng, endAng);
    ctx.arc(cx, cy, innerR, endAng, startAng, true);
    ctx.closePath();
    ctx.fillStyle = PALETTE.shadowRgba;
    ctx.fill();
    ctx.restore();

    // 逐片折扇明暗交替（表现刀刻压痕立体感）
    for (let i = 0; i < pleats; i++) {
      const a0 = startAng + i * step;
      const a1 = a0 + step;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a0) * innerR, cy + Math.sin(a0) * innerR);
      ctx.lineTo(cx + Math.cos(a0) * outerR, cy + Math.sin(a0) * outerR);
      ctx.lineTo(cx + Math.cos(a1) * outerR, cy + Math.sin(a1) * outerR);
      ctx.lineTo(cx + Math.cos(a1) * innerR, cy + Math.sin(a1) * innerR);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? fillA : fillB;
      ctx.fill();
      // 折痕刀刻亮脊
      ctx.strokeStyle = rgba(rim, i % 2 === 0 ? 0.36 : 0.14);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a0) * innerR, cy + Math.sin(a0) * innerR);
      ctx.lineTo(cx + Math.cos(a0) * outerR, cy + Math.sin(a0) * outerR);
      ctx.stroke();
    }

    // 中心纸铆钉环
    ctx.beginPath();
    ctx.arc(cx, cy, innerR * 0.92, startAng, endAng);
    ctx.lineTo(cx, cy);
    ctx.closePath();
    ctx.fillStyle = opts.hubColor || PALETTE.amber;
    ctx.fill();
    ctx.restore();
  }

  /**
   * 绘制深林纸雕剧场多层拱门与棉白纸纤维背景（drawDioramaBackdrop）。
   * 含：棉白暖纸底 + 细腻纸纤维 + 两层深松绿/森林翠绿纸雕拱门帘幕 + 角落立体折扇 + 缓慢飘落折纸屑。
   */
  function drawDioramaBackdrop(ctx, t = 0, opts = {}) {
    if (!ctx) return null;
    const W = Number(opts.width) || (ctx.canvas && ctx.canvas.width) || 1920;
    const H = Number(opts.height) || (ctx.canvas && ctx.canvas.height) || 1080;
    const st = stepTime(t);
    const swayX = Math.sin(st * 0.75) * 10;
    const swayY = Math.cos(st * 0.55) * 5;
    const isPortrait = H > W;

    ctx.save();
    // 1) 棉白暖纸底板
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(0, 0, W, H);

    // 柔和米卡纸中心剧场光晕（层次递进，绝无平死感）
    if (typeof ctx.createRadialGradient === 'function') {
      const g = ctx.createRadialGradient(W * 0.5, H * 0.42, W * 0.08, W * 0.5, H * 0.45, Math.max(W, H) * 0.68);
      g.addColorStop(0, PALETTE.paperHi);
      g.addColorStop(0.58, PALETTE.paper);
      g.addColorStop(1, PALETTE.paperCard);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 确定性手工纸纤维细点与横纹压痕
    ctx.strokeStyle = rgba(PALETTE.crease, 0.24);
    ctx.lineWidth = 1;
    for (let i = 0; i < 28; i++) {
      const fx = hash(i * 19.3 + 7) * W;
      const fy = hash(i * 41.7 + 13) * H;
      const fl = 14 + hash(i * 7.1) * 28;
      const fa = (hash(i * 11.9) - 0.5) * 0.6;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + Math.cos(fa) * fl, fy + Math.sin(fa) * fl);
      ctx.stroke();
    }

    // 2) 中景牛皮厚纸折扇（左右下角，呼应剧场层次）
    const fanR = isPortrait ? W * 0.24 : H * 0.27;
    drawPaperFanLayer(ctx, W * 0.06 + swayX * 0.5, H * 0.90 + swayY * 0.4, fanR, -Math.PI * 0.62, 0.05, {
      pleats: 8,
      fillA: PALETTE.kraft,
      fillB: PALETTE.paperCard,
      hubColor: PALETTE.amber,
    });
    drawPaperFanLayer(ctx, W * 0.94 - swayX * 0.5, H * 0.90 + swayY * 0.4, fanR, Math.PI - 0.05, Math.PI * 1.62, {
      pleats: 8,
      fillA: PALETTE.kraft,
      fillB: PALETTE.paperCard,
      hubColor: PALETTE.accentB,
    });

    // 3) 多层次深林纸雕拱门帘幕（外层深松绿 #1B4332 + 内层森林翠绿 #2D6A4F + 刀刻纸边高光）
    const archDepth = isPortrait ? 64 : 84;
    const drawArchFrame = (inset, fill, rimColor, ox, oy) => {
      const leftW = inset;
      const topH = inset * 0.72;
      const archR = isPortrait ? 130 : 185;
      ctx.save();
      ctx.translate(ox, oy);
      // 暖褐投影
      ctx.save();
      ctx.translate(0, 10);
      ctx.beginPath();
      ctx.rect(-30, -30, W + 60, H + 60);
      // 内部镂空舞台圆拱窗口（逆时针挖洞 evenodd）
      ctx.moveTo(leftW + archR, topH);
      ctx.lineTo(W - leftW - archR, topH);
      ctx.quadraticCurveTo(W - leftW, topH, W - leftW, topH + archR);
      ctx.lineTo(W - leftW, H + 40);
      ctx.lineTo(leftW, H + 40);
      ctx.lineTo(leftW, topH + archR);
      ctx.quadraticCurveTo(leftW, topH, leftW + archR, topH);
      ctx.closePath();
      ctx.fillStyle = PALETTE.shadowRgba;
      ctx.fill('evenodd');
      ctx.restore();

      // 拱门实色层
      ctx.beginPath();
      ctx.rect(-30, -30, W + 60, H + 60);
      ctx.moveTo(leftW + archR, topH);
      ctx.lineTo(W - leftW - archR, topH);
      ctx.quadraticCurveTo(W - leftW, topH, W - leftW, topH + archR);
      ctx.lineTo(W - leftW, H + 40);
      ctx.lineTo(leftW, H + 40);
      ctx.lineTo(leftW, topH + archR);
      ctx.quadraticCurveTo(leftW, topH, leftW + archR, topH);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill('evenodd');

      // 刀刻纸边压痕高光线
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(leftW, H);
      ctx.lineTo(leftW, topH + archR);
      ctx.quadraticCurveTo(leftW, topH, leftW + archR, topH);
      ctx.lineTo(W - leftW - archR, topH);
      ctx.quadraticCurveTo(W - leftW, topH, W - leftW, topH + archR);
      ctx.lineTo(W - leftW, H);
      ctx.stroke();
      ctx.restore();
    };

    // 内层森林翠绿拱门（较浅、微视差）
    drawArchFrame(archDepth * 0.72, PALETTE.forestMid, rgba(PALETTE.paperHi, 0.55), swayX * 0.35, swayY * 0.3);
    // 外层深松绿拱门（包裹舞台四缘，立住剧场框架）
    drawArchFrame(archDepth * 0.42, PALETTE.forestDark, rgba(PALETTE.amber, 0.48), swayX * 0.15, swayY * 0.12);

    // 4) 顶部左右折纸小树叶/三角纸片飘动点缀（12fps 轻缓呼吸）
    const confettiColors = [PALETTE.accentA, PALETTE.accentB, PALETTE.amber, PALETTE.kraft];
    for (let i = 0; i < 10; i++) {
      const bx = (0.1 + hash(i * 23.1 + 3) * 0.8) * W;
      const by = (0.11 + hash(i * 37.9 + 5) * 0.52) * H + Math.sin(st * 1.4 + i) * 8;
      const sz = 7 + hash(i * 11.3) * 8;
      const ang = hash(i * 17.7) * TAU + st * 0.35 * (i % 2 === 0 ? 1 : -1);
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(ang);
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = confettiColors[i % confettiColors.length];
      ctx.beginPath();
      ctx.moveTo(0, -sz);
      ctx.lineTo(sz * 0.85, sz * 0.7);
      ctx.lineTo(-sz * 0.85, sz * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
    return {width: W, height: H, stepT: st};
  }

  /* ---------------- 6. 三大原创纸艺物理原语 ---------------- */

  /**
   * 1) 立体折纸翻折展开（drawOrigamiFoldCard）：
   *    卡片沿折痕中线按 12fps 手工定格逐页展开，含真实折痕高光脊与暖褐立体纸影。
   */
  function drawOrigamiFoldCard(ctx, rect, opts = {}) {
    if (!ctx || !rect) return null;
    const {x, y, w, h} = rect;
    const t = Number(opts.t) || 0;
    const st = stepTime(t);
    const unfold = clamp(opts.progress !== undefined ? Number(opts.progress) : unfoldReveal(st, opts.t0 || 0, opts.dur || 0.48), 0, 1);
    if (unfold <= 0.02) return null;

    const variant = opts.variant || 'ivory'; // ivory | coral | teal | forest | kraft
    const bgMap = {
      ivory: PALETTE.paperHi,
      coral: PALETTE.accentA,
      teal: PALETTE.accentB,
      forest: PALETTE.forestDark,
      kraft: PALETTE.kraft,
    };
    const isDark = variant === 'coral' || variant === 'teal' || variant === 'forest';
    const fill = opts.fill || bgMap[variant] || PALETTE.paperHi;
    const textCol = opts.textColor || (isDark ? PALETTE.paperHi : PALETTE.ink);
    const subCol = opts.subColor || (isDark ? rgba(PALETTE.paperHi, 0.84) : PALETTE.muted);
    const seed = Number(opts.seed) || 19;
    const jit = jitter(st, seed, opts.jitterAmp ?? 0.9);
    const openHeight = h * lerp(0.28, 1, unfold);
    const foldY = y + openHeight * 0.5;
    const skewShift = (1 - unfold) * 26;

    ctx.save();
    ctx.translate(jit.dx, jit.dy);
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(unfold * 2.4, 0, 1);

    // 暖褐投影
    ctx.save();
    ctx.translate(6, 12);
    roundedRectPath(ctx, x, y, w, openHeight, 12);
    ctx.fillStyle = PALETTE.shadowRgba;
    ctx.fill();
    ctx.restore();

    // 上折页
    ctx.beginPath();
    ctx.moveTo(x + skewShift * 0.35, y);
    ctx.lineTo(x + w - skewShift * 0.35, y);
    ctx.lineTo(x + w, foldY);
    ctx.lineTo(x, foldY);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();

    // 下折页（带轻微折纸明暗差，形成立体折角感）
    ctx.beginPath();
    ctx.moveTo(x, foldY);
    ctx.lineTo(x + w, foldY);
    ctx.lineTo(x + w - skewShift * 0.45, y + openHeight);
    ctx.lineTo(x + skewShift * 0.45, y + openHeight);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.fillStyle = isDark ? 'rgba(0,0,0,0.09)' : 'rgba(42,33,24,0.045)';
    ctx.fill();

    // 外轮廓白卡切边 + 炭墨描边
    roundedRectPath(ctx, x, y, w, openHeight, 10);
    ctx.strokeStyle = isDark ? rgba(PALETTE.paperHi, 0.45) : PALETTE.forestDark;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 中央刀刻折痕线与亮脊
    ctx.strokeStyle = isDark ? rgba(PALETTE.paperHi, 0.25) : rgba(PALETTE.crease, 0.72);
    ctx.lineWidth = 1.6;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(x + 12, foldY);
    ctx.lineTo(x + w - 12, foldY);
    ctx.stroke();
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);

    // 折页文字内容（展开超过 45% 后清晰呈现，严禁 strokeText）
    if (unfold > 0.42) {
      const textAlpha = clamp((unfold - 0.42) / 0.45, 0, 1);
      ctx.save();
      ctx.globalAlpha *= textAlpha;
      const padX = opts.padX ?? 28;
      let curY = y + (opts.padY ?? 26);

      if (opts.tag) {
        const tagFont = `700 ${opts.tagSize || 16}px ${FONTS.label}`;
        ctx.font = tagFont;
        const tw = (typeof ctx.measureText === 'function' ? ctx.measureText(opts.tag).width : opts.tag.length * 14) + 24;
        roundedRectPath(ctx, x + padX, curY, tw, 30, 15);
        ctx.fillStyle = isDark ? PALETTE.amber : PALETTE.accentA;
        ctx.fill();
        ctx.fillStyle = isDark ? PALETTE.ink : PALETTE.paperHi;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(opts.tag, x + padX + tw * 0.5, curY + 15.5);
        curY += 44;
      }

      if (opts.title) {
        const titleSize = opts.titleSize || 34;
        ctx.font = `800 ${titleSize}px ${FONTS.heading}`;
        ctx.fillStyle = textCol;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const tLines = wrapLines(ctx, opts.title, w - padX * 2, 2);
        for (const ln of tLines) {
          ctx.fillText(ln, x + padX, curY);
          curY += titleSize * 1.24;
        }
        curY += 6;
      }

      if (opts.body) {
        const bodySize = opts.bodySize || 20;
        ctx.font = `600 ${bodySize}px ${FONTS.body}`;
        ctx.fillStyle = subCol;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const bLines = wrapLines(ctx, opts.body, w - padX * 2, 3);
        for (const ln of bLines) {
          ctx.fillText(ln, x + padX, curY);
          curY += bodySize * 1.42;
        }
      }
      ctx.restore();
    }

    ctx.restore();
    return {x, y, w, h: openHeight, unfold, foldY};
  }

  /**
   * 2) 纸雕卡槽抽拉滑出（drawPaperSlotReveal）：
   *    牛皮厚纸模切卡槽底座 + 缝线槽口，信息卡沿 12fps 节奏自卡槽内向上抽出滑出。
   */
  function drawPaperSlotReveal(ctx, rect, opts = {}) {
    if (!ctx || !rect) return null;
    const {x, y, w, h} = rect;
    const t = Number(opts.t) || 0;
    const st = stepTime(t);
    const pull = clamp(opts.progress !== undefined ? Number(opts.progress) : unfoldReveal(st, opts.t0 || 0, opts.dur || 0.52), 0, 1);

    const pocketH = h * 0.40;
    const pocketY = y + h - pocketH;
    const cardW = w * 0.86;
    const cardX = x + (w - cardW) * 0.5;
    const cardH = h * 0.72;
    const hiddenY = pocketY + 6;
    const shownY = y + 8;
    const cardY = lerp(hiddenY, shownY, ease.outBack(pull, 1.1));

    ctx.save();
    // 1) 卡槽背板
    roundedRectPath(ctx, x, pocketY - 12, w, pocketH + 12, 14);
    ctx.fillStyle = PALETTE.forestDark;
    ctx.fill();

    // 2) 裁剪区：仅让槽口以上露出抽出的卡片
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - 10, y - 40, w + 20, (pocketY + 6) - (y - 40));
    ctx.clip();

    // 抽拉卡片本体（带暖褐纸影与顶部拉手半圆耳）
    ctx.save();
    ctx.translate(4, 8);
    roundedRectPath(ctx, cardX, cardY, cardW, cardH, 12);
    ctx.fillStyle = PALETTE.shadowRgba;
    ctx.fill();
    ctx.restore();

    roundedRectPath(ctx, cardX, cardY, cardW, cardH, 12);
    ctx.fillStyle = opts.cardFill || PALETTE.paperHi;
    ctx.fill();
    ctx.strokeStyle = opts.accent || PALETTE.accentB;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // 顶部抽拉彩色索引条
    roundedRectPath(ctx, cardX + 18, cardY + 16, cardW - 36, 8, 4);
    ctx.fillStyle = opts.accent || PALETTE.accentB;
    ctx.fill();

    if (opts.title) {
      const ts = opts.titleSize || 28;
      ctx.font = `800 ${ts}px ${FONTS.heading}`;
      ctx.fillStyle = PALETTE.ink;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(opts.title, cardX + 22, cardY + 36);
    }
    if (opts.detail) {
      const ds = opts.detailSize || 18;
      ctx.font = `600 ${ds}px ${FONTS.body}`;
      ctx.fillStyle = PALETTE.muted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const lines = wrapLines(ctx, opts.detail, cardW - 44, 2);
      lines.forEach((ln, idx) => ctx.fillText(ln, cardX + 22, cardY + 76 + idx * (ds * 1.4)));
    }
    ctx.restore();

    // 3) 前景牛皮厚纸卡槽（带弧形指槽缺口与手工缝线虚线）
    ctx.save();
    ctx.translate(4, 10);
    roundedRectPath(ctx, x, pocketY, w, pocketH, 14);
    ctx.fillStyle = PALETTE.shadowRgba;
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(x + 14, pocketY);
    ctx.lineTo(x + w * 0.36, pocketY);
    ctx.arc(x + w * 0.5, pocketY, w * 0.14, Math.PI, 0, true);
    ctx.lineTo(x + w - 14, pocketY);
    ctx.quadraticCurveTo(x + w, pocketY, x + w, pocketY + 14);
    ctx.lineTo(x + w, pocketY + pocketH - 14);
    ctx.quadraticCurveTo(x + w, pocketY + pocketH, x + w - 14, pocketY + pocketH);
    ctx.lineTo(x + 14, pocketY + pocketH);
    ctx.quadraticCurveTo(x, pocketY + pocketH, x, pocketY + pocketH - 14);
    ctx.lineTo(x, pocketY + 14);
    ctx.quadraticCurveTo(x, pocketY, x + 14, pocketY);
    ctx.closePath();
    ctx.fillStyle = opts.pocketFill || PALETTE.kraft;
    ctx.fill();
    ctx.strokeStyle = PALETTE.forestDark;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 槽口手工缝线装饰
    ctx.strokeStyle = rgba(PALETTE.ink, 0.35);
    ctx.lineWidth = 1.6;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([7, 6]);
    roundedRectPath(ctx, x + 10, pocketY + 10, w - 20, pocketH - 20, 8);
    ctx.stroke();
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);

    if (opts.pocketLabel) {
      ctx.font = `700 ${opts.labelSize || 17}px ${FONTS.label}`;
      ctx.fillStyle = PALETTE.forestDark;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(opts.pocketLabel, x + w * 0.5, pocketY + pocketH * 0.76);
    }

    ctx.restore();
    return {x, y, w, h, pull, cardY};
  }

  /**
   * 3) 火漆印章定格压落（drawWaxSealBadge）：
   *    有机花边火漆珊瑚红蜡印，带双环浮雕与定格落锤缩放，严禁 strokeText。
   */
  function drawWaxSealBadge(ctx, cx, cy, label = '核心结论', opts = {}) {
    if (!ctx) return null;
    const t = Number(opts.t) || 0;
    const imp = opts.progress !== undefined
      ? {scale: lerp(1.24, 1, ease.outBack(clamp(opts.progress), 1.35)), alpha: clamp(opts.progress * 3, 0, 1), lift: lerp(18, 0, clamp(opts.progress))}
      : stampImpact(t, opts.t0 || 0, opts.dur || 0.28, 0.24);
    if (imp.alpha <= 0.02) return null;

    const r = Math.max(32, Number(opts.radius) || 54);
    const fill = opts.fill || PALETTE.accentA;
    const rim = opts.rim || PALETTE.amber;
    const fg = opts.fg || PALETTE.paperHi;
    const rot = Number(opts.rot ?? -0.14);
    const lobes = 14;

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * imp.alpha;
    ctx.translate(cx, cy - imp.lift);
    ctx.rotate(rot);
    ctx.scale(imp.scale, imp.scale);

    // 花边有机蜡印路径
    const drawScallop = (ox, oy, rad) => {
      ctx.beginPath();
      for (let i = 0; i <= lobes * 4; i++) {
        const a = (i / (lobes * 4)) * TAU;
        const wobble = 1 + 0.075 * Math.sin(a * lobes) + 0.025 * Math.cos(a * 3);
        const px = ox + Math.cos(a) * rad * wobble;
        const py = oy + Math.sin(a) * rad * wobble;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };

    // 暖褐投影
    drawScallop(4, 7, r);
    ctx.fillStyle = PALETTE.shadowRgba;
    ctx.fill();

    // 蜡印外圈
    drawScallop(0, 0, r);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = rgba(PALETTE.ink, 0.35);
    ctx.lineWidth = 2;
    ctx.stroke();

    // 内压浮雕金环
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, TAU);
    ctx.strokeStyle = rgba(rim, 0.82);
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.70, 0, TAU);
    ctx.fillStyle = rgba(PALETTE.ink, 0.14);
    ctx.fill();

    // 印章中心文字（纯 fillText）
    const fontSize = Math.max(14, Math.round(r * 0.31));
    ctx.font = `900 ${fontSize}px ${FONTS.display}`;
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text = String(label || '');
    if (text.length >= 4 && !text.includes('\n')) {
      const mid = Math.ceil(text.length / 2);
      ctx.fillText(text.slice(0, mid), 0, -fontSize * 0.55);
      ctx.fillText(text.slice(mid), 0, fontSize * 0.58);
    } else {
      ctx.fillText(text, 0, 1);
    }

    ctx.restore();
    return {cx, cy, r, scale: imp.scale};
  }

  /* ---------------- 7. 转场轮换与纸雕转场渲染（同种不连 3 次） ---------------- */
  function planTransitions(cuts = [], opts = {}) {
    const raw = (cuts || []).map((c, idx) => {
      if (typeof c === 'number') return {at: c, kind: null, idx};
      return {at: Number(c.at ?? c.end ?? 0), kind: c.kind || null, dur: Number(c.dur) || 0.42, idx};
    });
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      let k = raw[i].kind && TRANSITION_KINDS.includes(raw[i].kind)
        ? raw[i].kind
        : TRANSITION_KINDS[i % TRANSITION_KINDS.length];
      if (i >= 2 && out[i - 1].kind === k && out[i - 2].kind === k) {
        const nextIdx = (TRANSITION_KINDS.indexOf(k) + 1) % TRANSITION_KINDS.length;
        k = TRANSITION_KINDS[nextIdx];
      }
      out.push({at: raw[i].at, kind: k, dur: raw[i].dur || 0.42});
    }
    return out;
  }

  function transitionShake(t, plan = []) {
    for (const c of plan || []) {
      if (Math.abs(t - c.at) < 0.22) {
        return shake(t, c.at - 0.04, 0.22, 6);
      }
    }
    return {dx: 0, dy: 0};
  }

  function drawDioramaTransitions(ctx, t, plan = [], opts = {}) {
    if (!ctx || !Array.isArray(plan)) return false;
    const W = Number(opts.width) || (ctx.canvas && ctx.canvas.width) || 1920;
    const H = Number(opts.height) || (ctx.canvas && ctx.canvas.height) || 1080;
    const st = stepTime(t);

    for (const cut of plan) {
      const half = (cut.dur || 0.42) * 0.5;
      const dt = st - cut.at;
      if (Math.abs(dt) > half) continue;
      const cover = 1 - Math.abs(dt) / half; // 0 -> 1 -> 0
      const p = ease.inOutCubic(cover);

      ctx.save();
      if (cut.kind === 'arch-curtain') {
        const curtainW = (W * 0.54) * p;
        ctx.fillStyle = PALETTE.forestDark;
        ctx.fillRect(0, 0, curtainW, H);
        ctx.fillRect(W - curtainW, 0, curtainW, H);
        ctx.fillStyle = PALETTE.amber;
        ctx.fillRect(curtainW - 6, 0, 6, H);
        ctx.fillRect(W - curtainW, 0, 6, H);
      } else if (cut.kind === 'fan-fold-sweep') {
        const maxR = Math.hypot(W, H) * 0.72 * p;
        drawPaperFanLayer(ctx, W * 0.5, H + 40, maxR, -Math.PI, 0, {
          pleats: 12,
          fillA: PALETTE.forestMid,
          fillB: PALETTE.forestDark,
          hubColor: PALETTE.accentA,
        });
      } else {
        // slot-slide-cut：牛皮厚纸抽屉条横推
        const ySlide = lerp(H, 0, p);
        ctx.fillStyle = PALETTE.kraft;
        ctx.fillRect(0, ySlide, W, H - ySlide + 20);
        ctx.fillStyle = PALETTE.accentA;
        ctx.fillRect(0, ySlide, W, 12);
      }
      ctx.restore();
      return true;
    }
    return false;
  }

  /* ---------------- 8. 双色概念高亮分词与零 strokeText 纸雕字幕 ---------------- */
  function tokenizeHighlights(text, dict = {}) {
    const raw = String(text || '');
    if (!raw) return [];
    const rules = [];
    const pushRule = (list, role, style) => {
      for (const item of list || []) {
        const w = typeof item === 'string' ? item : (item && item.text);
        if (w) rules.push({text: String(w), role, bg: style.bg, fg: style.fg});
      }
    };
    pushRule(dict.emphasis, 'emphasis', HIGHLIGHTS.emphasis);
    pushRule(dict.A, 'A', HIGHLIGHTS.A);
    pushRule(dict.B, 'B', HIGHLIGHTS.B);
    rules.sort((a, b) => b.text.length - a.text.length);

    const out = [];
    let i = 0;
    let plain = '';
    const flush = () => {
      if (plain) {
        out.push({text: plain, role: 'plain', bg: null, fg: PALETTE.ink});
        plain = '';
      }
    };
    while (i < raw.length) {
      let hit = null;
      for (const r of rules) {
        if (raw.startsWith(r.text, i)) {
          hit = r;
          break;
        }
      }
      if (hit) {
        flush();
        out.push({...hit});
        i += hit.text.length;
      } else {
        plain += raw[i++];
      }
    }
    flush();
    return out;
  }

  function drawSubtitleBar(ctx, text, highlights = {}, opts = {}) {
    if (!ctx || opts.nosub) return null;
    const clean = String(text || '').trim();
    if (!clean) return null;
    const W = Number(opts.width) || (ctx.canvas && ctx.canvas.width) || 1920;
    const H = Number(opts.height) || (ctx.canvas && ctx.canvas.height) || 1080;
    const subTop = Number(opts.subTop) || (H - SUBTITLE_SAFE_BOTTOM);
    const padX = 28;
    const pillPadX = 10;
    const maxBarW = W - 96;
    const maxInnerW = maxBarW - padX * 2;
    let fontSize = Number(opts.fontSize) || (H > W ? 36 : 44);
    const tokens = tokenizeHighlights(clean, highlights);

    const measureRun = (fs) => {
      ctx.font = `700 ${fs}px ${FONTS.subtitle}`;
      let sum = 0;
      const list = tokens.map((tok) => {
        const tw = typeof ctx.measureText === 'function' ? ctx.measureText(tok.text).width : tok.text.length * fs;
        const w = tok.bg ? tw + pillPadX * 2 + 6 : tw;
        sum += w;
        return {...tok, tw, w};
      });
      return {sum, list};
    };

    ctx.save();
    let run = measureRun(fontSize);
    if (run.sum > maxInnerW && run.sum > 0) {
      fontSize = Math.max(22, Math.floor(fontSize * (maxInnerW / run.sum) * 0.96));
      run = measureRun(fontSize);
    }
    if (run.sum > maxInnerW) {
      ctx.restore();
      throw new Error('单行字幕超出安全区，请按词轴拆句');
    }
    const totalW = run.sum;
    const measured = run.list;

    const barW = Math.min(maxBarW, totalW + padX * 2);
    const barH = fontSize + 34;
    const barX = (W - barW) * 0.5;
    const barY = subTop + Math.max(18, (H - subTop - barH) * 0.48);

    // 纸雕高光胶囊底条（暖褐层影 + 深松绿细边）
    ctx.save();
    ctx.translate(4, 8);
    roundedRectPath(ctx, barX, barY, barW, barH, 16);
    ctx.fillStyle = PALETTE.shadowRgba;
    ctx.fill();
    ctx.restore();

    roundedRectPath(ctx, barX, barY, barW, barH, 16);
    ctx.fillStyle = PALETTE.paperHi;
    ctx.fill();
    ctx.strokeStyle = PALETTE.forestDark;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // 逐词渲染（零 strokeText）
    let cx = barX + (barW - Math.min(totalW, barW - padX * 2)) * 0.5;
    const cy = barY + barH * 0.5 + 1;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const tok of measured) {
      if (tok.bg) {
        roundedRectPath(ctx, cx + 2, cy - fontSize * 0.62, tok.tw + pillPadX * 2, fontSize * 1.24, 9);
        ctx.fillStyle = tok.bg;
        ctx.fill();
        ctx.fillStyle = tok.fg;
        ctx.fillText(tok.text, cx + 2 + pillPadX, cy);
      } else {
        ctx.fillStyle = PALETTE.ink;
        ctx.fillText(tok.text, cx, cy);
      }
      cx += tok.w;
    }

    ctx.restore();
    return {x: barX, y: barY, w: barW, h: barH};
  }

  /* ---------------- 8b. Motion Core 2.0 深林纸雕剧场 12fps 专属原语 ---------------- */

  /**
   * Motion Core 2.0 原语 1：12fps 真实卡纸对折翻面（drawPapercutFoldFlip）
   * 沿竖轴或横轴按 12fps 手工定格对折翻面，附动态折痕投影、纸边厚度切面高光与双面回调。
   * 绝不镜像反转背面文字；严格确定性、零 Math.random()、零 strokeText()。
   */
  function drawPapercutFoldFlip(ctx, frontFn, backFn, progress, opts = {}) {
    if (!ctx) return null;
    const rawP = clamp(Number(progress) || 0, 0, 1);
    const stepFps = Math.max(1, Number(opts.stepFps) || STEP_FPS);
    const dur = Math.max(0.15, Number(opts.duration) || 0.5);
    const totalTicks = Math.max(4, Math.round(dur * stepFps));
    let stepP = rawP;
    if (opts.quantize !== false) {
      if (rawP <= 0) stepP = 0;
      else if (rawP >= 1) stepP = 1;
      else stepP = clamp(Math.floor(rawP * totalTicks) / totalTicks, 0, 1);
    }

    const rect = opts.rect || {x: 0, y: 0, w: 420, h: 280};
    const x = Number(rect.x) || 0;
    const y = Number(rect.y) || 0;
    const w = Math.max(20, Number(rect.w) || 420);
    const h = Math.max(20, Number(rect.h) || 280);
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const axis = opts.axis === 'horizontal' ? 'horizontal' : 'vertical';
    const radius = Number(opts.radius ?? 14);
    const thickness = Math.max(2, Number(opts.thickness ?? 12));

    // 脆利 S 形翻折角（0 → π），12fps 拍二每帧姿态清晰可辨
    const easedP = stepP < 0.5 ? 2 * stepP * stepP : 1 - Math.pow(-2 * stepP + 2, 2) / 2;
    const angle = easedP * Math.PI;
    const cosVal = Math.cos(angle);
    const sinVal = Math.abs(Math.sin(angle));
    const side = easedP < 0.5 ? 'front' : 'back';
    const cosScale = Math.max(0.04, Math.abs(cosVal));
    const edgeThickness = thickness * sinVal;
    const creaseShadowAlpha = clamp(0.32 * sinVal, 0, 0.36);

    const frontBg = opts.frontBg || PALETTE.paperHi;
    const backBg = opts.backBg || PALETTE.forestDark;
    const borderCol = opts.borderColor || (side === 'back' ? PALETTE.amber : PALETTE.forestDark);
    const edgeHiCol = opts.edgeColor || PALETTE.kraft;
    const seed = Number(opts.seed) || 37;
    const jit = opts.jitterAmp === 0
      ? {dx: 0, dy: 0, rot: 0}
      : jitter(stepP * dur, seed, Number(opts.jitterAmp ?? 0.65));

    ctx.save();
    ctx.translate(cx + jit.dx, cy + jit.dy);
    ctx.rotate((Number(opts.rot) || 0) + jit.rot);

    // 1) 翻起时的舞台层叠软影（随翻起角度 sinVal 外扩偏移）
    ctx.save();
    const shOffX = 6 + sinVal * 16;
    const shOffY = 10 + sinVal * 14;
    ctx.translate(shOffX, shOffY);
    if (axis === 'vertical') ctx.scale(cosScale, 1);
    else ctx.scale(1, cosScale);
    roundedRectPath(ctx, -w * 0.5, -h * 0.5, w, h, radius);
    ctx.fillStyle = rgba(PALETTE.shadow, 0.24 + 0.14 * sinVal);
    ctx.fill();
    ctx.restore();

    // 2) 卡纸厚度切边（翻折过中线时露出手工厚纸切边高光）
    if (edgeThickness > 0.6) {
      ctx.save();
      const edgeDir = side === 'front' ? 1 : -1;
      if (axis === 'vertical') {
        const halfW = (w * 0.5) * cosScale;
        roundedRectPath(
          ctx,
          edgeDir > 0 ? halfW - 2 : -halfW - edgeThickness + 2,
          -h * 0.5 + 2,
          edgeThickness + 2,
          h - 4,
          Math.min(radius, edgeThickness),
        );
      } else {
        const halfH = (h * 0.5) * cosScale;
        roundedRectPath(
          ctx,
          -w * 0.5 + 2,
          edgeDir > 0 ? halfH - 2 : -halfH - edgeThickness + 2,
          w - 4,
          edgeThickness + 2,
          Math.min(radius, edgeThickness),
        );
      }
      ctx.fillStyle = edgeHiCol;
      ctx.fill();
      ctx.strokeStyle = PALETTE.paperHi;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // 3) 纸卡本体缩扁透视（正反面分别正立绘制，绝不镜像反字）
    ctx.save();
    if (axis === 'vertical') ctx.scale(cosScale, 1);
    else ctx.scale(1, cosScale);

    roundedRectPath(ctx, -w * 0.5, -h * 0.5, w, h, radius);
    ctx.fillStyle = side === 'front' ? frontBg : backBg;
    ctx.fill();

    // 裁切内部并调用正/背面内容绘制回调
    ctx.save();
    roundedRectPath(ctx, -w * 0.5, -h * 0.5, w, h, radius);
    ctx.clip();

    const localRect = {x: -w * 0.5, y: -h * 0.5, w, h, cx: 0, cy: 0};
    const drawCb = side === 'front' ? frontFn : backFn;
    if (typeof drawCb === 'function') {
      drawCb(ctx, localRect, {side, progress: rawP, stepProgress: stepP, angle, cosScale});
    }

    // 动态折痕明暗压影（模拟纸面侧向迎光与背光）
    if (creaseShadowAlpha > 0.01) {
      if (axis === 'vertical') {
        ctx.fillStyle = rgba(PALETTE.shadow, creaseShadowAlpha);
        ctx.fillRect(side === 'front' ? 0 : -w * 0.5, -h * 0.5, w * 0.5, h);
        ctx.fillStyle = rgba(PALETTE.paperHi, creaseShadowAlpha * 0.45);
        ctx.fillRect(side === 'front' ? -w * 0.5 : 0, -h * 0.5, w * 0.5, h);
      } else {
        ctx.fillStyle = rgba(PALETTE.shadow, creaseShadowAlpha);
        ctx.fillRect(-w * 0.5, side === 'front' ? 0 : -h * 0.5, w, h * 0.5);
        ctx.fillStyle = rgba(PALETTE.paperHi, creaseShadowAlpha * 0.45);
        ctx.fillRect(-w * 0.5, side === 'front' ? -h * 0.5 : 0, w, h * 0.5);
      }
    }

    // 中央刀刻压痕虚线
    ctx.strokeStyle = side === 'back' ? rgba(PALETTE.paperHi, 0.24) : rgba(PALETTE.crease, 0.72);
    ctx.lineWidth = 1.6;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([7, 6]);
    ctx.beginPath();
    if (axis === 'vertical') {
      ctx.moveTo(0, -h * 0.5 + 12);
      ctx.lineTo(0, h * 0.5 - 12);
    } else {
      ctx.moveTo(-w * 0.5 + 12, 0);
      ctx.lineTo(w * 0.5 - 12, 0);
    }
    ctx.stroke();
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    ctx.restore();

    // 卡纸外框切边与暖白纸边高光
    roundedRectPath(ctx, -w * 0.5, -h * 0.5, w, h, radius);
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = Number(opts.lineWidth ?? 3);
    ctx.stroke();

    roundedRectPath(ctx, -w * 0.5 + 3, -h * 0.5 + 3, w - 6, h - 6, Math.max(4, radius - 3));
    ctx.strokeStyle = rgba(PALETTE.paperHi, 0.55);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    return {
      visible: true,
      side,
      axis,
      progress: rawP,
      stepProgress: stepP,
      angle,
      cosScale,
      edgeThickness,
      creaseShadowAlpha,
      rect: {x, y, w, h},
    };
  }

  /**
   * Motion Core 2.0 原语 2：深林剧场卡槽抽拉机关揭示（drawSlotPullReveal）
   * 带木偶操纵拉杆、纸片卡槽滑动摩擦回弹与铜环铆钉细节；支持任意 drawContentFn 渲染抽拉卡片内容。
   */
  function drawSlotPullReveal(ctx, drawContentFn, progress, opts = {}) {
    if (!ctx) return null;
    const rawP = clamp(Number(progress) || 0, 0, 1);
    const stepFps = Math.max(1, Number(opts.stepFps) || STEP_FPS);
    const dur = Math.max(0.15, Number(opts.duration) || 0.55);
    const totalTicks = Math.max(4, Math.round(dur * stepFps));
    let stepP = rawP;
    if (opts.quantize !== false) {
      if (rawP <= 0) stepP = 0;
      else if (rawP >= 1) stepP = 1;
      else stepP = clamp(Math.floor(rawP * totalTicks) / totalTicks, 0, 1);
    }

    const rect = opts.rect || {x: 120, y: 120, w: 460, h: 360};
    const x = Number(rect.x) || 0;
    const y = Number(rect.y) || 0;
    const w = Math.max(80, Number(rect.w) || 460);
    const h = Math.max(80, Number(rect.h) || 360);
    const direction = opts.direction || 'up'; // up | right | left | down
    const showRod = opts.showRod !== false;
    const pocketRatio = clamp(Number(opts.pocketRatio ?? 0.34), 0.18, 0.55);

    // 静态摩擦起拉 + 轻度过冲回弹（闭式阻尼曲线）
    let slideFraction = 0;
    if (stepP > 0) {
      if (stepP < 0.72) {
        const u = stepP / 0.72;
        // 轻微摩擦粘滞后顺滑拉出到 1.09
        const drag = u * u * (3 - 2 * u);
        slideFraction = lerp(0, 1.09, drag);
      } else {
        const u = (stepP - 0.72) / 0.28;
        // 阻尼回弹停靠在 1.0
        slideFraction = 1 + 0.09 * Math.cos(u * Math.PI * 1.5) * Math.exp(-3.4 * u);
      }
    }
    const overshoot = Math.max(0, slideFraction - 1);

    const cardFill = opts.cardFill || PALETTE.paperHi;
    const cardStroke = opts.cardStroke || PALETTE.forestDark;
    const pocketFill = opts.pocketFill || PALETTE.kraft;
    const pocketBorder = opts.pocketBorder || PALETTE.forestDark;
    const rodColor = opts.rodColor || '#5C3D2E';
    const brassColor = opts.brassColor || PALETTE.amber;
    const rodLen = Number(opts.rodLength ?? 78);

    // 计算卡槽口袋与滑动卡片几何
    let pocketRect;
    let cardRect;
    let clipRect;
    let rodStart;
    let rodTip;
    const padSide = Math.round(Math.min(w, h) * 0.06);

    if (direction === 'right') {
      const pw = w * pocketRatio;
      const cw = w * (1 - pocketRatio * 0.65);
      const ch = h - padSide * 2;
      const hiddenX = x + pw - cw + 8;
      const shownX = x + w - cw;
      const cxCard = lerp(hiddenX, shownX, slideFraction);
      pocketRect = {x, y, w: pw, h};
      cardRect = {x: cxCard, y: y + padSide, w: cw, h: ch};
      clipRect = {x: x + pw - 6, y: y - 40, w: w + 180, h: h + 80};
      rodStart = {x: cardRect.x + cardRect.w - 10, y: cardRect.y + cardRect.h * 0.5};
      rodTip = {x: rodStart.x + rodLen, y: rodStart.y};
    } else if (direction === 'left') {
      const pw = w * pocketRatio;
      const cw = w * (1 - pocketRatio * 0.65);
      const ch = h - padSide * 2;
      const hiddenX = x + w - pw - 8;
      const shownX = x;
      const cxCard = lerp(hiddenX, shownX, slideFraction);
      pocketRect = {x: x + w - pw, y, w: pw, h};
      cardRect = {x: cxCard, y: y + padSide, w: cw, h: ch};
      clipRect = {x: x - 180, y: y - 40, w: w - pw + 186, h: h + 80};
      rodStart = {x: cardRect.x + 10, y: cardRect.y + cardRect.h * 0.5};
      rodTip = {x: rodStart.x - rodLen, y: rodStart.y};
    } else if (direction === 'down') {
      const ph = h * pocketRatio;
      const cw = w - padSide * 2;
      const ch = h * (1 - pocketRatio * 0.55);
      const hiddenY = y + ph - ch + 8;
      const shownY = y + h - ch;
      const cyCard = lerp(hiddenY, shownY, slideFraction);
      pocketRect = {x, y, w, h: ph};
      cardRect = {x: x + padSide, y: cyCard, w: cw, h: ch};
      clipRect = {x: x - 40, y: y + ph - 6, w: w + 80, h: h + 180};
      rodStart = {x: cardRect.x + cardRect.w * 0.5, y: cardRect.y + cardRect.h - 10};
      rodTip = {x: rodStart.x, y: rodStart.y + rodLen};
    } else {
      // default 'up'
      const ph = h * pocketRatio;
      const cw = w - padSide * 2;
      const ch = h * (1 - pocketRatio * 0.55);
      const hiddenY = y + h - ph - 8;
      const shownY = y;
      const cyCard = lerp(hiddenY, shownY, slideFraction);
      pocketRect = {x, y: y + h - ph, w, h: ph};
      cardRect = {x: x + padSide, y: cyCard, w: cw, h: ch};
      clipRect = {x: x - 40, y: y - 180, w: w + 80, h: (y + h - ph + 6) - (y - 180)};
      rodStart = {x: cardRect.x + cardRect.w * 0.5, y: cardRect.y + 10};
      rodTip = {x: rodStart.x, y: rodStart.y - rodLen};
    }

    ctx.save();
    // 1) 卡槽深林背墙
    roundedRectPath(ctx, pocketRect.x, pocketRect.y, pocketRect.w, pocketRect.h, 14);
    ctx.fillStyle = PALETTE.forestDark;
    ctx.fill();

    // 2) 槽口裁切内的滑动卡纸 + 木偶拉杆
    ctx.save();
    ctx.beginPath();
    ctx.rect(clipRect.x, clipRect.y, clipRect.w, clipRect.h);
    ctx.clip();

    if (showRod && slideFraction > 0.02) {
      // 木偶操纵拉杆（深胡桃木杆 + 铜环 + 木球把手）
      ctx.save();
      ctx.strokeStyle = PALETTE.shadowRgba;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rodStart.x + 3, rodStart.y + 5);
      ctx.lineTo(rodTip.x + 3, rodTip.y + 5);
      ctx.stroke();

      ctx.strokeStyle = rodColor;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(rodStart.x, rodStart.y);
      ctx.lineTo(rodTip.x, rodTip.y);
      ctx.stroke();

      // 铜制连接环与圆木把头
      ctx.fillStyle = brassColor;
      ctx.beginPath();
      ctx.arc(rodStart.x, rodStart.y, 10, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = PALETTE.forestDark;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = PALETTE.accentA;
      ctx.beginPath();
      ctx.arc(rodTip.x, rodTip.y, 13, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = PALETTE.paperHi;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }

    // 滑动纸卡投影与本体
    ctx.save();
    ctx.translate(5, 9);
    roundedRectPath(ctx, cardRect.x, cardRect.y, cardRect.w, cardRect.h, 12);
    ctx.fillStyle = PALETTE.shadowRgba;
    ctx.fill();
    ctx.restore();

    roundedRectPath(ctx, cardRect.x, cardRect.y, cardRect.w, cardRect.h, 12);
    ctx.fillStyle = cardFill;
    ctx.fill();
    ctx.strokeStyle = cardStroke;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // 卡片内部内容回调
    ctx.save();
    roundedRectPath(ctx, cardRect.x + 2, cardRect.y + 2, cardRect.w - 4, cardRect.h - 4, 10);
    ctx.clip();
    if (typeof drawContentFn === 'function') {
      drawContentFn(ctx, cardRect, {progress: rawP, stepProgress: stepP, slideFraction, overshoot});
    }
    ctx.restore();
    ctx.restore();

    // 3) 前景模切牛皮纸卡槽（带槽口暗影、手工缝线与四角铜钉）
    ctx.save();
    ctx.translate(4, 10);
    roundedRectPath(ctx, pocketRect.x, pocketRect.y, pocketRect.w, pocketRect.h, 14);
    ctx.fillStyle = PALETTE.shadowRgba;
    ctx.fill();
    ctx.restore();

    roundedRectPath(ctx, pocketRect.x, pocketRect.y, pocketRect.w, pocketRect.h, 14);
    ctx.fillStyle = pocketFill;
    ctx.fill();
    ctx.strokeStyle = pocketBorder;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // 手工缝线装饰框
    ctx.strokeStyle = rgba(PALETTE.ink, 0.34);
    ctx.lineWidth = 1.6;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([7, 5]);
    roundedRectPath(ctx, pocketRect.x + 10, pocketRect.y + 10, pocketRect.w - 20, pocketRect.h - 20, 8);
    ctx.stroke();
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);

    // 四角古铜铆钉
    const rivetPts = [
      [pocketRect.x + 20, pocketRect.y + 20],
      [pocketRect.x + pocketRect.w - 20, pocketRect.y + 20],
      [pocketRect.x + 20, pocketRect.y + pocketRect.h - 20],
      [pocketRect.x + pocketRect.w - 20, pocketRect.y + pocketRect.h - 20],
    ];
    for (const [rx, ry] of rivetPts) {
      ctx.fillStyle = brassColor;
      ctx.beginPath();
      ctx.arc(rx, ry, 4.2, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = PALETTE.forestDark;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    if (opts.pocketLabel) {
      ctx.font = `700 ${opts.labelSize || 20}px ${opts.labelFont || FONTS.label}`;
      ctx.fillStyle = PALETTE.forestDark;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(opts.pocketLabel, pocketRect.x + pocketRect.w * 0.5, pocketRect.y + pocketRect.h * 0.52);
    }

    ctx.restore();
    return {
      visible: slideFraction > 0.01,
      direction,
      progress: rawP,
      stepProgress: stepP,
      slideFraction,
      slideOffset: direction === 'right' || direction === 'left'
        ? Math.abs(cardRect.x - pocketRect.x)
        : Math.abs(cardRect.y - pocketRect.y),
      overshoot,
      rodTip,
      cardRect,
      pocketRect,
    };
  }

  /**
   * Motion Core 2.0 原语 3：深红火漆印章 3 帧砸落压痕 + 层叠卡纸微震（drawWaxSealStampHit）
   * 按 12fps 拍二精确分解为 3 帧砸落冲击（蓄势抬起 → 砸落压痕+蜡滴飞溅 → 回弹定印），
   * 同时输出可复用的层叠卡纸微震偏移量 shake {dx, dy, rot}。严格零 strokeText / 零 Math.random。
   */
  function drawWaxSealStampHit(ctx, label = '火漆印', state = {}, opts = {}) {
    if (!ctx) return null;
    const stObj = (typeof state === 'number')
      ? {t: state, at: 0}
      : (state || {});
    const stepFps = Math.max(1, Number(opts.stepFps ?? stObj.stepFps) || STEP_FPS);
    const t = Number(stObj.t ?? opts.t ?? 0);
    const at = Number(stObj.at ?? opts.at ?? 0);
    const dt = t - at;
    const cx = Number(opts.cx ?? stObj.cx ?? 0);
    const cy = Number(opts.cy ?? stObj.cy ?? 0);
    const r = Math.max(32, Number(opts.r ?? opts.radius ?? stObj.r) || 68);
    const rot = Number(opts.rot ?? stObj.rot ?? -0.14);
    const seed = Number(opts.seed ?? 53);

    if (dt < -1e-4) {
      return {
        visible: false,
        phase: 'hidden',
        frameStep: -1,
        scale: 1.55,
        lift: 42,
        impactStrength: 0,
        shake: {dx: 0, dy: 0, rot: 0},
        rings: 0,
        settled: false,
        cx,
        cy,
        r,
      };
    }

    // 12fps 3 帧砸落状态机：f0 蓄势抬高 → f1 砸落压印 → f2 压实回弹 → f3+ 稳定落印
    const frameStep = Math.floor(Math.max(0, dt) * stepFps);
    let phase = 'settled';
    let scale = 1;
    let lift = 0;
    let impactStrength = 0;
    let alpha = 1;
    let rings = 0;

    if (frameStep === 0) {
      phase = 'approach';
      scale = 1.48;
      lift = 36;
      impactStrength = 0.25;
      alpha = 0.82;
      rings = 0;
    } else if (frameStep === 1) {
      phase = 'impact';
      scale = 0.90;
      lift = -2;
      impactStrength = 1.0;
      alpha = 1.0;
      rings = 2;
    } else if (frameStep === 2) {
      phase = 'rebound';
      scale = 1.06;
      lift = 2;
      impactStrength = 0.55;
      alpha = 1.0;
      rings = 2;
    } else {
      phase = 'settled';
      scale = 1.0;
      lift = 0;
      impactStrength = Math.exp(-(frameStep - 2) * 0.9) * 0.25;
      alpha = 1.0;
      rings = frameStep <= 4 ? 1 : 0;
    }

    // 周围卡纸多层层叠微震（3 帧后迅速阻尼归零）
    const shakeAmp = Number(opts.shakeAmp ?? 11) * impactStrength;
    const shakeVec = shakeAmp > 0.05
      ? {
        dx: (hash(frameStep * 19.3 + seed * 7.1) - 0.5) * 2 * shakeAmp,
        dy: (hash(frameStep * 31.7 + seed * 11.3) - 0.5) * 2 * shakeAmp,
        rot: (hash(frameStep * 47.9 + seed * 3.7) - 0.5) * 0.014 * impactStrength,
      }
      : {dx: 0, dy: 0, rot: 0};

    const fill = opts.fill || PALETTE.accentA;
    const deepWax = opts.deepFill || '#8F2D1C';
    const rim = opts.rim || PALETTE.amber;
    const fg = opts.fg || PALETTE.paperHi;
    const lobes = 16;

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;
    ctx.translate(cx + shakeVec.dx * 0.35, cy - lift + shakeVec.dy * 0.35);

    // 1) 砸落瞬间扩散的卡纸压痕冲击环与多层微震描边
    if (frameStep >= 1) {
      const debossR = r * 1.16;
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, debossR, 0, TAU);
      ctx.strokeStyle = rgba(PALETTE.shadow, 0.28);
      ctx.lineWidth = 3.2;
      ctx.stroke();

      for (let k = 0; k < rings; k++) {
        const ringExpand = 1.24 + k * 0.22 + (frameStep - 1) * 0.14;
        const ringAlpha = clamp((0.55 - k * 0.18) * (1 - (frameStep - 1) * 0.22), 0, 0.6);
        if (ringAlpha > 0.02) {
          ctx.beginPath();
          ctx.arc(0, 0, r * ringExpand, 0, TAU);
          ctx.strokeStyle = k === 0 ? rgba(fill, ringAlpha) : rgba(PALETTE.forestDark, ringAlpha);
          ctx.lineWidth = k === 0 ? 4 : 2.2;
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    ctx.rotate(rot + shakeVec.rot);
    ctx.scale(scale, scale);

    const traceWaxEdge = (ox, oy, rad) => {
      ctx.beginPath();
      for (let i = 0; i <= lobes * 4; i++) {
        const a = (i / (lobes * 4)) * TAU;
        const wave = 1 + 0.08 * Math.sin(a * lobes + seed) + 0.03 * Math.cos(a * 5);
        const px = ox + Math.cos(a) * rad * wave;
        const py = oy + Math.sin(a) * rad * wave;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };

    // 暖褐厚影（悬空时拉长，压落时贴紧卡纸）
    traceWaxEdge(4 + lift * 0.25, 7 + lift * 0.35, r);
    ctx.fillStyle = PALETTE.shadowRgba;
    ctx.fill();

    // 深红火漆本体 + 外凸亮脊
    traceWaxEdge(0, 0, r);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = deepWax;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 内凹压痕盘与古铜金双环
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, TAU);
    ctx.fillStyle = deepWax;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.74, 0, TAU);
    ctx.strokeStyle = rim;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.63, 0, TAU);
    ctx.fillStyle = fill;
    ctx.fill();

    // 砸落 1–2 帧四溅的小蜡滴（确定性分布）
    if (frameStep >= 1 && frameStep <= 3) {
      const dropProg = clamp((frameStep) / 3, 0.3, 1);
      for (let d = 0; d < 6; d++) {
        const da = (d / 6) * TAU + hash(seed + d * 11) * 0.5;
        const dr = r * (1.08 + dropProg * (0.28 + hash(seed + d * 19) * 0.22));
        const dotR = 3.5 + (d % 3) * 1.8;
        ctx.fillStyle = d % 2 === 0 ? fill : rim;
        ctx.beginPath();
        ctx.arc(Math.cos(da) * dr, Math.sin(da) * dr, dotR, 0, TAU);
        ctx.fill();
      }
    }

    // 印章浮雕字（零 strokeText，以压印阴影 + 亮字呈现立体感）
    const textStr = String(label || '').trim();
    if (textStr) {
      const fs = Number(opts.fontSize) || (textStr.length <= 2 ? Math.round(r * 0.48) : (textStr.length <= 4 ? Math.round(r * 0.34) : Math.round(r * 0.26)));
      ctx.font = `900 ${fs}px ${opts.font || FONTS.display}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = rgba(PALETTE.ink, 0.38);
      ctx.fillText(textStr, 1.5, 2.5);
      ctx.fillStyle = fg;
      ctx.fillText(textStr, 0, 1);
    }

    ctx.restore();
    return {
      visible: true,
      phase,
      frameStep,
      scale,
      lift,
      impactStrength,
      shake: shakeVec,
      rings,
      settled: frameStep >= 3,
      cx,
      cy,
      r,
    };
  }

  /* ---------------- 8c. 暗林背光 5 层纸雕灯箱剧场核心原语（Shadowbox Diorama 2.0） ---------------- */
  const SHADOWBOX_PALETTE = Object.freeze({
    voidDeep: '#0C1E17',
    archOuter: '#122D22',
    archMid: '#1B4332',
    archInner: '#265742',
    leafRim: '#4A7864',
    amberCore: '#F7DC9C',
    amberMid: '#E8B65A',
    goldFoil: '#D69F43',
    sunsetGlow: '#D9683A',
    crimsonWax: '#9E2B22',
    crimsonHi: '#C84B31',
    ivoryPaper: '#FBF7F0',
    shadowDeep: '#091711',
  });

  /**
   * 暗林背光 5 层纸雕灯箱剧场舞台（drawBacklitShadowboxStage）
   * - 将 lightbox-backdrop.jpg 与 3 层程序化暗墨绿前景/中景拱门剪影按 Z 轴视差缩放推进（depthScale），
   *   配合中央温润琥珀羊皮纸背光呼吸脉动与可选双扇拱门对开（curtainOpen），营造推入发光立体灯箱的剧场纵深感。
   * - 严格确定性、零 Math.random()、零 strokeText()。
   */
  function drawBacklitShadowboxStage(ctx, w = 1920, h = 1080, t = 0, opts = {}) {
    if (!ctx) return null;
    const W = Math.max(64, Number(w) || (ctx.canvas && ctx.canvas.width) || 1920);
    const H = Math.max(64, Number(h) || (ctx.canvas && ctx.canvas.height) || 1080);
    const time = Math.max(0, Number(t) || 0);
    const st = stepTime(time, opts.stepFps || STEP_FPS);
    const baseDepth = clamp(Number(opts.depthScale ?? 1.04), 0.92, 1.85);
    const breath = Number(opts.breathAmp ?? 0.008) * Math.sin(time * 0.95);
    const depthScale = baseDepth + breath;
    const glowIntensity = clamp(Number(opts.glowIntensity ?? 0.85), 0, 1.5);
    const glowPulse = 0.92 + 0.08 * Math.sin(time * 2.1 + 0.4);
    const glowColor = opts.glowColor || SHADOWBOX_PALETTE.amberCore;
    const glowMidColor = opts.glowMidColor || SHADOWBOX_PALETTE.amberMid;
    const parallaxX = Number(opts.parallaxX ?? 0);
    const parallaxY = Number(opts.parallaxY ?? 0);
    const stageH = Number(opts.stageHeight) || H;
    const focusX = Number(opts.focusX ?? W * 0.5);
    const focusY = Number(opts.focusY ?? stageH * 0.48);
    const curtainOpen = opts.curtainOpen !== undefined ? clamp(Number(opts.curtainOpen), 0, 1) : 1;
    const dim = clamp(Number(opts.dim ?? 0), 0, 0.82);

    const bdScale = depthScale;
    const midArchScale = 1 + (depthScale - 1) * 1.48;
    const foreArchScale = 1 + (depthScale - 1) * 2.15;

    ctx.save();
    // 1) 深墨绿灯箱基底
    ctx.fillStyle = SHADOWBOX_PALETTE.voidDeep;
    ctx.fillRect(0, 0, W, H);

    // 2) 中央暖琥珀背光灯箱底晕（若无母版图则作为完整背光层，若有母版图则作暖光叠加）
    if (typeof ctx.createRadialGradient === 'function') {
      const gBack = ctx.createRadialGradient(
        focusX + parallaxX * 0.08,
        focusY + parallaxY * 0.06,
        Math.min(W, H) * 0.06,
        focusX,
        focusY,
        Math.max(W, H) * 0.58,
      );
      gBack.addColorStop(0, rgba(glowColor, clamp(0.95 * glowIntensity * glowPulse, 0, 1)));
      gBack.addColorStop(0.45, rgba(glowMidColor, clamp(0.52 * glowIntensity * glowPulse, 0, 1)));
      gBack.addColorStop(1, SHADOWBOX_PALETTE.voidDeep);
      ctx.fillStyle = gBack;
      ctx.fillRect(0, 0, W, H);
    }

    // 3) 真实 5 层博物馆级背光剪纸灯箱母版（Z 轴缩放推入 + 微视差）
    const bdImg = opts.backdropImg || null;
    const iw = bdImg && (bdImg.naturalWidth || bdImg.width);
    const ih = bdImg && (bdImg.naturalHeight || bdImg.height);
    if (bdImg && iw > 0 && ih > 0 && typeof ctx.drawImage === 'function') {
      const cover = Math.max(W / iw, H / ih) * bdScale;
      const dw = iw * cover;
      const dh = ih * cover;
      const dx = (W - dw) * 0.5 + parallaxX * 0.16;
      const dy = (H - dh) * 0.5 + parallaxY * 0.12;
      ctx.drawImage(bdImg, dx, dy, dw, dh);
    }

    // 4) 情绪色背光灯箱柔光脉冲（支持暖琥珀 / 晚霞赤金 / 劫持暗绯红 / 璀璨金芒平滑变色）
    if (typeof ctx.createRadialGradient === 'function' && glowIntensity > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = opts.glowBlend || 'screen';
      const gPulse = ctx.createRadialGradient(
        focusX,
        focusY,
        Math.min(W, H) * 0.04,
        focusX,
        focusY,
        Math.max(W, H) * 0.50,
      );
      gPulse.addColorStop(0, rgba(glowColor, clamp(0.36 * glowIntensity * glowPulse, 0, 0.72)));
      gPulse.addColorStop(0.55, rgba(glowMidColor, clamp(0.18 * glowIntensity * glowPulse, 0, 0.45)));
      gPulse.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gPulse;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // 5) 暖光灯箱微尘纸屑浮游（12fps 缓慢上浮，仅分布在背光中央）
    const dustCount = Number(opts.dustCount ?? 14);
    for (let i = 0; i < dustCount; i++) {
      const seed = i * 31.7 + 9.3;
      const u = hash(seed);
      const v = hash(seed + 17.1);
      const px = W * (0.20 + u * 0.60) + Math.sin(st * 0.9 + i * 1.3) * 14 + parallaxX * 0.28;
      const py = stageH * (0.14 + ((v - st * 0.028) % 1 + 1) % 1 * 0.72);
      const rad = 2.0 + hash(seed + 5.9) * 3.4;
      const aDust = (0.22 + 0.30 * Math.sin(st * 2.2 + i * 2.1)) * clamp(glowIntensity, 0.25, 1.1);
      if (aDust > 0.03) {
        ctx.fillStyle = rgba(glowColor, aDust);
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, TAU);
        ctx.fill();
      }
    }

    // 6) 程序化 3 层前景/中景暗绿剪纸拱门与枝叶视差层（Z 轴纵深穿层核心！）
    const drawParallaxArchCutout = (scaleF, insetX, insetTop, archR, fillCol, rimCol, shOffset, pxMul) => {
      ctx.save();
      ctx.translate(W * 0.5 + parallaxX * pxMul, stageH * 0.5 + parallaxY * pxMul * 0.6);
      ctx.scale(scaleF, scaleF);
      ctx.translate(-W * 0.5, -stageH * 0.5);

      const traceCutout = (ox, oy) => {
        ctx.beginPath();
        ctx.rect(-W * 0.35 + ox, -H * 0.35 + oy, W * 1.7, H * 1.7);
        ctx.moveTo(insetX + archR + ox, insetTop + oy);
        ctx.lineTo(W - insetX - archR + ox, insetTop + oy);
        ctx.quadraticCurveTo(W - insetX + ox, insetTop + oy, W - insetX + ox, insetTop + archR + oy);
        ctx.lineTo(W - insetX + ox, stageH + 140 + oy);
        ctx.lineTo(insetX + ox, stageH + 140 + oy);
        ctx.lineTo(insetX + ox, insetTop + archR + oy);
        ctx.quadraticCurveTo(insetX + ox, insetTop + oy, insetX + archR + ox, insetTop + oy);
        ctx.closePath();
      };

      // 层间厚纸投落暗影
      traceCutout(0, shOffset);
      ctx.fillStyle = rgba(SHADOWBOX_PALETTE.shadowDeep, 0.52);
      ctx.fill('evenodd');

      // 深墨绿剪纸拱门实色体
      traceCutout(0, 0);
      ctx.fillStyle = fillCol;
      ctx.fill('evenodd');

      // 暖背光反照刀刻纸边高光（极细暖金/翠绿边）
      ctx.strokeStyle = rimCol;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(insetX, stageH + 80);
      ctx.lineTo(insetX, insetTop + archR);
      ctx.quadraticCurveTo(insetX, insetTop, insetX + archR, insetTop);
      ctx.lineTo(W - insetX - archR, insetTop);
      ctx.quadraticCurveTo(W - insetX, insetTop, W - insetX, insetTop + archR);
      ctx.lineTo(W - insetX, stageH + 80);
      ctx.stroke();

      // 拱门肩部剪纸花萼折叶装饰
      const leafSpots = [
        [insetX + 26, insetTop + archR * 0.42, 0.45],
        [W - insetX - 26, insetTop + archR * 0.42, Math.PI - 0.45],
        [insetX + 14, stageH * 0.72, -0.25],
        [W - insetX - 14, stageH * 0.72, Math.PI + 0.25],
      ];
      for (const [lx, ly, la] of leafSpots) {
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(la + Math.sin(st * 1.1 + lx) * 0.03);
        ctx.fillStyle = fillCol;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(38, -24, 72, -4);
        ctx.quadraticCurveTo(34, 18, 0, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = rimCol;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    };

    if (opts.proceduralArches !== false) {
      // 中景暗翠拱门
      drawParallaxArchCutout(
        midArchScale,
        W * 0.088,
        stageH * 0.068,
        Math.min(W, stageH) * 0.22,
        rgba(SHADOWBOX_PALETTE.archMid, 0.62),
        rgba(glowColor, 0.34),
        10,
        0.34,
      );
      // 前景深墨绿近景剪纸拱门（推入感最强）
      drawParallaxArchCutout(
        foreArchScale,
        W * 0.042,
        stageH * 0.032,
        Math.min(W, stageH) * 0.18,
        rgba(SHADOWBOX_PALETTE.archOuter, 0.84),
        rgba(SHADOWBOX_PALETTE.leafRim, 0.46),
        14,
        0.58,
      );
    }

    // 7) 可选双扇深墨绿剪纸拱门帷幕折页开启（curtainOpen: 0 闭合 → 1 敞开，用于 Z 轴穿层进入下一进灯箱）
    if (curtainOpen < 0.995) {
      const closedFrac = 1 - ease.inOutCubic(curtainOpen);
      const leafW = W * 0.52 * closedFrac;
      ctx.save();
      // 左扇剪纸拱门
      ctx.fillStyle = SHADOWBOX_PALETTE.archOuter;
      ctx.fillRect(0, 0, leafW, stageH);
      ctx.fillStyle = SHADOWBOX_PALETTE.goldFoil;
      ctx.fillRect(leafW - 6, 0, 6, stageH);
      // 右扇剪纸拱门
      ctx.fillStyle = SHADOWBOX_PALETTE.archOuter;
      ctx.fillRect(W - leafW, 0, leafW, stageH);
      ctx.fillStyle = SHADOWBOX_PALETTE.goldFoil;
      ctx.fillRect(W - leafW, 0, 6, stageH);
      // 门扉内压鎏金菱纹线
      if (leafW > 64) {
        ctx.strokeStyle = rgba(SHADOWBOX_PALETTE.goldFoil, 0.42);
        ctx.lineWidth = 2;
        roundedRectPath(ctx, 22, 34, leafW - 44, stageH - 68, 18);
        ctx.stroke();
        roundedRectPath(ctx, W - leafW + 22, 34, leafW - 44, stageH - 68, 18);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 8) 四角剧场暗角收束 + 可选剧情压暗（厌倦停顿等）
    const vig = clamp(Number(opts.vignetteStrength ?? 0.42), 0, 0.85);
    if (typeof ctx.createRadialGradient === 'function' && vig > 0.01) {
      const gVig = ctx.createRadialGradient(W * 0.5, stageH * 0.48, Math.min(W, stageH) * 0.28, W * 0.5, stageH * 0.5, Math.max(W, H) * 0.72);
      gVig.addColorStop(0, 'rgba(0,0,0,0)');
      gVig.addColorStop(1, rgba(SHADOWBOX_PALETTE.shadowDeep, vig));
      ctx.fillStyle = gVig;
      ctx.fillRect(0, 0, W, H);
    }

    if (dim > 0.005) {
      ctx.fillStyle = rgba(SHADOWBOX_PALETTE.shadowDeep, dim);
      ctx.fillRect(0, 0, W, H);
    }

    ctx.restore();
    return {
      width: W,
      height: H,
      stepT: st,
      depthScale,
      glowPulse,
      curtainOpen,
      layerScales: {
        backdrop: bdScale,
        midArch: midArchScale,
        foreArch: foreArchScale,
      },
    };
  }

  /**
   * 300gsm 多层剪纸/折纸透明道具绘制器（drawCutoutPaperProp）
   * - 支持 12fps 手作定格步进与确定性微抖
   * - 真实双层 3D 纸影（近距深墨绿投影 + 暖琥珀背光纸缘柔光）
   * - 支持精准旋转轴心锚点（anchor {x,y}）、折页弹起（popProgress）与严格等比缩放
   */
  function drawCutoutPaperProp(ctx, img, state = {}, opts = {}) {
    if (!ctx) return null;
    const stObj = (typeof state === 'number') ? {t: state} : (state || {});
    const t = Number(stObj.t ?? opts.t ?? 0);
    const stepFps = Math.max(1, Number(opts.stepFps ?? stObj.stepFps) || STEP_FPS);
    const st = opts.quantize === false ? t : stepTime(t, stepFps);

    const x = Number(stObj.x ?? opts.x ?? 0);
    const y = Number(stObj.y ?? opts.y ?? 0);
    const alpha = clamp(Number(stObj.alpha ?? opts.alpha ?? 1), 0, 1);
    if (alpha <= 0.005) {
      return {drawn: false, x, y, drawW: 0, drawH: 0, rot: 0, scale: 0, stepT: st, anchor: opts.anchor || {x: 0.5, y: 0.5}};
    }

    const popP = stObj.popProgress !== undefined
      ? clamp(Number(stObj.popProgress), 0, 1)
      : (opts.popProgress !== undefined ? clamp(Number(opts.popProgress), 0, 1) : 1);
    const popScale = popP >= 0.999 ? 1 : Math.max(0.05, ease.outBack(popP, 1.35));
    const popLift = (1 - ease.outCubic(popP)) * Number(opts.popLift ?? 28);

    const baseScale = Math.max(0.01, Math.abs(Number(stObj.scale ?? opts.scale ?? 1)));
    const scale = baseScale * popScale;
    const flipX = (stObj.flipX || opts.flipX) ? -1 : 1;
    const foldScaleX = clamp(Number(stObj.foldScaleX ?? opts.foldScaleX ?? 1), 0.05, 1.5);
    const foldScaleY = clamp(Number(stObj.foldScaleY ?? opts.foldScaleY ?? 1), 0.05, 1.5);
    const rot = Number(stObj.rot ?? opts.rot ?? 0);
    const seed = Number(opts.seed ?? 17);
    const jAmp = Number(opts.jitterAmp ?? 0.65);
    const jit = jAmp > 0 ? jitter(st, seed, jAmp) : {dx: 0, dy: 0, rot: 0};
    const anchor = opts.anchor || stObj.anchor || {x: 0.5, y: 0.5};
    const axFrac = clamp(Number(anchor.x ?? 0.5), 0, 1);
    const ayFrac = clamp(Number(anchor.y ?? 0.5), 0, 1);

    const iw = img && (img.naturalWidth || img.width);
    const ih = img && (img.naturalHeight || img.height);
    let drawW = Number(opts.width ?? stObj.width) || 0;
    let drawH = Number(opts.height ?? stObj.height) || 0;
    if (iw > 0 && ih > 0) {
      if (drawW > 0 && !(drawH > 0)) drawH = drawW * (ih / iw);
      else if (drawH > 0 && !(drawW > 0)) drawW = drawH * (iw / ih);
      else if (!(drawW > 0) && !(drawH > 0)) {
        drawW = iw;
        drawH = ih;
      }
    } else {
      drawW = drawW || 180;
      drawH = drawH || 180;
    }

    const lift = Number(stObj.lift ?? opts.lift ?? 0) + popLift;
    const shX = Number(opts.shadowOffsetX ?? 8) + lift * 0.16;
    const shY = Number(opts.shadowOffsetY ?? 14) + lift * 0.28;
    const shBlur = Number(opts.shadowBlur ?? 18) + lift * 0.22;
    const shCol = opts.shadowColor || rgba(SHADOWBOX_PALETTE.shadowDeep, Number(opts.shadowAlpha ?? 0.58));
    const rimGlow = clamp(Number(opts.rimGlow ?? stObj.rimGlow ?? 0.35), 0, 1.2);
    const rimColor = opts.rimColor || rgba(SHADOWBOX_PALETTE.amberCore, 0.42 * rimGlow);

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;
    ctx.translate(x + jit.dx, y - lift + jit.dy);
    ctx.rotate(rot + jit.rot);
    ctx.scale(flipX * scale * foldScaleX, scale * foldScaleY);

    const ox = -axFrac * drawW;
    const oy = -ayFrac * drawH;

    if (img && iw > 0 && ih > 0 && typeof ctx.drawImage === 'function') {
      // 1) 暖琥珀背光边缘柔光（模拟灯箱背光绕射 300gsm 卡纸边缘）
      if (rimGlow > 0.02) {
        ctx.save();
        ctx.shadowColor = rimColor;
        ctx.shadowBlur = Number(opts.rimBlur ?? 16);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = -2;
        ctx.drawImage(img, ox, oy, drawW, drawH);
        ctx.restore();
      }
      // 2) 深墨绿近距实体纸影 + 清晰 300gsm 道具本体
      ctx.save();
      if (opts.shadow !== false) {
        ctx.shadowColor = shCol;
        ctx.shadowBlur = shBlur;
        ctx.shadowOffsetX = shX;
        ctx.shadowOffsetY = shY;
      }
      ctx.drawImage(img, ox, oy, drawW, drawH);
      ctx.restore();
    } else {
      // 无图回退（供单测或占位渲染）：300gsm 暖白鎏金压边剪纸卡块
      if (opts.shadow !== false) {
        ctx.save();
        ctx.translate(shX * 0.5, shY * 0.5);
        roundedRectPath(ctx, ox, oy, drawW, drawH, 14);
        ctx.fillStyle = shCol;
        ctx.fill();
        ctx.restore();
      }
      roundedRectPath(ctx, ox, oy, drawW, drawH, 14);
      ctx.fillStyle = opts.fallbackFill || PALETTE.paperHi;
      ctx.fill();
      ctx.strokeStyle = opts.fallbackStroke || SHADOWBOX_PALETTE.goldFoil;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    ctx.restore();
    return {
      drawn: true,
      x,
      y,
      drawW: drawW * scale,
      drawH: drawH * scale,
      rot,
      scale,
      stepT: st,
      anchor: {x: axFrac, y: ayFrac},
    };
  }

  /**
   * 300gsm 压纹双层剪纸标牌大字（drawEmbossedPaperPlaqueText）
   * - 告别任何普通白色矩形板：采用切角深林/绯红/暗金压纹剪纸标牌 + 鎏金细框 + 铜钉
   * - 严格零 strokeText：以「深墨绿底影 + 2px 鎏金错位厚纸边 + 奶油/烫金高光顶层 fillText」构建 360px 手机小屏锐利立体大字
   */
  function drawEmbossedPaperPlaqueText(ctx, text = '', state = {}, opts = {}) {
    if (!ctx) return null;
    const raw = String(text || '').trim();
    if (!raw) return {drawn: false, text: '', x: 0, y: 0, width: 0, height: 0, fontSize: 0, stepT: 0};

    const stObj = (typeof state === 'number') ? {t: state} : (state || {});
    const t = Number(stObj.t ?? opts.t ?? 0);
    const st = opts.quantize === false ? t : stepTime(t, opts.stepFps || STEP_FPS);
    const x = Number(stObj.x ?? opts.x ?? 0);
    const y = Number(stObj.y ?? opts.y ?? 0);
    const alpha = clamp(Number(stObj.alpha ?? opts.alpha ?? 1), 0, 1);
    const progress = clamp(Number(stObj.progress ?? opts.progress ?? 1), 0, 1);
    if (alpha <= 0.005 || progress <= 0.01) {
      return {drawn: false, text: raw, x, y, width: 0, height: 0, fontSize: 0, stepT: st};
    }

    const popScale = progress >= 0.999 ? 1 : Math.max(0.1, ease.outBack(progress, 1.35));
    const scale = Math.max(0.1, Number(stObj.scale ?? opts.scale ?? 1)) * popScale;
    const rot = Number(stObj.rot ?? opts.rot ?? 0);
    const fontSize = Math.max(24, Number(opts.fontSize ?? stObj.fontSize ?? 76));
    const fontWeight = Number(opts.fontWeight ?? 900);
    const fontFamily = opts.fontFamily || '"Alibaba PuHuiTi", "Songti SC", "PingFang SC", sans-serif';
    const variant = opts.variant || 'emerald'; // emerald | crimson | gold | floating
    const showPlaque = opts.showPlaque !== false && variant !== 'floating';

    const themeMap = {
      emerald: {
        bg: '#133024',
        bgInner: '#1B4332',
        rim: SHADOWBOX_PALETTE.goldFoil,
        topFill: SHADOWBOX_PALETTE.ivoryPaper,
        extrudeFill: SHADOWBOX_PALETTE.goldFoil,
        shadowFill: 'rgba(9,23,17,0.72)',
      },
      crimson: {
        bg: '#8C241B',
        bgInner: '#A83226',
        rim: SHADOWBOX_PALETTE.amberCore,
        topFill: SHADOWBOX_PALETTE.amberCore,
        extrudeFill: '#6B1810',
        shadowFill: 'rgba(9,23,17,0.74)',
      },
      gold: {
        bg: '#163829',
        bgInner: '#1F4D39',
        rim: SHADOWBOX_PALETTE.amberCore,
        topFill: SHADOWBOX_PALETTE.amberCore,
        extrudeFill: '#B67B28',
        shadowFill: 'rgba(9,23,17,0.76)',
      },
      floating: {
        bg: null,
        bgInner: null,
        rim: SHADOWBOX_PALETTE.goldFoil,
        topFill: SHADOWBOX_PALETTE.ivoryPaper,
        extrudeFill: SHADOWBOX_PALETTE.goldFoil,
        shadowFill: 'rgba(9,23,17,0.78)',
      },
    };
    const th = themeMap[variant] || themeMap.emerald;
    const topFill = opts.topFill || th.topFill;
    const extrudeFill = opts.extrudeFill || th.extrudeFill;
    const shadowFill = opts.shadowFill || th.shadowFill;
    const extrudePx = Number(opts.extrudePx ?? Math.max(2, Math.round(fontSize * 0.032)));

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;
    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    const lines = raw.split('\n');
    let maxLineW = 0;
    for (const ln of lines) {
      const lw = typeof ctx.measureText === 'function' ? ctx.measureText(ln).width : ln.length * fontSize;
      if (lw > maxLineW) maxLineW = lw;
    }
    const lineH = fontSize * 1.18;
    const padX = Number(opts.padX ?? Math.round(fontSize * 0.62));
    const padY = Number(opts.padY ?? Math.round(fontSize * 0.34));
    const boxW = Math.max(Number(opts.minWidth ?? 0), maxLineW + padX * 2);
    const boxH = Math.max(Number(opts.minHeight ?? 0), lines.length * lineH + padY * 2);

    const jAmp = Number(opts.jitterAmp ?? 0.55);
    const jit = jAmp > 0 ? jitter(st, Number(opts.seed ?? 41), jAmp) : {dx: 0, dy: 0, rot: 0};

    ctx.translate(x + jit.dx, y + jit.dy);
    ctx.rotate(rot + jit.rot);
    ctx.scale(scale, scale);

    // 切角巴洛克剪纸标牌路径（内凹八角切角，区别于普通白矩形）
    const traceNotchedPlaque = (px, py, pw, ph, notch) => {
      const n = Math.min(notch, pw * 0.16, ph * 0.28);
      ctx.beginPath();
      ctx.moveTo(px + n, py);
      ctx.lineTo(px + pw - n, py);
      ctx.quadraticCurveTo(px + pw - n * 0.2, py + n * 0.2, px + pw, py + n);
      ctx.lineTo(px + pw, py + ph - n);
      ctx.quadraticCurveTo(px + pw - n * 0.2, py + ph - n * 0.2, px + pw - n, py + ph);
      ctx.lineTo(px + n, py + ph);
      ctx.quadraticCurveTo(px + n * 0.2, py + ph - n * 0.2, px, py + ph - n);
      ctx.lineTo(px, py + n);
      ctx.quadraticCurveTo(px + n * 0.2, py + n * 0.2, px + n, py);
      ctx.closePath();
    };

    if (showPlaque) {
      const bx = -boxW * 0.5;
      const by = -boxH * 0.5;
      const notch = Math.round(Math.min(22, boxH * 0.22));

      // 1) 深墨绿悬浮层影
      ctx.save();
      ctx.translate(5, 10);
      traceNotchedPlaque(bx, by, boxW, boxH, notch);
      ctx.fillStyle = shadowFill;
      ctx.fill();
      ctx.restore();

      // 2) 300gsm 鎏金错位厚纸底边
      traceNotchedPlaque(bx + 2, by + 4, boxW, boxH, notch);
      ctx.fillStyle = th.rim;
      ctx.fill();

      // 3) 深墨绿/绯红压纹剪纸主牌
      traceNotchedPlaque(bx, by, boxW, boxH, notch);
      ctx.fillStyle = opts.bgFill || th.bg;
      ctx.fill();
      ctx.strokeStyle = th.rim;
      ctx.lineWidth = 3;
      ctx.stroke();

      // 4) 内凹压纹鎏金双细线与左右铜铆钉
      traceNotchedPlaque(bx + 7, by + 7, boxW - 14, boxH - 14, Math.max(6, notch - 4));
      ctx.strokeStyle = rgba(th.rim, 0.58);
      ctx.lineWidth = 1.4;
      ctx.stroke();

      for (const sx of [bx + 18, bx + boxW - 18]) {
        ctx.fillStyle = th.rim;
        ctx.beginPath();
        ctx.arc(sx, 0, 4.2, 0, TAU);
        ctx.fill();
      }
    }

    // 压纹双层剪纸大字（严禁 strokeText：深影 + 2px 鎏金错位厚纸边 + 奶油高光顶层 fillText）
    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const startY = -((lines.length - 1) * lineH) * 0.5 + 2;
    for (let i = 0; i < lines.length; i++) {
      const ly = startY + i * lineH;
      const ln = lines[i];
      // 层 1：深墨绿柔和底影
      ctx.fillStyle = shadowFill;
      ctx.fillText(ln, extrudePx * 1.9, ly + extrudePx * 2.4);
      // 层 2：2px 鎏金错位厚纸边
      ctx.fillStyle = extrudeFill;
      ctx.fillText(ln, extrudePx, ly + extrudePx);
      // 层 3：奶油/烫金高光实心顶层
      ctx.fillStyle = topFill;
      ctx.fillText(ln, 0, ly);
    }

    ctx.restore();
    return {
      drawn: true,
      text: raw,
      x,
      y,
      width: boxW * scale,
      height: boxH * scale,
      fontSize,
      stepT: st,
    };
  }

  /* ---------------- 9. 四态角色插槽与 14×10 芽仔像素表情网格 ---------------- */
  const YAZAI_FACE_PALETTE = Object.freeze({
    e: PALETTE.paperHi,
    p: PALETTE.accentA,
    b: PALETTE.accentB,
    a: PALETTE.amber,
  });

  const YAZAI_FACES = Object.freeze({
    idle: [
      '..............',
      '..............',
      '..eee....eee..',
      '..eee....eee..',
      '..eee....eee..',
      '..............',
      '..............',
      '.....eeee.....',
      '..............',
      '..............',
    ],
    happy: [
      '..............',
      '...e......e...',
      '..e.e....e.e..',
      '.e...e..e...e.',
      '..............',
      '.pp........pp.',
      '....e....e....',
      '.....eeee.....',
      '..............',
      '..............',
    ],
    star: [
      '..............',
      '...a......a...',
      '..aaa....aaa..',
      '.aaaaa..aaaaa.',
      '..aaa....aaa..',
      '...a......a...',
      '....e....e....',
      '.....eeee.....',
      '..............',
      '..............',
    ],
    awkward: [
      '..............',
      '..............',
      '..eee....eee..',
      '..............',
      '...........b..',
      '...........b..',
      '....e..e..e...',
      '.....ee.ee....',
      '..............',
      '..............',
    ],
    dizzy: [
      '..............',
      '..e.e....e.e..',
      '...e......e...',
      '..e.e....e.e..',
      '..............',
      '.....eeee.....',
      '....e....e....',
      '.....eeee.....',
      '..............',
      '..............',
    ],
    dizzy_alt: [
      '..............',
      '...e......e...',
      '..eee....eee..',
      '...e......e...',
      '..............',
      '....eeeeee....',
      '....e....e....',
      '....eeeeee....',
      '..............',
      '..............',
    ],
    cool: [
      '..............',
      '..............',
      '.bbbbbbbbbbbb.',
      '.bbbeebbbbeeb.',
      '..bbbb..bbbb..',
      '..............',
      '......eeee....',
      '.....e........',
      '..............',
      '..............',
    ],
    focus: [
      '..............',
      '..ee......ee..',
      '...ee....ee...',
      '..eee....eee..',
      '..............',
      '..............',
      '....eeeeee....',
      '..............',
      '..............',
      '..............',
    ],
  });

  function drawYazaiFace(ctx, box, faceName = 'idle') {
    if (!ctx || !box) return;
    const grid = YAZAI_FACES[faceName] || YAZAI_FACES.idle;
    const rows = grid.length;
    const cols = grid[0].length;
    const cw = box.w / cols;
    const ch = box.h / rows;
    ctx.save();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const chCode = grid[r][c];
        const col = YAZAI_FACE_PALETTE[chCode];
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(box.x + c * cw, box.y + r * ch, Math.ceil(cw), Math.ceil(ch));
      }
    }
    ctx.restore();
  }

  function getCharacterSlot() {
    if (root && root.JACKY_CHARACTER_SLOT) return root.JACKY_CHARACTER_SLOT;
    if (typeof require === 'function') {
      try { return require('../_shared/character-slot.js'); } catch { /* ignore */ }
    }
    return null;
  }

  function resolveCharacterMode(opts = {}) {
    const slot = getCharacterSlot();
    return slot ? slot.resolveCharacterMode(opts, root) : (opts.characterMode || opts.character || 'yazai');
  }

  function drawYazaiSprite(ctx, img, poseCfg, x, y, opts = {}) {
    const slot = getCharacterSlot();
    if (slot) {
      const dispatched = slot.dispatchCharacterDraw(ctx, img, poseCfg, x, y, opts, 'retro-papercut');
      if (dispatched && dispatched.handled) return dispatched;
    }
    const iw = img && (img.naturalWidth || img.width);
    const ih = img && (img.naturalHeight || img.height);
    if (!img || !(iw > 0 && ih > 0)) {
      if (slot) return slot.drawNeutralCharacter(ctx, x, y, {...opts, poseCfg, styleId: 'retro-papercut'});
      return {mode: 'yazai', drawn: false};
    }

    const t = Number(opts.t) || 0;
    const st = stepTime(t);
    const targetH = Math.max(80, Number(opts.h || 320));
    const userScale = slot ? slot.resolveRigidScale(opts) : Math.max(0.1, Math.abs(Number(opts.scale ?? 1)));
    const k = (targetH / ih) * userScale;
    const flip = opts.flip || opts.flipX ? -1 : 1;
    const jit = jitter(st, opts.seed || 7, 1.0);
    const anchor = (poseCfg && poseCfg.anchors && poseCfg.anchors.foot) || {x: 0.5, y: 0.96};
    const ax = (anchor.x ?? 0.5) * iw;
    const ay = (anchor.y ?? 0.96) * ih;

    ctx.save();
    if (opts.shadow !== false) {
      ctx.fillStyle = PALETTE.shadowRgba;
      ctx.beginPath();
      ctx.ellipse(x + 4, y + 5, targetH * 0.25 * userScale, Math.max(6, targetH * 0.048 * userScale), 0, 0, TAU);
      ctx.fill();
    }
    ctx.translate(x + jit.dx, y + jit.dy);
    ctx.rotate(jit.rot + (Number(opts.r) || 0));
    // 严格等比刚体缩放 |scaleX| === |scaleY|
    ctx.scale(flip * k, k);
    ctx.drawImage(img, -ax, -ay, iw, ih);

    if (poseCfg && poseCfg.visor && opts.face && opts.face !== 'none') {
      const v = poseCfg.visor;
      drawYazaiFace(ctx, {x: v.x * iw - ax, y: v.y * ih - ay, w: v.w * iw, h: v.h * ih}, opts.face);
    }
    ctx.restore();
    return {mode: 'yazai', drawn: true, scaleX: flip * k, scaleY: k};
  }

  function drawCharacterSlot(ctx, img, poseCfg, x, y, opts = {}) {
    return drawYazaiSprite(ctx, img, poseCfg, x, y, opts);
  }

  /* ---------------- 10. 高阶舞台封装（createStage） ---------------- */
  function createStage(canvasEl, opts = {}) {
    const ctx = canvasEl && typeof canvasEl.getContext === 'function' ? canvasEl.getContext('2d') : opts.ctx;
    const preset = opts.preset || getFormatPreset(opts.ratio || 'h');
    const W = preset.w;
    const H = preset.h;
    const subTop = preset.subTop;

    return {
      canvas: canvasEl,
      ctx,
      preset,
      width: W,
      height: H,
      subTop,
      safe: preset.safe,
      focal: preset.focal,
      stepTime,
      resetCtx: () => resetCtx(ctx),
      renderBackground: (t, bOpts = {}) => drawDioramaBackdrop(ctx, t, {width: W, height: H, ...bOpts}),
      drawPaperFanLayer: (cx, cy, r, a0, a1, fOpts) => drawPaperFanLayer(ctx, cx, cy, r, a0, a1, fOpts),
      drawOrigamiFoldCard: (rect, cOpts) => drawOrigamiFoldCard(ctx, rect, cOpts),
      drawPaperSlotReveal: (rect, sOpts) => drawPaperSlotReveal(ctx, rect, sOpts),
      drawWaxSealBadge: (cx, cy, label, wOpts) => drawWaxSealBadge(ctx, cx, cy, label, wOpts),
      drawPapercutFoldFlip: (frontFn, backFn, progress, fOpts) => drawPapercutFoldFlip(ctx, frontFn, backFn, progress, fOpts),
      drawSlotPullReveal: (drawContentFn, progress, sOpts) => drawSlotPullReveal(ctx, drawContentFn, progress, sOpts),
      drawWaxSealStampHit: (label, state, wOpts) => drawWaxSealStampHit(ctx, label, state, wOpts),
      drawBacklitShadowboxStage: (t, bOpts = {}) => drawBacklitShadowboxStage(ctx, W, H, t, bOpts),
      drawCutoutPaperProp: (img, state, pOpts) => drawCutoutPaperProp(ctx, img, state, pOpts),
      drawEmbossedPaperPlaqueText: (text, state, tOpts) => drawEmbossedPaperPlaqueText(ctx, text, state, tOpts),
      renderTransitions: (t, plan, tOpts = {}) => drawDioramaTransitions(ctx, t, plan, {width: W, height: H, ...tOpts}),
      renderSubtitle: (text, highlights, sOpts = {}) => drawSubtitleBar(ctx, text, highlights, {width: W, height: H, subTop, ...sOpts}),
      yazai: (img, poseCfg, x, y, yOpts = {}) => drawYazaiSprite(ctx, img, poseCfg, x, y, yOpts),
      character: (img, poseCfg, x, y, yOpts = {}) => drawCharacterSlot(ctx, img, poseCfg, x, y, yOpts),
    };
  }

  
  function getStylePhysics() {
    const lib = (root && root.JACKY_STYLE_PHYSICS) || (typeof require === "function" ? (() => { try { return require("../_shared/style-physics.js"); } catch { return null; } })() : null);
    if (!lib) return null;
    const spec = lib.getPhysicsForStyle("retro-papercut");
    const bound = {spec};
    for (const k of spec.primitives) {
      if (typeof lib[k] === "function") bound[k] = lib[k];
    }
    return bound;
  }

  const api = Object.freeze({
    PALETTE,
    SHADOWBOX_PALETTE,
    FONTS,
    HIGHLIGHTS,
    YAZAI_FACE_PALETTE,
    YAZAI_FACES,
    STEP_FPS,
    SUBTITLE_SAFE_BOTTOM,
    TRANSITION_KINDS,
    FORMAT_PRESETS,
    resolveRatio,
    getFormatPreset,
    resolvePageFormat,
    applyPageFormat,
    clamp,
    lerp,
    prog,
    deg,
    hash,
    mulberry32,
    ease,
    hexToRgb,
    rgba,
    stepTime,
    stampImpact,
    unfoldReveal,
    sway,
    jitter,
    shake,
    planTransitions,
    tokenizeHighlights,
    resetCtx,
    craftPaperContour,
    traceContourPath,
    drawPaperFanLayer,
    drawDioramaBackdrop,
    drawOrigamiFoldCard,
    drawPaperSlotReveal,
    drawWaxSealBadge,
    drawPapercutFoldFlip,
    drawSlotPullReveal,
    drawWaxSealStampHit,
    drawBacklitShadowboxStage,
    drawCutoutPaperProp,
    drawEmbossedPaperPlaqueText,
    drawDioramaTransitions,
    transitionShake,
    drawSubtitleBar,
    drawYazaiFace,
    drawYazaiSprite,
    drawCharacterSlot,
    resolveCharacterMode,
    getStylePhysics,
    createStage,
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.RETRO_PAPERCUT = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
