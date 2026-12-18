// Word-level, bounded Myers diff. Comparison stays on this device.
const segmenter = new Intl.Segmenter('zh-Hant', { granularity: 'word' });
const tokens = text => [...segmenter.segment(text)].map(part => part.segment);
const meaningful = text => /[\p{L}]/u.test(text);
const clean = text => text.replace(/^[\s，。！？、；：「」『』“”"'(),;!?]+|[\s，。！？、；：「」『』“”"'(),;!?]+$/gu, '');

export function transcriptCorrections(before, after) {
  if (!before.trim() || before === after) return { candidates: [], limited: false };
  const a = tokens(before), b = tokens(after);
  let prefix = 0, suffix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  while (suffix < a.length - prefix && suffix < b.length - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
  const left = a.slice(prefix, a.length - suffix), right = b.slice(prefix, b.length - suffix);
  const trace = [], v = new Map([[1, 0]]);
  let distance = -1, budget = 0;
  outer: for (let d = 0; d <= Math.min(left.length + right.length, 240); d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? v.get(k + 1) ?? 0 : (v.get(k - 1) ?? 0) + 1;
      let y = x - k;
      while (x < left.length && y < right.length && left[x] === right[y]) { x++; y++; if (++budget > 2000000) break outer; }
      v.set(k, x);
      if (x >= left.length && y >= right.length) { distance = d; break outer; }
    }
  }
  if (distance < 0) return { candidates: [], limited: true };
  let x = left.length, y = right.length;
  const edits = [];
  for (let d = distance; d >= 0; d--) {
    const previous = trace[d], k = x - y;
    const previousK = k === -d || (k !== d && (previous.get(k - 1) ?? -1) < (previous.get(k + 1) ?? -1)) ? k + 1 : k - 1;
    const previousX = previous.get(previousK) ?? 0, previousY = previousX - previousK;
    while (x > previousX && y > previousY) { edits.push(['equal', left[--x]]); y--; }
    if (!d) break;
    if (x === previousX) edits.push(['add', right[--y]]);
    else edits.push(['remove', left[--x]]);
  }
  edits.reverse();
  const candidates = [], seen = new Map();
  let removed = '', added = '', cursor = a.slice(0, prefix).join('').length, start = cursor;
  function flush() {
    const heard = clean(removed), correct = clean(added);
    if (heard && correct && heard !== correct && heard.length <= 80 && correct.length <= 120 &&
      meaningful(heard) && meaningful(correct) && !/[\r\n\[\]]/.test(heard + correct)) {
      const key = heard + '\0' + correct;
      if (seen.has(key)) seen.get(key).count++;
      else {
        const candidate = { heard, correct, count: 1, excerpt: before.slice(Math.max(0, start - 24), Math.min(before.length, start + removed.length + 24)) };
        seen.set(key, candidate); candidates.push(candidate);
      }
    }
    removed = added = '';
  }
  for (const [kind, value] of edits) {
    if (kind === 'equal') { flush(); cursor += value.length; start = cursor; }
    else if (kind === 'remove') { removed += value; cursor += value.length; }
    else added += value;
  }
  flush();
  return { candidates: candidates.slice(0, 50), limited: candidates.length > 50 };
}
