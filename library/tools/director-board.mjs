import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {isMain} from './talk/common.mjs';
import {captureFrame} from './render-papercut.mjs';
import {readOptions, withPlan} from './shot-plan.mjs';
import {inspectCache, checksum} from './render-shots.mjs';

export function settledFrame({from, to, camera = []}) {
  const hold = camera.find(c => c.phase === 'hold');
  return hold ? Math.floor((hold.from + hold.to) / 2) : Math.floor((from + to) / 2);
}

// Serialized into board.html. Keep all untrusted strings in text nodes.
function boardApp() {
  const {plan, frames, credits, projectDigest, video, audit, shots} =
    JSON.parse(document.getElementById('data').textContent);
  const $ = selector => document.querySelector(selector);
  function add(parent, tag, label = '', cls = '') {
    const el = document.createElement(tag);
    el.textContent = label;
    el.className = cls;
    parent.append(el);
    return el;
  }
  function button(parent, label, click) {
    const el = add(parent, 'button', label);
    el.onclick = click;
    return el;
  }
  function download(value, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([value], {type: 'application/json'}));
    a.download = name + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function copy(value, btn) {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const area = add(btn.parentNode, 'textarea');
      area.value = value;
      area.select();
      if (!document.execCommand('copy')) {
        btn.textContent = '请手动复制选区';
        return;
      }
      area.remove();
    }
    const old = btn.textContent;
    btn.textContent = '已复制';
    setTimeout(() => { btn.textContent = old; }, 1300);
  }
  function exportsFor(parent, name, payload) {
    const json = () => JSON.stringify(payload(), null, 2);
    button(parent, '复制' + name, e => copy(json(), e.currentTarget));
    button(parent, '导出' + name, () => download(json(), name));
  }
  const seconds = f => (f / plan.fps).toFixed(2);
  $('#stage').textContent = video ? '成片复核' : '草稿确认';
  $('#summary').textContent = [plan.style, plan.ratio, plan.shots.length + ' 镜',
    (video ? '全长 ' : '预计 ') + seconds(plan.frameCount) + ' s', plan.fps + ' fps'].join('   /   ');
  $('#credits').textContent = credits || '尚无署名记录';
  const player = $('video');
  if (video) {
    player.src = video;
    player.hidden = false;
    $('#audit').textContent = audit ? [audit.frames + ' 帧', 'CFR', audit.codec + ' ' + audit.profile,
      audit.color, audit.format, audit.audio].join('  ·  ') : '尚无渲染检查记录';
  }
  let mobile = false;
  const redraw = [];
  $('#size').onclick = () => {
    mobile = !mobile;
    $('#size').textContent = mobile ? '查看原图' : '查看 480px';
    document.body.classList.toggle('mobile', mobile);
    redraw.forEach(fn => fn());
  };
  const notes = [];
  exportsFor($('#all'), '全部批注', () => notes.map(fn => fn()));
  for (const [i, shot] of plan.shots.entries()) {
    const {id, from, to} = shot;
    const card = add($('main'), 'article');
    const head = add(card, 'header');
    add(head, 'strong', id);
    add(head, 'small', seconds(from) + ' – ' + seconds(to) + ' s');
    if (video) {
      add(head, 'b', shots[i].status, shots[i].status);
      button(head, '跳转', () => {
        player.currentTime = from / plan.fps;
        player.scrollIntoView({block: 'center'});
      });
    }
    add(card, 'h2', shot.title || shot.hero || '镜头 ' + (i + 1));
    add(card, 'small', (shot.hero || plan.style) + '  ·  F' + frames[i].frame + '  ·  ' + seconds(to - from) + ' s');
    const samples = [frames[i], ...(frames[i].extra || [])].sort((a, b) => a.frame - b.frame);
    let current = frames[i];
    const surface = add(card, 'div', '', 'surface');
    const img = add(surface, 'img');
    img.alt = id;
    img.draggable = false;
    const controls = add(card, 'nav');
    let uploaded = null;
    const selections = new Map(samples.map(sample => [sample, []]));
    let boxes = selections.get(current);
    if (samples.length > 1) {
      const strip = add(card, 'nav');
      for (const sample of samples) button(strip, 'F' + sample.frame, () => {
        current = sample;
        restore();
      });
    }
    let mode = 'redaction';
    const blur = button(controls, '遮挡', () => setMode('redaction'));
    const focus = button(controls, '标注', () => setMode('callout'));
    function setMode(next) {
      mode = next;
      blur.setAttribute('aria-pressed', mode === 'redaction');
      focus.setAttribute('aria-pressed', mode === 'callout');
    }
    setMode(mode);
    button(controls, '撤销', () => { boxes.pop(); draw(); });
    const file = add(controls, 'input');
    file.type = 'file';
    file.accept = 'image/png,image/jpeg,image/webp';
    file.hidden = true;
    button(controls, '本地截图', () => file.click());
    file.onchange = () => {
      if (!file.files.length) return;
      if (uploaded) URL.revokeObjectURL(uploaded);
      uploaded = URL.createObjectURL(file.files[0]);
      boxes = [];
      refresh();
    };
    button(controls, '恢复镜头', restore);
    function restore() {
      if (uploaded) URL.revokeObjectURL(uploaded);
      uploaded = null;
      file.value = '';
      boxes = selections.get(current);
      refresh();
    }
    const output = add(card, 'details');
    const count = add(output, 'summary');
    const pre = add(output, 'pre');
    const coords = kind => boxes.filter(b => b.kind === kind).map(b => b.rect);
    const actions = add(card, 'nav');
    exportsFor(actions, '遮挡', () => coords('redaction'));
    exportsFor(actions, '标注', () => coords('callout'));
    function draw() {
      surface.querySelectorAll('i').forEach(el => el.remove());
      for (const {kind, rect} of boxes) {
        const el = add(surface, 'i', '', kind);
        const {x, y, w, h} = rect;
        Object.assign(el.style, {left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%'});
      }
      count.textContent = '坐标 JSON  ·  ' + boxes.length + ' 处';
      pre.textContent = JSON.stringify({redactions: coords('redaction'), callouts: coords('callout')}, null, 2);
    }
    function refresh() {
      img.src = uploaded || current[mobile ? 'mobile' : 'full'];
      draw();
    }
    redraw.push(refresh);
    refresh();
    function point(e) {
      const r = img.getBoundingClientRect();
      const clamp = n => Math.max(0, Math.min(1, n));
      return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
    }
    let start;
    surface.onpointerdown = e => {
      if (e.button !== 0 || start) return;
      surface.setPointerCapture(e.pointerId);
      start = point(e);
      boxes.push({kind: mode, rect: {}});
    };
    surface.onpointermove = e => {
      if (!start || !surface.hasPointerCapture(e.pointerId)) return;
      const [a, b] = start;
      const [u, v] = point(e);
      const rect = {x: Math.min(a, u), y: Math.min(b, v), w: Math.abs(a - u), h: Math.abs(b - v)};
      if (mode === 'callout') Object.assign(rect, {cx: (a + u) / 2, cy: (b + v) / 2});
      boxes.at(-1).rect = rect;
      draw();
    };
    surface.onpointerup = e => {
      if (!start) return;
      surface.onpointermove(e);
      const r = boxes.at(-1).rect;
      if (!r.w || !r.h) boxes.pop();
      start = null;
      draw();
    };
    surface.onpointercancel = () => { if (start) boxes.pop(); start = null; draw(); };
    const note = add(card, 'textarea');
    note.placeholder = '写下需要调整的文字、构图或节奏…';
    const payload = () => ({projectDigest, shotId: id, baseHash: shots[i].hash, note: note.value});
    notes.push(payload);
    exportsFor(add(card, 'nav'), '批注', payload);
  }
}

export function boardHTML(data) {
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; media-src file:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>MotionCool · 离线导演板</title>
<style>
*{box-sizing:border-box}body{margin:auto;padding:32px 4vw;max-width:1800px;background:#f3f4f1;color:#152e48;font:15px/1.5 system-ui;overflow-wrap:anywhere}
header,nav{display:flex;align-items:center;gap:8px;flex-wrap:wrap}strong{color:#155ed1;font-size:18px}header small{margin-right:auto}
h1,h2{margin:6px 0;line-height:1.3}h2{font-size:20px}small,summary,footer{color:#567}
button,textarea{font:inherit;border:1px solid #d4dde8;border-radius:8px;background:white;padding:7px 10px;color:inherit}
button,summary{cursor:pointer}button{font-size:13px}button:hover,button[aria-pressed=true],#size{background:#1455b8;color:white}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,385px),1fr));gap:18px;margin:22px 0}
article{background:white;padding:18px;border-radius:16px;border:1px solid #dfe4ea;min-width:0}
.surface{position:relative;touch-action:none;cursor:crosshair;user-select:none;margin:14px auto}
img{width:100%;display:block}.mobile .surface{max-width:480px}i{position:absolute;pointer-events:none}
.redaction{background:#142239eb;backdrop-filter:blur(15px)}.callout{border:3px solid #ff6323;box-shadow:0 0 0 1px white}
textarea{width:100%;margin:16px 0 4px;resize:vertical}details{margin:12px 0}pre{white-space:pre-wrap}
video{width:100%;max-height:38vh;background:#102033;border-radius:12px;margin-top:18px}
b{font:600 12px monospace;color:#935112}.HIT{color:#10745d}footer{white-space:pre-wrap}#audit{font:14px monospace}
</style><body><header><strong>MotionCool / 导演板</strong><small id="summary"></small><nav id="all"></nav><button id="size">查看 480px</button></header>
<h1 id="stage"></h1>拖动框选遮挡或标注区域。遮挡仅供预览，原图仍在板内。截图只在本机处理，请在关闭前导出意见。
<video controls hidden preload="metadata"></video><div id="audit"></div>
<main></main><footer id="credits"></footer>
<script type="application/json" id="data">${json}</script><script>(${boardApp.toString()})();</script></body></html>`;
}

export async function makeBoard(context) {
  const {opts, page, plan, review} = context;
  const data = await inspectCache(context);
  if (opts.final) {
    const render = JSON.parse(fs.readFileSync(path.join(review, 'render.json'), 'utf8'));
    const file = path.resolve(review, render.video);
    if (render.projectDigest !== data.projectDigest ||
        checksum(file) !== render.checksum) {
      throw new Error('Stale render: run --incremental again');
    }
    Object.assign(data, render, {video: render.video.split(path.sep).map(encodeURIComponent).join('/')});
  }
  async function preview(frame) {
    const png = await captureFrame(page, frame, plan.fps);
    const small = execFileSync('ffmpeg', ['-v', 'error', '-i', '-', '-vf', 'scale=480:-1:flags=lanczos',
      '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-'], {input: png, maxBuffer: 16 << 20});
    const uri = buf => 'data:image/png;base64,' + buf.toString('base64');
    return {frame, full: uri(png), mobile: uri(small)};
  }
  const frames = [];
  for (const shot of plan.shots) {
    const sample = await preview(settledFrame(shot));
    // A single legacy interval still needs opening, middle and closing views.
    if (plan.shots.length === 1) {
      sample.extra = [];
      const edges = new Set([Math.floor(shot.to / 6), Math.floor(shot.to * 5 / 6)]);
      edges.delete(sample.frame);
      for (const frame of edges) sample.extra.push(await preview(frame));
    }
    frames.push(sample);
  }
  const creditsPath = path.join(opts.root, 'CREDITS.md');
  const credits = fs.existsSync(creditsPath) ? fs.readFileSync(creditsPath, 'utf8') : '';
  const file = path.join(review, 'board.html');
  fs.writeFileSync(file, boardHTML({...data, plan, credits, frames}));
  return file;
}

if (isMain(import.meta.url)) {
  const opts = readOptions({draft: {type: 'boolean'}, final: {type: 'boolean'}});
  if (!!opts.draft === !!opts.final) throw new Error('Choose --draft or --final');
  console.log(await withPlan(opts, makeBoard));
}
