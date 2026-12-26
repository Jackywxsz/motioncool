import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash, randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {isMain} from './talk/common.mjs';
import {buildAudioMix, extractSpeechWords, encodeFrames} from './render-papercut.mjs';
import {withPlan, readOptions} from './shot-plan.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const digest = value => hash(JSON.stringify(value));
export function checksum(file) {
  const hash = createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let size;
    while ((size = fs.readSync(fd, buffer)) > 0) hash.update(buffer.subarray(0, size));
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}
const text = (cmd, args) => execFileSync(cmd, args, {encoding: 'utf8', maxBuffer: 64 << 20});
const fileFor = (root, id) => path.join(root, 'shots', id + '.json');
const cacheDir = root => path.join(root, '.cache', 'shots');

function readJSON(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

// Only explicit plans opt into local shot data. Other inputs (including unknown
// files under shots/) are shared. Include external scripts/fonts loaded at boot.
export function inputHashes({root, html, plan, environment, resources = []}) {
  const {shots, ...header} = plan;
  const local = new Map();
  if (plan.source === '__motionPlan') {
    for (const shot of shots) local.set(fileFor(root, shot.id), shot.id);
  }
  const files = new Set([html, ...resources]);
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      if (['.git', '.cache', '.media-cache', 'node_modules'].includes(entry.name)) continue;
      if (dir === root && ['review', 'out'].includes(entry.name)) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/\.(?:html?|[cm]?js|css|json|svg|png|webp|gif|avif|jpe?g|woff2?|ttf|otf|wasm)$/i.test(file)) files.add(file);
    }
  }
  walk(root);
  const shared = [...files].sort().filter(f => !local.has(f)).map(f => [path.relative(root, f), checksum(f)]);
  const layout = shots.map(({id, from, to}) => [id, from, to]);
  const common = digest({header, layout, environment, shared});
  const inputs = new Map(shots.map(shot => {
    const file = fileFor(root, shot.id);
    return [shot.id, digest([shot, local.has(file) && fs.existsSync(file) ? checksum(file) : null])];
  }));
  return shots.map(shot => {
    const seen = new Set();
    function visit(s) {
      if (!s || seen.has(s.id)) return;
      seen.add(s.id);
      for (const dep of s.dependsOn) visit(shots.find(other => other.id === dep));
    }
    visit(shot);
    const dependencies = [...seen].sort().map(id => [id, inputs.get(id)]);
    return {id: shot.id, hash: digest([common, dependencies]), common};
  });
}

export async function inspectCache({plan, page, opts, review}) {
  if (opts.changed && !plan.shots.some(s => s.id === opts.changed)) throw new Error('Unknown shot: ' + opts.changed);
  const resources = await page.evaluate("performance.getEntriesByType('resource').map(r => r.name)");
  const files = resources.filter(url => url.startsWith('file:')).map(url => fileURLToPath(url)).filter(f => fs.existsSync(f));
  const environment = {
    browser: page.browser, gpu: !!opts.gpu, viewport: page.viewport, character: opts.character, nosub: !!opts.nosub,
    renderer: [import.meta.url, new URL('./render-papercut.mjs', import.meta.url)].map(url => checksum(new URL(url))),
    encoder: text('ffmpeg', ['-version']).split('\n')[0],
    cues: page.info.cues, words: page.info.words, chars: page.info.chars,
  };
  const hashes = inputHashes({...opts, plan, environment, resources: files});
  const previous = readJSON(path.join(review, 'render.json'));
  const unsafe = page.info.media?.length || resources.some(url => /^https?:/.test(url));
  const results = hashes.map(({id, hash, common}) => {
    const file = path.join(cacheDir(opts.root), hash + '.mp4');
    const old = previous?.shots?.find(s => s.id === id);
    let reason = 'verified';
    if (unsafe) reason = 'dynamic media';
    else if (!fs.existsSync(file)) {
      reason = !old ? 'cold' : old.common !== common ? 'shared inputs changed'
        : old.hash !== hash ? 'shot or dependency changed' : 'missing segment';
    } else if (readJSON(file + '.json')?.checksum !== checksum(file)) reason = 'corrupt segment';
    return {id, hash, common, status: reason === 'verified' ? 'HIT' : 'MISS', reason};
  });
  return {projectDigest: digest(hashes), shots: results};
}

