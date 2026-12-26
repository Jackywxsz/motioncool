// Estimate from the actual WAV duration unless an explicit duration (seconds) is supplied.
import path from 'node:path';
import {ROOT, isMain, probe} from './talk/common.mjs';
import {timeline, readTimeline, finding} from './rhythm-audit.mjs';

export function auditAudioBoundary(input, events, outputDuration) {
  const plan = timeline(input);
  const cues = events ?? plan.sfx;
  const end = outputDuration ?? plan.frameCount / plan.fps;
  const issues = [], measurements = [], missing = [], durations = new Map();
  if (!Array.isArray(cues)) missing.push('sfx');
  else for (const [i, cue] of cues.entries()) {
    const at = cue.at ?? cue.frame / plan.fps;
    let duration = cue.duration ?? cue.durationSec;
    const tail = cue.tail ?? cue.tailSec ?? 0;
    if (duration == null && /^[a-z0-9-]+$/i.test(cue.kind)) {
      try {
        if (!durations.has(cue.kind)) durations.set(cue.kind,
          Number(probe(path.join(ROOT, 'public/sfx', cue.kind + '.wav')).format.duration));
        duration = durations.get(cue.kind);
      } catch { /* leave unknown */ }
    }
    if (![at, duration, tail].every(Number.isFinite) || at < 0 || duration <= 0 || tail < 0) {
      missing.push('sfx[' + i + ']');
      continue;
    }
    const shot = plan.shots.find(s => s.to / plan.fps > at) ?? plan.shots.at(-1);
    const until = at + duration + tail;
    const measured = {at, kind: cue.kind, duration, tail, until};
    measurements.push(finding(shot, 'estimated-tail', measured, end));
    if (shot.to < plan.frameCount && until > shot.to / plan.fps + 1e-8)
      issues.push(finding(shot, 'estimated-tail-beyond-cut', measured, shot.to / plan.fps));
    if (until > end + 1e-8) issues.push(finding(shot, 'estimated-tail-beyond-output', measured, end));
  }
  const status = issues.length ? 'fail' : missing.length ? 'unknown' : !cues.length ? 'skip' : 'pass';
  return {tool: 'audio-boundary', status, passed: status === 'pass', issues, measurements, missing};
}

if (isMain(import.meta.url)) {
  const report = auditAudioBoundary(readTimeline(process.argv[2] || '.'));
  console.log(JSON.stringify(report, null, 2));
  if (['unknown', 'fail'].includes(report.status) && process.argv.includes('--strict')) process.exitCode = 1;
}
