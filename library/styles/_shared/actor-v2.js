/* 统一 Actor v2 角色演艺接口（library/styles/_shared/actor-v2.js）
 *
 * 设计目标：
 *   1. 导出 createActor({ style, ip, kit, assets }) 及配套规范工具，彻底解耦「镜头导演调用」与「底层角色资产实现」
 *   2. 严格落实 4 种 IP 模式与版权红线：
 *        - 'yazai'   : 仅开发演示/内部使用（对外导出包 0 残留；资产缺席时确定性降级至 neutral 或 none）
 *        - 'neutral' : 对外免费版与 Pro 版默认内置的原创几何活木偶（零保留 IP 特征，零外部图片依赖）
 *        - 'none'    : 无 IP 纯风格版（render 静默无绘制，能力表明确声明 hasActor: false）
 *        - 'custom'  : 用户自定义 IP 身份包（支持自定义 rig+分件 或自定义静态多姿势/单图目录，按能力确定性降级）
 *   3. 统一方法：play / pointAt / lookAt / emote / enter / exit / capabilities / render
 *   4. 能力声明与优雅降级：对缺失动作或缺失英雄姿势给出确定性降级策略与切镜建议（cutHint），绝不报错或硬滑纸片
 *   5. 工程红线：零外部依赖、零 Math.random()、零 ctx.strokeText、任意 seek(t) 逐像素确定、严格等比刚体缩放
 */
