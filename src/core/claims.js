// Pure functions only: no Forge imports, no clock reads. Everything here is unit tested.
const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"' };

export function storageToText(html = '') {
  return html
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<ac:parameter[\s\S]*?<\/ac:parameter>/g, '')
    .replace(/<\/?(p|div|h[1-6]|li|ul|ol|table|tbody|thead|tr|td|th|br|hr|blockquote|pre|ac:[\w-]+)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n[ \n]*/g, '\n')
    .trim();
}

export function normalize(s = '') {
  return s.normalize('NFKC').toLowerCase()
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+%/g, '%').replace(/\s+/g, ' ').trim();
}

// Returns the first wording found with its surrounding quote, or null.
export function findWording(text, wordings) {
  for (const line of text.split('\n')) {
    const hay = normalize(line);
    for (const wording of wordings) {
      const needle = normalize(wording);
      if (!needle) continue;
      for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) {
        const before = hay.slice(0, i), after = hay.slice(i + needle.length);
        const okBefore = !/[\p{L}\p{N}]$/u.test(before) && !(/^\d/.test(needle) && /\d[.,]$/.test(before));
        const okAfter = !/^[\p{L}\p{N}]/u.test(after) && !(/\d$/.test(needle) && /^[.,]\d/.test(after));
        if (okBefore && okAfter) return { wording, quote: line.trim().slice(0, 240) };
      }
    }
  }
  return null;
}

// Finds the number written after a label. Conflicting values are never guessed.
export function readNumber(text, label) {
  const hay = normalize(text), key = normalize(label), found = new Set();
  if (!key) return { status: 'missing' };
  for (let i = hay.indexOf(key); i !== -1; i = hay.indexOf(key, i + key.length)) {
    const m = hay.slice(i + key.length, i + key.length + 60).match(/^[^\d-]*(-?\d[\d,]*(?:\.\d+)?)/);
    if (m) found.add(Number(m[1].replace(/,/g, '')));
  }
  if (found.size === 0) return { status: 'missing' };
  if (found.size > 1) return { status: 'ambiguous', values: [...found] };
  return { status: 'ok', value: [...found][0] };
}

// proof: { type, ... }   source: what was fetched, or { error }
export function evaluateProof(proof, source, now) {
  if (proof.expiresOn && now.slice(0, 10) > proof.expiresOn) return { verdict: 'FALSE', reason: `Proof expired on ${proof.expiresOn}` };
  if (!source || source.error) return { verdict: 'UNKNOWN', reason: source?.error || 'Proof could not be read' };
  if (proof.type === 'page_number') {
    const r = readNumber(source.text, proof.label);
    if (r.status === 'missing') return { verdict: 'UNKNOWN', reason: `"${proof.label}" was not found on the proof page` };
    if (r.status === 'ambiguous') return { verdict: 'UNKNOWN', reason: `"${proof.label}" has conflicting values: ${r.values.join(', ')}` };
    const ok = proof.operator === '>=' ? r.value >= proof.target : r.value <= proof.target;
    return { verdict: ok ? 'TRUE' : 'FALSE', observed: r.value, reason: `${proof.label} is ${r.value}; the claim needs ${proof.operator} ${proof.target}` };
  }
  if (proof.type === 'page_text') {
    const hit = findWording(source.text, [proof.text]);
    return hit ? { verdict: 'TRUE', reason: `Proof page still says "${proof.text}"` } : { verdict: 'FALSE', reason: `Proof page no longer says "${proof.text}"` };
  }
  if (proof.type === 'issue_status') {
    const ok = proof.allowed.some((s) => normalize(s) === normalize(source.status));
    return { verdict: ok ? 'TRUE' : 'FALSE', observed: source.status, reason: `${proof.issueKey} is "${source.status}"` };
  }
  return { verdict: 'UNKNOWN', reason: 'Unsupported proof type' };
}

// A finished Jira task never proves a fix on its own.
export function placeState(place, { wordingFound, taskDone }) {
  if (place.kind === 'external') return place.fixProof ? 'FIXED_CONFIRMED' : 'OPEN';
  if (wordingFound === null) return 'UNKNOWN';
  if (!wordingFound) return 'FIXED_VERIFIED';
  return taskDone ? 'DONE_BUT_STILL_THERE' : 'OPEN';
}

export function progress(places) {
  const live = places.filter((p) => p.state !== 'EXCLUDED');
  const fixed = live.filter((p) => p.state.startsWith('FIXED')).length;
  return { fixed, total: live.length, complete: live.length > 0 && fixed === live.length };
}
