// 人物短素材切镜头：用户给一条很短的人物出镜空镜（不是对着镜头念稿），按场景切成几个镜头，
// 写进 plan.json 的 presenter（mode: "shots"），分镜里人像出现的段各选一个镜头（shot: "p2"）。
// 只读用户的素材、不花钱；放在写分镜之前跑（写分镜要知道有哪几个镜头、各多长）。
//
// 用法：node library/tools/talk/shots.mjs <人物视频> <项目目录> [--threshold 0.3] [--min 0.8] [--face-track auto|off]
//   --threshold：场景检测的灵敏度（0–1，越小切得越碎），默认 0.3
//   --min：短于这么多秒的碎镜头并进前一个，默认 0.8
// 产出：<项目>/input/presenter/<原文件名>（拷贝）、plan.json 的 presenter、<项目>/review/shots/shots.png（镜头总览）
//
// 人像窗是竖的（宽:高 = 500:648），素材是横的：默认每个镜头都按窗的比例居中裁（presenter.crop）。
// 某个镜头人不在正中，就在 plan.presenter.shots 里给它单独写 crop: {x, y, w, h}（原素材像素），再重跑本命令看总览图；
// 重跑时同编号镜头的 crop 会保留。
import os from 'node:os';
import {vision} from '../vision/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {findChrome} from '../render-papercut.mjs';
import {hfEnv, screenshot} from '../hf.mjs';
import {pathToFileURL} from 'node:url';
import {cli, isMain, probe, readJson, round, run, writeJson} from './common.mjs';

export const WINDOW_RATIO = 500 / 648; // 人像窗宽高比

/** 按窗的比例居中裁。 */
export function centerCrop(w0, h0) {
  const w = Math.min(w0, Math.round(h0 * WINDOW_RATIO)), h = Math.min(h0, Math.round(w0 / WINDOW_RATIO));
  return {x: Math.round((w0 - w) / 2), y: Math.round((h0 - h) / 2), w, h};
}

// One padded envelope per shot avoids detector jitter during random-access seek.
export function faceFraming(samples, size) {
  const boxes = samples.map(faces => faces?.slice().sort((a, b) => b.w * b.h - a.w * a.h)[0]).filter(Boolean);
  if (!boxes.length) return null;
  const x = Math.max(0, Math.min(...boxes.map(b => b.x - b.w * 0.25)));
  const y = Math.max(0, Math.min(...boxes.map(b => b.y - b.h * 0.65)));
  const right = Math.min(1, Math.max(...boxes.map(b => b.x + b.w * 1.25)));
  const bottom = Math.min(1, Math.max(...boxes.map(b => b.y + b.h * 1.25)));
  const {w, h} = centerCrop(size.w, size.h);
  const origin = (lo, hi, full, span) => Math.round(Math.min(full - span, Math.max(0, (lo + hi) * full / 2 - span / 2)));
  return {faceBox: {x, y, w: right - x, h: bottom - y},
    crop: {x: origin(x, right, size.w, w), y: origin(y, bottom, size.h, h), w, h}};
}

function track(video, shot, size) {
  if (process.platform !== 'darwin') return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'face-'));
  try {
    const file = path.join(dir, 'frame.png');
    const samples = [];
    for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      run('ffmpeg', ['-y', '-v', 'error', '-ss', String(shot.start + fraction * shot.duration),
        '-i', video, '-frames:v', '1', '-vf', 'scale=960:-2', file]);
      const faces = vision('faces', file);
      if (!faces) break;
      samples.push(faces);
    }
    return faceFraming(samples, size);
  } catch { return null; }
  finally { fs.rmSync(dir, {recursive: true, force: true}); }
}

