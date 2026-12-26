// 调 hyperframes CLI 的统一入口：固定关遥测（DO_NOT_TRACK=1 HYPERFRAMES_NO_TELEMETRY=1），
// 自动找本机已下载的无头浏览器（沙箱里 hyperframes 写不了 ~/.cache 时会说 Chrome not found）。
// 用法：node tools/hf.mjs <hyperframes 参数...>   例：node tools/hf.mjs check
// 其他脚本 import {hf, hfEnv} 使用。禁止 publish / cloud / lambda / cloudrun / feedback。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {isMain} from './talk/common.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLOCKED = new Set(['publish', 'cloud', 'lambda', 'cloudrun', 'feedback', 'auth', 'login']);

function findBrowser() {
  if (process.env.HYPERFRAMES_BROWSER_PATH && fs.existsSync(process.env.HYPERFRAMES_BROWSER_PATH)) return process.env.HYPERFRAMES_BROWSER_PATH;
  const home = os.homedir();
  const roots = [path.join(home, '.cache/hyperframes/chrome/chrome-headless-shell'), path.join(home, '.cache/puppeteer/chrome-headless-shell')];
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    const versions = fs.readdirSync(r).sort().reverse();
    for (const v of versions) {
      for (const sub of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64', 'chrome-headless-shell-linux64']) {
        const exe = path.join(r, v, sub, 'chrome-headless-shell');
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  return null;
}

export function hfEnv(extra = {}) {
  const env = {...process.env, DO_NOT_TRACK: '1', HYPERFRAMES_NO_TELEMETRY: '1', ...extra};
  const browser = findBrowser();
  if (browser) env.HYPERFRAMES_BROWSER_PATH = browser;
  return env;
}

/** 我们自己拍图（九宫格拼图、镜头总览、新卡复核图）时的开关：只在 Agent 自己跑在沙箱里、Chrome 自带沙箱起不来时设 HF_BROWSER_NO_SANDBOX=1。默认不关。 */
export const NO_SANDBOX_ENV = 'HF_BROWSER_NO_SANDBOX';
const fileUrl = (p) => `file://${encodeURI(path.resolve(p))}`;

function screenshotCommand(htmlPath, pngPath, W, H) {
  const browser = hfEnv().HYPERFRAMES_BROWSER_PATH;
  if (!browser) throw new Error('找不到无头浏览器（出图要用）：先在 library/ 里跑 node tools/hf.mjs doctor（会下载），或设置 HYPERFRAMES_BROWSER_PATH 指向 chrome-headless-shell');
  const noSandbox = process.env[NO_SANDBOX_ENV] === '1';
  fs.rmSync(pngPath, {force: true});
  return [browser, ['--headless', '--disable-gpu', ...(noSandbox ? ['--no-sandbox'] : []), '--hide-scrollbars', '--allow-file-access-from-files', `--window-size=${W},${H}`, `--screenshot=${pngPath}`, fileUrl(htmlPath)]];
}

/** 用无头浏览器把一个 html 拍成 png。失败时抛出一句说人话的错误：原因 + 该试哪个开关。 */
export function screenshot(htmlPath, pngPath, W, H, {timeout = 60000} = {}) {
  const r = spawnSync(...screenshotCommand(htmlPath, pngPath, W, H), {encoding: 'utf8', timeout});
  return screenshotResult(pngPath, r);
}

/** screenshot 的异步版：几张图可以同时拍（九宫格的网格页、新卡复核图）。 */
export function screenshotAsync(htmlPath, pngPath, W, H, {timeout = 60000} = {}) {
  return new Promise((resolve, reject) => {
    let cmd;
    try { cmd = screenshotCommand(htmlPath, pngPath, W, H); } catch (e) { reject(e); return; }
    const p = spawn(...cmd, {stdio: ['ignore', 'ignore', 'pipe'], timeout});
    let stderr = '';
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('error', (error) => { try { resolve(screenshotResult(pngPath, {stderr, error})); } catch (e) { reject(e); } });
    p.on('exit', (code, signal) => { try { resolve(screenshotResult(pngPath, {stderr, status: signal ? null : code})); } catch (e) { reject(e); } });
  });
}

/** 一次最多同时跑 limit 个异步任务（jobs 是返回 Promise 的函数）。 */
export async function inParallel(jobs, limit = SNAPSHOT_PARALLEL) {
  const out = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({length: Math.min(limit, jobs.length)}, async () => {
    while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); }
  }));
  return out;
}

