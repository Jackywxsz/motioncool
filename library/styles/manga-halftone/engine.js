/* 黑白网点漫画分镜全画布运行时引擎（library/styles/manga-halftone/engine.js）
 * 核心能力：
 *  1) 暖白漫画纸舞台与动态斜切多格分镜（renderMangaPage / computeMangaLayout / drawMangaPanels）：
 *     - 内置 4 种真实漫画分镜版式：three-slash（三连斜切反转）、before-after-split（斜切二分对比）、
 *       comic-grid-4（四格阶梯连环，适配竖版 v34 与多步流程）、hero-splash（大跨页爆点 + 角窗特写）；
 *     - 粗硬 4.5–5px 纯黑墨线边框 + 干净白纸留白槽（gutter）+ 干脆利落的漫画弹入/斜切展开动效。
 *  2) 程序化真实漫画质感原语（全部固定种子确定性，零 Math.random()，跨序 seek(t) 逐像素一致）：
 *     - drawHalftonePattern：真实 45° Ben-Day 网点纸（均匀/渐密/深底白网点/浅底灰网点/红黄撞色网点）
 *     - drawSpeedLines：放射状集中速度线（radial）与斜向动态速度线（diagonal），温和律动不乱闪
 *     - drawMangaTag：日漫硬边斜切漫画方签（墨黑底白/黄字、朱红底白字，零描边锐利印刷字 + 硬偏移投影）
 *     - drawMangaShoutBurst：经典 Jump 日漫手绘非对称长短刺白底呐喊泡（内凹弧 + 2–3 处破框长锐刺 + 45° Ben-Day 网点硬影 + 宽距错落大黑字 + 超大朱红感叹号，零 strokeText）
 *     - drawMangaVsBadge：极简黑墨菱形/八角 VS 对决章（细内线 + 硬偏移红影 + 无描边锐利字）
 *     - drawMangaSfxStamp：无底大字印刷拟声词（斜体粗黑体 + 硬偏移双层实心错位套印，零 strokeText）
 *     - drawBurstBubble：兼容封装（已彻底废除卖场锯齿星爆贴，按语义委派至 drawMangaShoutBurst / drawMangaVsBadge / drawMangaTag）
 *     - drawSpeechBubble：经典尖尾漫画对话气泡
 *     - drawMangaProps：粗墨线手绘漫画道具（断裂铁链、粗闪电、打勾清单、感叹/问号、流程步骤卡、高对比数据条）
 *     - drawMangaCaption：底部经典粗黑框白底漫画旁白字幕条（支持红底白字 / 漫画黄底块关键词高亮）
 *  3) 漫画芽仔与高对比漫画面罩表情（drawYazaiSprite / drawBuiltinMangaYazai / drawYazaiFace）：
 *     - 硬纪律：严格等比刚体缩放（scaleX === scaleY），绝不压扁头盔/面罩；倾角 ≤ ±3°；
 *     - 支持 panel-break（破出分镜黑边框立体演出）与 panel-peek（从分镜框边缘探头）双态；
 *     - 未入库外部 PNG 时内置黑白网点漫画代码芽仔。
 *  4) 四种漫画专属转场自动轮换（同种不连 3 次）：manga-slash / halftone-wipe / speedline-burst / page-flip。
 *
 * 兼容：浏览器 <script> 挂载 window.MANGA_HALFTONE，同时支持 Node require / import 单元测试。
 */
