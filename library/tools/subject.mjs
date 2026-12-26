// node subject.mjs search PROJECT --id lens --local photo.png
// node subject.mjs search PROJECT --id lens --query "camera lens" [--offline]
// node subject.mjs cutout|frame PROJECT --id lens [--style paper-blue-sketch]
// node subject.mjs credits PROJECT
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {parseArgs} from 'node:util';
import {isMain, readJson, run, writeJson} from './talk/common.mjs';
import {digest, vision} from './vision/index.mjs';
import {probeImageHeaderSize} from './media-prep.mjs';

const limit = 16 * 1024 ** 2;
const validId = /^[a-zA-Z0-9_-]{1,64}$/;
const clean = s => String(s ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
function trusted(url, host, prefix) {
  try {
    const u = new URL(url);
    return u.origin === 'https://' + host && !u.username && !u.password && u.pathname.startsWith(prefix);
  } catch { return false; }
}

export function commonsAsset(page) {
  const info = page.imageinfo?.[0];
  const get = k => clean(info?.extmetadata?.[k]?.value);
  const license = get('LicenseShortName');
  const author = get('Artist');
  const link = get('LicenseUrl').replace(/^http:/, 'https:')
    .replace(/\/deed\.[a-z-]+$/i, '/').replace(/(\d\.\d)$/, '$1/');
  const version = /^CC BY (1\.0|2\.0|2\.5|3\.0|4\.0)$/i.exec(license)?.[1];
  const pd = /^public domain$/i.test(license);
  const cc0 = /^CC0(?: 1\.0)?$/i.test(license);
  const expected = version ? 'licenses/by/' + version : cc0 ? 'publicdomain/zero/1.0' : 'publicdomain/mark/1.0';
  const licenseUrl = 'https://creativecommons.org/' + expected + '/';
  const reject = reason => ({title: clean(page.title), review: reason});
  if (!version && !pd && !cc0) return reject('license');
  const code = get('License').toLowerCase();
  const compatible = version ? code === 'cc-by-' + version : cc0 ? code === 'cc-zero' || code === 'cc0' : /^pd($|-)/.test(code);
  if (((link || !pd) && link !== licenseUrl) || (code && !compatible) || get('Restrictions') ||
      /share.?alike|non.?commercial|no.?deriv|\b(sa|nc|nd)\b|gfdl|fair use/i.test(get('UsageTerms')) ||
      (version && /^false$/i.test(get('Copyrighted'))) || (!version && /^true$/i.test(get('Copyrighted'))))
    return reject('conflict');
  if (!author || /^(unknown|anonymous|未知)$/i.test(author) || !clean(page.title) ||
      !trusted(info.descriptionurl, 'commons.wikimedia.org', '/wiki/File:') ||
      !trusted(info.url, 'upload.wikimedia.org', '/wikipedia/commons/')) return reject('provenance');
  if (!['image/jpeg', 'image/png'].includes(info.mime) || !(info.size > 0 && info.size <= limit) ||
      !(info.width > 0 && info.height > 0 && info.width * info.height <= 24000000)) return reject('size/type');
  return {title: clean(page.title), author, license, licenseUrl: link || null,
    sourcePage: info.descriptionurl, originalUrl: info.url, size: info.size};
}

async function bytes(url, max, fetcher, decode = data => data) {
  for (let attempt = 0; ; attempt++) {
    try {
      return decode(await download(url, max, fetcher));
    } catch (err) {
      if (attempt >= 2 || !err.retryable) throw err;
      await new Promise(resolve => setTimeout(resolve, err.delay ?? 500 * 2 ** attempt));
    }
  }
}

async function download(url, max, fetcher) {
  const res = await Promise.resolve().then(() => fetcher(url, {signal: AbortSignal.timeout(15000), redirect: 'error',
    headers: {'User-Agent': 'MotionCool/3.0 (https://motioncool.dev/; support@motioncool.dev)'}}))
    .catch(err => { throw Object.assign(Error(err.cause?.code || err.message), {retryable: true}); });
  if (!res.ok || Number(res.headers.get('content-length')) > max) {
    await res.body?.cancel();
    const retry = res.headers.get('retry-after');
    const delay = retry == null ? undefined : Number(retry) * 1000;
    throw Object.assign(Error(res.ok ? 'file too large' : 'HTTP ' + res.status), {
      retryable: [408, 429, 500, 502, 503, 504].includes(res.status) && (delay == null || delay <= 5000), delay,
    });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > max) throw Error('file too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function searchCommons(query, fetcher = fetch) {
  if (typeof query !== 'string' || !/^[\p{L}0-9][\p{L}0-9 -]{0,47}$/u.test(query) ||
      !/\p{L}/u.test(query) || /\d{7}/.test(query.replace(/[ -]/g, '')) ||
      /地址|电话|手机号码|邮箱|账号|账户|证件|身份证|密钥|密码|客户|私密|隐私|secret|password|token|private|api[ -]?key|account|email/i.test(query))
    throw Error('仅可提交公开通用词或型号，禁止路径、账号和敏感信息');
  const params = new URLSearchParams({action: 'query', format: 'json', generator: 'search',
    gsrsearch: query, gsrnamespace: '6', gsrlimit: '12', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata'});
  const result = await bytes('https://commons.wikimedia.org/w/api.php?' + params, 2 ** 20, fetcher, data => {
    const response = JSON.parse(data);
    // MediaWiki can return transient search failures with HTTP 200.
    if (response.error) {
      const {code} = response.error;
      throw Object.assign(Error('Commons API ' + code), {
        retryable: ['cirrussearch-too-busy-error', 'maxlag', 'readonly'].includes(code),
      });
    }
    return response;
  });
  if (!result.query?.pages && !Object.hasOwn(result, 'batchcomplete')) throw Error('Invalid Commons response');
  return Object.values(result.query?.pages ?? {}).sort((a, b) => a.index - b.index).map(commonsAsset);
}

function normalize(data, dir) {
  // Restrict the decoder to single raster images, including for untrusted downloads.
  const png = data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  const jpg = data[0] === 255 && data[1] === 216 && data[2] === 255;
  if (!png && !jpg) throw Error('需要 PNG 或 JPEG');
  const input = path.join(dir, 'input.' + (png ? 'png' : 'jpg'));
  fs.writeFileSync(input, data);
  const args = ['-v', 'error', '-f', 'image2', '-pattern_type', 'none', '-i', input];
  const info = probeImageHeaderSize(input);
  if (!info || info.width * info.height > 24000000) throw Error('无效尺寸或超过 2400 万像素');
  const output = path.join(dir, 'source.png');
  run('ffmpeg', [...args, '-frames:v', '1', '-map_metadata', '-1', output], {timeout: 20000});
  return output;
}

function credits(project) {
  const folder = path.join(project, 'subjects');
  const entries = fs.readdirSync(folder, {withFileTypes: true}).filter(d => d.isDirectory() && validId.test(d.name))
    .map(d => path.join(folder, d.name, 'manifest.json')).filter(p => fs.existsSync(p)).sort().map(readJson);
  const file = path.join(project, 'CREDITS.md');
  const start = '<!-- MotionCool subjects -->', end = '<!-- /MotionCool subjects -->';
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const escape = s => clean(s).replace(/[\\\[\]()*_<>]/g, '\\$&');
  const rows = entries.map(m => '- ' + [m.id, m.title, m.author, m.license, m.licenseUrl, m.sourcePage,
    m.cutout, m.frame?.style].filter(Boolean).map(escape).join(' · '));
  const block = [start, '## 主物来源与处理', ...rows, end].join('\n');
  const i = old.indexOf(start), j = old.indexOf(end, i);
  fs.writeFileSync(file, i >= 0 && j > i ? old.slice(0, i) + block + old.slice(j + end.length) : old + '\n' + block + '\n');
  return entries;
}

export async function subject(command, project, {id, local, query, offline, style, author, license} = {}, fetcher = fetch) {
  const root = path.join(project, 'subjects');
  fs.mkdirSync(root, {recursive: true});
  if (fs.lstatSync(root).isSymbolicLink()) throw Error('无效主物根目录');
  if (command === 'credits') return credits(project);
  if (!id || !validId.test(id)) throw Error('需要安全的 --id');
  const dir = path.join(root, id);
  fs.mkdirSync(dir, {recursive: true});
  if (fs.lstatSync(dir).isSymbolicLink()) throw Error('无效主物目录');
  const manifest = path.join(dir, 'manifest.json');
  const source = path.join(dir, 'source.png');
  let m = fs.existsSync(manifest) ? readJson(manifest) : null;
  if (command === 'search') {
    let meta, data;
    if (local) {
      if (fs.statSync(local).size > limit) throw Error('文件超过 16 MiB');
      data = fs.readFileSync(local);
      meta = {title: path.basename(local), author: author || '用户提供', license: license || '本地素材，授权待确认'};
    } else {
      if (!query && !offline) throw Error('需要 --local 或公开通用词 --query');
      const cached = m && (!query || m.query === query) && fs.existsSync(source) && digest(fs.readFileSync(source)) === m.sourceHash;
      const record = result => {
        writeJson(path.join(dir, 'search.json'), result);
        return result;
      };
      if (cached) {
        credits(project);
        return record({...m, cached: true, via: 'cache'});
      }
      const fallback = (status, extra) => record({status, ...extra, fallback: '请用 --local 指定授权图片或自绘 PNG'});
      if (offline) return fallback('offline');
      try {
        const candidates = await searchCommons(query, fetcher);
        writeJson(path.join(dir, 'candidates.json'), candidates);
        meta = candidates.find(c => !c.review);
        if (!meta) return fallback(candidates.length ? 'review' : 'empty', {candidates});
        data = await bytes(meta.originalUrl, limit, fetcher);
        if (data.length !== meta.size) throw Error('size mismatch');
      } catch (err) {
        return fallback('unavailable', {reason: err.message});
      }
    }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'subject-'));
    try {
      fs.copyFileSync(normalize(data, tmp), source);
    } finally { fs.rmSync(tmp, {recursive: true, force: true}); }
    m = {...meta, id, via: local ? 'local' : 'commons', ...probeImageHeaderSize(source), query: local ? undefined : query, acquired: new Date().toISOString(),
      sha256: digest(data), sourceHash: digest(fs.readFileSync(source)), file: 'source.png'};
  } else {
    if (!m || digest(fs.readFileSync(source)) !== m.sourceHash) throw Error('请先 search 导入原图');
    if (command === 'cutout') {
      const pix = run('ffprobe', ['-v', 'error', '-show_entries', 'stream=pix_fmt', '-of', 'csv=p=0', source]).trim();
      const alpha = /^(rgba|ya|gbrap)/.test(pix);
      const result = alpha ? null : vision('cutout', source);
      if (result) fs.copyFileSync(result, path.join(dir, 'cutout.png'));
      m.file = result ? 'cutout.png' : 'source.png';
      m.cutout = result ? 'Vision' : alpha ? '保留 alpha' : '原图入框';
      delete m.frame;
    } else if (command === 'frame') {
      m.frame = {style: style || 'neutral', src: 'subjects/' + id + '/' + m.file};
    } else throw Error('支持 search、cutout、frame、credits');
  }
  writeJson(manifest, m);
  if (command === 'search') writeJson(path.join(dir, 'search.json'), m);
  credits(project);
  return m;
}

if (isMain(import.meta.url)) {
  const str = {type: 'string'};
  const {positionals: [cmd, project], values} = parseArgs({allowPositionals: true, options: {
    id: str, local: str, query: str, author: str, license: str, style: str, offline: {type: 'boolean'}}});
  if (!project) throw Error('用法 subject.mjs search|cutout|frame|credits PROJECT [--id ID]');
  const result = await subject(cmd, path.resolve(project), values);
  console.log(JSON.stringify(result, null, 2));
  if (result.status) process.exitCode = 1;
}
