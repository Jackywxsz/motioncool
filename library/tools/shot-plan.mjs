// All intervals use global frames [from, to). Cues never imply an edit point.
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {isMain} from './talk/common.mjs';
import {withCapturePage} from './render-papercut.mjs';

function check(ok, field) {
  if (!ok) throw new Error('Invalid shot plan: ' + field);
}

export function validatePlan(plan) {
  const {schema, fps, frameCount, shots} = plan;
  check(schema === 1, 'schema');
  check(Number.isSafeInteger(fps) && fps > 0, 'fps');
  check(Number.isSafeInteger(frameCount) && frameCount > 0, 'frameCount');
  check(Array.isArray(shots) && shots.length, 'shots');
  const ids = new Set();
  let cursor = 0;
  for (const {id, from, to, dependsOn, camera, events} of shots) {
    check(typeof id === 'string' && /^[\w-]+$/.test(id) && !ids.has(id), 'id ' + id);
    ids.add(id);
    check(from === cursor && Number.isSafeInteger(to) && to > from, 'coverage at ' + id);
    check(Array.isArray(dependsOn) && dependsOn.every(d => typeof d === 'string' && d.trim()), 'dependsOn');
    if (camera !== undefined) check(Array.isArray(camera) && camera.every(c =>
      Number.isInteger(c.from) && Number.isInteger(c.to) && from <= c.from && c.from < c.to && c.to <= to), 'camera');
    if (events !== undefined) check(Array.isArray(events) && events.every(e =>
      Number.isInteger(e.frame) && from <= e.frame && e.frame < to), 'events');
    cursor = to;
  }
  check(cursor === frameCount, 'frameCount coverage');
  return plan;
}

export function adaptPlan({motion, shots, beats, duration, style, ratio, fps = 30, seek = '', renderCuts}) {
  const declared = motion != null;
  fps = motion?.fps ?? fps;
  // Round only floating point noise at integral cuts, otherwise advance to the first frame >= t.
  const frame = t => {
    const value = Number(t) * fps;
    return Math.abs(value - Math.round(value)) < 1e-8 ? Math.round(value) : Math.ceil(value);
  };
  const frameCount = duration ? frame(duration) : motion?.frameCount;
  const base = {schema: 1, style: style || motion?.style || 'local', ratio: ratio || 'h',
    fps, frameCount, timing: motion?.timing ?? 'draft'};
  const single = reason => validatePlan({...base, source: 'single', reason,
    shots: [{id: 'single', from: 0, to: frameCount, dependsOn: []}]});
  const source = declared ? '__motionPlan' : shots?.length ? 'TL.shots' : beats?.length ? 'BEATS' : null;
  if (!source) return single('No explicit shots');
  if (declared) {
    check(motion.schema === 1, 'schema');
    check(motion.frameCount == null || motion.frameCount === frameCount, 'duration mismatch');
    check(!motion.ratio || motion.ratio === base.ratio, 'ratio mismatch');
  }
  const rows = declared ? motion.shots : source === 'TL.shots' ? shots : beats;
  let plan;
  try {
    plan = validatePlan({...base, source, shots: rows.map((row, i) => ({
      ...row, id: declared ? row.id : String(row.id ?? row.key ?? 'S' + String(i + 1).padStart(2, '0')),
      from: row.from ?? frame(row.start ?? row.s), to: row.to ?? frame(row.end ?? row.e),
      ...(!declared && Array.isArray(row.events) ? {events: row.events.map(e =>
        ({...e, frame: e.frame ?? frame(e.at ?? e.start)}))} : {}),
      dependsOn: declared ? row.dependsOn : row.dependsOn ?? [],
    }))});
  } catch (err) {
    if (declared) throw err;
    return single(err.message);
  }
  // Older templates sometimes ignore their own TL and branch on literal seconds.
  const literal = [...seek.matchAll(/\b(?:t|time|rawT|tSec)\s*(<=?)\s*(\d+(?:\.\d+)?)/g)]
    .map(([, op, t]) => op === '<' ? frame(t) : Math.floor(Number(t) * fps) + 1);
  const cuts = renderCuts ?? (literal.length ? literal : null);
  if (cuts && JSON.stringify(cuts) !== JSON.stringify(plan.shots.slice(1).map(s => s.from))) {
    return single('Render branches disagree with declared cuts');
  }
  if (!declared && !cuts && seek && source === 'TL.shots' && !/activeShotIndex|fxCam|TL\.shots/.test(seek)) {
    return single('Unverified legacy render branch');
  }
  return plan;
}

export function readOptions(flags, argv = process.argv.slice(2)) {
  const {positionals, values} = parseArgs({args: argv, allowPositionals: true, options: {
    ratio: {type: 'string'}, character: {type: 'string'}, nosub: {type: 'boolean'}, gpu: {type: 'boolean'}, ...flags,
  }});
  if (positionals.length !== 1) throw new Error('Expected a local index.html');
  const html = path.resolve(positionals[0]);
  return {...values, html, root: path.dirname(html), logProgress: false};
}

export function withPlan(opts, run) {
  return withCapturePage(opts.html, opts, async page => {
    const data = await page.evaluate(`(async () => {
      const tl = window.TL || {};
      return {
        motion: await window.__motionPlan?.(), shots: tl.shots, sfx: tl.sfx, marks: tl.marks,
        beats: window.BEATS ?? (typeof BEATS !== 'undefined' ? BEATS : null),
        fps: window.FPS ?? tl.fps ?? 30, seek: String(window.seek),
        renderCuts: window.__renderCuts
      };
    })()`);
    const plan = adaptPlan({...data, duration: page.info.duration, style: page.info.style,
      ratio: page.viewport.ratio});
    for (const key of ['sfx', 'marks']) {
      const value = data.motion?.[key] ?? data[key];
      if (value != null) plan[key] = value;
    }
    const review = path.join(opts.root, 'review');
    fs.mkdirSync(review, {recursive: true});
    fs.writeFileSync(path.join(review, 'shot-plan.json'), JSON.stringify(plan, null, 2) + '\n');
    return run({page, plan, review, opts});
  });
}

if (isMain(import.meta.url)) {
  await withPlan({...readOptions({}), plan: true}, ({plan}) => console.log(JSON.stringify(plan, null, 2)));
}