function screenshotResult(pngPath, r) {
  const noSandbox = process.env[NO_SANDBOX_ENV] === '1';
  if (fs.existsSync(pngPath)) return pngPath;
  const err = `${r.stderr || ''}${r.error ? String(r.error) : ''}`;
  if (/sandbox/i.test(err) && !noSandbox) {
    throw new Error('无头浏览器起不来：Chrome 自带的沙箱在当前环境里不被允许（报 “sandbox initialization failed: Operation not permitted”，常见于 Agent 自己跑在沙箱里）。\n'
      + `  确认是这种受控环境后，给同一条命令加上环境变量 ${NO_SANDBOX_ENV}=1 再跑（例：${NO_SANDBOX_ENV}=1 node .../board.mjs <项目目录>）。不要改 HOME、不要包装 Chrome。\n`
      + '  这个开关只影响本 Skill 自己拍图；HyperFrames 渲染和截帧本身已经不用 Chrome 沙箱。');
  }
  throw new Error(`无头浏览器没出图（${path.basename(pngPath)}）：${err.trim().split('\n').slice(0, 3).join(' ') || '没有输出'}${r.status === null ? '（超时）' : ''}`);
}

/** snapshot 设了 GEMINI_API_KEY 时默认调 Gemini 看图（收费）：没写 --describe 就补上 --describe false。 */
export function withSafeDefaults(args) {
  if (args[0] !== 'snapshot' || args.some((a) => a === '--describe' || a.startsWith('--describe='))) return args;
  return [...args, '--describe', 'false'];
}

const HF_BIN = path.join(ROOT, 'node_modules/.bin/hyperframes');
/** 实际要执行的命令：[可执行文件, 参数]。hf() 和并行截帧都走这里，测试也查这里。 */
export const hfCommand = (args) => [HF_BIN, withSafeDefaults(args)];

