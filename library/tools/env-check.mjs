#!/usr/bin/env node
/**
 * MotionCool 一分钟运行环境自检 CLI（library/tools/env-check.mjs）
 *
 * 零外部 npm 依赖，1 秒内检查本机是否具备出片所需的最小环境：
 *   1. Node.js >= 22
 *   2. ffmpeg & ffprobe
 *   3. 本地 Chrome / Chromium
 *
 * 用法：
 *   node library/tools/env-check.mjs
 *   node library/tools/env-check.mjs --json
 *   node library/tools/env-check.mjs --chrome "/path/to/chrome"
 */
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const MIN_NODE_MAJOR = 22;

export function parseNodeMajor(versionStr = process.versions.node) {
  const m = String(versionStr || '').trim().replace(/^v/i, '').match(/^(\d+)/);
  return m ? Number(m[1]) : 0;
}

export function checkCommand(cmd, args = ['-version']) {
  try {
    const out = execFileSync(cmd, args, {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const firstLine = (out.split(/\r?\n/).find((l) => l.trim()) || '').trim();
    return {ok: true, detail: firstLine || cmd};
  } catch (err) {
    return {
      ok: false,
      detail: err && err.code === 'ENOENT' ? `未找到命令 ${cmd}` : String(err?.message || err),
    };
  }
}

export function findChromeExecutable(explicit) {
  if (explicit) return fs.existsSync(explicit) ? explicit : null;
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }

  const home = os.homedir();
  const platform = process.platform;

  if (platform === 'darwin') {
    const macApps = [
      'Google Chrome.app/Contents/MacOS/Google Chrome',
      'Chromium.app/Contents/MacOS/Chromium',
      'Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
      'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      'Brave Browser.app/Contents/MacOS/Brave Browser',
    ];
    for (const rel of macApps) {
      for (const root of ['/Applications', path.join(home, 'Applications')]) {
        const p = path.join(root, rel);
        if (fs.existsSync(p)) return p;
      }
    }
  } else if (platform === 'win32') {
    const roots = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA,
    ].filter(Boolean);
    const winApps = [
      'Google\\Chrome\\Application\\chrome.exe',
      'Chromium\\Application\\chrome.exe',
      'Microsoft\\Edge\\Application\\msedge.exe',
      'BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    ];
    for (const root of roots) {
      for (const rel of winApps) {
        const p = path.join(root, rel);
        if (fs.existsSync(p)) return p;
      }
    }
  }

  const locator = platform === 'win32' ? 'where' : 'which';
  for (const cmd of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    try {
      const out = execFileSync(locator, [cmd], {
        encoding: 'utf8',
        timeout: 2000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      const first = out.split(/\r?\n/)[0]?.trim();
      if (first && fs.existsSync(first)) return first;
    } catch { /* try next */ }
  }
  return null;
}

export function checkEnvironment(opts = {}) {
  const t0 = Date.now();
  const nodeVersion = opts.nodeVersion || process.versions.node;
  const nodeMajor = parseNodeMajor(nodeVersion);
  const nodeOk = nodeMajor >= MIN_NODE_MAJOR;

  const ffmpeg = opts.ffmpegCheck ? opts.ffmpegCheck() : checkCommand('ffmpeg', ['-version']);
  const ffprobe = opts.ffprobeCheck ? opts.ffprobeCheck() : checkCommand('ffprobe', ['-version']);
  const chromePath = opts.chromeCheck !== undefined ? opts.chromeCheck : findChromeExecutable(opts.chromePath);
  const chromeOk = Boolean(chromePath);

  const checks = [
    {
      id: 'node',
      label: `Node.js (>= ${MIN_NODE_MAJOR})`,
      ok: nodeOk,
      detail: `v${String(nodeVersion).replace(/^v/i, '')}`,
      installHint: nodeOk
        ? null
        : '请升级到 Node.js 22+（macOS: brew install node；Windows/Linux: https://nodejs.org）',
    },
    {
      id: 'ffmpeg',
      label: 'ffmpeg',
      ok: ffmpeg.ok,
      detail: ffmpeg.detail,
      installHint: ffmpeg.ok
        ? null
        : '请安装 ffmpeg（macOS: brew install ffmpeg；Windows: winget install Gyan.FFmpeg；Linux: sudo apt install ffmpeg）',
    },
    {
      id: 'ffprobe',
      label: 'ffprobe',
      ok: ffprobe.ok,
      detail: ffprobe.detail,
      installHint: ffprobe.ok
        ? null
        : '随 ffmpeg 一起安装（macOS: brew install ffmpeg；Windows: winget install Gyan.FFmpeg）',
    },
    {
      id: 'chrome',
      label: 'Chrome / Chromium',
      ok: chromeOk,
      detail: chromeOk ? chromePath : '未检测到本地 Chrome / Chromium / Edge',
      installHint: chromeOk
        ? null
        : '请安装 Google Chrome（https://www.google.com/chrome/），或通过 CHROME_PATH 环境变量指定路径',
    },
  ];

  const missing = checks.filter((c) => !c.ok);
  return {
    ok: missing.length === 0,
    elapsedMs: Date.now() - t0,
    platform: process.platform,
    checks,
    missing: missing.map((c) => c.id),
  };
}

export function formatReport(report) {
  const lines = ['MotionCool 运行环境自检'];
  for (const c of report.checks) {
    const icon = c.ok ? '✓' : '✗';
    lines.push(`  ${icon} ${c.label}: ${c.detail}`);
    if (!c.ok && c.installHint) {
      lines.push(`    → 安装建议：${c.installHint}`);
    }
  }
  if (report.ok) {
    lines.push(`\n环境就绪（耗时 ${report.elapsedMs}ms），可以直接开始制作视频。`);
  } else {
    lines.push(`\n发现 ${report.missing.length} 项缺失（${report.missing.join('、')}），请按上方建议安装后重试。`);
  }
  return lines.join('\n');
}

function parseCliArgs(argv) {
  const opts = {json: false, chromePath: null, help: false};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--chrome') opts.chromePath = argv[++i] || null;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log('用法：node library/tools/env-check.mjs [--json] [--chrome <path>]');
      process.exit(0);
    }
    const report = checkEnvironment({chromePath: opts.chromePath});
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatReport(report));
    }
    process.exit(report.ok ? 0 : 1);
  } catch (err) {
    console.error(`✗ [env-check] ${err.message || err}`);
    process.exit(1);
  }
}
