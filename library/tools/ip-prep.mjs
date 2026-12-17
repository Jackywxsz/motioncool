#!/usr/bin/env node
/**
 * MotionCool 自定义 IP 图片一键预处理工具（library/tools/ip-prep.mjs）
 *
 * 零外部 npm 依赖（Node 22+ 原生 zlib），把拖进来的头像/吉祥物图片整理成
 * 可直接放入 <项目>/ip/custom/stand.png 的标准透明角色图：
 *   1. 纯色底图自动边缘抠底（--remove-bg auto，支持中性灰/白/纯色背景；复杂照片背景会给出清晰提示）
 *   2. 透明区 RGB 归零（消除缩放黑/白/灰边）+ 边缘轻量去紫边
 *   3. 紧凑裁切并保留 4%–8% 透明边距（默认 6%）
 *   4. 等比缩放到 600–1024px 推荐高度区间（预乘 Alpha 采样，无毛边）
 *   5. 自动调用 ip-onboard-check.mjs 审计输出 PNG
 *
 * 用法：
 *   node library/tools/ip-prep.mjs <输入图片> <输出.png> [--padding 0.06] [--min-height 600] [--max-height 1024] [--remove-bg auto|off] [--tolerance 32] [--json]
 */
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {PNG_SIGNATURE, auditPngBuffer, decodePng} from './ip-onboard-check.mjs';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/** 纯 Node 8-bit RGBA PNG 编码器。 */
export function encodePngRgba(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, {level: 6});
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function colorDist(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/** 对纯色背景图执行边缘泛洪去底（仅在四角颜色一致时触发）。 */
function tryFloodRemoveSolidBg(width, height, rgba, tolerance = 32) {
  const sampleCoords = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];
  const samples = sampleCoords.map(([x, y]) => {
    const i = (y * width + x) * 4;
    return [rgba[i], rgba[i + 1], rgba[i + 2]];
  });
  const bgR = Math.round(samples.reduce((s, c) => s + c[0], 0) / samples.length);
  const bgG = Math.round(samples.reduce((s, c) => s + c[1], 0) / samples.length);
  const bgB = Math.round(samples.reduce((s, c) => s + c[2], 0) / samples.length);

  const cornerMaxSpread = Math.max(...samples.map(([r, g, b]) => colorDist(r, g, b, bgR, bgG, bgB)));
  if (cornerMaxSpread > Math.max(24, tolerance * 0.9)) {
    return {removed: false, reason: '图片无透明通道且四角非纯色背景，请先用抠图工具去底后再运行 ip-prep.mjs'};
  }

  const visited = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  let top = 0;

  const pushIfBg = (x, y) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    const o = idx * 4;
    if (rgba[o + 3] <= 2 || colorDist(rgba[o], rgba[o + 1], rgba[o + 2], bgR, bgG, bgB) <= tolerance) {
      visited[idx] = 1;
      stack[top++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    pushIfBg(x, 0);
    pushIfBg(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    pushIfBg(0, y);
    pushIfBg(width - 1, y);
  }

  let removedCount = 0;
  while (top > 0) {
    const idx = stack[--top];
    const o = idx * 4;
    rgba[o] = 0;
    rgba[o + 1] = 0;
    rgba[o + 2] = 0;
    rgba[o + 3] = 0;
    removedCount++;
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) pushIfBg(x - 1, y);
    if (x + 1 < width) pushIfBg(x + 1, y);
    if (y > 0) pushIfBg(x, y - 1);
    if (y + 1 < height) pushIfBg(x, y + 1);
  }

  // 紧邻背景的 1px 软过渡羽化（减轻锯齿）
  const softTol = tolerance * 1.45;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (visited[idx]) continue;
      if (visited[idx - 1] || visited[idx + 1] || visited[idx - width] || visited[idx + width]) {
        const o = idx * 4;
        const d = colorDist(rgba[o], rgba[o + 1], rgba[o + 2], bgR, bgG, bgB);
        if (d < softTol) {
          const factor = Math.max(0, Math.min(1, (d - tolerance * 0.5) / (softTol - tolerance * 0.5)));
          rgba[o + 3] = Math.round(rgba[o + 3] * factor);
        }
      }
    }
  }

  return {removed: removedCount > 0, removedCount, bgColor: [bgR, bgG, bgB]};
}