(function (root) {
  'use strict';

  const IP_MODES = Object.freeze(['yazai', 'neutral', 'none', 'custom']);
  const PUBLIC_IP_MODES = Object.freeze(['neutral', 'none', 'custom']);

  const ENTER_MODES = Object.freeze([
    'slide-left',
    'slide-right',
    'pop',
    'walk-in',
    'peek-in',
    'fade',
    'cut',
  ]);

  const EXIT_MODES = Object.freeze([
    'slide-left',
    'slide-right',
    'pop-out',
    'walk-out',
    'fade',
    'cut',
  ]);

  const PLANAR_MOTION_MODES = Object.freeze([
    'hop-arc',
    'slot-slide',
    'stopmotion-pop',
    'spring-bounce',
    'bump-trigger',
    'ride-carrier',
  ]);

  const PLANAR_STEP_FPS = Object.freeze([8, 12, 24]);
  const PLANAR_MAX_ROT_DEG = 7;

  function getPuppetRuntime() {
    if (root && root.JACKY_PUPPET_2D) return root.JACKY_PUPPET_2D;
    if (typeof require === 'function') {
      try {
        return require('./puppet-2d.js');
      } catch {
        /* 独立加载时走内置兜底 */
      }
    }
    return null;
  }

  function getClipActorRuntime() {
    if (root && root.JACKY_CLIP_ACTOR) return root.JACKY_CLIP_ACTOR;
    if (typeof require === 'function') {
      try {
        return require('./clip-actor.js');
      } catch {
        /* 独立加载时走内置兜底 */
      }
    }
    return null;
  }

  function clamp(v, lo = 0, hi = 1) {
    return Math.max(lo, Math.min(hi, v));
  }

  function outCubic(t) {
    const k = clamp(t, 0, 1);
    return 1 - Math.pow(1 - k, 3);
  }

  function inCubic(t) {
    const k = clamp(t, 0, 1);
    return k * k * k;
  }

  function outBack(t, s = 1.45) {
    const k = clamp(t, 0, 1) - 1;
    return 1 + (s + 1) * k * k * k + s * k * k;
  }

  function resolveIpMode(input) {
    if (input && typeof input === 'object') {
      if (input.mode) return resolveIpMode(input.mode);
      if (input.dir || input.customDir || input.poses || input.rig) return 'custom';
    }
    const raw = String(input ?? 'neutral').trim().toLowerCase();
    if (raw === 'none' || raw === 'off' || raw === 'empty' || raw === 'graphic') return 'none';
    if (raw === 'yazai') return 'yazai';
    if (raw === 'custom' || raw === 'user' || raw === 'own') return 'custom';
    return 'neutral';
  }

  /**
   * 评估确定性入场偏移、缩放、透明度与动作建议（不修改任何随机状态）。
   */
  function evalEntrance(mode = 'cut', progress = 1) {
    const m = String(mode || 'cut').trim().toLowerCase();
    const p = clamp(Number(progress ?? 1), 0, 1);
    if (m === 'cut' || p >= 1) {
      return {mode: m, progress: p, dx: 0, dy: 0, scale: 1, alpha: 1, actionOverride: null, active: p < 1};
    }
    if (m === 'fade') {
      return {mode: m, progress: p, dx: 0, dy: 0, scale: 1, alpha: outCubic(p), actionOverride: null, active: true};
    }
    if (m === 'pop') {
      const s = Math.max(0.05, outBack(p, 1.35));
      return {mode: m, progress: p, dx: 0, dy: (1 - outCubic(p)) * 28, scale: s, alpha: clamp(p * 3.5, 0, 1), actionOverride: null, active: true};
    }
    if (m === 'slide-left') {
      const k = 1 - outCubic(p);
      return {mode: m, progress: p, dx: -260 * k, dy: 0, scale: 1, alpha: clamp(p * 3, 0, 1), actionOverride: null, active: true};
    }
    if (m === 'slide-right') {
      const k = 1 - outCubic(p);
      return {mode: m, progress: p, dx: 260 * k, dy: 0, scale: 1, alpha: clamp(p * 3, 0, 1), actionOverride: null, active: true};
    }
    if (m === 'walk-in') {
      const k = 1 - outCubic(p);
      return {
        mode: m,
        progress: p,
        dx: -320 * k,
        dy: 0,
        scale: 1,
        alpha: clamp(p * 4, 0, 1),
        actionOverride: p < 0.96 ? 'walk' : null,
        active: true,
      };
    }
    if (m === 'peek-in') {
      const k = 1 - outCubic(p);
      return {
        mode: m,
        progress: p,
        dx: 0,
        dy: 140 * k,
        scale: 1,
        alpha: clamp(p * 3.5, 0, 1),
        actionOverride: 'peek',
        active: true,
      };
    }
    return {mode: m, progress: p, dx: 0, dy: 0, scale: 1, alpha: 1, actionOverride: null, active: false};
  }

  /**
   * 评估确定性退场偏移、缩放、透明度与动作建议。
   */
  function evalExit(mode = 'cut', progress = 0) {
    const m = String(mode || 'cut').trim().toLowerCase();
    const p = clamp(Number(progress ?? 0), 0, 1);
    if (p <= 0) {
      return {mode: m, progress: 0, dx: 0, dy: 0, scale: 1, alpha: 1, actionOverride: null, active: false};
    }
    if (m === 'cut') {
      return {mode: m, progress: p, dx: 0, dy: 0, scale: 1, alpha: p >= 1 ? 0 : 1, actionOverride: null, active: p > 0};
    }
    if (m === 'fade') {
      return {mode: m, progress: p, dx: 0, dy: 0, scale: 1, alpha: 1 - inCubic(p), actionOverride: null, active: true};
    }
    if (m === 'pop-out') {
      const k = inCubic(p);
      return {mode: m, progress: p, dx: 0, dy: 24 * k, scale: Math.max(0.05, 1 - 0.85 * k), alpha: 1 - k, actionOverride: null, active: true};
    }
    if (m === 'slide-left') {
      const k = inCubic(p);
      return {mode: m, progress: p, dx: -260 * k, dy: 0, scale: 1, alpha: 1 - k, actionOverride: null, active: true};
    }
    if (m === 'slide-right') {
      const k = inCubic(p);
      return {mode: m, progress: p, dx: 260 * k, dy: 0, scale: 1, alpha: 1 - k, actionOverride: null, active: true};
    }
    if (m === 'walk-out') {
      const k = inCubic(p);
      return {
        mode: m,
        progress: p,
        dx: 320 * k,
        dy: 0,
        scale: 1,
        alpha: 1 - clamp((p - 0.65) / 0.35, 0, 1),
        actionOverride: 'walk',
        active: true,
      };
    }
    return {mode: m, progress: p, dx: 0, dy: 0, scale: 1, alpha: 1 - p, actionOverride: null, active: true};
  }

  function normalizePlanarStepFps(rawFps, fallback = 12) {
    const n = Number(rawFps);
    if (n === 8 || n === 12 || n === 24) return n;
    if (!Number.isFinite(n) || n <= 0) return fallback;
    if (n <= 10) return 8;
    if (n <= 18) return 12;
    return 24;
  }

  /**
   * 平面媒介物理移动与接触触发原语（确定性纯函数，零 Math.random）：
   *   - 支持 6 种平面媒介驱动模式：
   *       'hop-arc'        弧线小跳（支持多跳与落地触发）
   *       'slot-slide'     纸槽滑入（沿槽道滑入到位并阻尼停稳）
   *       'stopmotion-pop' 8/12fps 定格小跳（复古拍二/拍三步进质感）
   *       'spring-bounce'  桌面弹性吸附（欠阻尼弹簧吸附与轻微回弹）
   *       'bump-trigger'   接触撞击触发（蓄力加速撞击 → contactHit 触发 → 弹性回退）
   *       'ride-carrier'   乘载体共生（随窗口/道具轨迹同步移动并带惯性微倾与呼吸）
   *   - 严格等比刚体缩放：仅输出单值 scale（scaleX === scaleY）
   *   - 倾角安全护栏：rotDeg 严格钳制在 [-7, 7]
   *   - 帧率量化：支持 stepFps = 8 | 12 | 24，返回确定性 stepFrame
   */
  function evalPlanarMotion(mode = 'hop-arc', progress = 0, opts = {}) {
    const rawMode = String(mode || 'hop-arc').trim().toLowerCase();
    const m = PLANAR_MOTION_MODES.includes(rawMode) ? rawMode : 'hop-arc';
    const p = clamp(Number.isFinite(Number(progress)) ? Number(progress) : 0, 0, 1);

    const defaultFpsByMode = {
      'hop-arc': 12,
      'slot-slide': 12,
      'stopmotion-pop': 8,
      'spring-bounce': 24,
      'bump-trigger': 12,
      'ride-carrier': 24,
    };
    const stepFps = normalizePlanarStepFps(opts.stepFps, defaultFpsByMode[m] || 12);
    const duration = Math.max(0.05, Number(opts.duration) || 1.0);
    const totalSteps = Math.max(1, Math.round(duration * stepFps));
    const stepFrame = p >= 1 ? totalSteps : Math.min(totalSteps, Math.floor(p * totalSteps + 1e-6));
    const qp = p >= 1 ? 1 : (stepFrame / totalSteps);

    const maxRot = clamp(Math.abs(Number(opts.maxRotDeg ?? PLANAR_MAX_ROT_DEG)), 0, PLANAR_MAX_ROT_DEG);
    const baseScale = clamp(Number(opts.scale ?? 1) || 1, 0.2, 2.5);

    let dx = 0;
    let dy = 0;
    let rotDeg = 0;
    let scale = baseScale;
    let contactHit = false;

    if (m === 'hop-arc') {
      const fromX = Number(opts.fromX ?? 0) || 0;
      const fromY = Number(opts.fromY ?? 0) || 0;
      const distX = Number(opts.distX ?? ((opts.toX !== undefined ? Number(opts.toX) : fromX) - fromX)) || 0;
      const distY = Number(opts.distY ?? ((opts.toY !== undefined ? Number(opts.toY) : fromY) - fromY)) || 0;
      const hops = Math.max(1, Math.round(Number(opts.hops ?? 1) || 1));
      const arcHeight = Math.max(0, Number(opts.arcHeight ?? opts.hopHeight ?? 90));
      const phase = qp * hops;
      const hopIdx = Math.min(hops - 1, Math.floor(phase));
      const subP = qp >= 1 ? 1 : clamp(phase - hopIdx, 0, 1);
      const travelK = (hopIdx + (0.35 * subP + 0.65 * outCubic(subP))) / hops;

      dx = fromX + distX * travelK;
      dy = fromY + distY * travelK - Math.sin(subP * Math.PI) * arcHeight;
      const dirSign = distX !== 0 ? Math.sign(distX) : (Number(opts.dir) || 1);
      rotDeg = qp >= 1 ? 0 : Math.cos(subP * Math.PI) * Math.min(maxRot, 5.5) * dirSign;
      const popAmp = clamp(Number(opts.popAmp ?? 0), -0.12, 0.12);
      scale = baseScale * (1 + Math.sin(subP * Math.PI) * popAmp);
      const hitAt = clamp(Number(opts.hitAt ?? 0.9), 0.1, 1.0);
      contactHit = qp >= 1 || subP >= hitAt;
    } else if (m === 'slot-slide') {
      const dir = String(opts.dir || 'left').trim().toLowerCase();
      const hasCustomSpan = opts.fromX !== undefined || opts.toX !== undefined || opts.distX !== undefined
        || opts.fromY !== undefined || opts.toY !== undefined || opts.distY !== undefined;
      let fromX = Number(opts.fromX ?? 0) || 0;
      let fromY = Number(opts.fromY ?? 0) || 0;
      let toX = Number(opts.toX ?? (opts.distX !== undefined ? fromX + Number(opts.distX) : fromX)) || 0;
      let toY = Number(opts.toY ?? (opts.distY !== undefined ? fromY + Number(opts.distY) : fromY)) || 0;
      if (!hasCustomSpan) {
        if (dir === 'right') { fromX = 180; toX = 0; }
        else if (dir === 'up') { fromY = -140; toY = 0; }
        else if (dir === 'down') { fromY = 140; toY = 0; }
        else { fromX = -180; toX = 0; }
      }
      const easeK = outBack(qp, Number(opts.overshoot ?? 0.65));
      dx = fromX + (toX - fromX) * easeK;
      dy = fromY + (toY - fromY) * easeK;
      const tiltSign = (toX - fromX) !== 0 ? Math.sign(toX - fromX) : (dir === 'right' ? -1 : 1);
      rotDeg = qp >= 1 ? 0 : tiltSign * (1 - outCubic(qp)) * Math.min(maxRot, 4.5);
      scale = baseScale;
      const hitAt = clamp(Number(opts.hitAt ?? 0.88), 0.1, 1.0);
      contactHit = qp >= hitAt;
    } else if (m === 'stopmotion-pop') {
      const fromX = Number(opts.fromX ?? 0) || 0;
      const fromY = Number(opts.fromY ?? 0) || 0;
      const distX = Number(opts.distX ?? ((opts.toX !== undefined ? Number(opts.toX) : fromX) - fromX)) || 0;
      const distY = Number(opts.distY ?? ((opts.toY !== undefined ? Number(opts.toY) : fromY) - fromY)) || 0;
      const hops = Math.max(1, Math.round(Number(opts.hops ?? 1) || 1));
      const arcHeight = Math.max(0, Number(opts.arcHeight ?? opts.hopHeight ?? 68));
      const phase = qp * hops;
      const hopIdx = Math.min(hops - 1, Math.floor(phase));
      const subP = qp >= 1 ? 1 : clamp(phase - hopIdx, 0, 1);

      dx = fromX + distX * qp;
      dy = fromY + distY * qp - Math.sin(subP * Math.PI) * arcHeight;
      const alt = stepFrame % 2 === 0 ? 1 : -1;
      rotDeg = qp >= 1 ? 0 : alt * Math.sin(subP * Math.PI) * Math.min(maxRot, 5.2);
      const popAmp = clamp(Number(opts.popAmp ?? 0.05), 0, 0.15);
      scale = qp >= 1 ? baseScale : baseScale * (1 + Math.sin(subP * Math.PI) * popAmp);
      const hitAt = clamp(Number(opts.hitAt ?? 0.85), 0.1, 1.0);
      contactHit = qp >= 1 || subP >= hitAt;
    } else if (m === 'spring-bounce') {
      const damping = Math.max(1.5, Number(opts.damping ?? 6.2));
      const freq = Math.max(1.0, Number(opts.freq ?? 14.5));
      const springVal = qp >= 1 ? 1 : (1 - Math.exp(-damping * qp) * Math.cos(freq * qp));
      const fromX = Number(opts.fromX ?? 0) || 0;
      const toX = Number(opts.toX ?? (opts.distX !== undefined ? fromX + Number(opts.distX) : fromX)) || 0;
      const hasCustomY = opts.fromY !== undefined || opts.toY !== undefined || opts.distY !== undefined;
      const fromY = hasCustomY
        ? (Number(opts.fromY ?? 0) || 0)
        : -Math.abs(Number(opts.dropY ?? 72));
      const toY = hasCustomY
        ? (Number(opts.toY ?? (opts.distY !== undefined ? fromY + Number(opts.distY) : fromY)) || 0)
        : 0;

      dx = fromX + (toX - fromX) * springVal;
      dy = fromY + (toY - fromY) * springVal;
      const swing = qp >= 1 ? 0 : (Math.exp(-damping * qp) * Math.sin(freq * qp));
      const tiltDir = Number(opts.tiltDir ?? 1) || 1;
      rotDeg = swing * Math.min(maxRot, 5.8) * tiltDir;
      const fromScale = clamp(Number(opts.fromScale ?? 0.88), 0.2, 2.0);
      scale = fromScale + (baseScale - fromScale) * springVal;
      const hitAt = clamp(Number(opts.hitAt ?? 0.36), 0.05, 0.95);
      contactHit = qp >= hitAt;
    } else if (m === 'bump-trigger') {
      const dir = String(opts.dir || 'right').trim().toLowerCase();
      const hitAt = clamp(Number(opts.hitAt ?? 0.48), 0.15, 0.82);
      const hitWindow = clamp(Number(opts.hitWindow ?? 0.18), 0.04, 0.45);
      const fromX = Number(opts.fromX ?? 0) || 0;
      const fromY = Number(opts.fromY ?? 0) || 0;
      const bumpDist = Number(opts.bumpDist ?? 0) || 0;
      let strikeX = opts.distX !== undefined ? Number(opts.distX) : null;
      let strikeY = opts.distY !== undefined ? Number(opts.distY) : null;
      if (strikeX === null && strikeY === null) {
        if (dir === 'up') { strikeX = 0; strikeY = -(bumpDist || 96); }
        else if (dir === 'down') { strikeX = 0; strikeY = (bumpDist || 44); }
        else if (dir === 'left') { strikeX = -(bumpDist || 86); strikeY = 0; }
        else { strikeX = (bumpDist || 86); strikeY = 0; }
      } else {
        strikeX = Number(strikeX ?? 0) || 0;
        strikeY = Number(strikeY ?? 0) || 0;
      }
      const arcHeight = Math.max(0, Number(opts.arcHeight ?? (dir === 'down' ? 76 : 0)));
      const settleTo = clamp(Number(opts.settleTo ?? 0), 0, 1);

      let k = 0;
      let arcDy = 0;
      let impactPulse = 0;
      if (qp <= hitAt) {
        const u = qp / hitAt;
        k = Math.pow(u, 1.35);
        if (arcHeight > 0) arcDy = -Math.sin(u * Math.PI) * arcHeight;
        impactPulse = Math.pow(u, 4);
      } else {
        const v = (qp - hitAt) / Math.max(1e-6, 1 - hitAt);
        const rebound = 1 - outCubic(v);
        const dampedRing = Math.exp(-5.0 * v) * Math.sin(v * Math.PI * 2.0) * 0.12;
        k = settleTo + (1 - settleTo) * rebound - dampedRing;
        impactPulse = Math.max(0, 1 - v * 3.5);
      }

      dx = fromX + strikeX * k;
      dy = fromY + strikeY * k + arcDy;
      const leanSign = strikeX !== 0 ? Math.sign(strikeX) : (dir === 'up' ? -1 : 1);
      rotDeg = qp >= 1 ? 0 : (leanSign * k * Math.min(maxRot, 6.2));
      const popAmp = clamp(Number(opts.popAmp ?? 0.05), 0, 0.12);
      scale = baseScale * (1 + impactPulse * popAmp);
      contactHit = opts.latchHit
        ? (qp >= hitAt - 0.03)
        : (qp >= hitAt - 0.03 && qp <= Math.min(1, hitAt + hitWindow));
    } else if (m === 'ride-carrier') {
      const fromX = Number(opts.fromX ?? 0) || 0;
      const fromY = Number(opts.fromY ?? 0) || 0;
      const toX = Number(opts.toX ?? (opts.carrierDx !== undefined ? fromX + Number(opts.carrierDx) : (opts.distX !== undefined ? fromX + Number(opts.distX) : fromX))) || 0;
      const toY = Number(opts.toY ?? (opts.carrierDy !== undefined ? fromY + Number(opts.carrierDy) : (opts.distY !== undefined ? fromY + Number(opts.distY) : fromY))) || 0;
      const k = opts.linear ? qp : outCubic(qp);
      const bobAmp = Number(opts.bobAmp ?? 4.5);
      const bobFreq = Number(opts.bobFreq ?? 2.0);
      dx = fromX + (toX - fromX) * k;
      dy = fromY + (toY - fromY) * k + Math.sin(qp * Math.PI * 2 * bobFreq) * bobAmp;
      const carrierTilt = Number(opts.carrierTiltDeg ?? 0) || 0;
      const inertia = Math.sin(qp * Math.PI) * clamp((toX - fromX) * -0.02, -4.5, 4.5);
      rotDeg = carrierTilt + inertia;
      scale = baseScale;
      contactHit = Boolean(opts.attached ?? true);
    }

    const cleanNum = (v, digits = 3) => {
      const n = Number(v.toFixed(digits));
      return n === 0 ? 0 : n;
    };
    return {
      dx: cleanNum(dx, 3),
      dy: cleanNum(dy, 3),
      rotDeg: cleanNum(clamp(rotDeg, -PLANAR_MAX_ROT_DEG, PLANAR_MAX_ROT_DEG), 3),
      scale: cleanNum(clamp(scale, 0.2, 2.5), 4),
      stepFrame,
      contactHit: Boolean(contactHit),
    };
  }

  /**
   * 能力驱动的确定性优雅降级：
   *   - 不支持时绝不抛错、绝不硬滑静态纸片，而是明确返回降级动作与切镜提示（cutHint）。
   */
  function degradeAction(requestedAction, caps) {
    const raw = String(requestedAction || 'idle').trim().toLowerCase();
    if (!caps || !caps.hasActor) {
      return {
        action: 'none',
        requestedAction: raw,
        degraded: true,
        fallback: 'none',
        cutHint: 'pure-graphic',
      };
    }

    const supportedActions = new Set([...(caps.actions || []), ...(caps.v2Actions || [])]);
    const supportedHeroes = new Set(caps.heroPoses || []);

    if (raw === 'rest' || supportedActions.has(raw) || supportedHeroes.has(raw)) {
      return {
        action: raw,
        requestedAction: raw,
        degraded: false,
        fallback: null,
        cutHint: null,
      };
    }

    // 英雄姿势缺失时的确定性降级表
    const heroFallbacks = {
      sit: {fallback: 'idle', cutHint: 'cut-to-seated-card'},
      hold: {fallback: 'approve', cutHint: 'attach-prop-beside-actor'},
      shock: {fallback: 'surprise', cutHint: 'impact-flash-cut'},
      facepalm: {fallback: 'surprise', cutHint: 'impact-flash-cut'},
      ecu: {fallback: 'talk', cutHint: 'camera-push-head'},
    };
    if (heroFallbacks[raw]) {
      const f = heroFallbacks[raw];
      const chosen = supportedActions.has(f.fallback) ? f.fallback : (caps.actions[0] || 'idle');
      return {
        action: chosen,
        requestedAction: raw,
        degraded: true,
        fallback: chosen,
        cutHint: f.cutHint,
      };
    }

    // 静态贴图 custom-sprite 模式缺失关节动作时的确定性降级（严禁僵硬平移纸片模拟走路）
    const actionFallbacks = {
      walk: {fallback: 'hop', cutHint: 'cut-to-mark'},
      point: {fallback: 'idle', cutHint: 'stage-pointer-arrow'},
      think: {fallback: 'idle', cutHint: 'thought-bubble-overlay'},
      idea: {fallback: 'approve', cutHint: 'spark-burst-cut'},
      talk: {fallback: 'idle', cutHint: 'speech-bubble-beat'},
      peek: {fallback: 'idle', cutHint: 'frame-mask-crop'},
    };
    const fb = actionFallbacks[raw] || {fallback: 'idle', cutHint: 'hold-frame-cut'};
    const chosen = supportedActions.has(fb.fallback) ? fb.fallback : (caps.actions[0] || 'idle');
    return {
      action: chosen,
      requestedAction: raw,
      degraded: true,
      fallback: chosen,
      cutHint: fb.cutHint,
    };
  }

  const CEL_ACTION_ALIASES = Object.freeze({
    run: 'run',
    run_side: 'run',
    sprint: 'run',
    walk: 'run',
    kick: 'kick',
    break_panel: 'kick',
    pull: 'pull',
    pull_lever: 'pull',
    slump: 'slump_desk',
    slump_desk: 'slump_desk',
    sit: 'slump_desk',
    think: 'slump_desk',
    tired: 'slump_desk',
    shock: 'shock_jump',
    shock_jump: 'shock_jump',
    surprise: 'shock_jump',
    facepalm: 'shock_jump',
    catch: 'catch_cradle',
    catch_cradle: 'catch_cradle',
    hold: 'catch_cradle',
    point: 'point_hero',
    point_hero: 'point_hero',
    idle: 'point_hero',
    rest: 'point_hero',
    stand: 'point_hero',
    talk: 'point_hero',
    approve: 'point_hero',
    cheer: 'pull_4',
    celebrate: 'pull_4',
    idea: 'pull_4',
    hop: 'pull_4',
    thumbs_up: 'pull_4',
  });

  const DEFAULT_CEL_FACE_PALETTE = Object.freeze({
    eye: '#FFFFFF',
    yellow: '#FFD166',
    red: '#E63946',
    brow: '#FFFFFF',
    mouth: '#FFFFFF',
    visor: '#111318',
  });

  /**
   * 独立内置 14×10 高对比漫画黑面罩实时表情绘制（无需加载 puppet-2d.js 即可在纯黑面罩正中叠画锐利表情与说话口型）。
   */
  function drawCelVisorExpression(ctx, visorRect, expr = 'determined', t = 0, opts = {}) {
    if (!ctx || !visorRect || !(visorRect.w > 2 && visorRect.h > 2)) return false;
    const pal = {...DEFAULT_CEL_FACE_PALETTE, ...(opts.facePalette || {})};
    let key = String(expr || 'determined').trim().toLowerCase();
    const exprAlias = {
      tired: 'sleepy',
      sigh: 'sleepy',
      confused: 'thinking',
      doubt: 'thinking',
      excited: 'star',
      cheer: 'star',
      angry: 'determined',
      focus: 'determined',
      speaking: 'talk',
    };
    if (exprAlias[key]) key = exprAlias[key];
    const autoBlink = opts.autoBlink !== false;
    if (autoBlink && (key === 'happy' || key === 'idle' || key === 'determined')) {
      const cycle = (((Number(t) || 0) % 4.2) + 4.2) % 4.2;
      if (cycle > 4.02 && cycle < 4.18) key = 'blink';
    }

    const {x, y, w, h} = visorRect;
    const lookX = clamp(Number(opts.lookX) || 0, -1, 1);
    const lookY = clamp(Number(opts.lookY) || 0, -1, 1);
    const cx = x + w * 0.5 + lookX * w * 0.08;
    const cy = y + h * 0.5 + lookY * h * 0.06;
    const eyeOff = w * 0.23;
    const eyeY = cy - h * 0.06;
    const lw = Math.max(2.2, Math.min(w, h) * 0.082);
    const TAU = Math.PI * 2;
    const fps = Math.max(1, Number(opts.fps) || 12);
    const qt = Math.floor((Number(t) || 0) * fps + 1e-6) / fps;
    const speaking = Boolean(opts.speaking) || key === 'talk';

    const drawDotEye = (ex, ey, rx, ry) => {
      ctx.fillStyle = pal.eye;
      ctx.beginPath();
      ctx.ellipse(ex, ey, rx, ry, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = pal.visor;
      ctx.beginPath();
      ctx.arc(ex + rx * 0.24, ey - ry * 0.24, Math.max(1.1, rx * 0.28), 0, TAU);
      ctx.fill();
    };

    const drawTalkingMouth = () => {
      const open = 0.28 + 0.72 * Math.abs(Math.sin(qt * 11.0));
      ctx.fillStyle = pal.mouth;
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.20, w * (0.075 + 0.035 * open), h * (0.042 + 0.088 * open), 0, 0, TAU);
      ctx.fill();
    };

    ctx.save();
    if (typeof ctx.clip === 'function') {
      ctx.beginPath();
      ctx.ellipse(x + w * 0.5, y + h * 0.5, w * 0.54, h * 0.54, 0, 0, TAU);
      ctx.clip();
    }
    ctx.strokeStyle = pal.eye;
    ctx.fillStyle = pal.eye;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (key === 'blink') {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + s * eyeOff - w * 0.10, eyeY);
        ctx.lineTo(cx + s * eyeOff + w * 0.10, eyeY);
        ctx.stroke();
      }
      if (speaking) drawTalkingMouth();
      else {
        ctx.beginPath();
        ctx.arc(cx, cy + h * 0.14, w * 0.08, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
      }
    } else if (key === 'sleepy') {
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        ctx.beginPath();
        ctx.arc(ex, eyeY - h * 0.02, Math.min(w, h) * 0.14, 0.10 * Math.PI, 0.90 * Math.PI);
        ctx.stroke();
      }
      if (speaking) {
        drawTalkingMouth();
      } else {
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.085, cy + h * 0.20);
        ctx.quadraticCurveTo(cx, cy + h * 0.14, cx + w * 0.085, cy + h * 0.20);
        ctx.stroke();
      }
    } else if (key === 'star') {
      const r = Math.min(w, h) * 0.21;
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
      if (speaking) drawTalkingMouth();
      else {
        ctx.strokeStyle = pal.mouth;
        ctx.beginPath();
        ctx.arc(cx, cy + h * 0.13, w * 0.11, 0.08 * Math.PI, 0.92 * Math.PI);
        ctx.stroke();
      }
    } else if (key === 'shock') {
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        const dir = s < 0 ? 1 : -1;
        ctx.beginPath();
        ctx.moveTo(ex - dir * w * 0.10, eyeY - h * 0.11);
        ctx.lineTo(ex + dir * w * 0.075, eyeY);
        ctx.lineTo(ex - dir * w * 0.10, eyeY + h * 0.11);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.20, w * 0.085, h * 0.11, 0, 0, TAU);
      ctx.stroke();
    } else if (key === 'surprise') {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(cx + s * eyeOff, eyeY, Math.min(w, h) * 0.14, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = pal.eye;
        ctx.beginPath();
        ctx.arc(cx + s * eyeOff, eyeY, Math.min(w, h) * 0.055, 0, TAU);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.20, w * 0.07, h * 0.10, 0, 0, TAU);
      ctx.stroke();
    } else if (key === 'determined') {
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        drawDotEye(ex, eyeY + h * 0.04, w * 0.09, h * 0.13);
        ctx.strokeStyle = pal.brow;
        ctx.lineWidth = lw * 1.1;
        ctx.beginPath();
        ctx.moveTo(ex - s * w * 0.12, eyeY - h * 0.09);
        ctx.lineTo(ex + s * w * 0.10, eyeY - h * 0.20);
        ctx.stroke();
      }
      if (speaking) {
        drawTalkingMouth();
      } else {
        ctx.strokeStyle = pal.mouth;
        ctx.lineWidth = lw * 0.9;
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.10, cy + h * 0.20);
        ctx.quadraticCurveTo(cx, cy + h * 0.28, cx + w * 0.11, cy + h * 0.17);
        ctx.stroke();
      }
    } else if (key === 'thinking') {
      drawDotEye(cx - eyeOff, eyeY, w * 0.085, h * 0.115);
      drawDotEye(cx + eyeOff, eyeY - h * 0.04, w * 0.085, h * 0.115);
      ctx.beginPath();
      ctx.moveTo(cx - eyeOff - w * 0.09, eyeY - h * 0.17);
      ctx.lineTo(cx - eyeOff + w * 0.09, eyeY - h * 0.14);
      ctx.moveTo(cx + eyeOff - w * 0.09, eyeY - h * 0.23);
      ctx.lineTo(cx + eyeOff + w * 0.09, eyeY - h * 0.17);
      ctx.stroke();
      if (speaking) drawTalkingMouth();
      else {
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.08, cy + h * 0.21);
        ctx.lineTo(cx + w * 0.09, cy + h * 0.19);
        ctx.stroke();
      }
    } else if (key === 'happy') {
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        ctx.beginPath();
        ctx.arc(ex, eyeY + h * 0.06, Math.min(w, h) * 0.155, Math.PI * 1.10, Math.PI * 1.90);
        ctx.stroke();
      }
      if (speaking) drawTalkingMouth();
      else {
        ctx.beginPath();
        ctx.arc(cx, cy + h * 0.13, w * 0.10, 0.10 * Math.PI, 0.90 * Math.PI);
        ctx.stroke();
      }
    } else {
      for (const s of [-1, 1]) {
        drawDotEye(cx + s * eyeOff, eyeY, w * 0.09, h * 0.135);
      }
      if (speaking) drawTalkingMouth();
      else {
        ctx.beginPath();
        ctx.arc(cx, cy + h * 0.15, w * 0.085, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
      }
    }
    ctx.restore();
    return true;
  }

  /**
   * 独立内置漫画接触影（无需 puppet-2d.js 即可渲染干净等比椭圆形接触阴影）。
   */
  function drawCelContactShadow(ctx, x, y, widthPx, opts = {}) {
    if (!ctx || opts.shadow === false) return;
    const airRatio = clamp(Number(opts.airborneRatio) || 0, 0, 1.5);
    const s = clamp(1 - airRatio * 0.48, 0.34, 1);
    const alpha = clamp((Number(opts.shadowAlpha) || 0.24) * (1 - airRatio * 0.58), 0.05, 0.45);
    const rx = Math.max(12, widthPx * 0.44 * s);
    const ry = Math.max(4, rx * 0.22);
    ctx.save();
    ctx.fillStyle = `rgba(17, 19, 24, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(x + 4, y + 4, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /**
   * 创建纯手绘多帧动作原画（cel-actions）渲染后端：
   *   - 按 12fps 拍二确定性播放 4 帧手绘动作序列（run / kick / pull 等）及单帧手绘交互姿势
   *   - 精准对齐脚底锚点（或自定义锚点）、严格等比刚体缩放、水平翻转 flipX
   *   - 在空白纯黑面罩上严丝合缝叠画实时漫画表情与说话口型（0 歪斜、0 关节错位）
   */
  function createCelActionBackend({manifest = {}, frames = {}, style = 'manga-halftone'} = {}) {
    const defaultFps = Math.max(1, Number(manifest.fps) || 12);
    const manifestFrames = manifest.frames || {};
    const manifestSequences = manifest.sequences || {};
    const manifestPoses = manifest.poses || {};
    const facePalette = manifest.facePalette || DEFAULT_CEL_FACE_PALETTE;
    const availableFrameKeys = Object.keys(frames).filter((k) => Boolean(frames[k]));

    // 整理可用序列（仅保留至少 1 帧已加载的序列）
    const sequences = {};
    for (const [seqName, spec] of Object.entries(manifestSequences)) {
      const rawList = Array.isArray(spec) ? spec : (Array.isArray(spec && spec.frames) ? spec.frames : []);
      const valid = rawList.filter((fk) => Boolean(frames[fk]));
      if (valid.length > 0) {
        sequences[seqName] = {
          frames: valid,
          fps: Math.max(1, Number((spec && spec.fps) ?? defaultFps)),
          loop: spec && spec.loop !== undefined ? Boolean(spec.loop) : true,
        };
      }
    }

    const poses = {};
    for (const [poseName, fk] of Object.entries(manifestPoses)) {
      if (frames[fk]) poses[poseName] = fk;
    }

    const sequenceNames = Object.keys(sequences);
    const poseNames = Object.keys(poses);
    const supportedSet = new Set([...sequenceNames, ...poseNames, ...availableFrameKeys]);
    for (const [alias, target] of Object.entries(CEL_ACTION_ALIASES)) {
      if (supportedSet.has(target)) supportedSet.add(alias);
    }

    function resolveActionTarget(rawAction) {
      const key = String(rawAction || 'point_hero').trim().toLowerCase();
      if (sequences[key]) return {kind: 'sequence', name: key, seq: sequences[key]};
      if (frames[key]) return {kind: 'frame', name: key, frameKey: key};
      if (poses[key] && frames[poses[key]]) return {kind: 'frame', name: key, frameKey: poses[key]};
      const mapped = CEL_ACTION_ALIASES[key];
      if (mapped) {
        if (sequences[mapped]) return {kind: 'sequence', name: mapped, seq: sequences[mapped]};
        if (frames[mapped]) return {kind: 'frame', name: mapped, frameKey: mapped};
        if (poses[mapped] && frames[poses[mapped]]) return {kind: 'frame', name: mapped, frameKey: poses[mapped]};
      }
      if (frames.point_hero) return {kind: 'frame', name: 'point_hero', frameKey: 'point_hero'};
      const first = availableFrameKeys[0] || null;
      return first ? {kind: 'frame', name: first, frameKey: first} : null;
    }

    function resolveFrame(rawAction, t = 0, opts = {}) {
      const target = resolveActionTarget(rawAction);
      if (!target) return null;
      if (target.kind === 'sequence') {
        const seq = target.seq;
        const fps = Math.max(1, Number(opts.fps ?? seq.fps ?? defaultFps));
        const speed = Math.max(0.05, Number(opts.speed ?? 1) || 1);
        const startTime = Number(opts.startTime ?? 0) || 0;
        const loop = opts.loop !== undefined ? Boolean(opts.loop) : seq.loop;
        const count = seq.frames.length;
        let idx;
        if (Number.isInteger(opts.frameIndex)) {
          idx = clamp(opts.frameIndex, 0, count - 1);
        } else {
          const localT = Math.max(0, (Number(t) || 0) - startTime) * speed;
          const step = Math.floor(localT * fps + 1e-6);
          idx = loop ? (((step % count) + count) % count) : clamp(step, 0, count - 1);
        }
        const frameKey = seq.frames[idx];
        return {
          action: target.name,
          frameKey,
          frameIndex: idx,
          frameCount: count,
          fps,
          img: frames[frameKey],
          meta: manifestFrames[frameKey] || {},
        };
      }
      const fk = target.frameKey;
      return {
        action: target.name,
        frameKey: fk,
        frameIndex: 0,
        frameCount: 1,
        fps: defaultFps,
        img: frames[fk],
        meta: manifestFrames[fk] || {},
      };
    }

    function render(ctx, t = 0, transform = {}) {
      if (!ctx || availableFrameKeys.length === 0) {
        return {drawn: false, mode: 'cel-actions', reason: !ctx ? 'no-ctx' : 'no-cel-frames'};
      }
      const alpha = clamp(Number(transform.alpha ?? 1), 0, 1);
      if (alpha <= 0.001) return {drawn: false, mode: 'cel-actions', alpha: 0};

      const res = resolveFrame(transform.action || 'point_hero', t, {
        fps: transform.fps,
        speed: transform.speed,
        startTime: transform.startTime,
        loop: transform.loop,
        frameIndex: transform.frameIndex,
      });
      if (!res || !res.img) {
        return {drawn: false, mode: 'cel-actions', reason: 'missing-cel-frame'};
      }

      const img = res.img;
      const meta = res.meta || {};
      const imgW = Number(meta.width) || Number(img.naturalWidth || img.width) || 320;
      const imgH = Number(meta.height) || Number(img.naturalHeight || img.height) || 420;
      const refH = Number(meta.refH ?? manifest.refH) || imgH;

      const x = Number(transform.x) || 0;
      const y = Number(transform.y) || 0;
      const targetH = Math.max(40, Number(transform.height) || 380);
      const scale = Number.isFinite(Number(transform.scale))
        ? Math.max(0.05, Number(transform.scale))
        : (targetH / Math.max(1, refH));
      const flipX = Boolean(transform.flipX ?? transform.flip);
      const rotDeg = clamp(Number(transform.rotDeg ?? transform.tiltDeg ?? 0) || 0, -25, 25);

      const anchorKey = transform.anchorKey || 'foot';
      const anchor = (meta.anchors && meta.anchors[anchorKey])
        || meta.anchor
        || (meta.anchors && meta.anchors.foot)
        || {x: 0.5, y: 0.96};
      const ax = Number(anchor.x ?? 0.5);
      const ay = Number(anchor.y ?? 0.96);

      if (transform.shadow !== false) {
        drawCelContactShadow(ctx, x, y, imgW * scale * 0.72, {
          airborneRatio: Number(transform.airborneRatio ?? 0),
          shadowAlpha: transform.shadowAlpha,
        });
      }

      let visorRect = null;
      const expr = transform.expr || (transform.speaking ? 'talk' : 'determined');

      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.translate(x, y);
      if (Math.abs(rotDeg) > 1e-4) ctx.rotate((rotDeg * Math.PI) / 180);
      // 严格等比刚体缩放（仅允许水平翻转符号）
      ctx.scale(flipX ? -scale : scale, scale);
      const drawX = -imgW * ax;
      const drawY = -imgH * ay;
      ctx.drawImage(img, drawX, drawY, imgW, imgH);

      // 实时漫画黑面罩表情叠画（精确锁定标定中心 cx/cy 与安全椭圆 rx/ry）
      const v = meta.visor;
      if (v && transform.hideFace !== true) {
        const vx = Number.isFinite(Number(v.cx)) && Number.isFinite(Number(v.rx))
          ? drawX + (v.cx - v.rx) * imgW
          : drawX + (Number(v.x) || 0.25) * imgW;
        const vy = Number.isFinite(Number(v.cy)) && Number.isFinite(Number(v.ry))
          ? drawY + (v.cy - v.ry) * imgH
          : drawY + (Number(v.y) || 0.22) * imgH;
        const vw = Number.isFinite(Number(v.rx))
          ? (v.rx * 2) * imgW
          : (Number(v.w) || 0.35) * imgW;
        const vh = Number.isFinite(Number(v.ry))
          ? (v.ry * 2) * imgH
          : (Number(v.h) || 0.22) * imgH;
        visorRect = {x: vx, y: vy, w: vw, h: vh};
        drawCelVisorExpression(ctx, visorRect, expr, t, {
          facePalette: transform.facePalette || facePalette,
          lookX: transform.lookX,
          lookY: transform.lookY,
          speaking: Boolean(transform.speaking),
          autoBlink: transform.autoBlink,
          fps: res.fps,
        });
      }
      ctx.restore();

      return {
        drawn: true,
        mode: 'cel-actions',
        action: res.action,
        frameKey: res.frameKey,
        frameIndex: res.frameIndex,
        frameCount: res.frameCount,
        scale: Number(scale.toFixed(4)),
        flipX,
        expr,
        visorDrawn: Boolean(visorRect),
      };
    }

    return {
      fps: defaultFps,
      sequences: Object.freeze([...sequenceNames]),
      poses: Object.freeze([...poseNames]),
      frameKeys: Object.freeze([...availableFrameKeys]),
      actions: Object.freeze([...supportedSet]),
      resolveFrame,
      render,
    };
  }

  /**
   * 渲染静态自定义单图/多姿势贴图（用于 custom-sprite 后端，严格刚体等比缩放与 ±6° 微倾）。
   */
  function renderCustomSprite(ctx, poseImages, styleIp, state, t, transform, puppet) {
    const action = state.action || 'idle';
    const poseMap = {
      idle: 'stand',
      talk: 'stand',
      point: 'point',
      think: 'think',
      idea: 'idea',
      approve: 'approve',
      surprise: 'shock',
      hop: 'stand',
      peek: 'peek',
      sit: 'sit',
      hold: 'hold',
      ecu: 'ecu',
    };
    const key = poseMap[action] || 'stand';
    const img = poseImages[key] || poseImages[action] || poseImages.stand || Object.values(poseImages)[0];
    if (!img) return {drawn: false, reason: 'no-custom-image'};

    const poseCfg = (styleIp && styleIp.poses && (styleIp.poses[key] || styleIp.poses.stand)) || null;
    const refH = Number(poseCfg && poseCfg.refH) || Number(img.naturalHeight || img.height) || 561;
    const imgW = Number(poseCfg && poseCfg.width) || Number(img.naturalWidth || img.width) || 410;
    const imgH = Number(poseCfg && poseCfg.height) || Number(img.naturalHeight || img.height) || 577;
    const x = Number(transform.x) || 0;
    const y = Number(transform.y) || 0;
    const targetH = Math.max(40, Number(transform.height) || 340);
    const scale = Number.isFinite(Number(transform.scale)) ? Number(transform.scale) : (targetH / refH);
    const flip = Boolean(transform.flip);
    const alpha = clamp(Number(transform.alpha ?? 1), 0, 1);
    if (alpha <= 0.001) return {drawn: false};

    const st = puppet ? puppet.quantizeTime(t, 12) : Math.floor((Number(t) || 0) * 12) / 12;
    const hasExplicitPlanar = Boolean(transform.planarMotionApplied);
    const hopDy = hasExplicitPlanar
      ? 0
      : (action === 'hop' ? -Math.abs(Math.sin(st * Math.PI * 2.2)) * 34 : Math.sin(st * 2.5) * 2.5);
    const explicitRot = Number.isFinite(Number(transform.rotDeg)) ? Number(transform.rotDeg) : null;
    const tiltDeg = explicitRot !== null
      ? clamp(explicitRot, -PLANAR_MAX_ROT_DEG, PLANAR_MAX_ROT_DEG)
      : clamp(action === 'surprise' ? Math.sin(st * 16) * 4.5 : Math.sin(st * 1.8) * 1.8, -6, 6);
    const airborneRatio = Number.isFinite(Number(transform.airborneRatio))
      ? clamp(Number(transform.airborneRatio), 0, 1.5)
      : clamp(-hopDy / 60, 0, 1.2);

    if (transform.shadow !== false) {
      if (puppet) {
        puppet.drawContactShadow(ctx, x, y, imgW * scale * 0.65, {
          airborneRatio,
          lightDir: transform.lightDir,
        });
      } else {
        drawCelContactShadow(ctx, x, y, imgW * scale * 0.65, {airborneRatio});
      }
    }

    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(x, y + hopDy);
    ctx.rotate((tiltDeg * Math.PI) / 180);
    ctx.scale(flip ? -scale : scale, scale);
    const anchorKey = transform.anchorKey || 'foot';
    const foot = (poseCfg && poseCfg.anchors && (poseCfg.anchors[anchorKey] || poseCfg.anchors.foot)) || {x: 0.5, y: 0.9472};
    const drawX = -imgW * foot.x;
    const drawY = -imgH * foot.y;
    ctx.drawImage(img, drawX, drawY, imgW, imgH);
    const visor = poseCfg && poseCfg.visor;
    if (visor && transform.hideFace !== true && (transform.expr || transform.speaking)) {
      const vr = {
        x: drawX + (Number(visor.x) || 0.25) * imgW,
        y: drawY + (Number(visor.y) || 0.22) * imgH,
        w: (Number(visor.w) || 0.4) * imgW,
        h: (Number(visor.h) || 0.22) * imgH,
      };
      drawCelVisorExpression(ctx, vr, transform.expr || 'happy', t, {
        facePalette: transform.facePalette,
        lookX: transform.lookX,
        lookY: transform.lookY,
        speaking: Boolean(transform.speaking),
        autoBlink: transform.autoBlink,
        fps: Number((styleIp && styleIp.stepFps) || 12),
      });
    }
    ctx.restore();
    return {drawn: true, mode: 'custom-sprite', key, rotDeg: tiltDeg, scale: Number(scale.toFixed(4))};
  }

  /**
   * 统一工厂：createActor({ style, ip, kit, assets })
   */
  function createActor(config = {}) {
    const puppetMod = getPuppetRuntime();
    const clipMod = getClipActorRuntime();
    const style = String(config.style || (config.kit && config.kit.style) || 'manga-halftone');
    const kit = config.kit || {};
    const assets = config.assets || {};
    const requestedIpMode = resolveIpMode(config.ip ?? kit.ip ?? 'neutral');
    const customDir = (config.ip && typeof config.ip === 'object' && (config.ip.dir || config.ip.customDir))
      || config.customDir
      || kit.customDir
      || null;

    const rig = assets.rig || kit.rig || null;
    const partImages = assets.partImages || assets.parts || {};
    const heroImages = assets.heroImages || assets.poses || {};
    const styleIp = assets.styleIp || kit.styleIp || null;
    const celBundle = assets.cel || kit.cel || null;
    const celManifest = (celBundle && celBundle.manifest) || assets.celManifest || kit.celManifest || null;
    const celFrames = (celBundle && (celBundle.frames || (!celBundle.manifest ? celBundle : null)))
      || assets.celFrames
      || kit.celFrames
      || null;
    const hasCelActions = Boolean(
      celFrames
      && typeof celFrames === 'object'
      && Object.values(celFrames).some((img) => Boolean(img)),
    );
    const clipBundle = assets.clips || kit.clips || null;
    const clipManifest = (clipBundle && clipBundle.manifest) || assets.clipsManifest || kit.clipsManifest || null;
    const clipFrames = (clipBundle && (clipBundle.frames || (!clipBundle.manifest ? clipBundle : null)))
      || assets.clipFrames
      || kit.clipFrames
      || null;
    const hasClips = Boolean(
      clipMod
      && clipFrames
      && typeof clipFrames === 'object'
      && Object.values(clipFrames).some((arr) => Array.isArray(arr) && arr.length > 0),
    );
    const hasRigParts = Boolean(
      rig && rig.parts && Object.keys(rig.parts).length > 0 && Object.keys(partImages).length > 0,
    );
    const hasCustomPoses = Boolean(Object.keys(heroImages).length > 0 || assets.stand);

    // 解析最终生效后端与版权合规降级
    let effectiveIpMode = requestedIpMode;
    let backend = 'neutral-puppet';
    let degradedFrom = null;

    if (requestedIpMode === 'none') {
      backend = 'none';
    } else if (requestedIpMode === 'neutral') {
      backend = 'neutral-puppet';
    } else if (requestedIpMode === 'yazai') {
      if (hasCelActions) {
        backend = 'cel-actions';
      } else if (hasClips) {
        backend = 'clip-sequence';
      } else if (hasRigParts) {
        backend = 'puppet-2d';
      } else if (hasCustomPoses) {
        backend = 'custom-sprite';
      } else if (kit.strictNoFallback) {
        effectiveIpMode = 'none';
        backend = 'none';
        degradedFrom = 'yazai';
      } else {
        effectiveIpMode = 'neutral';
        backend = 'neutral-puppet';
        degradedFrom = 'yazai';
      }
    } else if (requestedIpMode === 'custom') {
      if (hasCelActions) {
        backend = 'cel-actions';
      } else if (hasClips) {
        backend = 'clip-sequence';
      } else if (hasRigParts) {
        backend = 'puppet-2d';
      } else if (hasCustomPoses) {
        backend = 'custom-sprite';
      } else if (kit.strictNoFallback) {
        effectiveIpMode = 'none';
        backend = 'none';
        degradedFrom = 'custom';
      } else {
        effectiveIpMode = 'neutral';
        backend = 'neutral-puppet';
        degradedFrom = 'custom';
      }
    }

    const celBackend = backend === 'cel-actions'
      ? createCelActionBackend({
        manifest: celManifest || {},
        frames: celFrames || {},
        style,
      })
      : null;

    const clipActor = backend === 'clip-sequence' && clipMod
      ? clipMod.createClipActor({
        manifest: clipManifest || {},
        frames: clipFrames || {},
        style,
        crossfadeDuration: kit.crossfadeDuration,
      })
      : null;
    const clipCaps = clipActor ? clipActor.capabilities() : null;

    const coreActions = puppetMod ? [...puppetMod.CORE_ACTIONS] : [
      'idle', 'talk', 'point', 'think', 'idea', 'approve', 'surprise', 'hop', 'peek', 'walk',
    ];
    const v2ExtraActions = puppetMod && Array.isArray(puppetMod.V2_EXTRA_ACTIONS)
      ? [...puppetMod.V2_EXTRA_ACTIONS]
      : [];
    const expressions = puppetMod ? [...puppetMod.EXPRESSIONS] : [
      'happy', 'blink', 'star', 'shock', 'talk', 'determined', 'sleepy',
    ];

    const availableHeroPoses = [];
    if (backend === 'cel-actions' && celBackend) {
      if (celBackend.frameKeys.includes('shock_jump')) availableHeroPoses.push('shock');
      if (celBackend.frameKeys.includes('catch_cradle')) availableHeroPoses.push('hold');
      if (celBackend.frameKeys.includes('slump_desk')) availableHeroPoses.push('sit');
    } else if (backend === 'puppet-2d' && puppetMod) {
      for (const [alias, key] of Object.entries(puppetMod.HERO_POSES)) {
        if (heroImages[key]) availableHeroPoses.push(alias);
      }
    } else if (backend === 'neutral-puppet') {
      availableHeroPoses.push('sit', 'hold', 'shock', 'facepalm', 'ecu');
    } else if (backend === 'custom-sprite') {
      for (const alias of ['sit', 'hold', 'shock', 'ecu']) {
        if (heroImages[alias] || (puppetMod && heroImages[puppetMod.HERO_POSES[alias]])) {
          availableHeroPoses.push(alias);
        }
      }
    } else if (backend === 'clip-sequence' && clipCaps) {
      if (clipCaps.clipActions.includes('shock_lean')) availableHeroPoses.push('shock');
      if (clipCaps.clipActions.includes('hold_think')) availableHeroPoses.push('hold');
    }

    const supportedActions = backend === 'none'
      ? []
      : (backend === 'cel-actions' && celBackend
        ? [...celBackend.actions]
        : (backend === 'clip-sequence' && clipCaps
          ? [...clipCaps.actions]
          : (backend === 'custom-sprite'
            ? ['idle', 'hop', 'approve', 'surprise', ...(heroImages.point ? ['point'] : []), ...(heroImages.think ? ['think'] : []), ...(heroImages.idea ? ['idea'] : []), ...(heroImages.peek ? ['peek'] : [])]
            : coreActions)));

    const caps = Object.freeze({
      style,
      ipMode: effectiveIpMode,
      requestedIpMode,
      degradedFrom,
      customDir,
      backend,
      hasActor: backend !== 'none',
      hasCelActions: backend === 'cel-actions',
      hasPuppetRig: backend === 'puppet-2d',
      hasClipSequence: backend === 'clip-sequence',
      hasHeroPoses: availableHeroPoses.length > 0,
      hasEcu: availableHeroPoses.includes('ecu'),
      hasVisorFace: backend === 'cel-actions' || backend === 'puppet-2d' || backend === 'neutral-puppet',
      actions: Object.freeze([...supportedActions]),
      v2Actions: Object.freeze(backend === 'puppet-2d' || backend === 'neutral-puppet' ? v2ExtraActions : []),
      celActions: Object.freeze(celBackend ? [...celBackend.sequences, ...celBackend.poses] : []),
      celFrames: Object.freeze(celBackend ? [...celBackend.frameKeys] : []),
      clipActions: Object.freeze(clipCaps ? [...clipCaps.clipActions] : []),
      heroPoses: Object.freeze([...availableHeroPoses]),
      expressions: Object.freeze(backend === 'none' ? [] : [...expressions]),
      fps: Number((celBackend && celBackend.fps) ?? (clipCaps && clipCaps.fps) ?? kit.stepFps ?? 12),
      deterministic: true,
      rigidScaleOnly: true,
    });

    const puppet = puppetMod && backend !== 'none' && backend !== 'clip-sequence' && backend !== 'cel-actions'
      ? puppetMod.createPuppet2D({
        mode: backend === 'puppet-2d' ? 'rig' : 'neutral',
        style,
        rig: backend === 'puppet-2d' ? rig : null,
        partImages,
        heroImages,
        styleIp,
        stepFps: caps.fps,
      })
      : null;

    // 确定性演艺状态（每次 seek(t) 前可由导演脚本设置，也可直接经 render transform 覆盖）
    const state = {
      action: 'idle',
      actionOpts: {},
      expr: null,
      target: null,
      lookTarget: null,
      enterState: null,
      exitState: null,
      planarState: null,
      lastDegradation: null,
    };

    function capabilities() {
      return caps;
    }

    function normalizeRequestedAction(action) {
      const raw = String(action || 'idle').trim().toLowerCase();
      if (raw === 'rest') return 'rest';
      if (backend === 'cel-actions' && (caps.actions.includes(raw) || caps.celFrames.includes(raw))) {
        return raw;
      }
      if (backend === 'clip-sequence' && (caps.clipActions.includes(raw) || caps.actions.includes(raw))) {
        return raw;
      }
      return puppetMod ? puppetMod.normalizeAction(raw) : raw;
    }

    function play(action, opts = {}) {
      const norm = normalizeRequestedAction(action);
      const res = degradeAction(norm, caps);
      state.action = res.action;
      state.actionOpts = {...opts};
      state.lastDegradation = res.degraded ? res : null;
      if (opts && opts.expr) {
        state.expr = puppetMod ? puppetMod.normalizeExpression(opts.expr) : String(opts.expr).toLowerCase();
      }
      if (opts && opts.target) {
        state.target = {x: Number(opts.target.x) || 0, y: Number(opts.target.y) || 0};
      }
      return {...res, opts: state.actionOpts};
    }

    function pointAt(targetX, targetY, opts = {}) {
      state.target = {x: Number(targetX) || 0, y: Number(targetY) || 0};
      state.lookTarget = {x: Number(targetX) || 0, y: Number(targetY) || 0};
      if (opts.keepAction) {
        return {
          action: state.action,
          requestedAction: 'point',
          degraded: !caps.actions.includes('point'),
          fallback: caps.actions.includes('point') ? null : state.action,
          cutHint: caps.actions.includes('point') ? null : 'stage-pointer-arrow',
          target: state.target,
        };
      }
      const res = play('point', {...opts, target: state.target});
      return {...res, target: state.target};
    }

    function reachTo(targetX, targetY, opts = {}) {
      state.target = {x: Number(targetX) || 0, y: Number(targetY) || 0};
      state.lookTarget = {x: Number(targetX) || 0, y: Number(targetY) || 0};
      const res = play('reach', {...opts, target: state.target});
      return {...res, target: state.target};
    }

    function lookAt(targetX, targetY) {
      state.lookTarget = {x: Number(targetX) || 0, y: Number(targetY) || 0};
      return {lookTarget: state.lookTarget, hasActor: caps.hasActor};
    }

    function emote(expr) {
      const norm = puppetMod ? puppetMod.normalizeExpression(expr) : String(expr || 'happy').toLowerCase();
      state.expr = norm;
      return {expr: norm, supported: caps.expressions.includes(norm)};
    }

    function enter(mode, p) {
      const ev = evalEntrance(mode, p);
      state.enterState = ev;
      return ev;
    }

    function exit(mode, p) {
      const ev = evalExit(mode, p);
      state.exitState = ev;
      return ev;
    }

    function planar(mode, p, opts = {}) {
      const ev = evalPlanarMotion(mode, p, opts);
      state.planarState = ev;
      return ev;
    }

    function reset() {
      state.action = 'idle';
      state.actionOpts = {};
      state.expr = null;
      state.target = null;
      state.lookTarget = null;
      state.enterState = null;
      state.exitState = null;
      state.planarState = null;
      state.lastDegradation = null;
      return true;
    }

    function getState() {
      return {
        action: state.action,
        actionOpts: {...state.actionOpts},
        expr: state.expr,
        target: state.target ? {...state.target} : null,
        lookTarget: state.lookTarget ? {...state.lookTarget} : null,
        enterState: state.enterState ? {...state.enterState} : null,
        exitState: state.exitState ? {...state.exitState} : null,
        lastDegradation: state.lastDegradation ? {...state.lastDegradation} : null,
      };
    }

    function render(ctx, t = 0, transform = {}) {
      if (backend === 'none' || !ctx) {
        return {drawn: false, backend, ipMode: effectiveIpMode, reason: backend === 'none' ? 'ip-none' : 'no-ctx'};
      }

      const ent = transform.enter ? evalEntrance(transform.enter.mode, transform.enter.p) : state.enterState;
      const ext = transform.exit ? evalExit(transform.exit.mode, transform.exit.p) : state.exitState;
      const pmSpec = transform.planarMotion !== undefined ? transform.planarMotion : state.planarState;
      const pm = pmSpec
        ? (typeof pmSpec.mode === 'string'
          ? evalPlanarMotion(pmSpec.mode, pmSpec.progress ?? pmSpec.p ?? 0, pmSpec)
          : pmSpec)
        : null;

      let dx = 0;
      let dy = 0;
      let mulScale = 1;
      let mulAlpha = 1;
      let extraRotDeg = 0;
      let actionOverride = null;

      if (ent && ent.active) {
        dx += ent.dx;
        dy += ent.dy;
        mulScale *= ent.scale;
        mulAlpha *= ent.alpha;
        if (ent.actionOverride) actionOverride = ent.actionOverride;
      }
      if (ext && ext.active) {
        dx += ext.dx;
        dy += ext.dy;
        mulScale *= ext.scale;
        mulAlpha *= ext.alpha;
        if (ext.actionOverride) actionOverride = ext.actionOverride;
      }
      if (pm) {
        dx += Number(pm.dx) || 0;
        dy += Number(pm.dy) || 0;
        mulScale *= clamp(Number(pm.scale ?? 1) || 1, 0.2, 2.5);
        extraRotDeg = clamp(Number(pm.rotDeg) || 0, -PLANAR_MAX_ROT_DEG, PLANAR_MAX_ROT_DEG);
      }

      const alpha = clamp(Number(transform.alpha ?? 1) * mulAlpha, 0, 1);
      if (alpha <= 0.001) {
        return {drawn: false, backend, ipMode: effectiveIpMode, alpha: 0};
      }

      const rawAction = transform.action || actionOverride || state.action || 'idle';
      const resolved = degradeAction(
        normalizeRequestedAction(rawAction),
        caps,
      );

      const mergedTransform = {
        ...state.actionOpts,
        ...transform,
        x: (Number(transform.x) || 0) + dx,
        y: (Number(transform.y) || 0) + dy,
        alpha,
        action: resolved.action,
        expr: transform.expr ?? state.expr ?? state.actionOpts.expr,
        target: transform.target ?? state.target,
        lookTarget: transform.lookTarget ?? state.lookTarget,
      };
      if (pm) {
        mergedTransform.planarMotionApplied = true;
        mergedTransform.rotDeg = clamp((Number(transform.rotDeg) || 0) + extraRotDeg, -PLANAR_MAX_ROT_DEG, PLANAR_MAX_ROT_DEG);
        if (mergedTransform.airborneRatio === undefined) {
          mergedTransform.airborneRatio = clamp(-(Number(pm.dy) || 0) / 70, 0, 1.5);
        }
      }
      if (Number.isFinite(Number(transform.scale))) {
        mergedTransform.scale = Number(transform.scale) * mulScale;
      } else if (Number.isFinite(Number(transform.height))) {
        mergedTransform.height = Number(transform.height) * mulScale;
      }

      const withPlanarMeta = (out) => (pm
        ? {...out, backend, ipMode: effectiveIpMode, planarMotion: pm, degradation: resolved.degraded ? resolved : null}
        : {...out, backend, ipMode: effectiveIpMode, degradation: resolved.degraded ? resolved : null});

      if (backend === 'cel-actions' && celBackend) {
        const out = celBackend.render(ctx, t, mergedTransform);
        return withPlanarMeta(out);
      }

      if (backend === 'clip-sequence' && clipActor) {
        const out = clipActor.render(ctx, t, mergedTransform);
        return withPlanarMeta(out);
      }

      if (backend === 'custom-sprite') {
        const poseBag = assets.stand ? {stand: assets.stand, ...heroImages} : heroImages;
        const out = renderCustomSprite(ctx, poseBag, styleIp, {...state, action: resolved.action}, t, mergedTransform, puppetMod);
        return withPlanarMeta(out);
      }

      let out;
      if (pm && Math.abs(extraRotDeg) > 1e-4) {
        ctx.save();
        ctx.translate(mergedTransform.x, mergedTransform.y);
        ctx.rotate((extraRotDeg * Math.PI) / 180);
        ctx.translate(-mergedTransform.x, -mergedTransform.y);
        out = puppet.render(ctx, t, mergedTransform);
        ctx.restore();
      } else {
        out = puppet.render(ctx, t, mergedTransform);
      }
      return withPlanarMeta(out);
    }

    return {
      play,
      pointAt,
      reachTo,
      lookAt,
      emote,
      enter,
      exit,
      planar,
      capabilities,
      render,
      reset,
      getState,
    };
  }

  const api = {
    IP_MODES,
    PUBLIC_IP_MODES,
    ENTER_MODES,
    EXIT_MODES,
    PLANAR_MOTION_MODES,
    PLANAR_STEP_FPS,
    PLANAR_MAX_ROT_DEG,
    resolveIpMode,
    evalEntrance,
    evalExit,
    evalPlanarMotion,
    degradeAction,
    createActor,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JACKY_ACTOR_V2 = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
