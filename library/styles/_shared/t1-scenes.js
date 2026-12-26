// Explicit TL.motionV3 opt-in. The same frame boundaries drive seek and the board.
(function (root) {
  'use strict';
  const frameAt = (t, fps) => Math.ceil(t * fps - 1e-8);
  const grid = n => Math.round(n / 4) * 4;
  function prepare(tl) {
    const fps = tl.fps || 30;
    const shots = tl.shots.map((s, i) => {
      const from = s.from ?? frameAt(s.start, fps);
      const to = s.to ?? frameAt(s.end, fps);
      return {...s, id: s.id ?? 'S' + (i + 1), from, to, start: from / fps, end: to / fps,
        dependsOn: s.dependsOn ?? [], events: s.events?.map(e => ({...e, frame: e.frame ?? frameAt(e.at, fps)}))};
    });
    tl.shots = shots;
    tl.duration ??= shots.at(-1).end;
    tl.fps = fps;
    root.__motionPlan ??= () => ({schema: 1, fps, shots, timing: tl.timing});
    return tl.motionV3;
  }
  function index(tl, t) {
    const frame = Math.floor(t * tl.fps + 1e-8);
    const i = tl.shots.findIndex(s => frame < s.to);
    return i < 0 ? tl.shots.length - 1 : i;
  }
  function hud(tl, t) {
    const frame = Math.floor(t * tl.fps + 1e-8);
    const awards = tl.shots.flatMap(s => s.events || [])
      .filter(e => e.frame <= frame && (Number.isFinite(e.xp) || e.hud))
      .sort((a, b) => a.frame - b.frame);
    const state = {...tl.motionV3.initialHUD, xp: tl.motionV3.initialXP ?? 0};
    for (const e of awards) {
      for (const key of ['level', 'hp', 'coins', 'skills']) {
        if (e.hud?.[key] != null) state[key] = e.hud[key];
      }
      if (Number.isFinite(e.xp)) state.xp = Math.max(0, Math.min(1, state.xp + e.xp));
    }
    state.levelUp = frame - (awards.at(-1)?.frame ?? -Infinity) < tl.fps * 0.5;
    return state;
  }
  async function preload(tl, load) {
    const sources = new Set([
      ...tl.shots.map(s => s.subject?.src),
      ...(Array.isArray(tl.subjects) ? tl.subjects : Object.values(tl.subjects || {})),
    ].filter(Boolean));
    const images = new Map(await Promise.all([...sources].map(async src => [src, await load(src)])));
    const drawSlot = (ctx, shot, style, width, bottom, overrideOpts = null) => {
      const base = (overrideOpts && overrideOpts.src) ? overrideOpts : (shot.subject || {});
      const {src, rect, manual, ...options} = overrideOpts ? {...base, ...overrideOpts} : base;
      if (!images.has(src)) throw Error('Missing subject for ' + (shot?.id || src));
      const targetRect = (overrideOpts && overrideOpts.rect) || rect || {x: width * 0.2, y: bottom * 0.16, w: width * 0.6, h: bottom * 0.72};
      return root.drawSubjectFrame(ctx, targetRect,
        images.get(src), {
          zoom: {scale: 1},
          zoomFrom: 1,
          zoomTo: 1,
          ...options,
          style,
          mounted: true,
        });
    };
    drawSlot.images = images;
    return drawSlot;
  }
  const api = {prepare, index, hud, preload, grid};
  if (typeof module !== 'undefined') module.exports = api;
  else root.T1Scenes = api;
})(globalThis);