/** 预乘 Alpha 双线性缩放（避免半透明边界产生黑/白毛边）。 */
function resizeRgbaPremultiplied(srcW, srcH, src, dstW, dstH) {
  if (srcW === dstW && srcH === dstH) return new Uint8Array(src);
  const dst = new Uint8Array(dstW * dstH * 4);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const sy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(srcH - 1, y0 + 1));
    const fy = Math.max(0, Math.min(1, sy - y0));

    for (let x = 0; x < dstW; x++) {
      const sx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(srcW - 1, x0 + 1));
      const fx = Math.max(0, Math.min(1, sx - x0));

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      const a00 = src[i00 + 3] / 255;
      const a10 = src[i10 + 3] / 255;
      const a01 = src[i01 + 3] / 255;
      const a11 = src[i11 + 3] / 255;

      const a = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
      const o = (y * dstW + x) * 4;
      if (a <= 2 / 255) {
        dst[o] = 0;
        dst[o + 1] = 0;
        dst[o + 2] = 0;
        dst[o + 3] = 0;
      } else {
        const pr = src[i00] * a00 * w00 + src[i10] * a10 * w10 + src[i01] * a01 * w01 + src[i11] * a11 * w11;
        const pg = src[i00 + 1] * a00 * w00 + src[i10 + 1] * a10 * w10 + src[i01 + 1] * a01 * w01 + src[i11 + 1] * a11 * w11;
        const pb = src[i00 + 2] * a00 * w00 + src[i10 + 2] * a10 * w10 + src[i01 + 2] * a01 * w01 + src[i11 + 2] * a11 * w11;
        dst[o] = Math.max(0, Math.min(255, Math.round(pr / a)));
        dst[o + 1] = Math.max(0, Math.min(255, Math.round(pg / a)));
        dst[o + 2] = Math.max(0, Math.min(255, Math.round(pb / a)));
        dst[o + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
      }
    }
  }
  return dst;
}

/** 读取 PNG 或通过 ffmpeg 将 JPG/WebP 转为 PNG Buffer。 */
function loadImageAsPngBuffer(inputPath) {
  const raw = fs.readFileSync(inputPath);
  if (raw.length >= 8 && raw.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return raw;
  }
  const tmpPng = path.join(os.tmpdir(), `mc-ip-prep-${process.pid}-${Date.now()}.png`);
  try {
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', inputPath, '-frames:v', '1', tmpPng], {stdio: 'pipe'});
    return fs.readFileSync(tmpPng);
  } catch (err) {
    throw new Error(`无法解码非 PNG 图片（需要本机 ffmpeg 支持）：${err.message || err}`);
  } finally {
    if (fs.existsSync(tmpPng)) fs.rmSync(tmpPng, {force: true});
  }
}

/** 对单张 IP 图片执行去底/清零脏像素/紧凑裁切/高度归一化，返回标准 RGBA PNG Buffer 与报告。 */
export function prepIpBuffer(pngBuf, opts = {}) {
  const padding = Number.isFinite(opts.padding) ? Math.max(0.02, Math.min(0.15, opts.padding)) : 0.06;
  const minHeight = Number.isFinite(opts.minHeight) ? opts.minHeight : 600;
  const maxHeight = Number.isFinite(opts.maxHeight) ? opts.maxHeight : 1024;
  const removeBg = opts.removeBg ?? 'auto';
  const tolerance = Number.isFinite(opts.tolerance) ? opts.tolerance : 32;

  const decoded = decodePng(pngBuf);
  const {width, height} = decoded;
  const rgba = new Uint8Array(decoded.rgba);

  // 检查是否已有透明区
  let transparentCount = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] <= 2) transparentCount++;
  }
  const transparentRatio = transparentCount / (width * height);

  let bgRemoval = {triggered: false, removed: false};
  if (transparentRatio < 0.01 && removeBg !== 'off') {
    const res = tryFloodRemoveSolidBg(width, height, rgba, tolerance);
    bgRemoval = {triggered: true, ...res};
    if (!res.removed) {
      throw new Error(res.reason);
    }
  }

  // 透明区 RGB 归零 + 半透明边缘轻度去紫边
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const a = rgba[o + 3];
      if (a <= 2) {
        rgba[o] = 0;
        rgba[o + 1] = 0;
        rgba[o + 2] = 0;
        rgba[o + 3] = 0;
        continue;
      }
      if (a < 245) {
        const r = rgba[o];
        const g = rgba[o + 1];
        const b = rgba[o + 2];
        const magentaExcess = Math.min(r, b) - g;
        if (magentaExcess > 25 && r > 110 && b > 110) {
          const avg = Math.round((r + g + b) / 3);
          rgba[o] = Math.min(r, avg + 10);
          rgba[o + 2] = Math.min(b, avg + 10);
        }
      }
      if (a > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    throw new Error('处理后未检测到前景不透明像素（整图透明），请调低 --tolerance 或检查原图');
  }

  const fgW = maxX - minX + 1;
  const fgH = maxY - minY + 1;
  const padPx = Math.max(4, Math.round(Math.max(fgW, fgH) * padding));
  const cropW = fgW + padPx * 2;
  const cropH = fgH + padPx * 2;
  const cropped = new Uint8Array(cropW * cropH * 4);
  for (let y = 0; y < fgH; y++) {
    const srcStart = ((minY + y) * width + minX) * 4;
    const dstStart = ((y + padPx) * cropW + padPx) * 4;
    cropped.set(rgba.subarray(srcStart, srcStart + fgW * 4), dstStart);
  }

  let outW = cropW;
  let outH = cropH;
  if (cropH > maxHeight) {
    const s = maxHeight / cropH;
    outH = maxHeight;
    outW = Math.max(1, Math.round(cropW * s));
  } else if (cropH < minHeight && opts.upscale !== false) {
    const targetH = Math.min(maxHeight, Math.max(minHeight, Math.round(cropH * 2)));
    const s = targetH / cropH;
    outH = targetH;
    outW = Math.max(1, Math.round(cropW * s));
  }

  const finalRgba = resizeRgbaPremultiplied(cropW, cropH, cropped, outW, outH);
  // 最终再兜底清零完全透明像素 RGB
  for (let i = 0; i < finalRgba.length; i += 4) {
    if (finalRgba[i + 3] === 0) {
      finalRgba[i] = 0;
      finalRgba[i + 1] = 0;
      finalRgba[i + 2] = 0;
    }
  }

  const outPng = encodePngRgba(outW, outH, finalRgba);
  const audit = auditPngBuffer(outPng);
  return {
    buffer: outPng,
    inputSize: {width, height},
    outputSize: {width: outW, height: outH},
    bgRemoval,
    audit,
  };
}

