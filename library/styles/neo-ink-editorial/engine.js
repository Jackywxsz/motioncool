/* 新中式留白水墨全画布运行时引擎（library/styles/neo-ink-editorial/engine.js）
 * 核心能力：
 *  1) 宣纸底材与呼吸留白（drawRicePaper / renderInkStage）：
 *     - 支持 light（温润米白生宣 #F6F2E9，保持 45%–55% 大片东方留白）与 dark（暮墨留白暗底 #1E2226）；
 *     - 程序化细宣纸纤维纹理 + 极淡米褐微斑 + 柔和边角淡墨云气，零 Math.random()，跨序 seek(t) 逐像素一致。
 *  2) 东方水墨山水与视觉母题（全部确定性 Canvas 原语）：
 *     - drawInkMountains：多层次淡墨与青灰石色层叠远山 + 柔和雾气留白带，云烟随 t 缓慢水平漂移；
 *     - drawPineBranch / drawInkBamboo：角落克制焦墨写意松枝与墨竹，随微风极轻缓摇曳；
 *     - drawInkRockPedestal：淡墨皴笔山石 + 石绿青苔台座与细草，供芽仔稳立接地；
 *     - drawInkEnso：有机毛笔粗细过渡 + 干笔飞白水墨禅圆 + 湿墨晕边，支持沿路径逐笔书写展开；
 *     - drawInkBrushDivider / drawInkArrow：枯笔渐细水墨分隔线与细墨连接箭头（可配朱砂点缀）；
 *     - drawVermilionSeal：朱砂篆刻方印/闲章（阴文/阳文、手工石刻残边微白斑、刚体落印缩放 + 印泥涟漪）；
 *     - drawVerticalTag / drawEditorialCard / drawInkScrollFrame：宋明编排竖排题签、细墨双线宣纸卡与卷轴装裱框；
 *     - drawInkCaption：底部宣纸底细墨框旁白字幕条（左右极细朱砂饰线，关键词朱砂下划线/淡朱砂高亮，严守 0 ctx.strokeText）。
 *  3) 水墨芽仔与刚体纪律（evalYazaiInkMotion / drawYazaiFace / drawBuiltinNeoInkYazai / drawYazaiSprite）：
 *     - 严格等比刚体缩放（scaleX === scaleY），微幅呼吸倾角 ≤ ±2.5°；
 *     - 支持 rock-stand（立于青苔墨石台座）与 scroll-peek（扒于卷轴/宣纸卡边沿）双态；
 *     - 支持无 PNG 时的水墨代码芽仔回退，以及真实透明 PNG 挂载与 visor/anchors 标定。
 *  4) 四种水墨专属转场自动轮换（同种不连 3 次）：ink-wash / scroll-unroll / mist-drift / seal-stamp。
 *
 * 确定性约束：零 Math.random()，零 ctx.strokeText，跨序 seek(t) 逐像素一致。
 * 兼容：浏览器 <script> 挂载 window.NEO_INK_EDITORIAL，同时支持 Node require / import 单元测试。
 */
