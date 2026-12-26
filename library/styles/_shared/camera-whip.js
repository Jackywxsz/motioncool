// Absolute time, in seconds. No integration or frame history on random seek.
(function (root) {
  function sampleWhip(t, focus, distance = 240, opts = {}) {
    const dur = Math.max(0.08, Number(opts.dur) || 0.48);
    const p = Math.max(0, Math.min(1, t / dur));
    // Anti-motion-sickness quartic ease-out (1 - (1-u)^4): fast decisive entry, long smooth settle, exact hold.
    const residual = p >= 1 ? 0 : Math.pow(1 - p, 4);
    const axis = opts.axis === 'y' ? 'y' : 'x';
    const zoomDelta = Number.isFinite(opts.zoomDelta) ? opts.zoomDelta : 0.09;
    return {
      x: axis === 'x' ? focus.x + distance * residual : focus.x,
      y: axis === 'y' ? focus.y + distance * residual : focus.y,
      z: 1 + zoomDelta * residual,
    };
  }
  if (typeof module !== 'undefined') module.exports = {sampleWhip};
  else root.sampleWhip = sampleWhip;
})(globalThis);
