import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {isMain} from './talk/common.mjs';
import {captureFrame} from './render-papercut.mjs';
import {readOptions, withPlan} from './shot-plan.mjs';
import {inspectCache, checksum} from './render-shots.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STYLES_DIR = path.resolve(HERE, '../styles');

const DEFAULT_PALETTE = {
  label: 'MotionCool Sunlit Atelier',
  swatches: [
    {hex: '#F6F2E9', name: '暖白美术纸'},
    {hex: '#E2DACB', name: '暖燕麦画框'},
    {hex: '#1D4ED8', name: '品牌钴蓝'},
    {hex: '#DC2626', name: '策展朱红'},
    {hex: '#1E1B18', name: '拱版炭墨'},
  ],
};

export function settledFrame({from, to, camera = []}) {
  const hold = camera.find(c => c.phase === 'hold');
  return hold ? Math.floor((hold.from + hold.to) / 2) : Math.floor((from + to) / 2);
}

/**
 * Load style-world exhibition metadata & pigment swatches from library/styles/<style>/{style,skin}.json.
 * Returns a clean fallback palette if style metadata is absent.
 */
export function resolveStylePalette(styleId) {
  if (!styleId || typeof styleId !== 'string' || !/^[a-z0-9-]+$/i.test(styleId)) {
    return DEFAULT_PALETTE;
  }
  const styleDir = path.join(STYLES_DIR, styleId);
  let label = styleId;
  const swatches = [];
  const seen = new Set();
  const pushHex = (hex, name) => {
    if (typeof hex !== 'string') return;
    const clean = hex.trim();
    if (!/^#[0-9a-f]{3,8}$/i.test(clean)) return;
    const key = clean.toUpperCase();
    if (seen.has(key) || swatches.length >= 5) return;
    seen.add(key);
    swatches.push({hex: clean, name: name || clean});
  };
  try {
    const sj = JSON.parse(fs.readFileSync(path.join(styleDir, 'style.json'), 'utf8'));
    if (sj.label || sj.name) label = sj.label || sj.name;
    if (Array.isArray(sj.palette)) {
      for (const c of sj.palette) pushHex(typeof c === 'string' ? c : c?.hex, c?.name);
    } else if (sj.palette && typeof sj.palette === 'object') {
      for (const [k, v] of Object.entries(sj.palette)) pushHex(v, k);
    }
  } catch { /* optional */ }
  try {
    const skin = JSON.parse(fs.readFileSync(path.join(styleDir, 'skin.json'), 'utf8'));
    const sources = [skin.colors, skin.palette, skin];
    for (const src of sources) {
      if (!src || typeof src !== 'object') continue;
      for (const [k, v] of Object.entries(src)) {
        if (typeof v === 'string') pushHex(v, k);
      }
    }
  } catch { /* optional */ }
  return swatches.length >= 2 ? {label, swatches} : {label, swatches: DEFAULT_PALETTE.swatches};
}

/**
 * Build ready-to-paste single-shot incremental hot-rerender CLI command for a given style and shot ID.
 */
export function hotRerenderCommand(styleId, shotId) {
  const safeId = String(shotId || 'S01').replace(/[^A-Za-z0-9_.:-]/g, '');
  if (styleId === 'studio-kinetic') {
    return `node library/styles/studio-kinetic/render-studio-3d.mjs --scene scene.json --incremental --changed ${safeId} --out out/video.mp4`;
  }
  if (styleId === 'popup-theater-3d') {
    return `node library/styles/popup-theater-3d/render-popup-3d.mjs --scene scene.json --incremental --changed ${safeId} --out out/video.mp4`;
  }
  return `node library/tools/render-shots.mjs index.html --plan --changed ${safeId} && node library/tools/render-shots.mjs index.html --incremental -o out/video.mp4`;
}

// Serialized into board.html. Keep all untrusted strings strictly in textContent / CSS-safe props.
function boardApp() {
  const payload = JSON.parse(document.getElementById('data').textContent);
  const {plan, frames, credits, projectDigest, video, audit, shots = [], palette} = payload;
  const $ = selector => document.querySelector(selector);

  function add(parent, tag, label = '', cls = '') {
    const el = document.createElement(tag);
    if (label) el.textContent = label;
    if (cls) el.className = cls;
    parent.append(el);
    return el;
  }

  function button(parent, label, click, cls = '') {
    const el = add(parent, 'button', label, cls);
    el.type = 'button';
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
    btn.dataset.copied = 'true';
    setTimeout(() => {
      btn.textContent = old;
      delete btn.dataset.copied;
    }, 1300);
  }

  function exportsFor(parent, name, getPayload, cls = '') {
    const json = () => JSON.stringify(getPayload(), null, 2);
    button(parent, '复制' + name, e => copy(json(), e.currentTarget), cls);
    button(parent, '导出' + name, () => download(json(), name), cls);
  }

  function rerenderCmdFor(styleId, shotId) {
    const safeId = String(shotId || 'S01').replace(/[^A-Za-z0-9_.:-]/g, '');
    if (styleId === 'studio-kinetic') {
      return 'node library/styles/studio-kinetic/render-studio-3d.mjs --scene scene.json --incremental --changed ' + safeId + ' --out out/video.mp4';
    }
    if (styleId === 'popup-theater-3d') {
      return 'node library/styles/popup-theater-3d/render-popup-3d.mjs --scene scene.json --incremental --changed ' + safeId + ' --out out/video.mp4';
    }
    return 'node library/tools/render-shots.mjs index.html --plan --changed ' + safeId + ' && node library/tools/render-shots.mjs index.html --incremental -o out/video.mp4';
  }

  const seconds = f => (f / plan.fps).toFixed(2);
  $('#stage').textContent = video ? '成片策展复核' : '草稿策展确认';
  $('#style-label').textContent = (palette && palette.label) || plan.style || 'MotionCool 风格世界';
  $('#summary').textContent = [
    plan.style || 'custom-world',
    plan.ratio || '16:9',
    plan.shots.length + ' 镜',
    (video ? '成片 ' : '预计 ') + seconds(plan.frameCount) + ' s',
    plan.fps + ' fps',
  ].join('  ·  ');

  // Render style-world pigment swatches in exhibition plaque
  const swatchBox = $('#swatches');
  const swatches = (palette && Array.isArray(palette.swatches) && palette.swatches.length)
    ? palette.swatches
    : [{hex: '#F6F2E9', name: '暖白纸'}, {hex: '#1D4ED8', name: '钴蓝'}, {hex: '#DC2626', name: '朱红'}, {hex: '#1E1B18', name: '炭墨'}];
  for (const sw of swatches) {
    const dot = add(swatchBox, 'span', '', 'swatch-dot');
    dot.style.backgroundColor = sw.hex;
    dot.title = (sw.name ? sw.name + ' ' : '') + sw.hex;
    dot.setAttribute('aria-label', dot.title);
  }

  $('#credits').textContent = credits || '尚无素材署名记录（项目根目录 CREDITS.md 为空）';

  const player = $('video');
  const theaterBox = $('#theater');
  if (video) {
    player.src = video;
    player.hidden = false;
    theaterBox.hidden = false;
    $('#audit').textContent = audit
      ? [audit.frames + ' 帧', 'CFR', audit.codec + ' ' + audit.profile, audit.color, audit.format, audit.audio].join('  ·  ')
      : '尚无渲染编码核验记录';
  }

  // Mobile phone-frame + safe-zone overlay toggle (preserves #size ID and naturalWidth === 480 contract!)
  let mobile = false;
  const redraw = [];
  $('#size').onclick = () => {
    mobile = !mobile;
    $('#size').textContent = mobile ? '切回原画幅' : '手机安全区 · 480px';
    $('#size').setAttribute('aria-pressed', String(mobile));
    document.body.classList.toggle('mobile', mobile);
    redraw.forEach(fn => fn());
  };

  // Global notes exporter
  const notes = [];
  exportsFor($('#all'), '全部批注', () => notes.map(fn => fn()), 'btn-ghost');

  // Top horizontal panoramic filmstrip summary
  const hitCount = shots.filter(s => s && s.status === 'HIT').length;
  const missCount = shots.filter(s => s && s.status === 'MISS').length;
  $('#strip-stats').textContent = video || (hitCount + missCount > 0)
    ? '缓存复用 ' + hitCount + ' 镜 · 需重渲 ' + missCount + ' 镜'
    : '共 ' + plan.shots.length + ' 镜 · 全长 ' + seconds(plan.frameCount) + ' s';

  const stripTrack = $('#filmstrip');
  const cards = [];
  const stripCells = [];

  function activateShot(index) {
    stripCells.forEach((cell, idx) => cell.classList.toggle('active', idx === index));
    cards.forEach((card, idx) => card.classList.toggle('focused', idx === index));
  }

  for (const [i, shot] of plan.shots.entries()) {
    const {id, from, to} = shot;
    const shotMeta = shots[i] || {};
    const status = shotMeta.status || 'DRAFT';
    const durFrac = Math.max(0.08, (to - from) / Math.max(1, plan.frameCount));

    // Panoramic filmstrip cell (uses CSS background-image div so document.images[0] remains first plate img!)
    const cell = add(stripTrack, 'button', '', 'strip-cell');
    cell.type = 'button';
    cell.style.flexGrow = String(Math.round(durFrac * 100));
    cell.setAttribute('aria-label', id + ' ' + seconds(from) + '–' + seconds(to) + 's');
    const thumb = add(cell, 'div', '', 'strip-thumb');
    thumb.setAttribute('role', 'img');
    thumb.setAttribute('aria-label', id);
    if (frames[i] && (frames[i].mobile || frames[i].full)) {
      thumb.style.backgroundImage = 'url(' + (frames[i].mobile || frames[i].full) + ')';
    }
    const cellFoot = add(cell, 'div', '', 'strip-meta');
    add(cellFoot, 'span', id, 'strip-id');
    add(cellFoot, 'span', seconds(from) + '–' + seconds(to) + 's', 'strip-time');
    add(cellFoot, 'span', status, 'pill-mini ' + status);
    cell.onclick = () => {
      activateShot(i);
      if (cards[i]) cards[i].scrollIntoView({behavior: 'smooth', block: 'center'});
      if (video && player) {
        player.currentTime = from / plan.fps;
      }
    };
    stripCells.push(cell);

    // Curated Gallery Plate Card
    const card = add($('main'), 'article', '', 'plate');
    card.dataset.shotId = id;
    cards.push(card);

    const head = add(card, 'header', '', 'plate-head');
    const idGroup = add(head, 'div', '', 'plate-id-group');
    add(idGroup, 'strong', id);
    add(idGroup, 'small', seconds(from) + ' – ' + seconds(to) + ' s', 'timecode');
    if (video || shotMeta.status) {
      add(idGroup, 'b', status, 'status-badge ' + status);
    }

    const headActions = add(head, 'div', '', 'plate-head-actions');
    const cmdBtn = button(
      headActions,
      '复制热重渲',
      e => copy(rerenderCmdFor(plan.style, id), e.currentTarget),
      'btn-accent-soft',
    );
    cmdBtn.title = rerenderCmdFor(plan.style, id);
    cmdBtn.dataset.hotCmd = rerenderCmdFor(plan.style, id);
    if (video) {
      button(headActions, '跳转', () => {
        activateShot(i);
        player.currentTime = from / plan.fps;
        player.scrollIntoView({behavior: 'smooth', block: 'center'});
      }, 'btn-ghost');
    }

    add(card, 'h2', shot.title || shot.hero || '镜头 ' + (i + 1));
    add(
      card,
      'small',
      (shot.hero || plan.style || 'MotionCool') + '  ·  F' + frames[i].frame + '  ·  ' + seconds(to - from) + ' s',
      'plate-sub',
    );

    const samples = [frames[i], ...(frames[i].extra || [])].sort((a, b) => a.frame - b.frame);
    let current = frames[i];

    // Museum Frame Mat + Phone Safe-Zone Shell around interactive surface
    const frameShell = add(card, 'div', '', 'frame-shell');
    const phoneTop = add(frameShell, 'div', '', 'phone-bezel-top');
    add(phoneTop, 'span', '', 'phone-notch');
    add(phoneTop, 'span', '480px 手机端安全区实测', 'phone-label');

    const surface = add(frameShell, 'div', '', 'surface');
    const img = add(surface, 'img');
    img.alt = id;
    img.draggable = false;

    // Non-blocking mobile safe-zone guide overlay (visible only when body.mobile is active)
    const safeGuide = add(surface, 'div', '', 'safe-guide');
    safeGuide.setAttribute('aria-hidden', 'true');
    add(safeGuide, 'span', '顶部状态栏安全线', 'sg-top');
    add(safeGuide, 'span', '右侧互动区', 'sg-right');
    add(safeGuide, 'span', '底部字幕安全带', 'sg-bottom');

    const controls = add(card, 'nav', '', 'tool-bar');
    let uploaded = null;
    const selections = new Map(samples.map(sample => [sample, []]));
    let boxes = selections.get(current);

    if (samples.length > 1) {
      const strip = add(card, 'nav', '', 'sample-strip');
      for (const sample of samples) {
        button(strip, 'F' + sample.frame, () => {
          current = sample;
          restore();
        }, 'btn-chip');
      }
    }

    let mode = 'redaction';
    const blur = button(controls, '遮挡', () => setMode('redaction'));
    const focus = button(controls, '标注', () => setMode('callout'));
    function setMode(next) {
      mode = next;
      blur.setAttribute('aria-pressed', String(mode === 'redaction'));
      focus.setAttribute('aria-pressed', String(mode === 'callout'));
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

    const output = add(card, 'details', '', 'coord-drawer');
    const count = add(output, 'summary');
    const pre = add(output, 'pre');
    const coords = kind => boxes.filter(b => b.kind === kind).map(b => b.rect);
    const actions = add(card, 'nav', '', 'export-row');
    exportsFor(actions, '遮挡', () => coords('redaction'), 'btn-subtle');
    exportsFor(actions, '标注', () => coords('callout'), 'btn-subtle');

    function draw() {
      surface.querySelectorAll('i').forEach(el => el.remove());
      for (const {kind, rect} of boxes) {
        const el = add(surface, 'i', '', kind);
        const {x, y, w, h} = rect;
        Object.assign(el.style, {
          left: x * 100 + '%',
          top: y * 100 + '%',
          width: w * 100 + '%',
          height: h * 100 + '%',
        });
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
      activateShot(i);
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

    const note = add(card, 'textarea', '', 'note-input');
    note.rows = 2;
    note.placeholder = '写下本镜文案、构图或节拍修改意见…';
    const notePayload = () => ({projectDigest, shotId: id, baseHash: shotMeta.hash, note: note.value});
    notes.push(notePayload);
    exportsFor(add(card, 'nav', '', 'export-row'), '批注', notePayload, 'btn-subtle');
  }

  if (stripCells.length) activateShot(0);
}

export function boardHTML(data) {
  const enriched = {
    ...data,
    palette: data.palette || resolveStylePalette(data.plan?.style),
  };
  const json = JSON.stringify(enriched).replaceAll('<', '\\u003c');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; media-src file:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>MotionCool Atelier · 日光美术馆策展审片台</title>
<style>
:root{
  --paper:#F6F2E9;
  --card:#FFFDF9;
  --mat:#EFE9DC;
  --oat:#E2DACB;
  --oat-deep:#CBBFA9;
  --ink:#1E1B18;
  --muted:#6B6257;
  --cobalt:#1D4ED8;
  --cobalt-dark:#1E40AF;
  --cobalt-tint:#E6EEFD;
  --vermilion:#DC2626;
  --vermilion-tint:#FDE8E8;
  --emerald:#0F766E;
  --emerald-tint:#DCFCE7;
  --ochre:#B45309;
  --ochre-tint:#FEF3C7;
  --serif:"Songti SC","STSong","Noto Serif CJK SC","Source Han Serif SC",Georgia,serif;
  --sans:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;
  --mono:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{
  margin:0 auto;
  padding:16px clamp(14px,3vw,40px) 56px;
  max-width:1760px;
  background-color:var(--paper);
  background-image:radial-gradient(rgba(128,108,84,.13) 1px,transparent 1px);
  background-size:20px 20px;
  color:var(--ink);
  font:14px/1.5 var(--sans);
  overflow-wrap:anywhere;
}
.masthead{
  background:var(--card);
  border:1px solid var(--oat);
  border-radius:16px;
  padding:10px 16px;
  box-shadow:0 10px 26px -20px rgba(38,28,18,.22),inset 0 1px 0 rgba(255,255,255,.95);
}
.plaque-top{
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  flex-wrap:wrap;
}
.brand-lockup{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.atelier-badge{
  display:inline-flex;align-items:center;gap:6px;
  padding:3px 9px;border-radius:999px;
  background:var(--cobalt);color:#FFFDF9;
  font:700 10.5px/1.2 var(--mono);letter-spacing:.08em;text-transform:uppercase;
}
.style-plaque{
  display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;
  padding:3px 10px;border-radius:999px;
  background:var(--paper);border:1px solid var(--oat);
  font-size:12px;font-weight:600;color:var(--ink);
}
#swatches{display:inline-flex;align-items:center;gap:5px}
.swatch-dot{
  width:11px;height:11px;border-radius:50%;
  border:1.5px solid rgba(30,27,24,.18);
  box-shadow:inset 0 1px 1px rgba(255,255,255,.55);
  display:inline-block;
}
.masthead-main{
  display:flex;align-items:baseline;justify-content:space-between;
  gap:12px;flex-wrap:wrap;padding-top:6px;margin-top:6px;
  border-top:1px solid var(--oat);
}
.masthead-title{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.masthead-title h1{
  margin:0;
  font:700 clamp(18px,1.8vw,23px)/1.2 var(--serif);
  letter-spacing:-.01em;color:var(--ink);
}
#summary{
  display:inline-block;
  font:600 11.5px/1.3 var(--mono);color:var(--muted);
}
.masthead-tip{
  margin:0;font-size:11.5px;color:var(--muted);
}
.masthead-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
#all{display:flex;align-items:center;gap:7px;flex-wrap:wrap}

button,textarea{
  font:inherit;color:var(--ink);
  border:1px solid var(--oat-deep);border-radius:9px;
  background:var(--card);padding:6px 11px;
  transition:background .16s ease,border-color .16s ease,color .16s ease,transform .12s ease;
}
button,summary{cursor:pointer}
button{font-size:12px;font-weight:600;line-height:1.25}
button:hover{border-color:var(--cobalt);color:var(--cobalt);background:var(--cobalt-tint)}
button[aria-pressed="true"]{background:var(--cobalt);border-color:var(--cobalt);color:#FFFDF9}
button[data-copied="true"]{background:var(--emerald);border-color:var(--emerald);color:#FFFDF9}
#size{
  background:var(--cobalt);border-color:var(--cobalt);color:#FFFDF9;
  padding:6px 13px;border-radius:999px;
}
#size:hover{background:var(--cobalt-dark);border-color:var(--cobalt-dark);color:#FFFDF9}
#size[aria-pressed="true"],#size[aria-pressed="true"]:hover{background:var(--vermilion);border-color:var(--vermilion);color:#FFFDF9}
.btn-ghost{background:var(--paper);border-color:var(--oat)}
.btn-accent-soft{background:var(--cobalt-tint);border-color:#BFDBFE;color:var(--cobalt)}
.btn-accent-soft:hover{background:var(--cobalt);border-color:var(--cobalt);color:#FFFDF9}
.btn-subtle{background:var(--paper);border-color:var(--oat);padding:5px 9px;font-size:11.5px}
.btn-chip{padding:3px 8px;font:600 11px var(--mono);border-radius:999px;background:var(--paper)}

.theater-box{
  margin-top:12px;background:var(--card);border:1px solid var(--oat);
  border-radius:16px;padding:12px 16px;
  box-shadow:0 10px 26px -20px rgba(38,28,18,.2);
}
.theater-box video{
  width:100%;max-height:38vh;background:#161412;
  border-radius:10px;border:1px solid var(--oat);display:block;
}
#audit{margin-top:8px;font:600 12px/1.4 var(--mono);color:var(--muted)}

.filmstrip-shell{
  margin-top:10px;background:var(--card);border:1px solid var(--oat);
  border-radius:14px;padding:8px 12px;
  display:flex;align-items:center;gap:12px;
  box-shadow:0 10px 26px -20px rgba(38,28,18,.18);
}
.strip-header{
  display:flex;flex-direction:column;align-items:flex-start;gap:4px;flex:0 0 auto;
}
.strip-title{
  font:700 10.5px/1.1 var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--muted);
}
#strip-stats{
  font:600 10.5px/1.2 var(--mono);color:var(--cobalt);
  background:var(--cobalt-tint);padding:2px 8px;border-radius:999px;white-space:nowrap;
}
.filmstrip-track{
  display:flex;gap:7px;overflow-x:auto;flex:1 1 auto;min-width:0;padding-bottom:2px;
  scrollbar-width:thin;scrollbar-color:var(--oat-deep) transparent;
}
.strip-cell{
  flex:1 0 156px;max-width:228px;
  display:flex;flex-direction:row;align-items:center;gap:8px;text-align:left;
  padding:5px 8px;border-radius:9px;
  background:var(--paper);border:1.5px solid var(--oat);
}
.strip-cell:hover{border-color:var(--cobalt);background:var(--card);color:var(--ink)}
.strip-cell.active{
  border-color:var(--cobalt);background:var(--card);
  box-shadow:0 0 0 2px rgba(29,78,216,.15);
}
.strip-thumb{
  width:56px;height:31px;flex:0 0 56px;border-radius:4px;
  background-color:var(--mat);background-size:cover;background-position:center;
  border:1px solid var(--oat);
}
.strip-meta{
  display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:0;
  font:600 10px/1.15 var(--mono);color:var(--muted);
}
.strip-id{color:var(--ink);font-weight:700}
.strip-time{font-size:9.5px;white-space:nowrap}
.pill-mini{
  padding:1px 5px;border-radius:999px;font-size:9px;font-weight:700;
  background:var(--mat);color:var(--muted);
}
.pill-mini.HIT{background:var(--emerald-tint);color:var(--emerald)}
.pill-mini.MISS{background:var(--ochre-tint);color:var(--ochre)}

main{
  display:grid;
  grid-template-columns:repeat(auto-fit,minmax(min(100%,460px),1fr));
  gap:16px;margin:12px 0;
}
article.plate{
  background:var(--card);
  padding:12px 14px 14px;
  border-radius:16px;
  border:1.5px solid var(--oat);
  box-shadow:0 12px 30px -22px rgba(38,28,18,.22),inset 0 1px 0 rgba(255,255,255,.92);
  min-width:0;
  transition:border-color .18s ease,box-shadow .18s ease;
}
article.plate.focused{
  border-color:var(--cobalt);
  box-shadow:0 14px 34px -20px rgba(29,78,216,.24);
}
.plate-head{
  display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;
  padding-bottom:7px;border-bottom:1px solid var(--oat);
}
.plate-id-group{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.plate-head strong{
  font:800 13.5px/1 var(--mono);color:var(--cobalt);
  padding:3px 8px;border-radius:7px;background:var(--cobalt-tint);
}
.timecode{font:600 11.5px/1 var(--mono);color:var(--muted)}
.plate-head-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.status-badge{
  font:700 10.5px/1 var(--mono);padding:3px 7px;border-radius:999px;
  background:var(--ochre-tint);color:var(--ochre);
}
.status-badge.HIT{background:var(--emerald-tint);color:var(--emerald)}
.status-badge.DRAFT{background:var(--mat);color:var(--muted)}

article.plate h2{
  margin:7px 0 2px;
  font:700 17px/1.28 var(--serif);color:var(--ink);
}
.plate-sub{
  display:block;font:500 11px/1.3 var(--mono);color:var(--muted);margin-bottom:6px;
}

.frame-shell{
  background:var(--mat);border:1px solid var(--oat);
  border-radius:12px;padding:6px;margin:6px 0 8px;
}
.phone-bezel-top{display:none}
.safe-guide{display:none}

body.mobile .frame-shell{
  max-width:494px;margin:6px auto 8px;
  padding:7px;border-radius:20px;
  background:#201D1A;border:2px solid #3C352E;
  box-shadow:0 16px 32px -18px rgba(20,16,12,.55);
}
body.mobile .phone-bezel-top{
  display:flex;align-items:center;justify-content:space-between;
  padding:1px 8px 5px;color:#E7DFD3;font:600 10px/1 var(--mono);
}
body.mobile .phone-notch{
  width:56px;height:6px;border-radius:999px;background:#443C34;display:inline-block;
}
body.mobile .surface{max-width:480px;border-radius:16px;overflow:hidden}
body.mobile .safe-guide{
  display:block;position:absolute;inset:0;pointer-events:none;
}
body.mobile .sg-top{
  position:absolute;top:0;left:0;right:0;height:12%;
  border-bottom:1.5px dashed rgba(220,38,38,.78);
  background:rgba(220,38,38,.08);
  color:#FFFDF9;font:700 10px/1.2 var(--mono);padding:3px 6px;
  text-shadow:0 1px 2px rgba(0,0,0,.75);
}
body.mobile .sg-bottom{
  position:absolute;bottom:0;left:0;right:0;height:18%;
  border-top:1.5px dashed rgba(29,78,216,.88);
  background:rgba(29,78,216,.1);
  color:#FFFDF9;font:700 10px/1.2 var(--mono);padding:3px 6px;
  display:flex;align-items:flex-end;
  text-shadow:0 1px 2px rgba(0,0,0,.75);
}
body.mobile .sg-right{
  position:absolute;top:24%;right:0;bottom:20%;width:12%;
  border-left:1.5px dashed rgba(220,38,38,.72);
  background:rgba(220,38,38,.08);
  color:#FFFDF9;font:700 9.5px/1.1 var(--mono);padding:4px 2px;
  writing-mode:vertical-rl;text-align:center;
  text-shadow:0 1px 2px rgba(0,0,0,.75);
}

.surface{
  position:relative;touch-action:none;cursor:crosshair;user-select:none;
  margin:0 auto;border-radius:8px;overflow:hidden;
  border:1px solid rgba(30,27,24,.1);background:#191715;
}
.surface img{width:100%;display:block}
.surface i{position:absolute;pointer-events:none}
.redaction{
  background:rgba(24,22,20,.92);
  backdrop-filter:blur(14px);
  border:1px solid rgba(255,253,249,.35);
}
.callout{
  border:3px solid var(--vermilion);
  box-shadow:0 0 0 1.5px #FFFDF9,inset 0 0 0 1px rgba(255,255,255,.6);
  background:rgba(220,38,38,.08);
}

nav.tool-bar,nav.sample-strip,nav.export-row{
  display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:8px;
}
.coord-drawer{
  margin:12px 0 8px;padding:8px 12px;border-radius:10px;
  background:var(--paper);border:1px solid var(--oat);
}
.coord-drawer summary{font:600 12px/1.3 var(--mono);color:var(--muted)}
.coord-drawer pre{
  margin:8px 0 2px;font:12px/1.45 var(--mono);white-space:pre-wrap;
  background:var(--card);padding:10px;border-radius:8px;border:1px solid var(--oat);
}
.note-input{
  width:100%;margin:12px 0 6px;resize:vertical;
  background:var(--paper);border:1px solid var(--oat-deep);
}
.note-input:focus{outline:none;border-color:var(--cobalt);background:var(--card)}

.credits-cabinet{
  margin-top:28px;background:var(--card);border:1px solid var(--oat);
  border-radius:18px;padding:18px 22px;
  box-shadow:0 10px 26px -22px rgba(38,28,18,.2);
}
.cabinet-kicker{
  margin:0 0 10px;font:700 11.5px/1 var(--mono);letter-spacing:.08em;
  text-transform:uppercase;color:var(--muted);
}
footer#credits{
  margin:0;white-space:pre-wrap;font:13px/1.65 var(--mono);color:var(--ink);
  padding:12px 14px;background:var(--paper);border-radius:10px;border:1px solid var(--oat);
}

@media (max-width:640px){
  body{padding:14px 12px 48px}
  .masthead{padding:14px}
  .filmstrip-shell{flex-direction:column;align-items:stretch;gap:8px}
  .strip-header{flex-direction:row;align-items:center;justify-content:space-between}
  article.plate{padding:14px}
}
</style>
<body>
  <section class="masthead">
    <div class="plaque-top">
      <div class="brand-lockup">
        <span class="atelier-badge">MotionCool Atelier</span>
        <span class="style-plaque">
          <span id="style-label"></span>
          <span id="swatches"></span>
        </span>
      </div>
      <div class="masthead-actions">
        <nav id="all"></nav>
        <button id="size" type="button" aria-pressed="false">手机安全区 · 480px</button>
      </div>
    </div>
    <div class="masthead-main">
      <div class="masthead-title">
        <h1 id="stage"></h1>
        <small id="summary"></small>
      </div>
      <p class="masthead-tip">拖动画面框选遮挡或朱红标注；点「复制热重渲」获取单镜 --changed 命令（本机离线处理）</p>
    </div>
  </section>

  <section id="theater" class="theater-box" hidden>
    <video controls hidden preload="metadata"></video>
    <div id="audit"></div>
  </section>

  <section class="filmstrip-shell" aria-label="全景胶片缩略时间轴">
    <div class="strip-header">
      <span class="strip-title">PANORAMIC FILMSTRIP</span>
      <span id="strip-stats"></span>
    </div>
    <div id="filmstrip" class="filmstrip-track"></div>
  </section>

  <main></main>

  <section class="credits-cabinet">
    <p class="cabinet-kicker">CREDITS.md · 素材署名展柜</p>
    <footer id="credits"></footer>
  </section>

  <script type="application/json" id="data">${json}</script>
  <script>(${boardApp.toString()})();</script>
</body></html>`;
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
  const palette = resolveStylePalette(plan.style);
  const file = path.join(review, 'board.html');
  fs.writeFileSync(file, boardHTML({...data, plan, credits, frames, palette}));
  return file;
}

if (isMain(import.meta.url)) {
  const opts = readOptions({draft: {type: 'boolean'}, final: {type: 'boolean'}});
  if (!!opts.draft === !!opts.final) throw new Error('Choose --draft or --final');
  console.log(await withPlan(opts, makeBoard));
}