(function (root) {
  'use strict';

  const W_DEFAULT = 1920;
  const H_DEFAULT = 1080;
  const TAU = Math.PI * 2;
  const BRAND_BAR_HEIGHT = 4;
  const SCENE_THEMES = Object.freeze(['light', 'dark']);

  /* ---------------- 1. 共享三画幅预设（优先复用 _shared/format.js） ---------------- */
  const BUILTIN_RATIO_ALIASES = Object.freeze({
    h: 'h', '16:9': 'h', '16x9': 'h', '16_9': 'h',
    h43: 'h43', '4:3': 'h43', '4x3': 'h43', '4_3': 'h43',
    v34: 'v34', '3:4': 'v34', '3x4': 'v34', '3_4': 'v34',
  });

  const BUILTIN_FORMAT_PRESETS = Object.freeze({
    h: Object.freeze({
      id: 'h', alias: '16:9', label: '16:9 横版', orientation: 'landscape',
      w: 1920, h: 1080, subTop: 908, subH: 172,
      safe: Object.freeze({x: 80, y: 56, w: 1760, h: 832}),
      focal: Object.freeze({x: 960, y: 455}),
      maxSubChars: 18,
    }),
    h43: Object.freeze({
      id: 'h43', alias: '4:3', label: '4:3 图文横版', orientation: 'landscape',
      w: 1440, h: 1080, subTop: 908, subH: 172,
      safe: Object.freeze({x: 64, y: 56, w: 1312, h: 832}),
      focal: Object.freeze({x: 720, y: 455}),
      maxSubChars: 14,
    }),
    v34: Object.freeze({
      id: 'v34', alias: '3:4', label: '3:4 竖版', orientation: 'portrait',
      w: 1080, h: 1440, subTop: 1236, subH: 204,
      safe: Object.freeze({x: 56, y: 76, w: 968, h: 1132}),
      focal: Object.freeze({x: 540, y: 620}),
      maxSubChars: 12,
    }),
  });

  function sharedFmt() {
    return (root && root.JACKY_FORMAT) || null;
  }

  const FORMAT_PRESETS = (sharedFmt() && sharedFmt().FORMAT_PRESETS) || BUILTIN_FORMAT_PRESETS;

  function resolveRatio(input) {
    const sf = sharedFmt();
    if (sf && typeof sf.resolveRatio === 'function') return sf.resolveRatio(input);
    if (input === undefined || input === null || input === '') return 'h';
    const hit = BUILTIN_RATIO_ALIASES[String(input).trim().toLowerCase()];
    if (!hit) throw new Error(`不支持的画幅 "${input}"，可选：h (16:9)、h43 (4:3)、v34 (3:4)`);
    return hit;
  }

  function getFormatPreset(input) {
    return FORMAT_PRESETS[resolveRatio(input)];
  }

  function detectPresetBySize(w, h) {
    for (const id of ['h', 'h43', 'v34']) {
      const p = FORMAT_PRESETS[id];
      if (p.w === w && p.h === h) return p;
    }
    return null;
  }

  function resolvePageFormat(opts = {}) {
    const sf = sharedFmt();
    if (sf && typeof sf.resolvePageFormat === 'function') return sf.resolvePageFormat(opts);
    let raw = opts.ratio;
    if (!raw && typeof location !== 'undefined' && location && typeof location.search === 'string') {
      const q = new URLSearchParams(location.search).get('ratio');
      if (q) raw = q;
    }
    if (!raw && root && root.TL && root.TL.ratio) raw = root.TL.ratio;
    if (!raw && root && root.RATIO) raw = root.RATIO;
    return getFormatPreset(raw || 'h');
  }

  function applyPageFormat(presetInput, canvasEl) {
    const sf = sharedFmt();
    if (sf && typeof sf.applyPageFormat === 'function') return sf.applyPageFormat(presetInput, canvasEl);
    const preset = typeof presetInput === 'string' || !presetInput ? getFormatPreset(presetInput) : presetInput;
    if (root) {
      root.RATIO = preset.id;
      root.CANVAS_W = preset.w;
      root.CANVAS_H = preset.h;
      root.SUB_TOP = preset.subTop;
      root.SUB_H = preset.subH;
      root.SAFE_BOX = preset.safe;
      root.FOCAL = preset.focal;
      root.FORMAT_PRESET = preset;
    }
    if (typeof document !== 'undefined' && document.documentElement) {
      const s = document.documentElement.style;
      s.setProperty('--canvas-w', `${preset.w}px`);
      s.setProperty('--canvas-h', `${preset.h}px`);
      s.setProperty('--sub-top', `${preset.subTop}px`);
      s.setProperty('--sub-h', `${preset.subH}px`);
      s.setProperty('--safe-w', `${preset.safe.w}px`);
      if (document.body) document.body.dataset.ratio = preset.id;
    }
    if (canvasEl) {
      canvasEl.width = preset.w;
      canvasEl.height = preset.h;
    }
    return preset;
  }

  /* ---------------- 2. 宣纸水墨与朱砂印章色板、字体与高亮 ---------------- */
  const PALETTE = Object.freeze({
    paper: '#F6F2E9',
    paperWarm: '#F2ECE0',
    paperCard: '#FAF7F0',
    paperEdge: '#E6DEC9',
    ink: '#1F1E1C',
    inkDeep: '#141311',
    inkCharcoal: '#2B2D2E',
    inkNight: '#1E2226',
    inkMist: '#5B5750',
    inkWash: '#9A9891',
    inkCeladon: '#7A8B8A',
    vermilion: '#B83227',
    vermilionBright: '#C4362B',
    vermilionDeep: '#93231A',
    mossJade: '#6B8568',
    mossDark: '#465C47',
    mossLight: '#93AA8C',
    goldMuted: '#B5945B',
    accentA: '#B83227',
    accentB: '#6B8568',
    sub: '#FAF7F0',
    mutedInk: '#5B5750',
    sprout: '#6B9B54',
    sproutDark: '#3F6632',
    visorDark: '#161514',
    shadow: 'rgba(31, 30, 28, 0.16)',
  });

  const FONTS = Object.freeze({
    display: '"Songti SC", "STSong", "Noto Serif SC", "Source Han Serif SC", "PingFang SC", serif',
    hand: '"Kaiti SC", "STKaiti", "Xiaolai", "PingFang SC", cursive',
    ui: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif',
    latin: 'Georgia, "Times New Roman", serif',
  });

  const disp = (s, w = 700) => `${w} ${s}px ${FONTS.display}`;
  const ui = (s, w = 600) => `${w} ${s}px ${FONTS.ui}`;
  const hand = (s, w = 500) => `${w} ${s}px ${FONTS.hand}`;
  const latin = (s, w = 600) => `${w} ${s}px ${FONTS.latin}`;

  const HIGHLIGHTS = Object.freeze({
    A: Object.freeze({bg: 'rgba(184, 50, 39, 0.13)', solid: '#B83227', fg: '#FAF7F0', textColor: '#9E251B', stroke: '#B83227'}),
    B: Object.freeze({bg: 'rgba(107, 133, 104, 0.16)', solid: '#5D7A62', fg: '#FAF7F0', textColor: '#3E5944', stroke: '#5D7A62'}),
    emphasis: Object.freeze({bg: 'rgba(184, 50, 39, 0.08)', fg: '#1F1E1C', textColor: '#1F1E1C', stroke: '#B83227'}),
  });

  const YAZAI_FACE_PALETTE = Object.freeze({
    eye: '#FAF6EC',
    warmGold: '#E8D2A2',
    vermilion: '#D14B3A',
    brow: '#E5DCCB',
    mouth: '#FAF6EC',
    visor: '#161514',
  });

  const YAZAI_FACES = Object.freeze([
    'none', 'idle', 'happy', 'smile', 'star', 'surprise', 'thinking', 'blink', 'determined',
  ]);

  /* ---------------- 3. 确定性数学、缓动与伪随机（零 Math.random） ---------------- */
  const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const prog = (t, s, d) => clamp((t - s) / Math.max(1e-4, d), 0, 1);
  const P = prog;
  const deg = (a) => (a * Math.PI) / 180;
  const outC = (p) => 1 - Math.pow(1 - clamp(p, 0, 1), 3);
  const inOutC = (p) => {
    const x = clamp(p, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  };
  const outBack = (p) => {
    const x = clamp(p, 0, 1);
    const c1 = 1.25;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  };

  function hsh(n) {
    let x = Math.imul(Math.floor(n) ^ 0x9e3779b9, 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  }

  function mulberry32(seed) {
    let a = (Math.floor(seed) >>> 0) || 1;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgba(hex, alpha = 1) {
    const clean = String(hex || '#1F1E1C').replace('#', '');
    if (clean.length !== 6) return `rgba(31, 30, 28, ${clamp(alpha, 0, 1).toFixed(3)})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
  }

  /* ---------------- 4. 文本测量、折行与字体预热 ---------------- */
  const _widthCache = new Map();
  function clearWidthCache() {
    _widthCache.clear();
  }

  function tw(ctx, text, fontStr) {
    const s = String(text || '');
    if (!s) return 0;
    const f = fontStr || (ctx && ctx.font) || ui(28);
    const key = `${f}\0${s}`;
    if (_widthCache.has(key)) return _widthCache.get(key);
    let w = 0;
    if (ctx && typeof ctx.measureText === 'function') {
      const prev = ctx.font;
      if (fontStr && prev !== fontStr) ctx.font = fontStr;
      w = ctx.measureText(s).width;
      if (fontStr && prev !== fontStr) ctx.font = prev;
    } else {
      w = s.length * 24;
    }
    if (_widthCache.size > 4000) _widthCache.clear();
    _widthCache.set(key, w);
    return w;
  }

  function wrapText(ctx, text, maxW, fontStr, maxLines = 4) {
    const raw = String(text || '').trim();
    if (!raw) return [];
    const lines = [];
    for (const para of raw.split('\n')) {
      const chars = Array.from(para);
      let cur = '';
      for (const ch of chars) {
        const next = cur + ch;
        if (cur && tw(ctx, next, fontStr) > maxW) {
          lines.push(cur);
          cur = ch;
          if (lines.length >= maxLines) return lines;
        } else {
          cur = next;
        }
      }
      if (cur && lines.length < maxLines) lines.push(cur);
    }
    return lines;
  }

  async function preloadFonts(sampleText = '') {
    if (typeof document === 'undefined' || !document.fonts || !document.fonts.load) return;
    const sample = String(sampleText || '大道至简思维心法观势破局复利留白水墨朱砂印章卷壹贰叁');
    const loads = [
      document.fonts.load(disp(72, 700), sample),
      document.fonts.load(disp(42, 700), sample),
      document.fonts.load(ui(30, 600), sample),
      document.fonts.load(hand(30, 500), sample),
      document.fonts.load(latin(24, 600), 'NEO INK 0123456789'),
    ];
    try {
      await Promise.allSettled(loads);
      await document.fonts.ready;
    } catch {
      /* 字体加载失败时使用系统宋体/黑体回退 */
    }
    clearWidthCache();
  }

  function resetCtx(ctx) {
    if (!ctx) return;
    if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'source-over';
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(Number(r) || 0, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function safeRadialGradient(ctx, x0, y0, r0, x1, y1, r1, stops) {
    if (typeof ctx.createRadialGradient !== 'function') {
      return stops[0][1];
    }
    const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
    for (const [pos, col] of stops) g.addColorStop(pos, col);
    return g;
  }

  function safeLinearGradient(ctx, x0, y0, x1, y1, stops) {
    if (typeof ctx.createLinearGradient !== 'function') {
      return stops[0][1];
    }
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [pos, col] of stops) g.addColorStop(pos, col);
    return g;
  }

  /* ---------------- 5. 宣纸底材（drawRicePaper） ---------------- */
  /**
   * 渲染程序化宣纸底材：
   * - theme: 'light'（温润生宣 #F6F2E9，默认） | 'dark'（暮墨留白暗底 #1E2226）
   * - 包含细宣纸纤维丝缕、极淡米褐微斑与柔和边角淡墨云气，严格确定性无 Math.random()。
   */
  function drawRicePaper(ctx, opts = {}) {
    const w = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const h = opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT;
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const seed = opts.seed ?? 108;
    const rng = mulberry32(seed);

    ctx.save();
    // 1) 基础纸底与柔和光照晕
    if (theme === 'dark') {
      ctx.fillStyle = safeRadialGradient(ctx, w * 0.48, h * 0.36, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.78, [
        [0, '#282E34'],
        [0.55, '#1E2226'],
        [1, '#14171A'],
      ]);
      ctx.fillRect(0, 0, w, h);

      // 暮墨微光云气
      ctx.fillStyle = safeRadialGradient(ctx, w * 0.34, h * 0.28, 20, w * 0.34, h * 0.28, w * 0.42, [
        [0, 'rgba(232, 224, 206, 0.06)'],
        [1, 'rgba(232, 224, 206, 0)'],
      ]);
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = safeRadialGradient(ctx, w * 0.45, h * 0.42, 60, w * 0.5, h * 0.5, Math.max(w, h) * 0.78, [
        [0, '#FAF7F0'],
        [0.58, PALETTE.paper],
        [1, '#ECE4D5'],
      ]);
      ctx.fillRect(0, 0, w, h);

      // 四角极淡熟宣/水墨云气晕染，强化东方纸张呼吸感
      const cornerClouds = [
        [w * 0.06, h * 0.08, w * 0.28, 'rgba(130, 126, 118, 0.075)'],
        [w * 0.94, h * 0.14, w * 0.30, 'rgba(138, 146, 142, 0.065)'],
        [w * 0.12, h * 0.90, w * 0.32, 'rgba(176, 162, 138, 0.08)'],
        [w * 0.90, h * 0.88, w * 0.30, 'rgba(128, 132, 126, 0.07)'],
      ];
      for (const [cx, cy, rad, col] of cornerClouds) {
        ctx.fillStyle = safeRadialGradient(ctx, cx, cy, 10, cx, cy, rad, [
          [0, col],
          [1, 'rgba(246, 242, 233, 0)'],
        ]);
        ctx.fillRect(0, 0, w, h);
      }
    }

    // 2) 程序化宣纸细纤维丝缕（轻柔有机，绝不抢内容）
    const areaRatio = clamp((w * h) / (1920 * 1080), 0.35, 1.8);
    const fiberCount = Math.round((opts.fiberCount ?? 210) * areaRatio);
    ctx.lineCap = 'round';
    for (let i = 0; i < fiberCount; i++) {
      const fx = rng() * w;
      const fy = rng() * h;
      const len = 14 + rng() * 44;
      const ang = (rng() - 0.5) * Math.PI;
      const bend = (rng() - 0.5) * 10;
      const x2 = fx + Math.cos(ang) * len;
      const y2 = fy + Math.sin(ang) * len;
      const mx = (fx + x2) * 0.5 - Math.sin(ang) * bend;
      const my = (fy + y2) * 0.5 + Math.cos(ang) * bend;

      const isWarm = rng() > 0.35;
      const alpha = theme === 'dark'
        ? (0.018 + rng() * 0.028)
        : (0.028 + rng() * 0.044);
      ctx.strokeStyle = theme === 'dark'
        ? `rgba(232, 225, 210, ${alpha.toFixed(3)})`
        : (isWarm
          ? `rgba(148, 134, 110, ${alpha.toFixed(3)})`
          : `rgba(255, 253, 248, ${(alpha * 1.35).toFixed(3)})`);
      ctx.lineWidth = 0.55 + rng() * 0.85;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(mx, my, x2, y2);
      ctx.stroke();
    }

    // 3) 极淡宣纸矿石微斑点
    const speckCount = Math.round((opts.speckCount ?? 150) * areaRatio);
    for (let i = 0; i < speckCount; i++) {
      const sx = rng() * w;
      const sy = rng() * h;
      const sr = 0.6 + rng() * 1.5;
      const a = theme === 'dark' ? (0.02 + rng() * 0.03) : (0.03 + rng() * 0.055);
      ctx.fillStyle = theme === 'dark'
        ? `rgba(220, 214, 200, ${a.toFixed(3)})`
        : (rng() > 0.45
          ? `rgba(134, 122, 102, ${a.toFixed(3)})`
          : `rgba(98, 94, 86, ${(a * 0.8).toFixed(3)})`);
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, TAU);
      ctx.fill();
    }

    // 4) 极细宣纸内边距饰线（可选，默认轻微纸框感）
    if (opts.innerRule) {
      const inset = opts.innerRuleInset ?? 22;
      ctx.strokeStyle = theme === 'dark' ? 'rgba(235, 228, 212, 0.16)' : 'rgba(31, 30, 28, 0.12)';
      ctx.lineWidth = 1;
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
    }

    ctx.restore();
    return {width: w, height: h, theme};
  }

  /* ---------------- 6. 水墨远山与流动云雾（drawInkMountains） ---------------- */
  /**
   * 绘制多层次半透明淡墨与青灰石色层叠远山 + 缓慢漂移雾气留白带。
   * 支持 light / dark 双主题及任意画幅，t 驱动云烟轻缓水平漂移。
   */
  function drawInkMountains(ctx, opts = {}) {
    const w = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const h = opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT;
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const t = Number(opts.t) || 0;
    const seed = opts.seed ?? 307;
    const baseY = opts.baseY ?? Math.round(h * 0.64);
    const amplitude = opts.amplitude ?? Math.round(h * 0.19);
    const alphaScale = opts.alpha ?? 1;
    const mode = opts.mode || 'horizon'; // 'horizon' | 'split-flank'

    const layers = opts.layers || (theme === 'dark'
      ? [
        {yOff: -amplitude * 0.46, amp: amplitude * 0.72, colTop: '#3B444C', colBot: '#1E2226', alpha: 0.46, freq: 1.0, phase: 0.4, drift: 4},
        {yOff: -amplitude * 0.16, amp: amplitude * 0.56, colTop: '#2E363C', colBot: '#1A1E22', alpha: 0.66, freq: 1.45, phase: 2.1, drift: 8},
        {yOff: amplitude * 0.14, amp: amplitude * 0.42, colTop: '#1A1E22', colBot: '#131619', alpha: 0.82, freq: 1.9, phase: 4.0, drift: 12},
      ]
      : [
        {yOff: -amplitude * 0.44, amp: amplitude * 0.72, colTop: '#A8ADA9', colBot: '#F6F2E9', alpha: 0.24, freq: 1.0, phase: 0.5, drift: 3.5},
        {yOff: -amplitude * 0.14, amp: amplitude * 0.54, colTop: '#8C9693', colBot: '#F6F2E9', alpha: 0.22, freq: 1.4, phase: 2.3, drift: 6.5},
        {yOff: amplitude * 0.16, amp: amplitude * 0.36, colTop: '#7B8580', colBot: '#F6F2E9', alpha: 0.18, freq: 1.85, phase: 4.2, drift: 10},
      ]);

    ctx.save();
    const steps = 84;
    layers.forEach((ly, idx) => {
      const yBase = baseY + ly.yOff;
      const fadeBottom = yBase + ly.amp * 1.12;
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = u * w;
        // 经典山水主峰与缓坡组合（留出中左/中央通透阅读留白）
        const flankEnv = mode === 'split-flank'
          ? (0.35 + 0.65 * Math.pow(Math.abs(u - 0.44) * 1.8, 1.15))
          : (0.45 + 0.55 * Math.sin(u * Math.PI * 1.15 + idx * 0.55) * 0.5 + 0.38 * Math.cos((u - 0.72) * Math.PI * 1.5));
        const wave = Math.sin(u * Math.PI * 2.2 * ly.freq + ly.phase + hsh(seed + idx) * 2) * 0.46
          + Math.sin(u * Math.PI * 4.7 * ly.freq + ly.phase * 1.7) * 0.26
          + Math.cos(u * Math.PI * 8.3 * ly.freq + idx * 1.9) * 0.11;
        const peak = Math.max(0, 0.52 + wave) * ly.amp * clamp(flankEnv, 0.28, 1.15);
        pts.push({x, y: yBase - peak});
      }

      ctx.beginPath();
      ctx.moveTo(0, fadeBottom);
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.lineTo(pts[i].x, pts[i].y);
        else {
          const prev = pts[i - 1];
          const mx = (prev.x + pts[i].x) * 0.5;
          const my = (prev.y + pts[i].y) * 0.5;
          ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
        }
      }
      ctx.lineTo(w, pts[pts.length - 1].y);
      ctx.lineTo(w, fadeBottom);
      ctx.closePath();

      const topY = Math.min(...pts.map((p) => p.y));
      const a = clamp(ly.alpha * alphaScale, 0, 1);
      ctx.fillStyle = safeLinearGradient(ctx, 0, topY, 0, fadeBottom, [
        [0, hexToRgba(ly.colTop, a)],
        [0.62, hexToRgba(ly.colTop, a * 0.48)],
        [1, hexToRgba(ly.colBot, 0)],
      ]);
      ctx.fill();

      // 极淡山脊墨线勾勒（提升国画山石骨感，克制不喧宾夺主）
      if (idx === layers.length - 1 || theme === 'dark') {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.strokeStyle = theme === 'dark'
          ? `rgba(210, 206, 196, ${(0.08 * alphaScale).toFixed(3)})`
          : `rgba(74, 78, 76, ${(0.09 * alphaScale).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      // 层间流动云烟留白带（由 t 确定性缓慢漂移）
      const mistCount = 3;
      for (let m = 0; m < mistCount; m++) {
        const speed = ly.drift * (0.7 + m * 0.25);
        const span = w + 520;
        const rawX = (hsh(seed + idx * 31 + m * 13) * span + t * speed) % span - 260;
        const my = yBase + (m - 1) * (ly.amp * 0.24) + Math.sin(t * 0.45 + m + idx) * 4;
        const rx = w * (0.16 + hsh(seed + m * 17 + idx) * 0.14);
        const ry = 22 + hsh(seed + m * 23 + idx) * 28;
        const mistCol = theme === 'dark' ? '#D6D1C4' : '#FAF7F0';
        const mistAlpha = theme === 'dark' ? (0.045 * alphaScale) : (0.52 * alphaScale);

        ctx.save();
        ctx.translate(rawX, my);
        ctx.scale(1, ry / rx);
        ctx.fillStyle = safeRadialGradient(ctx, 0, 0, rx * 0.08, 0, 0, rx, [
          [0, hexToRgba(mistCol, mistAlpha)],
          [0.6, hexToRgba(mistCol, mistAlpha * 0.45)],
          [1, hexToRgba(mistCol, 0)],
        ]);
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    });

    ctx.restore();
    return {layers: layers.length, theme, baseY};
  }

  /* ---------------- 7. 探角松枝（drawPineBranch）与写意墨竹（drawInkBamboo） ---------------- */
  function drawPineNeedleCluster(ctx, cx, cy, baseAngle, radius, inkHex, alpha = 0.9, seed = 11) {
    const rng = mulberry32(seed);
    ctx.save();
    ctx.translate(cx, cy);
    // 底层极淡湿墨松针晕垫
    ctx.fillStyle = hexToRgba(inkHex, alpha * 0.13);
    ctx.beginPath();
    ctx.ellipse(
      Math.cos(baseAngle) * radius * 0.45,
      Math.sin(baseAngle) * radius * 0.45,
      radius * 0.62,
      radius * 0.34,
      baseAngle,
      0,
      TAU,
    );
    ctx.fill();

    const needles = 13 + Math.floor(rng() * 5);
    const spread = 1.65;
    ctx.lineCap = 'round';
    for (let i = 0; i < needles; i++) {
      const frac = needles > 1 ? (i / (needles - 1) - 0.5) : 0;
      const ang = baseAngle + frac * spread + (rng() - 0.5) * 0.08;
      const len = radius * (0.72 + (1 - Math.abs(frac) * 1.1) * 0.32 + (rng() - 0.5) * 0.14);
      ctx.strokeStyle = hexToRgba(inkHex, alpha * (0.62 + rng() * 0.36));
      ctx.lineWidth = 1.15 + rng() * 0.85;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 绘制左上/右上探角焦墨写意松枝（含柔和微风摇曳）。 */
  function drawPineBranch(ctx, opts = {}) {
    const w = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const corner = opts.corner === 'tr' ? 'tr' : 'tl';
    const scale = opts.scale ?? (w < 1200 ? 0.78 : 1.0);
    const t = Number(opts.t) || 0;
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const inkHex = opts.color || (theme === 'dark' ? '#CFC9BC' : '#262421');
    const alpha = opts.alpha ?? (theme === 'dark' ? 0.55 : 0.90);
    const seed = opts.seed ?? 409;

    const anchorX = opts.x ?? (corner === 'tr' ? w + 12 : -12);
    const anchorY = opts.y ?? 58;
    const flipX = corner === 'tr' ? -1 : 1;
    const sway = Math.sin(t * 0.85 + 0.5) * 0.014; // 极轻缓微风摆角（< 1°）

    ctx.save();
    ctx.translate(anchorX, anchorY);
    ctx.scale(flipX * scale, scale);
    ctx.rotate(sway);

    // 苍劲焦墨主枝干（粗细有机过渡）
    const drawTwig = (pts, startW, endW, colAlpha = 1) => {
      const segs = 22;
      for (let i = 0; i < segs; i++) {
        const u0 = i / segs;
        const u1 = (i + 1) / segs;
        const ptAt = (u) => {
          const inv = 1 - u;
          return {
            x: inv * inv * inv * pts[0].x + 3 * inv * inv * u * pts[1].x + 3 * inv * u * u * pts[2].x + u * u * u * pts[3].x,
            y: inv * inv * inv * pts[0].y + 3 * inv * inv * u * pts[1].y + 3 * inv * u * u * pts[2].y + u * u * u * pts[3].y,
          };
        };
        const p0 = ptAt(u0);
        const p1 = ptAt(u1);
        ctx.strokeStyle = hexToRgba(inkHex, alpha * colAlpha * (0.94 - u0 * 0.14));
        ctx.lineWidth = lerp(startW, endW, u0);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
    };

    // 主干
    drawTwig([{x: 0, y: 10}, {x: 84, y: 34}, {x: 170, y: 66}, {x: 278, y: 42}], 12.5, 3.2, 0.96);
    // 上扬支枝
    drawTwig([{x: 78, y: 31}, {x: 122, y: 12}, {x: 162, y: -12}, {x: 214, y: -22}], 6.2, 2.2, 0.92);
    // 下探小枝
    drawTwig([{x: 138, y: 50}, {x: 172, y: 78}, {x: 204, y: 98}, {x: 244, y: 104}], 4.8, 1.8, 0.88);
    // 远梢细枝
    drawTwig([{x: 218, y: 54}, {x: 262, y: 38}, {x: 302, y: 18}, {x: 334, y: 16}], 3.6, 1.4, 0.84);

    // 层次松针簇（前浓后淡）
    const clusters = [
      {x: 68, y: 16, ang: -1.1, r: 44, a: 0.72},
      {x: 112, y: 6, ang: -1.5, r: 48, a: 0.82},
      {x: 168, y: -16, ang: -1.35, r: 52, a: 0.90},
      {x: 218, y: -24, ang: -1.15, r: 46, a: 0.86},
      {x: 142, y: 68, ang: -0.65, r: 44, a: 0.78},
      {x: 208, y: 98, ang: -0.95, r: 48, a: 0.88},
      {x: 252, y: 102, ang: -0.70, r: 42, a: 0.82},
      {x: 278, y: 40, ang: -1.25, r: 54, a: 0.92},
      {x: 330, y: 16, ang: -1.05, r: 44, a: 0.84},
      {x: 182, y: 48, ang: -1.6, r: 42, a: 0.76},
    ];
    clusters.forEach((cl, idx) => {
      drawPineNeedleCluster(ctx, cl.x, cl.y, cl.ang, cl.r, inkHex, alpha * cl.a, seed + idx * 17);
    });

    ctx.restore();
    return {corner, anchorX, anchorY, scale};
  }

  /** 绘制角落写意墨竹（节节高竹竿 + 撇捺竹叶）。 */
  function drawInkBamboo(ctx, opts = {}) {
    const w = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const h = opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT;
    const corner = opts.corner || 'tr';
    const scale = opts.scale ?? (w < 1200 ? 0.8 : 1.0);
    const t = Number(opts.t) || 0;
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const inkHex = opts.color || (theme === 'dark' ? '#C4C8BE' : '#2D312C');
    const alpha = opts.alpha ?? (theme === 'dark' ? 0.48 : 0.76);
    const sway = Math.sin(t * 0.9 + 1.1) * 0.016;

    const isRight = corner === 'tr' || corner === 'br';
    const isTop = corner === 'tr' || corner === 'tl';
    const anchorX = opts.x ?? (isRight ? w - 46 : 46);
    const anchorY = opts.y ?? (isTop ? -10 : h + 10);

    const drawLeaf = (lx, ly, ang, len, wid, colAlpha) => {
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(ang);
      ctx.fillStyle = hexToRgba(inkHex, alpha * colAlpha);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(len * 0.34, -wid, len, 0);
      ctx.quadraticCurveTo(len * 0.34, wid, 0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    ctx.save();
    ctx.translate(anchorX, anchorY);
    ctx.scale(isRight ? -scale : scale, isTop ? scale : -scale);
    ctx.rotate(sway);

    // 两根错落墨竹竿（一浓一淡）
    const stalks = [
      {x0: 14, y0: 0, dx: 54, len: 290, w: 6.2, a: 0.82},
      {x0: 56, y0: -6, dx: 36, len: 210, w: 4.4, a: 0.48},
    ];
    for (const st of stalks) {
      const nodes = 4;
      for (let i = 0; i < nodes; i++) {
        const u0 = i / nodes;
        const u1 = (i + 0.94) / nodes;
        const x0 = st.x0 + st.dx * u0;
        const y0 = st.y0 + st.len * u0;
        const x1 = st.x0 + st.dx * u1;
        const y1 = st.y0 + st.len * u1;
        ctx.strokeStyle = hexToRgba(inkHex, alpha * st.a);
        ctx.lineWidth = lerp(st.w, st.w * 0.56, u0);
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        // 竹节横纹
        if (i > 0) {
          ctx.strokeStyle = hexToRgba(inkHex, alpha * Math.min(1, st.a * 1.25));
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          ctx.moveTo(x0 - st.w * 0.85, y0 - 1.5);
          ctx.lineTo(x0 + st.w * 0.85, y0 + 1.5);
          ctx.stroke();
        }

        // 从竹节长出成组竹叶（个字/介字形）
        if (i >= 1) {
          const dir = i % 2 === 0 ? 1 : -0.3;
          drawLeaf(x0, y0, 0.45 + dir * 0.25, 68, 7.2, st.a * 0.96);
          drawLeaf(x0, y0, 0.92 + dir * 0.20, 56, 6.2, st.a * 0.84);
          drawLeaf(x0, y0, 1.38 + dir * 0.14, 44, 5.2, st.a * 0.70);
        }
      }
    }

    ctx.restore();
    return {corner, anchorX, anchorY};
  }

  /* ---------------- 8. 青苔墨石台座（drawInkRockPedestal） ---------------- */
  /**
   * 绘制供芽仔稳立其上的手绘淡墨 + 石绿青苔山石台座（对应北极星参考图第 3 格）。
   * 返回 {cx, topY, baseY, w, h}，供芽仔脚底精准踩在 topY 上。
   */
  function drawInkRockPedestal(ctx, cx, baseY, opts = {}) {
    const w = opts.w ?? 360;
    const h = opts.h ?? 96;
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const seed = opts.seed ?? 521;
    const rng = mulberry32(seed);
    const topY = baseY - h * 0.72;

    ctx.save();
    // 1) 台座下方极淡接地水墨晕
    ctx.fillStyle = safeRadialGradient(ctx, cx, baseY + 6, w * 0.1, cx, baseY + 6, w * 0.56, [
      [0, theme === 'dark' ? 'rgba(8, 10, 12, 0.56)' : 'rgba(42, 40, 36, 0.18)'],
      [1, 'rgba(42, 40, 36, 0)'],
    ]);
    ctx.beginPath();
    ctx.ellipse(cx, baseY + 6, w * 0.54, h * 0.22, 0, 0, TAU);
    ctx.fill();

    // 2) 有机山石轮廓多边形（顶部平缓承托，两侧带自然山石棱角与凹凸起伏）
    const rockPts = [
      {x: cx - w * 0.51, y: baseY + h * 0.04},
      {x: cx - w * 0.44, y: baseY - h * 0.34},
      {x: cx - w * 0.35, y: topY + h * 0.22},
      {x: cx - w * 0.24, y: topY + h * 0.02},
      {x: cx - w * 0.08, y: topY - h * 0.06},
      {x: cx + w * 0.10, y: topY - h * 0.04},
      {x: cx + w * 0.25, y: topY + h * 0.06},
      {x: cx + w * 0.37, y: topY + h * 0.24},
      {x: cx + w * 0.46, y: baseY - h * 0.26},
      {x: cx + w * 0.52, y: baseY + h * 0.05},
    ];

    const traceRock = () => {
      ctx.beginPath();
      ctx.moveTo(rockPts[0].x, rockPts[0].y);
      for (let i = 1; i < rockPts.length; i++) {
        const p0 = rockPts[i - 1];
        const p1 = rockPts[i];
        const mx = (p0.x + p1.x) * 0.5;
        const my = (p0.y + p1.y) * 0.5;
        ctx.quadraticCurveTo(p0.x, p0.y, mx, my);
      }
      ctx.lineTo(rockPts[rockPts.length - 1].x, rockPts[rockPts.length - 1].y);
      ctx.quadraticCurveTo(cx, baseY + h * 0.14, rockPts[0].x, rockPts[0].y);
      ctx.closePath();
    };

    traceRock();
    ctx.fillStyle = safeLinearGradient(ctx, cx, topY - 8, cx, baseY + 12, theme === 'dark'
      ? [
        [0, '#505E55'],
        [0.42, '#353C3B'],
        [1, '#1E2226'],
      ]
      : [
        [0, '#C4CBB9'],
        [0.36, '#9AA395'],
        [0.74, '#797E77'],
        [1, '#E8E3D8'],
      ]);
    ctx.fill();

    // 3) 裁剪到山石内部渲染石绿青苔晕染 + 斧劈皴墨笔
    ctx.save();
    traceRock();
    ctx.clip();

    // 顶部与肩部石绿青苔水彩斑块
    const mossBlobs = [
      {x: cx - w * 0.22, y: topY + h * 0.10, rx: w * 0.24, ry: h * 0.24, col: PALETTE.mossJade, a: 0.46},
      {x: cx + w * 0.14, y: topY + h * 0.08, rx: w * 0.26, ry: h * 0.22, col: PALETTE.mossDark, a: 0.36},
      {x: cx - w * 0.04, y: topY + h * 0.02, rx: w * 0.20, ry: h * 0.16, col: PALETTE.mossLight, a: 0.42},
      {x: cx + w * 0.32, y: topY + h * 0.28, rx: w * 0.18, ry: h * 0.20, col: PALETTE.mossJade, a: 0.34},
    ];
    for (const b of mossBlobs) {
      ctx.fillStyle = hexToRgba(b.col, theme === 'dark' ? b.a * 0.72 : b.a);
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, b.rx, b.ry, (rng() - 0.5) * 0.25, 0, TAU);
      ctx.fill();
    }

    // 暗部山石切面皴笔（模拟传统水墨山石质感）
    const strokeCol = theme === 'dark' ? '#121518' : '#2C2B28';
    for (let i = 0; i < 16; i++) {
      const sx = cx - w * 0.40 + rng() * w * 0.80;
      const sy = topY + h * 0.18 + rng() * h * 0.56;
      const len = 18 + rng() * 44;
      const ang = 0.22 + rng() * 0.55;
      ctx.strokeStyle = hexToRgba(strokeCol, 0.16 + rng() * 0.24);
      ctx.lineWidth = 1.4 + rng() * 2.2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
      ctx.stroke();
    }

    // 底部柔和淡出融入宣纸/暗底
    ctx.fillStyle = safeLinearGradient(ctx, cx, baseY - h * 0.22, cx, baseY + h * 0.14, [
      [0, 'rgba(246, 242, 233, 0)'],
      [1, theme === 'dark' ? 'rgba(30, 34, 38, 0.92)' : 'rgba(246, 242, 233, 0.92)'],
    ]);
    ctx.fillRect(cx - w * 0.6, baseY - h * 0.22, w * 1.2, h * 0.45);
    ctx.restore();

    // 4) 山石上半部手绘焦墨轮廓与苔点
    ctx.strokeStyle = theme === 'dark' ? 'rgba(205, 202, 192, 0.34)' : 'rgba(36, 35, 32, 0.68)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(rockPts[0].x + 6, rockPts[0].y - 6);
    for (let i = 1; i < rockPts.length; i++) {
      const p0 = rockPts[i - 1];
      const p1 = rockPts[i];
      ctx.quadraticCurveTo(p0.x, p0.y, (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5);
    }
    ctx.stroke();

    // 苔点（经典米点皴点缀）与几簇灵动墨草
    for (let i = 0; i < 12; i++) {
      const dx = cx - w * 0.36 + rng() * w * 0.72;
      const dy = topY + h * 0.04 + rng() * h * 0.44;
      ctx.fillStyle = hexToRgba(theme === 'dark' ? '#15191C' : '#2E382E', 0.42 + rng() * 0.32);
      ctx.beginPath();
      ctx.ellipse(dx, dy, 2.2 + rng() * 3.0, 1.4 + rng() * 1.8, rng() * Math.PI, 0, TAU);
      ctx.fill();
    }

    const grassTufts = [
      {x: cx - w * 0.37, y: topY + h * 0.16, dir: -1},
      {x: cx + w * 0.35, y: topY + h * 0.18, dir: 1},
      {x: cx - w * 0.24, y: topY + h * 0.06, dir: -0.4},
    ];
    for (const gt of grassTufts) {
      for (let k = 0; k < 3; k++) {
        const gh = 11 + k * 5;
        const lean = gt.dir * (6 + k * 4);
        ctx.strokeStyle = hexToRgba(theme === 'dark' ? '#8CA48A' : '#3E5240', 0.65);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(gt.x + k * 3, gt.y);
        ctx.quadraticCurveTo(gt.x + lean * 0.5, gt.y - gh * 0.6, gt.x + lean, gt.y - gh);
        ctx.stroke();
      }
    }

    ctx.restore();
    return {cx, topY: Math.round(topY + h * 0.04), baseY, w, h};
  }

  /* ---------------- 9. 枯笔飞白水墨禅圆（drawInkEnso） ---------------- */
  /**
   * 绘制枯笔飞白水墨禅圆：
   * - 有机毛笔粗细过渡 + 干笔飞白收尾 + 轻微湿墨晕边；
   * - 支持 progress ∈ [0, 1] 沿路径逐笔书写展开动画；
   * - 可选底部宋体标签（如 观势 / 破局 / 复利）与右上朱砂点睛圆点。
   */
  function drawInkEnso(ctx, cx, cy, r, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return {cx, cy, r, progress: 0};

    const seed = opts.seed ?? 701;
    const rng = mulberry32(seed);
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const inkCol = opts.color || (theme === 'dark' ? '#E5DFD2' : '#262421');
    const baseThick = opts.thickness ?? Math.max(8, r * 0.175);
    const startAng = opts.startAngle ?? (-Math.PI * 0.18);
    const sweep = opts.sweep ?? (Math.PI * 1.91);
    const steps = 96;
    const drawSteps = Math.max(2, Math.floor(steps * p));

    // 预生成固定种子笔触微扰，保证跨 progress 帧之间零跳动
    const jitterR = new Float32Array(steps + 1);
    const jitterW = new Float32Array(steps + 1);
    for (let i = 0; i <= steps; i++) {
      jitterR[i] = (rng() - 0.5) * r * 0.045;
      jitterW[i] = 0.88 + rng() * 0.24;
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const ptAt = (i, radOffset = 0) => {
      const u = i / steps;
      const ang = startAng + sweep * u;
      // 略带手绘自然不圆度
      const organic = Math.sin(ang * 2 + seed * 0.1) * r * 0.025 + Math.cos(ang * 3) * r * 0.014;
      const rad = r + organic + jitterR[i] + radOffset;
      return {
        x: cx + Math.cos(ang) * rad,
        y: cy + Math.sin(ang) * rad,
        u,
      };
    };

    // 1) 轻微湿墨外晕（前 65% 饱墨段）
    const wetLimit = Math.min(drawSteps, Math.floor(steps * 0.68));
    for (let i = 1; i <= wetLimit; i++) {
      const p0 = ptAt(i - 1);
      const p1 = ptAt(i);
      const u = i / steps;
      const pressure = Math.sin(clamp(u / 0.78, 0, 1) * Math.PI * 0.85 + 0.22);
      ctx.strokeStyle = hexToRgba(inkCol, (theme === 'dark' ? 0.08 : 0.09) * (1 - u * 0.65));
      ctx.lineWidth = baseThick * (1.28 + pressure * 0.35);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }

    // 2) 主体浓墨笔触（前 72% 饱满，后段渐细渐淡进入枯笔飞白）
    for (let i = 1; i <= drawSteps; i++) {
      const u = i / steps;
      const p0 = ptAt(i - 1);
      const p1 = ptAt(i);

      // 顿笔起锋 → 饱满行笔 → 提锋收尾
      let widthFactor;
      if (u < 0.08) widthFactor = lerp(0.55, 1.18, u / 0.08);
      else if (u < 0.56) widthFactor = lerp(1.18, 0.96, (u - 0.08) / 0.48);
      else widthFactor = lerp(0.96, 0.24, (u - 0.56) / 0.44);

      const inkAlpha = u < 0.58 ? 0.92 : lerp(0.92, 0.26, (u - 0.58) / 0.42);
      ctx.strokeStyle = hexToRgba(inkCol, inkAlpha);
      ctx.lineWidth = Math.max(1.2, baseThick * widthFactor * jitterW[i]);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      // 枯笔飞白丝缕（u > 0.52 时分出多根细笔毛，制造干笔留白质感）
      if (u > 0.50) {
        const dryFrac = clamp((u - 0.50) / 0.50, 0, 1);
        const bristles = [-0.42, -0.18, 0.16, 0.40];
        for (let b = 0; b < bristles.length; b++) {
          const skipNoise = hsh(seed + i * 19 + b * 43);
          if (skipNoise < dryFrac * 0.42) continue;
          const off = bristles[b] * baseThick * (0.72 - dryFrac * 0.28);
          const b0 = ptAt(i - 1, off);
          const b1 = ptAt(i, off);
          ctx.strokeStyle = hexToRgba(inkCol, (0.58 - dryFrac * 0.34) * (0.7 + skipNoise * 0.3));
          ctx.lineWidth = Math.max(0.8, baseThick * 0.14 * (1 - dryFrac * 0.45));
          ctx.beginPath();
          ctx.moveTo(b0.x, b0.y);
          ctx.lineTo(b1.x, b1.y);
          ctx.stroke();
        }
      }
    }

    // 3) 禅圆缺口处的朱砂微点（对应参考图圆环右上的点睛朱砂）
    if (opts.vermilionDot !== false && p > 0.72) {
      const dotP = clamp((p - 0.72) / 0.28, 0, 1);
      const dotAng = startAng + sweep * 0.02 + 0.08;
      const dx = cx + Math.cos(dotAng) * (r + baseThick * 0.22);
      const dy = cy + Math.sin(dotAng) * (r + baseThick * 0.22);
      ctx.fillStyle = hexToRgba(PALETTE.vermilionBright, dotP * 0.88);
      ctx.beginPath();
      ctx.arc(dx, dy, Math.max(3.5, baseThick * 0.30) * outC(dotP), 0, TAU);
      ctx.fill();
    }

    // 4) 中心可选字标或序号
    if (opts.centerText && p > 0.35) {
      const ca = clamp((p - 0.35) / 0.35, 0, 1);
      ctx.globalAlpha = ca;
      ctx.font = disp(opts.centerSize ?? Math.round(r * 0.56), 700);
      ctx.fillStyle = opts.centerColor || (theme === 'dark' ? '#F2ECE0' : PALETTE.ink);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(opts.centerText), cx, cy + 2);
    }

    // 5) 下方宋体标签（如 观势 / 破局 / 复利）
    if (opts.label && p > 0.28) {
      const la = clamp((p - 0.28) / 0.36, 0, 1);
      ctx.globalAlpha = la;
      const labelSize = opts.labelSize ?? Math.max(28, Math.round(r * 0.48));
      const labelY = cy + r + (opts.labelGap ?? Math.round(r * 0.44));
      ctx.font = disp(labelSize, 700);
      ctx.fillStyle = opts.labelColor || (theme === 'dark' ? '#F2ECE0' : PALETTE.ink);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(String(opts.label), cx, labelY);
      if (opts.subLabel) {
        ctx.font = ui(opts.subLabelSize ?? Math.max(18, Math.round(labelSize * 0.52)), 500);
        ctx.fillStyle = theme === 'dark' ? 'rgba(235, 228, 214, 0.72)' : PALETTE.inkMist;
        ctx.fillText(String(opts.subLabel), cx, labelY + labelSize + 10);
      }
    }

    ctx.restore();
    return {cx, cy, r, progress: p, label: opts.label || null};
  }

  /* ---------------- 10. 枯笔分隔线（drawInkBrushDivider）与细墨箭头（drawInkArrow） ---------------- */
  /** 绘制标题下方枯笔渐细横/竖水墨分隔笔触。 */
  function drawInkBrushDivider(ctx, x, y, len, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return;
    const vertical = Boolean(opts.vertical);
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const col = opts.color || (theme === 'dark' ? '#DDD6C8' : '#262421');
    const maxThick = opts.thickness ?? 5.5;
    const seed = opts.seed ?? 601;
    const drawLen = len * outC(p);
    const segs = 36;

    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < segs; i++) {
      const u0 = i / segs;
      const u1 = (i + 1) / segs;
      const midU = (u0 + u1) * 0.5;
      // 中段饱满、两头毛笔渐细收锋
      const taper = Math.sin(midU * Math.PI);
      const thick = Math.max(0.8, maxThick * (0.14 + Math.pow(taper, 0.65) * 0.86));
      const wobble = (hsh(seed + i * 11) - 0.5) * 1.4;
      const alpha = (0.38 + Math.pow(taper, 0.5) * 0.56) * (opts.alpha ?? 1);

      ctx.strokeStyle = hexToRgba(col, alpha);
      ctx.lineWidth = thick;
      ctx.beginPath();
      if (vertical) {
        ctx.moveTo(x + wobble, y + u0 * drawLen);
        ctx.lineTo(x + wobble, y + u1 * drawLen);
      } else {
        ctx.moveTo(x + u0 * drawLen, y + wobble);
        ctx.lineTo(x + u1 * drawLen, y + wobble);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 绘制细墨连接箭头（可配朱砂起止小圆点，沿 progress 伸展）。 */
  function drawInkArrow(ctx, x1, y1, x2, y2, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return;
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const col = opts.color || (theme === 'dark' ? 'rgba(235, 228, 214, 0.72)' : '#3E3B36');
    const lw = opts.lineWidth ?? 2.2;
    const headSize = opts.headSize ?? 11;
    const easeP = outC(p);
    const curX = lerp(x1, x2, easeP);
    const curY = lerp(y1, y2, easeP);
    const ang = Math.atan2(y2 - y1, x2 - x1);

    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(curX, curY);
    ctx.stroke();

    if (opts.vermilionStart) {
      ctx.fillStyle = PALETTE.vermilion;
      ctx.beginPath();
      ctx.arc(x1, y1, 3.2, 0, TAU);
      ctx.fill();
    }

    if (easeP > 0.65) {
      const ha = clamp((easeP - 0.65) / 0.35, 0, 1);
      ctx.globalAlpha = ha;
      ctx.beginPath();
      ctx.moveTo(curX - Math.cos(ang - 0.52) * headSize, curY - Math.sin(ang - 0.52) * headSize);
      ctx.lineTo(curX, curY);
      ctx.lineTo(curX - Math.cos(ang + 0.52) * headSize, curY - Math.sin(ang + 0.52) * headSize);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- 11. 朱砂篆刻方印 / 闲章（drawVermilionSeal） ---------------- */
  /**
   * 绘制手工石刻质感朱砂方印/闲章：
   * - variant: 'yin'（阴文白字朱底，默认）| 'yang'（阳文朱字宣纸底框）
   * - 2×2 传统从右至左竖排（如 大道至简：右上大、右下道、左上至、左下简）；
   * - 支持刚体缩放落印动效（scaleX === scaleY）与轻微印泥涟漪。
   */
  function drawVermilionSeal(ctx, cx, cy, text = '大道至简', opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return null;

    const chars = Array.from(String(text || '印').trim()).slice(0, 4);
    const size = opts.size ?? 68;
    const variant = opts.variant === 'yang' ? 'yang' : 'yin';
    const seed = opts.seed ?? 809;
    const rng = mulberry32(seed);
    const col = opts.color || PALETTE.vermilion;
    const paperCol = opts.paperColor || PALETTE.paperCard;
    const tiltRad = deg(clamp(opts.tiltDeg ?? -1.5, -4, 4));

    // 刚体落印缩放（严格 scaleX === scaleY，绝不挤压变形）
    const scale = p < 1 ? lerp(1.24, 1.0, outC(p)) : 1.0;
    const alpha = clamp(p * 2.4, 0, 1);

    ctx.save();
    ctx.translate(cx, cy);

    // 落印瞬间极轻印泥涟漪
    if (p > 0.25 && p < 0.96) {
      const rp = (p - 0.25) / 0.71;
      ctx.strokeStyle = hexToRgba(col, (1 - rp) * 0.26);
      ctx.lineWidth = 1.6;
      const rSize = size * (1.02 + rp * 0.34);
      roundRectPath(ctx, -rSize * 0.5, -rSize * 0.5, rSize, rSize, 6);
      ctx.stroke();
    }

    ctx.rotate(tiltRad);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;

    const half = size * 0.5;
    const rad = Math.max(3, size * 0.08);
    if (variant === 'yin') {
      ctx.fillStyle = col;
      roundRectPath(ctx, -half, -half, size, size, rad);
      ctx.fill();
      // 极细白内框增加石刻印章精致度
      ctx.strokeStyle = hexToRgba(paperCol, 0.38);
      ctx.lineWidth = Math.max(1.0, size * 0.025);
      roundRectPath(ctx, -half + 3, -half + 3, size - 6, size - 6, Math.max(2, rad - 1));
      ctx.stroke();
    } else {
      ctx.fillStyle = hexToRgba(paperCol, 0.92);
      roundRectPath(ctx, -half, -half, size, size, rad);
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2.4, size * 0.055);
      roundRectPath(ctx, -half + 1.5, -half + 1.5, size - 3, size - 3, rad);
      ctx.stroke();
    }

    // 篆书感宋体字排布（0 strokeText！）
    ctx.fillStyle = variant === 'yin' ? paperCol : col;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (chars.length === 1) {
      ctx.font = disp(Math.round(size * 0.56), 700);
      ctx.fillText(chars[0], 0, 1);
    } else if (chars.length === 2) {
      const fs = Math.round(size * 0.38);
      ctx.font = disp(fs, 700);
      ctx.fillText(chars[0], 0, -size * 0.21 + 1);
      ctx.fillText(chars[1], 0, size * 0.22 + 1);
    } else {
      const fs = Math.round(size * 0.34);
      ctx.font = disp(fs, 700);
      // 传统右起竖排：右上[0]、右下[1]、左上[2]、左下[3]
      const q = size * 0.215;
      const positions = [
        [q, -q + 1],
        [q, q + 1],
        [-q, -q + 1],
        [-q, q + 1],
      ];
      for (let i = 0; i < chars.length; i++) {
        ctx.fillText(chars[i], positions[i][0], positions[i][1]);
      }
    }

    // 手工石刻残边微白斑（宣纸吃墨不均的自然质感）
    const speckCount = 16;
    for (let i = 0; i < speckCount; i++) {
      const sx = (rng() - 0.5) * size * 0.92;
      const sy = (rng() - 0.5) * size * 0.92;
      const sr = 0.65 + rng() * 1.45;
      ctx.fillStyle = hexToRgba(paperCol, variant === 'yin' ? (0.18 + rng() * 0.22) : (0.28 + rng() * 0.20));
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, TAU);
      ctx.fill();
    }
    // 四边微残刻痕
    for (let i = 0; i < 6; i++) {
      const edge = i % 4;
      const pos = (rng() - 0.5) * size * 0.84;
      const ex = edge === 0 ? pos : (edge === 1 ? pos : (edge === 2 ? -half : half));
      const ey = edge === 0 ? -half : (edge === 1 ? half : pos);
      ctx.fillStyle = hexToRgba(paperCol, 0.45);
      ctx.beginPath();
      ctx.arc(ex, ey, 1.3 + rng() * 1.2, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
    return {cx, cy, size, text: chars.join(''), variant, scale};
  }

  /* ---------------- 12. 宋明竖排题签（drawVerticalTag）、宣纸卡片（drawEditorialCard）与卷轴框（drawInkScrollFrame） ---------------- */
  /** 绘制宋明竖排章回/目录题签（细双墨线 + 顶部朱砂饰杠 + 竖排宋体字）。 */
  function drawVerticalTag(ctx, x, y, text, opts = {}) {
    const chars = Array.from(String(text || '').trim());
    if (!chars.length) return null;
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return null;

    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const fontSize = opts.fontSize ?? 24;
    const charStep = opts.charStep ?? Math.round(fontSize * 1.18);
    const w = opts.w ?? Math.round(fontSize * 2.15);
    const padTop = opts.padTop ?? 24;
    const padBot = opts.padBot ?? 18;
    const h = opts.h ?? (padTop + padBot + chars.length * charStep);

    ctx.save();
    ctx.globalAlpha = outC(p);
    const dy = (1 - outC(p)) * -12;
    ctx.translate(0, dy);

    // 柔和纸影 + 宣纸底
    ctx.save();
    ctx.shadowColor = theme === 'dark' ? 'rgba(0, 0, 0, 0.36)' : 'rgba(31, 30, 28, 0.09)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = theme === 'dark' ? 'rgba(34, 39, 44, 0.94)' : 'rgba(250, 247, 240, 0.96)';
    roundRectPath(ctx, x, y, w, h, 3);
    ctx.fill();
    ctx.restore();

    // 外细墨线 + 内细墨线
    ctx.strokeStyle = theme === 'dark' ? 'rgba(235, 228, 214, 0.42)' : 'rgba(31, 30, 28, 0.46)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x, y, w, h);
    ctx.strokeStyle = theme === 'dark' ? 'rgba(235, 228, 214, 0.16)' : 'rgba(31, 30, 28, 0.18)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(x + 4, y + 4, w - 8, h - 8);

    // 顶部朱砂细饰杠
    ctx.fillStyle = opts.accent || PALETTE.vermilion;
    ctx.fillRect(x + w * 0.5 - 10, y + 9, 20, 3.5);

    // 竖排清晰宋体字（0 strokeText）
    ctx.font = disp(fontSize, 700);
    ctx.fillStyle = theme === 'dark' ? '#F2ECE0' : PALETTE.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const cy = y + padTop + (i + 0.5) * charStep;
      if (ch === '·' || ch === '・') {
        ctx.fillStyle = PALETTE.vermilion;
        ctx.beginPath();
        ctx.arc(x + w * 0.5, cy, 3.0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = theme === 'dark' ? '#F2ECE0' : PALETTE.ink;
      } else {
        ctx.fillText(ch, x + w * 0.5, cy);
      }
    }

    ctx.restore();
    return {x, y, w, h, text: chars.join('')};
  }

  /** 绘制宋明编排双线宣纸卡片（极细双层墨框 + 朱砂竖杠 + 清晰宋体/黑体图文排版）。 */
  function drawEditorialCard(ctx, rect, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return null;

    const {x, y, w, h} = rect;
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const accent = opts.accent || PALETTE.vermilion;
    const padX = opts.padX ?? 34;
    const padY = opts.padY ?? 28;
    const easeP = outC(p);

    ctx.save();
    ctx.globalAlpha = easeP;
    ctx.translate(0, (1 - easeP) * 14);

    // 1) 柔和纸影 + 宣纸卡底
    ctx.save();
    ctx.shadowColor = theme === 'dark' ? 'rgba(0, 0, 0, 0.34)' : 'rgba(31, 30, 28, 0.08)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = opts.bg || (theme === 'dark' ? 'rgba(32, 37, 42, 0.92)' : 'rgba(250, 247, 240, 0.94)');
    roundRectPath(ctx, x, y, w, h, 4);
    ctx.fill();
    ctx.restore();

    // 2) 极细双层墨线框（宋明版刻书页感）
    ctx.strokeStyle = theme === 'dark' ? 'rgba(232, 225, 210, 0.34)' : 'rgba(31, 30, 28, 0.34)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x, y, w, h);
    ctx.strokeStyle = theme === 'dark' ? 'rgba(232, 225, 210, 0.14)' : 'rgba(31, 30, 28, 0.13)';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(x + 7, y + 7, w - 14, h - 14);

    // 四角细折线饰角
    const tick = 10;
    ctx.strokeStyle = hexToRgba(accent, 0.72);
    ctx.lineWidth = 1.6;
    const corners = [
      [x + 7, y + 7, 1, 1],
      [x + w - 7, y + 7, -1, 1],
      [x + 7, y + h - 7, 1, -1],
      [x + w - 7, y + h - 7, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * tick, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * tick);
      ctx.stroke();
    }

    // 3) 内容排版：眉签 + 朱砂竖杠标题 + 分隔线 + 条目列表
    let cursorY = y + padY;
    const innerW = w - padX * 2;
    const textMain = theme === 'dark' ? '#F2ECE0' : PALETTE.ink;
    const textMuted = theme === 'dark' ? 'rgba(235, 228, 214, 0.68)' : PALETTE.inkMist;

    if (opts.eyebrow) {
      ctx.font = ui(opts.eyebrowSize ?? 19, 600);
      ctx.fillStyle = accent;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(String(opts.eyebrow), x + padX, cursorY);
      cursorY += (opts.eyebrowSize ?? 19) + 12;
    }

    if (opts.title) {
      const titleSize = opts.titleSize ?? 34;
      // 极细朱砂竖杠装饰
      ctx.fillStyle = accent;
      ctx.fillRect(x + padX, cursorY + 4, 4, titleSize - 4);
      ctx.font = disp(titleSize, 700);
      ctx.fillStyle = textMain;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(String(opts.title), x + padX + 16, cursorY);
      cursorY += titleSize + 14;

      // 细墨横隔线
      ctx.strokeStyle = theme === 'dark' ? 'rgba(232, 225, 210, 0.16)' : 'rgba(31, 30, 28, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + padX, cursorY);
      ctx.lineTo(x + w - padX, cursorY);
      ctx.stroke();
      cursorY += 18;
    }

    if (opts.body) {
      const bodySize = opts.bodySize ?? 24;
      const bodyFont = ui(bodySize, 500);
      const lines = wrapText(ctx, opts.body, innerW, bodyFont, 4);
      ctx.font = bodyFont;
      ctx.fillStyle = textMuted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      for (const ln of lines) {
        ctx.fillText(ln, x + padX, cursorY);
        cursorY += Math.round(bodySize * 1.48);
      }
      cursorY += 6;
    }

    if (Array.isArray(opts.items) && opts.items.length) {
      const itemSize = opts.itemSize ?? 24;
      const itemFont = ui(itemSize, 500);
      const lineGap = opts.itemGap ?? Math.round(itemSize * 1.65);
      for (let i = 0; i < opts.items.length; i++) {
        const raw = opts.items[i];
        const item = typeof raw === 'string' ? {text: raw} : raw;
        if (!item || !item.text) continue;
        const dotCol = item.accent ? accent : (item.color || (theme === 'dark' ? '#9CB098' : PALETTE.inkMist));
        // 极简方点或墨点
        ctx.fillStyle = dotCol;
        ctx.fillRect(x + padX + 2, cursorY + Math.round(itemSize * 0.34), 7, 7);

        ctx.font = item.bold ? ui(itemSize, 700) : itemFont;
        ctx.fillStyle = item.accent ? (theme === 'dark' ? '#F3B0A5' : PALETTE.vermilionDeep) : textMain;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const wrapped = wrapText(ctx, item.text, innerW - 24, ctx.font, 2);
        for (let l = 0; l < wrapped.length; l++) {
          ctx.fillText(wrapped[l], x + padX + 22, cursorY + l * Math.round(itemSize * 1.38));
        }
        cursorY += Math.max(lineGap, wrapped.length * Math.round(itemSize * 1.42) + 8);
      }
    }

    // 右下或右上可选小朱砂印章
    if (opts.sealText) {
      drawVermilionSeal(
        ctx,
        x + w - padX - 24,
        opts.sealPos === 'top' ? (y + padY + 24) : (y + h - padY - 24),
        opts.sealText,
        {size: opts.sealSize ?? 44, variant: opts.sealVariant || 'yin', progress: p, seed: (opts.seed ?? 11) + 77},
      );
    }

    ctx.restore();
    return {x, y, w, h, cursorY};
  }

  /** 绘制古典卷轴 / 书页装裱框（泥金轴头 + 绫边 + 细墨双线，支持展开动画）。 */
  function drawInkScrollFrame(ctx, rect, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return null;
    const {x, y, w, h} = rect;
    const orientation = opts.orientation === 'horizontal' ? 'horizontal' : 'vertical';
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const easeP = outC(p);

    const curW = orientation === 'horizontal' ? Math.max(40, w * easeP) : w;
    const curH = orientation === 'vertical' ? Math.max(40, h * easeP) : h;
    const curX = orientation === 'horizontal' ? (x + (w - curW) * 0.5) : x;
    const curY = y;

    ctx.save();
    // 卷轴纸面底影
    ctx.save();
    ctx.shadowColor = theme === 'dark' ? 'rgba(0, 0, 0, 0.36)' : 'rgba(31, 30, 28, 0.11)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = theme === 'dark' ? 'rgba(30, 35, 40, 0.94)' : 'rgba(250, 247, 240, 0.95)';
    ctx.fillRect(curX, curY, curW, curH);
    ctx.restore();

    // 淡绫裱边
    const trim = 12;
    ctx.strokeStyle = theme === 'dark' ? 'rgba(181, 148, 91, 0.25)' : 'rgba(196, 181, 152, 0.45)';
    ctx.lineWidth = trim;
    ctx.strokeRect(curX + trim * 0.5, curY + trim * 0.5, curW - trim, curH - trim);

    // 细双墨线（乌丝栏质感）
    ctx.strokeStyle = theme === 'dark' ? 'rgba(232, 225, 210, 0.36)' : 'rgba(31, 30, 28, 0.36)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(curX + trim, curY + trim, curW - trim * 2, curH - trim * 2);
    ctx.strokeStyle = theme === 'dark' ? 'rgba(232, 225, 210, 0.14)' : 'rgba(31, 30, 28, 0.14)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(curX + trim + 5, curY + trim + 5, curW - (trim + 5) * 2, curH - (trim + 5) * 2);

    // 可选竖排乌丝栏参考细线
    if (opts.columns && opts.columns > 1) {
      ctx.strokeStyle = theme === 'dark' ? 'rgba(232, 225, 210, 0.10)' : 'rgba(31, 30, 28, 0.08)';
      ctx.lineWidth = 1;
      for (let i = 1; i < opts.columns; i++) {
        const lx = curX + trim + 6 + ((curW - (trim + 6) * 2) * i) / opts.columns;
        ctx.beginPath();
        ctx.moveTo(lx, curY + trim + 12);
        ctx.lineTo(lx, curY + curH - trim - 12);
        ctx.stroke();
      }
    }

    // 卷轴木杆 + 泥金轴头
    const rodThick = 11;
    const capLen = 18;
    const drawRoller = (rx, ry, rw, rh, horiz) => {
      ctx.fillStyle = theme === 'dark' ? '#3B342B' : '#4A3F35';
      roundRectPath(ctx, rx, ry, rw, rh, 4);
      ctx.fill();
      ctx.fillStyle = PALETTE.goldMuted;
      if (horiz) {
        roundRectPath(ctx, rx - capLen, ry - 1.5, capLen + 3, rh + 3, 3);
        ctx.fill();
        roundRectPath(ctx, rx + rw - 3, ry - 1.5, capLen + 3, rh + 3, 3);
        ctx.fill();
      } else {
        roundRectPath(ctx, rx - 1.5, ry - capLen, rw + 3, capLen + 3, 3);
        ctx.fill();
        roundRectPath(ctx, rx - 1.5, ry + rh - 3, rw + 3, capLen + 3, 3);
        ctx.fill();
      }
    };

    if (orientation === 'vertical') {
      drawRoller(curX - 10, curY - rodThick * 0.5, curW + 20, rodThick, true);
      drawRoller(curX - 10, curY + curH - rodThick * 0.5, curW + 20, rodThick, true);
    } else {
      drawRoller(curX - rodThick * 0.5, curY - 10, rodThick, curH + 20, false);
      drawRoller(curX + curW - rodThick * 0.5, curY - 10, rodThick, curH + 20, false);
    }

    ctx.restore();
    return {
      x: curX,
      y: curY,
      w: curW,
      h: curH,
      inner: {x: curX + trim + 10, y: curY + trim + 10, w: Math.max(1, curW - (trim + 10) * 2), h: Math.max(1, curH - (trim + 10) * 2)},
    };
  }

  /* ---------------- 13. 水墨芽仔刚体运动、面罩表情与内置水墨代码芽仔 ---------------- */
  /** 严格等比刚体运动（scaleX === scaleY，绝不压扁，轻缓东方呼吸倾角 ≤ ±2.5°）。 */
  function evalYazaiInkMotion(t = 0, opts = {}) {
    const time = Number(t) || 0;
    const bobAmp = opts.bobAmp ?? opts.hopAmp ?? 3.5;
    const freq = opts.freq ?? 1.35;
    const maxTilt = Math.min(2.5, Number(opts.maxTiltDeg ?? 2.2));
    const phase = time * freq * Math.PI;
    const dy = -Math.abs(Math.sin(phase * 0.5)) * bobAmp;
    const tiltDeg = clamp(Math.sin(time * 1.1) * (maxTilt * 0.55), -maxTilt, maxTilt);
    const shadowScale = clamp(1 + dy * 0.012, 0.86, 1.0);
    return {
      dy,
      tiltDeg,
      scaleX: 1,
      scaleY: 1,
      shadowScale,
    };
  }

  function resolveYazaiFace(face, t = 0) {
    if (face === null || face === false || face === 'none') return 'none';
    const raw = String(face || 'happy').trim().toLowerCase();
    if (raw === 'none') return 'none';
    if (raw === 'idle' || raw === 'happy' || raw === 'smile') {
      // 确定性轻眨眼（每 4.2s 轻眨一次）
      const cyc = ((Number(t) || 0) + 0.8) % 4.2;
      if (cyc > 4.06 && raw === 'idle') return 'blink';
    }
    return YAZAI_FACES.includes(raw) ? raw : 'happy';
  }

  /** 在纯黑面罩内绘制温润米白笑眼/星眼/思考等动态表情（严格 0 strokeText）。 */
  function drawYazaiFace(ctx, visorRect, face = 'happy', opts = {}) {
    const resolved = resolveYazaiFace(face, opts.t);
    if (resolved === 'none' || !visorRect) return resolved;

    const {x, y, w, h} = visorRect;
    const cx = x + w * 0.5;
    const cy = y + h * 0.52;
    const eyeSep = w * 0.22;
    const eyeR = Math.max(4, Math.min(w * 0.115, h * 0.165));
    const lw = Math.max(2.6, eyeR * 0.34);

    ctx.save();
    ctx.strokeStyle = opts.eyeColor || YAZAI_FACE_PALETTE.eye;
    ctx.fillStyle = opts.eyeColor || YAZAI_FACE_PALETTE.eye;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawSmileArc = (ex, ey, r) => {
      ctx.beginPath();
      ctx.arc(ex, ey + r * 0.25, r, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
    };

    if (resolved === 'happy' || resolved === 'smile') {
      drawSmileArc(cx - eyeSep, cy, eyeR);
      drawSmileArc(cx + eyeSep, cy, eyeR);
    } else if (resolved === 'blink') {
      ctx.beginPath();
      ctx.moveTo(cx - eyeSep - eyeR, cy);
      ctx.lineTo(cx - eyeSep + eyeR, cy);
      ctx.moveTo(cx + eyeSep - eyeR, cy);
      ctx.lineTo(cx + eyeSep + eyeR, cy);
      ctx.stroke();
    } else if (resolved === 'star') {
      const drawFourStar = (sx, sy, sr) => {
        ctx.fillStyle = YAZAI_FACE_PALETTE.warmGold;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4;
          const rad = i % 2 === 0 ? sr : sr * 0.34;
          const px = sx + Math.cos(ang) * rad;
          const py = sy + Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      };
      drawFourStar(cx - eyeSep, cy, eyeR * 1.15);
      drawFourStar(cx + eyeSep, cy, eyeR * 1.15);
    } else if (resolved === 'thinking') {
      ctx.beginPath();
      ctx.arc(cx - eyeSep, cy - eyeR * 0.1, eyeR * 0.56, 0, TAU);
      ctx.arc(cx + eyeSep, cy - eyeR * 0.1, eyeR * 0.56, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = YAZAI_FACE_PALETTE.brow;
      ctx.lineWidth = lw * 0.72;
      ctx.beginPath();
      ctx.moveTo(cx - eyeSep - eyeR * 0.8, cy - eyeR * 1.15);
      ctx.lineTo(cx - eyeSep + eyeR * 0.7, cy - eyeR * 1.35);
      ctx.moveTo(cx + eyeSep - eyeR * 0.7, cy - eyeR * 1.0);
      ctx.lineTo(cx + eyeSep + eyeR * 0.8, cy - eyeR * 1.0);
      ctx.stroke();
    } else if (resolved === 'surprise') {
      ctx.beginPath();
      ctx.arc(cx - eyeSep, cy - eyeR * 0.12, eyeR * 0.72, 0, TAU);
      ctx.arc(cx + eyeSep, cy - eyeR * 0.12, eyeR * 0.72, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy + eyeR * 1.05, eyeR * 0.36, 0, TAU);
      ctx.stroke();
    } else if (resolved === 'determined') {
      ctx.beginPath();
      ctx.arc(cx - eyeSep, cy + eyeR * 0.1, eyeR * 0.58, 0, TAU);
      ctx.arc(cx + eyeSep, cy + eyeR * 0.1, eyeR * 0.58, 0, TAU);
      ctx.fill();
      ctx.lineWidth = lw * 0.85;
      ctx.beginPath();
      ctx.moveTo(cx - eyeSep - eyeR * 0.9, cy - eyeR * 0.95);
      ctx.lineTo(cx - eyeSep + eyeR * 0.85, cy - eyeR * 0.45);
      ctx.moveTo(cx + eyeSep + eyeR * 0.9, cy - eyeR * 0.95);
      ctx.lineTo(cx + eyeSep - eyeR * 0.85, cy - eyeR * 0.45);
      ctx.stroke();
    } else {
      // idle
      ctx.beginPath();
      ctx.arc(cx - eyeSep, cy, eyeR * 0.58, 0, TAU);
      ctx.arc(cx + eyeSep, cy, eyeR * 0.58, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
    return resolved;
  }

  /**
   * Phase 1 内置水墨代码芽仔回退（正比例大头短身、宣纸米白机身、墨线勾边、纯黑大面罩、石绿双叶芽、朱砂橙袖环、双膝环、不压扁刚体缩放）。
   */
  function drawBuiltinNeoInkYazai(ctx, x, y, opts = {}) {
    const h = opts.h ?? 360;
    const mode = opts.mode === 'scroll-peek' ? 'scroll-peek' : 'rock-stand';
    const reveal = clamp(opts.reveal ?? 1, 0, 1);
    if (reveal <= 0.005) return null;

    const motion = evalYazaiInkMotion(opts.t || 0, opts);
    const uniformScale = Math.max(0.1, Number(opts.scale ?? 1)) * lerp(0.86, 1.0, outBack(reveal));
    const flip = opts.flip ? -1 : 1;
    const unit = h / 420;

    ctx.save();
    ctx.globalAlpha = clamp(reveal * 1.8, 0, 1);

    // 柔和接地墨影（仅 rock-stand）
    if (mode === 'rock-stand' && opts.shadow !== false) {
      ctx.fillStyle = 'rgba(31, 30, 28, 0.18)';
      ctx.beginPath();
      ctx.ellipse(x, y + 4 * unit, 76 * unit * motion.shadowScale, 15 * unit * motion.shadowScale, 0, 0, TAU);
      ctx.fill();
    }

    ctx.translate(x, y + motion.dy);
    ctx.rotate(deg(motion.tiltDeg));
    ctx.scale(flip * uniformScale, uniformScale);

    // 所有局部坐标以脚底 (0, 0) 为基准，总高 420*unit
    const U = (v) => v * unit;
    const inkStroke = '#262421';
    const bodyFill = '#F6F1E5';
    const bodyShade = '#E4DDD0';
    const kneeFill = '#C2BDB3';
    const cuffFill = '#C4452B';

    // 1) 双腿与双靴（scroll-peek 时不画下身）
    if (mode !== 'scroll-peek') {
      const drawLeg = (sx) => {
        ctx.save();
        ctx.fillStyle = bodyFill;
        ctx.strokeStyle = inkStroke;
        ctx.lineWidth = U(4.2);
        roundRectPath(ctx, U(sx - 23), U(-108), U(46), U(92), U(18));
        ctx.fill();
        ctx.stroke();

        // 浅灰膝环（实心完整）
        ctx.fillStyle = kneeFill;
        ctx.fillRect(U(sx - 21), U(-56), U(42), U(13));
        ctx.beginPath();
        ctx.moveTo(U(sx - 21), U(-56));
        ctx.lineTo(U(sx + 21), U(-56));
        ctx.moveTo(U(sx - 21), U(-43));
        ctx.lineTo(U(sx + 21), U(-43));
        ctx.strokeStyle = inkStroke;
        ctx.lineWidth = U(2.6);
        ctx.stroke();

        // 圆润小靴子
        ctx.fillStyle = bodyFill;
        ctx.strokeStyle = inkStroke;
        ctx.lineWidth = U(4.2);
        roundRectPath(ctx, U(sx - 28), U(-32), U(56), U(32), U(15));
        ctx.fill();
        ctx.stroke();
        // 靴底墨影线
        ctx.fillStyle = bodyShade;
        ctx.fillRect(U(sx - 22), U(-8), U(44), U(5));
        ctx.restore();
      };
      drawLeg(-40);
      drawLeg(40);

      // 2) 左右手臂 + 朱砂橙袖环
      const drawArm = (side, raiseWave) => {
        ctx.save();
        ctx.translate(U(side * 68), U(-164));
        ctx.rotate(raiseWave ? (side < 0 ? 0.65 : -0.58) : (side < 0 ? 0.35 : -0.35));
        ctx.fillStyle = bodyFill;
        ctx.strokeStyle = inkStroke;
        ctx.lineWidth = U(4.2);
        roundRectPath(ctx, U(-20), U(-14), U(40), U(84), U(20));
        ctx.fill();
        ctx.stroke();
        // 朱砂橙袖环
        ctx.fillStyle = cuffFill;
        ctx.fillRect(U(-18), U(24), U(36), U(13));
        ctx.strokeStyle = inkStroke;
        ctx.lineWidth = U(2.6);
        ctx.beginPath();
        ctx.moveTo(U(-18), U(24));
        ctx.lineTo(U(18), U(24));
        ctx.moveTo(U(-18), U(37));
        ctx.lineTo(U(18), U(37));
        ctx.stroke();
        ctx.restore();
      };
      drawArm(-1, opts.waveLeft !== false);
      drawArm(1, Boolean(opts.waveRight));

      // 3) 短圆躯干 + 腰带 + 胸口控制面板
      ctx.fillStyle = bodyFill;
      ctx.strokeStyle = inkStroke;
      ctx.lineWidth = U(4.5);
      roundRectPath(ctx, U(-66), U(-190), U(132), U(104), U(34));
      ctx.fill();
      ctx.stroke();

      // 底部腰带
      ctx.fillStyle = '#ECE6D8';
      ctx.fillRect(U(-62), U(-118), U(124), U(18));
      ctx.strokeStyle = inkStroke;
      ctx.lineWidth = U(2.8);
      ctx.beginPath();
      ctx.moveTo(U(-62), U(-118));
      ctx.lineTo(U(62), U(-118));
      ctx.moveTo(U(-62), U(-100));
      ctx.lineTo(U(62), U(-100));
      ctx.stroke();

      // 胸口控制板（左竖条 + 右青蓝圆钮 + 右朱砂圆钮）
      ctx.fillStyle = '#FAF7F0';
      roundRectPath(ctx, U(-34), U(-174), U(68), U(46), U(10));
      ctx.fill();
      ctx.strokeStyle = inkStroke;
      ctx.lineWidth = U(3.0);
      ctx.stroke();

      ctx.fillStyle = '#E6E0D4';
      roundRectPath(ctx, U(-24), U(-166), U(18), U(30), U(4));
      ctx.fill();
      ctx.strokeStyle = inkStroke;
      ctx.lineWidth = U(2.2);
      ctx.stroke();

      ctx.fillStyle = '#5D7496';
      ctx.beginPath();
      ctx.arc(U(14), U(-160), U(8.5), 0, TAU);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = cuffFill;
      ctx.beginPath();
      ctx.arc(U(14), U(-141), U(6.5), 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    const headBaseY = mode === 'scroll-peek' ? U(-102) : U(-274);

    // 4) 头盔左右耳罩
    ctx.fillStyle = bodyFill;
    ctx.strokeStyle = inkStroke;
    ctx.lineWidth = U(4.2);
    roundRectPath(ctx, U(-114), headBaseY - U(32), U(26), U(62), U(12));
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, U(88), headBaseY - U(32), U(26), U(62), U(12));
    ctx.fill();
    ctx.stroke();

    // 5) 头顶石绿双叶嫩芽
    const sproutY = headBaseY - U(92);
    ctx.strokeStyle = inkStroke;
    ctx.lineWidth = U(3.6);
    ctx.fillStyle = PALETTE.sprout;
    // 茎
    ctx.beginPath();
    ctx.moveTo(U(0), sproutY + U(6));
    ctx.quadraticCurveTo(U(0), sproutY - U(16), U(0), sproutY - U(24));
    ctx.stroke();
    // 左叶
    ctx.save();
    ctx.translate(U(-2), sproutY - U(18));
    ctx.rotate(-0.52);
    ctx.beginPath();
    ctx.ellipse(U(-26), U(-10), U(30), U(17), -0.18, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    // 右叶
    ctx.save();
    ctx.translate(U(2), sproutY - U(18));
    ctx.rotate(0.52);
    ctx.beginPath();
    ctx.ellipse(U(26), U(-10), U(30), U(17), 0.18, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 6) 大头圆润头盔 + 淡淡水墨下缘阴影
    ctx.fillStyle = bodyFill;
    ctx.strokeStyle = inkStroke;
    ctx.lineWidth = U(4.8);
    roundRectPath(ctx, U(-100), headBaseY - U(92), U(200), U(180), U(86));
    ctx.fill();
    ctx.stroke();

    // 7) 纯黑大圆角面罩 + 柔和白瓷高光弧
    const visorRect = {
      x: U(-76),
      y: headBaseY - U(62),
      w: U(152),
      h: U(126),
    };
    ctx.fillStyle = PALETTE.visorDark;
    roundRectPath(ctx, visorRect.x, visorRect.y, visorRect.w, visorRect.h, U(56));
    ctx.fill();
    ctx.strokeStyle = '#3A3733';
    ctx.lineWidth = U(3.2);
    ctx.stroke();

    // 左上高光弧
    ctx.strokeStyle = 'rgba(250, 246, 236, 0.72)';
    ctx.lineWidth = U(6.5);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(visorRect.x + visorRect.w * 0.42, visorRect.y + visorRect.h * 0.46, U(52), Math.PI * 1.08, Math.PI * 1.36);
    ctx.stroke();

    // 面罩表情
    const faceKind = drawYazaiFace(ctx, visorRect, opts.face === 'none' ? 'happy' : (opts.face || 'happy'), {t: opts.t || 0});

    // scroll-peek 双小手扒边
    if (mode === 'scroll-peek') {
      ctx.fillStyle = bodyFill;
      ctx.strokeStyle = inkStroke;
      ctx.lineWidth = U(4.0);
      roundRectPath(ctx, U(-74), U(-24), U(36), U(28), U(13));
      ctx.fill();
      ctx.stroke();
      roundRectPath(ctx, U(38), U(-24), U(36), U(28), U(13));
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
    return {mode, builtin: true, x, y, h, face: faceKind, scaleX: uniformScale, scaleY: uniformScale};
  }

  /**
   * 渲染水墨芽仔精灵（有外部透明 PNG 时按锚点挂载 + 可选面罩表情，无 PNG 时自动回退内置水墨代码芽仔）。
   * 严格执行等比刚体缩放纪律（scaleX === scaleY，即使外部误传非等比参数也强制等比）。
   */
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

  function drawCharacterSlot(ctx, img, poseCfg, x, y, opts = {}) {
    return drawYazaiSprite(ctx, img, poseCfg, x, y, opts);
  }

  function drawYazaiSprite(ctx, img, poseCfg, x, y, opts = {}) {
    const slot = getCharacterSlot();
    if (slot) {
      const dispatched = slot.dispatchCharacterDraw(ctx, img, poseCfg, x, y, opts, 'neo-ink-editorial');
      if (dispatched && dispatched.handled) return dispatched;
    }
    const mode = opts.mode === 'scroll-peek' || (poseCfg && poseCfg.peek) ? 'scroll-peek' : 'rock-stand';
    const reveal = clamp(opts.reveal ?? 1, 0, 1);
    if (reveal <= 0.005) return null;

    const iw = img && (img.naturalWidth || img.width);
    const ih = img && (img.naturalHeight || img.height);
    if (!img || !(iw > 0 && ih > 0)) {
      return drawBuiltinNeoInkYazai(ctx, x, y, opts);
    }

    const targetH = opts.h ?? 360;
    const motion = evalYazaiInkMotion(opts.t || 0, opts);
    // 强制等比刚体缩放：忽略非等比拉伸请求，仅取统一标量
    const requestedScale = Number(opts.scale ?? 1);
    const uniformScale = Math.max(0.1, requestedScale) * lerp(0.88, 1.0, outBack(reveal));
    const drawH = targetH;
    const drawW = (iw / ih) * drawH;
    const flip = opts.flip ? -1 : 1;

    const anchor = (mode === 'scroll-peek' && poseCfg && poseCfg.anchors && poseCfg.anchors.ledge)
      ? poseCfg.anchors.ledge
      : ((poseCfg && poseCfg.anchors && poseCfg.anchors.foot) || {x: 0.5, y: 0.96});

    ctx.save();
    ctx.globalAlpha = clamp(reveal * 1.8, 0, 1);

    // 柔和接地接触影
    if (mode === 'rock-stand' && opts.shadow !== false) {
      ctx.fillStyle = opts.shadowColor || 'rgba(31, 30, 28, 0.18)';
      ctx.beginPath();
      ctx.ellipse(x, y + 3, drawW * 0.28 * motion.shadowScale, drawH * 0.036 * motion.shadowScale, 0, 0, TAU);
      ctx.fill();
    }

    ctx.translate(x, y + motion.dy);
    ctx.rotate(deg(motion.tiltDeg));
    ctx.scale(flip * uniformScale, uniformScale);

    const dx = -anchor.x * drawW;
    const dy = -anchor.y * drawH;
    ctx.drawImage(img, dx, dy, drawW, drawH);

    // 若立绘已含枯笔手绘笑眼/星眼（hasBakedFace: true），默认原汁原味保留避免双层重影；
    // 仅当未烘焙表情或显式 forceFace: true 时，才按 visor 框叠画动态表情
    const hasBaked = Boolean(poseCfg && poseCfg.hasBakedFace);
    const shouldDrawFace = Boolean(
      opts.face && opts.face !== 'none' && poseCfg && poseCfg.visor && (!hasBaked || opts.forceFace),
    );
    let faceDrawn = hasBaked ? 'baked' : 'none';
    if (shouldDrawFace) {
      const v = poseCfg.visor;
      const vr = {
        x: dx + v.x * drawW,
        y: dy + v.y * drawH,
        w: v.w * drawW,
        h: v.h * drawH,
      };
      ctx.save();
      if (v.rot) {
        ctx.translate(vr.x + vr.w * 0.5, vr.y + vr.h * 0.5);
        ctx.rotate(deg(v.rot));
        ctx.translate(-(vr.x + vr.w * 0.5), -(vr.y + vr.h * 0.5));
      }
      if (hasBaked && opts.forceFace) {
        ctx.fillStyle = '#070708';
        ctx.beginPath();
        ctx.ellipse(vr.x + vr.w * 0.5, vr.y + vr.h * 0.52, vr.w * 0.42, vr.h * 0.38, 0, 0, TAU);
        ctx.fill();
      }
      faceDrawn = drawYazaiFace(ctx, vr, opts.face, {t: opts.t || 0});
      ctx.restore();
    }

    ctx.restore();
    return {
      mode,
      builtin: false,
      x,
      y,
      w: drawW,
      h: drawH,
      face: faceDrawn,
      scaleX: uniformScale,
      scaleY: uniformScale,
    };
  }

  /* ---------------- 13.5 官方 7 姿势枯笔水墨芽仔清单与别名解析 ---------------- */
  const NEO_INK_YAZAI_MANIFEST = Object.freeze({
    style: 'neo-ink-editorial',
    ip: 'yazai',
    mode: 'neo-ink-visor',
    pixelCrisp: false,
    defaultPose: 'stand',
    facePalette: YAZAI_FACE_PALETTE,
    poses: Object.freeze({
      stand: {
        src: 'stand.png', width: 384, height: 608, refH: 592, hasBakedFace: true,
        contentBox: {x: 0.0208, y: 0.0132, w: 0.9583, h: 0.9737},
        visor: {x: 0.2576, y: 0.2489, w: 0.4979, h: 0.23, rot: 0},
        anchors: {foot: {x: 0.5, y: 0.9479}, headTop: {x: 0.5, y: 0.0521}, handL: {x: 0.1358, y: 0.6461}, handR: {x: 0.8642, y: 0.6461}},
      },
      P1_point_scroll: {
        src: 'P1_point_scroll.png', width: 440, height: 608, refH: 592, hasBakedFace: true,
        contentBox: {x: 0.0182, y: 0.0132, w: 0.9636, h: 0.9737},
        visor: {x: 0.2243, y: 0.2495, w: 0.4364, h: 0.2288, rot: 0},
        anchors: {foot: {x: 0.5, y: 0.9479}, headTop: {x: 0.5, y: 0.0521}, handL: {x: 0.1338, y: 0.6461}, handR: {x: 0.8662, y: 0.6461}},
      },
      P2_step_rock: {
        src: 'P2_step_rock.png', width: 442, height: 608, refH: 592, hasBakedFace: true,
        contentBox: {x: 0.0181, y: 0.0132, w: 0.9638, h: 0.9737},
        visor: {x: 0.3546, y: 0.2495, w: 0.4326, h: 0.2288, rot: 0},
        anchors: {foot: {x: 0.5, y: 0.9479}, headTop: {x: 0.5, y: 0.0521}, handL: {x: 0.1338, y: 0.6461}, handR: {x: 0.8662, y: 0.6461}},
      },
      P3_ponder_ink: {
        src: 'P3_ponder_ink.png', width: 370, height: 608, refH: 592, hasBakedFace: true,
        contentBox: {x: 0.0216, y: 0.0132, w: 0.9568, h: 0.9737},
        visor: {x: 0.2645, y: 0.2454, w: 0.5189, h: 0.2263, rot: 0},
        anchors: {foot: {x: 0.5, y: 0.9479}, headTop: {x: 0.5, y: 0.0521}, handL: {x: 0.1364, y: 0.6461}, handR: {x: 0.8636, y: 0.6461}},
      },
      P4_idea_seal: {
        src: 'P4_idea_seal.png', width: 447, height: 608, refH: 592, hasBakedFace: true,
        contentBox: {x: 0.0179, y: 0.0132, w: 0.9642, h: 0.9737},
        visor: {x: 0.2209, y: 0.2487, w: 0.4295, h: 0.2288, rot: 0},
        anchors: {foot: {x: 0.5, y: 0.9479}, headTop: {x: 0.5, y: 0.0521}, handL: {x: 0.1336, y: 0.6461}, handR: {x: 0.8664, y: 0.6461}},
      },
      P5_approve_zen: {
        src: 'P5_approve_zen.png', width: 438, height: 608, refH: 592, hasBakedFace: true,
        contentBox: {x: 0.0183, y: 0.0132, w: 0.9635, h: 0.9737},
        visor: {x: 0.3488, y: 0.2495, w: 0.4365, h: 0.2288, rot: 0},
        anchors: {foot: {x: 0.5, y: 0.9479}, headTop: {x: 0.5, y: 0.0521}, handL: {x: 0.1339, y: 0.6461}, handR: {x: 0.8661, y: 0.6461}},
      },
      P6_peek_scroll: {
        src: 'P6_peek_scroll.png', width: 375, height: 442, refH: 426, peek: true, hasBakedFace: true,
        contentBox: {x: 0.0213, y: 0.0181, w: 0.9573, h: 0.9638},
        visor: {x: 0.2454, y: 0.3379, w: 0.5099, h: 0.2648, rot: 0},
        anchors: {foot: {x: 0.5, y: 0.914}, headTop: {x: 0.5, y: 0.0567}, handL: {x: 0.1362, y: 0.6446}, handR: {x: 0.8638, y: 0.6446}, ledge: {x: 0.5, y: 0.914}},
      },
    }),
  });

  function resolveYazaiPoseName(name) {
    if (!name) return 'stand';
    const raw = String(name).trim();
    if (NEO_INK_YAZAI_MANIFEST.poses[raw]) return raw;
    const low = raw.toLowerCase();
    if (low.includes('point') || low === 'p1') return 'P1_point_scroll';
    if (low.includes('step') || low.includes('rock') || low.includes('wave') || low === 'p2') return 'P2_step_rock';
    if (low.includes('ponder') || low.includes('think') || low === 'p3') return 'P3_ponder_ink';
    if (low.includes('idea') || low.includes('seal') || low.includes('star') || low === 'p4') return 'P4_idea_seal';
    if (low.includes('approve') || low.includes('zen') || low.includes('thumb') || low === 'p5') return 'P5_approve_zen';
    if (low.includes('peek') || low.includes('scroll') || low === 'p6') return 'P6_peek_scroll';
    return 'stand';
  }

  /* ---------------- 13.8 Phase 2 东方水墨叙事组件库（0 strokeText，100% 确定性） ---------------- */

  /** 淡墨浮尘/轻岚飘絮（赋予宣纸画面柔和持续微动，不破坏 45%–55% 留白）。 */
  function drawInkMotes(ctx, opts = {}) {
    const W = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const H = opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT;
    const t = Number(opts.t) || 0;
    const count = opts.count ?? 14;
    const seed = opts.seed ?? 913;
    const dark = opts.theme === 'dark';
    const rnd = mulberry32(seed);

    ctx.save();
    for (let i = 0; i < count; i++) {
      const bx = rnd() * W;
      const by = rnd() * H * 0.84;
      const r = 1.6 + rnd() * 3.8;
      const vx = (rnd() * 14 + 6) * (i % 2 === 0 ? 1 : -0.7);
      const vy = rnd() * 5 + 2.5;
      const ph = rnd() * TAU;
      const x = ((bx + t * vx) % (W + 60) + (W + 60)) % (W + 60) - 30;
      const y = by + Math.sin(t * 1.1 + ph) * 14 + ((t * vy) % 60) - 30;
      const alpha = (0.045 + 0.045 * (0.5 + 0.5 * Math.sin(t * 1.4 + ph))) * (opts.alpha ?? 1);
      ctx.fillStyle = dark
        ? `rgba(235, 228, 214, ${alpha.toFixed(3)})`
        : (i % 5 === 0 ? `rgba(184, 50, 39, ${(alpha * 0.72).toFixed(3)})` : `rgba(68, 72, 68, ${alpha.toFixed(3)})`);
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.6, r * 0.75, Math.sin(t * 0.8 + ph) * 0.5, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    return {count};
  }

  /** 朱砂/淡墨水波涟漪（盖章定调或立项落子时的宣纸墨韵扩散）。 */
  function drawInkRipple(ctx, cx, cy, opts = {}) {
    const progress = clamp(opts.progress ?? 0.65, 0, 1);
    if (progress <= 0.01) return null;
    const maxR = opts.maxR ?? 170;
    const rings = opts.rings ?? 3;
    const color = opts.color || PALETTE.vermilion;
    const secondary = opts.secondaryColor || PALETTE.inkWash;
    const seed = opts.seed ?? 641;

    ctx.save();
    for (let k = 0; k < rings; k++) {
      const localP = clamp((progress - k * 0.16) / (1 - k * 0.16), 0, 1);
      if (localP <= 0.01) continue;
      const eased = outC(localP);
      const r = lerp(maxR * 0.18, maxR * (0.62 + k * 0.22), eased);
      const alpha = (1 - localP) * (k === 0 ? 0.44 : 0.26);
      if (alpha <= 0.01) continue;
      ctx.strokeStyle = hexToRgba(k === 0 ? color : secondary, alpha);
      ctx.lineWidth = lerp(k === 0 ? 3.2 : 2.2, 0.8, eased);
      ctx.beginPath();
      const segs = 40;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * TAU;
        const wob = 1 + (hsh(seed + k * 97 + i * 7) - 0.5) * 0.045;
        const px = cx + Math.cos(a) * r * wob;
        const py = cy + Math.sin(a) * r * wob * 0.96;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
    return {cx, cy, maxR, progress};
  }

  /** 宣纸竖笺（S2 双笺如墨叶落匣，支持细双墨线框、朱砂小印、竖排/横排宋体字）。 */
  function drawInkNoteSlip(ctx, rect, opts = {}) {
    const reveal = clamp(opts.reveal ?? 1, 0, 1);
    if (reveal <= 0.01) return null;
    const {x, y, w, h} = rect;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const rotDeg = opts.rotDeg ?? 0;
    const accent = opts.accent || PALETTE.vermilion;
    const vertical = opts.vertical !== false;

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(reveal * 1.4, 0, 1);
    ctx.translate(cx, cy);
    if (rotDeg) ctx.rotate(deg(rotDeg));
    const sc = lerp(0.92, 1, outC(reveal));
    ctx.scale(sc, sc);

    const lx = -w * 0.5;
    const ly = -h * 0.5;

    // 柔和宣纸浮影
    ctx.fillStyle = 'rgba(31, 30, 28, 0.09)';
    roundRectPath(ctx, lx + 6, ly + 10, w, h, 4);
    ctx.fill();

    // 宣纸笺底
    ctx.fillStyle = opts.bg || '#FAF7F0';
    roundRectPath(ctx, lx, ly, w, h, 3);
    ctx.fill();

    // 极细双层墨线框
    ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.72);
    ctx.lineWidth = 1.6;
    ctx.strokeRect(lx, ly, w, h);
    ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.28);
    ctx.lineWidth = 1.0;
    ctx.strokeRect(lx + 6, ly + 6, w - 12, h - 12);

    // 顶部朱砂细饰杠
    ctx.fillStyle = accent;
    ctx.fillRect(lx + 14, ly + 12, w - 28, 3.5);

    // 笺内浅淡竖格线
    if (vertical && w >= 120) {
      ctx.strokeStyle = hexToRgba(PALETTE.inkWash, 0.24);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lx + w * 0.5, ly + 26);
      ctx.lineTo(lx + w * 0.5, ly + h - 24);
      ctx.stroke();
    }

    // 编号/眉题
    if (opts.tag) {
      ctx.fillStyle = accent;
      ctx.font = ui(opts.tagSize || 18, 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(String(opts.tag), 0, ly + 22);
    }

    // 主内容（支持双列竖排或清爽横排）
    const title = String(opts.title || '');
    const sub = String(opts.subtitle || '');
    if (vertical && title) {
      const chars = Array.from(title);
      const fSize = opts.titleSize || Math.min(34, Math.floor((h - 92) / Math.max(4, chars.length + 0.5)));
      const stepY = fSize * 1.18;
      const colX = sub ? w * 0.22 : 0;
      const startY = ly + (opts.tag ? 56 : 36);
      ctx.fillStyle = PALETTE.ink;
      ctx.font = disp(fSize, 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      chars.forEach((ch, idx) => {
        ctx.fillText(ch, colX, startY + idx * stepY);
      });
      if (sub) {
        const subChars = Array.from(sub);
        const sSize = opts.subSize || Math.max(18, Math.round(fSize * 0.68));
        ctx.fillStyle = PALETTE.inkMist;
        ctx.font = hand(sSize, 500);
        subChars.forEach((ch, idx) => {
          ctx.fillText(ch, -w * 0.22, startY + 8 + idx * (sSize * 1.16));
        });
      }
    } else {
      ctx.fillStyle = PALETTE.ink;
      ctx.font = disp(opts.titleSize || 30, 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, 0, sub ? -12 : 4);
      if (sub) {
        ctx.fillStyle = PALETTE.inkMist;
        ctx.font = ui(opts.subSize || 20, 500);
        ctx.fillText(sub, 0, 24);
      }
    }

    // 右下或底部小印
    if (opts.sealText) {
      drawVermilionSeal(ctx, lx + w - 26, ly + h - 26, opts.sealText, {
        size: 32,
        variant: 'yin',
        progress: 1,
        seed: (opts.seed || 701) + 19,
      });
    }

    ctx.restore();
    return {x, y, w, h, title};
  }

  /** 案头宣纸收件匣（S2 承接双笺，带木匣口沿、宋明双线匣身与朱砂计数小印）。 */
  function drawInkInboxTray(ctx, rect, opts = {}) {
    const {x, y, w, h} = rect;
    const count = opts.count ?? 0;
    const stampProgress = clamp(opts.stampProgress ?? 1, 0, 1);
    const label = opts.label || '灵感收笺匣';
    const subLabel = opts.subLabel || '零启动成本 · 随手入匣';

    ctx.save();

    // 匣底柔和墨影
    ctx.fillStyle = 'rgba(31, 30, 28, 0.13)';
    ctx.beginPath();
    ctx.ellipse(x + w * 0.5, y + h + 10, w * 0.46, 16, 0, 0, TAU);
    ctx.fill();

    // 后背立板（微深宣纸灰，形成纵深匣口）
    const lipH = Math.round(h * 0.26);
    ctx.fillStyle = '#EAE2D0';
    ctx.beginPath();
    ctx.moveTo(x + 22, y);
    ctx.lineTo(x + w - 22, y);
    ctx.lineTo(x + w, y + lipH);
    ctx.lineTo(x, y + lipH);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.72);
    ctx.lineWidth = 2;
    ctx.stroke();

    // 匣口深墨阴影槽
    ctx.fillStyle = hexToRgba(PALETTE.inkCharcoal, 0.16);
    ctx.fillRect(x + 14, y + lipH - 8, w - 28, 12);

    // 前匣身（宋明木框宣纸面）
    ctx.fillStyle = '#FAF7F0';
    ctx.fillRect(x, y + lipH, w, h - lipH);

    // 匣口半圆指槽凹口
    const notchW = Math.min(120, w * 0.24);
    ctx.fillStyle = '#EAE2D0';
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + lipH, notchW * 0.5, 0, Math.PI, false);
    ctx.fill();

    // 细双墨线框
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.4;
    ctx.strokeRect(x, y + lipH, w, h - lipH);
    ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.34);
    ctx.lineWidth = 1.1;
    ctx.strokeRect(x + 9, y + lipH + 9, w - 18, h - lipH - 18);

    // 底部深墨木座边
    ctx.fillStyle = PALETTE.inkCharcoal;
    ctx.fillRect(x - 6, y + h - 8, w + 12, 10);

    // 匣面居中标题牌
    const bodyCy = y + lipH + (h - lipH) * 0.54;
    ctx.fillStyle = PALETTE.ink;
    ctx.font = disp(opts.labelSize || 36, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w * 0.5, bodyCy - 12);

    ctx.fillStyle = PALETTE.inkMist;
    ctx.font = ui(opts.subSize || 22, 500);
    ctx.fillText(subLabel, x + w * 0.5, bodyCy + 26);

    // 右上角朱砂计数圆印（+1 / +2）
    if (count > 0 && stampProgress > 0.01) {
      const bx = x + w - 42;
      const by = y + lipH + 8;
      const r = opts.badgeR || 34;
      const sc = lerp(1.55, 1.0, outBack(stampProgress));
      if (stampProgress < 0.98) {
        drawInkRipple(ctx, bx, by, {progress: stampProgress, maxR: r * 2.4, rings: 2, seed: 823});
      }
      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(sc, sc);
      ctx.fillStyle = PALETTE.vermilion;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#FAF7F0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r - 4, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = '#FAF7F0';
      ctx.font = disp(Math.round(r * 0.88), 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+${count}`, 0, 1);
      ctx.restore();
    }

    ctx.restore();
    return {x, y, w, h, slotY: y + lipH, count};
  }

  /** 宣纸折屏删繁组件（S3 左侧宣纸折屏，朱笔干笔斜划消去「想标题」「想结构」焦虑项）。 */
  function drawInkFoldingScreen(ctx, rect, opts = {}) {
    const {x, y, w, h} = rect;
    const items = opts.items || [
      {label: '想标题', note: '反复推敲卡半天', slashProgress: 1},
      {label: '想结构', note: '空屏发呆难动笔', slashProgress: 1},
    ];
    const reveal = clamp(opts.reveal ?? 1, 0, 1);
    if (reveal <= 0.01) return null;

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(reveal * 1.4, 0, 1);

    // 折屏双扇木框与宣纸底
    const gap = 10;
    const n = Math.max(1, items.length);
    const panelW = (w - gap * (n - 1)) / n;

    for (let i = 0; i < n; i++) {
      const it = items[i];
      const px = x + i * (panelW + gap);
      const py = y + (i % 2 === 1 ? 8 : 0);
      const ph = h - 8;

      // 柔和纸影
      ctx.fillStyle = 'rgba(31, 30, 28, 0.09)';
      ctx.fillRect(px + 6, py + 8, panelW, ph);

      // 宣纸扇面
      ctx.fillStyle = '#FAF7F0';
      ctx.fillRect(px, py, panelW, ph);

      // 细墨木框 + 内线
      ctx.strokeStyle = PALETTE.inkCharcoal;
      ctx.lineWidth = 2.6;
      ctx.strokeRect(px, py, panelW, ph);
      ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.30);
      ctx.lineWidth = 1.0;
      ctx.strokeRect(px + 8, py + 8, panelW - 16, ph - 16);

      // 屏扇顶部眉标
      ctx.fillStyle = PALETTE.inkMist;
      ctx.font = ui(18, 600);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(it.eyebrow || `旧卡顿 · 0${i + 1}`, px + panelW * 0.5, py + 22);

      // 居中大字（随斜划渐淡退居次层）
      const sp = clamp(it.slashProgress ?? 0, 0, 1);
      ctx.fillStyle = hexToRgba(PALETTE.ink, lerp(0.92, 0.42, sp));
      ctx.font = disp(opts.titleSize || Math.min(44, Math.floor(panelW * 0.22)), 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.label || '', px + panelW * 0.5, py + ph * 0.47);

      if (it.note) {
        ctx.fillStyle = hexToRgba(PALETTE.inkMist, lerp(0.85, 0.38, sp));
        ctx.font = ui(opts.noteSize || 20, 500);
        ctx.fillText(it.note, px + panelW * 0.5, py + ph * 0.67);
      }

      // 朱笔枯笔斜划（干笔飞白收尾）
      if (sp > 0.01) {
        const x1 = px + 26;
        const y1 = py + ph * 0.30;
        const x2 = px + panelW - 26;
        const y2 = py + ph * 0.76;
        const ex = lerp(x1, x2, outC(sp));
        const ey = lerp(y1, y2, outC(sp));
        ctx.save();
        ctx.lineCap = 'round';
        // 主朱砂笔锋
        ctx.strokeStyle = PALETTE.vermilion;
        ctx.lineWidth = 8.5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(lerp(x1, ex, 0.52), lerp(y1, ey, 0.46) - 6, ex, ey);
        ctx.stroke();
        // 枯笔飞白细副丝
        ctx.strokeStyle = hexToRgba(PALETTE.vermilionDeep, 0.55);
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(x1 + 6, y1 + 9);
        ctx.lineTo(ex - 4, ey + 6);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 屏风铜墨合页
    for (let i = 0; i < n - 1; i++) {
      const hx = x + (i + 1) * panelW + i * gap + gap * 0.5;
      for (const ratio of [0.24, 0.76]) {
        ctx.fillStyle = PALETTE.inkCharcoal;
        ctx.fillRect(hx - 4, y + h * ratio - 10, 8, 20);
      }
    }

    ctx.restore();
    return {x, y, w, h, panels: n};
  }

  /** 水墨声波柱（S3 右侧随口播节奏起伏的墨笔竖条声波 + 朱砂波峰点）。 */
  function drawInkSoundwave(ctx, rect, opts = {}) {
    const {x, y, w, h} = rect;
    const t = Number(opts.t) || 0;
    const bars = opts.bars ?? 15;
    const reveal = clamp(opts.reveal ?? 1, 0, 1);
    const seed = opts.seed ?? 557;
    if (reveal <= 0.01) return null;

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(reveal * 1.3, 0, 1);

    const midY = y + h * 0.5;
    // 中心细墨声轴线
    ctx.strokeStyle = hexToRgba(PALETTE.inkWash, 0.45);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, midY);
    ctx.lineTo(x + w, midY);
    ctx.stroke();

    const step = w / bars;
    const barW = Math.max(4, Math.min(11, step * 0.42));
    for (let i = 0; i < bars; i++) {
      const norm = i / Math.max(1, bars - 1);
      const env = Math.sin(norm * Math.PI); // 两端轻柔收束
      const ph = hsh(seed + i * 17) * TAU;
      const freq = 3.2 + hsh(seed + i * 31) * 2.8;
      const wave = 0.34 + 0.66 * (0.5 + 0.5 * Math.sin(t * freq + ph));
      const amp = Math.max(10, h * 0.44 * (0.28 + 0.72 * env) * wave * outC(reveal));
      const bx = x + (i + 0.5) * step;

      const isPeak = amp > h * 0.31;
      ctx.fillStyle = isPeak ? PALETTE.ink : hexToRgba(PALETTE.inkCharcoal, 0.74);
      roundRectPath(ctx, bx - barW * 0.5, midY - amp, barW, amp * 2, barW * 0.5);
      ctx.fill();

      // 高峰处点一枚克制朱砂圆点
      if (isPeak) {
        ctx.fillStyle = PALETTE.vermilion;
        ctx.beginPath();
        ctx.arc(bx, midY - amp - 7, 3.2, 0, TAU);
        ctx.fill();
      }
    }

    ctx.restore();
    return {x, y, w, h, bars};
  }

  /** 六格宋明印谱全链路（S5：01大纲→06复盘，细墨格 + 依次落朱砂圆印 + 细朱红丝线贯通）。 */
  function drawInkSealAlbum(ctx, rect, items, opts = {}) {
    const {x, y, w, h} = rect;
    const list = Array.isArray(items) && items.length ? items : [
      {num: '01', label: '大纲', sub: '立意锚点', active: 1},
      {num: '02', label: '脚本', sub: '起承转合', active: 1},
      {num: '03', label: '录制', sub: '声画落位', active: 1},
      {num: '04', label: '剪辑', sub: '节拍精修', active: 1},
      {num: '05', label: '发布', sub: '多端成卷', active: 1},
      {num: '06', label: '复盘', sub: '回流闭环', active: 1},
    ];
    const cols = opts.cols || (w >= h ? 3 : 2);
    const rows = Math.ceil(list.length / cols);
    const gapX = opts.gapX ?? 24;
    const gapY = opts.gapY ?? 22;
    const cellW = (w - gapX * (cols - 1)) / cols;
    const cellH = (h - gapY * (rows - 1)) / rows;

    const centers = [];
    ctx.save();

    // 1) 先计算各格中心，画格间细朱红丝线连接（仅连已激活相邻格）
    for (let i = 0; i < list.length; i++) {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const cx = x + c * (cellW + gapX);
      const cy = y + r * (cellH + gapY);
      centers.push({x: cx + cellW * 0.5, y: cy + cellH * 0.5, cx, cy});
    }

    for (let i = 0; i < list.length - 1; i++) {
      const pNext = clamp(list[i + 1].active ?? 0, 0, 1);
      if (pNext <= 0.02) continue;
      const a = centers[i];
      const b = centers[i + 1];
      const sameRow = Math.floor(i / cols) === Math.floor((i + 1) / cols);
      ctx.save();
      ctx.strokeStyle = hexToRgba(PALETTE.vermilion, 0.72 * outC(pNext));
      ctx.lineWidth = 2.2;
      if (sameRow) {
        const sx = a.cx + cellW;
        const sy = a.y;
        const ex = lerp(sx, b.cx, outC(pNext));
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, sy);
        ctx.stroke();
      } else {
        // 换行折线细红丝
        const sx = a.x;
        const sy = a.cy + cellH;
        const midY = sy + gapY * 0.5;
        const tx = b.x;
        const ty = b.cy;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx, midY);
        ctx.lineTo(lerp(sx, tx, outC(pNext)), midY);
        if (pNext > 0.75) ctx.lineTo(tx, lerp(midY, ty, (pNext - 0.75) / 0.25));
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2) 绘制六格宋明印谱单元
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const pos = centers[i];
      const act = clamp(it.active ?? 0, 0, 1);
      const cx = pos.cx;
      const cy = pos.cy;

      // 宣纸印谱格底
      ctx.fillStyle = act > 0.1 ? '#FAF7F0' : hexToRgba('#FAF7F0', 0.65);
      ctx.fillRect(cx, cy, cellW, cellH);

      // 极细双墨线框（激活格墨色更沉稳）
      ctx.strokeStyle = hexToRgba(PALETTE.ink, lerp(0.32, 0.85, act));
      ctx.lineWidth = act > 0.1 ? 2.0 : 1.4;
      ctx.strokeRect(cx, cy, cellW, cellH);
      ctx.strokeStyle = hexToRgba(PALETTE.ink, lerp(0.14, 0.30, act));
      ctx.lineWidth = 0.9;
      ctx.strokeRect(cx + 6, cy + 6, cellW - 12, cellH - 12);

      // 左侧朱砂竖杠（激活时展开）
      if (act > 0.05) {
        ctx.fillStyle = PALETTE.vermilion;
        ctx.fillRect(cx + 12, cy + 16, 3.5, (cellH - 32) * outC(act));
      }

      // 序号
      ctx.fillStyle = act > 0.1 ? PALETTE.vermilion : PALETTE.inkWash;
      ctx.font = latin(opts.numSize || 20, 700);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(it.num || `0${i + 1}`, cx + 26, cy + 18);

      // 环节大字
      ctx.fillStyle = hexToRgba(PALETTE.ink, lerp(0.45, 0.98, act));
      ctx.font = disp(opts.titleSize || Math.min(40, Math.floor(cellH * 0.27)), 700);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.label || '', cx + 26, cy + cellH * 0.54);

      // 短副注
      if (it.sub) {
        ctx.fillStyle = hexToRgba(PALETTE.inkMist, lerp(0.45, 0.90, act));
        ctx.font = ui(opts.subSize || 20, 500);
        ctx.textBaseline = 'bottom';
        ctx.fillText(it.sub, cx + 26, cy + cellH - 16);
      }

      // 右上朱砂小圆印（落印刚体缩放）
      if (act > 0.04) {
        const sr = Math.min(26, Math.max(20, Math.round(cellH * 0.17)));
        const sx = cx + cellW - sr - 18;
        const sy = cy + sr + 16;
        const sc = lerp(1.55, 1, outBack(act));
        if (act < 0.96) {
          drawInkRipple(ctx, sx, sy, {progress: act, maxR: sr * 2.1, rings: 2, seed: 503 + i * 31});
        }
        ctx.save();
        ctx.translate(sx, sy);
        ctx.scale(sc, sc);
        ctx.fillStyle = PALETTE.vermilion;
        ctx.beginPath();
        ctx.arc(0, 0, sr, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = '#FAF7F0';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, sr - 3.5, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = '#FAF7F0';
        ctx.font = disp(Math.round(sr * 0.96), 700);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(it.stamp || (it.label || '印').slice(0, 1), 0, 1);
        ctx.restore();
      }
    }

    ctx.restore();
    return {x, y, w, h, cols, rows, count: list.length};
  }

  /** 底部墨迹进度尺（S5 管线贯通进度条，枯笔墨轨 + 刻度 + 朱砂游标 + 百分比）。 */
  function drawInkProgressRuler(ctx, rect, opts = {}) {
    const {x, y, w, h} = rect;
    const progress = clamp(opts.progress ?? 0, 0, 1);
    const label = opts.label || '全链路自动化贯通';
    const ticks = opts.ticks ?? 6;

    ctx.save();
    const trackY = y + h * 0.62;
    const trackH = Math.max(8, Math.round(h * 0.22));
    const rightPad = 108;
    const trackW = Math.max(120, w - rightPad);

    // 顶部文字说明
    ctx.fillStyle = PALETTE.inkMist;
    ctx.font = ui(opts.labelSize || 22, 600);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(label, x, y);

    // 宣纸浅墨底轨
    ctx.fillStyle = hexToRgba(PALETTE.inkWash, 0.24);
    roundRectPath(ctx, x, trackY - trackH * 0.5, trackW, trackH, trackH * 0.5);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.36);
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 刻度线
    for (let i = 1; i < ticks; i++) {
      const tx = x + (trackW * i) / ticks;
      ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.30);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(tx, trackY - trackH * 0.95);
      ctx.lineTo(tx, trackY + trackH * 0.95);
      ctx.stroke();
    }

    // 浓墨进度填充
    const fillW = trackW * progress;
    if (fillW > 2) {
      const grad = ctx.createLinearGradient(x, trackY, x + fillW, trackY);
      grad.addColorStop(0, PALETTE.inkCharcoal);
      grad.addColorStop(0.82, PALETTE.ink);
      grad.addColorStop(1, PALETTE.vermilion);
      ctx.fillStyle = grad;
      roundRectPath(ctx, x, trackY - trackH * 0.5, fillW, trackH, trackH * 0.5);
      ctx.fill();

      // 朱砂笔尖游标
      ctx.fillStyle = PALETTE.vermilion;
      ctx.beginPath();
      ctx.arc(x + fillW, trackY, trackH * 0.72, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#FAF7F0';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 右侧百分比数字
    const pct = Math.round(progress * 100);
    ctx.fillStyle = pct >= 99 ? PALETTE.vermilion : PALETTE.ink;
    ctx.font = disp(opts.pctSize || 30, 700);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${pct}%`, x + w, trackY);

    ctx.restore();
    return {x, y, w, h, progress, pct};
  }

  /** 水墨双墨条对比（S6 终章卷轴内：淡墨旧常态 vs 浓墨朱砂新转化率）。 */
  function drawInkCompareBars(ctx, rect, bars, opts = {}) {
    const {x, y, w, h} = rect;
    const list = Array.isArray(bars) && bars.length ? bars : [
      {label: '随手记完 · 易散落', value: 0.22, text: '易沉底', accent: false, progress: 1},
      {label: '一键成项 · 立推管线', value: 0.94, text: '立即可推', accent: true, progress: 1},
    ];
    const rowH = h / Math.max(1, list.length);
    const barH = Math.min(30, Math.max(18, Math.round(rowH * 0.30)));

    ctx.save();
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const ry = y + i * rowH;
      const p = clamp(b.progress ?? 1, 0, 1);
      const val = clamp(b.value ?? 0.5, 0.05, 1) * outC(p);

      // 标签与右端结果词
      ctx.fillStyle = b.accent ? PALETTE.ink : PALETTE.inkMist;
      ctx.font = b.accent ? disp(opts.labelSize || 26, 700) : ui(opts.labelSize || 24, 600);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(b.label || '', x, ry + 4);

      if (b.text) {
        ctx.fillStyle = b.accent ? PALETTE.vermilion : PALETTE.inkWash;
        ctx.font = disp(opts.valSize || 25, 700);
        ctx.textAlign = 'right';
        ctx.fillText(b.text, x + w, ry + 4);
      }

      const trackY = ry + (opts.labelSize || 26) + 14;
      // 淡宣纸槽底
      ctx.fillStyle = hexToRgba(PALETTE.inkWash, 0.18);
      roundRectPath(ctx, x, trackY, w, barH, 3);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.24);
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // 墨条实体
      const bw = Math.max(12, w * val);
      if (b.accent) {
        const g = ctx.createLinearGradient(x, trackY, x + bw, trackY);
        g.addColorStop(0, PALETTE.inkDeep);
        g.addColorStop(0.78, PALETTE.inkCharcoal);
        g.addColorStop(1, PALETTE.vermilion);
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = hexToRgba(PALETTE.inkWash, 0.72);
      }
      roundRectPath(ctx, x, trackY, bw, barH, 3);
      ctx.fill();

      // 墨条末端枯笔/朱砂收头
      if (b.accent && bw > 24) {
        ctx.fillStyle = PALETTE.vermilion;
        ctx.fillRect(x + bw - 8, trackY - 2, 8, barH + 4);
      }
    }
    ctx.restore();
    return {x, y, w, h, count: list.length};
  }

  /* ---------------- 14. 底部清雅宣纸细墨框旁白字幕条（drawInkCaption，严守 0 strokeText） ---------------- */
  function tokenizeSubtitle(text, highlights = [], emphasis = []) {
    const raw = String(text || '').trim();
    if (!raw) return [];
    const rules = [];
    for (const h of highlights || []) {
      if (h && h.text) rules.push({text: String(h.text), role: h.role === 'B' ? 'B' : 'A'});
    }
    for (const em of emphasis || []) {
      if (em) rules.push({text: String(em), role: 'emphasis'});
    }
    rules.sort((a, b) => b.text.length - a.text.length);

    const tokens = [];
    let i = 0;
    while (i < raw.length) {
      let matched = null;
      for (const r of rules) {
        if (raw.startsWith(r.text, i)) {
          matched = r;
          break;
        }
      }
      if (matched) {
        tokens.push({text: matched.text, role: matched.role});
        i += matched.text.length;
      } else {
        const ch = raw[i];
        if (tokens.length && !tokens[tokens.length - 1].role) {
          tokens[tokens.length - 1].text += ch;
        } else {
          tokens.push({text: ch, role: null});
        }
        i += 1;
      }
    }
    return tokens;
  }

  function layoutSubtitleLines(ctx, tokens, fontStr, maxW, maxLines = 2) {
    const units = [];
    for (const tk of tokens) {
      for (const ch of Array.from(tk.text)) {
        units.push({ch, role: tk.role});
      }
    }
    const lines = [];
    let cur = [];
    let curW = 0;
    for (const u of units) {
      const cw = tw(ctx, u.ch, fontStr);
      if (cur.length && curW + cw > maxW && lines.length + 1 < maxLines) {
        lines.push(cur);
        cur = [u];
        curW = cw;
      } else {
        cur.push(u);
        curW += cw;
      }
    }
    if (cur.length) lines.push(cur);

    // 合并同行同 role 字符回段
    return lines.map((line) => {
      const segs = [];
      for (const u of line) {
        if (segs.length && segs[segs.length - 1].role === u.role) {
          segs[segs.length - 1].text += u.ch;
        } else {
          segs.push({text: u.ch, role: u.role});
        }
      }
      const lineW = segs.reduce((acc, s) => acc + tw(ctx, s.text, fontStr), 0);
      return {segs, w: lineW};
    });
  }

  /**
   * 底部宣纸细墨框旁白字幕条（左右极细朱砂饰线，无厚重粗边框，零 ctx.strokeText）。
   * 支持两种调用方式：
   *  - drawInkCaption(ctx, '静态文字', opts)
   *  - drawInkCaption(ctx, t, tl, opts)
   */
  function drawInkCaption(ctx, tOrText, tlOrOpts, maybeOpts) {
    let text = '';
    let highlights = [];
    let emphasis = [];
    let opts = {};

    if (typeof tOrText === 'string') {
      text = tOrText;
      opts = tlOrOpts || {};
      highlights = opts.highlights || [];
      emphasis = opts.emphasis || [];
    } else {
      const t = Number(tOrText) || 0;
      const tl = tlOrOpts || {};
      opts = maybeOpts || {};
      if (opts.nosub) return null;
      const cue = typeof tl.cueAt === 'function'
        ? tl.cueAt(t)
        : (Array.isArray(tl.cues) ? tl.cues.find((c) => t >= c.show && t < c.hide) : null);
      if (!cue || !cue.text) return null;
      text = cue.text;
      highlights = opts.highlights || tl.highlights || [];
      emphasis = opts.emphasis || tl.emphasis || [];
    }

    if (opts.nosub || !String(text || '').trim()) return null;

    const w = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const h = opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT;
    const preset = detectPresetBySize(w, h) || FORMAT_PRESETS.h;
    const subTop = opts.subTop ?? preset.subTop;
    const subH = opts.subH ?? (h - subTop);
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const fontSize = opts.fontSize ?? (w <= 1080 ? 40 : (w <= 1440 ? 39 : 41));
    const fontStr = disp(fontSize, 700);
    const padX = opts.padX ?? 42;
    const padY = opts.padY ?? 18;
    const maxBoxW = Math.min(opts.maxWidth ?? (w - 96), w - 72);
    const maxTextW = Math.max(240, maxBoxW - padX * 2);

    const tokens = tokenizeSubtitle(text, highlights, emphasis);
    const lines = layoutSubtitleLines(ctx, tokens, fontStr, maxTextW, 2);
    if (!lines.length) return null;

    const lineH = Math.round(fontSize * 1.36);
    const maxLineW = Math.max(...lines.map((l) => l.w));
    if (maxLineW > maxTextW) throw new Error('字幕超出安全区，请按词轴拆句');
    const boxW = Math.min(maxBoxW, Math.max(opts.minWidth ?? 360, Math.round(maxLineW + padX * 2)));
    const boxH = lines.length * lineH + padY * 2;
    const bx = Math.round((w - boxW) * 0.5);
    const by = Math.round(subTop + (subH - boxH) * 0.5);

    ctx.save();
    // 1) 轻柔宣纸字幕条底
    ctx.save();
    ctx.shadowColor = theme === 'dark' ? 'rgba(0, 0, 0, 0.34)' : 'rgba(31, 30, 28, 0.08)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = theme === 'dark' ? 'rgba(28, 32, 36, 0.90)' : 'rgba(250, 247, 240, 0.94)';
    roundRectPath(ctx, bx, by, boxW, boxH, 3);
    ctx.fill();
    ctx.restore();

    // 2) 极细墨线外框 + 左右极细朱砂饰线（绝无厚重粗边框）
    ctx.strokeStyle = theme === 'dark' ? 'rgba(235, 228, 214, 0.28)' : 'rgba(31, 30, 28, 0.28)';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(bx, by, boxW, boxH);

    // 左右朱砂竖饰线
    const barW = 3.5;
    ctx.fillStyle = PALETTE.vermilion;
    ctx.fillRect(bx, by, barW, boxH);
    ctx.fillRect(bx + boxW - barW, by, barW, boxH);

    // 内侧极细水平微距饰线
    ctx.strokeStyle = theme === 'dark' ? 'rgba(235, 228, 214, 0.12)' : 'rgba(31, 30, 28, 0.10)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(bx + 14, by + 5);
    ctx.lineTo(bx + boxW - 14, by + 5);
    ctx.moveTo(bx + 14, by + boxH - 5);
    ctx.lineTo(bx + boxW - 14, by + boxH - 5);
    ctx.stroke();

    // 3) 逐行渲染锐利中文与朱砂/石绿关键词高亮（严守 0 strokeText）
    ctx.font = fontStr;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    lines.forEach((line, li) => {
      let curX = Math.round(bx + (boxW - line.w) * 0.5);
      const cy = Math.round(by + padY + (li + 0.5) * lineH);
      for (const seg of line.segs) {
        const sw = tw(ctx, seg.text, fontStr);
        if (seg.role === 'A' || seg.role === 'B' || seg.role === 'emphasis') {
          const hl = HIGHLIGHTS[seg.role] || HIGHLIGHTS.A;
          // 淡朱砂/石绿半透明高亮条
          ctx.fillStyle = theme === 'dark'
            ? (seg.role === 'B' ? 'rgba(107, 133, 104, 0.26)' : 'rgba(196, 54, 43, 0.24)')
            : hl.bg;
          ctx.fillRect(curX - 3, cy - fontSize * 0.48, sw + 6, fontSize * 0.96);
          // 底部朱砂/石绿细下划线
          ctx.fillStyle = hl.stroke || PALETTE.vermilion;
          ctx.fillRect(curX - 2, cy + fontSize * 0.48, sw + 4, 2.6);
          ctx.fillStyle = theme === 'dark'
            ? (seg.role === 'B' ? '#C2D9BE' : '#F6B5AC')
            : (seg.role === 'emphasis' ? PALETTE.ink : hl.textColor);
        } else {
          ctx.fillStyle = theme === 'dark' ? '#F2ECE0' : PALETTE.ink;
        }
        ctx.fillText(seg.text, curX, cy + 1);
        curX += sw;
      }
    });

    ctx.restore();
    return {x: bx, y: by, w: boxW, h: boxH, lines: lines.length, text};
  }

  /* ---------------- 15. 四种东方水墨转场自动轮换（防三连） ---------------- */
  const TRANSITION_KINDS = Object.freeze([
    'ink-wash',
    'scroll-unroll',
    'mist-drift',
    'seal-stamp',
  ]);

  function planTransitions(shots = [], opts = {}) {
    const rotation = opts.rotation || TRANSITION_KINDS;
    const overrides = opts.overrides || {};
    const cuts = [];
    for (let i = 1; i < shots.length; i++) {
      const prev = shots[i - 1];
      const next = shots[i];
      const at = Number(next.start ?? prev.end ?? i * 3);
      let kind = overrides[i - 1] || next.transition || rotation[(i - 1) % rotation.length];
      if (!TRANSITION_KINDS.includes(kind)) kind = rotation[(i - 1) % rotation.length];
      // 防同种转场连续 3 次
      if (cuts.length >= 2 && cuts[cuts.length - 1].kind === kind && cuts[cuts.length - 2].kind === kind) {
        const idx = rotation.indexOf(kind);
        kind = rotation[(idx + 1) % rotation.length];
      }
      cuts.push({
        at,
        dur: Number(next.transDur ?? opts.dur ?? 0.48),
        kind,
        from: prev.id || `S${i}`,
        to: next.id || `S${i + 1}`,
      });
    }
    return cuts;
  }

  function activeShotIndex(t, shots = []) {
    if (!shots.length) return 0;
    const time = Number(t) || 0;
    for (let i = 0; i < shots.length; i++) {
      const s = Number(shots[i].start ?? 0);
      const e = Number(shots[i].end ?? Infinity);
      if (time >= s && time < e) return i;
    }
    return shots.length - 1;
  }

  function activeCutAt(t, cuts = []) {
    const time = Number(t) || 0;
    for (const c of cuts) {
      const half = c.dur * 0.5;
      if (time >= c.at - half && time <= c.at + half) {
        const p = clamp((time - (c.at - half)) / Math.max(1e-4, c.dur), 0, 1);
        return {...c, progress: p};
      }
    }
    return null;
  }

  function getTransitionTransform(t, cuts = [], w = W_DEFAULT) {
    const cut = activeCutAt(t, cuts);
    if (!cut) return {tx: 0, ty: 0, alpha: 1};
    const bell = Math.sin(cut.progress * Math.PI);
    if (cut.kind === 'scroll-unroll') {
      const dir = cut.progress < 0.5 ? -1 : 1;
      return {tx: dir * bell * w * 0.04, ty: 0, alpha: 1 - bell * 0.18};
    }
    if (cut.kind === 'mist-drift') {
      return {tx: (cut.progress - 0.5) * 28, ty: 0, alpha: 1 - bell * 0.25};
    }
    return {tx: 0, ty: 0, alpha: 1 - bell * 0.12};
  }

  function renderTransitions(ctx, t, cuts = [], opts = {}) {
    const cut = activeCutAt(t, cuts);
    if (!cut) return null;
    const w = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const h = opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT;
    const p = cut.progress;
    const bell = Math.sin(p * Math.PI);

    ctx.save();
    if (cut.kind === 'ink-wash') {
      const cx = lerp(w * 0.15, w * 0.85, p);
      const maxR = Math.hypot(w, h) * 0.62 * bell;
      ctx.fillStyle = safeRadialGradient(ctx, cx, h * 0.5, maxR * 0.1, cx, h * 0.5, Math.max(1, maxR), [
        [0, `rgba(38, 36, 33, ${(bell * 0.42).toFixed(3)})`],
        [0.65, `rgba(122, 139, 138, ${(bell * 0.22).toFixed(3)})`],
        [1, 'rgba(246, 242, 233, 0)'],
      ]);
      ctx.fillRect(0, 0, w, h);
    } else if (cut.kind === 'scroll-unroll') {
      const edgeX = lerp(0, w, inOutC(p));
      const bandW = 54;
      ctx.fillStyle = safeLinearGradient(ctx, edgeX - bandW, 0, edgeX + bandW, 0, [
        [0, 'rgba(246, 242, 233, 0)'],
        [0.5, `rgba(242, 236, 224, ${(bell * 0.85).toFixed(3)})`],
        [1, 'rgba(246, 242, 233, 0)'],
      ]);
      ctx.fillRect(edgeX - bandW, 0, bandW * 2, h);
      ctx.fillStyle = hexToRgba(PALETTE.goldMuted, bell * 0.65);
      ctx.fillRect(edgeX - 2, 0, 4, h);
    } else if (cut.kind === 'mist-drift') {
      ctx.fillStyle = `rgba(246, 242, 233, ${(bell * 0.72).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    } else if (cut.kind === 'seal-stamp') {
      ctx.fillStyle = `rgba(246, 242, 233, ${(bell * 0.36).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      drawVermilionSeal(ctx, w * 0.5, h * 0.46, '转承', {
        size: 84,
        progress: clamp(bell * 1.4, 0, 1),
        seed: 907,
      });
    }
    ctx.restore();
    return cut;
  }

  /* ---------------- 15.5 Motion Core 2.0 水墨专属物理原语（零 Math.random / 零 strokeText） ---------------- */

  /**
   * 2.0 原语 1：毛笔飞白笔势书写揭示（drawFeibaiCalligraphyReveal）
   * - 路径模式（textOrPath 为点列 [[x,y],...] 或多笔画 [[[x,y],...],...]）：
   *   按 progress 沿笔画行笔，起笔顿墨圆点（dunbi）+ 中段饱墨行笔 + 后段枯笔飞白丝缕（bristles）+ 提锋收尖 + 可选 3 帧朱砂落印溅墨；
   * - 文本模式（textOrPath 为中文/数字字符串）：
   *   逐字干湿笔势揭示 + 底层枯笔飞白挥毫笔带 + 顿笔墨点飞溅 + 尾端 3 帧朱砂盖印溅墨（严守 0 strokeText）。
   */
  function drawFeibaiCalligraphyReveal(ctx, textOrPath, progress = 1, opts = {}) {
    const p = clamp(Number(progress) || 0, 0, 1);
    const seed = Number(opts.seed ?? 317);
    const color = opts.color || PALETTE.inkDeep;
    const sealColor = opts.sealColor || PALETTE.vermilionBright;
    const sealText = opts.sealText ? String(opts.sealText) : '';
    const sealStart = clamp(Number(opts.sealStart ?? 0.78), 0.3, 0.95);
    const sealDur = Math.max(0.06, Number(opts.sealDur ?? 0.16));
    const sealProgress = opts.sealProgress !== undefined
      ? clamp(Number(opts.sealProgress) || 0, 0, 1)
      : (sealText ? clamp((p - sealStart) / sealDur, 0, 1) : 0);

    if (p <= 0.002) {
      return {
        mode: Array.isArray(textOrPath) ? 'path' : 'text',
        progress: 0,
        active: false,
        feibaiBristleCount: 0,
        dunbiDotCount: 0,
        sealActive: false,
        sealProgress: 0,
        splatterCount: 0,
        headPoint: null,
      };
    }

    // 通用：3 帧朱砂落印 + 溅墨微点
    const drawSealWithSplatter = (sx, sy, sSize) => {
      if (!sealText || sealProgress <= 0.01) return {active: false, splatters: 0};
      // 3 帧极速砸印曲线（前 3 帧从 1.38 倍硬砸到 0.96 再回 1.0）
      const stampP = clamp(sealProgress * 2.2, 0, 1);
      const stampScale = stampP < 0.65
        ? lerp(1.38, 0.96, outC(stampP / 0.65))
        : lerp(0.96, 1.0, outC((stampP - 0.65) / 0.35));

      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(stampScale, stampScale);
      drawVermilionSeal(ctx, 0, 0, sealText, {
        size: sSize,
        progress: 1,
        color: sealColor,
        variant: opts.sealVariant || 'yin',
        seed: seed + 53,
        tiltDeg: opts.sealTiltDeg ?? -2.2,
      });
      ctx.restore();

      // 盖印溅墨微点（3 帧爆发飞散）
      const splatN = 8;
      const splatEase = outC(clamp(sealProgress * 1.6, 0, 1));
      const splatFade = clamp(1 - Math.max(0, sealProgress - 0.6) * 0.45, 0.45, 1);
      ctx.save();
      for (let i = 0; i < splatN; i++) {
        const ang = (i / splatN) * TAU + hsh(seed + i * 17) * 0.55;
        const dist = sSize * (0.58 + hsh(seed + i * 29) * 0.62) * splatEase;
        const r = (1.6 + hsh(seed + i * 41) * 3.1) * (1 - splatEase * 0.25);
        ctx.fillStyle = hexToRgba(sealColor, 0.82 * splatFade);
        ctx.beginPath();
        ctx.arc(sx + Math.cos(ang) * dist, sy + Math.sin(ang) * dist, Math.max(0.8, r), 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      return {active: true, splatters: splatN};
    };

    // 模式 A：路径毛笔飞白书写
    if (Array.isArray(textOrPath)) {
      const strokes = (textOrPath.length && Array.isArray(textOrPath[0]) && Array.isArray(textOrPath[0][0]))
        ? textOrPath
        : [textOrPath];
      const baseWidth = Math.max(2, Number(opts.lineWidth ?? 12));
      const bristles = opts.bristles || [-0.44, -0.22, 0.06, 0.28, 0.46];
      const dryStart = clamp(Number(opts.dryStart ?? 0.42), 0.15, 0.85);

      const segMeta = [];
      let totalLength = 0;
      for (let si = 0; si < strokes.length; si++) {
        const pts = (strokes[si] || []).filter((pt) => Array.isArray(pt) && pt.length >= 2);
        let len = 0;
        const cum = [0];
        for (let i = 1; i < pts.length; i++) {
          len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
          cum.push(len);
        }
        segMeta.push({pts, len, cum, startOff: totalLength});
        totalLength += len;
      }

      const targetLen = totalLength * outC(p);
      let drawnLength = 0;
      let headPoint = null;
      let bristleStrokes = 0;
      let dunbiDotCount = 0;
      let splatterCount = 0;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let si = 0; si < segMeta.length; si++) {
        const st = segMeta[si];
        if (st.pts.length < 2 || targetLen <= st.startOff) continue;
        const localTarget = Math.min(st.len, targetLen - st.startOff);
        drawnLength += localTarget;

        // 起笔顿笔浓墨点（dunbi）
        const pStart = st.pts[0];
        const pNext = st.pts[1];
        const initAng = Math.atan2(pNext[1] - pStart[1], pNext[0] - pStart[0]);
        ctx.fillStyle = hexToRgba(color, 0.92);
        ctx.beginPath();
        ctx.arc(pStart[0], pStart[1], baseWidth * 0.56, 0, TAU);
        ctx.fill();
        dunbiDotCount += 1;

        // 沿笔画分段：顿笔加压 → 行笔饱满 → 枯笔飞白分裂
        for (let i = 1; i < st.pts.length; i++) {
          const d0 = st.cum[i - 1];
          const d1 = st.cum[i];
          if (d0 >= localTarget) break;
          const segLen = Math.max(1e-4, d1 - d0);
          const frac = clamp((localTarget - d0) / segLen, 0, 1);
          const x0 = st.pts[i - 1][0];
          const y0 = st.pts[i - 1][1];
          const x1 = lerp(x0, st.pts[i][0], frac);
          const y1 = lerp(y0, st.pts[i][1], frac);
          headPoint = {x: x1, y: y1};

          const ang = Math.atan2(y1 - y0, x1 - x0);
          const nx = -Math.sin(ang);
          const ny = Math.cos(ang);
          const subSteps = Math.max(2, Math.ceil((segLen * frac) / 14));

          for (let k = 0; k < subSteps; k++) {
            const u0 = k / subSteps;
            const u1 = (k + 1) / subSteps;
            const sx0 = lerp(x0, x1, u0);
            const sy0 = lerp(y0, y1, u0);
            const sx1 = lerp(x0, x1, u1);
            const sy1 = lerp(y0, y1, u1);
            const strokeU = st.len > 0 ? clamp((d0 + segLen * frac * ((u0 + u1) * 0.5)) / st.len, 0, 1) : 1;

            // 毛笔粗细压力曲线：顿笔(1.22) → 中锋(0.95) → 提锋枯笔(0.32)
            let wFactor = 1;
            if (strokeU < 0.12) wFactor = lerp(0.76, 1.24, strokeU / 0.12);
            else if (strokeU < 0.62) wFactor = lerp(1.24, 0.88, (strokeU - 0.12) / 0.50);
            else wFactor = lerp(0.88, 0.30, (strokeU - 0.62) / 0.38);

            const jitter = 0.88 + hsh(seed + si * 97 + i * 19 + k * 7) * 0.24;
            const mainAlpha = strokeU < dryStart ? 0.94 : lerp(0.94, 0.32, (strokeU - dryStart) / (1 - dryStart));

            // 湿墨微晕外缘（前半段饱墨处）
            if (strokeU < 0.55) {
              ctx.strokeStyle = hexToRgba(color, 0.10 * (1 - strokeU));
              ctx.lineWidth = baseWidth * wFactor * 1.42;
              ctx.beginPath();
              ctx.moveTo(sx0, sy0);
              ctx.lineTo(sx1, sy1);
              ctx.stroke();
            }

            // 主墨锋
            ctx.strokeStyle = hexToRgba(color, mainAlpha);
            ctx.lineWidth = Math.max(1.2, baseWidth * wFactor * jitter);
            ctx.beginPath();
            ctx.moveTo(sx0, sy0);
            ctx.lineTo(sx1, sy1);
            ctx.stroke();

            // 枯笔飞白丝缕（干笔留白毛丝）
            if (strokeU >= dryStart) {
              const dryAmt = clamp((strokeU - dryStart) / (1 - dryStart), 0, 1);
              for (let b = 0; b < bristles.length; b++) {
                const bh = hsh(seed + si * 61 + i * 23 + k * 13 + b * 37);
                if (bh < dryAmt * 0.44) continue;
                const off = bristles[b] * baseWidth * (0.86 - dryAmt * 0.26);
                ctx.strokeStyle = hexToRgba(color, (0.72 - dryAmt * 0.38) * (0.7 + bh * 0.3));
                ctx.lineWidth = Math.max(0.8, baseWidth * (0.16 - dryAmt * 0.06));
                ctx.beginPath();
                ctx.moveTo(sx0 + nx * off, sy0 + ny * off);
                ctx.lineTo(sx1 + nx * off, sy1 + ny * off);
                ctx.stroke();
                bristleStrokes += 1;
              }
            }
          }

          // 拐角顿笔墨点
          if (frac >= 0.99 && i < st.pts.length - 1) {
            ctx.fillStyle = hexToRgba(color, 0.78);
            ctx.beginPath();
            ctx.arc(x1, y1, Math.max(1.5, baseWidth * 0.34), 0, TAU);
            ctx.fill();
            dunbiDotCount += 1;
          }
        }

        // 收锋轻溅墨微滴
        if (localTarget >= st.len * 0.85 && opts.inkSplatters !== false) {
          const tail = st.pts[st.pts.length - 1];
          for (let d = 0; d < 4; d++) {
            const da = initAng + (hsh(seed + si * 31 + d * 19) - 0.5) * 1.4;
            const dd = baseWidth * (0.9 + hsh(seed + si * 47 + d * 23) * 1.7);
            const dr = 1.1 + hsh(seed + d * 59) * 2.2;
            ctx.fillStyle = hexToRgba(color, 0.62);
            ctx.beginPath();
            ctx.arc(tail[0] + Math.cos(da) * dd, tail[1] + Math.sin(da) * dd, dr, 0, TAU);
            ctx.fill();
            splatterCount += 1;
          }
        }
      }

      // 实时笔锋墨点（行笔中未收尾时）
      if (headPoint && p < 0.98 && opts.showTip !== false) {
        ctx.fillStyle = hexToRgba(color, 0.92);
        ctx.beginPath();
        ctx.arc(headPoint.x, headPoint.y, Math.max(2.6, baseWidth * 0.42), 0, TAU);
        ctx.fill();
      }
      ctx.restore();

      let sealInfo = {active: false, splatters: 0};
      if (sealText && headPoint) {
        const lastStroke = segMeta[segMeta.length - 1];
        const anchor = opts.sealPos || (lastStroke && lastStroke.pts.length
          ? {x: lastStroke.pts[lastStroke.pts.length - 1][0] + 44, y: lastStroke.pts[lastStroke.pts.length - 1][1] + 10}
          : {x: headPoint.x + 44, y: headPoint.y});
        sealInfo = drawSealWithSplatter(anchor.x, anchor.y, opts.sealSize ?? 52);
        splatterCount += sealInfo.splatters;
      }

      return {
        mode: 'path',
        progress: p,
        active: true,
        drawnLength,
        totalLength,
        headPoint,
        feibaiBristleCount: bristleStrokes,
        dunbiDotCount,
        sealActive: sealInfo.active,
        sealProgress,
        splatterCount,
      };
    }

    // 模式 B：文本毛笔飞白挥毫揭示（0 ctx.strokeText！）
    const str = String(textOrPath || '');
    const chars = Array.from(str);
    if (!chars.length) {
      return {mode: 'text', progress: p, active: false, feibaiBristleCount: 0, dunbiDotCount: 0, sealActive: false, sealProgress: 0, splatterCount: 0, headPoint: null};
    }

    const fontSize = Math.max(20, Number(opts.fontSize ?? 92));
    const fontStr = opts.font || disp(fontSize, 800);
    const x = Number(opts.x ?? W_DEFAULT * 0.5);
    const y = Number(opts.y ?? H_DEFAULT * 0.45);
    const align = opts.align || 'center';
    const letterSpacing = Number(opts.letterSpacing ?? 2);

    ctx.save();
    ctx.font = fontStr;
    const widths = chars.map((ch) => {
      const m = typeof ctx.measureText === 'function' ? ctx.measureText(ch) : null;
      return m && Number.isFinite(m.width) && m.width > 0 ? m.width : fontSize * 0.92;
    });
    const totalW = widths.reduce((a, b) => a + b, 0) + Math.max(0, chars.length - 1) * letterSpacing;
    const startX = align === 'left' ? x : (align === 'right' ? x - totalW : x - totalW * 0.5);

    // 1) 底层淡墨飞白笔势横扫托底（可选，强化宣纸挥毫节奏）
    let feibaiBristleCount = 0;
    let dunbiDotCount = 0;
    let splatterCount = 0;
    const sweepEnd = startX + totalW * outC(clamp(p * 1.12, 0, 1));
    if (opts.brushBed !== false) {
      const bedCol = opts.brushBedColor || hexToRgba(color, 0.085);
      const bristleLines = 6;
      ctx.lineCap = 'round';
      for (let b = 0; b < bristleLines; b++) {
        const by = y + (b - (bristleLines - 1) * 0.5) * (fontSize * 0.14) + (hsh(seed + b * 17) - 0.5) * 6;
        const bx0 = startX - fontSize * 0.22 + hsh(seed + b * 23) * 14;
        const bx1 = sweepEnd + fontSize * 0.18 * (0.4 + hsh(seed + b * 31) * 0.6);
        if (bx1 <= bx0 + 4) continue;
        ctx.strokeStyle = bedCol;
        ctx.lineWidth = Math.max(1.4, fontSize * (0.04 + hsh(seed + b * 41) * 0.055));
        ctx.beginPath();
        ctx.moveTo(bx0, by);
        ctx.lineTo(bx1, by - fontSize * 0.035);
        ctx.stroke();
        feibaiBristleCount += 1;
      }
    }

    // 2) 逐字按毛笔压笔节拍揭示（弹性落墨 + 干笔斜切裁切展开 + 顿笔墨点）
    let curX = startX;
    let activeCharIndex = 0;
    let headPoint = {x: startX, y};
    const charStep = 1 / Math.max(1, chars.length);

    for (let i = 0; i < chars.length; i++) {
      const cw = widths[i];
      const cx = curX + cw * 0.5;
      const cStart = i * charStep * 0.78;
      const cDur = Math.max(0.18, charStep * 1.15);
      const cp = clamp((p - cStart) / cDur, 0, 1);

      if (cp > 0.01) {
        activeCharIndex = i;
        headPoint = {x: curX + cw * outC(cp), y: y + (hsh(seed + i * 19) - 0.5) * fontSize * 0.12};
        const scalePop = cp < 0.75
          ? lerp(1.16, 0.98, outC(cp / 0.75))
          : lerp(0.98, 1.0, outC((cp - 0.75) / 0.25));

        ctx.save();
        // 斜向毛笔扫开裁剪窗，避免机械方块硬显
        ctx.beginPath();
        const clipW = cw * 1.38 * outC(cp);
        const clipX = curX - cw * 0.18;
        const slant = fontSize * 0.18;
        ctx.moveTo(clipX, y - fontSize * 0.72);
        ctx.lineTo(clipX + clipW + slant, y - fontSize * 0.72);
        ctx.lineTo(clipX + clipW, y + fontSize * 0.72);
        ctx.lineTo(clipX - slant, y + fontSize * 0.72);
        ctx.closePath();
        ctx.clip();

        ctx.translate(cx, y);
        ctx.scale(scalePop, scalePop);
        ctx.font = fontStr;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // 轻墨晕底影（非 strokeText！）
        if (opts.inkHalo !== false) {
          ctx.fillStyle = hexToRgba(color, 0.12 * cp);
          ctx.fillText(chars[i], 2.5, 3);
        }

        ctx.fillStyle = color;
        ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(cp * 1.6, 0, 1);
        ctx.fillText(chars[i], 0, 0);
        ctx.restore();

        // 字尾干笔飞白丝与顿笔墨点
        if (cp > 0.35 && cp < 0.98) {
          const dotX = curX + cw * clamp(cp, 0.2, 0.95);
          const dotY = y + (hsh(seed + i * 37) - 0.5) * fontSize * 0.42;
          ctx.fillStyle = hexToRgba(color, (1 - cp) * 0.65);
          ctx.beginPath();
          ctx.arc(dotX, dotY, Math.max(1.8, fontSize * 0.038), 0, TAU);
          ctx.fill();
          dunbiDotCount += 1;
        }
        if (cp > 0.55) {
          for (let f = 0; f < 2; f++) {
            const fx = curX + cw * (0.72 + f * 0.18);
            const fy = y - fontSize * 0.28 + hsh(seed + i * 53 + f * 17) * fontSize * 0.56;
            ctx.strokeStyle = hexToRgba(color, 0.24 * clamp((cp - 0.55) * 2.2, 0, 1));
            ctx.lineWidth = Math.max(1, fontSize * 0.018);
            ctx.beginPath();
            ctx.moveTo(fx, fy);
            ctx.lineTo(fx + fontSize * 0.14, fy - fontSize * 0.04);
            ctx.stroke();
            feibaiBristleCount += 1;
          }
        }
      }
      curX += cw + letterSpacing;
    }

    // 3) 尾端 3 帧朱砂盖印 + 溅墨
    let sealInfo = {active: false, splatters: 0};
    if (sealText) {
      const sSize = opts.sealSize ?? Math.max(42, Math.round(fontSize * 0.52));
      const sx = opts.sealX ?? (startX + totalW + sSize * 0.62);
      const sy = opts.sealY ?? (y + fontSize * 0.06);
      sealInfo = drawSealWithSplatter(sx, sy, sSize);
      splatterCount += sealInfo.splatters;
    }

    ctx.restore();
    return {
      mode: 'text',
      progress: p,
      active: true,
      text: str,
      charCount: chars.length,
      activeCharIndex,
      totalWidth: totalW,
      headPoint,
      feibaiBristleCount,
      dunbiDotCount,
      sealActive: sealInfo.active,
      sealProgress,
      splatterCount,
    };
  }

  /**
   * 2.0 原语 2：真实宣纸浓墨洇开 / 卷轴舒展有动机转场（drawInkWashBleedTransition）
   * - mode: 'ink-wash'（宣纸多核有机墨团洇染晕开，羽化湿墨水痕边缘揭示下境 onReveal）
   * - mode: 'scroll-unroll'（紫檀/泥金画轴由右向左或由左向右舒展开卷，轴影下揭示下境 onReveal）
   * 0 硬切，progress <= 0.005 或 >= 0.995 时自动静默。
   */
  function drawInkWashBleedTransition(ctx, w = W_DEFAULT, h = H_DEFAULT, progress = 0, opts = {}) {
    const p = clamp(Number(progress) || 0, 0, 1);
    const mode = opts.mode === 'scroll-unroll' ? 'scroll-unroll' : 'ink-wash';
    const seed = Number(opts.seed ?? 521);
    const onReveal = typeof opts.onReveal === 'function' ? opts.onReveal : null;

    if (p <= 0.005 || p >= 0.995) {
      return {
        mode,
        active: false,
        progress: p,
        eased: p >= 0.995 ? 1 : 0,
        revealedFraction: p >= 0.995 ? 1 : 0,
        bleedRadius: 0,
        rollerX: null,
      };
    }

    const eased = inOutC(p);
    const inkColor = opts.inkColor || PALETTE.inkDeep;
    const edgeColor = opts.edgeColor || PALETTE.inkCeladon;

    if (mode === 'scroll-unroll') {
      const dir = opts.direction === 'ltr' ? 1 : -1;
      const rollerX = dir > 0 ? lerp(-40, w + 40, eased) : lerp(w + 40, -40, eased);
      const revealX = dir > 0 ? 0 : Math.max(0, rollerX);
      const revealW = dir > 0 ? Math.max(0, rollerX) : Math.max(0, w - rollerX);

      // 1) 在舒展出的卷轴区域内绘制下一境
      ctx.save();
      ctx.beginPath();
      ctx.rect(revealX, 0, revealW, h);
      ctx.clip();
      if (onReveal) onReveal(ctx, {mode, progress: p, eased, rollerX});
      ctx.restore();

      // 2) 画轴阴影 + 绫边装裱 + 泥金紫檀卷轴木杆
      const rodW = Math.max(26, Number(opts.rollerWidth ?? 34));
      ctx.save();
      // 柔和投影落在旧画面侧
      const shStart = dir > 0 ? rollerX : rollerX - 72;
      ctx.fillStyle = safeLinearGradient(
        ctx,
        dir > 0 ? rollerX : rollerX - 72,
        0,
        dir > 0 ? rollerX + 72 : rollerX,
        0,
        dir > 0
          ? [[0, 'rgba(20, 19, 17, 0.34)'], [1, 'rgba(20, 19, 17, 0)']]
          : [[0, 'rgba(20, 19, 17, 0)'], [1, 'rgba(20, 19, 17, 0.34)']],
      );
      ctx.fillRect(shStart, 0, 72, h);

      // 绫边滚边（素锦米金）
      const brocadeX = dir > 0 ? rollerX - rodW * 0.5 - 16 : rollerX + rodW * 0.5;
      ctx.fillStyle = '#E5DAC2';
      ctx.fillRect(brocadeX, 0, 16, h);
      ctx.fillStyle = hexToRgba(PALETTE.vermilion, 0.72);
      ctx.fillRect(dir > 0 ? brocadeX : brocadeX + 13, 0, 3, h);

      // 紫檀木卷轴圆杆（明暗圆柱渐变）
      ctx.fillStyle = safeLinearGradient(ctx, rollerX - rodW * 0.5, 0, rollerX + rodW * 0.5, 0, [
        [0, '#2C211B'],
        [0.32, '#6A4D38'],
        [0.58, '#463225'],
        [1, '#1E1612'],
      ]);
      ctx.fillRect(rollerX - rodW * 0.5, 0, rodW, h);

      // 上下泥金轴头装饰
      ctx.fillStyle = PALETTE.goldMuted;
      ctx.fillRect(rollerX - rodW * 0.56, 8, rodW * 1.12, 22);
      ctx.fillRect(rollerX - rodW * 0.56, h - 30, rodW * 1.12, 22);
      ctx.restore();

      return {
        mode,
        active: true,
        progress: p,
        eased,
        revealedFraction: clamp(revealW / Math.max(1, w), 0, 1),
        bleedRadius: 0,
        rollerX,
      };
    }

    // ink-wash 宣纸浓墨多核洇开转场
    const cx = Number(opts.cx ?? w * 0.52);
    const cy = Number(opts.cy ?? h * 0.46);
    const maxR = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)) * 1.16;
    const bleedRadius = lerp(24, maxR, eased);
    const steps = 54;

    const buildInkBlob = (rx, ry, rScale, seedOff) => {
      const pts = [];
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * TAU;
        const n1 = Math.sin(a * 4 + seedOff * 0.37) * 0.095;
        const n2 = Math.cos(a * 7 - seedOff * 0.21) * 0.062;
        const n3 = (hsh(seedOff + i * 17) - 0.5) * 0.08;
        const rad = bleedRadius * rScale * (1 + (n1 + n2 + n3) * (1 - eased * 0.45));
        pts.push([rx + Math.cos(a) * rad * 1.18, ry + Math.sin(a) * rad * 0.92]);
      }
      return pts;
    };

    const traceBlob = (pts) => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const cur = pts[i];
        const nxt = pts[(i + 1) % pts.length];
        const mx = (cur[0] + nxt[0]) * 0.5;
        const my = (cur[1] + nxt[1]) * 0.5;
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.quadraticCurveTo(cur[0], cur[1], mx, my);
      }
      ctx.closePath();
    };

    const innerPts = buildInkBlob(cx, cy, 0.96, seed);
    const outerPts = buildInkBlob(cx, cy, 1.07, seed + 29);

    // 1) 在浓墨洇开的有机区域内揭示下境
    ctx.save();
    traceBlob(innerPts);
    ctx.clip();
    if (onReveal) onReveal(ctx, {mode, progress: p, eased, bleedRadius});
    ctx.restore();

    // 2) 宣纸湿墨洇边（外圈淡青墨水痕 + 内圈浓墨羽化带 + 飞散墨点，随收尾自然淡出）
    const edgeVis = Math.sin(p * Math.PI);
    if (edgeVis > 0.02) {
      ctx.save();
      traceBlob(outerPts);
      ctx.strokeStyle = hexToRgba(edgeColor, 0.30 * edgeVis);
      ctx.lineWidth = Math.max(12, 34 * edgeVis);
      ctx.stroke();

      traceBlob(innerPts);
      ctx.strokeStyle = hexToRgba(inkColor, 0.62 * edgeVis);
      ctx.lineWidth = Math.max(6, 20 * edgeVis);
      ctx.stroke();

      // 沿墨缘飞溅的宣纸洇墨小墨滴
      const dropN = 14;
      for (let i = 0; i < dropN; i++) {
        const pt = outerPts[Math.floor((i / dropN) * outerPts.length)];
        const dAng = Math.atan2(pt[1] - cy, pt[0] - cx);
        const dOff = (10 + hsh(seed + i * 41) * 32) * edgeVis;
        const dr = (3 + hsh(seed + i * 53) * 7) * edgeVis;
        ctx.fillStyle = hexToRgba(inkColor, 0.44 * edgeVis);
        ctx.beginPath();
        ctx.arc(pt[0] + Math.cos(dAng) * dOff, pt[1] + Math.sin(dAng) * dOff, dr, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    return {
      mode,
      active: true,
      progress: p,
      eased,
      revealedFraction: clamp((bleedRadius * bleedRadius) / Math.max(1, maxR * maxR * 0.72), 0, 1),
      bleedRadius,
      rollerX: null,
    };
  }

  /**
   * 2.0 原语 3：宣纸水墨长卷连续世界（drawScrollInkWorld）
   * 随 camX 无限/长卷横向平滑平移的多层视差水墨山水：
   *  - 温润宣纸底材与细腻宣纸纤维平移（视差 0.18）
   *  - 远山淡墨与青灰石色层叠山峦 + 流动云烟留白带（视差 0.14 / 0.28 / 0.44）
   *  - 近水大片东方留白与水波细墨涟漪（视差 0.56）
   *  - 朱砂点睛印记/亭台灯点与微风松竹剪影（视差 0.72）
   *  - 顶/底古典宣纸装裱细双墨线与绫边
   */
  function drawScrollInkWorld(ctx, w = W_DEFAULT, h = H_DEFAULT, camX = 0, t = 0, opts = {}) {
    const cam = Number(camX) || 0;
    const time = Number(t) || 0;
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const seed = Number(opts.seed ?? 618);
    const subTop = Number(opts.subTop ?? h);
    const worldSpan = Math.max(w, Number(opts.worldSpan ?? w * 4));

    ctx.save();

    // 1) 宣纸底材（基础底色 + 细腻暖光）
    drawRicePaper(ctx, {
      width: w,
      height: h,
      theme,
      seed,
      fiberCount: opts.fiberCount ?? 150,
      speckCount: opts.speckCount ?? 100,
    });

    // 2) 长卷三层远山淡墨（随 camX 真实连续视差平移，任意 camX 确定性无缝延续）
    const mountainLayers = theme === 'dark'
      ? [
        {parallax: 0.14, yBase: subTop * 0.62, amp: subTop * 0.24, col: '#3B454D', alpha: 0.42, freq: 0.00145, phase: 0.4},
        {parallax: 0.28, yBase: subTop * 0.70, amp: subTop * 0.19, col: '#2B333A', alpha: 0.58, freq: 0.00215, phase: 2.2},
        {parallax: 0.44, yBase: subTop * 0.79, amp: subTop * 0.13, col: '#1C2227', alpha: 0.72, freq: 0.00295, phase: 4.1},
      ]
      : [
        {parallax: 0.14, yBase: subTop * 0.63, amp: subTop * 0.23, col: '#A8B0AC', alpha: 0.22, freq: 0.00145, phase: 0.4},
        {parallax: 0.28, yBase: subTop * 0.71, amp: subTop * 0.17, col: '#84918D', alpha: 0.20, freq: 0.00215, phase: 2.2},
        {parallax: 0.44, yBase: subTop * 0.79, amp: subTop * 0.12, col: '#697470', alpha: 0.16, freq: 0.00295, phase: 4.1},
      ];

    const stepPx = 32;
    const parallaxOffsets = [];
    for (let li = 0; li < mountainLayers.length; li++) {
      const ly = mountainLayers[li];
      const offX = cam * ly.parallax;
      parallaxOffsets.push(Math.round(offX * 100) / 100);
      const pts = [];
      for (let sx = -stepPx; sx <= w + stepPx; sx += stepPx) {
        const wx = sx + offX;
        const ridge = Math.sin(wx * ly.freq + ly.phase) * 0.50
          + Math.sin(wx * ly.freq * 2.18 + ly.phase * 1.7 + li) * 0.28
          + Math.cos(wx * ly.freq * 3.9 + seed * 0.01 + li * 2.1) * 0.14;
        const peak = Math.max(0.04, 0.54 + ridge) * ly.amp;
        pts.push([sx, ly.yBase - peak]);
      }

      const fadeBot = Math.min(subTop, ly.yBase + ly.amp * 0.85);
      ctx.beginPath();
      ctx.moveTo(-stepPx, fadeBot);
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.lineTo(pts[i][0], pts[i][1]);
        else {
          const prev = pts[i - 1];
          ctx.quadraticCurveTo(prev[0], prev[1], (prev[0] + pts[i][0]) * 0.5, (prev[1] + pts[i][1]) * 0.5);
        }
      }
      ctx.lineTo(w + stepPx, fadeBot);
      ctx.closePath();

      const topY = Math.min(...pts.map((p) => p[1]));
      ctx.fillStyle = safeLinearGradient(ctx, 0, topY, 0, fadeBot, [
        [0, hexToRgba(ly.col, ly.alpha)],
        [0.65, hexToRgba(ly.col, ly.alpha * 0.42)],
        [1, hexToRgba(theme === 'dark' ? '#1E2226' : PALETTE.paper, 0)],
      ]);
      ctx.fill();

      // 山脊极淡皴笔墨线
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
        else ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.strokeStyle = theme === 'dark' ? 'rgba(218, 212, 198, 0.08)' : 'rgba(62, 66, 63, 0.09)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // 层间轻岚云雾留白带（随 time 与 camX 缓慢漂移）
      const mistSpan = w + 640;
      for (let m = 0; m < 3; m++) {
        const rawX = ((hsh(seed + li * 37 + m * 19) * mistSpan - offX * 0.55 + time * (7 + li * 4)) % mistSpan + mistSpan) % mistSpan - 320;
        const my = ly.yBase - ly.amp * 0.18 + Math.sin(time * 0.6 + m + li) * 6;
        const rx = w * (0.17 + hsh(seed + m * 23 + li) * 0.11);
        const ry = 24 + m * 8;
        ctx.save();
        ctx.translate(rawX, my);
        ctx.scale(1, ry / rx);
        ctx.fillStyle = safeRadialGradient(ctx, 0, 0, rx * 0.08, 0, 0, rx, [
          [0, hexToRgba(theme === 'dark' ? '#DCE0DC' : '#FAF7F0', theme === 'dark' ? 0.045 : 0.56)],
          [1, hexToRgba(theme === 'dark' ? '#DCE0DC' : '#FAF7F0', 0)],
        ]);
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }

    // 3) 近水大片留白 + 细墨水波涟漪（视差 0.56）
    const waterOff = cam * 0.56;
    const waterY = subTop * 0.84;
    ctx.strokeStyle = theme === 'dark' ? 'rgba(220, 216, 206, 0.09)' : 'rgba(91, 87, 80, 0.13)';
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';
    const rippleSpacing = 340;
    const firstRip = Math.floor((waterOff - 200) / rippleSpacing);
    const lastRip = Math.ceil((waterOff + w + 200) / rippleSpacing);
    for (let idx = firstRip; idx <= lastRip; idx++) {
      const rx = idx * rippleSpacing - waterOff + (hsh(seed + idx * 13) - 0.5) * 90;
      const ry = waterY + (hsh(seed + idx * 29) - 0.35) * (subTop * 0.11) + Math.sin(time * 1.4 + idx) * 2.5;
      const rw = 58 + hsh(seed + idx * 43) * 86;
      ctx.beginPath();
      ctx.moveTo(rx - rw * 0.5, ry);
      ctx.quadraticCurveTo(rx, ry + Math.sin(time * 2 + idx) * 3, rx + rw * 0.5, ry);
      ctx.stroke();
    }

    // 4) 朱砂点睛（远景朱砂红日/亭台红灯微点 + 竖排长卷分隔细墨印记，视差 0.72）
    const accentOff = cam * 0.72;
    const markerStep = 960;
    const firstM = Math.floor((accentOff - 300) / markerStep);
    const lastM = Math.ceil((accentOff + w + 300) / markerStep);
    for (let mi = firstM; mi <= lastM; mi++) {
      const mx = mi * markerStep - accentOff + 420;
      const my = subTop * (0.20 + hsh(seed + mi * 71) * 0.10);
      // 极淡朱砂远日 / 闲章红点，绝不抢正文
      if (opts.vermilionAccents !== false) {
        ctx.fillStyle = hexToRgba(PALETTE.vermilion, theme === 'dark' ? 0.34 : 0.18);
        ctx.beginPath();
        ctx.arc(mx, my, 18 + (Math.abs(mi) % 2) * 8, 0, TAU);
        ctx.fill();
      }
      // 轻墨长卷折痕竖线
      ctx.strokeStyle = theme === 'dark' ? 'rgba(232, 224, 206, 0.06)' : 'rgba(130, 120, 102, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mi * markerStep - accentOff, 24);
      ctx.lineTo(mi * markerStep - accentOff, subTop - 24);
      ctx.stroke();
    }

    // 5) 顶/底长卷古籍装裱细双墨线 + 细朱砂角标
    if (opts.scrollTrim !== false) {
      ctx.strokeStyle = theme === 'dark' ? 'rgba(232, 224, 206, 0.18)' : 'rgba(31, 30, 28, 0.16)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(28, 22);
      ctx.lineTo(w - 28, 22);
      ctx.moveTo(28, 28);
      ctx.lineTo(w - 28, 28);
      ctx.stroke();
    }

    // 6) 轻岚墨尘微动
    if (opts.motes !== false) {
      drawInkMotes(ctx, {width: w, height: subTop, t: time, theme, count: opts.moteCount ?? 18, seed: seed + 91});
    }

    ctx.restore();
    return {
      width: w,
      height: h,
      camX: cam,
      t: time,
      theme,
      worldSpan,
      layerCount: mountainLayers.length,
      parallaxOffsets,
    };
  }

  /* ---------------- 16. 高阶舞台封装（createStage） ---------------- */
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
      W,
      H,
      subTop,
      resetCtx: () => resetCtx(ctx),
      renderRicePaper: (pOpts = {}, targetCtx = ctx) => drawRicePaper(targetCtx, {width: W, height: H, ...pOpts}),
      drawInkMountains: (mOpts = {}, targetCtx = ctx) => drawInkMountains(targetCtx, {width: W, height: H, ...mOpts}),
      drawPineBranch: (pOpts = {}, targetCtx = ctx) => drawPineBranch(targetCtx, {width: W, height: H, ...pOpts}),
      drawInkBamboo: (bOpts = {}, targetCtx = ctx) => drawInkBamboo(targetCtx, {width: W, height: H, ...bOpts}),
      drawInkRockPedestal: (cx, baseY, rOpts = {}, targetCtx = ctx) => drawInkRockPedestal(targetCtx, cx, baseY, rOpts),
      drawInkEnso: (cx, cy, r, eOpts = {}, targetCtx = ctx) => drawInkEnso(targetCtx, cx, cy, r, eOpts),
      drawInkBrushDivider: (x, y, len, dOpts = {}, targetCtx = ctx) => drawInkBrushDivider(targetCtx, x, y, len, dOpts),
      drawInkArrow: (x1, y1, x2, y2, aOpts = {}, targetCtx = ctx) => drawInkArrow(targetCtx, x1, y1, x2, y2, aOpts),
      drawVermilionSeal: (cx, cy, text, sOpts = {}, targetCtx = ctx) => drawVermilionSeal(targetCtx, cx, cy, text, sOpts),
      drawVerticalTag: (x, y, text, vOpts = {}, targetCtx = ctx) => drawVerticalTag(targetCtx, x, y, text, vOpts),
      drawEditorialCard: (rect, cOpts = {}, targetCtx = ctx) => drawEditorialCard(targetCtx, rect, cOpts),
      drawInkScrollFrame: (rect, fOpts = {}, targetCtx = ctx) => drawInkScrollFrame(targetCtx, rect, fOpts),
      drawInkMotes: (mOpts = {}, targetCtx = ctx) => drawInkMotes(targetCtx, {width: W, height: H, ...mOpts}),
      drawInkRipple: (cx, cy, rOpts = {}, targetCtx = ctx) => drawInkRipple(targetCtx, cx, cy, rOpts),
      drawInkNoteSlip: (rect, nOpts = {}, targetCtx = ctx) => drawInkNoteSlip(targetCtx, rect, nOpts),
      drawInkInboxTray: (rect, iOpts = {}, targetCtx = ctx) => drawInkInboxTray(targetCtx, rect, iOpts),
      drawInkFoldingScreen: (rect, sOpts = {}, targetCtx = ctx) => drawInkFoldingScreen(targetCtx, rect, sOpts),
      drawInkSoundwave: (rect, wOpts = {}, targetCtx = ctx) => drawInkSoundwave(targetCtx, rect, wOpts),
      drawInkSealAlbum: (rect, items, aOpts = {}, targetCtx = ctx) => drawInkSealAlbum(targetCtx, rect, items, aOpts),
      drawInkProgressRuler: (rect, pOpts = {}, targetCtx = ctx) => drawInkProgressRuler(targetCtx, rect, pOpts),
      drawInkCompareBars: (rect, bars, bOpts = {}, targetCtx = ctx) => drawInkCompareBars(targetCtx, rect, bars, bOpts),
      drawFeibaiCalligraphyReveal: (textOrPath, progress, fOpts = {}, targetCtx = ctx) =>
        drawFeibaiCalligraphyReveal(targetCtx, textOrPath, progress, fOpts),
      drawInkWashBleedTransition: (progress, bOpts = {}, targetCtx = ctx) =>
        drawInkWashBleedTransition(targetCtx, bOpts.width ?? W, bOpts.height ?? subTop, progress, bOpts),
      drawScrollInkWorld: (camX, t, sOpts = {}, targetCtx = ctx) =>
        drawScrollInkWorld(targetCtx, sOpts.width ?? W, sOpts.height ?? H, camX, t, {subTop, ...sOpts}),
      yazai: (img, poseCfg, x, y, yOpts = {}, targetCtx = ctx) => drawYazaiSprite(targetCtx, img, poseCfg, x, y, yOpts),
      character: (img, poseCfg, x, y, yOpts = {}, targetCtx = ctx) => drawYazaiSprite(targetCtx, img, poseCfg, x, y, yOpts),
      renderTransitions: (t, cuts, tOpts = {}, targetCtx = ctx) =>
        renderTransitions(targetCtx, t, cuts, {width: W, height: H, subTop, ...tOpts}),
      drawInkCaption: (textOrT, tlOrOpts, cOpts, targetCtx = ctx) => {
        if (typeof textOrT === 'string') {
          return drawInkCaption(targetCtx, textOrT, {width: W, height: H, subTop, ...(tlOrOpts || {})});
        }
        return drawInkCaption(targetCtx, textOrT, tlOrOpts, {width: W, height: H, subTop, ...(cOpts || {})});
      },
      renderSubtitle: (t, tl, sOpts = {}, targetCtx = ctx) =>
        drawInkCaption(targetCtx, t, tl, {width: W, height: H, subTop, ratio: preset.id, ...sOpts}),
    };
  }

  
  const INK_SPACES = Object.freeze({
    'mist-clutter': '#ECEEEB',
    'bone-filter': '#F7F2E6',
    'celadon-scroll': '#EBF0EC',
    'ivory-desk': '#F8F4EA',
  });
  const SPACE_INK = '#242421';
  const spaceProgress = (value, start, end) => prog(value, start, end - start);
  const CINNABAR = '#C94232';

  function inkPathPoint(curve, u) {
    const v = 1 - u;
    return [0, 1].map(axis => v ** 3 * curve[0][axis] + 3 * v * v * u * curve[1][axis]
      + 3 * v * u * u * curve[2][axis] + u ** 3 * curve[3][axis]);
  }

  function inkPathNormal(curve, u) {
    const before = inkPathPoint(curve, Math.max(0, u - 0.002));
    const after = inkPathPoint(curve, Math.min(1, u + 0.002));
    const dx = after[0] - before[0];
    const dy = after[1] - before[1];
    const length = Math.hypot(dx, dy) || 1;
    return [-dy / length, dx / length];
  }

  function inkLinearPath(x, y, endX, endY) {
    return [[x, y], [lerp(x, endX, 0.33), lerp(y, endY, 0.33)],
      [lerp(x, endX, 0.67), lerp(y, endY, 0.67)], [endX, endY]];
  }

  function inkRibbon(ctx, curve, progress, opts = {}) {
    const end = clamp(progress, 0, 1);
    if (end <= 0) return;
    const {width = 20, color = SPACE_INK, alpha = 1, seed = 1, dry = 0.7, t = 0, taper = 0.8, softStart = 1} = opts;
    const count = Math.max(2, Math.ceil(end * 42));
    const samples = Array.from({length: count + 1}, (_, index) => {
      const u = index / count * end;
      const point = inkPathPoint(curve, u);
      const normal = inkPathNormal(curve, u);
      const pressure = (0.36 + 0.64 * Math.sin(Math.PI * (0.14 + 0.83 * u)))
        * (1 - taper * (u / end) ** 7) * (1 + 0.1 * Math.sin(u * 38 + seed)) * lerp(1 - softStart, 1, outC(Math.min(1, u * 9)));
      return {u, point, normal, half: width * pressure / 2};
    });
    const edge = ({point, normal, half, u}, side, spread) => {
      const rag = 0.91 + 0.12 * hsh(seed + Math.round(u * 200) * 31 + side * 33);
      return point.map((coord, axis) => coord + normal[axis] * half * side * spread * rag);
    };
    for (const [spread, density] of [[1.58, 0.13], [1.19, 0.29], [0.88, 0.95]]) {
      ctx.beginPath();
      ctx.moveTo(...edge(samples[0], -1, spread));
      for (const sample of samples) ctx.lineTo(...edge(sample, -1, spread));
      for (let index = samples.length - 1; index >= 0; index--) ctx.lineTo(...edge(samples[index], 1, spread));
      ctx.closePath();
      ctx.fillStyle = hexToRgba(color, alpha * density);
      ctx.fill();
    }
    for (let strand = 0; strand < 29; strand++) {
      const offset = hsh(seed + strand * 13) * 2.6 - 1.3;
      const start = hsh(seed + strand * 71) * 0.52;
      const stop = start + 0.14 + hsh(seed + strand * 109) * 0.67;
      if (end <= start) continue;
      ctx.beginPath();
      let begun = false;
      for (const {u, point, normal, half} of samples) {
        if (u < start || u > stop) continue;
        const distance = half * (offset + 0.05 * Math.sin(u * 33 + strand + t * 1.6));
        const x = point[0] + normal[0] * distance;
        const y = point[1] + normal[1] * distance;
        if (!begun) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        begun = true;
      }
      ctx.lineWidth = Math.max(0.4, width * (0.008 + 0.04 * hsh(seed + strand * 33)));
      ctx.strokeStyle = strand % 3 !== 0
        ? hexToRgba(opts.paper || '#F7F2E6', alpha * dry * (0.45 + hsh(seed + strand) * 0.53))
        : hexToRgba(color, alpha * 0.43);
      ctx.stroke();
    }
  }

  function drawInkSpaceBackdrop(ctx, w, h, preset, t = 0, opts = {}) {
    if (!Object.hasOwn(INK_SPACES, preset)) throw new RangeError(`Unknown ink space: ${preset}`);
    const paper = INK_SPACES[preset];
    const seed = opts.seed ?? 431;
    const texture = clamp(opts.texture ?? 1, 0, 1);
    ctx.save();
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, w, h);
    if (preset === 'mist-clutter') {
      drawInkMountains(ctx, {width: w, height: h, seed, t, baseY: h * 0.63, amplitude: h * 0.28, alpha: 1.38,
        layers: [
          {yOff: -h * 0.07, amp: h * 0.14, colTop: '#858E88', colBot: paper, alpha: 0.36, freq: 1, phase: 0.3, drift: 7},
          {yOff: h * 0.08, amp: h * 0.19, colTop: '#67716B', colBot: paper, alpha: 0.38, freq: 1.65, phase: 2.3, drift: 10},
          {yOff: h * 0.23, amp: h * 0.12, colTop: '#52605B', colBot: paper, alpha: 0.22, freq: 2.1, phase: 4.1, drift: 17},
        ]});
    } else if (preset === 'celadon-scroll') {
      ctx.fillStyle = safeLinearGradient(ctx, 0, 0, w, h, [[0, '#DDE7E1'], [0.34, paper], [0.83, '#EEF2EB'], [1, '#DCE6DB']]);
      ctx.fillRect(0, 0, w, h);
      for (let wave = 0; wave < 19; wave++) {
        const x = hsh(seed + wave * 19) * w;
        const y = hsh(seed + wave * 11) * h + Math.sin(t * 0.8 + wave) * h * 0.007;
        const reach = w * (0.045 + hsh(seed + wave) * 0.09);
        ctx.beginPath();
        ctx.moveTo(x - reach, y);
        ctx.bezierCurveTo(x - reach / 2, y - 14, x + reach / 2, y + 14, x + reach, y);
        ctx.strokeStyle = hexToRgba('#617E73', texture * (0.043 + hsh(seed + wave * 41) * 0.044));
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
    } else {
      const desk = preset === 'ivory-desk';
      const x = w * (desk ? 0.67 : 0.48);
      const y = h * (desk ? 0.17 : 0.45);
      ctx.fillStyle = safeRadialGradient(ctx, x, y, 0, x, y, w * 0.77,
        [[0, desk ? '#FFFCF2' : '#FCF8ED'], [0.53, paper], [1, desk ? '#E9DFC9' : '#EDE3CF']]);
      ctx.fillRect(0, 0, w, h);
      if (desk) {
        ctx.fillStyle = safeLinearGradient(ctx, w * 0.11, h, w * 0.46, h * 0.22,
          [[0, '#9C805326'], [0.44, '#9C805309'], [1, '#9C805300']]);
        ctx.fillRect(0, 0, w, h);
      }
    }
    const rng = mulberry32(seed);
    for (let index = 0; index < 480; index++) {
      const x = rng() * w;
      const y = rng() * h;
      const size = 1 + rng() * 5;
      ctx.strokeStyle = hexToRgba(index % 3 ? '#625944' : '#FFFFFF', (0.025 + rng() * 0.12) * texture);
      ctx.lineWidth = 0.42 + rng() * 0.72;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + size * 0.5, y - 1.3, x + size, y + (index % 5 - 2));
      ctx.stroke();
    }
    ctx.restore();
    return {preset, paper};
  }

  function drawInkWashClot(ctx, x, y, radius, t = 0, opts = {}) {
    const {seed = 10, color = '#363834', alpha = 1, label = '', labelColor = '#F7F5EA', spread = 0} = opts;
    if (radius <= 0 || alpha <= 0) return;
    ctx.save();
    ctx.translate(x, y);
    for (let lobe = 0; lobe < 18; lobe++) {
      const angle = hsh(seed + lobe * 97) * TAU;
      const distance = radius * (hsh(seed + lobe * 11) * (0.66 + spread) + Math.sin(t * 1.45 + lobe) * 0.035);
      const lobeX = Math.cos(angle) * distance;
      const lobeY = Math.sin(angle) * distance;
      const size = radius * (0.32 + hsh(seed + lobe * 19) * 0.57);
      const density = alpha * (0.11 + hsh(seed + lobe * 23) * 0.16);
      ctx.fillStyle = safeRadialGradient(ctx, lobeX, lobeY, size * 0.11, lobeX, lobeY, size,
        [[0, hexToRgba(color, density)], [0.63, hexToRgba(color, density * 0.84)], [1, hexToRgba(color, 0)]]);
      ctx.beginPath();
      ctx.moveTo(lobeX + size, lobeY);
      for (let point = 1; point < 29; point++) {
        const angle = point / 29 * TAU;
        const edge = size * (0.88 + hsh(seed + lobe * 13 + point * 7) * 0.16);
        ctx.lineTo(lobeX + Math.cos(angle) * edge, lobeY + Math.sin(angle) * edge);
      }
      ctx.closePath();
      ctx.fill();
    }
    if (label) spaceLabel(ctx, label, 0, 0, radius * 0.67, labelColor, alpha);
    ctx.restore();
  }

  function spaceLabel(ctx, text, x, y, size, color = SPACE_INK, alpha = 1) {
    if (!text || alpha <= 0) return;
    ctx.save();
    ctx.font = `700 ${Math.round(size)}px ${FONTS.display}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = hexToRgba(color, alpha);
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function inkCheckMark(ctx, x, y, size, progress, opts = {}) {
    inkRibbon(ctx, [[x - size * 0.45, y], [x - size * 0.24, y + size * 0.03],
      [x - size * 0.28, y + size * 0.52], [x, y + size * 0.3]], Math.min(1, progress * 2.4), opts);
    inkRibbon(ctx, inkLinearPath(x - size * 0.04, y + size * 0.34, x + size * 0.64, y - size * 0.53), spaceProgress(progress, 0.34, 1), opts);
  }

  function drawInkFilterGate(ctx, rect, leftItems = [], rightFocus = {}, progress = 0, t = 0, opts = {}) {
    const {x, y, w, h} = rect;
    const p = clamp(progress, 0, 1);
    const seed = opts.seed ?? 142;
    const unit = Math.min(w, h);
    const gateX = x + w * (opts.gateX ?? 0.52);
    const focusX = x + w * (rightFocus.x ?? 0.79);
    const focusY = y + h * (rightFocus.y ?? 0.42);
    const radius = unit * (rightFocus.r ?? 0.15);
    const sweep = [[x + w * 0.04, y + h * 0.53], [x + w * 0.23, y + h * 0.92],
      [gateX - w * 0.04, y + h * 0.60], [focusX - radius * 0.88, focusY + radius * 0.17]];
    const sweepP = outC(spaceProgress(p, 0.09, 0.75));
    const ringP = outC(spaceProgress(p, 0.56, 0.96));
    const aftermath = spaceProgress(p, 0.62, 1);
    ctx.save();
    for (const [index, item] of leftItems.entries()) {
      const col = index % 3;
      const row = Math.floor(index / 3);
      const nx = x + w * (item.x ?? (0.115 + col * 0.13));
      const ny = y + h * (item.y ?? (0.36 + row * 0.27));
      const nr = unit * (item.r ?? 0.088);
      const cross = spaceProgress(p, 0.12 + index * 0.045, 0.40 + index * 0.049);
      const washed = spaceProgress(p, 0.40 + index * 0.041, 0.82 + index * 0.032);
      const breath = Math.sin(t * 2.2 + index) * nr * 0.16;
      drawInkWashClot(ctx, nx - washed * nr * 0.92, ny + breath + washed * nr * 0.42, nr * (1 + 0.31 * washed), t,
        {seed: item.seed ?? seed + index * 41, alpha: (item.alpha ?? 0.55) * (1 - 0.84 * washed), color: '#575A55', spread: washed * 0.48, label: item.label});
      const crossOpts = {width: nr * 0.26, alpha: 0.67 - washed * 0.44, seed: seed + index, dry: 0.85};
      inkRibbon(ctx, inkLinearPath(nx - nr * 0.78, ny - nr * 0.91, nx + nr * 0.93, ny + nr * 0.88), cross, crossOpts);
      inkRibbon(ctx, inkLinearPath(nx + nr * 0.84, ny - nr * 0.72, nx - nr * 0.93, ny + nr * 0.95), spaceProgress(cross, 0.26, 1), crossOpts);
    }
    spaceLabel(ctx, opts.leftLabel, x + w * (opts.leftLabelX ?? 0.22), y + h * 0.105, unit * 0.095);
    const gateP = outC(spaceProgress(p, 0, 0.37));
    inkRibbon(ctx, [[gateX, y + h * 0.02], [gateX - unit * 0.018, y + h * 0.24],
      [gateX + unit * 0.008, y + h * 0.73], [gateX - unit * 0.008, y + h * 0.99]], gateP,
    {width: unit * 0.021, color: CINNABAR, seed: seed + 80, dry: 0.49});
    const under = [[x + w * 0.075, y + h * 0.29], [gateX - w * 0.03, y + h * 0.27],
      [gateX - w * 0.02, y + h * 0.79], [gateX + w * 0.21, y + h * 0.92]];
    inkRibbon(ctx, under, sweepP, {width: unit * 0.087, seed: seed + 5, dry: 0.89, t, alpha: 0.41 * (1 - aftermath * 0.66)});
    inkRibbon(ctx, sweep, sweepP, {width: unit * 0.19, seed, t, dry: 0.97, alpha: 1 - aftermath * 0.34});
    if (sweepP > 0.42) {
      const tip = inkPathPoint(sweep, sweepP);
      const [normalX, normalY] = inkPathNormal(sweep, sweepP);
      const size = unit * 0.089 * outC(spaceProgress(sweepP, 0.42, 0.68));
      ctx.beginPath();
      ctx.moveTo(tip[0] - normalY * size * 0.58, tip[1] + normalX * size * 0.58);
      for (const side of [-1, 0, 1]) ctx.lineTo(tip[0] + normalY * size * (side ? 0.88 : 0.58) + normalX * size * side,
        tip[1] - normalX * size * (side ? 0.88 : 0.58) + normalY * size * side);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(SPACE_INK, 0.9 - aftermath * 0.25);
      ctx.fill();
    }
    if (ringP > 0) {
      drawInkEnso(ctx, focusX, focusY, radius, {progress: ringP, thickness: radius * 0.25, seed: seed + 12, color: SPACE_INK});
      spaceLabel(ctx, rightFocus.label, x + w * (rightFocus.labelX ?? 0.765), y + h * 0.105, unit * 0.095, SPACE_INK, ringP);
      if (rightFocus.mark) inkCheckMark(ctx, x + w * (rightFocus.markX ?? 0.96), y + h * 0.10, unit * 0.047, ringP,
        {width: unit * 0.011, color: '#41694F', seed: seed + 40});
      for (let pulse = 0; pulse < 3; pulse++) {
        const age = (t * 0.77 + pulse / 3) % 1;
        ctx.globalAlpha = ringP * 0.54;
        drawInkRipple(ctx, focusX, focusY, {progress: age, maxR: radius * 2.6, color: '#696D57', rings: 1, seed: seed + pulse});
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    return {gateX, gateProgress: gateP, sweepProgress: sweepP, focus: {x: focusX, y: focusY, radius, progress: ringP}};
  }

  function drawInkDualRiverTopology(ctx, rect, topBranch = {}, bottomBranch = {}, progress = 0, t = 0, opts = {}) {
    const {x, y, w, h} = rect;
    const p = clamp(progress, 0, 1);
    const seed = opts.seed ?? 270;
    const unit = Math.min(w, h);
    const point = (u, v) => [x + w * u, y + h * v];
    const line = (...points) => points.map(([u, v]) => point(u, v));
    const paper = INK_SPACES['celadon-scroll'];
    const fork = [0.28, 0.42];
    const focus = [bottomBranch.x ?? 0.87, bottomBranch.y ?? 0.74];
    const source = line([0, 0.45], [0.12, 0.36], [0.15, 0.51], [0.34, 0.42]);
    const upper = line(fork, [0.38, 0.39], [0.37, 0.19], [0.58, 0.24]);
    const lower = line([0.22, 0.42], [0.47, 0.38], [0.43, 0.86], focus);
    const join = inkPathPoint(lower, 0.75);
    const feeder = [point(0.14, 1.02), point(0.31, 0.84), point(0.44, 0.68), join];
    const head = inOutC(spaceProgress(p, 0, 0.34));
    const branches = inOutC(spaceProgress(p, 0.15, 0.82));
    const tail = spaceProgress(p, 0.14, 0.92);
    const ring = outC(spaceProgress(p, 0.77, 1));
    const dark = bottomBranch.color || '#222724';
    const pale = topBranch.color || '#58645D';
    const currents = (curve, growth, width, motion, color) => {
      for (let index = 0; index < 7; index++) {
        const phase = (t * (0.61 + index % 3 * 0.22) + index * 0.147) % 1;
        if (phase > growth || phase <= 0) continue;
        const length = Math.min(growth - phase, 0.16 + hsh(seed + index * 73) * 0.20);
        const opacity = Math.sin(Math.PI * phase) * Math.min(1, length * 8);
        const offset = (hsh(seed + index * 19 + motion) - 0.5) * width * 1.8;
        const slice = Array.from({length: 4}, (_, sample) => {
          const u = phase + length * sample / 3;
          const mid = inkPathPoint(curve, u);
          const normal = inkPathNormal(curve, u);
          const swing = offset + width * Math.sin(u * 9.8 + t * 3.1 + index) * 0.41;
          return mid.map((value, axis) => value + normal[axis] * swing);
        });
        inkRibbon(ctx, slice, 1, {width: width * (0.13 + index % 3 * 0.13), color: index % 3 ? color : '#F1F4E9',
          alpha: opacity * (index % 3 ? 0.69 : 0.82), seed: seed + motion + index, paper, dry: 0.71, t});
      }
    };
    ctx.save();
    inkRibbon(ctx, source, head, {width: unit * 0.091, color: '#607870', paper, alpha: 0.79, dry: 0.78, seed, t});
    currents(source, head, unit * 0.09, 35, '#56766C');
    inkRibbon(ctx, upper, branches, {width: unit * 0.05, color: pale, paper, alpha: 0.62, taper: 0.26, seed: seed + 11, t});
    const count = Math.min(10, Math.max(1, Math.round(topBranch.count ?? 7)));
    for (let index = 0; index < count; index++) {
      const fraction = 0.32 + (index / Math.max(1, count - 1)) * 0.63;
      const start = inkPathPoint(upper, fraction);
      const endX = x + w * (0.51 + 0.034 * index + hsh(seed + index) * 0.055);
      const endY = y + h * (0.04 + index / Math.max(1, count - 1) * 0.43);
      const twig = [start, [start[0] + w * 0.082, start[1]], [endX - w * 0.044, endY + h * 0.018], [endX, endY]];
      const growth = outC(spaceProgress(p, 0.28 + index * 0.047, 0.70 + index * 0.046));
      const breathe = 0.89 + 0.105 * Math.cos(t * 1.9 + index * 1.2);
      inkRibbon(ctx, twig, growth, {width: unit * (0.014 + (index % 3) * 0.004), paper, color: pale,
        alpha: (0.49 - index * 0.022) * breathe, seed: seed + index * 19, t});
      if (index < count - 1) {
        const split = inkPathPoint(twig, 0.57);
        inkRibbon(ctx, [split, [split[0] + w * 0.027, split[1]], [endX, endY - h * 0.032],
          [endX + w * 0.045, endY - h * (0.054 - index * 0.003)]], spaceProgress(growth, 0.28, 1),
        {width: unit * 0.009, paper, color: pale, alpha: 0.38 * breathe, seed: seed + index * 19 + 7, t});
      }
    }
    for (const [index, route] of [feeder, lower].entries()) {
      const growth = index ? tail : inOutC(spaceProgress(p, 0.29, 0.82));
      const width = unit * (index ? 0.145 : 0.112);
      inkRibbon(ctx, route, growth, {width: width * 1.78, color: '#78988C', paper, alpha: 0.40, seed: seed + 51 + index, t});
      inkRibbon(ctx, route, growth, {width, color: dark, paper, alpha: 0.94, dry: 0.84, taper: 0.95, seed: seed + 74 + index, t});
      currents(route, growth, width * 1.28, 61 + index * 21, '#44665B');
    }
    currents(upper, branches, unit * 0.064, 19, '#60776C');
    spaceLabel(ctx, topBranch.label, ...point(topBranch.labelX ?? 0.72, topBranch.labelY ?? 0.18), unit * 0.078, SPACE_INK, outC(spaceProgress(p, 0.24, 0.58)));
    spaceLabel(ctx, bottomBranch.label, ...point(bottomBranch.labelX ?? 0.81, bottomBranch.labelY ?? 0.53), unit * 0.078, SPACE_INK, outC(spaceProgress(p, 0.45, 0.76)));
    const [focusX, focusY] = point(...focus);
    const radius = unit * (bottomBranch.r ?? 0.109);
    drawInkEnso(ctx, focusX, focusY, radius, {progress: ring, color: CINNABAR, thickness: radius * 0.17, seed: seed + 91, sweep: TAU - 0.09});
    ctx.restore();
    return {fork: point(...fork), focus: {x: focusX, y: focusY, radius, progress: ring}, topBranches: count, mainProgress: tail};
  }

  const inkWipeBuffers = new WeakMap();

  function drawInkBrushWipeTransition(ctx, w, h, progress, drawOutgoing, drawIncoming, opts = {}) {
    const p = clamp(progress, 0, 1);
    if (p === 0) { drawOutgoing(ctx); return; }
    if (p === 1) { drawIncoming(ctx); return; }
    const {seed = 803, color = '#32322E', reverse = false} = opts;
    const slant = w * 0.24;
    const fringe = w * 0.15;
    const sweep = lerp(-slant / 2 - fringe, w + slant / 2 + fringe, inOutC(p));
    const edge = Array.from({length: 58}, (_, index) => {
      const u = index / 57;
      return [sweep + (u - 0.5) * slant + fringe * (0.22 * Math.sin(u * 31) + 0.10 * (hsh(seed + index * 21) - 0.5)), u * h];
    });
    const orient = x => reverse ? w - x : x;
    let buffer = inkWipeBuffers.get(ctx);
    if (!buffer && typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(w, h);
      buffer = canvas.getContext('2d');
      inkWipeBuffers.set(ctx, buffer);
    }
    if (buffer) {
      if (buffer.canvas.width !== w) buffer.canvas.width = w;
      if (buffer.canvas.height !== h) buffer.canvas.height = h;
      buffer.clearRect(0, 0, w, h);
    }
    drawOutgoing(ctx);
    const mask = buffer || ctx;
    mask.save();
    mask.beginPath();
    mask.moveTo(orient(-1), -1);
    for (const [x, y] of edge) mask.lineTo(orient(x), y);
    mask.lineTo(orient(-1), h + 1);
    mask.closePath();
    mask.clip();
    drawIncoming(mask);
    mask.restore();
    if (buffer) ctx.drawImage(buffer.canvas, 0, 0);
    ctx.save();
    const opacity = Math.pow(Math.sin(Math.PI * p), 0.58);
    for (const [offset, width, alpha] of [[fringe * 0.13, fringe * 0.68, 0.07], [0, fringe * 0.39, 0.13], [-fringe * 0.12, fringe * 0.21, 0.18]]) {
      ctx.beginPath();
      ctx.moveTo(orient(edge[0][0] + offset), -3);
      for (const [x, y] of edge) ctx.lineTo(orient(x + offset), y);
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = hexToRgba(color, alpha * opacity);
      ctx.stroke();
    }
    inkRibbon(ctx, [[orient(edge[0][0]), -h * 0.05], [orient(sweep - slant * 0.13), h * 0.32],
      [orient(sweep + slant * 0.31), h * 0.64], [orient(edge.at(-1)[0]), h * 1.05]], 1,
    {width: fringe * 0.4, seed, color, dry: 1, alpha: opacity * 0.74, taper: 0.12});
    ctx.restore();
  }

  function drawInkBeforeAfterSeal(ctx, rect, oldGlyph, headline, sealText, progress = 0, t = 0, opts = {}) {
    const {x, y, w, h} = rect;
    const p = clamp(progress, 0, 1);
    const seed = opts.seed ?? 611;
    const unit = Math.min(w, h);
    const cross = outC(spaceProgress(p, 0, 0.52));
    const title = inOutC(spaceProgress(p, 0.46, 1));
    const sealP = clamp(opts.sealProgress ?? spaceProgress(p, 0.28, 0.55), 0, 1);
    const oldX = x + w * (opts.oldX ?? 0.13);
    const oldY = y + h * (opts.oldY ?? 0.30);
    const titleX = x + w * (opts.headlineX ?? 0.53);
    const titleY = y + h * (opts.headlineY ?? 0.63);
    const sealX = x + w * (opts.sealX ?? 0.86);
    const sealY = y + h * (opts.sealY ?? 0.63);
    const sealSize = unit * (opts.sealSize ?? 0.19);
    ctx.save();
    const oldSize = unit * (opts.oldSize ?? 0.38);
    spaceLabel(ctx, oldGlyph, oldX, oldY, oldSize, '#68665C', 0.48 - cross * 0.25);
    inkRibbon(ctx, inkLinearPath(oldX - oldSize * 0.63, oldY + oldSize * 0.58, oldX + oldSize * 0.60, oldY - oldSize * 0.53),
      cross, {width: oldSize * 0.16, alpha: 0.77 - title * 0.29, seed, dry: 0.93});
    if (title > 0 && headline) {
      const size = unit * (opts.headlineSize ?? 0.21);
      ctx.font = `700 ${Math.round(size)}px ${FONTS.display}`;
      const width = ctx.measureText(headline).width + size * 0.08;
      ctx.save();
      ctx.beginPath();
      ctx.rect(titleX - width / 2, titleY - size * 0.8, title * width, size * 1.6);
      ctx.clip();
      spaceLabel(ctx, headline, titleX, titleY, size);
      ctx.restore();
    }
    if (sealP > 0 && sealText) {
      const impression = outC(spaceProgress(sealP, 0, 0.22));
      drawVermilionSeal(ctx, sealX, sealY, sealText, {size: sealSize, seed, progress: impression, tiltDeg: -2, color: CINNABAR});
      const age = clamp(opts.sealAge ?? sealP, 0, 1);
      for (let index = 0; index < 42; index++) {
        const delta = clamp(age - hsh(seed + index * 13) * 0.26, 0, 1);
        if (delta <= 0 || delta >= 0.79) continue;
        const angle = hsh(seed + index * 53) * TAU;
        const distance = sealSize * (0.61 + delta * (0.63 + hsh(seed + index * 22) * 1.32));
        ctx.fillStyle = hexToRgba(CINNABAR, (1 - delta / 0.79) * (0.19 + 0.30 * hsh(seed + index * 15)));
        ctx.beginPath();
        ctx.arc(sealX + Math.cos(angle) * distance, sealY + Math.sin(angle) * distance * 0.70,
          0.9 + hsh(seed + index * 37) * sealSize * 0.044, 0, TAU);
        ctx.fill();
      }
      for (let index = 0; index < 3; index++) {
        const phase = clamp(age * 1.36 - index * 0.15, 0, 1);
        if (phase > 0 && phase < 1) {
          ctx.globalAlpha = 0.87 + 0.13 * Math.sin(t * 2 + index);
          drawInkRipple(ctx, sealX, sealY, {progress: phase, maxR: sealSize * 3, color: CINNABAR, rings: 1, seed: seed + index});
        }
      }
    }
    ctx.restore();
    return {seal: {x: sealX, y: sealY, progress: sealP}, headlineProgress: title, crossProgress: cross};
  }

  function getStylePhysics() {
    const lib = (root && root.JACKY_STYLE_PHYSICS) || (typeof require === "function" ? (() => { try { return require("../_shared/style-physics.js"); } catch { return null; } })() : null);
    if (!lib) return null;
    const spec = lib.getPhysicsForStyle("neo-ink-editorial");
    const bound = {spec};
    for (const k of spec.primitives) {
      if (typeof lib[k] === "function") bound[k] = lib[k];
    }
    return bound;
  }

  const api = {
    W_DEFAULT,
    H_DEFAULT,
    BRAND_BAR_HEIGHT,
    SCENE_THEMES,
    FORMAT_PRESETS,
    resolveRatio,
    getFormatPreset,
    resolvePageFormat,
    applyPageFormat,
    PALETTE,
    FONTS,
    HIGHLIGHTS,
    TRANSITION_KINDS,
    YAZAI_FACE_PALETTE,
    YAZAI_FACES,
    NEO_INK_YAZAI_MANIFEST,
    resolveYazaiPoseName,
    disp,
    ui,
    hand,
    latin,
    clamp,
    lerp,
    prog,
    P,
    deg,
    outC,
    inOutC,
    outBack,
    hsh,
    mulberry32,
    hexToRgba,
    clearWidthCache,
    tw,
    wrapText,
    preloadFonts,
    resetCtx,
    roundRectPath,
    drawRicePaper,
    drawInkMountains,
    drawPineBranch,
    drawInkBamboo,
    drawInkRockPedestal,
    drawInkEnso,
    drawInkBrushDivider,
    drawInkArrow,
    drawVermilionSeal,
    drawVerticalTag,
    drawEditorialCard,
    drawInkScrollFrame,
    drawInkMotes,
    drawInkRipple,
    drawInkNoteSlip,
    drawInkInboxTray,
    drawInkFoldingScreen,
    drawInkSoundwave,
    drawInkSealAlbum,
    drawInkProgressRuler,
    drawInkCompareBars,
    drawFeibaiCalligraphyReveal,
    drawInkWashBleedTransition,
    drawScrollInkWorld,
    drawInkSpaceBackdrop,
    drawInkWashClot,
    drawInkFilterGate,
    drawInkDualRiverTopology,
    drawInkBrushWipeTransition,
    drawInkBeforeAfterSeal,
    evalYazaiInkMotion,
    resolveYazaiFace,
    drawYazaiFace,
    drawBuiltinNeoInkYazai,
    drawYazaiSprite,
    drawCharacterSlot,
    resolveCharacterMode,
    tokenizeSubtitle,
    drawInkCaption,
    planTransitions,
    activeShotIndex,
    activeCutAt,
    getTransitionTransform,
    renderTransitions,
    getStylePhysics,
    createStage,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.NEO_INK_EDITORIAL = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