/** 场景检测：返回切点秒数（升序）。 */
export function detectCuts(video, threshold = 0.3) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-i', video, '-an', '-vf', `select='gt(scene,${threshold})',showinfo`, '-f', 'null', '-'], {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  if (r.status !== 0) throw new Error(`场景检测失败：${(r.stderr || '').trim().split('\n').slice(-3).join(' ')}`);
  return [...r.stderr.matchAll(/pts_time:([0-9.]+)/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
}

/** 切点 → 镜头 [{id, start, end, duration}]；短于 min 秒的碎镜头并进前一个。 */
export function toShots(cuts, total, min = 0.8) {
  const edges = [0];
  for (const c of cuts) if (c - edges.at(-1) >= min && total - c >= min) edges.push(c);
  edges.push(total);
  return edges.slice(0, -1).map((s, i) => ({id: `p${i + 1}`, start: round(s), end: round(edges[i + 1]), duration: round(edges[i + 1] - s)}));
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fileUrl = (p) => `file://${encodeURI(path.resolve(p))}`;

/** 镜头总览：每个镜头一行——中间一帧（红框是裁切范围）+ 裁切后人像窗里的样子 + 编号和时长。 */
function overview(video, shots, base, size, outDir) {
  fs.rmSync(outDir, {recursive: true, force: true});
  fs.mkdirSync(outDir, {recursive: true});
  const TW = 480, TH = Math.round((TW * size.h) / size.w), PH = TH, PW = Math.round(PH * WINDOW_RATIO), k = TW / size.w;
  const rows = shots.map((s) => {
    const png = path.join(outDir, `${s.id}.png`);
    run('ffmpeg', ['-y', '-v', 'error', '-ss', String(round((s.start + s.end) / 2)), '-i', video, '-frames:v', '1', png]);
    const c = s.crop || base;
    const sc = PW / c.w; // 裁切区放大到窗宽
    return `<div class="row">
  <div class="full"><img src="${esc(fileUrl(png))}" width="${TW}" height="${TH}"><div class="box" style="left:${c.x * k}px;top:${c.y * k}px;width:${c.w * k}px;height:${c.h * k}px"></div></div>
  <div class="win" style="width:${PW}px;height:${PH}px"><img src="${esc(fileUrl(png))}" style="width:${size.w * sc}px;height:${size.h * sc}px;left:${-c.x * sc}px;top:${-c.y * sc}px"></div>
  <div class="txt"><b>${esc(s.id)}</b><p>${s.duration} 秒</p><p class="m">${s.start}–${s.end}s</p><p class="m">${s.crop ? '单独裁切' : '居中裁切'}</p></div>
</div>`;
  }).join('\n');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#E8ECF3;font-family:"PingFang SC",sans-serif;color:#1B1E24}
.wrap{padding:20px;display:flex;flex-direction:column;gap:16px}
h1{margin:0;font-size:24px}.row{display:flex;gap:20px;align-items:center;background:#fff;border-radius:10px;padding:14px}
.full{position:relative;width:${TW}px;height:${TH}px}.full img{display:block}
.box{position:absolute;border:4px solid #E5484D;box-sizing:border-box}
.win{position:relative;overflow:hidden;border-radius:22px;border:3px solid #1B1E24}.win img{position:absolute;max-width:none}
.txt b{font-size:44px;color:#0138C4}.txt p{margin:4px 0;font-size:26px}.txt .m{font-size:18px;color:#6F7682}
</style></head><body><div class="wrap"><h1>人物镜头总览：左边红框是裁切范围，中间是人像窗里的样子。分镜里人像出现的段写 shot: "编号"；镜头放完人像就退场</h1>${rows}</div></body></html>`;
  const htmlPath = path.join(outDir, 'shots.html');
  const pngPath = path.join(outDir, 'shots.png');
  fs.writeFileSync(htmlPath, html);
  const W = TW + PW + 420, H = 110 + shots.length * (TH + 28 + 16); // 宽够标题一行，高按行数算（每行 = 图 + 内边距 + 行距）
  if (hfEnv().HYPERFRAMES_BROWSER_PATH) return screenshot(htmlPath, pngPath, W, H);
  const browser = findChrome();
  if (!browser) throw Error('镜头总览需要 Chrome，请设置 CHROME_PATH');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-'));
  try {
    run(browser, ['--headless', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
      '--user-data-dir=' + profile, '--window-size=' + W + ',' + H, '--screenshot=' + path.resolve(pngPath),
      pathToFileURL(htmlPath).href], {timeout: 60000});
    if (!fs.existsSync(pngPath)) throw Error('总览图生成失败');
  } finally { fs.rmSync(profile, {recursive: true, force: true, maxRetries: 3}); }
  return pngPath;
}

export function cutShots(videoArg, project, {threshold = 0.3, min = 0.8, faceTrack = 'off'} = {}) {
  if (!['auto', 'off'].includes(faceTrack)) throw Error('--face-track auto|off');
  const video = path.resolve(videoArg);
  if (!fs.existsSync(video)) throw new Error(`找不到人物视频：${video}`);
  const planPath = path.join(project, 'plan.json');
  if (!fs.existsSync(planPath)) throw new Error(`找不到 ${planPath}：先用 scripts/new_project.py 建项目`);
  const info = probe(video);
  const v = info.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!v) throw new Error('人物视频里没有画面');
  const total = Number(v.duration) || Number(info.format.duration); // 用画面流的时长（音轨可能更长或更短）
  const rotation = v.side_data_list?.find(d => d.rotation != null)?.rotation ?? v.tags?.rotate ?? 0;
  const size = Math.abs(rotation % 180) === 90 ? {w: v.height, h: v.width} : {w: v.width, h: v.height};
  // 拷进项目（同名同大小就不重拷）。
  const rel = path.join('input/presenter', path.basename(video));
  const dest = path.join(project, rel);
  fs.mkdirSync(path.dirname(dest), {recursive: true});
  if (path.resolve(dest) !== video && !(fs.existsSync(dest) && fs.statSync(dest).size === fs.statSync(video).size)) fs.copyFileSync(video, dest);
  const plan = readJson(planPath);
  const old = plan.presenter && plan.presenter.mode === 'shots' ? plan.presenter.shots || [] : [];
  const shots = toShots(detectCuts(dest, threshold), total, min).map((s) => {
    const keep = old.find((o) => o.id === s.id && o.crop);
    if (keep && JSON.stringify(keep.crop) !== JSON.stringify(keep.autoCrop)) return {...s, crop: keep.crop};
    const result = faceTrack === 'auto' && track(dest, s, size);
    return result ? {...s, ...result, autoCrop: result.crop} : s;
  });
  const base = centerCrop(size.w, size.h);
  plan.presenter = {name: (plan.presenter && plan.presenter.name) || 'Jacky', mode: 'shots', video: rel.split(path.sep).join('/'), size, crop: base, shots};
  writeJson(planPath, plan);
  const png = overview(dest, shots, base, size, path.join(project, 'review/shots'));
  return {shots, png, total};
}

if (isMain(import.meta.url)) cli(() => {
  const {values, positionals} = parseArgs({allowPositionals: true, options: {'face-track': {type: 'string'}, threshold: {type: 'string'}, min: {type: 'string'}}});
  if (positionals.length !== 2) throw new Error('用法：shots.mjs <人物视频> <项目目录> [--threshold 0.3] [--min 0.8] [--face-track auto|off]');
  const project = path.resolve(positionals[1]);
  const {shots, png, total} = cutShots(positionals[0], project, {faceTrack: values['face-track'], threshold: values.threshold ? Number(values.threshold) : 0.3, min: values.min ? Number(values.min) : 0.8});
  console.log(`[shots] 素材 ${round(total)} 秒，切出 ${shots.length} 个镜头：`);
  for (const s of shots) console.log(`  ${s.id}  ${s.start}–${s.end}s  ${s.duration} 秒${s.crop ? '（单独裁切）' : ''}`);
  console.log(`[shots] 已写进 ${path.join(project, 'plan.json')} 的 presenter（mode: "shots"）`);
  console.log(`[shots] 镜头总览 ${png}`);
  console.log('[shots] 写分镜时：人像出现的段写 shot: "编号"（放在开头、章节过渡、承上启下的串联句、结尾，次数不限）；每次只从镜头开头放一遍，放完人像退场、图解移到居中；同一镜头可以隔开再用（如 p1→p2→p3→p1），只是相邻两次人像出现换不同镜头；人物素材自带的原声不用。');
});
