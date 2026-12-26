// node tools/talk/ingest.mjs <口播.mp4> <逐字稿.txt> <项目目录> [--asr-json whisper.json] [--trim auto|off]
import {edgeTrim} from './trim.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {ROOT, cli, probe, readJson, run, writeJson} from './common.mjs';

cli(() => {
  const {values, positionals} = parseArgs({allowPositionals: true, options: {trim: {type: 'string'}, 'asr-json': {type: 'string'}}});
  if (positionals.length !== 3) throw new Error('用法：ingest.mjs <口播.mp4> <逐字稿.txt> <项目目录> [--asr-json whisper.json] [--trim auto|off]');
  if (!['off', 'auto'].includes(values.trim ?? 'off')) throw Error('--trim auto|off');
  const [video, text, project] = positionals.map((p) => path.resolve(p));
  const transcript = fs.readFileSync(text, 'utf8');
  if (!/[\p{L}\p{N}_]/u.test(transcript)) throw new Error('逐字稿为空');
  const raw = probe(video);
  const v = raw.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = raw.streams.filter((s) => s.codec_type === 'audio');
  if (!v || !audio.length) throw new Error('口播文件必须同时有视频和音轨');
  const [n, d] = (v.avg_frame_rate || v.r_frame_rate).split('/').map(Number);
  const input = path.join(project, 'input'), asrDir = path.join(project, 'asr');
  fs.mkdirSync(input, {recursive: true});
  fs.mkdirSync(asrDir, {recursive: true});
  fs.writeFileSync(path.join(input, 'transcript.txt'), transcript);
  const wav = path.join(asrDir, 'a.wav');
  const extract = file => run('ffmpeg', ['-y', '-v', 'error', '-i', file, '-map', '0:a:0', '-vn', '-af', 'aresample=async=1:first_pts=0', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav]);
  extract(video);
  const asrPath = path.join(asrDir, 'a.json');
  if (values['asr-json']) {
    const sourceJson = path.resolve(values['asr-json']);
    if (sourceJson !== asrPath) fs.copyFileSync(sourceJson, asrPath);
  } else {
    // 强制离线；缓存模型缺失时直接失败，不能回退下载。
    fs.rmSync(asrPath, {force: true});
    run('mlx_whisper', [wav, '--model', 'mlx-community/whisper-large-v3-turbo', '--language', 'zh', '--word-timestamps', 'True', '--output-format', 'json', '--output-dir', asrDir, '--initial-prompt', '以下是普通话的句子，使用简体中文。'], {
      env: {...process.env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1'},
    });
  }
  const asr = readJson(asrPath);
  const words = (asr.segments || []).flatMap((s) => s.words || []);
  if (!words.length || !words.some((w) => /[\p{L}\p{N}_]/u.test(w.word || '')) || words.some((w) => !Number.isFinite(w.start) || !Number.isFinite(w.end) || w.start < 0 || w.end < w.start)) {
    throw new Error('ASR 缺少有效逐词时间戳；请开启 --word_timestamps True');
  }
  let active = video, media = raw, trimmed;
  if (values.trim === 'auto') {
    const range = edgeTrim(words, transcript, Number(raw.format.duration));
    if (range) {
      const {from, to, words: kept} = range;
      // Rebase the video and narration together. Never replace the supplied file.
      const dir = fs.mkdtempSync(path.join(input, 'trim-'));
      active = path.join(dir, 'clip.mp4');
      run('ffmpeg', ['-v', 'error', '-i', video, '-ss', String(from), '-t', String(to - from),
        '-map', '0:V:0', '-map', '0:a:0', '-c:v', 'libx264', '-crf', '16', '-c:a', 'aac', '-b:a', '192k', active]);
      media = probe(active);
      extract(active);
      writeJson(asrPath, {text: transcript, segments: [{start: kept[0].start, end: kept.at(-1).end,
        text: transcript, words: kept}]});
      trimmed = {original: path.relative(project, video), from, to};
    } else console.warn('[trim] 无可靠独立边界，保留原片');
  }
  const source = path.relative(project, active);
  writeJson(path.join(input, 'probe.json'), {...media, source, width: v.width, height: v.height, fps: n / d, duration: Number(media.format.duration),
    audioTracks: media.streams.filter(s => s.codec_type === 'audio')});
  writeJson(path.join(input, 'source.json'), {video: source, trimmed, transcript: 'input/transcript.txt'});
  console.log(run('python3', [path.join(ROOT, 'tools/talk/align_words.py'), '--asr', asrPath, '--text', path.join(input, 'transcript.txt'), '--words', path.join(asrDir, 'words.json'), '--captions', path.join(asrDir, 'captions.json')]).trim());
  console.log(`[ingest] 已写入 ${project}/input 与 asr（逐字稿为准；请人工复核对齐）`);
});
