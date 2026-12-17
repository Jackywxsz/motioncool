// Compare timed cues against the approved transcript before rendering.
import fs from 'node:fs';
import {isMain} from './talk/common.mjs';

function normalize(text) {
  // Keep case, signs, percentages, product punctuation and decimal separators.
  const ignored = [];
  const content = text.normalize('NFC').replace(/\s+|[。！？、；“”‘’「」『』…]|(?<![\dA-Za-z])(?:\.(?!\d)|[,，!?;])|[.,，!?;](?![\dA-Za-z])/gu,
    (token, offset) => {
      if (!token.trim() && /[a-z0-9]/i.test(text[offset - 1] ?? '') && /[a-z0-9]/i.test(text[offset + token.length] ?? '')) return ' ';
      if (token.trim()) ignored.push({offset, token});
      return '';
    });
  return {content, ignored};
}

export function auditCaptions(script, data, fps = data?.fps ?? 30) {
  const cues = Array.isArray(data) ? data : data?.captions ?? data?.segments ?? data?.cues;
  if (!Array.isArray(cues) || !cues.length || !(Number.isFinite(fps) && fps > 0)) throw new Error('缺少字幕或帧率无效');
  let end = 0;
  const texts = cues.map((cue, i) => {
    const s = cue.start ?? cue.show ?? cue.s;
    const e = cue.end ?? cue.hide ?? cue.e;
    if (![s, e].every(Number.isFinite) || s < end || Math.ceil(s * fps - 1e-8) >= Math.ceil(e * fps - 1e-8)) {
      throw new Error('第 ' + (i + 1) + ' 条时间重叠、无效或没有可见帧');
    }
    if (typeof cue.text !== 'string' || !cue.text.trim()) throw new Error('第 ' + (i + 1) + ' 条为空');
    end = e;
    return cue.text;
  });
  const expected = normalize(script);
  const actual = normalize(texts.join(''));
  if (!expected.content) throw new Error('定稿为空');
  let offset = 0;
  while (offset < expected.content.length && expected.content[offset] === actual.content[offset]) offset++;
  const passed = expected.content === actual.content;
  return {
    passed, cues: cues.length, fps,
    first: cues[0].start ?? cues[0].show ?? cues[0].s, end,
    ignoredPunctuation: {script: expected.ignored, captions: actual.ignored},
    mismatch: passed ? null : {offset, expected: expected.content.slice(offset, offset + 12), actual: actual.content.slice(offset, offset + 12)},
  };
}

if (isMain(import.meta.url)) {
  const [script, captions, fps] = process.argv.slice(2);
  if (!script || !captions) throw new Error('用法 node caption-audit.mjs approved.txt captions.json [fps]');
  const result = auditCaptions(fs.readFileSync(script, 'utf8'), JSON.parse(fs.readFileSync(captions, 'utf8')), fps === undefined ? undefined : Number(fps));
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
}
