// node rhythm-audit.mjs PROJECT|shot-plan.json|tl.json [--strict]
import path from 'node:path';
import fs from 'node:fs';
import {isMain, readJson} from './talk/common.mjs';
import {validatePlan} from './shot-plan.mjs';

export function timeline(input) {
  const data = input.TL ?? input;
  const fps = data.fps ?? 30;
  const frame = sec => Math.ceil(sec * fps - 1e-8);
  const shots = data.shots.map((s, i) => ({
    ...s, id: String(s.id ?? 'S' + (i + 1)), dependsOn: s.dependsOn ?? [],
    from: s.from ?? frame(s.start ?? s.s), to: s.to ?? frame(s.end ?? s.e),
    events: s.events?.map(e => ({...e, frame: e.frame ?? frame(e.at ?? e.start)})),
  }));
  return validatePlan({...data, schema: data.schema ?? 1, fps, shots,
    frameCount: data.frameCount ?? (data.duration == null ? shots.at(-1)?.to : frame(data.duration))});
}

export function readTimeline(file) {
  return timeline(readJson(fs.statSync(file).isDirectory() ? path.join(file, 'review/shot-plan.json') : file));
}

export function finding(shot, code, measured, threshold) {
  return {shotId: shot.id, from: shot.from, to: shot.to, code, measured, threshold};
}

const name = v => (typeof v === 'string' ? v : v?.type ?? v?.kind)?.trim() || null;

export function auditRhythm(input) {
  const {shots, fps} = timeline(input);
  const issues = [], missing = [], counts = new Map();
  let streak = 0, previous = null;
  for (const [i, s] of shots.entries()) {
    const prev = shots[i - 1];
    const key = name(s.archetype) ?? name(s.layout);
    if (key) {
      if (!counts.has(key)) counts.set(key, []);
      counts.get(key).push(s);
      const repeat = ['layout', 'archetype'].find(k => name(s[k]) && name(s[k]) === name(prev?.[k]));
      if (repeat || key === (name(prev?.archetype) ?? name(prev?.layout)))
        issues.push(finding(s, 'adjacent-layout-repeat', repeat ? name(s[repeat]) : key, 'different'));
    } else missing.push(s.id + '.layout');
    const transition = name(s.transition);
    if (!transition && i > 0 && shots.length > 2) missing.push(s.id + '.transition');
    streak = transition && transition === previous ? streak + 1 : 1;
    if (streak === 3) issues.push(finding(s, 'repeated-transition-streak', {transition, streak}, 3));
    previous = transition;

    const beats = [...(s.events ?? []).map(e => e.frame),
      ...(s.motionWindows ?? []).map(w => w.to ?? w.endFrame ?? w.end * fps),
      ...(s.camera ?? []).filter(c => c.phase !== 'hold').map(c => c.to)];
    if (s.lastProtectedBeat != null) beats.push(s.lastProtectedBeat * fps);
    if (beats.some(f => !Number.isFinite(f) || f < s.from || f > s.to)) throw Error('Invalid beat ' + s.id);
    if (!beats.length && s.events == null && s.motionWindows == null && s.to - s.from > 4 * fps) {
      missing.push(s.id + '.events');
      continue;
    }
    const tail = (s.to - Math.max(s.from, ...beats)) / fps;
    if (tail > 4) issues.push(finding(s, 'long-static-tail', tail, 4));
  }
  for (const [archetype, rows] of counts) {
    const count = rows.length, share = count / shots.length;
    if (count >= 3 && share >= 0.6) issues.push(finding(rows[0], 'dominant-archetype',
      {archetype, count, share, shots: rows.map(s => s.id)}, {count: 3, share: 0.6}));
  }
  const status = issues.length ? 'fail' : missing.length ? 'unknown' : 'pass';
  return {tool: 'rhythm-audit', status, passed: status === 'pass', shotCount: shots.length, issues, missing};
}

if (isMain(import.meta.url)) {
  const report = auditRhythm(readTimeline(process.argv[2] || '.'));
  console.log(JSON.stringify(report, null, 2));
  if (!report.passed && process.argv.includes('--strict')) process.exitCode = 1;
}