(function (root) {
  'use strict';

  const W_DEFAULT = 1920;
  const H_DEFAULT = 1080;
  const TAU = Math.PI * 2;
  const BRAND_BAR_HEIGHT = 6;
  const PANEL_BORDER_WIDTH = 5;
  const PANEL_LAYOUTS = Object.freeze([
    'three-slash',
    'before-after-split',
    'comic-grid-4',
    'hero-splash',
  ]);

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

  /* ---------------- 2. 严格克制的黑白网点 + 红黄撞色色板与字体 ---------------- */
  const PALETTE = Object.freeze({
    paper: '#F6F3EB',
    paperBright: '#FFFFFF',
    paperEdge: '#E8E3D6',
    ink: '#111318',
    inkBlack: '#111318',
    charcoal: '#2C303A',
    charcoalDeep: '#1D2028',
    toneGray: '#D6D2C8',
    toneMid: '#7A7F8C',
    comicRed: '#E63946',
    comicRedDeep: '#B82532',
    comicYellow: '#FFD166',
    comicYellowDeep: '#D49B1A',
    accentA: '#E63946',
    accentB: '#FFD166',
    sub: '#FFFFFF',
    mutedInk: '#565B68',
    sprout: '#78B833',
    sproutDark: '#4A7D1E',
    visorDark: '#111318',
    shadow: 'rgba(17, 19, 24, 0.90)',
  });

  const FONTS = Object.freeze({
    display: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif',
    hand: '"Xiaolai", "Hannotate SC", "PingFang SC", cursive',
    ui: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif',
    latin: 'Impact, "Arial Black", "Avenir Next Condensed", sans-serif',
  });

  const disp = (s, w = 900) => `${w} ${s}px ${FONTS.display}`;
  const dispItalic = (s, w = 900) => `italic ${w} ${s}px ${FONTS.display}`;
  const ui = (s, w = 800) => `${w} ${s}px ${FONTS.ui}`;
  const hand = (s, w = 700) => `${w} ${s}px ${FONTS.hand}`;
  const latin = (s, w = 900) => `${w} ${s}px ${FONTS.latin}`;
  const latinItalic = (s, w = 900) => `italic ${w} ${s}px ${FONTS.latin}`;

  const HIGHLIGHTS = Object.freeze({
    A: Object.freeze({bg: '#E63946', solid: '#E63946', fg: '#FFFFFF', textColor: '#B82532'}),
    B: Object.freeze({bg: '#FFD166', solid: '#FFD166', fg: '#111318', textColor: '#9C6B00'}),
    emphasis: Object.freeze({bg: '#E8E3D8', fg: '#111318', stroke: '#E63946'}),
  });

  const YAZAI_FACE_PALETTE = Object.freeze({
    eye: '#FFFFFF',       // 高对比漫画纯白锐利眼眸
    yellow: '#FFD166',    // 漫画黄星眼/高光
    red: '#E63946',       // 漫画朱红惊叹/热血强调
    brow: '#FFFFFF',      // 热血白眉
    mouth: '#FFFFFF',     // 锐利漫画微笑/张口
    visor: '#111318',     // 纯黑漫画面罩底
  });

  const YAZAI_FACES = Object.freeze([
    'idle', 'happy', 'determined', 'star', 'surprise', 'shock', 'thinking', 'doubt', 'smirk', 'blink',
  ]);

  // 7 姿势粗墨线美漫波普网点芽仔内置元数据（与 ip/yazai/style-ip.json 保持一致，规避 file:// fetch 限制）
  const MANGA_YAZAI_MANIFEST = Object.freeze({
    style: 'manga-halftone',
    ip: 'yazai',
    mode: 'manga-visor',
    pixelCrisp: false,
    defaultPose: 'stand',
    facePalette: YAZAI_FACE_PALETTE,
    poses: Object.freeze({
      stand: Object.freeze({
        src: 'stand.png', width: 410, height: 577, refH: 561,
        contentBox: Object.freeze({x: 0.0195, y: 0.0139, w: 0.961, h: 0.9723}),
        visor: Object.freeze({x: 0.2177, y: 0.2299, w: 0.4429, h: 0.2331, rot: 0}),
        anchors: Object.freeze({foot: Object.freeze({x: 0.5, y: 0.9472}), headTop: Object.freeze({x: 0.5, y: 0.0528}), handL: Object.freeze({x: 0.1348, y: 0.6458}), handR: Object.freeze({x: 0.8652, y: 0.6458})}),
      }),
      P1_point_panel: Object.freeze({
        src: 'P1_point_panel.png', width: 425, height: 577, refH: 561,
        contentBox: Object.freeze({x: 0.0188, y: 0.0139, w: 0.9624, h: 0.9723}),
        visor: Object.freeze({x: 0.2101, y: 0.2299, w: 0.4273, h: 0.2331, rot: 0}),
        anchors: Object.freeze({foot: Object.freeze({x: 0.5, y: 0.9472}), headTop: Object.freeze({x: 0.5, y: 0.0528}), handL: Object.freeze({x: 0.1343, y: 0.6458}), handR: Object.freeze({x: 0.8657, y: 0.6458})}),
      }),
      P2_burst_step: Object.freeze({
        src: 'P2_burst_step.png', width: 392, height: 577, refH: 561,
        contentBox: Object.freeze({x: 0.0204, y: 0.0139, w: 0.9592, h: 0.9723}),
        visor: Object.freeze({x: 0.1816, y: 0.2299, w: 0.4633, h: 0.2331, rot: 0}),
        anchors: Object.freeze({foot: Object.freeze({x: 0.5, y: 0.9472}), headTop: Object.freeze({x: 0.5, y: 0.0528}), handL: Object.freeze({x: 0.1355, y: 0.6458}), handR: Object.freeze({x: 0.8645, y: 0.6458})}),
      }),
      P3_thinking_hmm: Object.freeze({
        src: 'P3_thinking_hmm.png', width: 344, height: 577, refH: 561,
        contentBox: Object.freeze({x: 0.0233, y: 0.0139, w: 0.9535, h: 0.9723}),
        visor: Object.freeze({x: 0.2586, y: 0.229, w: 0.5302, h: 0.2331, rot: 0}),
        anchors: Object.freeze({foot: Object.freeze({x: 0.5, y: 0.9472}), headTop: Object.freeze({x: 0.5, y: 0.0528}), handL: Object.freeze({x: 0.1377, y: 0.6458}), handR: Object.freeze({x: 0.8623, y: 0.6458})}),
      }),
      P4_idea_flash: Object.freeze({
        src: 'P4_idea_flash.png', width: 402, height: 577, refH: 561,
        contentBox: Object.freeze({x: 0.0199, y: 0.0139, w: 0.9602, h: 0.9723}),
        visor: Object.freeze({x: 0.1923, y: 0.2299, w: 0.4537, h: 0.2331, rot: 0}),
        anchors: Object.freeze({foot: Object.freeze({x: 0.5, y: 0.9472}), headTop: Object.freeze({x: 0.5, y: 0.0528}), handL: Object.freeze({x: 0.1351, y: 0.6458}), handR: Object.freeze({x: 0.8649, y: 0.6458})}),
      }),
      P5_approve_bang: Object.freeze({
        src: 'P5_approve_bang.png', width: 417, height: 577, refH: 561,
        contentBox: Object.freeze({x: 0.0192, y: 0.0139, w: 0.9616, h: 0.9723}),
        visor: Object.freeze({x: 0.2142, y: 0.2299, w: 0.4355, h: 0.2331, rot: 0}),
        anchors: Object.freeze({foot: Object.freeze({x: 0.5, y: 0.9472}), headTop: Object.freeze({x: 0.5, y: 0.0528}), handL: Object.freeze({x: 0.1346, y: 0.6458}), handR: Object.freeze({x: 0.8654, y: 0.6458})}),
      }),
      P6_peek_frame: Object.freeze({
        src: 'P6_peek_frame.png', width: 379, height: 444, refH: 428, peek: true,
        contentBox: Object.freeze({x: 0.0211, y: 0.018, w: 0.9578, h: 0.964}),
        visor: Object.freeze({x: 0.2539, y: 0.3008, w: 0.4792, h: 0.2944, rot: 0}),
        anchors: Object.freeze({foot: Object.freeze({x: 0.5, y: 0.9099}), headTop: Object.freeze({x: 0.5, y: 0.0566}), handL: Object.freeze({x: 0.136, y: 0.6446}), handR: Object.freeze({x: 0.864, y: 0.6446}), ledge: Object.freeze({x: 0.5, y: 0.9099})}),
      }),
    }),
  });

  const YAZAI_POSE_ALIASES = Object.freeze({
    stand: 'stand',
    P1_point: 'P1_point_panel',
    P1_point_panel: 'P1_point_panel',
    P2_break: 'P2_burst_step',
    P2_burst_step: 'P2_burst_step',
    P3_think: 'P3_thinking_hmm',
    P3_thinking_hmm: 'P3_thinking_hmm',
    P4_eureka: 'P4_idea_flash',
    P4_idea_flash: 'P4_idea_flash',
    P5_approve: 'P5_approve_bang',
    P5_approve_bang: 'P5_approve_bang',
    P6_peek: 'P6_peek_frame',
    P6_peek_frame: 'P6_peek_frame',
  });

  function resolveYazaiPoseName(poseId = 'stand') {
    const k = String(poseId || 'stand').trim();
    return YAZAI_POSE_ALIASES[k] || (MANGA_YAZAI_MANIFEST.poses[k] ? k : 'stand');
  }

  /* ---------------- 3. 确定性数学、缓动与伪随机工具（零 Math.random） ---------------- */
  const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const prog = (t, s, d) => clamp((t - s) / Math.max(0.0001, d), 0, 1);
  const P = prog;
  const deg = (d) => (d * Math.PI) / 180;
  const outC = (x) => { const p = clamp(x, 0, 1); return 1 - Math.pow(1 - p, 3); };
  const inOutC = (x) => { const p = clamp(x, 0, 1); return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; };
  const outBack = (x) => {
    const p = clamp(x, 0, 1);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
  };

  function hsh(n) {
    let x = Math.imul((Math.floor(n) ^ 0x9e3779b9) >>> 0, 0x85ebca6b);
    x = Math.imul((x ^ (x >>> 13)) >>> 0, 0xc2b2ae35);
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

  function hexToRgba(hex, a = 1) {
    const s = String(hex || '#111318').replace('#', '').trim();
    const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
    const n = parseInt(full, 16);
    if (!Number.isFinite(n)) return `rgba(17, 19, 24, ${a})`;
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r}, ${g}, ${b}, ${clamp(a, 0, 1)})`;
  }

  /* ---------------- 4. 文本测量、自动换行与字体预加载 ---------------- */
  const _wCache = new Map();
  function clearWidthCache() { _wCache.clear(); }

  function tw(ctx, text, fontStr) {
    const s = String(text ?? '');
    if (!s) return 0;
    const key = `${fontStr || ctx.font}|${s}`;
    if (_wCache.has(key)) return _wCache.get(key);
    ctx.save();
    if (fontStr) ctx.font = fontStr;
    const m = ctx.measureText(s);
    ctx.restore();
    const w = m && Number.isFinite(m.width) ? m.width : s.length * 16;
    if (_wCache.size > 4000) _wCache.clear();
    _wCache.set(key, w);
    return w;
  }

  function wrapText(ctx, text, maxW, fontStr, maxLines = 4) {
    const paras = String(text ?? '').split('\n');
    const lines = [];
    for (const para of paras) {
      if (!para) {
        lines.push('');
        continue;
      }
      let cur = '';
      for (const ch of [...para]) {
        const next = cur + ch;
        if (cur && tw(ctx, next, fontStr) > maxW) {
          lines.push(cur);
          cur = ch;
          if (lines.length >= maxLines) break;
        } else {
          cur = next;
        }
      }
      if (lines.length >= maxLines) break;
      if (cur) lines.push(cur);
    }
    return lines.slice(0, maxLines);
  }

  async function preloadFonts(sampleText = '') {
    if (typeof document === 'undefined' || !document.fonts || typeof document.fonts.load !== 'function') return;
    const sample = String(sampleText || '黑白网点漫画分镜避坑拆解一招反转').slice(0, 120);
    const specs = [
      `900 44px ${FONTS.display}`,
      `800 32px ${FONTS.ui}`,
      `700 28px ${FONTS.hand}`,
      `900 36px ${FONTS.latin}`,
    ];
    await Promise.allSettled(specs.map((f) => document.fonts.load(f, sample)));
    try { await document.fonts.ready; } catch { /* ignore */ }
  }

  function resetCtx(ctx) {
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    ctx.imageSmoothingEnabled = true;
  }

  function roundRectPath(ctx, x, y, w, h, r = 0) {
    const rr = clamp(Number(r) || 0, 0, Math.min(w, h) * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    if (rr > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    if (rr > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    if (rr > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    if (rr > 0) ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function ptX(pt) {
    return Array.isArray(pt) ? Number(pt[0]) : Number(pt && pt.x);
  }

  function ptY(pt) {
    return Array.isArray(pt) ? Number(pt[1]) : Number(pt && pt.y);
  }

  function tracePolygon(ctx, pts) {
    if (!Array.isArray(pts) || pts.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(ptX(pts[0]), ptY(pts[0]));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(ptX(pts[i]), ptY(pts[i]));
    ctx.closePath();
  }

  function polygonBounds(pts) {
    if (!Array.isArray(pts) || pts.length === 0) {
      return {x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0};
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of pts) {
      const px = ptX(pt);
      const py = ptY(pt);
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    if (!Number.isFinite(minX)) {
      return {x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0};
    }
    return {
      x: minX,
      y: minY,
      w: Math.max(0, maxX - minX),
      h: Math.max(0, maxY - minY),
      cx: (minX + maxX) * 0.5,
      cy: (minY + maxY) * 0.5,
    };
  }

  /* ---------------- 5. 暖白漫画纸舞台与页眉章节签 ---------------- */
  function drawMangaPaper(ctx, opts = {}) {
    const W = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const H = opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT;
    const seed = opts.seed ?? 107;
    const rng = mulberry32(seed);

    ctx.save();
    ctx.fillStyle = opts.bg || PALETTE.paper;
    ctx.fillRect(0, 0, W, H);

    // 极克制暖白漫画纸微纤维点（固定种子确定性）
    const speckleCount = Math.min(260, Math.round((W * H) / 14000));
    for (let i = 0; i < speckleCount; i++) {
      const sx = rng() * W;
      const sy = rng() * H;
      const sr = 0.6 + rng() * 1.4;
      ctx.fillStyle = rng() > 0.5
        ? 'rgba(17, 19, 24, 0.032)'
        : 'rgba(164, 152, 132, 0.055)';
      ctx.fillRect(sx, sy, sr, sr);
    }

    // 漫画原稿纸微弱四角定位裁切角标（极淡不喧宾夺主）
    if (opts.cropMarks !== false) {
      const m = 18;
      const len = 18;
      ctx.strokeStyle = 'rgba(17, 19, 24, 0.16)';
      ctx.lineWidth = 1.5;
      const corners = [
        [m, m, 1, 1],
        [W - m, m, -1, 1],
        [m, H - m, 1, -1],
        [W - m, H - m, -1, -1],
      ];
      for (const [cx, cy, dx, dy] of corners) {
        ctx.beginPath();
        ctx.moveTo(cx, cy + dy * len);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx + dx * len, cy);
        ctx.stroke();
      }
    }
    ctx.restore();
    return {width: W, height: H};
  }

  /** 左上角漫画章节编号签（CH.01 · 避坑拆解）。 */
  function drawChapterStamp(ctx, opts = {}) {
    const x = opts.x ?? 48;
    const y = opts.y ?? 20;
    const chapter = String(opts.chapter || 'CH.01');
    const title = String(opts.title || '');
    const accent = opts.accent || PALETTE.comicRed;
    const chFont = latin(20, 900);
    const titleFont = ui(20, 800);
    const chW = Math.max(76, Math.round(tw(ctx, chapter, chFont) + 22));
    const titleW = title ? Math.round(tw(ctx, title, titleFont) + 26) : 0;
    const totalW = chW + titleW;
    const h = 36;

    ctx.save();
    // 偏移纯黑硬阴影
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(x + 4, y + 4, totalW, h);

    // 左侧撞色章号块
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, chW, h);

    // 右侧白底标题块
    if (titleW > 0) {
      ctx.fillStyle = PALETTE.paperBright;
      ctx.fillRect(x + chW, y, titleW, h);
    }

    // 粗黑边框与竖隔线
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3.2;
    ctx.strokeRect(x, y, totalW, h);
    if (titleW > 0) {
      ctx.beginPath();
      ctx.moveTo(x + chW, y);
      ctx.lineTo(x + chW, y + h);
      ctx.stroke();
    }

    ctx.font = chFont;
    ctx.fillStyle = accent === PALETTE.comicYellow ? PALETTE.ink : PALETTE.paperBright;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(chapter, x + chW * 0.5, y + h * 0.5 + 1);

    if (titleW > 0) {
      ctx.font = titleFont;
      ctx.fillStyle = PALETTE.ink;
      ctx.textAlign = 'left';
      ctx.fillText(title, x + chW + 12, y + h * 0.5 + 0.5);
    }
    ctx.restore();
    return {x, y, w: totalW, h};
  }

  /* ---------------- 6. 程序化真实漫画质感原语 ---------------- */

  /**
   * 真实 45° Ben-Day 网点纸（支持矩形或斜切多边形裁切、均匀/渐密渐变、深底白网点、浅底灰网点、红黄撞色网点）。
   */
  function drawHalftonePattern(ctx, rectOrPoly, opts = {}) {
    const isPoly = Array.isArray(rectOrPoly);
    const bounds = isPoly ? polygonBounds(rectOrPoly) : rectOrPoly;
    if (!bounds || !(bounds.w > 0 && bounds.h > 0)) return 0;

    const spacing = Math.max(6, Number(opts.spacing) || 12);
    const mode = opts.mode || 'uniform';
    const baseRadius = Number(opts.radius) || Math.max(1.6, spacing * 0.23);
    const minRadius = opts.minRadius !== undefined ? Number(opts.minRadius) : 0.7;
    const maxRadius = opts.maxRadius !== undefined ? Number(opts.maxRadius) : baseRadius * 1.45;
    const color = opts.color || PALETTE.ink;
    const alpha = clamp(opts.alpha ?? 0.22, 0, 1);
    const angle = deg(opts.angleDeg ?? 45);
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const cx = bounds.x + bounds.w * 0.5;
    const cy = bounds.y + bounds.h * 0.5;
    const diag = Math.hypot(bounds.w, bounds.h) * 0.55;

    ctx.save();
    if (isPoly) {
      tracePolygon(ctx, rectOrPoly);
      ctx.clip();
    } else {
      ctx.beginPath();
      ctx.rect(bounds.x, bounds.y, bounds.w, bounds.h);
      ctx.clip();
    }

    ctx.fillStyle = color;
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;

    const steps = Math.ceil(diag / spacing);
    let dots = 0;
    const pad = spacing;
    const minX = bounds.x - pad;
    const maxX = bounds.x + bounds.w + pad;
    const minY = bounds.y - pad;
    const maxY = bounds.y + bounds.h + pad;

    ctx.beginPath();
    for (let gy = -steps; gy <= steps; gy++) {
      const ly = gy * spacing;
      for (let gx = -steps; gx <= steps; gx++) {
        const lx = gx * spacing;
        const px = cx + lx * cosA - ly * sinA;
        const py = cy + lx * sinA + ly * cosA;
        if (px < minX || px > maxX || py < minY || py > maxY) continue;

        let r = baseRadius;
        if (mode !== 'uniform') {
          let factor = 0.5;
          const u = clamp((px - bounds.x) / Math.max(1, bounds.w), 0, 1);
          const v = clamp((py - bounds.y) / Math.max(1, bounds.h), 0, 1);
          if (mode === 'gradient-top') factor = 1 - v;
          else if (mode === 'gradient-bottom') factor = v;
          else if (mode === 'gradient-left') factor = 1 - u;
          else if (mode === 'gradient-right') factor = u;
          else if (mode === 'diagonal') factor = clamp((u + v) * 0.5, 0, 1);
          else if (mode === 'radial-edge') {
            const dx = (px - cx) / Math.max(1, bounds.w * 0.5);
            const dy = (py - cy) / Math.max(1, bounds.h * 0.5);
            factor = clamp(Math.hypot(dx, dy) - 0.35, 0, 1);
          }
          r = lerp(minRadius, maxRadius, factor);
        }
        if (r < 0.65) continue;
        ctx.moveTo(px + r, py);
        ctx.arc(px, py, r, 0, TAU);
        dots++;
      }
    }
    ctx.fill();
    ctx.restore();
    return dots;
  }

  /**
   * 漫画集中速度线（radial 放射状集中线 / diagonal 斜向动态速度线）。
   * 全部固定种子（零 Math.random），随 t 温和律动不乱闪。
   */
  function drawSpeedLines(ctx, cx, cy, opts = {}) {
    const kind = opts.kind || 'radial';
    const seed = opts.seed ?? 313;
    const rng = mulberry32(seed);
    const t = Number(opts.t) || 0;
    const color = opts.color || PALETTE.ink;
    const alpha = clamp(opts.alpha ?? 0.92, 0, 1);

    ctx.save();
    if (opts.clipPoly) {
      tracePolygon(ctx, opts.clipPoly);
      ctx.clip();
    } else if (opts.clipRect) {
      ctx.beginPath();
      ctx.rect(opts.clipRect.x, opts.clipRect.y, opts.clipRect.w, opts.clipRect.h);
      ctx.clip();
    }

    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;

    if (kind === 'diagonal') {
      const rect = opts.rect || opts.clipRect || {x: cx - 320, y: cy - 260, w: 640, h: 520};
      const angle = deg(opts.angleDeg ?? -62);
      const count = Math.max(10, Number(opts.count) || 44);
      const diag = Math.hypot(rect.w, rect.h);
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const nx = -dy;
      const ny = dx;
      const rcx = rect.x + rect.w * 0.5;
      const rcy = rect.y + rect.h * 0.5;

      for (let i = 0; i < count; i++) {
        const u = (i / Math.max(1, count - 1) - 0.5) * 2;
        const offset = u * diag * 0.58 + (rng() - 0.5) * 16;
        const pulse = Math.sin(t * 4.2 + i * 0.9) * 12;
        const len = diag * (0.35 + rng() * 0.55);
        const shift = (rng() - 0.5) * diag * 0.35 + pulse;
        const bx = rcx + nx * offset + dx * shift;
        const by = rcy + ny * offset + dy * shift;
        const halfW = 0.7 + rng() * 2.2;
        ctx.beginPath();
        ctx.moveTo(bx - dx * len * 0.5, by - dy * len * 0.5);
        ctx.lineTo(bx + nx * halfW, by + ny * halfW);
        ctx.lineTo(bx + dx * len * 0.5, by + dy * len * 0.5);
        ctx.lineTo(bx - nx * halfW, by - ny * halfW);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      return {kind, count};
    }

    // radial 放射状漫画集中速度线（带中心椭圆形留白托住主角）
    const count = Math.max(24, Number(opts.count) || 96);
    const outerR = Number(opts.outerR) || 680;
    const innerRx = Number(opts.innerRx ?? opts.innerR) || 140;
    const innerRy = Number(opts.innerRy ?? opts.innerR) || 150;
    const baseThick = Number(opts.thickness) || 3.4;

    for (let i = 0; i < count; i++) {
      const ang = (i / count) * TAU + (rng() - 0.5) * (TAU / count) * 0.72;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const px = -sinA;
      const py = cosA;
      const reachJitter = 0.80 + rng() * 0.42;
      const pulse = 1 + Math.sin(t * 5.0 + i * 1.13) * 0.045;
      const rInX = innerRx * reachJitter * pulse;
      const rInY = innerRy * reachJitter * pulse;
      const tipX = cx + cosA * rInX;
      const tipY = cy + sinA * rInY;
      const outX = cx + cosA * outerR;
      const outY = cy + sinA * outerR;
      const halfBase = baseThick * (0.38 + rng() * 1.15);

      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(outX + px * halfBase, outY + py * halfBase);
      ctx.lineTo(outX - px * halfBase, outY - py * halfBase);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
    return {kind: 'radial', count, cx, cy};
  }

  /**
   * 日漫硬边斜切漫画方签（核心强调词专用：墨黑版 / 朱红版，零 strokeText 糊字、零渐变、零卖场锯齿贴）。
   * - 硬直角或克制平行四边形切边（默认 skew = 12px，文字保持水平像素对齐以保证 100% 锐利中宫通透）；
   * - 2.5–3px 纯黑墨框 + 5px 硬偏移纯黑（或网点）投影 + 左侧极细双斜杠印刷装饰条（或极简编号角标）；
   * - variant:
   *   - 'ink' / 'black' / 'ink-white'：深墨黑纯色底 (#111318) + 纯白无描边锐利黑体字 + 朱红左双杠
   *   - 'ink-yellow'：深墨黑纯色底 (#111318) + 漫画黄 (#FFD166) 无描边锐利黑体字 + 朱红左双杠
   *   - 'red' / 'vermilion'：饱和朱红纯色底 (#E63946) + 纯白无描边锐利黑体字 + 墨黑左双杠
   */
  function drawMangaTag(ctx, cx, cy, text, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;

    const label = String(text || '').trim();
    const rawVar = String(opts.variant || 'ink-yellow').toLowerCase();
    const variant = rawVar === 'red' || rawVar === 'vermilion'
      ? 'red'
      : (rawVar === 'ink' || rawVar === 'black' || rawVar === 'ink-white' ? 'ink' : 'ink-yellow');

    const fontSize = Math.round(Number(opts.fontSize) || 36);
    const fontStr = disp(fontSize, 900);
    const textW = tw(ctx, label, fontStr);
    const code = opts.code ? String(opts.code).trim() : '';
    const codeFont = latin(Math.max(15, Math.round(fontSize * 0.52)), 900);
    const trimW = code ? Math.max(38, Math.round(tw(ctx, code, codeFont) + 18)) : 16;

    const padLeft = Math.max(16, Math.round(fontSize * 0.48));
    const padRight = Math.max(24, Math.round(fontSize * 0.68));
    const gapAfterTrim = code ? 14 : 14;
    const w = Math.max(Number(opts.minW) || 0, Math.round(padLeft + trimW + gapAfterTrim + textW + padRight));
    const h = Math.max(Number(opts.minH) || 0, Math.round(fontSize * 1.84 + 12));
    const skewPx = clamp(Number(opts.skew ?? 12), 0, 20);
    const halfSkew = Math.round(skewPx * 0.5);
    const tiltDeg = clamp(Number(opts.tiltDeg ?? 0), -5, 5);
    const sc = lerp(0.86, 1, outBack(p));
    const onDark = Boolean(opts.onDark);
    const shadowOffX = Number(opts.shadowOffX ?? 5);
    const shadowOffY = Number(opts.shadowOffY ?? 5);

    const bg = variant === 'red' ? PALETTE.comicRed : PALETTE.ink;
    const fg = variant === 'ink-yellow' ? PALETTE.comicYellow : PALETTE.paperBright;
    const trimColor = opts.accent || (variant === 'red' ? PALETTE.ink : PALETTE.comicRed);

    const hw = Math.round(w * 0.5);
    const hh = Math.round(h * 0.5);
    const poly = [
      {x: -hw + halfSkew, y: -hh},
      {x: hw + halfSkew, y: -hh},
      {x: hw - halfSkew, y: hh},
      {x: -hw - halfSkew, y: hh},
    ];

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(p * 2.6, 0, 1);
    ctx.translate(Math.round(cx), Math.round(cy));
    if (Math.abs(tiltDeg) > 0.01) ctx.rotate(deg(tiltDeg));
    ctx.scale(sc, sc);

    // 1) 4–5px 硬偏移纯黑（或网点）漫画投影
    ctx.save();
    ctx.translate(shadowOffX, shadowOffY);
    tracePolygon(ctx, poly);
    ctx.fillStyle = PALETTE.ink;
    ctx.fill();
    if (opts.halftoneShadow) {
      ctx.clip();
      drawHalftonePattern(ctx, {x: -hw - halfSkew, y: -hh, w: w + skewPx, h}, {
        spacing: 8, radius: 1.8, color: PALETTE.paperBright, alpha: 0.25,
      });
    }
    ctx.restore();

    // 暗格隔离细白边（防止墨黑/深红签与深炭暗底融合）
    if (onDark) {
      ctx.save();
      tracePolygon(ctx, poly);
      ctx.strokeStyle = PALETTE.paperBright;
      ctx.lineWidth = 6.0;
      ctx.lineJoin = 'miter';
      ctx.miterLimit = 6;
      ctx.stroke();
      ctx.restore();
    }

    // 2) 高对比纯色硬边切角主体 + 3px 粗黑墨框
    tracePolygon(ctx, poly);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3.0;
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 6;
    ctx.stroke();

    // 3) 左侧极细双斜杠装饰条或极简编号角标（顺着平行四边形切边斜率）
    const slope = halfSkew / Math.max(1, hh);
    if (code) {
      const topY = -hh + 8;
      const botY = hh - 8;
      const lx = -hw + padLeft;
      const cPoly = [
        {x: lx + halfSkew - (topY + hh) * slope, y: topY},
        {x: lx + trimW + halfSkew - (topY + hh) * slope, y: topY},
        {x: lx + trimW + halfSkew - (botY + hh) * slope, y: botY},
        {x: lx + halfSkew - (botY + hh) * slope, y: botY},
      ];
      tracePolygon(ctx, cPoly);
      ctx.fillStyle = trimColor;
      ctx.fill();
      ctx.font = codeFont;
      ctx.fillStyle = trimColor === PALETTE.comicYellow ? PALETTE.ink : PALETTE.paperBright;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(code, Math.round(lx + trimW * 0.5), 1);
    } else {
      const topY = -hh + 10;
      const botY = hh - 10;
      const drawSlantBar = (offsetFromLeft, barW) => {
        const xTop = -hw + halfSkew + offsetFromLeft - (topY + hh) * slope;
        const xBot = -hw + halfSkew + offsetFromLeft - (botY + hh) * slope;
        ctx.beginPath();
        ctx.moveTo(xTop, topY);
        ctx.lineTo(xTop + barW, topY);
        ctx.lineTo(xBot + barW, botY);
        ctx.lineTo(xBot, botY);
        ctx.closePath();
        ctx.fillStyle = trimColor;
        ctx.fill();
      };
      drawSlantBar(padLeft, 5.5);
      drawSlantBar(padLeft + 9.5, 2.5);
    }

    // 4) 100% 锐利无描边黑体字（严禁 strokeText）
    if (label) {
      const textAreaLeft = -hw + padLeft + trimW + gapAfterTrim;
      const textAreaRight = hw - padRight;
      const textX = Math.round((textAreaLeft + textAreaRight) * 0.5);
      ctx.font = fontStr;
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, textX, 1);
    }

    ctx.restore();
    return {kind: 'manga-tag', cx, cy, w, h, variant, text: label};
  }

  /**
   * 极简黑墨菱形 / 切角八角 VS 对决章（压在斜切分镜缝上，零卖场星爆、零 strokeText）。
   */
  function drawMangaVsBadge(ctx, cx, cy, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;

    const label = String(opts.text || 'VS').trim() || 'VS';
    const shape = opts.shape === 'octagon' ? 'octagon' : 'diamond';
    const size = Number(opts.size) || 52;
    const rx = Math.round(Number(opts.rx) || (shape === 'diamond' ? size * 1.12 : size * 1.04));
    const ry = Math.round(Number(opts.ry) || (shape === 'diamond' ? size * 0.94 : size * 0.84));
    const fontSize = Math.round(Number(opts.fontSize) || Math.round(size * 0.72));
    const fg = opts.fg || PALETTE.comicYellow;
    const innerLine = opts.innerColor || PALETTE.paperBright;
    const shadowColor = opts.shadowColor || PALETTE.comicRed;
    const sc = lerp(0.76, 1, outBack(p));

    const buildPoly = (wR, hR) => {
      if (shape === 'octagon') {
        const cut = Math.round(Math.min(wR, hR) * 0.42);
        return [
          {x: -wR + cut, y: -hR},
          {x: wR - cut, y: -hR},
          {x: wR, y: -hR + cut},
          {x: wR, y: hR - cut},
          {x: wR - cut, y: hR},
          {x: -wR + cut, y: hR},
          {x: -wR, y: hR - cut},
          {x: -wR, y: -hR + cut},
        ];
      }
      return [
        {x: 0, y: -hR},
        {x: wR, y: 0},
        {x: 0, y: hR},
        {x: -wR, y: 0},
      ];
    };

    const outerPts = buildPoly(rx, ry);
    const innerPts = buildPoly(Math.round(rx * 0.80), Math.round(ry * 0.80));

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(p * 2.5, 0, 1);
    ctx.translate(Math.round(cx), Math.round(cy));
    ctx.scale(sc, sc);

    // 1) 硬偏移朱红/墨黑漫画对决投影
    ctx.save();
    ctx.translate(5, 5);
    tracePolygon(ctx, outerPts);
    ctx.fillStyle = shadowColor;
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'miter';
    ctx.stroke();
    ctx.restore();

    // 2) 外沿干净白隔离边（压在暗格与斜切白槽交界处依然轮廓利落）
    tracePolygon(ctx, outerPts);
    ctx.strokeStyle = PALETTE.paperBright;
    ctx.lineWidth = 5.5;
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 6;
    ctx.stroke();

    // 3) 深墨黑硬边主章体
    tracePolygon(ctx, outerPts);
    ctx.fillStyle = PALETTE.ink;
    ctx.fill();

    // 4) 细白/朱红几何内线点缀
    tracePolygon(ctx, innerPts);
    ctx.strokeStyle = innerLine;
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'miter';
    ctx.stroke();

    // 5) 内部无描边锐利白/黄 VS（零 strokeText）
    ctx.font = latinItalic(fontSize, 900);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, -1, 1);

    ctx.restore();
    return {kind: 'vs-badge', shape, cx, cy, rx, ry, text: label};
  }

  /**
   * 经典日漫手绘非对称长短刺白底呐喊泡（Jump 热血分镜核心高潮爆点专用，每镜限 1 处）：
   * - 彻底杜绝等距圆锯齿与红黄卖场双层套边；采用非对称内凹弧 + 长短错落尖刺（含 3 处破框延展锐刺）；
   * - 100% 纯白漫画纸底 (#FFFFFF) + 粗细起伏的手绘感纯黑墨线轮廓 + 偏移纯黑与 45° Ben-Day 黑色网点硬投影；
   * - 外围点缀克制的手绘飞溅黑墨点与放射短集中线，亮底/速度线/暗网点底均轮廓锐利清晰；
   * - 严守 0 ctx.strokeText 红线：内部留足呼吸边距，显式宽距逐字排版 + 轻微动势错落（大号纯黑锐利黑体字，
   *   汉字中宫 100% 通透零粘连）；末尾感叹号 ! / ！ 自动超放大并以饱和朱红 (#E53935) 倾斜炸出；
   * - 等比刚体弹性缩放弹入（scaleX === scaleY），不压扁字体与尖刺；固定种子零 Math.random()。
   */
  function drawMangaShoutBurst(ctx, cx, cy, text, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;

    const label = String(text || '').trim() || '破局!';
    let textHash = 733;
    for (let i = 0; i < label.length; i++) {
      textHash = Math.imul(textHash ^ label.charCodeAt(i), 2654435761) >>> 0;
    }
    const seed = opts.seed !== undefined ? Number(opts.seed) : textHash;
    const rng = mulberry32(seed);

    const fontSize = Math.round(Number(opts.fontSize) || 46);
    const fontStr = disp(fontSize, 900);
    const bangColor = opts.bangColor || '#E53935';
    const onDark = Boolean(opts.onDark);
    const tiltDeg = clamp(Number(opts.tiltDeg ?? -2.2), -6, 6);
    const sc = lerp(0.72, 1, outBack(p));

    // 1) 拆解主体文字与末尾感叹号，逐字计算显式宽距与微动势错落（零 strokeText）
    const bangMatch = label.match(/([!！]+)$/);
    const bangCount = bangMatch ? Math.min(2, bangMatch[1].length) : 0;
    const bodyText = bangMatch ? label.slice(0, label.length - bangMatch[1].length) : label;
    const bodyChars = [...bodyText];

    const defaultGap = Math.round(
      fontSize * (bodyChars.length <= 2 ? 0.22 : (bodyChars.length <= 3 ? 0.16 : 0.12)),
    );
    const charGap = opts.letterSpacing !== undefined ? Number(opts.letterSpacing) : defaultGap;
    const bangH = Math.round(fontSize * 1.40);
    const bangSlotW = Math.round(fontSize * 0.54);
    const bangGapBefore = bodyChars.length > 0 ? Math.round(fontSize * 0.22) : 0;

    const charLayouts = [];
    let cursorX = 0;
    for (let i = 0; i < bodyChars.length; i++) {
      const ch = bodyChars[i];
      const cw = Math.max(fontSize * 0.44, tw(ctx, ch, fontStr));
      const stepAlt = i % 2 === 0 ? -1 : 1;
      const dy = bodyChars.length <= 1
        ? 0
        : (bodyChars.length === 2
          ? (i === 0 ? fontSize * 0.035 : -fontSize * 0.04)
          : stepAlt * fontSize * 0.045);
      const rotDeg = clamp(
        (i % 2 === 0 ? -2.2 : 1.8) + (hsh(seed + i * 29) - 0.5) * 1.4,
        -3.2,
        3.2,
      );
      const cScale = 1 + (i % 2 === 0 ? 0.025 : -0.012);
      charLayouts.push({
        ch,
        cx: cursorX + cw * 0.5,
        cy: dy,
        w: cw,
        rotDeg,
        scale: cScale,
      });
      cursorX += cw + (i < bodyChars.length - 1 ? charGap : 0);
    }

    const bangPositions = [];
    if (bangCount > 0) {
      cursorX += bangGapBefore;
      for (let bi = 0; bi < bangCount; bi++) {
        bangPositions.push({
          cx: cursorX + bangSlotW * 0.46,
          cy: -fontSize * 0.03 + bi * 2,
          rotDeg: 13 + bi * 4,
          scale: bi === 0 ? 1 : 0.90,
        });
        cursorX += bangSlotW + (bi < bangCount - 1 ? Math.round(fontSize * 0.08) : 0);
      }
    }

    const totalTextW = Math.max(fontSize, cursorX);
    const offsetX = -totalTextW * 0.5;
    const textVisualH = Math.max(fontSize * 1.15, bangCount > 0 ? bangH : fontSize * 1.15);

    // 2) 由文本尺寸反推内凹谷底安全椭圆，保证气泡内部留足呼吸边距、绝不裁切任何汉字
    const padX = Math.max(36, Math.round(fontSize * (bodyChars.length <= 2 ? 1.08 : 0.90)));
    const padY = Math.max(26, Math.round(fontSize * 0.70));
    const valleyRx = Math.max(Number(opts.rx) || 0, Math.round(totalTextW * 0.5 + padX));
    const valleyRy = Math.max(Number(opts.ry) || 0, Math.round(textVisualH * 0.5 + padY));

    // 3) 生成非对称长短错落尖刺（含 3 处破框延展锐刺）与向内凹陷手绘弧谷
    const spikeCount = clamp(Math.round(Number(opts.spikes) || (bodyChars.length <= 2 ? 16 : 18)), 14, 22);
    // 选定 3 处最具 Jump 破框动势的长锐刺角向：左上偏左、右偏上、左下偏下
    const heroTargets = [deg(-162), deg(-14), deg(154)];
    const heroIndices = new Set();
    for (const targetAng of heroTargets) {
      let bestI = 0;
      let bestDist = Infinity;
      for (let i = 0; i < spikeCount; i++) {
        const baseA = (i / spikeCount) * TAU - Math.PI;
        let diff = Math.abs(baseA - targetAng);
        if (diff > Math.PI) diff = TAU - diff;
        if (diff < bestDist && !heroIndices.has(i)) {
          bestDist = diff;
          bestI = i;
        }
      }
      heroIndices.add(bestI);
    }

    const tips = [];
    for (let i = 0; i < spikeCount; i++) {
      const step = TAU / spikeCount;
      const baseA = (i / spikeCount) * TAU - Math.PI;
      const angJitter = (rng() - 0.5) * step * 0.24;
      const ang = baseA + angJitter;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const isHero = heroIndices.has(i);
      const isMid = !isHero && (i % 2 === 0);

      // 水平方向张力更足，垂直方向适度收束以严防戳到上方卡片或底部字幕
      const multX = isHero
        ? 1.54 + rng() * 0.20
        : (isMid ? 1.24 + rng() * 0.14 : 1.12 + rng() * 0.10);
      const multY = isHero
        ? 1.34 + rng() * 0.14
        : (isMid ? 1.18 + rng() * 0.12 : 1.08 + rng() * 0.09);

      tips.push({
        ang,
        cosA,
        sinA,
        x: cosA * valleyRx * multX,
        y: sinA * valleyRy * multY,
        isHero,
      });
    }

    // 为每对相邻尖刺生成圆润饱满的内凹弧控制点（无过深折槽、严格守住文字呼吸安全区）
    const minSafeX = totalTextW * 0.5 + Math.max(22, fontSize * 0.50);
    const minSafeY = textVisualH * 0.5 + Math.max(16, fontSize * 0.36);
    const arcs = [];
    for (let i = 0; i < spikeCount; i++) {
      const a = tips[i];
      const b = tips[(i + 1) % spikeCount];
      let da = b.ang - a.ang;
      if (da <= 0) da += TAU;
      const midAng = a.ang + da * (0.47 + rng() * 0.06);
      const cosM = Math.cos(midAng);
      const sinM = Math.sin(midAng);
      // 直接在略内收于 valley 椭圆的平滑轨道上定位二次贝塞尔控制点，自然形成饱满内凹弧且绝不折成深细沟
      const ctrlScale = (a.isHero || b.isHero) ? (0.86 + rng() * 0.08) : (0.90 + rng() * 0.08);
      const ctrlRx = Math.max(minSafeX * 0.94, valleyRx * ctrlScale);
      const ctrlRy = Math.max(minSafeY * 0.94, valleyRy * ctrlScale);
      const ctrlX = cosM * ctrlRx;
      const ctrlY = sinM * ctrlRy;
      // 模拟 G 笔蘸水墨线粗细起伏：右下方背光弧偏厚、左上方略利落
      const lightBias = Math.cos(midAng - deg(42));
      const strokeW = clamp(4.6 + lightBias * 1.15 + (rng() - 0.5) * 0.85, 3.6, 6.2);
      arcs.push({a, b, ctrlX, ctrlY, midAng, strokeW});
    }

    const traceShoutPath = (ox = 0, oy = 0) => {
      ctx.beginPath();
      ctx.moveTo(tips[0].x + ox, tips[0].y + oy);
      for (let i = 0; i < arcs.length; i++) {
        const seg = arcs[i];
        ctx.quadraticCurveTo(seg.ctrlX + ox, seg.ctrlY + oy, seg.b.x + ox, seg.b.y + oy);
      }
      ctx.closePath();
    };

    // 边界估算（供网点投影裁切使用）
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const tp of tips) {
      if (tp.x < minX) minX = tp.x;
      if (tp.x > maxX) maxX = tp.x;
      if (tp.y < minY) minY = tp.y;
      if (tp.y > maxY) maxY = tp.y;
    }

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(p * 2.6, 0, 1);
    ctx.translate(Math.round(cx), Math.round(cy));
    if (Math.abs(tiltDeg) > 0.01) ctx.rotate(deg(tiltDeg));
    ctx.scale(sc, sc);

    // Layer 0) 外围克制的放射短集中线与手绘飞溅黑墨点
    const rayCount = 14;
    const inkOrLight = onDark ? PALETTE.paperBright : PALETTE.ink;
    for (let i = 0; i < rayCount; i++) {
      const ang = (i / rayCount) * TAU + (rng() - 0.5) * 0.28;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const px = -sinA;
      const py = cosA;
      const rStartX = valleyRx * (1.28 + rng() * 0.22);
      const rStartY = valleyRy * (1.22 + rng() * 0.18);
      const rayLen = (18 + rng() * 34) * (fontSize / 46);
      const halfThick = 1.1 + rng() * 1.5;
      const sx = cosA * rStartX;
      const sy = sinA * rStartY;
      const ex = sx + cosA * rayLen;
      const ey = sy + sinA * rayLen;

      ctx.fillStyle = inkOrLight;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex + px * halfThick, ey + py * halfThick);
      ctx.lineTo(ex - px * halfThick, ey - py * halfThick);
      ctx.closePath();
      ctx.fill();
    }

    // 手绘飞溅黑墨点（克制 8 颗错落椭圆墨滴，1–2 颗微小朱红点缀）
    const splatCount = 8;
    for (let i = 0; i < splatCount; i++) {
      const ang = (i / splatCount) * TAU + 0.35 + (rng() - 0.5) * 0.42;
      const distMult = 1.32 + rng() * 0.32;
      const sx = Math.cos(ang) * valleyRx * distMult;
      const sy = Math.sin(ang) * valleyRy * distMult;
      const rxDot = (2.0 + rng() * 3.0) * (fontSize / 46);
      const ryDot = rxDot * (0.58 + rng() * 0.42);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(ang);
      ctx.fillStyle = (i === 1 || i === 5) ? bangColor : inkOrLight;
      ctx.beginPath();
      ctx.ellipse(0, 0, rxDot, ryDot, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // Layer 1A) 偏移 45° Ben-Day 黑色网点硬投影（远层，漫画网点层次）
    const dotOffX = Math.round(Number(opts.dotShadowOffX ?? 11));
    const dotOffY = Math.round(Number(opts.dotShadowOffY ?? 12));
    ctx.save();
    traceShoutPath(dotOffX, dotOffY);
    ctx.clip();
    drawHalftonePattern(
      ctx,
      {
        x: minX + dotOffX - 8,
        y: minY + dotOffY - 8,
        w: (maxX - minX) + 16,
        h: (maxY - minY) + 16,
      },
      {
        spacing: 7.5,
        radius: 2.35,
        color: onDark ? PALETTE.paperBright : PALETTE.ink,
        alpha: onDark ? 0.42 : 0.86,
        angleDeg: 45,
      },
    );
    ctx.restore();

    // Layer 1B) 偏移纯黑硬投影（近层，拉满破框立体感）
    const solidOffX = Math.round(Number(opts.shadowOffX ?? 6));
    const solidOffY = Math.round(Number(opts.shadowOffY ?? 6));
    traceShoutPath(solidOffX, solidOffY);
    ctx.fillStyle = PALETTE.ink;
    ctx.fill();

    // Layer 2) 外沿干净纯白隔离边（无论速度线密底还是暗网点底，气泡轮廓均极锐利剥离）
    traceShoutPath(0, 0);
    ctx.strokeStyle = PALETTE.paperBright;
    ctx.lineWidth = onDark ? 8.5 : 5.5;
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 8;
    ctx.stroke();

    // Layer 3) 100% 纯白漫画纸底 + 粗细起伏手绘感纯黑墨线轮廓
    traceShoutPath(0, 0);
    ctx.fillStyle = PALETTE.paperBright;
    ctx.fill();

    // 基础连贯黑框闭合尖刺顶点（保证每个尖角无缺口）
    traceShoutPath(0, 0);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3.8;
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 10;
    ctx.stroke();

    // 逐段叠画粗细起伏的手绘 G 笔墨线（内凹谷底略厚重、受光侧略利落）
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'miter';
    for (let i = 0; i < arcs.length; i++) {
      const seg = arcs[i];
      ctx.lineWidth = seg.strokeW;
      ctx.beginPath();
      ctx.moveTo(seg.a.x, seg.a.y);
      ctx.quadraticCurveTo(seg.ctrlX, seg.ctrlY, seg.b.x, seg.b.y);
      ctx.stroke();
    }

    // Layer 4) 零糊字漫画排版（严守 0 ctx.strokeText，大号纯黑宽距错落黑体 + 超大朱红倾斜炸出感叹号）
    ctx.font = fontStr;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.ink;
    for (const item of charLayouts) {
      ctx.save();
      ctx.translate(Math.round(offsetX + item.cx), Math.round(item.cy + 1));
      if (Math.abs(item.rotDeg) > 0.01) ctx.rotate(deg(item.rotDeg));
      ctx.scale(item.scale, item.scale);
      ctx.fillText(item.ch, 0, 0);
      ctx.restore();
    }

    // 超大饱和朱红 (#E53935) 倾斜矢量感叹号（带硬偏移纯黑底影，100% 锐利零 strokeText）
    for (const bp of bangPositions) {
      const bh = bangH * bp.scale;
      const topW = bh * 0.27;
      const botW = bh * 0.125;
      const barTop = -bh * 0.50;
      const barBot = bh * 0.14;
      const dotR = bh * 0.118;
      const dotY = bh * 0.36;

      const drawBangShape = (ox, oy, fillCol) => {
        ctx.fillStyle = fillCol;
        ctx.beginPath();
        ctx.moveTo(-topW * 0.52 + ox, barTop + oy);
        ctx.lineTo(topW * 0.52 + ox, barTop + oy);
        ctx.lineTo(botW * 0.54 + ox, barBot + oy);
        ctx.lineTo(-botW * 0.54 + ox, barBot + oy);
        ctx.closePath();
        ctx.fill();

        roundRectPath(ctx, -dotR + ox, dotY - dotR + oy, dotR * 2, dotR * 2, dotR * 0.36);
        ctx.fill();
      };

      ctx.save();
      ctx.translate(Math.round(offsetX + bp.cx), Math.round(bp.cy));
      ctx.rotate(deg(bp.rotDeg));
      // 1) 硬偏移纯黑底影（无描边糊字）
      drawBangShape(3.2, 3.2, PALETTE.ink);
      // 2) 饱和朱红实心炸出
      drawBangShape(0, 0, bangColor);
      ctx.restore();
    }

    ctx.restore();
    return {
      kind: 'shout-burst',
      cx,
      cy,
      rx: valleyRx,
      ry: valleyRy,
      w: Math.round(maxX - minX),
      h: Math.round(maxY - minY),
      text: label,
      bodyText,
      bangCount,
      bangColor,
      spikes: spikeCount,
    };
  }

  /**
   * 兼容别名（原 drawBurstBubble）：彻底废除红黄双层锯齿卖场星爆贴与糊字 strokeText，
   * 按语义路由至现代漫画强调体系（VS → drawMangaVsBadge；variant='shout' → drawMangaShoutBurst；其余 → drawMangaTag）。
   */
  function drawBurstBubble(ctx, cx, cy, text, opts = {}) {
    const label = String(text || '').trim();
    if (label.toUpperCase() === 'VS') {
      return drawMangaVsBadge(ctx, cx, cy, {
        text: label,
        shape: opts.shape || 'diamond',
        size: opts.size || (opts.rx ? Math.round(opts.rx * 0.85) : 52),
        rx: opts.rx,
        ry: opts.ry,
        fontSize: opts.fontSize || 38,
        fg: opts.fg || PALETTE.comicYellow,
        progress: opts.progress,
      });
    }
    const rawVar = String(opts.variant || 'ink-yellow').toLowerCase();
    if (rawVar === 'shout' || opts.shout === true) {
      return drawMangaShoutBurst(ctx, cx, cy, label, opts);
    }
    const mapped = rawVar === 'red' || rawVar === 'vermilion'
      ? 'red'
      : (rawVar === 'ink' || rawVar === 'black' || rawVar === 'ink-white' ? 'ink' : 'ink-yellow');
    return drawMangaTag(ctx, cx, cy, label, {
      ...opts,
      variant: mapped,
    });
  }

  /**
   * 漫画尖尾对话气泡（支持 tl/tr/bl/br/left/right 尖尾方向、白底粗黑框硬影、红/黄关键词高亮）。
   */
  function drawSpeechBubble(ctx, rect, textOrOpts, maybeOpts) {
    if (!rect || !(rect.w > 0 && rect.h > 0)) return null;
    const opts = typeof textOrOpts === 'string'
      ? {text: textOrOpts, ...(maybeOpts || {})}
      : (textOrOpts || {});
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;

    const {x, y, w, h} = rect;
    const r = Math.min(Number(opts.radius ?? 24), w * 0.35, h * 0.45);
    const tailDir = opts.tailDir || 'bl';
    const bg = opts.bg || PALETTE.paperBright;
    const sc = lerp(0.84, 1, outBack(p));
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;

    const traceBubble = (ox = 0, oy = 0) => {
      const bx = x + ox;
      const by = y + oy;
      roundRectPath(ctx, bx, by, w, h, r);
    };

    const tailTriangle = (ox = 0, oy = 0) => {
      const bx = x + ox;
      const by = y + oy;
      if (tailDir === 'br') {
        return [
          {x: bx + w - 48, y: by + h - 3},
          {x: bx + w - 12, y: by + h + 26},
          {x: bx + w - 22, y: by + h - 3},
        ];
      }
      if (tailDir === 'tl') {
        return [
          {x: bx + 24, y: by + 3},
          {x: bx + 12, y: by - 26},
          {x: bx + 50, y: by + 3},
        ];
      }
      if (tailDir === 'tr') {
        return [
          {x: bx + w - 50, y: by + 3},
          {x: bx + w - 12, y: by - 26},
          {x: bx + w - 24, y: by + 3},
        ];
      }
      if (tailDir === 'left') {
        return [
          {x: bx + 3, y: by + h * 0.42},
          {x: bx - 26, y: by + h * 0.56},
          {x: bx + 3, y: by + h * 0.68},
        ];
      }
      if (tailDir === 'right') {
        return [
          {x: bx + w - 3, y: by + h * 0.42},
          {x: bx + w + 26, y: by + h * 0.56},
          {x: bx + w - 3, y: by + h * 0.68},
        ];
      }
      // 默认 bl
      return [
        {x: bx + 24, y: by + h - 3},
        {x: bx + 12, y: by + h + 26},
        {x: bx + 50, y: by + h - 3},
      ];
    };

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(p * 1.8, 0, 1);
    ctx.translate(cx, cy);
    ctx.scale(sc, sc);
    ctx.translate(-cx, -cy);

    // 硬偏移黑影
    const shTail = tailTriangle(6, 6);
    traceBubble(6, 6);
    ctx.fillStyle = PALETTE.ink;
    ctx.fill();
    tracePolygon(ctx, shTail);
    ctx.fill();

    // 气泡主底与描边
    traceBubble(0, 0);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4.0;
    ctx.stroke();

    // 漫画尖尾（无缝覆盖接缝）
    const tail = tailTriangle(0, 0);
    tracePolygon(ctx, tail);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(tail[0].x, tail[0].y);
    ctx.lineTo(tail[1].x, tail[1].y);
    ctx.lineTo(tail[2].x, tail[2].y);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4.0;
    ctx.lineJoin = 'miter';
    ctx.stroke();

    // 顶部可选角标
    let textTop = y + 14;
    if (opts.eyebrow) {
      ctx.font = ui(15, 900);
      ctx.fillStyle = PALETTE.comicRed;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(String(opts.eyebrow), x + 22, y + 12);
      textTop += 22;
    }

    const fontSize = Number(opts.fontSize) || 24;
    const fontStr = ui(fontSize, 800);
    const lines = wrapText(ctx, opts.text || '', w - 40, fontStr, 3);
    const lineH = Math.round(fontSize * 1.32);
    const availH = y + h - textTop - 12;
    const startY = textTop + Math.max(0, (availH - lines.length * lineH) * 0.5) + lineH * 0.5;
    const hl = opts.highlight ? String(opts.highlight) : '';
    const hlColor = opts.highlightBg || PALETTE.comicYellow;

    ctx.font = fontStr;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach((ln, li) => {
      const lw = tw(ctx, ln, fontStr);
      const lx = x + (w - lw) * 0.5;
      const ly = startY + li * lineH;
      if (hl && ln.includes(hl)) {
        const idx = ln.indexOf(hl);
        const before = ln.slice(0, idx);
        const bx = lx + tw(ctx, before, fontStr);
        const bw = tw(ctx, hl, fontStr);
        ctx.fillStyle = hlColor;
        ctx.fillRect(bx - 4, ly - fontSize * 0.52, bw + 8, fontSize * 1.06);
      }
      ctx.fillStyle = PALETTE.ink;
      ctx.fillText(ln, lx, ly);
    });

    ctx.restore();
    return {x, y, w, h, tailDir};
  }

  /* ---------------- 7. 动态漫画分镜格系统（drawMangaPanels） ---------------- */

  /**
   * 计算 4 种真实漫画分镜版式的斜切多边形与内安全区：
   * - three-slash：横版三连斜切（左暗网点痛点格 / 中亮斜切破局格 / 右破框芽仔速度线格）；竖版自动转三段斜切连环
   * - before-after-split：斜切二分对比格（左暗痛点 vs 右亮反转）
   * - comic-grid-4：四格阶梯连环分镜（竖版 v34 黄金版式，横版呈 2×2 错位斜切格）
   * - hero-splash：大跨页爆点格 + 左上/左下角特写切格
   */
  function computeMangaLayout(bounds, layout = 'three-slash', opts = {}) {
    const {x, y, w, h} = bounds;
    const g = Number(opts.gutter) || 20;
    const portrait = opts.portrait !== undefined ? Boolean(opts.portrait) : (h > w * 1.05);
    const kind = PANEL_LAYOUTS.includes(layout) ? layout : 'three-slash';
    const panels = [];

    const pushPanel = (id, role, poly, theme = 'light', extra = {}) => {
      const bbox = polygonBounds(poly);
      const pad = Number(opts.innerPad) || 20;
      // 计算严格内接于斜切四边形的安全矩形，确保文字/卡片绝不被斜切边框裁切
      let innerX = bbox.x + pad;
      let innerRight = bbox.x + bbox.w - pad;
      let innerY = bbox.y + pad;
      let innerBottom = bbox.y + bbox.h - pad;
      if (poly.length === 4) {
        innerX = Math.max(poly[0].x, poly[3].x) + pad;
        innerRight = Math.min(poly[1].x, poly[2].x) - pad;
        innerY = Math.max(poly[0].y, poly[1].y) + pad;
        innerBottom = Math.min(poly[3].y, poly[2].y) - pad;
      }
      const inner = {
        x: innerX,
        y: innerY,
        w: Math.max(40, innerRight - innerX),
        h: Math.max(40, innerBottom - innerY),
      };
      panels.push({id, role, poly, bbox, inner, theme, ...extra});
    };

    if (kind === 'three-slash') {
      if (!portrait) {
        // 横版经典三连斜切（精准对标视觉锚点第 2 格！）
        const s1Top = x + w * 0.355;
        const s1Bot = x + w * 0.285;
        const s2Top = x + w * 0.675;
        const s2Bot = x + w * 0.605;
        const hg = g * 0.55;

        pushPanel('P1', 'pain', [
          {x, y},
          {x: s1Top - hg, y},
          {x: s1Bot - hg, y: y + h},
          {x, y: y + h},
        ], 'dark', {slashAngle: -8});

        pushPanel('P2', 'twist', [
          {x: s1Top + hg, y},
          {x: s2Top - hg, y},
          {x: s2Bot - hg, y: y + h},
          {x: s1Bot + hg, y: y + h},
        ], 'tone', {slashAngle: -8});

        pushPanel('P3', 'hero', [
          {x: s2Top + hg, y},
          {x: x + w, y},
          {x: x + w, y: y + h},
          {x: s2Bot + hg, y: y + h},
        ], 'speedline', {slashAngle: -8});
      } else {
        // 竖版三段斜切连环分镜
        const y1L = y + h * 0.30;
        const y1R = y + h * 0.25;
        const y2L = y + h * 0.59;
        const y2R = y + h * 0.64;
        const hg = g * 0.55;

        pushPanel('P1', 'pain', [
          {x, y},
          {x: x + w, y},
          {x: x + w, y: y1R - hg},
          {x, y: y1L - hg},
        ], 'dark');

        pushPanel('P2', 'twist', [
          {x, y: y1L + hg},
          {x: x + w, y: y1R + hg},
          {x: x + w, y: y2R - hg},
          {x, y: y2L - hg},
        ], 'tone');

        pushPanel('P3', 'hero', [
          {x, y: y2L + hg},
          {x: x + w, y: y2R + hg},
          {x: x + w, y: y + h},
          {x, y: y + h},
        ], 'speedline');
      }
    } else if (kind === 'before-after-split') {
      if (!portrait) {
        const sTop = x + w * 0.525;
        const sBot = x + w * 0.445;
        const hg = g * 0.6;
        pushPanel('P1', 'before', [
          {x, y},
          {x: sTop - hg, y},
          {x: sBot - hg, y: y + h},
          {x, y: y + h},
        ], 'dark');
        pushPanel('P2', 'after', [
          {x: sTop + hg, y},
          {x: x + w, y},
          {x: x + w, y: y + h},
          {x: sBot + hg, y: y + h},
        ], 'speedline');
      } else {
        const yL = y + h * 0.46;
        const yR = y + h * 0.52;
        const hg = g * 0.6;
        pushPanel('P1', 'before', [
          {x, y},
          {x: x + w, y},
          {x: x + w, y: yR - hg},
          {x, y: yL - hg},
        ], 'dark');
        pushPanel('P2', 'after', [
          {x, y: yL + hg},
          {x: x + w, y: yR + hg},
          {x: x + w, y: y + h},
          {x, y: y + h},
        ], 'speedline');
      }
    } else if (kind === 'comic-grid-4') {
      if (portrait) {
        // 3:4 竖版黄金四格阶梯分镜：顶宽导语格 → 中排左暗斜切 + 右亮斜切 → 底宽爆点破框格
        const r1L = y + h * 0.235;
        const r1R = y + h * 0.205;
        const r2L = y + h * 0.565;
        const r2R = y + h * 0.595;
        const midTop = x + w * 0.475;
        const midBot = x + w * 0.425;
        const hg = g * 0.52;

        pushPanel('P1', 'intro', [
          {x, y},
          {x: x + w, y},
          {x: x + w, y: r1R - hg},
          {x, y: r1L - hg},
        ], 'dark');

        const midY1 = lerp(r1L + hg, r1R + hg, 0.475);
        const midY2 = lerp(r2L - hg, r2R - hg, 0.425);

        pushPanel('P2', 'step-a', [
          {x, y: r1L + hg},
          {x: midTop - hg, y: midY1},
          {x: midBot - hg, y: midY2},
          {x, y: r2L - hg},
        ], 'tone');

        pushPanel('P3', 'step-b', [
          {x: midTop + hg, y: midY1},
          {x: x + w, y: r1R + hg},
          {x: x + w, y: r2R - hg},
          {x: midBot + hg, y: midY2},
        ], 'light');

        pushPanel('P4', 'climax', [
          {x, y: r2L + hg},
          {x: x + w, y: r2R + hg},
          {x: x + w, y: y + h},
          {x, y: y + h},
        ], 'speedline');
      } else {
        // 横版 2×2 错位斜切四格漫画
        const midY = y + h * 0.48;
        const tCutTop = x + w * 0.45;
        const tCutBot = x + w * 0.41;
        const bCutTop = x + w * 0.59;
        const bCutBot = x + w * 0.55;
        const hg = g * 0.52;

        pushPanel('P1', 'step-1', [
          {x, y},
          {x: tCutTop - hg, y},
          {x: tCutBot - hg, y: midY - hg},
          {x, y: midY - hg},
        ], 'dark');

        pushPanel('P2', 'step-2', [
          {x: tCutTop + hg, y},
          {x: x + w, y},
          {x: x + w, y: midY - hg},
          {x: tCutBot + hg, y: midY - hg},
        ], 'tone');

        pushPanel('P3', 'step-3', [
          {x, y: midY + hg},
          {x: bCutTop - hg, y: midY + hg},
          {x: bCutBot - hg, y: y + h},
          {x, y: y + h},
        ], 'light');

        pushPanel('P4', 'climax', [
          {x: bCutTop + hg, y: midY + hg},
          {x: x + w, y: midY + hg},
          {x: x + w, y: y + h},
          {x: bCutBot + hg, y: y + h},
        ], 'speedline');
      }
    } else {
      // hero-splash：大跨页爆点格 + 左上特写小格
      pushPanel('P1', 'splash', [
        {x, y},
        {x: x + w, y},
        {x: x + w, y: y + h},
        {x, y: y + h},
      ], 'speedline');
      const iw = Math.round(w * (portrait ? 0.44 : 0.30));
      const ih = Math.round(h * (portrait ? 0.24 : 0.34));
      const ix = x + 28;
      const iy = y + 28;
      pushPanel('P2', 'inset', [
        {x: ix, y: iy},
        {x: ix + iw, y: iy},
        {x: ix + iw - 18, y: iy + ih},
        {x: ix, y: iy + ih},
      ], 'dark', {isInset: true});
    }

    return {layout: kind, bounds, portrait, panels};
  }

  /**
   * 绘制动态漫画分镜格组：支持逐格漫画弹入、自动按格主题铺网点/速度线底纹、回调格内内容渲染并粗黑收边。
   */
  function drawMangaPanels(ctx, bounds, opts = {}) {
    const layoutInfo = computeMangaLayout(bounds, opts.layout || 'three-slash', opts);
    const borderW = Number(opts.borderWidth) || PANEL_BORDER_WIDTH;
    const t = Number(opts.t) || 0;
    const panelSpecs = Array.isArray(opts.panels) ? opts.panels : [];
    const globalP = clamp(opts.progress ?? 1, 0, 1);

    layoutInfo.panels.forEach((panel, idx) => {
      const spec = panelSpecs[idx] || {};
      const stagger = opts.stagger ?? 0.14;
      const localP = spec.progress !== undefined
        ? clamp(spec.progress, 0, 1)
        : clamp((globalP - idx * stagger) / Math.max(0.25, 1 - idx * stagger * 0.6), 0, 1);
      if (localP <= 0.005) return;

      const theme = spec.theme || panel.theme || 'light';
      const ease = outC(localP);
      const popSc = lerp(0.92, 1, outBack(localP));
      const slideY = (1 - ease) * (idx % 2 === 0 ? -24 : 24);
      const {cx, cy} = panel.bbox;

      ctx.save();
      ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(localP * 2.4, 0, 1);
      ctx.translate(cx, cy + slideY);
      ctx.scale(popSc, popSc);
      ctx.translate(-cx, -cy);

      // 特写内嵌格带硬白外隔离边 + 黑阴影
      if (panel.isInset) {
        ctx.save();
        ctx.translate(7, 7);
        tracePolygon(ctx, panel.poly);
        ctx.fillStyle = PALETTE.ink;
        ctx.fill();
        ctx.restore();
      } else if (spec.shadow !== false) {
        ctx.save();
        ctx.translate(5, 5);
        tracePolygon(ctx, panel.poly);
        ctx.fillStyle = 'rgba(17, 19, 24, 0.16)';
        ctx.fill();
        ctx.restore();
      }

      // 1) 格底填充 + 真实漫画网点 / 速度线质感
      ctx.save();
      tracePolygon(ctx, panel.poly);
      if (theme === 'dark') {
        ctx.fillStyle = spec.bg || PALETTE.charcoal;
      } else if (theme === 'tone') {
        ctx.fillStyle = spec.bg || PALETTE.paper;
      } else if (theme === 'red') {
        ctx.fillStyle = spec.bg || PALETTE.comicRed;
      } else if (theme === 'yellow') {
        ctx.fillStyle = spec.bg || PALETTE.comicYellow;
      } else {
        ctx.fillStyle = spec.bg || PALETTE.paperBright;
      }
      ctx.fill();
      ctx.clip();

      if (theme === 'dark') {
        // 暗痛点格：45° 浅色网点 + 斜向压迫线条
        drawHalftonePattern(ctx, panel.poly, {
          spacing: 12,
          radius: 2.8,
          minRadius: 1.1,
          maxRadius: 3.6,
          color: '#E6E2D8',
          alpha: 0.24,
          mode: 'gradient-bottom',
        });
        drawSpeedLines(ctx, panel.bbox.cx, panel.bbox.cy, {
          kind: 'diagonal',
          rect: panel.bbox,
          angleDeg: -58,
          count: 34,
          color: PALETTE.ink,
          alpha: 0.34,
          t,
          seed: 211 + idx * 31,
        });
      } else if (theme === 'tone') {
        // 中间破局格：浅灰网点边晕 + 中心提亮斜向速度线
        drawHalftonePattern(ctx, panel.poly, {
          spacing: 13,
          radius: 2.3,
          minRadius: 0.7,
          maxRadius: 3.1,
          color: PALETTE.ink,
          alpha: 0.15,
          mode: 'radial-edge',
        });
        drawSpeedLines(ctx, panel.bbox.cx, panel.bbox.cy, {
          kind: 'radial',
          innerRx: panel.bbox.w * 0.28,
          innerRy: panel.bbox.h * 0.28,
          outerR: Math.hypot(panel.bbox.w, panel.bbox.h) * 0.75,
          count: 52,
          thickness: 2.1,
          color: PALETTE.ink,
          alpha: 0.28,
          t,
          seed: 317 + idx * 29,
        });
      } else if (theme === 'speedline') {
        // 主角/破局爆点格：高对比放射集中速度线（中心清晰留白托主角）
        const focusX = spec.focusX ?? panel.bbox.cx;
        const focusY = spec.focusY ?? panel.bbox.cy;
        drawSpeedLines(ctx, focusX, focusY, {
          kind: 'radial',
          innerRx: spec.innerRx ?? panel.bbox.w * 0.24,
          innerRy: spec.innerRy ?? panel.bbox.h * 0.24,
          outerR: Math.hypot(panel.bbox.w, panel.bbox.h) * 0.85,
          count: spec.speedCount ?? 86,
          thickness: spec.speedThickness ?? 3.2,
          color: PALETTE.ink,
          alpha: spec.speedAlpha ?? 0.88,
          t,
          seed: 521 + idx * 37,
        });
      } else if (theme === 'light') {
        // 浅亮信息格：极淡顶部网点条纹，保证正文超高对比度
        drawHalftonePattern(ctx, panel.poly, {
          spacing: 14,
          radius: 2.0,
          minRadius: 0.5,
          maxRadius: 2.4,
          color: PALETTE.toneMid,
          alpha: 0.18,
          mode: 'gradient-top',
        });
      }

      // 2) 调用格内自定义内容（被严格裁切在斜切分镜格内）
      if (typeof spec.render === 'function') {
        spec.render(ctx, panel, localP);
      } else if (typeof opts.renderPanel === 'function') {
        opts.renderPanel(ctx, panel, idx, localP);
      }

      ctx.restore();

      // 3) 4.5–5px 纯墨黑粗硬分镜边框（特写内嵌格先铺一圈白隔离边）
      if (panel.isInset) {
        tracePolygon(ctx, panel.poly);
        ctx.strokeStyle = PALETTE.paperBright;
        ctx.lineWidth = borderW + 6;
        ctx.lineJoin = 'miter';
        ctx.stroke();
      }
      tracePolygon(ctx, panel.poly);
      ctx.strokeStyle = spec.borderColor || PALETTE.ink;
      ctx.lineWidth = borderW;
      ctx.lineJoin = 'miter';
      ctx.miterLimit = 6;
      ctx.stroke();

      ctx.restore();
    });

    return layoutInfo;
  }

  /* ---------------- 8. 粗墨线手绘漫画道具（drawMangaProps 及独立原语） ---------------- */

  /** 断裂重铁链 + 火星四溅（支持咔嚓崩裂脉冲与铁屑飞溅，经典痛点/打破束缚漫画道具）。 */
  function drawBrokenChain(ctx, rect, opts = {}) {
    const cx = rect.x + rect.w * 0.5;
    const cy = rect.y + rect.h * 0.5;
    const sc = Math.min(rect.w, rect.h) / 260;
    const p = clamp(opts.progress ?? 1, 0, 1);
    const t = Number(opts.t) || 0;
    const snap = clamp((p - 0.18) / 0.52, 0, 1);
    const split = lerp(2, 28, outBack(snap));
    const tremor = Math.sin(t * 9.5) * (snap < 0.85 ? 2.2 : 0.7);

    ctx.save();
    ctx.translate(cx, cy + tremor);
    ctx.rotate(deg(opts.angleDeg ?? -42));
    ctx.scale(sc, sc);

    const drawLink = (lx, ly, w, h, rot = 0) => {
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rot);
      roundRectPath(ctx, -w * 0.5, -h * 0.5, w, h, h * 0.45);
      ctx.fillStyle = '#5D6472';
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = PALETTE.ink;
      ctx.stroke();
      // 内镂空孔
      roundRectPath(ctx, -w * 0.24, -h * 0.18, w * 0.48, h * 0.36, h * 0.18);
      ctx.fillStyle = opts.bg || PALETTE.charcoal;
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = PALETTE.ink;
      ctx.stroke();
      // 漫画白色高光条
      ctx.strokeStyle = PALETTE.paperBright;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-w * 0.32, -h * 0.28);
      ctx.lineTo(w * 0.14, -h * 0.28);
      ctx.stroke();
      ctx.restore();
    };

    // 左侧链段（崩断回弹）
    drawLink(-86 - split * 0.75, -snap * 2, 82, 46, -0.05 - snap * 0.08);
    drawLink(-34 - split, 2, 68, 42, 0.08 + snap * 0.12);
    // 右侧链段（崩断回弹）
    drawLink(34 + split, -2, 68, 42, -0.08 - snap * 0.12);
    drawLink(86 + split * 0.75, snap * 2, 82, 46, 0.05 + snap * 0.08);

    // 断裂处漫画白/黄火星与折裂线（随 t 轻微脉动）
    const sparkPulse = 1 + Math.sin(t * 7.2) * 0.08;
    ctx.strokeStyle = PALETTE.paperBright;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    const rays = [
      [-10, -24, -22, -52],
      [8, -26, 20, -56],
      [-12, 24, -26, 52],
      [10, 22, 24, 54],
      [0, -30, 0, -64],
    ];
    for (const [x0, y0, x1, y1] of rays) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1 * sparkPulse, y1 * sparkPulse);
      ctx.stroke();
    }

    // 飞溅金属碎块（3 颗确定性碎块）
    if (snap > 0.2) {
      const fly = outC(snap) * 34;
      const shards = [
        [-24 - fly * 0.5, -38 - fly * 0.7, 9, PALETTE.comicYellow],
        [28 + fly * 0.6, -34 - fly * 0.5, 8, PALETTE.comicRed],
        [-18 - fly * 0.4, 40 + fly * 0.6, 8, PALETTE.paperBright],
      ];
      for (const [sx, sy, sr, col] of shards) {
        ctx.fillStyle = col;
        ctx.strokeStyle = PALETTE.ink;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sx, sy - sr);
        ctx.lineTo(sx + sr * 0.9, sy + sr * 0.2);
        ctx.lineTo(sx - sr * 0.7, sy + sr * 0.7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // 断裂中心小闪光块
    const starSc = (0.88 + 0.14 * Math.sin(t * 6.4)) * lerp(0.5, 1, outC(snap));
    ctx.save();
    ctx.scale(starSc, starSc);
    ctx.fillStyle = PALETTE.comicYellow;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(9, -5);
    ctx.lineTo(22, 0);
    ctx.lineTo(9, 6);
    ctx.lineTo(0, 21);
    ctx.lineTo(-9, 6);
    ctx.lineTo(-22, 0);
    ctx.lineTo(-9, -5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    return {kind: 'broken-chain', cx, cy};
  }

  /** 粗黑描边漫画黄大闪电（支持劈落动态 + 末梢电弧闪击，破局/反转核心视觉符号）。 */
  function drawComicLightning(ctx, rect, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;
    const t = Number(opts.t) || 0;
    const {x, y, w, h} = rect;
    const pts = [
      {x: x + w * 0.56, y: y},
      {x: x + w * 0.94, y: y},
      {x: x + w * 0.52, y: y + h * 0.44},
      {x: x + w * 0.84, y: y + h * 0.44},
      {x: x + w * 0.14, y: y + h},
      {x: x + w * 0.36, y: y + h * 0.56},
      {x: x + w * 0.08, y: y + h * 0.56},
    ];

    ctx.save();
    ctx.translate(x + w * 0.5, y + h * 0.5);
    const sc = lerp(0.65, 1, outBack(p)) * (1 + Math.sin(t * 8.5) * 0.018);
    ctx.scale(sc, sc);
    ctx.translate(-(x + w * 0.5), -(y + h * 0.5));

    // 硬黑投影
    ctx.save();
    ctx.translate(6, 7);
    tracePolygon(ctx, pts);
    ctx.fillStyle = PALETTE.ink;
    ctx.fill();
    ctx.restore();

    tracePolygon(ctx, pts);
    ctx.fillStyle = opts.fill || PALETTE.comicYellow;
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = Number(opts.lineWidth) || 5.0;
    ctx.lineJoin = 'miter';
    ctx.stroke();

    // 内部高亮漫画白边
    ctx.strokeStyle = PALETTE.paperBright;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.58, y + h * 0.08);
    ctx.lineTo(x + w * 0.24, y + h * 0.48);
    ctx.stroke();

    // 劈落末梢漫画电弧折线（可选，默认开启）
    if (opts.crackle !== false && p >= 0.55) {
      const tipX = x + w * 0.14;
      const tipY = y + h;
      const jit = Math.sin(t * 10.5) * 3;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(tipX - 6, tipY - 4);
      ctx.lineTo(tipX - 24, tipY + 10 + jit);
      ctx.moveTo(tipX + 10, tipY - 6);
      ctx.lineTo(tipX + 28, tipY + 6 - jit);
      ctx.stroke();
    }

    ctx.restore();
    return {kind: 'lightning', x, y, w, h};
  }

  /** 倾斜粗黑框漫画打勾清单卡（对标视觉锚点中间格）。 */
  function drawComicChecklist(ctx, rect, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;
    const {x, y, w, h} = rect;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const tilt = deg(opts.tiltDeg ?? -8);
    const items = Array.isArray(opts.items) && opts.items.length
      ? opts.items
      : ['拆掉无效铺垫', '3 秒甩出反转', '动作直接落地'];
    const sc = lerp(0.84, 1, outBack(p));

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    ctx.scale(sc, sc);
    ctx.translate(-cx, -cy);

    // 偏移纯黑硬阴影
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(x + 9, y + 10, w, h);

    // 白底漫画卡
    ctx.fillStyle = PALETTE.paperBright;
    ctx.fillRect(x, y, w, h);

    // 底部极浅网点装饰条
    drawHalftonePattern(ctx, {x, y: y + h - 34, w, h: 34}, {
      spacing: 10,
      radius: 2.1,
      color: PALETTE.ink,
      alpha: 0.14,
    });

    // 顶部粗黑标签条（可选）
    let rowTop = y + 26;
    if (opts.header) {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(x, y, w, 40);
      ctx.font = ui(20, 900);
      ctx.fillStyle = PALETTE.comicYellow;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(opts.header), x + 18, y + 21);
      rowTop = y + 58;
    }

    // 粗黑卡外框
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 5.0;
    ctx.strokeRect(x, y, w, h);

    const availH = y + h - rowTop - 22;
    const rowStep = availH / Math.max(1, items.length);
    const showText = opts.showText !== false;

    items.forEach((it, idx) => {
      const ry = rowTop + idx * rowStep + rowStep * 0.5;
      const checkX = x + 26;
      const isChecked = typeof it === 'object' ? it.checked !== false : true;
      const label = typeof it === 'object' ? (it.text || '') : String(it);
      const isHot = typeof it === 'object' ? Boolean(it.accent) : idx === items.length - 1;

      // 粗漫画勾号
      ctx.strokeStyle = isHot ? PALETTE.comicRed : PALETTE.ink;
      ctx.lineWidth = 6.0;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      if (isChecked) {
        ctx.moveTo(checkX, ry);
        ctx.lineTo(checkX + 10, ry + 11);
        ctx.lineTo(checkX + 27, ry - 12);
      } else {
        ctx.moveTo(checkX, ry - 9);
        ctx.lineTo(checkX + 20, ry + 11);
        ctx.moveTo(checkX + 20, ry - 9);
        ctx.lineTo(checkX, ry + 11);
      }
      ctx.stroke();

      if (showText && label) {
        const fs = clamp(Math.round(w * 0.088), 20, 28);
        ctx.font = ui(fs, 800);
        ctx.fillStyle = PALETTE.ink;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, checkX + 42, ry + 1);
      } else {
        // 极简漫画横杠线条
        ctx.fillStyle = PALETTE.ink;
        ctx.fillRect(checkX + 42, ry - 5, w - 92, 10);
      }
    });

    ctx.restore();
    return {kind: 'checklist', x, y, w, h, count: items.length};
  }

  /** 漫画感叹号 / 问号冲击标（!! / ?，采用硬偏移双层实心套印，零 strokeText）。 */
  function drawComicImpactMark(ctx, cx, cy, kind = 'exclamation', opts = {}) {
    const text = opts.text || (kind === 'question' ? '?' : '!!');
    const size = Number(opts.size) || 68;
    const fill = opts.fill || (kind === 'question' ? PALETTE.comicYellow : PALETTE.comicRed);
    const shadowColor = opts.shadowColor || PALETTE.ink;
    const tilt = deg(opts.tiltDeg ?? 8);

    ctx.save();
    ctx.translate(Math.round(cx), Math.round(cy));
    ctx.rotate(tilt);
    ctx.font = latinItalic(size, 900);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 硬偏移实心套印投影（零描边糊字）
    ctx.fillStyle = shadowColor;
    ctx.fillText(text, 5, 5);

    ctx.fillStyle = fill;
    ctx.fillText(text, 0, 0);
    ctx.restore();
    return {kind, cx, cy, text};
  }

  /** 漫画流程步骤卡（编号斜切黑标 + 粗框 + 网点硬影）。 */
  function drawMangaStepCard(ctx, rect, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;
    const {x, y, w, h} = rect;
    const num = String(opts.num || '01');
    const title = String(opts.title || '核心步骤');
    const desc = String(opts.desc || '');
    const accent = opts.accent || PALETTE.comicRed;
    const dark = Boolean(opts.dark);

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(p * 2, 0, 1);

    // 偏移网点硬影
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(x + 7, y + 7, w, h);

    // 卡体
    ctx.fillStyle = dark ? PALETTE.charcoal : PALETTE.paperBright;
    ctx.fillRect(x, y, w, h);

    if (dark) {
      drawHalftonePattern(ctx, {x, y, w, h}, {
        spacing: 11, radius: 2.3, color: '#EAE6DC', alpha: 0.18, mode: 'gradient-bottom',
      });
    }

    // 顶部斜切编号徽章
    const tagW = 72;
    const tagH = 38;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + tagW + 14, y);
    ctx.lineTo(x + tagW, y + tagH);
    ctx.lineTo(x, y + tagH);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.font = latin(22, 900);
    ctx.fillStyle = accent === PALETTE.comicYellow ? PALETTE.ink : PALETTE.paperBright;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(num, x + tagW * 0.48, y + tagH * 0.52);

    // 粗黑主外框
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4.5;
    ctx.strokeRect(x, y, w, h);

    // 标题与正文
    const titleSize = Number(opts.titleSize) || clamp(Math.round(w * 0.085), 24, 34);
    ctx.font = ui(titleSize, 900);
    ctx.fillStyle = dark ? PALETTE.paperBright : PALETTE.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, x + tagW + 24, y + tagH * 0.56);

    if (desc) {
      const descSize = Number(opts.descSize) || clamp(Math.round(w * 0.062), 19, 24);
      const dFont = ui(descSize, 700);
      const lines = wrapText(ctx, desc, w - 36, dFont, 3);
      ctx.font = dFont;
      ctx.fillStyle = dark ? '#E2DFD6' : PALETTE.charcoal;
      ctx.textBaseline = 'top';
      lines.forEach((ln, li) => {
        ctx.fillText(ln, x + 18, y + tagH + 16 + li * Math.round(descSize * 1.36));
      });
    }

    ctx.restore();
    return {kind: 'step-card', x, y, w, h, num};
  }

  /** 高对比黑白网点 + 红黄撞色数据对比条（contrast-bars）。 */
  function drawMangaContrastBars(ctx, rect, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;
    const {x, y, w, h} = rect;
    const items = Array.isArray(opts.items) && opts.items.length
      ? opts.items
      : [
          {label: '平铺直叙', value: 28, text: '28%', tone: 'gray'},
          {label: '反常识破局', value: 89, text: '89%', tone: 'red'},
        ];
    const maxVal = Math.max(100, ...items.map((it) => Number(it.value) || 0));

    ctx.save();
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(x + 7, y + 7, w, h);
    ctx.fillStyle = PALETTE.paperBright;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4.5;
    ctx.strokeRect(x, y, w, h);

    let topY = y + 20;
    if (opts.title) {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(x, y, w, 40);
      ctx.font = ui(20, 900);
      ctx.fillStyle = PALETTE.paperBright;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(opts.title), x + 16, y + 21);
      topY = y + 54;
    }

    const rowH = (y + h - topY - 16) / Math.max(1, items.length);
    const barLeft = x + 20;
    const barW = w - 40;

    items.forEach((it, idx) => {
      const ry = topY + idx * rowH;
      const val = clamp((Number(it.value) || 0) / maxVal, 0, 1) * outC(p);
      const trackY = ry + 32;
      const trackH = clamp(Math.round(rowH * 0.42), 22, 34);

      ctx.font = ui(20, 800);
      ctx.fillStyle = PALETTE.ink;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(String(it.label || ''), barLeft, ry + 4);

      ctx.font = latin(22, 900);
      ctx.fillStyle = it.tone === 'red' ? PALETTE.comicRed : (it.tone === 'yellow' ? PALETTE.comicYellowDeep : PALETTE.charcoal);
      ctx.textAlign = 'right';
      ctx.fillText(String(it.text || `${it.value}%`), barLeft + barW, ry + 2);

      // 轨道底框
      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(barLeft, trackY, barW, trackH);

      // 实心或网点进度条
      const fillW = Math.max(8, Math.round(barW * val));
      if (it.tone === 'red') {
        ctx.fillStyle = PALETTE.comicRed;
        ctx.fillRect(barLeft, trackY, fillW, trackH);
      } else if (it.tone === 'yellow') {
        ctx.fillStyle = PALETTE.comicYellow;
        ctx.fillRect(barLeft, trackY, fillW, trackH);
      } else {
        ctx.fillStyle = PALETTE.toneGray;
        ctx.fillRect(barLeft, trackY, fillW, trackH);
        drawHalftonePattern(ctx, {x: barLeft, y: trackY, w: fillW, h: trackH}, {
          spacing: 8, radius: 1.9, color: PALETTE.ink, alpha: 0.45,
        });
      }

      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3.2;
      ctx.strokeRect(barLeft, trackY, barW, trackH);
    });

    ctx.restore();
    return {kind: 'contrast-bars', x, y, w, h, count: items.length};
  }

  /**
   * 无底大字印刷拟声词（咔嚓! / 啪! / 一击! / BANG!）。
   * - 去掉锯齿底框与粗 strokeText，直接用大号斜体锐利印刷粗体字压在速度线/留白上；
   * - 采用漫画印刷套色式「硬偏移双层实心字错位投影」（先画 +3~4px 硬偏移实心底字，再画前景主色实心字），
   *   保证汉字笔画中宫完全通透、100% 锐利可读。
   */
  function drawMangaSfxStamp(ctx, cx, cy, text, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;
    const t = Number(opts.t) || 0;
    const label = String(text || 'BANG!');
    const isAscii = /^[\x20-\x7E]+$/.test(label);
    const size = Math.round(Number(opts.size) || 52);
    const onDark = Boolean(opts.onDark);
    const tilt = deg((opts.tiltDeg ?? -7) + (opts.wobble ? Math.sin(t * 6.0) * 0.6 : 0));
    const sc = lerp(0.74, 1, outBack(p));
    const fontStr = isAscii ? latinItalic(size, 900) : dispItalic(size, 900);

    // 亮底/暗底高对比双层实心套印配色（避免亮底黄字低对比，严禁任何 strokeText）
    let fg = opts.fill;
    let shadowColor = opts.shadowColor;
    if (onDark) {
      fg = fg || PALETTE.comicYellow;
      shadowColor = shadowColor || PALETTE.ink;
    } else if (fg === PALETTE.comicYellow && !shadowColor) {
      // 亮底传入默认漫画黄时，转为「纯墨黑前景 + 漫画黄错位套印」确保极高可读性
      fg = PALETTE.ink;
      shadowColor = PALETTE.comicYellow;
    } else {
      fg = fg || PALETTE.ink;
      shadowColor = shadowColor || (fg === PALETTE.comicRed ? PALETTE.ink : PALETTE.comicRed);
    }

    const offX = Number(opts.shadowOffX ?? (size >= 52 ? 4 : 3.5));
    const offY = Number(opts.shadowOffY ?? (size >= 52 ? 4 : 3.5));

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(p * 2.5, 0, 1);
    ctx.translate(Math.round(cx), Math.round(cy));
    ctx.rotate(tilt);
    ctx.scale(sc, sc);
    ctx.font = fontStr;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 两侧极简漫画印刷速度尾杠（可选，不贴近笔画边缘）
    if (opts.streaks) {
      const lw = tw(ctx, label, fontStr) * 0.56 + 10;
      const streakColor = onDark ? PALETTE.paperBright : PALETTE.ink;
      ctx.strokeStyle = streakColor;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(-lw - 22, -size * 0.16);
      ctx.lineTo(-lw - 4, -size * 0.12);
      ctx.moveTo(-lw - 16, size * 0.08);
      ctx.lineTo(-lw - 4, size * 0.10);
      ctx.moveTo(lw + 4, -size * 0.10);
      ctx.lineTo(lw + 18, -size * 0.14);
      ctx.moveTo(lw + 4, size * 0.12);
      ctx.lineTo(lw + 22, size * 0.16);
      ctx.stroke();
    }

    // 1) 硬偏移实心错位套印底字
    ctx.fillStyle = shadowColor;
    ctx.fillText(label, offX, offY);

    // 2) 前景主色实心字（零 strokeText，笔画中宫 100% 通透）
    ctx.fillStyle = fg;
    ctx.fillText(label, 0, 0);

    ctx.restore();
    return {kind: 'sfx-stamp', cx, cy, text: label, fg, shadowColor, onDark};
  }

  /** 漫画灵感卡（带动态速度尾迹与斜切标签，适合连环拾取/入箱分镜）。 */
  function drawMangaIdeaCard(ctx, rect, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;
    const {x, y, w, h} = rect;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const tilt = deg(opts.tiltDeg ?? -4);
    const accent = opts.accent || PALETTE.comicRed;
    const tag = String(opts.tag || 'HOOK');
    const title = String(opts.title || '爆款开头');
    const sub = String(opts.sub || '');
    const sc = lerp(0.80, 1, outBack(p));

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(p * 2.2, 0, 1);

    // 动态飞行速度尾迹（在卡片后方画出 4 条斜向墨线速度尾）
    const trail = clamp(opts.trail ?? 0, 0, 1);
    if (trail > 0.05) {
      const dx = Number(opts.trailDirX ?? -1);
      const dy = Number(opts.trailDirY ?? -0.35);
      const len = (50 + w * 0.38) * trail;
      ctx.save();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const off = (i - 1.5) * (h * 0.22);
        ctx.lineWidth = i % 2 === 0 ? 5 : 3;
        ctx.beginPath();
        ctx.moveTo(cx + dx * (w * 0.45), cy + off + dy * 18);
        ctx.lineTo(cx + dx * (w * 0.45 + len * (0.75 + (i % 2) * 0.25)), cy + off + dy * (18 + len * 0.4));
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    ctx.scale(sc, sc);
    ctx.translate(-cx, -cy);

    // 偏移硬黑投影
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(x + 8, y + 8, w, h);

    // 亮白漫画卡体
    ctx.fillStyle = PALETTE.paperBright;
    ctx.fillRect(x, y, w, h);

    // 右侧微网点装饰带
    drawHalftonePattern(ctx, {x: x + w - 54, y, w: 54, h}, {
      spacing: 9, radius: 1.9, color: PALETTE.ink, alpha: 0.14, mode: 'gradient-right',
    });

    // 顶部撞色标签带
    const headH = Math.min(44, Math.round(h * 0.32));
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, w, headH);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4.2;
    ctx.strokeRect(x, y, w, h);
    ctx.beginPath();
    ctx.moveTo(x, y + headH);
    ctx.lineTo(x + w, y + headH);
    ctx.stroke();

    // 标签字
    ctx.font = latin(clamp(Math.round(headH * 0.56), 18, 24), 900);
    ctx.fillStyle = accent === PALETTE.comicYellow ? PALETTE.ink : PALETTE.paperBright;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, x + 16, y + headH * 0.52);

    // 卡片大标题
    const titleSize = Number(opts.titleSize) || clamp(Math.round(w * 0.105), 24, 34);
    ctx.font = disp(titleSize, 900);
    ctx.fillStyle = PALETTE.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const bodyMid = y + headH + (h - headH) * (sub ? 0.38 : 0.52);
    ctx.fillText(title, x + 18, bodyMid);

    if (sub) {
      ctx.font = ui(clamp(Math.round(titleSize * 0.65), 17, 22), 700);
      ctx.fillStyle = PALETTE.charcoal;
      ctx.fillText(sub, x + 18, y + headH + (h - headH) * 0.74);
    }

    ctx.restore();
    return {kind: 'idea-card', x, y, w, h, tag, title};
  }

  /** 漫画声波爆表器（高对比黑白网点音柱 + 红黄峰值爆破，适合「口喷就行!」等语音输入镜）。 */
  function drawMangaSoundMeter(ctx, rect, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;
    const t = Number(opts.t) || 0;
    const {x, y, w, h} = rect;
    const bars = Math.max(8, Number(opts.bars) || 14);
    const title = String(opts.title || 'MIC · 声波直录');

    ctx.save();
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(x + 7, y + 7, w, h);
    ctx.fillStyle = PALETTE.paperBright;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4.5;
    ctx.strokeRect(x, y, w, h);

    // 顶部黑标条
    const topH = 40;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(x, y, w, topH);
    ctx.font = ui(19, 900);
    ctx.fillStyle = PALETTE.comicYellow;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, x + 16, y + topH * 0.52);

    ctx.fillStyle = PALETTE.comicRed;
    ctx.beginPath();
    ctx.arc(x + w - 26, y + topH * 0.5, 8, 0, TAU);
    ctx.fill();

    // 声波柱区
    const padX = 20;
    const areaX = x + padX;
    const areaY = y + topH + 18;
    const areaW = w - padX * 2;
    const areaH = h - topH - 36;
    const gap = 8;
    const barW = Math.max(8, (areaW - gap * (bars - 1)) / bars);

    for (let i = 0; i < bars; i++) {
      const centerBias = 1 - Math.abs((i / (bars - 1)) * 2 - 1) * 0.34;
      const wave = 0.54 + 0.54 * Math.abs(Math.sin(t * 6.8 + i * 0.65) * 0.68 + Math.cos(t * 4.1 - i * 0.42) * 0.32);
      const level = clamp(wave * centerBias * outC(p), 0.16, 0.98);
      const bh = Math.max(14, Math.round(areaH * level));
      const bx = areaX + i * (barW + gap);
      const by = areaY + areaH - bh;

      if (level > 0.78) ctx.fillStyle = PALETTE.comicRed;
      else if (level > 0.58) ctx.fillStyle = PALETTE.comicYellow;
      else ctx.fillStyle = PALETTE.ink;

      ctx.fillRect(bx, by, barW, bh);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.6;
      ctx.strokeRect(bx, by, barW, bh);
    }

    ctx.restore();
    return {kind: 'sound-meter', x, y, w, h, bars};
  }

  /** 粗黄漫画点击按钮（支持闪电击中按压反馈 + 冲击波弧线）。 */
  function drawMangaActionButton(ctx, rect, text = '⚡ 点一下!', opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;
    const {x, y, w, h} = rect;
    const pressed = clamp(opts.pressed ?? 0, 0, 1);
    const pressOff = Math.round(pressed * 6);
    const sc = lerp(0.84, 1, outBack(p));
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sc, sc);
    ctx.translate(-cx, -cy);

    // 偏移硬黑底座阴影
    ctx.fillStyle = PALETTE.ink;
    roundRectPath(ctx, x + 9, y + 10, w, h, 14);
    ctx.fill();

    // 按钮主体（按压时向阴影方向沉入）
    const bx = x + pressOff;
    const by = y + pressOff;
    roundRectPath(ctx, bx, by, w, h, 14);
    ctx.fillStyle = opts.bg || PALETTE.comicYellow;
    ctx.fill();

    ctx.save();
    ctx.clip();
    drawHalftonePattern(ctx, {x: bx, y: by + h * 0.56, w, h: h * 0.44}, {
      spacing: 9, radius: 2.0, color: PALETTE.comicRed, alpha: 0.16, mode: 'gradient-bottom',
    });
    ctx.restore();

    roundRectPath(ctx, bx, by, w, h, 14);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 5.0;
    ctx.stroke();

    // 顶部白色高光条
    ctx.strokeStyle = PALETTE.paperBright;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx + 18, by + 13);
    ctx.lineTo(bx + w * 0.42, by + 13);
    ctx.stroke();

    // 粗黑按钮文字（若含 ⚡ 则用纯矢量粗墨线小闪电替代系统 Emoji，保持 100% 漫画墨线质感）
    const rawLabel = String(text);
    const hasBolt = rawLabel.includes('⚡');
    const cleanLabel = rawLabel.replace(/⚡\s*/g, '').trim();
    const fs = Number(opts.fontSize) || clamp(Math.round(h * 0.42), 26, 44);
    ctx.font = disp(fs, 900);
    ctx.fillStyle = PALETTE.ink;
    ctx.textBaseline = 'middle';
    if (hasBolt) {
      const lblW = tw(ctx, cleanLabel, disp(fs, 900));
      const boltW = Math.round(fs * 0.72);
      const boltH = Math.round(fs * 1.04);
      const totalW = boltW + 14 + lblW;
      const startX = bx + (w - totalW) * 0.5;
      drawComicLightning(ctx, {
        x: startX,
        y: by + (h - boltH) * 0.5,
        w: boltW,
        h: boltH,
      }, {fill: PALETTE.comicRed, lineWidth: 3.2, crackle: false, progress: 1});
      ctx.textAlign = 'left';
      ctx.fillStyle = PALETTE.ink;
      ctx.fillText(cleanLabel, startX + boltW + 14, by + h * 0.54);
    } else {
      ctx.textAlign = 'center';
      ctx.fillText(cleanLabel, bx + w * 0.5, by + h * 0.54);
    }

    // 点击瞬间漫画冲击波弧
    if (pressed > 0.25) {
      const ring = 1 + pressed * 0.35;
      ctx.strokeStyle = PALETTE.comicRed;
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * TAU + 0.3;
        const r0 = Math.max(w, h) * 0.54;
        const r1 = r0 + 22 * ring;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * (h * 0.62));
        ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * (h * 0.62 + 18 * ring));
        ctx.stroke();
      }
    }

    ctx.restore();
    return {kind: 'action-button', x, y, w, h, pressed};
  }

  /** 高对比漫画红章印记（slam-in 落印动效）。 */
  function drawMangaStampSeal(ctx, cx, cy, text = '项目已就绪', opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;
    const label = String(text || '已落印');
    const fs = Number(opts.fontSize) || 28;
    const fontStr = disp(fs, 900);
    const w = Math.max(Number(opts.w) || 0, Math.round(tw(ctx, label, fontStr) + 46));
    const h = Number(opts.h) || Math.round(fs * 1.75 + 16);
    const tilt = deg(opts.tiltDeg ?? -11);
    const sc = lerp(1.55, 1, outBack(p));
    const color = opts.color || PALETTE.comicRed;

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(p * 2.5, 0, 1);
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    ctx.scale(sc, sc);

    ctx.fillStyle = PALETTE.paperBright;
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);

    ctx.strokeStyle = color;
    ctx.lineWidth = 5.5;
    ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
    ctx.lineWidth = 2.4;
    ctx.strokeRect(-w * 0.5 + 6, -h * 0.5 + 6, w - 12, h - 12);

    ctx.font = fontStr;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 2);

    ctx.restore();
    return {kind: 'stamp-seal', cx, cy, w, h, text: label};
  }

  /**
   * 六连格疾走分镜（横版 3×2 / 竖版 v34 2×3），支持逐格干脆弹入与逐格落印红勾！
   */
  function drawMangaSixGrid(ctx, bounds, items = [], opts = {}) {
    const {x, y, w, h} = bounds;
    const portrait = opts.portrait !== undefined ? Boolean(opts.portrait) : (h > w * 1.05);
    const cols = portrait ? 2 : 3;
    const rows = portrait ? 3 : 2;
    const g = Number(opts.gutter) || (portrait ? 16 : 20);
    const cellW = (w - g * (cols - 1)) / cols;
    const cellH = (h - g * (rows - 1)) / rows;
    const t = Number(opts.t) || 0;
    const localT = Number(opts.localT ?? t);
    const stepDelay = Number(opts.stepDelay ?? 0.34);
    const checkDelay = Number(opts.checkDelay ?? 0.24);
    const list = items.length ? items : [
      {num: '01', title: '大纲', desc: '定核心结构'},
      {num: '02', title: '脚本', desc: '顺口播节奏'},
      {num: '03', title: '录制', desc: '一次讲透'},
      {num: '04', title: '剪辑', desc: '切节奏去水'},
      {num: '05', title: '发布', desc: '多端一键出'},
      {num: '06', title: '复盘', desc: '数据闭环'},
    ];

    const cells = [];
    for (let i = 0; i < Math.min(6, list.length); i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx0 = x + col * (cellW + g);
      const cy0 = y + row * (cellH + g);
      const item = list[i];
      const enterP = item.progress !== undefined
        ? clamp(item.progress, 0, 1)
        : clamp((localT - i * stepDelay) / 0.28, 0, 1);
      const checkP = item.checkProgress !== undefined
        ? clamp(item.checkProgress, 0, 1)
        : clamp((localT - i * stepDelay - checkDelay) / 0.24, 0, 1);

      cells.push({x: cx0, y: cy0, w: cellW, h: cellH, enterP, checkP, item});
      if (enterP <= 0.01) continue;

      const popSc = lerp(0.86, 1, outBack(enterP));
      const mx = cx0 + cellW * 0.5;
      const my = cy0 + cellH * 0.5;
      const isDark = i === 0 || i === 5;
      const accent = i % 2 === 0 ? PALETTE.comicRed : PALETTE.comicYellow;

      ctx.save();
      ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(enterP * 2.5, 0, 1);
      ctx.translate(mx, my);
      ctx.scale(popSc, popSc);
      ctx.translate(-mx, -my);

      // 硬偏移投影
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(cx0 + 7, cy0 + 7, cellW, cellH);

      // 格底 + 网点纹理
      ctx.fillStyle = isDark ? PALETTE.charcoal : PALETTE.paperBright;
      ctx.fillRect(cx0, cy0, cellW, cellH);

      ctx.save();
      ctx.beginPath();
      ctx.rect(cx0, cy0, cellW, cellH);
      ctx.clip();
      drawHalftonePattern(ctx, {x: cx0, y: cy0, w: cellW, h: cellH}, {
        spacing: 11,
        radius: 2.2,
        color: isDark ? '#EAE6DC' : PALETTE.ink,
        alpha: isDark ? 0.20 : 0.11,
        mode: isDark ? 'gradient-bottom' : 'gradient-top',
      });
      ctx.restore();

      // 粗黑漫画格框
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 4.8;
      ctx.strokeRect(cx0, cy0, cellW, cellH);

      // 左上斜切步骤编号签
      const tagW = 74;
      const tagH = 40;
      ctx.beginPath();
      ctx.moveTo(cx0, cy0);
      ctx.lineTo(cx0 + tagW + 14, cy0);
      ctx.lineTo(cx0 + tagW, cy0 + tagH);
      ctx.lineTo(cx0, cy0 + tagH);
      ctx.closePath();
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3.5;
      ctx.stroke();

      ctx.font = latin(24, 900);
      ctx.fillStyle = accent === PALETTE.comicYellow ? PALETTE.ink : PALETTE.paperBright;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(item.num || `0${i + 1}`), cx0 + tagW * 0.48, cy0 + tagH * 0.54);

      // 标题大字 + 短说明
      const titleFs = clamp(Math.round(Math.min(cellW * 0.135, cellH * 0.20)), 32, 46);
      ctx.font = disp(titleFs, 900);
      ctx.fillStyle = isDark ? PALETTE.paperBright : PALETTE.ink;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(item.title || ''), cx0 + 22, cy0 + cellH * 0.50);

      if (item.desc) {
        const descFs = clamp(Math.round(titleFs * 0.55), 19, 24);
        ctx.font = ui(descFs, 700);
        ctx.fillStyle = isDark ? '#E4E0D6' : PALETTE.charcoal;
        ctx.fillText(String(item.desc), cx0 + 22, cy0 + cellH * 0.77);
      }

      // 右上角逐格落印红勾印章（✓）
      if (checkP > 0.01) {
        const chkSc = lerp(1.65, 1, outBack(checkP));
        const rX = cx0 + cellW - 44;
        const rY = cy0 + 42;
        ctx.save();
        ctx.translate(rX, rY);
        ctx.scale(chkSc, chkSc);
        ctx.fillStyle = PALETTE.comicRed;
        ctx.beginPath();
        ctx.arc(0, 0, 24, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = PALETTE.ink;
        ctx.lineWidth = 3.6;
        ctx.stroke();
        ctx.strokeStyle = PALETTE.paperBright;
        ctx.lineWidth = 5.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-10, 1);
        ctx.lineTo(-2, 9);
        ctx.lineTo(11, -8);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }

    return {kind: 'six-grid', cols, rows, cells};
  }

  /** 漫画四角星闪光 / 动感火花。 */
  function drawComicSparkles(ctx, cx, cy, r = 18, opts = {}) {
    const fill = opts.fill || PALETTE.comicYellow;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(deg(opts.tiltDeg ?? 12));
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r * 0.16, -r * 0.16, r, 0);
    ctx.quadraticCurveTo(r * 0.16, r * 0.16, 0, r);
    ctx.quadraticCurveTo(-r * 0.16, r * 0.16, -r, 0);
    ctx.quadraticCurveTo(-r * 0.16, -r * 0.16, 0, -r);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3.0;
    ctx.stroke();
    ctx.restore();
  }

  /** 统一漫画道具分发口（drawMangaProps）。 */
  function drawMangaProps(ctx, kind, rect, opts = {}) {
    if (kind === 'broken-chain') return drawBrokenChain(ctx, rect, opts);
    if (kind === 'lightning') return drawComicLightning(ctx, rect, opts);
    if (kind === 'checklist') return drawComicChecklist(ctx, rect, opts);
    if (kind === 'exclamation' || kind === 'question') {
      return drawComicImpactMark(ctx, rect.x + rect.w * 0.5, rect.y + rect.h * 0.5, kind, opts);
    }
    if (kind === 'step-card') return drawMangaStepCard(ctx, rect, opts);
    if (kind === 'contrast-bars') return drawMangaContrastBars(ctx, rect, opts);
    if (kind === 'sfx-stamp') {
      return drawMangaSfxStamp(ctx, rect.x + rect.w * 0.5, rect.y + rect.h * 0.5, opts.text || '反转!', opts);
    }
    if (kind === 'manga-tag') {
      return drawMangaTag(ctx, rect.x + rect.w * 0.5, rect.y + rect.h * 0.5, opts.text || '重点', opts);
    }
    if (kind === 'shout-burst') {
      return drawMangaShoutBurst(ctx, rect.x + rect.w * 0.5, rect.y + rect.h * 0.5, opts.text || '破局!', opts);
    }
    if (kind === 'vs-badge') {
      return drawMangaVsBadge(ctx, rect.x + rect.w * 0.5, rect.y + rect.h * 0.5, opts);
    }
    if (kind === 'idea-card') return drawMangaIdeaCard(ctx, rect, opts);
    if (kind === 'sound-meter') return drawMangaSoundMeter(ctx, rect, opts);
    if (kind === 'action-button') return drawMangaActionButton(ctx, rect, opts.text || '⚡ 点一下!', opts);
    if (kind === 'stamp-seal') {
      return drawMangaStampSeal(ctx, rect.x + rect.w * 0.5, rect.y + rect.h * 0.5, opts.text || '已就绪', opts);
    }
    if (kind === 'six-grid') return drawMangaSixGrid(ctx, rect, opts.items || [], opts);
    return drawMangaStepCard(ctx, rect, opts);
  }

  /* ---------------- 9. 漫画芽仔（严格等比刚体缩放 + 破框演出 + 锐利漫画表情） ---------------- */
  function evalYazaiMangaMotion(t = 0, opts = {}) {
    const speed = Number(opts.speed) || 3.4;
    const phase = Number(opts.phase) || 0;
    const hopAmp = Math.max(0, Number(opts.hopAmp ?? 7));
    const maxTiltDeg = Math.min(3.0, Math.abs(Number(opts.maxTiltDeg ?? 2.6)));
    const w = t * speed + phase;
    const wave = Math.sin(w);
    const hop = Math.max(0, wave);
    const dy = -Math.pow(hop, 1.35) * hopAmp;
    const tiltDeg = clamp(Math.sin(w * 0.5) * maxTiltDeg, -3.0, 3.0);
    const shadowScale = clamp(1 - Math.abs(dy) * 0.016, 0.72, 1);
    return {
      dy,
      tiltDeg,
      shadowScale,
      // 刚体等比纪律：恒为 1
      scaleX: 1,
      scaleY: 1,
    };
  }

  function resolveYazaiFace(face, t = 0) {
    const key = String(face || 'happy').trim().toLowerCase();
    const cycle = t % 4.4;
    if ((key === 'idle' || key === 'happy' || key === 'determined') && cycle > 4.24 && cycle < 4.38) {
      return 'blink';
    }
    return YAZAI_FACES.includes(key) ? key : 'happy';
  }

  /** 高对比漫画白线锐利面罩表情（支持 determined 热血眉、star 闪亮星眼、surprise 惊讶感叹等）。 */
  function drawYazaiFace(ctx, x, y, w, h, face = 'happy', t = 0, opts = {}) {
    const pal = {...YAZAI_FACE_PALETTE, ...(opts.facePalette || {})};
    const resolved = resolveYazaiFace(face, t);
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const eyeOff = w * 0.22;
    const eyeY = cy - h * 0.04;
    const lw = Math.max(2.6, Math.min(w, h) * 0.072);

    ctx.save();
    ctx.strokeStyle = pal.eye;
    ctx.fillStyle = pal.eye;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawDotEye = (ex, ey, rx, ry) => {
      ctx.fillStyle = pal.eye;
      ctx.beginPath();
      ctx.ellipse(ex, ey, rx, ry, 0, 0, TAU);
      ctx.fill();
      // 漫画眼神高光小黑点或白闪
      ctx.fillStyle = pal.visor;
      ctx.beginPath();
      ctx.arc(ex + rx * 0.22, ey - ry * 0.22, Math.max(1.2, rx * 0.28), 0, TAU);
      ctx.fill();
    };

    if (resolved === 'blink') {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + s * eyeOff - w * 0.09, eyeY);
        ctx.lineTo(cx + s * eyeOff + w * 0.09, eyeY);
        ctx.stroke();
      }
    } else if (resolved === 'star') {
      const r = Math.min(w, h) * 0.18;
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        ctx.fillStyle = pal.yellow;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = -Math.PI * 0.5 + (i * Math.PI) / 4;
          const rr = i % 2 === 0 ? r : r * 0.42;
          const px = ex + Math.cos(a) * rr;
          const py = eyeY + Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = pal.mouth;
      ctx.beginPath();
      ctx.arc(cx, cy + h * 0.14, w * 0.10, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();
    } else if (resolved === 'determined') {
      // 少年漫热血锐利眼 + 紧锁斜眉
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        drawDotEye(ex, eyeY + h * 0.04, w * 0.085, h * 0.12);
        ctx.strokeStyle = pal.brow;
        ctx.lineWidth = lw * 1.1;
        ctx.beginPath();
        ctx.moveTo(ex - s * w * 0.11, eyeY - h * 0.10);
        ctx.lineTo(ex + s * w * 0.10, eyeY - h * 0.19);
        ctx.stroke();
      }
      ctx.strokeStyle = pal.mouth;
      ctx.lineWidth = lw * 0.85;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.09, cy + h * 0.22);
      ctx.quadraticCurveTo(cx, cy + h * 0.28, cx + w * 0.10, cy + h * 0.19);
      ctx.stroke();
    } else if (resolved === 'surprise') {
      for (const s of [-1, 1]) {
        ctx.strokeStyle = pal.eye;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.arc(cx + s * eyeOff, eyeY, Math.min(w, h) * 0.13, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = pal.eye;
        ctx.beginPath();
        ctx.arc(cx + s * eyeOff, eyeY, Math.min(w, h) * 0.055, 0, TAU);
        ctx.fill();
      }
      // 张口 O + 右上红感叹
      ctx.strokeStyle = pal.mouth;
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.21, w * 0.065, h * 0.09, 0, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = pal.red;
      ctx.fillRect(x + w * 0.84, y + h * 0.12, lw * 0.9, h * 0.22);
      ctx.beginPath();
      ctx.arc(x + w * 0.84 + lw * 0.45, y + h * 0.42, lw * 0.5, 0, TAU);
      ctx.fill();
    } else if (resolved === 'shock') {
      // 漫画锯齿震惊眼
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        ctx.beginPath();
        ctx.moveTo(ex - w * 0.09, eyeY - h * 0.09);
        ctx.lineTo(ex + w * 0.06, eyeY);
        ctx.lineTo(ex - w * 0.09, eyeY + h * 0.09);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.12, cy + h * 0.22);
      ctx.lineTo(cx - w * 0.04, cy + h * 0.17);
      ctx.lineTo(cx + w * 0.04, cy + h * 0.25);
      ctx.lineTo(cx + w * 0.12, cy + h * 0.19);
      ctx.stroke();
    } else if (resolved === 'thinking' || resolved === 'doubt') {
      drawDotEye(cx - eyeOff, eyeY, w * 0.08, h * 0.11);
      drawDotEye(cx + eyeOff, eyeY - h * 0.04, w * 0.08, h * 0.11);
      ctx.strokeStyle = pal.brow;
      ctx.beginPath();
      ctx.moveTo(cx - eyeOff - w * 0.09, eyeY - h * 0.17);
      ctx.lineTo(cx - eyeOff + w * 0.09, eyeY - h * 0.14);
      ctx.moveTo(cx + eyeOff - w * 0.09, eyeY - h * 0.23);
      ctx.lineTo(cx + eyeOff + w * 0.09, eyeY - h * 0.17);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.07, cy + h * 0.22);
      ctx.lineTo(cx + w * 0.08, cy + h * 0.20);
      ctx.stroke();
    } else if (resolved === 'smirk') {
      for (const s of [-1, 1]) {
        drawDotEye(cx + s * eyeOff, eyeY, w * 0.08, h * 0.10);
      }
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.08, cy + h * 0.20);
      ctx.quadraticCurveTo(cx + w * 0.04, cy + h * 0.27, cx + w * 0.13, cy + h * 0.13);
      ctx.stroke();
    } else if (resolved === 'happy') {
      // 经典高对比漫画笑眼 + 弯嘴
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        ctx.beginPath();
        ctx.arc(ex, eyeY + h * 0.06, Math.min(w, h) * 0.15, Math.PI * 1.12, Math.PI * 1.88);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy + h * 0.14, w * 0.09, 0.12 * Math.PI, 0.88 * Math.PI);
      ctx.stroke();
    } else {
      // idle：标准高对比圆点白眼
      for (const s of [-1, 1]) {
        drawDotEye(cx + s * eyeOff, eyeY, w * 0.085, h * 0.13);
      }
      ctx.beginPath();
      ctx.arc(cx, cy + h * 0.15, w * 0.08, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }

    ctx.restore();
  }

  /**
   * 内置黑白网点漫画风代码芽仔（Phase 1 未入库 PNG 时供实景渲染与烟测，精准复刻视觉锚点第 2 格漫画质感）。
   */
  function drawBuiltinMangaYazai(ctx, targetH = 300, opts = {}) {
    const mode = opts.mode || 'panel-break';
    const face = opts.face || 'determined';
    const t = Number(opts.t) || 0;
    const pointing = opts.pointing !== false;
    const s = targetH / 320;
    const isPeek = mode === 'panel-peek';

    ctx.save();
    ctx.scale(s, s);
    const ink = PALETTE.ink;
    const white = PALETTE.paperBright;
    const shadowTone = '#DAD6CC';

    // 破框模式外围白贴纸轮廓边，让芽仔从黑边框与速度线中炸出来
    const drawStickerGlow = (fn) => {
      if (opts.stickerRim === false) return;
      ctx.save();
      ctx.strokeStyle = PALETTE.paperBright;
      ctx.lineWidth = 14;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      fn();
      ctx.stroke();
      ctx.restore();
    };

    const yShift = isPeek ? 88 : 0;
    ctx.translate(0, yShift);

    // 1) 双腿（panel-peek 模式不画下肢，改为双小手扒边探头）
    if (!isPeek) {
      const drawLeg = (lx, ly, rot) => {
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(rot);
        roundRectPath(ctx, -20, 0, 40, 68, 16);
        ctx.fillStyle = white;
        ctx.fill();
        // 右侧网点阴影（严格裁切在腿部圆角内）
        ctx.save();
        ctx.clip();
        ctx.fillStyle = shadowTone;
        ctx.fillRect(4, 0, 20, 68);
        drawHalftonePattern(ctx, {x: 0, y: 0, w: 22, h: 68}, {spacing: 6, radius: 1.4, color: ink, alpha: 0.28});
        ctx.restore();
        // 重新描回腿部轮廓路径，绝不误描网点圆点
        roundRectPath(ctx, -20, 0, 40, 68, 16);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 4.8;
        ctx.stroke();
        // 膝环横线
        ctx.fillStyle = '#D6D2C8';
        ctx.fillRect(-19, 26, 38, 10);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 3.2;
        ctx.strokeRect(-19, 26, 38, 10);
        // 靴底
        roundRectPath(ctx, -23, 52, 46, 20, 9);
        ctx.fillStyle = PALETTE.charcoal;
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = 4.5;
        ctx.stroke();
        ctx.restore();
      };
      drawLeg(-28, -74, 0.14);
      drawLeg(28, -74, -0.16);
    }

    // 2) 手臂（非探头态：左臂前指 / 右臂后摆；探头态：双圆手趴在底边）
    if (!isPeek) {
      if (pointing) {
        ctx.save();
        ctx.translate(-58, -126);
        ctx.rotate(0.28);
        roundRectPath(ctx, -56, -15, 62, 30, 14);
        ctx.fillStyle = white;
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = 4.6;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-58, 0, 15, 0, TAU);
        ctx.fillStyle = white;
        ctx.fill();
        ctx.stroke();
        roundRectPath(ctx, -84, -7, 26, 12, 6);
        ctx.fillStyle = white;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.save();
        ctx.translate(-56, -122);
        ctx.rotate(0.45);
        roundRectPath(ctx, -15, 0, 30, 52, 13);
        ctx.fillStyle = white;
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = 4.6;
        ctx.stroke();
        ctx.restore();
      }

      // 右臂
      ctx.save();
      ctx.translate(58, -122);
      ctx.rotate(-0.42);
      roundRectPath(ctx, -15, 0, 30, 56, 13);
      ctx.fillStyle = white;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = shadowTone;
      ctx.fillRect(2, 0, 16, 56);
      ctx.restore();
      roundRectPath(ctx, -15, 0, 30, 56, 13);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 4.6;
      ctx.stroke();
      ctx.restore();
    }

    // 3) 躯干太空服 + 胸前红黄按键盒
    if (!isPeek) {
      drawStickerGlow(() => roundRectPath(ctx, -56, -152, 112, 84, 24));
      roundRectPath(ctx, -56, -152, 112, 84, 24);
      ctx.fillStyle = white;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = shadowTone;
      ctx.fillRect(20, -152, 38, 84);
      drawHalftonePattern(ctx, {x: 12, y: -152, w: 46, h: 84}, {spacing: 6, radius: 1.4, color: ink, alpha: 0.28});
      ctx.restore();
      roundRectPath(ctx, -56, -152, 112, 84, 24);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 5.0;
      ctx.stroke();

      // 胸前控制盒（保留克制红黄撞色按键）
      roundRectPath(ctx, -24, -134, 48, 36, 8);
      ctx.fillStyle = PALETTE.paper;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.fillStyle = PALETTE.comicRed;
      ctx.fillRect(-16, -126, 14, 10);
      ctx.strokeRect(-16, -126, 14, 10);
      ctx.fillStyle = PALETTE.comicYellow;
      ctx.beginPath();
      ctx.arc(10, -120, 6, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = PALETTE.charcoal;
      ctx.fillRect(-16, -110, 32, 6);
    }

    // 4) 头盔左右耳罩
    for (const sx of [-1, 1]) {
      roundRectPath(ctx, sx * 76 - 12, -238, 24, 46, 10);
      ctx.fillStyle = sx > 0 ? shadowTone : white;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 4.6;
      ctx.stroke();
    }

    // 5) 饱满圆头盔（绝不变形压扁！）
    drawStickerGlow(() => roundRectPath(ctx, -78, -280, 156, 134, 62));
    roundRectPath(ctx, -78, -280, 156, 134, 62);
    ctx.fillStyle = white;
    ctx.fill();
    ctx.save();
    ctx.clip();
    // 漫画右侧网点阴弧
    ctx.fillStyle = shadowTone;
    ctx.beginPath();
    ctx.arc(46, -198, 92, -0.5, 1.8);
    ctx.lineTo(90, -140);
    ctx.lineTo(90, -286);
    ctx.closePath();
    ctx.fill();
    drawHalftonePattern(ctx, {x: 18, y: -280, w: 62, h: 134}, {spacing: 6.5, radius: 1.4, color: ink, alpha: 0.25});
    ctx.restore();
    // 重新描回头盔轮廓路径
    roundRectPath(ctx, -78, -280, 156, 134, 62);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5.4;
    ctx.stroke();

    // 探头模式：左右两只白手套趴在栏杆/边框边缘
    if (isPeek) {
      for (const sx of [-1, 1]) {
        roundRectPath(ctx, sx * 56 - 20, -148, 40, 26, 12);
        ctx.fillStyle = white;
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = 4.5;
        ctx.stroke();
      }
    }

    // 6) 纯黑漫画面罩 + 漫画白高光弧 + 动态锐利漫画表情
    roundRectPath(ctx, -56, -258, 112, 92, 40);
    ctx.fillStyle = PALETTE.visorDark;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 4.0;
    ctx.stroke();

    // 面罩左上漫画白色弧形反光
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 4.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(-28, -234, 18, Math.PI * 1.05, Math.PI * 1.46);
    ctx.stroke();

    drawYazaiFace(ctx, -50, -252, 100, 80, face, t, opts);

    // 7) 标志性头顶绿芽（粗墨黑漫画描边 + 鲜活绿叶）
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -279);
    ctx.quadraticCurveTo(-2, -296, 0, -304);
    ctx.stroke();

    const drawLeaf = (dir) => {
      ctx.save();
      ctx.translate(0, -299);
      ctx.rotate(dir * 0.45);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(dir * 16, -24, dir * 44, -22, dir * 46, -4);
      ctx.bezierCurveTo(dir * 38, 14, dir * 12, 10, 0, 0);
      ctx.closePath();
      ctx.fillStyle = PALETTE.sprout;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 4.4;
      ctx.stroke();
      // 叶脉高光
      ctx.strokeStyle = '#C9F084';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(dir * 8, -2);
      ctx.lineTo(dir * 30, -6);
      ctx.stroke();
      ctx.restore();
    };
    drawLeaf(-1);
    drawLeaf(1);

    ctx.restore();
  }

  /**
   * 统一绘制漫画芽仔（硬纪律：严格等比刚体缩放 |scaleX| === |scaleY|，绝不压扁头盔与面罩！）。
   * 支持：
   *  - mode: 'panel-break'（允许破出分镜黑边框立体演出 + 网点接触影 + 漫画动感火花）
   *  - mode: 'panel-peek'（从分镜黑边框上/侧沿探头，无地面影）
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
      const dispatched = slot.dispatchCharacterDraw(ctx, img, poseCfg, x, y, opts, 'manga-halftone');
      if (dispatched && dispatched.handled) return dispatched;
    }
    const mode = opts.mode === 'panel-peek' || (poseCfg && poseCfg.peek) ? 'panel-peek' : 'panel-break';
    const targetH = Math.max(80, Number(opts.h || 310));
    const t = Number(opts.t) || 0;
    const flip = Boolean(opts.flip);
    const face = opts.face || 'determined';
    const reveal = clamp(opts.reveal ?? 1, 0, 1);
    if (reveal <= 0.01) return {mode, drawn: false};

    const motion = evalYazaiMangaMotion(t, {
      hopAmp: mode === 'panel-peek' ? 3.5 : (opts.hopAmp ?? 7),
      speed: opts.speed ?? 3.4,
      phase: opts.phase ?? 0,
      maxTiltDeg: opts.maxTiltDeg ?? 2.6,
    });

    // 硬纪律：即使调用方故意传入非等比 scaleX / scaleY，引擎强制锁死等比刚体缩放！
    const reqScale = opts.scale !== undefined
      ? Number(opts.scale)
      : (opts.scaleX !== undefined && opts.scaleY !== undefined
        ? (Math.abs(Number(opts.scaleX)) + Math.abs(Number(opts.scaleY))) * 0.5
        : (opts.scaleX !== undefined ? Number(opts.scaleX) : (opts.scaleY !== undefined ? Number(opts.scaleY) : 1)));
    const rigidScale = Math.max(0.1, Math.abs(Number.isFinite(reqScale) ? reqScale : 1)) * lerp(0.88, 1, outBack(reveal));
    const tiltRad = deg(clamp(motion.tiltDeg + (opts.baseTiltDeg || 0), -3.0, 3.0));

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(reveal * 1.6, 0, 1);

    // 1) panel-break 模式：硬对比漫画接触影（随轻跳同步缩放）+ 可选破框速度动势弧
    if (mode === 'panel-break' && opts.shadow !== false) {
      const shRx = targetH * 0.25 * rigidScale * motion.shadowScale;
      const shRy = Math.max(8, targetH * 0.048 * rigidScale * motion.shadowScale);
      ctx.save();
      ctx.translate(x, y + 4);
      ctx.fillStyle = 'rgba(17, 19, 24, 0.34)';
      ctx.beginPath();
      ctx.ellipse(0, 0, shRx, shRy, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    if (mode === 'panel-break' && opts.motionArcs) {
      ctx.save();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x, y - targetH * 0.45, targetH * 0.46, Math.PI * 0.72, Math.PI * 1.06);
      ctx.stroke();
      ctx.strokeStyle = PALETTE.comicYellow;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(x, y - targetH * 0.45, targetH * 0.50, Math.PI * 0.78, Math.PI * 1.02);
      ctx.stroke();
      ctx.restore();
    }

    const popOffsetY = (1 - outC(reveal)) * (mode === 'panel-peek' ? 26 : 22);
    const motionDy = mode === 'panel-peek' ? Math.min(0, motion.dy * 0.65) : motion.dy;
    ctx.translate(x, y + motionDy + popOffsetY);
    ctx.rotate(tiltRad);
    // 严格等比刚体缩放（|sx| === |sy|）
    ctx.scale(flip ? -rigidScale : rigidScale, rigidScale);

    const iw = img && (img.naturalWidth || img.width);
    const ih = img && (img.naturalHeight || img.height);
    if (img && iw > 0 && ih > 0) {
      const refH = (poseCfg && poseCfg.refH) || ih;
      const drawScale = targetH / Math.max(1, refH);
      const drawW = iw * drawScale;
      const drawH = ih * drawScale;
      const anchor = mode === 'panel-peek'
        ? ((poseCfg && poseCfg.anchors && (poseCfg.anchors.ledge || poseCfg.anchors.foot)) || {x: 0.5, y: 0.90})
        : ((poseCfg && poseCfg.anchors && poseCfg.anchors.foot) || {x: 0.5, y: 0.95});
      const dx = -drawW * anchor.x;
      const dy = -drawH * anchor.y;

      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(img, dx, dy, drawW, drawH);

      if (poseCfg && poseCfg.visor && opts.drawFace !== false) {
        const v = poseCfg.visor;
        const vx = dx + v.x * drawW;
        const vy = dy + v.y * drawH;
        const vw = v.w * drawW;
        const vh = v.h * drawH;
        ctx.save();
        if (v.rot) {
          ctx.translate(vx + vw * 0.5, vy + vh * 0.5);
          ctx.rotate(deg(v.rot));
          drawYazaiFace(ctx, -vw * 0.5, -vh * 0.5, vw, vh, face, t, opts);
        } else {
          drawYazaiFace(ctx, vx, vy, vw, vh, face, t, opts);
        }
        ctx.restore();
      }
    } else {
      drawBuiltinMangaYazai(ctx, targetH, {
        mode,
        face,
        t,
        pointing: opts.pointing,
        stickerRim: opts.stickerRim,
        facePalette: opts.facePalette,
      });
    }

    ctx.restore();

    // 可选破框动感火花点缀
    if (mode === 'panel-break' && opts.sparkles !== false) {
      drawComicSparkles(ctx, x - targetH * 0.42, y - targetH * 0.78, 13, {fill: PALETTE.comicYellow, tiltDeg: -10});
      drawComicSparkles(ctx, x + targetH * 0.38, y - targetH * 0.86, 10, {fill: PALETTE.comicRed, tiltDeg: 18});
    }

    return {
      mode,
      drawn: true,
      scaleX: flip ? -rigidScale : rigidScale,
      scaleY: rigidScale,
      tiltDeg: motion.tiltDeg,
      dy: motion.dy,
    };
  }

  /* ---------------- 10. 底部经典粗黑框白底漫画旁白字幕条（drawMangaCaption） ---------------- */
  function tokenizeSubtitle(text, tl = {}) {
    const raw = String(text || '').trim();
    if (!raw) return [];
    const rules = [];
    for (const h of (tl.highlights || [])) {
      if (h && h.text) rules.push({text: String(h.text), role: h.role === 'B' ? 'B' : 'A'});
    }
    for (const em of (tl.emphasis || [])) {
      if (em) rules.push({text: String(em), role: 'emphasis'});
    }
    rules.sort((a, b) => b.text.length - a.text.length);

    const out = [];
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
        out.push({text: matched.text, role: matched.role});
        i += matched.text.length;
      } else {
        if (out.length && out[out.length - 1].role === 'plain') {
          out[out.length - 1].text += raw[i];
        } else {
          out.push({text: raw[i], role: 'plain'});
        }
        i++;
      }
    }
    return out;
  }

  function wrapSubtitleTokens(ctx, tokens, maxW, fontStr) {
    const fullStr = tokens.map((t) => t.text).join('');
    if (tw(ctx, fullStr, fontStr) <= maxW) {
      const only = [];
      for (const tok of tokens) {
        for (const ch of [...tok.text]) only.push({ch, role: tok.role});
      }
      return only.length ? [only] : [];
    }

    const units = [];
    for (const tok of tokens) {
      if (tok.role !== 'plain') {
        units.push({text: tok.text, role: tok.role, chars: [...tok.text].map((ch) => ({ch, role: tok.role}))});
      } else {
        for (const ch of [...tok.text]) {
          units.push({text: ch, role: 'plain', chars: [{ch, role: 'plain'}]});
        }
      }
    }

    const punctIdx = [];
    let accW = 0;
    const totalW = tw(ctx, fullStr, fontStr);
    for (let i = 0; i < units.length; i++) {
      accW += tw(ctx, units[i].text, fontStr);
      if (units[i].role === 'plain' && /[，。；！？、]/.test(units[i].text) && i < units.length - 1) {
        const leftStr = units.slice(0, i + 1).map((u) => u.text).join('');
        const rightStr = units.slice(i + 1).map((u) => u.text).join('');
        if (tw(ctx, leftStr, fontStr) <= maxW && tw(ctx, rightStr, fontStr) <= maxW) {
          punctIdx.push({idx: i, balance: Math.abs(accW - totalW * 0.5)});
        }
      }
    }
    if (punctIdx.length) {
      punctIdx.sort((a, b) => a.balance - b.balance);
      const cut = punctIdx[0].idx;
      return [
        units.slice(0, cut + 1).flatMap((u) => u.chars),
        units.slice(cut + 1).flatMap((u) => u.chars),
      ];
    }

    const lines = [];
    let cur = [];
    let curW = 0;
    for (const u of units) {
      const uw = tw(ctx, u.text, fontStr);
      if (cur.length && curW + uw > maxW) {
        lines.push(cur);
        cur = u.chars.slice();
        curW = uw;
      } else {
        cur.push(...u.chars);
        curW += uw;
      }
    }
    if (cur.length) lines.push(cur);
    if (lines.length > 2 || units.some((u) => tw(ctx, u.text, fontStr) > maxW)) {
      throw new Error('字幕超过两行或高亮过宽，请按词轴拆句');
    }
    return lines;
  }

  /**
   * 底部经典粗黑框白底漫画旁白字幕条（支持直接传文本字符串或 timeline 对象）：
   * - drawMangaCaption(ctx, "反常识拆解，节奏一秒拉满", opts)
   * - drawMangaCaption(ctx, t, tl, opts)
   */
  function drawMangaCaption(ctx, textOrT, tlOrOpts = {}, maybeOpts = {}) {
    let text = '';
    let tl = {};
    let opts = {};
    if (typeof textOrT === 'string') {
      text = textOrT;
      opts = tlOrOpts || {};
      tl = opts.tl || {highlights: opts.highlights || [], emphasis: opts.emphasis || []};
    } else {
      const t = Number(textOrT) || 0;
      tl = tlOrOpts || {};
      opts = maybeOpts || {};
      const cue = typeof tl.cueAt === 'function'
        ? tl.cueAt(t)
        : ((tl.cues || []).find((c) => t >= c.show && t < c.hide) || null);
      text = cue ? String(cue.text || '') : '';
    }

    if (opts.nosub) return null;
    if (!String(text || '').trim()) return null;

    const W = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const H = opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT;
    const subTop = opts.subTop ?? (H > W ? 1236 : 908);
    const subH = H - subTop;

    const fontSize = opts.fontSize || (W >= 1800 ? 44 : (W >= 1300 ? 41 : 40));
    const fontStr = disp(fontSize, 900);
    const tokens = tokenizeSubtitle(text, tl);
    const maxBoxW = Math.round(W - (W >= 1800 ? 140 : 96));
    const padX = 44;
    const lines = wrapSubtitleTokens(ctx, tokens, maxBoxW - padX * 2 - 24, fontStr);
    if (!lines.length) return null;

    const lineH = Math.round(fontSize * 1.32);
    const maxLineW = Math.max(...lines.map((ln) => tw(ctx, ln.map((c) => c.ch).join(''), fontStr)));
    const boxW = Math.min(maxBoxW, Math.max(Math.round(W * 0.56), Math.round(maxLineW + padX * 2 + 44)));
    const boxH = Math.min(subH - 28, Math.round(lines.length * lineH + 34));
    const boxX = Math.round((W - boxW) * 0.5);
    const boxY = Math.round(subTop + (subH - boxH) * 0.5 - 5);

    ctx.save();

    // 1) 硬偏移纯黑漫画阴影（+7, +7）
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(boxX + 7, boxY + 7, boxW, boxH);

    // 2) 纯白经典漫画旁白矩形框
    ctx.fillStyle = PALETTE.paperBright;
    ctx.fillRect(boxX, boxY, boxW, boxH);

    // 右侧微网点装饰边带
    drawHalftonePattern(ctx, {x: boxX + boxW - 52, y: boxY + 4, w: 48, h: boxH - 8}, {
      spacing: 9, radius: 1.9, color: PALETTE.ink, alpha: 0.14, mode: 'gradient-right',
    });

    // 左侧朱红/漫画黄竖色标条
    ctx.fillStyle = opts.accent || PALETTE.comicRed;
    ctx.fillRect(boxX + 4, boxY + 4, 12, boxH - 8);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(boxX + 16, boxY + 4, 3.5, boxH - 8);

    // 4.5px 纯黑粗边框
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4.5;
    ctx.strokeRect(boxX, boxY, boxW, boxH);

    // 3) 逐行渲染超锐利中文 + 红底白字 / 漫画黄高亮块
    ctx.font = fontStr;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const textBlockH = lines.length * lineH;
    const baseY = boxY + (boxH - textBlockH) * 0.5 + lineH * 0.5 + 1;

    lines.forEach((ln, li) => {
      const segs = [];
      for (const c of ln) {
        if (segs.length && segs[segs.length - 1].role === c.role) {
          segs[segs.length - 1].text += c.ch;
        } else {
          segs.push({role: c.role, text: c.ch});
        }
      }
      // 计入高亮块的左右内边距使整行居中
      let totalW = 0;
      for (const seg of segs) {
        totalW += tw(ctx, seg.text, fontStr) + (seg.role === 'A' || seg.role === 'B' ? 16 : 0);
      }
      let cx = boxX + 14 + (boxW - 14 - totalW) * 0.5;
      const cy = baseY + li * lineH;

      for (const seg of segs) {
        const sw = tw(ctx, seg.text, fontStr);
        if (seg.role === 'A') {
          const pad = 8;
          ctx.fillStyle = HIGHLIGHTS.A.bg;
          ctx.fillRect(cx + 1, cy - fontSize * 0.56, sw + pad * 2 - 2, fontSize * 1.12);
          ctx.strokeStyle = PALETTE.ink;
          ctx.lineWidth = 2.6;
          ctx.strokeRect(cx + 1, cy - fontSize * 0.56, sw + pad * 2 - 2, fontSize * 1.12);
          ctx.fillStyle = HIGHLIGHTS.A.fg;
          ctx.fillText(seg.text, cx + pad, cy);
          cx += sw + pad * 2;
        } else if (seg.role === 'B') {
          const pad = 8;
          ctx.fillStyle = HIGHLIGHTS.B.bg;
          ctx.fillRect(cx + 1, cy - fontSize * 0.56, sw + pad * 2 - 2, fontSize * 1.12);
          ctx.strokeStyle = PALETTE.ink;
          ctx.lineWidth = 2.6;
          ctx.strokeRect(cx + 1, cy - fontSize * 0.56, sw + pad * 2 - 2, fontSize * 1.12);
          ctx.fillStyle = HIGHLIGHTS.B.fg;
          ctx.fillText(seg.text, cx + pad, cy);
          cx += sw + pad * 2;
        } else if (seg.role === 'emphasis') {
          ctx.fillStyle = PALETTE.comicYellow;
          ctx.fillRect(cx, cy + fontSize * 0.28, sw, 8);
          ctx.strokeStyle = PALETTE.comicRed;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(cx, cy + fontSize * 0.48);
          ctx.lineTo(cx + sw, cy + fontSize * 0.48);
          ctx.stroke();
          ctx.fillStyle = PALETTE.ink;
          ctx.fillText(seg.text, cx, cy);
          cx += sw;
        } else {
          ctx.fillStyle = PALETTE.ink;
          ctx.fillText(seg.text, cx, cy);
          cx += sw;
        }
      }
    });

    // 底部 6px 漫画朱红底边
    ctx.fillStyle = PALETTE.comicRed;
    ctx.fillRect(0, H - BRAND_BAR_HEIGHT, W, BRAND_BAR_HEIGHT);

    ctx.restore();
    return {x: boxX, y: boxY, w: boxW, h: boxH, lines: lines.length};
  }

  /* ---------------- 11. 四种漫画专属转场（防三连） ---------------- */
  const TRANSITION_KINDS = Object.freeze([
    'manga-slash',
    'halftone-wipe',
    'speedline-burst',
    'page-flip',
  ]);

  function planTransitions(shots = [], opts = {}) {
    const rotation = opts.rotation || TRANSITION_KINDS;
    const overrides = opts.overrides || {};
    const cuts = [];
    for (let i = 0; i < shots.length - 1; i++) {
      const next = shots[i + 1];
      let kind = overrides[i] || (next && next.transition) || rotation[i % rotation.length];
      // An explicit clean cut preserves all four edges during demo page changes.
      if (kind === 'cut') continue;
      if (!TRANSITION_KINDS.includes(kind)) kind = rotation[i % rotation.length];
      // 防三连硬约束
      if (cuts.length >= 2 && cuts[cuts.length - 1].kind === kind && cuts[cuts.length - 2].kind === kind) {
        const idx = rotation.indexOf(kind);
        kind = rotation[(idx + 1) % rotation.length];
      }
      cuts.push({
        at: Number(next.start) || 0,
        kind,
        dur: Number(next.transDur) || 0.42,
        pre: Number(next.transPre) || 0.21,
      });
    }
    return cuts;
  }

  function activeShotIndex(t, shots = []) {
    if (!Array.isArray(shots) || !shots.length) return 0;
    for (let i = shots.length - 1; i >= 0; i--) {
      if (t >= (Number(shots[i].start) || 0)) return i;
    }
    return 0;
  }

  function activeCutAt(t, cuts = []) {
    for (const cu of cuts) {
      const start = cu.at - cu.pre;
      const end = start + cu.dur;
      if (t >= start && t <= end) {
        return {...cu, p: clamp((t - start) / cu.dur, 0, 1)};
      }
    }
    return null;
  }

  function getTransitionTransform(t, cuts = [], W = W_DEFAULT) {
    const hit = activeCutAt(t, cuts);
    if (!hit) return {tx: 0, ty: 0, scaleX: 1, scaleY: 1, alpha: 1};
    const half = hit.p < 0.5 ? hit.p * 2 : (1 - hit.p) * 2;
    if (hit.kind === 'page-flip') {
      const dir = hit.p < 0.5 ? -1 : 1;
      return {tx: Math.round(dir * inOutC(half) * W * 0.10), ty: 0, scaleX: 1, scaleY: 1, alpha: 1 - half * 0.35};
    }
    if (hit.kind === 'manga-slash') {
      return {tx: 0, ty: 0, scaleX: 1, scaleY: 1, alpha: 1 - half * 0.25};
    }
    return {tx: 0, ty: 0, scaleX: 1, scaleY: 1, alpha: 1};
  }

  function renderTransitions(ctx, t, cuts = [], opts = {}) {
    const hit = activeCutAt(t, cuts);
    if (!hit) return false;
    const W = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const H = opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT;
    const subTop = opts.subTop ?? H;
    const p = hit.p;
    const cover = p < 0.5 ? inOutC(p * 2) : inOutC((1 - p) * 2);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    if (hit.kind === 'manga-slash') {
      // 斜切漫画黑刃 + 红黄刀光扫屏
      const sx = lerp(-W * 0.25, W * 1.25, p);
      const bandW = Math.round(W * 0.22 * cover + 40);
      ctx.beginPath();
      ctx.moveTo(sx - bandW, 0);
      ctx.lineTo(sx + bandW, 0);
      ctx.lineTo(sx + bandW - 180, subTop);
      ctx.lineTo(sx - bandW - 180, subTop);
      ctx.closePath();
      ctx.fillStyle = PALETTE.ink;
      ctx.fill();
      ctx.strokeStyle = PALETTE.comicRed;
      ctx.lineWidth = 10;
      ctx.stroke();
      ctx.strokeStyle = PALETTE.comicYellow;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(sx + 10, 0);
      ctx.lineTo(sx - 170, subTop);
      ctx.stroke();
    } else if (hit.kind === 'halftone-wipe') {
      const wipeW = Math.round(W * cover);
      const wipeX = p < 0.5 ? 0 : W - wipeW;
      ctx.fillStyle = hexToRgba(PALETTE.charcoal, 0.88 * cover);
      ctx.fillRect(wipeX, 0, wipeW, subTop);
      drawHalftonePattern(ctx, {x: wipeX, y: 0, w: wipeW, h: subTop}, {
        spacing: 14, radius: 3.4, color: PALETTE.paper, alpha: 0.45 * cover,
      });
    } else if (hit.kind === 'speedline-burst') {
      ctx.fillStyle = hexToRgba(PALETTE.paperBright, 0.72 * cover);
      ctx.fillRect(0, 0, W, subTop);
      drawSpeedLines(ctx, W * 0.5, subTop * 0.5, {
        kind: 'radial',
        innerRx: Math.max(40, W * 0.45 * (1 - cover * 0.85)),
        innerRy: Math.max(30, subTop * 0.45 * (1 - cover * 0.85)),
        outerR: Math.hypot(W, subTop) * 0.7,
        count: 90,
        thickness: 5.0,
        color: PALETTE.ink,
        alpha: 0.9 * cover,
        t,
        seed: 887,
      });
    } else if (hit.kind === 'page-flip') {
      const edgeX = lerp(W, 0, p);
      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(edgeX - 38, 0, 76, subTop);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(edgeX, 0);
      ctx.lineTo(edgeX, subTop);
      ctx.stroke();
    }

    ctx.restore();
    return true;
  }

  /* ---------------- 11.5. 漫画 2.0 原生渲染原语（单次网屏 / 钢笔排线 / 斜切分格舞台 / 无影旁白条） ---------------- */
  const MANGA_V2_PALETTE = Object.freeze({
    paper: '#F3EEE2',
    ink: '#0C0D10',
    vermilion: '#D3263A',
    coldBlue: '#3A7CA5',
    white: '#FFFFFF',
    donePaper: '#E3DED2',
    upcomingDark: '#16181E',
  });

  const MANGA_V2_FONTS = Object.freeze({
    title: '"Smiley Sans", "SmileySans-Oblique", "Alibaba PuHuiTi", sans-serif',
    body: '"Alibaba PuHuiTi", "Alibaba-PuHuiTi-Bold", sans-serif',
    serif: '"Source Han Serif CN", "SourceHanSerifCN-Heavy", serif',
  });

  let _singlePassCanvas = null;

  function acquireSinglePassCanvas(cw, ch, createCanvasFn) {
    if (typeof createCanvasFn === 'function') {
      return createCanvasFn(cw, ch);
    }
    if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
      if (!_singlePassCanvas) {
        _singlePassCanvas = document.createElement('canvas');
      }
      if (_singlePassCanvas.width !== cw || _singlePassCanvas.height !== ch) {
        _singlePassCanvas.width = cw;
        _singlePassCanvas.height = ch;
      }
      return _singlePassCanvas;
    }
    return null;
  }

  /**
   * 2.0 单次灰度离屏合成 → 45° Ben-Day 网屏采样输出。
   * 多层明暗先在 grayDrawFn(gctx, w, h) 中合成为一张灰度图，再统一过一次网屏，彻底杜绝两层网点叠出摩尔纹。
   */
  function drawSinglePassHalftone(ctx, w, h, grayDrawFn, opts = {}) {
    const width = Math.max(1, Math.round(Number(w) || 0));
    const height = Math.max(1, Math.round(Number(h) || 0));
    const ox = Number(opts.x) || 0;
    const oy = Number(opts.y) || 0;
    const spacing = clamp(Number(opts.spacing) || 10, 6, 24);
    const angleDeg = Number.isFinite(Number(opts.angleDeg)) ? Number(opts.angleDeg) : 45;
    const invert = Boolean(opts.invert);
    const color = opts.color || (invert ? MANGA_V2_PALETTE.paper : MANGA_V2_PALETTE.ink);
    const alpha = clamp(Number(opts.alpha ?? 1), 0, 1);
    const threshold = clamp(Number(opts.threshold ?? 0.04), 0.005, 0.5);
    const minRadius = Math.max(0.2, Number(opts.minRadius ?? 0.72));
    const maxRadiusRatio = clamp(Number(opts.maxRadiusRatio ?? 0.48), 0.25, 0.72);
    const fillSolid = Boolean(opts.fillSolid);
    const solidThreshold = clamp(Number(opts.solidThreshold ?? 0.96), 0.8, 1);
    const sampleScale = clamp(
      Number(opts.sampleScale ?? (width * height > 500000 ? 0.5 : 1)),
      0.2,
      1,
    );

    let pixelData = null;
    let bufW = 0;
    let bufH = 0;

    if (typeof opts.sampleFn !== 'function') {
      bufW = Math.max(1, Math.round(width * sampleScale));
      bufH = Math.max(1, Math.round(height * sampleScale));
      const off = acquireSinglePassCanvas(bufW, bufH, opts.createCanvas);
      if (off && typeof off.getContext === 'function') {
        const gctx = off.getContext('2d', {willReadFrequently: true});
        if (gctx) {
          gctx.save();
          gctx.setTransform(1, 0, 0, 1, 0, 0);
          gctx.clearRect(0, 0, bufW, bufH);
          gctx.fillStyle = opts.bgGray || (invert ? '#000000' : '#FFFFFF');
          gctx.fillRect(0, 0, bufW, bufH);
          gctx.scale(bufW / width, bufH / height);
          if (typeof grayDrawFn === 'function') {
            grayDrawFn(gctx, width, height);
          }
          gctx.restore();
          if (typeof gctx.getImageData === 'function') {
            pixelData = gctx.getImageData(0, 0, bufW, bufH).data;
          }
        }
      }
    }

    const sampleTone = (px, py) => {
      if (typeof opts.sampleFn === 'function') {
        return clamp(Number(opts.sampleFn(px, py)) || 0, 0, 1);
      }
      if (pixelData && bufW > 0 && bufH > 0) {
        const sx = clamp(Math.floor((px / width) * bufW), 0, bufW - 1);
        const sy = clamp(Math.floor((py / height) * bufH), 0, bufH - 1);
        const idx = (sy * bufW + sx) * 4;
        const r = pixelData[idx];
        const g = pixelData[idx + 1];
        const b = pixelData[idx + 2];
        const a = pixelData[idx + 3] / 255;
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        const raw = invert ? lum : (1 - lum);
        return clamp(raw * a, 0, 1);
      }
      // 无 DOM Canvas 的纯 Node 单测回退：按确定性线性坡度采样（零 Math.random）
      return clamp((py / Math.max(1, height)) * 0.65 + 0.15, 0, 1);
    };

    const rad = deg(angleDeg);
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    const cx = width * 0.5;
    const cy = height * 0.5;
    const halfDiag = Math.hypot(width, height) * 0.5 + spacing * 2;
    const steps = Math.ceil(halfDiag / spacing);

    ctx.save();
    if (Array.isArray(opts.clipPoly) && opts.clipPoly.length >= 3) {
      tracePolygon(ctx, opts.clipPoly);
      ctx.clip();
    } else if (typeof opts.clipFn === 'function') {
      ctx.beginPath();
      opts.clipFn(ctx);
      ctx.clip();
    } else if (opts.clipBounds !== false) {
      ctx.beginPath();
      ctx.rect(ox, oy, width, height);
      ctx.clip();
    }

    ctx.globalAlpha *= alpha;
    ctx.fillStyle = color;
    ctx.beginPath();

    let dotsDrawn = 0;
    const maxR = spacing * maxRadiusRatio;
    for (let j = -steps; j <= steps; j++) {
      const v = j * spacing;
      for (let i = -steps; i <= steps; i++) {
        const u = i * spacing;
        const px = cx + u * cosA - v * sinA;
        const py = cy + u * sinA + v * cosA;
        if (px < -spacing || px > width + spacing || py < -spacing || py > height + spacing) continue;
        const tone = sampleTone(clamp(px, 0, width - 0.001), clamp(py, 0, height - 0.001));
        if (tone <= threshold) continue;
        let r = Math.sqrt(tone) * maxR;
        if (fillSolid && tone >= solidThreshold) {
          r = spacing * 0.72;
        }
        if (r < minRadius) continue;
        const dx = ox + px;
        const dy = oy + py;
        ctx.moveTo(dx + r, dy);
        ctx.arc(dx, dy, r, 0, TAU);
        dotsDrawn++;
      }
    }
    ctx.fill();
    ctx.restore();

    return {
      singlePass: true,
      dotsDrawn,
      spacing,
      angleDeg,
      width,
      height,
      color,
    };
  }

  /**
   * 2.0 确定性漫画钢笔短排线（两头尖、中间粗，斜角 20°–75°），用于明暗交界、斜投影与物体暗面。
   */
  function drawMangaHatching(ctx, x, y, w, h, opts = {}) {
    const rx = Number.isFinite(Number(x)) ? Number(x) : 0;
    const ry = Number.isFinite(Number(y)) ? Number(y) : 0;
    const rw = Number.isFinite(Number(w)) ? Math.max(1, Math.min(8192, Number(w))) : 1;
    const rh = Number.isFinite(Number(h)) ? Math.max(1, Math.min(8192, Number(h))) : 1;
    const rawAngle = Number.isFinite(Number(opts.angleDeg)) ? Number(opts.angleDeg) : 42;
    const sign = rawAngle < 0 ? -1 : 1;
    const absAngle = clamp(Math.abs(rawAngle), 20, 75);
    const angleDeg = sign * absAngle;
    const spacing = clamp(Number(opts.spacing) || 9.5, 3, 40);
    const strokeLen = clamp(Number(opts.strokeLen) || 40, 8, Math.max(rw, rh) * 1.4);
    const maxThickness = clamp(Number(opts.maxThickness) || 3.2, 0.8, 12);
    const color = opts.color || MANGA_V2_PALETTE.ink;
    const alpha = clamp(Number(opts.alpha ?? 0.92), 0, 1);
    const density = clamp(Number(opts.density ?? 0.88), 0.1, 1);
    const fadeDir = String(opts.fadeDir || 'none');
    const seed = Number.isFinite(Number(opts.seed)) ? Number(opts.seed) : 1337;
    const rng = mulberry32(seed);

    const drawPass = (passAngleDeg, passDensity, passSpacing, passAlphaMul) => {
      const rad = deg(passAngleDeg);
      const dx = Math.cos(rad);
      const dy = Math.sin(rad);
      const nx = -dy;
      const ny = dx;
      const cx = rx + rw * 0.5;
      const cy = ry + rh * 0.5;
      const halfDiag = Math.hypot(rw, rh) * 0.5 + strokeLen;
      const lineSteps = Math.ceil(halfDiag / passSpacing);
      const segStep = Math.max(10, strokeLen * 0.92);
      const segSteps = Math.ceil(halfDiag / segStep);

      ctx.save();
      ctx.globalAlpha *= alpha * passAlphaMul;
      ctx.fillStyle = color;
      ctx.beginPath();

      let count = 0;
      for (let li = -lineSteps; li <= lineSteps; li++) {
        const perp = li * passSpacing + (rng() - 0.5) * passSpacing * 0.24;
        for (let si = -segSteps; si <= segSteps; si++) {
          const along = si * segStep + (rng() - 0.5) * segStep * 0.32;
          const mx = cx + perp * nx + along * dx;
          const my = cy + perp * ny + along * dy;
          if (mx < rx - strokeLen * 0.5 || mx > rx + rw + strokeLen * 0.5) continue;
          if (my < ry - strokeLen * 0.5 || my > ry + rh + strokeLen * 0.5) continue;

          const uNorm = clamp((mx - rx) / rw, 0, 1);
          const vNorm = clamp((my - ry) / rh, 0, 1);
          let fade = 1;
          if (fadeDir === 'right') fade = 1 - uNorm;
          else if (fadeDir === 'left') fade = uNorm;
          else if (fadeDir === 'bottom') fade = 1 - vNorm;
          else if (fadeDir === 'top') fade = vNorm;
          else if (fadeDir === 'radial') {
            fade = clamp(1 - Math.hypot(uNorm - 0.5, vNorm - 0.5) * 1.6, 0, 1);
          }

          if (fade < 0.08 || rng() > passDensity * (0.25 + 0.75 * fade)) continue;

          const halfL = strokeLen * (0.36 + 0.28 * rng()) * (0.45 + 0.55 * fade);
          const halfW = maxThickness * 0.5 * (0.65 + 0.55 * rng()) * (0.4 + 0.6 * fade);
          const bend = (rng() - 0.5) * halfW * 1.4;

          const ax = mx - dx * halfL;
          const ay = my - dy * halfL;
          const bx = mx + dx * halfL;
          const by = my + dy * halfL;
          const c1x = mx + nx * (halfW + bend);
          const c1y = my + ny * (halfW + bend);
          const c2x = mx - nx * (halfW - bend);
          const c2y = my - ny * (halfW - bend);

          ctx.moveTo(ax, ay);
          ctx.quadraticCurveTo(c1x, c1y, bx, by);
          ctx.quadraticCurveTo(c2x, c2y, ax, ay);
          ctx.closePath();
          count++;
        }
      }
      ctx.fill();
      ctx.restore();
      return count;
    };

    ctx.save();
    if (Array.isArray(opts.clipPoly) && opts.clipPoly.length >= 3) {
      tracePolygon(ctx, opts.clipPoly);
      ctx.clip();
    } else {
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
    }

    let strokesDrawn = drawPass(angleDeg, density, spacing, 1);
    if (opts.crossHatch) {
      const crossAngle = -sign * clamp(absAngle * 0.75, 20, 75);
      strokesDrawn += drawPass(crossAngle, density * 0.65, spacing * 1.25, 0.78);
    }
    ctx.restore();

    return {
      strokesDrawn,
      angleDeg,
      spacing,
      seed,
      tapered: true,
    };
  }

  /**
   * 2.0 斜切分格漫画舞台：支持单页大图 / 斜切三连格（当前焦点格占 62%、已完成格灰网点、未到格暗色预告），支持破框出血。
   */
  function drawDiagonalPanelStage(ctx, w, h, panels = [], opts = {}) {
    const W = Math.max(1, Number(w) || W_DEFAULT);
    const H = Math.max(1, Number(h) || H_DEFAULT);
    const margin = Number.isFinite(Number(opts.margin)) ? Number(opts.margin) : 22;
    const bottomReserve = Number.isFinite(Number(opts.bottomReserve)) ? Number(opts.bottomReserve) : 0;
    const gutter = clamp(Number(opts.gutter ?? 16), 4, 48);
    const borderWidth = clamp(Number(opts.borderWidth ?? PANEL_BORDER_WIDTH), 2, 12);
    const paperColor = opts.paperColor || MANGA_V2_PALETTE.paper;
    const inkColor = opts.inkColor || MANGA_V2_PALETTE.ink;
    const focusRatio = clamp(Number(opts.focusRatio ?? 0.62), 0.42, 0.76);
    const skew = Number.isFinite(Number(opts.skew)) ? Number(opts.skew) : Math.round(W * 0.032);

    const panelList = Array.isArray(panels) && panels.length > 0
      ? panels
      : [{id: 'hero', role: 'hero'}];

    const stageX = margin;
    const stageY = margin;
    const stageW = Math.max(40, W - margin * 2);
    const stageH = Math.max(40, H - margin * 2 - bottomReserve);

    // 铺满干净暖白漫画纸底与格缝
    if (opts.fillPaper !== false) {
      ctx.save();
      ctx.fillStyle = paperColor;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // 计算各分格多边形
    let layoutName = 'custom';
    const computed = [];

    if (panelList.length === 1 && !Array.isArray(panelList[0].poly)) {
      layoutName = 'single';
      const p0 = panelList[0];
      const poly = [
        [stageX, stageY],
        [stageX + stageW, stageY],
        [stageX + stageW, stageY + stageH],
        [stageX, stageY + stageH],
      ];
      computed.push({...p0, index: 0, role: p0.role || 'hero', poly, bounds: polygonBounds(poly)});
    } else if (panelList.length === 3 && panelList.every((p) => !Array.isArray(p.poly))) {
      layoutName = 'three-slash';
      let focusIdx = panelList.findIndex((p) => p.role === 'focus');
      if (focusIdx < 0) {
        focusIdx = clamp(Math.round(Number(opts.activeIndex ?? 0)), 0, 2);
      }
      const restRatio = (1 - focusRatio) * 0.5;
      const ratios = [restRatio, restRatio, restRatio];
      ratios[focusIdx] = focusRatio;
      const usableW = stageW - gutter * 2;
      const widths = ratios.map((r) => usableW * r);

      const x0Top = stageX;
      const x1Top = stageX + widths[0] + skew * 0.5;
      const x1Bot = stageX + widths[0] - skew * 0.5;
      const x2Top = stageX + widths[0] + gutter + widths[1] + skew * 0.5;
      const x2Bot = stageX + widths[0] + gutter + widths[1] - skew * 0.5;
      const x3 = stageX + stageW;

      const polys = [
        [[x0Top, stageY], [x1Top, stageY], [x1Bot, stageY + stageH], [x0Top, stageY + stageH]],
        [[x1Top + gutter, stageY], [x2Top, stageY], [x2Bot, stageY + stageH], [x1Bot + gutter, stageY + stageH]],
        [[x2Top + gutter, stageY], [x3, stageY], [x3, stageY + stageH], [x2Bot + gutter, stageY + stageH]],
      ];

      panelList.forEach((p, idx) => {
        const autoRole = idx === focusIdx ? 'focus' : (idx < focusIdx ? 'done' : 'upcoming');
        const role = p.role || autoRole;
        const poly = polys[idx];
        computed.push({...p, index: idx, role, ratio: ratios[idx], poly, bounds: polygonBounds(poly)});
      });
    } else {
      layoutName = panelList.length === 2 ? 'two-slash' : 'multi';
      const n = panelList.length;
      const usableW = stageW - gutter * (n - 1);
      let cursor = stageX;
      panelList.forEach((p, idx) => {
        const poly = Array.isArray(p.poly) ? p.poly : (() => {
          const pw = usableW * (Number(p.ratio) || (1 / n));
          const leftTop = idx === 0 ? cursor : cursor + skew * 0.4;
          const leftBot = idx === 0 ? cursor : cursor - skew * 0.4;
          const rightTop = idx === n - 1 ? stageX + stageW : cursor + pw + skew * 0.4;
          const rightBot = idx === n - 1 ? stageX + stageW : cursor + pw - skew * 0.4;
          cursor += pw + gutter;
          return [
            [leftTop, stageY],
            [rightTop, stageY],
            [rightBot, stageY + stageH],
            [leftBot, stageY + stageH],
          ];
        })();
        computed.push({...p, index: idx, role: p.role || 'hero', poly, bounds: polygonBounds(poly)});
      });
    }

    // 第 1 遍：分格内裁切绘制背景 + 角色态网点 + 内容回调
    for (const panel of computed) {
      const b = panel.bounds;
      ctx.save();
      tracePolygon(ctx, panel.poly);
      ctx.clip();

      if (panel.bg) {
        ctx.fillStyle = panel.bg;
        ctx.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
      } else if (panel.role === 'done') {
        ctx.fillStyle = MANGA_V2_PALETTE.donePaper;
        ctx.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
        drawHalftonePattern(ctx, panel.poly, {
          spacing: 11,
          radius: 2.35,
          color: inkColor,
          alpha: 0.24,
          mode: 'uniform',
        });
      } else if (panel.role === 'upcoming') {
        ctx.fillStyle = MANGA_V2_PALETTE.upcomingDark;
        ctx.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
        drawHalftonePattern(ctx, panel.poly, {
          spacing: 11,
          radius: 1.9,
          color: paperColor,
          alpha: 0.14,
          mode: 'uniform',
        });
      } else {
        ctx.fillStyle = paperColor;
        ctx.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
      }

      if (typeof panel.drawContent === 'function') {
        panel.drawContent(ctx, panel);
      }
      ctx.restore();
    }

    // 第 2 遍：绘制 5px 实心墨黑分格边框
    ctx.save();
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'square';
    for (const panel of computed) {
      tracePolygon(ctx, panel.poly);
      ctx.strokeStyle = panel.borderColor || inkColor;
      ctx.lineWidth = Number.isFinite(Number(panel.borderWidth)) ? Number(panel.borderWidth) : borderWidth;
      ctx.stroke();
    }
    ctx.restore();

    // 第 3 遍：破框出血元素（在分格黑框之上、不受格内裁切）
    for (const panel of computed) {
      if (typeof panel.breakOutFn === 'function') {
        ctx.save();
        panel.breakOutFn(ctx, panel);
        ctx.restore();
      }
    }

    return {
      layout: layoutName,
      focusRatio,
      gutter,
      borderWidth,
      panels: computed,
    };
  }

  /**
   * 防双行字幕重叠时间钳位：把相邻字幕的尾垫强制收紧到 next.start - gap。
   */
  function resolveClampedCaption(t, captions = [], gap = 0) {
    const time = Number(t);
    if (!Number.isFinite(time) || !Array.isArray(captions) || captions.length === 0) {
      return null;
    }
    const safeGap = Math.max(0, Number(gap) || 0);
    for (let i = 0; i < captions.length; i++) {
      const cap = captions[i];
      if (!cap) continue;
      const start = Number(cap.start);
      const next = captions[i + 1];
      const clampedEnd = next && Number.isFinite(Number(next.start))
        ? Math.min(Number(cap.end), Number(next.start) - safeGap)
        : Number(cap.end);
      if (time >= start && time < clampedEnd) {
        return {
          ...cap,
          index: i,
          clampedEnd,
        };
      }
    }
    return null;
  }

  /**
   * 2.0 漫画旁白字幕条：直角白底 + 5px 墨黑边框 + 无投影 + 仅允许 highlightWord 1 处标朱红 #D3263A。
   * 使用免费商用 Alibaba PuHuiTi Bold，自动按宽度适配居中防裁切，严禁 ctx.strokeText。
   */
  function drawMangaNarrationStrip(ctx, text, opts = {}) {
    if (opts.nosub) return null;
    const rawText = String(text ?? '').trim();
    if (!rawText) return null;

    const W = Math.max(100, Number(opts.width) || (ctx.canvas && ctx.canvas.width) || W_DEFAULT);
    const H = Math.max(100, Number(opts.height) || (ctx.canvas && ctx.canvas.height) || H_DEFAULT);
    const bg = opts.bg || MANGA_V2_PALETTE.white;
    const borderColor = opts.borderColor || MANGA_V2_PALETTE.ink;
    const borderWidth = clamp(Number(opts.borderWidth ?? 5), 2, 10);
    const textColor = opts.textColor || MANGA_V2_PALETTE.ink;
    const highlightColor = opts.highlightColor || MANGA_V2_PALETTE.vermilion;
    const fontFamily = opts.fontFamily || MANGA_V2_FONTS.body;
    const edgeMargin = Math.max(24, Number(opts.edgeMargin ?? Math.round(W * 0.05)));
    const padX = Math.max(22, Number(opts.padX ?? 34));
    const padY = Math.max(12, Number(opts.padY ?? 15));
    const maxBoxW = Math.max(160, Math.min(Number(opts.maxWidth) || (W - edgeMargin * 2), W - edgeMargin * 2));
    const minFontSize = Math.max(18, Number(opts.minFontSize ?? 24));
    let fontSize = Math.max(minFontSize, Number(opts.fontSize ?? (W >= 1800 ? 38 : (W >= 1300 ? 34 : 30))));

    // 严格约束：每条旁白最多 1 处朱红重音
    let highlightWord = '';
    if (typeof opts.highlightWord === 'string') {
      highlightWord = opts.highlightWord.trim();
    } else if (Array.isArray(opts.highlightWord)) {
      const first = opts.highlightWord.find((item) => typeof item === 'string' && item.trim().length > 0);
      if (first) highlightWord = first.trim();
    }

    const measureStr = (str, fs) => {
      const f = `700 ${fs}px ${fontFamily}`;
      ctx.font = f;
      const m = ctx.measureText(str);
      return Number.isFinite(m && m.width) ? m.width : str.length * fs;
    };

    const maxInnerW = Math.max(80, maxBoxW - padX * 2);
    let textW = measureStr(rawText, fontSize);
    while (textW > maxInnerW && fontSize > minFontSize) {
      fontSize -= 1;
      textW = measureStr(rawText, fontSize);
    }

    if (textW > maxInnerW) throw new Error('单行旁白超宽，请按词轴拆句或用双行 drawMangaCaption');
    const boxW = Math.min(maxBoxW, Math.round(textW + padX * 2));
    const boxH = Math.round(fontSize * 1.18 + padY * 2);
    const boxX = Math.round((W - boxW) * 0.5);
    const bottomMargin = Number.isFinite(Number(opts.bottomMargin)) ? Number(opts.bottomMargin) : 34;
    const boxY = Number.isFinite(Number(opts.y))
      ? Math.round(Number(opts.y))
      : Math.round(H - bottomMargin - boxH);

    // 拆分最多 1 处 highlightWord
    const segments = [];
    let highlightApplied = false;
    if (highlightWord) {
      const pos = rawText.indexOf(highlightWord);
      if (pos >= 0) {
        if (pos > 0) segments.push({text: rawText.slice(0, pos), accent: false});
        segments.push({text: highlightWord, accent: true});
        if (pos + highlightWord.length < rawText.length) {
          segments.push({text: rawText.slice(pos + highlightWord.length), accent: false});
        }
        highlightApplied = true;
      }
    }
    if (!segments.length) {
      segments.push({text: rawText, accent: false});
    }

    ctx.save();
    // 严格直角白底 + 5px 墨黑边框 + 无投影（0 shadow）
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;

    ctx.fillStyle = bg;
    ctx.fillRect(boxX, boxY, boxW, boxH);

    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderWidth;
    ctx.lineJoin = 'miter';
    ctx.strokeRect(boxX, boxY, boxW, boxH);

    const fontStr = `700 ${fontSize}px ${fontFamily}`;
    ctx.font = fontStr;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const segWidths = segments.map((s) => measureStr(s.text, fontSize));
    const totalW = segWidths.reduce((sum, v) => sum + v, 0);
    let cursorX = boxX + (boxW - totalW) * 0.5;
    const centerY = boxY + boxH * 0.5 + 1;

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      ctx.fillStyle = seg.accent ? highlightColor : textColor;
      ctx.fillText(seg.text, cursorX, centerY);
      cursorX += segWidths[i];
    }

    ctx.restore();
    return {
      drawn: true,
      x: boxX,
      y: boxY,
      w: boxW,
      h: boxH,
      fontSize,
      borderWidth,
      shadow: false,
      highlightApplied,
      highlightWord: highlightApplied ? highlightWord : null,
      text: rawText,
    };
  }

  /* ---------------- 12. Stage 封装工厂 ---------------- */
  function createStage(canvasEl, opts = {}) {
    const preset = opts.preset
      || (opts.width && opts.height ? detectPresetBySize(opts.width, opts.height) : null)
      || getFormatPreset(opts.ratio || 'h');
    const W = opts.width || preset.w;
    const H = opts.height || preset.h;
    const subTop = opts.subTop ?? preset.subTop;
    const ctx = canvasEl.getContext('2d');

    return {
      canvas: canvasEl,
      ctx,
      preset,
      W,
      H,
      subTop,
      resetCtx: () => resetCtx(ctx),
      renderMangaPage: (pOpts = {}, targetCtx = ctx) => drawMangaPaper(targetCtx, {width: W, height: H, ...pOpts}),
      drawChapterStamp: (sOpts = {}, targetCtx = ctx) => drawChapterStamp(targetCtx, sOpts),
      computeMangaLayout: (bounds, layout, lOpts = {}) => computeMangaLayout(bounds, layout, lOpts),
      drawMangaPanels: (bounds, pOpts = {}, targetCtx = ctx) => drawMangaPanels(targetCtx, bounds, pOpts),
      drawHalftonePattern: (rectOrPoly, hOpts = {}, targetCtx = ctx) => drawHalftonePattern(targetCtx, rectOrPoly, hOpts),
      drawSpeedLines: (cx, cy, sOpts = {}, targetCtx = ctx) => drawSpeedLines(targetCtx, cx, cy, sOpts),
      drawMangaTag: (cx, cy, text, tOpts = {}, targetCtx = ctx) => drawMangaTag(targetCtx, cx, cy, text, tOpts),
      drawMangaShoutBurst: (cx, cy, text, bOpts = {}, targetCtx = ctx) => drawMangaShoutBurst(targetCtx, cx, cy, text, bOpts),
      drawMangaVsBadge: (cx, cy, vOpts = {}, targetCtx = ctx) => drawMangaVsBadge(targetCtx, cx, cy, vOpts),
      drawBurstBubble: (cx, cy, text, bOpts = {}, targetCtx = ctx) => drawBurstBubble(targetCtx, cx, cy, text, bOpts),
      drawSpeechBubble: (rect, textOrOpts, bOpts, targetCtx = ctx) => drawSpeechBubble(targetCtx, rect, textOrOpts, bOpts),
      drawMangaProps: (kind, rect, pOpts = {}, targetCtx = ctx) => drawMangaProps(targetCtx, kind, rect, pOpts),
      drawBrokenChain: (rect, pOpts = {}, targetCtx = ctx) => drawBrokenChain(targetCtx, rect, pOpts),
      drawComicLightning: (rect, pOpts = {}, targetCtx = ctx) => drawComicLightning(targetCtx, rect, pOpts),
      drawComicChecklist: (rect, pOpts = {}, targetCtx = ctx) => drawComicChecklist(targetCtx, rect, pOpts),
      drawComicImpactMark: (cx, cy, kind, pOpts = {}, targetCtx = ctx) => drawComicImpactMark(targetCtx, cx, cy, kind, pOpts),
      drawMangaStepCard: (rect, pOpts = {}, targetCtx = ctx) => drawMangaStepCard(targetCtx, rect, pOpts),
      drawMangaContrastBars: (rect, pOpts = {}, targetCtx = ctx) => drawMangaContrastBars(targetCtx, rect, pOpts),
      drawMangaSfxStamp: (cx, cy, text, pOpts = {}, targetCtx = ctx) => drawMangaSfxStamp(targetCtx, cx, cy, text, pOpts),
      drawMangaIdeaCard: (rect, pOpts = {}, targetCtx = ctx) => drawMangaIdeaCard(targetCtx, rect, pOpts),
      drawMangaSoundMeter: (rect, pOpts = {}, targetCtx = ctx) => drawMangaSoundMeter(targetCtx, rect, pOpts),
      drawMangaActionButton: (rect, text, pOpts = {}, targetCtx = ctx) => drawMangaActionButton(targetCtx, rect, text, pOpts),
      drawMangaStampSeal: (cx, cy, text, pOpts = {}, targetCtx = ctx) => drawMangaStampSeal(targetCtx, cx, cy, text, pOpts),
      drawMangaSixGrid: (bounds, items, pOpts = {}, targetCtx = ctx) => drawMangaSixGrid(targetCtx, bounds, items, pOpts),
      drawComicSparkles: (cx, cy, r, pOpts = {}, targetCtx = ctx) => drawComicSparkles(targetCtx, cx, cy, r, pOpts),
      yazai: (img, poseCfg, x, y, yOpts = {}, targetCtx = ctx) => drawYazaiSprite(targetCtx, img, poseCfg, x, y, yOpts),
      character: (img, poseCfg, x, y, yOpts = {}, targetCtx = ctx) => drawYazaiSprite(targetCtx, img, poseCfg, x, y, yOpts),
      renderTransitions: (t, cuts, tOpts = {}, targetCtx = ctx) =>
        renderTransitions(targetCtx, t, cuts, {width: W, height: H, subTop, ...tOpts}),
      drawMangaCaption: (textOrT, tlOrOpts, cOpts, targetCtx = ctx) => {
        if (typeof textOrT === 'string') {
          return drawMangaCaption(targetCtx, textOrT, {width: W, height: H, subTop, ...(tlOrOpts || {})});
        }
        return drawMangaCaption(targetCtx, textOrT, tlOrOpts, {width: W, height: H, subTop, ...(cOpts || {})});
      },
      drawSinglePassHalftone: (grayDrawFn, hOpts = {}, targetCtx = ctx) =>
        drawSinglePassHalftone(targetCtx, hOpts.width || W, hOpts.height || H, grayDrawFn, hOpts),
      drawMangaHatching: (x, y, w, h, hOpts = {}, targetCtx = ctx) =>
        drawMangaHatching(targetCtx, x, y, w, h, hOpts),
      drawDiagonalPanelStage: (panels, sOpts = {}, targetCtx = ctx) =>
        drawDiagonalPanelStage(targetCtx, sOpts.width || W, sOpts.height || H, panels, sOpts),
      drawMangaNarrationStrip: (text, nOpts = {}, targetCtx = ctx) =>
        drawMangaNarrationStrip(targetCtx, text, {width: W, height: H, ...nOpts}),
      renderSubtitle: (t, tl, sOpts = {}, targetCtx = ctx) =>
        drawMangaCaption(targetCtx, t, tl, {width: W, height: H, subTop, ratio: preset.id, ...sOpts}),
    };
  }

  
  function getStylePhysics() {
    const lib = (root && root.JACKY_STYLE_PHYSICS) || (typeof require === "function" ? (() => { try { return require("../_shared/style-physics.js"); } catch { return null; } })() : null);
    if (!lib) return null;
    const spec = lib.getPhysicsForStyle("manga-halftone");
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
    PANEL_BORDER_WIDTH,
    PANEL_LAYOUTS,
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
    MANGA_YAZAI_MANIFEST,
    YAZAI_POSE_ALIASES,
    resolveYazaiPoseName,
    disp,
    dispItalic,
    ui,
    hand,
    latin,
    latinItalic,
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
    tracePolygon,
    polygonBounds,
    drawMangaPaper,
    drawChapterStamp,
    drawHalftonePattern,
    drawSpeedLines,
    drawMangaTag,
    drawMangaShoutBurst,
    drawMangaVsBadge,
    drawBurstBubble,
    drawSpeechBubble,
    computeMangaLayout,
    drawMangaPanels,
    drawBrokenChain,
    drawComicLightning,
    drawComicChecklist,
    drawComicImpactMark,
    drawMangaStepCard,
    drawMangaContrastBars,
    drawMangaSfxStamp,
    drawMangaIdeaCard,
    drawMangaSoundMeter,
    drawMangaActionButton,
    drawMangaStampSeal,
    drawMangaSixGrid,
    drawComicSparkles,
    drawMangaProps,
    evalYazaiMangaMotion,
    resolveYazaiFace,
    drawYazaiFace,
    drawBuiltinMangaYazai,
    drawYazaiSprite,
    drawCharacterSlot,
    resolveCharacterMode,
    tokenizeSubtitle,
    drawMangaCaption,
    MANGA_V2_PALETTE,
    MANGA_V2_FONTS,
    drawSinglePassHalftone,
    drawMangaHatching,
    drawDiagonalPanelStage,
    resolveClampedCaption,
    drawMangaNarrationStrip,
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
    root.MANGA_HALFTONE = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