export function prepIpFile(inputPath, outputPath, opts = {}) {
  const absIn = path.resolve(inputPath);
  const absOut = path.resolve(outputPath);
  if (!fs.existsSync(absIn)) throw new Error(`找不到输入图片：${absIn}`);
  const pngBuf = loadImageAsPngBuffer(absIn);
  const res = prepIpBuffer(pngBuf, opts);
  fs.mkdirSync(path.dirname(absOut), {recursive: true});
  fs.writeFileSync(absOut, res.buffer);
  return {
    ok: res.audit.passed && res.audit.warnings.length === 0,
    inputPath: absIn,
    outputPath: absOut,
    inputSize: res.inputSize,
    outputSize: res.outputSize,
    bgRemoval: res.bgRemoval,
    audit: res.audit,
  };
}

function parseCliArgs(argv) {
  const opts = {
    input: null,
    output: null,
    padding: 0.06,
    minHeight: 600,
    maxHeight: 1024,
    removeBg: 'auto',
    tolerance: 32,
    json: false,
    help: false,
  };
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`参数 ${a} 缺少值`);
      return argv[++i];
    };
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--in') opts.input = next();
    else if (a === '--out' || a === '-o') opts.output = next();
    else if (a === '--padding') opts.padding = Number(next());
    else if (a === '--min-height') opts.minHeight = Number(next());
    else if (a === '--max-height') opts.maxHeight = Number(next());
    else if (a === '--remove-bg') opts.removeBg = next().toLowerCase();
    else if (a === '--tolerance') opts.tolerance = Number(next());
    else if (a.startsWith('-')) throw new Error(`未知参数：${a}`);
    else pos.push(a);
  }
  if (!opts.input && pos[0]) opts.input = pos[0];
  if (!opts.output && pos[1]) opts.output = pos[1];
  return opts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help || !opts.input || !opts.output) {
      console.log('用法：node library/tools/ip-prep.mjs <输入图片> <输出.png> [--padding 0.06] [--min-height 600] [--max-height 1024] [--remove-bg auto|off] [--tolerance 32] [--json]');
      process.exit(opts.help ? 0 : 1);
    }
    const res = prepIpFile(opts.input, opts.output, opts);
    if (opts.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`✓ [ip-prep] 已生成 ${res.outputPath}`);
      console.log(`  尺寸：${res.inputSize.width}×${res.inputSize.height} → ${res.outputSize.width}×${res.outputSize.height}`);
      console.log(`  质检：透明区脏 RGB ${res.audit.metrics.dirtyRgbPct}% · 紫边 ${res.audit.metrics.magentaFringePct}% · 前景占比 ${Math.round(res.audit.metrics.fgHeightRatio * 100)}%`);
      if (res.audit.errors.length || res.audit.warnings.length) {
        for (const e of res.audit.errors) console.error(`  ✗ ${e}`);
        for (const w of res.audit.warnings) console.warn(`  ! ${w}`);
      }
    }
    process.exit(res.ok ? 0 : 1);
  } catch (err) {
    console.error(`✗ [ip-prep] ${err.message || err}`);
    process.exit(1);
  }
}
