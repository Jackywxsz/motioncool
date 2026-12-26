// node look.mjs PROJECT [--video out/video.mp4] [--log review/motion-log.json] [--strict]
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {isMain, readJson, writeJson, probe} from './talk/common.mjs';
import {readTimeline, auditRhythm} from './rhythm-audit.mjs';
import {auditAudioBoundary} from './audio-boundary.mjs';
import {auditCaptions} from './caption-audit.mjs';
import {runMotionAudit} from './motion-audit.mjs';
import {checkRichness} from './richness.mjs';
import {buildMarksCheck} from './mobile-check.mjs';

const statusOf = passed => passed === true ? 'pass' : passed === false ? 'fail' : 'unknown';

export function look(project, options = {}) {
  const review = path.join(project, 'review');
  const file = (option, fallback) => option ? path.resolve(option) : path.join(project, fallback);
  const video = file(options.video, 'out/video.mp4');
  const logPath = file(options.log, 'review/motion-log.json');
  const script = file(options.script, 'input/transcript.txt');
  const captions = file(options.captions, 'asr/captions.json');
  const checks = [];
  let plan, planError;
  try { plan = readTimeline(file(options.plan, 'review/shot-plan.json')); }
  catch (e) { planError = e.message; }
  const fps = plan?.fps;
  const range = (s, e, anchor = s) => {
    const from = Math.max(0, Math.floor(s * fps + 1e-8));
    const to = Math.min(plan.frameCount, Math.ceil(e * fps - 1e-8));
    const frame = Math.ceil(anchor * fps - 1e-8);
    return {shotId: plan.shots.find(row => frame >= row.from && frame < row.to)?.id ?? '*', from, to};
  };
  function check(tool, fn) {
    const base = {tool, shotId: '*', from: 0, to: plan?.frameCount ?? null, measured: null, required: true};
    try {
      if (!plan) throw Error(planError);
      checks.push({...base, ...fn()});
    } catch (err) {
      checks.push({...base, status: 'unknown', reason: err.message});
    }
  }
  check('motion-audit', () => {
    const shots = plan.shots.map(s => ({id: s.id, start: s.from / fps, end: s.to / fps}));
    const {passed, layer1, layer2, reasons} = runMotionAudit({logPath, videoPath: video, shots});
    // The pixel auditor resamples to 24 fps. Compare the source stream itself.
    const stream = probe(video).streams.find(s => s.codec_type === 'video');
    const [n, d] = stream.avg_frame_rate.split('/').map(Number);
    const aligned = layer1 && layer2 && Math.abs(n / d - fps) < 0.01 &&
      Math.abs(stream.duration * fps - plan.frameCount) < 1 && layer2.shots.length === shots.length &&
      Math.abs(layer1.duration * fps - plan.frameCount) <= 1;
    if (!aligned) reasons.push('日志、镜头、视频时长或帧率不一致');
    return {status: statusOf(passed && !!aligned), reasons,
      measured: {log: layer1?.checks, video: layer2?.metrics, meta: layer2?.meta},
      threshold: {log: layer1?.thresholds, video: layer2?.thresholds},
      details: layer2?.shots.map(row => {
        const {id, from, to} = plan.shots.find(s => s.id === row.shot);
        return {shotId: id, from, to, measured: row, status: statusOf(row.passed)};
      })};
  });
  check('rhythm-audit', () => {
    const r = auditRhythm(plan);
    return {status: r.status, measured: r.shotCount, details: r.issues, missing: r.missing};
  });
  check('caption-audit', () => {
    const text = fs.readFileSync(script, 'utf8'), data = readJson(captions);
    try {
      const result = auditCaptions(text, data, fps);
      const cues = Array.isArray(data) ? data : data.captions ?? data.segments ?? data.cues;
      const details = cues.map((cue, i) => {
        const start = cue.start ?? cue.show ?? cue.s, end = cue.end ?? cue.hide ?? cue.e;
        return {...range(start, end), cue: i + 1, measured: {start, end}};
      });
      return {status: statusOf(result.passed && result.end <= plan.frameCount / fps + 1e-8),
        measured: result, threshold: {end: plan.frameCount / fps, mismatch: null}, details};
    } catch (e) {
      return {status: e.message.startsWith('第 ') ? 'fail' : 'unknown', reason: e.message, measured: e.message};
    }
  });
  check('richness', () => {
    const r = checkRichness(video, {outdir: review});
    return {status: statusOf(r.passed), measured: r.metrics, threshold: r.thresholds, reasons: r.reasons,
      artifact: 'richness_scan.png', details: r.pairs.map(p => ({...range(p.from, p.to), measured: p.diff,
        threshold: r.thresholds.FLAT, status: statusOf(!p.flat)}))};
  });
  check('mobile-check', () => {
    const marks = Array.isArray(plan.marks) ? plan.marks : Object.entries(plan.marks ?? {})
      .map(([name, time]) => ({name, start: typeof time === 'number' ? time : time.start ?? time.at}));
    if (!marks.length) for (const s of plan.shots) for (const e of s.events ?? [])
      marks.push({name: e.name || e.kind || s.id, start: e.frame / fps});
    if (marks.some(m => (m.start ?? m.at ?? m.t) < 0 || (m.start ?? m.at ?? m.t) >= plan.frameCount / fps))
      return {status: 'fail', measured: marks, reason: '卡点在成片范围之外'};
    const r = buildMarksCheck({video, marks, projectDir: project, outdir: review});
    return {status: statusOf(r.count > 0 && !r.unchangedCount && (!marks.length || r.count === marks.length)),
      measured: r.unchangedCount, threshold: 0, artifact: 'marks_check.png',
      details: r.entries.map(e => ({...range(e.before, e.after, e.start), name: e.name,
        measured: e.diff, threshold: 1.5, status: statusOf(e.changed)}))};
  });
  check('audio-boundary', () => {
    const cues = options.sfx ? readJson(options.sfx) : plan.sfx;
    const stream = fs.existsSync(video) ? probe(video).streams.find(s => s.codec_type === 'video') : null;
    const r = auditAudioBoundary(plan, cues, Number(stream?.duration) || undefined);
    return {status: r.status, required: r.status !== 'skip', measured: r.measurements,
      details: r.issues, missing: r.missing};
  });
  const passed = checks.every(c => c.status === 'pass' || (!c.required && c.status === 'skip'));
  const report = {schema: 1, fps, frameCount: plan?.frameCount, passed, checks};
  writeJson(path.join(review, 'look.json'), report);
  return report;
}

if (isMain(import.meta.url)) {
  const str = {type: 'string'};
  const {values, positionals} = parseArgs({allowPositionals: true, options: {video: str, log: str,
    plan: str, script: str, captions: str, sfx: str, strict: {type: 'boolean'}}});
  const result = look(path.resolve(positionals[0] || '.'), values);
  console.log(result.checks.map(c => c.tool + ' ' + c.status).join('\n'));
  if (values.strict && !result.passed) process.exitCode = 1;
}