function verify(file, frames, fps, audio) {
  const {streams, packets} = JSON.parse(text('ffprobe', ['-v', 'error', '-show_packets', '-show_streams',
    '-show_entries', 'packet=stream_index,pts,flags:stream=codec_type,codec_name,profile,pix_fmt,color_space,time_base,duration',
    '-of', 'json', file]));
  const [video, sound] = streams;
  const timeline = packets.filter(p => p.stream_index === 0);
  const [num, den] = video.time_base.split('/').map(Number);
  if (video.codec_name !== 'h264' || video.profile !== 'High' || video.pix_fmt !== 'yuv420p' ||
      video.color_space !== 'bt709' || timeline.length !== frames || !timeline[0].flags.includes('K') ||
      timeline.some((p, i) => p.pts * num * fps !== i * den) ||
      (audio ? sound?.codec_name !== 'aac' || Math.abs(sound.duration - frames / fps) > 0.05 : !!sound)) {
    throw new Error('Invalid segment, CFR timestamps or audio duration: ' + file);
  }
  return {frames, fps, codec: video.codec_name, profile: video.profile, color: video.color_space,
    format: video.pix_fmt, audio: sound?.codec_name || 'silent', cfr: true};
}

export async function renderShots(context) {
  const {opts, page, plan, review} = context;
  const {root, out, audio} = opts;
  const {fps, frameCount} = plan;
  const cache = cacheDir(root);
  if (opts.plan) return inspectCache(context);
  fs.mkdirSync(cache, {recursive: true});
  const work = path.join(cache, 'render.lock');
  // Only one writer can publish segments and a matching render report.
  fs.mkdirSync(work);
  const temp = path.resolve(out) + '.' + randomUUID() + '.mp4';
  try {
    const result = await inspectCache(context);
    const list = [];
    for (const [i, shot] of plan.shots.entries()) {
      const item = result.shots[i];
      const file = path.join(cache, item.hash + '.mp4');
      const length = shot.to - shot.from;
      if (item.status === 'MISS') {
        const part = path.join(work, 'segment.mp4');
        await encodeFrames(page, {fps, startFrame: shot.from, totalFrames: length, outPath: part,
          segment: true, frameFormat: 'jpeg', logProgress: false});
        verify(part, length, fps, false);
        fs.writeFileSync(part + '.json', JSON.stringify({checksum: checksum(part)}));
        fs.renameSync(part, file);
        fs.renameSync(part + '.json', file + '.json');
      }
      // Absolute frame boundaries avoid cumulative rounding for short shots.
      const us = frame => Math.round(frame * 1e6 / fps);
      list.push("file '../" + path.basename(file) + "'\nduration " + (us(shot.to) - us(shot.from)) + 'us');
    }
    const concat = path.join(work, 'concat.txt');
    fs.writeFileSync(concat, list.join('\n') + '\n');
    const args = ['-v', 'error', '-f', 'concat', '-safe', '0', '-i', concat];
    if (audio) {
      const mix = buildAudioMix({voiceAbs: path.resolve(audio), duration: frameCount / fps,
        speechWords: extractSpeechWords(page.info), pageSfx: page.info.sfx, style: plan.style, foley: opts.foley, music: 'none', workDir: work});
      args.push('-i', mix.audioPath, '-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '192k');
    }
    fs.mkdirSync(path.dirname(temp), {recursive: true});
    text('ffmpeg', [...args, '-c:v', 'copy', '-movflags', '+faststart', temp]);
    result.audit = verify(temp, frameCount, fps, !!audio);
    result.video = path.relative(review, path.resolve(out));
    result.checksum = checksum(temp);
    fs.renameSync(temp, path.resolve(out));
    const report = path.join(work, 'render.json');
    fs.writeFileSync(report, JSON.stringify(result, null, 2) + '\n');
    fs.renameSync(report, path.join(review, 'render.json'));
    return result;
  } finally {
    fs.rmSync(temp, {force: true});
    fs.rmSync(work, {recursive: true, force: true});
  }
}

if (isMain(import.meta.url)) {
  const opts = readOptions({plan: {type: 'boolean'}, changed: {type: 'string'}, incremental: {type: 'boolean'},
    foley: {type: 'string'}, audio: {type: 'string'}, out: {type: 'string', short: 'o'}});
  if (!!opts.plan === !!opts.incremental || (opts.incremental && !opts.out)) {
    throw new Error('Use --plan [--changed ID] or --incremental [--audio voice.wav] -o video.mp4');
  }
  console.log(JSON.stringify(await withPlan(opts, renderShots), null, 2));
}
