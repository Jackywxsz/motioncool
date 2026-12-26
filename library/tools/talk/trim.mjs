// Require one exact, whole-word transcript match. Never shorten pauses inside it.
const units = s => String(s ?? '').normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

export function edgeTrim(words, text, duration) {
  const target = units(text);
  const tokens = words.filter(w => units(w.word));
  if (!target || !Number.isFinite(duration) || tokens.some((w, i) =>
    !Number.isFinite(w.start) || !Number.isFinite(w.end) || w.start < (tokens[i - 1]?.end ?? 0) ||
    w.end <= w.start || w.end > duration)) return null;
  const content = tokens.map(w => units(w.word)).join('');
  const offset = content.indexOf(target);
  if (offset < 0 || offset !== content.lastIndexOf(target)) return null;
  let cursor = 0;
  const boundaries = [0];
  for (const w of tokens) boundaries.push(cursor += units(w.word).length);
  const first = boundaries.indexOf(offset), last = boundaries.indexOf(offset + target.length) - 1;
  if (first < 0 || last < first) return null;
  const start = tokens[first].start, end = tokens[last].end;
  if ((first && start - tokens[first - 1].end < 0.24) ||
      (last + 1 < tokens.length && tokens[last + 1].start - end < 0.24)) return null;
  const from = Math.max(0, start - 0.16), to = Math.min(duration, end + 0.16);
  if (from < 0.05 && duration - to < 0.05) return null;
  return {from, to, words: tokens.slice(first, last + 1).map(w => ({
    ...w, start: w.start - from, end: w.end - from,
  }))};
}