export function hf(args, {cwd = ROOT, env = {}, capture = false} = {}) {
  if (BLOCKED.has(args[0])) throw new Error(`hf-library 不允许 hyperframes ${args[0]}（不上传、不发 feedback）`);
  const res = spawnSync(...hfCommand(args), {cwd, env: hfEnv(env), stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit', encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  return res;
}

/** 并行截帧默认路数：实测 67 帧时 4 路最快（1 路 37.7 秒、4 路 17.5 秒、8 路 19.7 秒）。 */
export const SNAPSHOT_PARALLEL = 4;
/** 每路至少分到这么多帧才多开一路（每开一路有约 4.7 秒固定开销）。 */
const MIN_FRAMES_PER_WORKER = 6;

/**
 * 截搭建目录 dir 里搭好的页面在 times（根时间秒）的帧，拆成最多 parallel 路 snapshot 同时跑。
 * 返回和 times 同顺序的 png 路径数组（都在 outDir 里，文件名 frame-<序号>.png）。失败抛出带原输出的错误。
 */
export async function snapshotFrames(times, outDir, {parallel = SNAPSHOT_PARALLEL, dir, extraArgs = []} = {}) {
  if (!dir) throw new Error('snapshotFrames 必须传入搭建目录 {dir}');
  const stageDir = path.resolve(dir);
  fs.rmSync(outDir, {recursive: true, force: true});
  fs.mkdirSync(outDir, {recursive: true});
  if (!times.length) return [];
  const n = Math.max(1, Math.min(parallel, Math.floor(times.length / MIN_FRAMES_PER_WORKER) || 1));
  // 轮流分配：每一路拿到的时间都还是从小到大。
  const chunks = Array.from({length: n}, () => []);
  times.forEach((t, i) => chunks[i % n].push(i));
  const runOnce = (idx, k) => new Promise((resolve, reject) => {
    const partDir = path.join(outDir, `part-${k}`);
    fs.rmSync(partDir, {recursive: true, force: true});
    const p = spawn(...hfCommand(['snapshot', stageDir, '--at', idx.map((i) => times[i]).join(','), '-o', partDir, '--no-end', ...extraArgs]), {cwd: ROOT, env: hfEnv(), stdio: ['ignore', 'pipe', 'pipe']});
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('error', reject);
    p.on('exit', (code) => {
      if (code !== 0) return reject(new Error(`截帧失败（第 ${k + 1} 路，退出码 ${code}）：${out}`));
      // snapshot 按时间先后命名 frame-NN-at-Xs.png；同一路里的时间本来就是从小到大。
      const shots = fs.existsSync(partDir) ? fs.readdirSync(partDir).filter((f) => /^frame-\d+.*\.png$/.test(f)).sort((a, b) => parseInt(a.slice(6), 10) - parseInt(b.slice(6), 10)) : [];
      if (shots.length !== idx.length) return reject(new Error(`截帧数量不对（第 ${k + 1} 路）：要 ${idx.length} 张，得到 ${shots.length} 张（${partDir}）`));
      resolve(idx.map((i, j) => [i, path.join(partDir, shots[j])]));
    });
  });
  // 仅针对 Chromium 偶发 "Attempted to use detached Frame" 自动重试 1 次，不吞其他失败。
  const run = async (idx, k) => {
    try {
      return await runOnce(idx, k);
    } catch (err) {
      if (String(err?.message || '').includes('Attempted to use detached Frame')) {
        return await runOnce(idx, k);
      }
      throw err;
    }
  };
  const parts = await Promise.all(chunks.map((idx, k) => run(idx, k)));
  const files = new Array(times.length);
  for (const part of parts) for (const [i, src] of part) {
    files[i] = path.join(outDir, `frame-${String(i).padStart(3, '0')}.png`);
    fs.renameSync(src, files[i]);
  }
  return files;
}

function parsePageReportsOutput(reqTimes, stdout, stderr) {
  const raw = String(stdout || '').trim();
  const start = raw.indexOf('{');
  if (start < 0) {
    throw new Error(`pageReports：hyperframes check 没返回 JSON（stdout=${raw.slice(0, 200)} stderr=${String(stderr || '').slice(0, 200)}）`);
  }
  let data;
  try {
    data = JSON.parse(raw.slice(start));
  } catch (err) {
    throw new Error(`pageReports：解析 hyperframes check JSON 失败：${err.message}`);
  }
  if (data.browserSkipped !== false) {
    // 把 hyperframes 自己给的原因（如 “Check did not finish within its deadline.”、lint 错误数）带出来，便于判断。
    const why = (data.runtime?.findings || []).filter((f) => !String(f.message || '').startsWith('[PROBE] ')).map((f) => `${f.code}: ${f.message}`).slice(0, 3);
    if (data.lint?.errorCount) why.push(`lint 错误 ${data.lint.errorCount} 条`);
    throw new Error(`pageReports：browserSkipped=${JSON.stringify(data.browserSkipped)}，页面探针未执行（时刻 ${reqTimes[0]}–${reqTimes[reqTimes.length - 1]}，共 ${reqTimes.length} 个；hyperframes 给的原因：${why.join(' | ') || '无'}）`);
  }

  const byTime = {};
  for (const t of reqTimes) byTime[String(t)] = [];
  const reports = [];
  const pageErrors = [];
  const doneTimes = new Set();

  const matchReq = (t) => {
    const num = Number(t);
    for (const rt of reqTimes) {
      if (Math.abs(num - rt) < 1e-3) return rt;
    }
    return null;
  };

  for (const f of data.runtime?.findings || []) {
    const msg = typeof f.message === 'string' ? f.message : '';
    if (msg.startsWith('[PROBE] ')) {
      let payload;
      try {
        payload = JSON.parse(msg.slice(8));
      } catch (err) {
        throw new Error(`pageReports：解析 [PROBE] JSON 失败：${msg}`);
      }
      const rt = matchReq(payload.t);
      if (rt === null) continue; // 分批跑时只认本批的时刻
      if (payload.done === true) {
        doneTimes.add(rt);
      } else {
        reports.push(payload);
        byTime[String(rt)].push(payload);
      }
    } else if (f.code === 'console_error') {
      pageErrors.push(msg || JSON.stringify(f));
    }
  }

  const missing = reqTimes.filter((t) => !doneTimes.has(t));
  if (missing.length) {
    throw new Error(`pageReports：以下时刻未收到 done：${missing.join(', ')}${pageErrors.length ? `（页面报错：${pageErrors.slice(0, 3).join(' | ')}）` : ''}`);
  }
  return {byTime, reports, pageErrors};
}

function prepareProbeTimes(stageDir, times, opts) {
  const stage = path.resolve(stageDir);
  const roundT = (n) => Math.round(Number(n) * 1000) / 1000;
  const reqTimes = [...new Set((times || []).map(roundT).filter((n) => Number.isFinite(n)))];
  fs.mkdirSync(path.join(stage, 'build'), {recursive: true});
  const optsLine = opts ? `window.__PROBE_OPTS = ${JSON.stringify(opts)};\n` : 'window.__PROBE_OPTS = {};\n';
  fs.writeFileSync(path.join(stage, 'build/probe-times.js'), `window.__PROBE_TIMES = ${JSON.stringify(reqTimes)};\n${optsLine}`);
  return {stage, reqTimes};
}

/**
 * 分批：hyperframes check 0.8.174 有写死的 120 秒总时限（CHECK_DEADLINE_MS，命令行改不了），超时就把浏览器结果清空、报 browserSkipped=true。
 * 实测（bt6 整条 board，load 5–14）：固定约 12 秒 + 每个 --at 时刻约 0.5 秒；170 个时刻一次跑要 95 秒，6 路同时跑全部超时。
 * 所以按时刻先后切成每批最多 PROBE_BATCH 个，每批加 --range 只跑自己那一段（range 检查也跳过整条时间线的动效采样），最多 PROBE_PARALLEL 批同时跑。
 * 每一批都单独校验 browserSkipped === false 且本批每个时刻都收到 done。
 */
export const PROBE_BATCH = 24;
export const PROBE_PARALLEL = 3;

export function probeBatches(reqTimes, size = PROBE_BATCH) {
  const sorted = [...reqTimes].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < sorted.length; i += size) out.push(sorted.slice(i, i + size));
  return out;
}

/** 一批时刻对应的 check 参数：--range 取本批首尾（只有一个时刻时向前留 0.05 秒）。 */
export function checkArgsFor(stage, batch) {
  const lo = batch[0];
  const hi = batch[batch.length - 1];
  const start = hi > lo ? lo : Math.max(0, Math.round((lo - 0.05) * 1000) / 1000);
  const end = hi > start ? hi : Math.round((start + 0.05) * 1000) / 1000;
  return ['check', stage, '--json', '--no-contrast', '--samples', '1', '--range', `${start},${end}`, '--at', batch.join(',')];
}

function mergeBatches(parts) {
  const out = {byTime: {}, reports: [], pageErrors: []};
  for (const p of parts) {
    Object.assign(out.byTime, p.byTime);
    out.reports.push(...p.reports);
    for (const e of p.pageErrors) if (!out.pageErrors.includes(e)) out.pageErrors.push(e);
  }
  return out;
}

/**
 * 在搭建目录 stageDir 上按 times（根时间秒）运行页面内探针（kit/probe.js）。
 * 写 <stageDir>/build/probe-times.js（全部时刻），分批调用 `hyperframes check <stageDir> --json --no-contrast --samples 1 --range a,b --at <本批时刻>`，
 * 从 runtime.findings 读取 [PROBE] 条目按时刻归组返回。
 * 每批强制校验 browserSkipped === false 且每个请求时刻都收到 done，否则抛错。
 */
export function pageReports(stageDir, times, {opts = null} = {}) {
  const {stage, reqTimes} = prepareProbeTimes(stageDir, times, opts);
  if (!reqTimes.length) return {byTime: {}, reports: [], pageErrors: []};
  return mergeBatches(probeBatches(reqTimes).map((batch) => {
    const res = hf(checkArgsFor(stage, batch), {capture: true});
    return parsePageReportsOutput(batch, res.stdout, res.stderr);
  }));
}

function runCheckBatchOnce(stage, batch) {
  return new Promise((resolve, reject) => {
    const p = spawn(...hfCommand(checkArgsFor(stage, batch)), {cwd: ROOT, env: hfEnv(), stdio: ['ignore', 'pipe', 'pipe']});
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('error', reject);
    p.on('exit', () => {
      try { resolve(parsePageReportsOutput(batch, stdout, stderr)); } catch (err) { reject(err); }
    });
  });
}

async function runCheckBatch(stage, batch) {
  try {
    return await runCheckBatchOnce(stage, batch);
  } catch (err) {
    if (String(err?.message || '').includes('Attempted to use detached Frame')) {
      return await runCheckBatchOnce(stage, batch);
    }
    throw err;
  }
}

/** pageReports 的异步版：各批最多 PROBE_PARALLEL 路同时跑。 */
export async function pageReportsAsync(stageDir, times, {opts = null, parallel = PROBE_PARALLEL} = {}) {
  const {stage, reqTimes} = prepareProbeTimes(stageDir, times, opts);
  if (!reqTimes.length) return {byTime: {}, reports: [], pageErrors: []};
  const batches = probeBatches(reqTimes);
  return mergeBatches(await inParallel(batches.map((batch) => () => runCheckBatch(stage, batch)), parallel));
}

/** 命令行里的输出路径（-o / --output）和搭建目录按调用时的当前目录解析成绝对路径：hyperframes 在 library/ 里跑，
 * 相对路径原本会被当成 library/ 下的，静帧就写进了 Skill 目录。 */
export function resolveOutputArgs(args, cwd = process.cwd()) {
  const needsDir = ['snapshot', 'render', 'check'].includes(args[0]);
  return args.map((a, i) => {
    if (needsDir && i === 1 && !a.startsWith('-') && !path.isAbsolute(a)) return path.resolve(cwd, a);
    if (i > 0 && ['-o', '--output'].includes(args[i - 1]) && !path.isAbsolute(a)) return path.resolve(cwd, a);
    return a;
  });
}

if (isMain(import.meta.url)) {
  const rawArgs = process.argv.slice(2);
  const neutral = rawArgs.includes('--neutral');
  const cleanArgs = neutral ? rawArgs.filter((a) => a !== '--neutral') : rawArgs;
  const args = resolveOutputArgs(cleanArgs);
  if (['snapshot', 'render', 'check'].includes(args[0]) && !args.includes('--help') && !args.includes('-h') && (!args[1] || args[1].startsWith('-'))) {
    console.error(`[hf] ✗ ${args[0]} 缺少搭建目录，请写上搭建目录，例如 <项目>/build/stage`);
    process.exit(2);
  }
  const modeFile = neutral && args[0] === 'snapshot' && args[1] ? path.join(args[1], 'build/camera-mode.js') : null;
  let prevMode = null;
  if (modeFile && fs.existsSync(modeFile)) {
    prevMode = fs.readFileSync(modeFile, 'utf8');
    fs.writeFileSync(modeFile, 'window.__HFK_CAMERA_NEUTRAL = true;\n');
  }
  let status = 1;
  try {
    const res = hf(args);
    status = res.status ?? 1;
  } finally {
    if (modeFile && prevMode !== null) fs.writeFileSync(modeFile, prevMode);
  }
  process.exit(status);
}
