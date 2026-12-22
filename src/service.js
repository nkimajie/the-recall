// recheckClaim, findPlaces, startRecall, recheckPlace, closeRecall and the rest of the recall flow.
// Dependencies are injected so the whole flow can be unit tested without Forge.
import * as core from './core/claims.js';
import * as realStore from './store.js';
import * as realAtl from './atlassian.js';

export const CLAIM_LABEL = {
  TRUE: 'Still true',
  FALSE: 'No longer true',
  UNKNOWN: "Can't verify",
  RECALLING: 'Being recalled',
  RETIRED: 'Retired',
};

export const PLACE_LABEL = {
  OPEN: 'Needs fixing',
  DONE_BUT_STILL_THERE: 'Task closed, claim still there',
  FIXED_VERIFIED: 'Fixed, checked by The Recall',
  FIXED_CONFIRMED: 'Fixed, confirmed by a person',
  UNKNOWN: "Can't verify",
  EXCLUDED: 'Not a real use',
};

export class UserError extends Error {
  constructor(message) {
    super(message);
    this.userError = true;
  }
}

const fail = (message) => { throw new UserError(message); };
export const wordingsOf = (claim) => [claim.text, ...(claim.variants || [])].filter(Boolean);
export const isFixed = (p) => p.state === 'FIXED_VERIFIED' || p.state === 'FIXED_CONFIRMED';
const SEVERITY = { FALSE: 0, RECALLING: 1, RETIRED: 2, UNKNOWN: 3, TRUE: 4 };
export const bySeverity = (a, b) => (SEVERITY[a.state] ?? 9) - (SEVERITY[b.state] ?? 9) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true });

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// Accepts a page ID or a Confluence link and returns the page ID, or null.
export function parsePageRef(input) {
  const s = String(input || '').trim();
  if (/^\d{1,20}$/.test(s)) return s;
  const m = s.match(/\/pages\/(?:edit-v2\/|edit\/)?(\d{1,20})(?:[/?#]|$)/) || s.match(/[?&]pageId=(\d{1,20})/);
  return m ? m[1] : null;
}

export function adfDoc(blocks) {
  const text = (t, marks) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
  const content = blocks.map((b) => {
    if (b.list) return { type: 'bulletList', content: b.list.map((item) => ({ type: 'listItem', content: [{ type: 'paragraph', content: item.map((part) => (typeof part === 'string' ? text(part) : text(part.text, part.href ? [{ type: 'link', attrs: { href: part.href } }] : part.strong ? [{ type: 'strong' }] : undefined))) }] })) };
    return { type: 'paragraph', content: b.map((part) => (typeof part === 'string' ? text(part) : text(part.text, part.href ? [{ type: 'link', attrs: { href: part.href } }] : part.strong ? [{ type: 'strong' }] : undefined))) };
  });
  return { type: 'doc', version: 1, content };
}

export function createService({ store = realStore, atl = realAtl, now = () => new Date().toISOString() } = {}) {
  // ---------- Proof ----------

  async function readProofSource(proof, as) {
    if (proof.type === 'issue_status') {
      const r = await atl.getIssue(proof.issueKey, as);
      return r.ok ? { status: r.issue.status } : { error: `The proof issue ${proof.issueKey} can't be read: ${r.error}` };
    }
    const r = await atl.getPage(proof.pageId, as);
    if (!r.ok) return { error: `The proof page can't be read: ${r.error}` };
    if (r.page.status !== 'current' && r.page.status !== 'archived') return { error: 'The proof page was removed' };
    return { text: core.storageToText(r.page.storage), title: r.page.title, url: r.page.url };
  }

  function validateProof(input) {
    const p = input && typeof input === 'object' ? input : fail('Add the proof that makes this claim true.');
    const expiresOn = p.expiresOn ? String(p.expiresOn) : null;
    if (expiresOn && !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) fail('Use a date like 2027-06-30 for the expiry date.');
    if (p.type === 'page_number') {
      const pageId = parsePageRef(p.pageId) || fail('Paste a link to the Confluence page that holds the number.');
      const label = String(p.label || '').trim();
      if (label.length < 2 || label.length > 100) fail('Enter the label that comes before the number, for example "Monthly uptime".');
      if (p.operator !== '>=' && p.operator !== '<=') fail('Choose "at least" or "at most".');
      const target = Number(p.target);
      if (!Number.isFinite(target)) fail('Enter the target number, for example 99.9.');
      return { type: 'page_number', pageId, label, operator: p.operator, target, expiresOn };
    }
    if (p.type === 'page_text') {
      const pageId = parsePageRef(p.pageId) || fail('Paste a link to the Confluence page that must contain the text.');
      const text = String(p.text || '').trim();
      if (text.length < 3 || text.length > 200) fail('Enter the exact text the proof page must contain.');
      return { type: 'page_text', pageId, text, expiresOn };
    }
    if (p.type === 'issue_status') {
      const issueKey = String(p.issueKey || '').trim().toUpperCase();
      if (!atl.isIssueKey(issueKey)) fail('Enter a Jira issue key, for example SEC-12.');
      const allowed = (Array.isArray(p.allowed) ? p.allowed : String(p.allowed || '').split(','))
        .map((s) => String(s).trim()).filter(Boolean).slice(0, 5);
      if (!allowed.length || allowed.some((s) => s.length > 60)) fail('Enter the status the issue must have, for example Done.');
      return { type: 'issue_status', issueKey, allowed, expiresOn };
    }
    return fail('Choose a proof type.');
  }

  async function testProof(input, as = 'user') {
    const proof = validateProof(input);
    const source = await readProofSource(proof, as);
    const result = core.evaluateProof(proof, source, now());
    return { proof, ...result, proofTitle: source.title || null, proofUrl: source.url || null };
  }

  async function recheckClaim(claimId, { as = 'app', actorId = null } = {}) {
    const claim = await store.getClaim(claimId);
    if (!claim) return null;
    const source = await readProofSource(claim.proof, as);
    const result = core.evaluateProof(claim.proof, source, now());
    const before = claim.state;
    const verdictBefore = claim.verdict;
    claim.verdict = result.verdict;
    claim.reason = result.reason;
    claim.observed = result.observed ?? null;
    claim.checkedAt = now();
    if (source.url) claim.proofUrl = source.url;
    if (source.title) claim.proofTitle = source.title;
    if (claim.state === 'RECALLING') {
      if (result.verdict !== 'TRUE') claim.keepRecalling = false;
    } else if (claim.state !== 'RETIRED') {
      claim.state = result.verdict;
    }
    await store.saveClaim(claim);
    if (claim.state !== before) {
      await store.addEvent(claim.id, 'state', actorId, `Changed to "${CLAIM_LABEL[claim.state]}": ${result.reason}`, now());
    } else if (claim.state === 'RECALLING' && result.verdict === 'TRUE' && verdictBefore !== 'TRUE') {
      await store.addEvent(claim.id, 'proof', actorId, `The proof supports the claim again: ${result.reason}. A person needs to decide what happens to the recall.`, now());
    }
    return claim;
  }

  // ---------- Claims ----------

  async function createClaim(input, actorId) {
    const text = String(input?.text || '').trim();
    if (text.length < 5) fail('The claim must be at least 5 characters, or it would match too much.');
    if (text.length > 200) fail('Keep the claim under 200 characters.');
    const variants = [...new Set((Array.isArray(input?.variants) ? input.variants : String(input?.variants || '').split('\n'))
      .map((v) => String(v).trim()).filter(Boolean))].filter((v) => v.toLowerCase() !== text.toLowerCase());
    if (variants.length > 10) fail('Add at most 10 other phrasings.');
    if (variants.some((v) => v.length < 5 || v.length > 200)) fail('Each other phrasing must be 5 to 200 characters.');
    const ownerId = String(input?.ownerId || '').trim() || fail('Choose who owns this claim.');
    const proof = validateProof(input?.proof);
    const all = await store.listClaims();
    const lower = text.toLowerCase();
    if (all.some((c) => c.state !== 'RETIRED' && wordingsOf(c).some((w) => w.toLowerCase() === lower))) fail('That claim is already tracked.');
    const claim = await store.createClaim({
      text, variants, ownerId, proof, state: 'UNKNOWN', verdict: 'UNKNOWN', reason: 'Not checked yet', observed: null,
      replacement: null, recallId: null, checkedAt: null, createdBy: actorId, createdAt: now(), sample: Boolean(input?.sample),
    });
    if (proof.pageId) await store.indexProofPage(proof.pageId, claim.id);
    if (proof.issueKey) await store.indexProofIssue(proof.issueKey, claim.id);
    await store.addEvent(claim.id, 'created', actorId, 'Claim added', now());
    return recheckClaim(claim.id, { as: input?.checkAs || 'user', actorId });
  }

  async function deleteClaim(claimId, actorId) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    if (claim.state === 'RECALLING') fail('Finish or cancel the recall before deleting this claim.');
    if (claim.proof?.pageId) await store.unindexProofPage(claim.proof.pageId, claim.id);
    if (claim.proof?.issueKey) await store.unindexProofIssue(claim.proof.issueKey, claim.id);
    for (const p of await store.listPlaces(claim.id)) await store.deletePlace(claim.id, p.id);
    await store.deleteClaim(claim.id);
    return { deleted: claim.id, actorId };
  }

  // ---------- Places ----------

  async function recheckPlace(claim, place, { as = 'app', trashed = false, actorId = null } = {}) {
    if (place.state === 'EXCLUDED') return place;
    const before = place.state;
    if (place.kind === 'external') {
      place.state = core.placeState(place, {});
    } else {
      let wordingFound;
      const r = await atl.getPage(place.pageId, as);
      if (r.ok && (r.page.status === 'current' || r.page.status === 'archived')) {
        const hit = core.findWording(core.storageToText(r.page.storage), wordingsOf(claim));
        wordingFound = Boolean(hit);
        if (hit) place.quote = hit.quote;
        place.title = r.page.title;
        if (r.page.url) place.url = r.page.url;
        place.removed = false;
        place.note = null;
        if (!hit && !isFixed(place)) place.lastEditorId = r.page.lastEditorId;
      } else if ((r.ok && (r.page.status === 'trashed' || r.page.status === 'deleted')) || (trashed && !r.ok && r.status === 404)) {
        wordingFound = false;
        place.removed = true;
        place.note = 'Page removed';
      } else {
        wordingFound = null;
        place.note = r.ok ? `The page is ${r.page.status}` : r.error;
      }
      if (place.taskKey) {
        const t = await atl.getIssue(place.taskKey, 'app');
        if (t.ok) place.taskDone = t.issue.done;
      }
      place.state = core.placeState(place, { wordingFound, taskDone: Boolean(place.taskDone) });
    }
    place.checkedAt = now();
    if (isFixed(place) && !isFixed({ state: before })) {
      place.fixedAt = now();
      if (place.kind === 'page') place.fixedBy = place.lastEditorId || null;
    }
    if (!isFixed(place)) place.fixedAt = null;
    await store.savePlace(place);

    const recalling = claim.state === 'RECALLING';
    if (recalling && place.state !== before) {
      const name = place.title || 'A place';
      const message = place.state === 'OPEN' && isFixed({ state: before })
        ? `${name}: the claim is back, so it needs fixing again`
        : `${name}: ${PLACE_LABEL[place.state]}${place.note ? ` (${place.note})` : ''}`;
      await store.addEvent(claim.id, 'place', actorId, message, now());
    }
    if (recalling && place.state === 'DONE_BUT_STILL_THERE' && !place.warnedAt && place.taskKey) {
      place.warnedAt = now();
      await store.savePlace(place);
      await atl.addComment(place.taskKey, adfDoc([
        ['This task is closed, but the claim is still on the page. The Recall counts this place as fixed only when the old wording is gone.'],
        ['Old wording: ', { text: claim.text, strong: true }],
      ]));
    }
    return place;
  }

  async function recheckPlaceById(claimId, placeId, opts = {}) {
    const claim = await store.getClaim(claimId);
    const place = claim && await store.getPlace(claimId, placeId);
    if (!claim || !place || claim.state === 'RETIRED') return null;
    return recheckPlace(claim, place, opts);
  }

  async function recheckAll(claimId, { as = 'app', actorId = null } = {}) {
    const claim = await recheckClaim(claimId, { as, actorId });
    if (!claim) return null;
    const places = await store.listPlaces(claimId);
    for (const p of places) {
      try { await recheckPlace(claim, p, { as, actorId }); } catch (e) { console.error('place check failed', claimId, p.id, e?.message); }
    }
    return claim;
  }

  async function findPlaces(claimId) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    const wordings = wordingsOf(claim);
    const existing = new Set((await store.listPlaces(claimId)).filter((p) => p.pageId).map((p) => p.pageId));
    const found = new Map();
    let searchError = null;
    for (const w of wordings) {
      const r = await atl.searchPages(w, 'user');
      if (!r.ok) { searchError = r.error; continue; }
      for (const p of r.pages) if (!found.has(p.id)) found.set(p.id, p);
    }
    const ids = [...found.keys()].filter((id) => id !== claim.proof?.pageId).slice(0, 40);
    const candidates = [];
    for (let i = 0; i < ids.length; i += 5) {
      const pages = await Promise.all(ids.slice(i, i + 5).map((id) => atl.getPage(id, 'user')));
      for (const r of pages) {
        if (!r.ok || r.page.status !== 'current') continue;
        const hit = core.findWording(core.storageToText(r.page.storage), wordings);
        if (!hit) continue;
        candidates.push({
          pageId: r.page.id, title: r.page.title, url: r.page.url, quote: hit.quote,
          ownerId: r.page.ownerId || r.page.authorId || null, alreadyAdded: existing.has(r.page.id),
        });
      }
    }
    return { candidates, searched: found.size, searchError };
  }

  async function addPagePlace(claim, pageId, ownerId, actorId, { sample = false, as = 'user' } = {}) {
    if (!atl.isPageId(pageId)) fail('That is not a Confluence page link.');
    if (pageId === claim.proof?.pageId) fail("That's the proof page, so it isn't a place where the claim is used.");
    if (await store.usePageFor(pageId, claim.id)) return { skipped: true, reason: 'Already tracked' };
    const r = await atl.getPage(pageId, as);
    if (!r.ok) fail(`That page can't be opened: ${r.error}`);
    const hit = core.findWording(core.storageToText(r.page.storage), wordingsOf(claim));
    if (!hit) fail(`"${r.page.title}" doesn't contain the claim or any of its phrasings.`);
    const place = await store.createPlace(claim.id, {
      kind: 'page', pageId, title: r.page.title, url: r.page.url, ownerId: ownerId || r.page.ownerId || r.page.authorId || null,
      quote: hit.quote, state: 'OPEN', taskKey: null, taskDone: false, fixProof: null, fixedBy: null, fixedAt: null,
      excludedReason: null, addedBy: actorId, addedAt: now(), sample,
    });
    await store.indexUsePage(pageId, claim.id, place.id);
    await store.addEvent(claim.id, 'place', actorId, `Added "${r.page.title}" as a place where the claim is used`, now());
    if (claim.state === 'RECALLING') await recheckPlace(claim, place, { as });
    return { place };
  }

  async function addPages(claimId, items, actorId) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    if (claim.state === 'RETIRED') fail('This claim is retired.');
    if (!Array.isArray(items) || !items.length) fail('Choose at least one page.');
    const added = [], skipped = [];
    for (const item of items.slice(0, 40)) {
      try {
        const r = await addPagePlace(claim, String(item.pageId), item.ownerId ? String(item.ownerId) : null, actorId);
        if (r.place) added.push(r.place.id); else skipped.push({ pageId: item.pageId, reason: r.reason });
      } catch (e) {
        if (!e.userError) throw e;
        skipped.push({ pageId: item.pageId, reason: e.message });
      }
    }
    return { added: added.length, skipped };
  }

  async function addPageByLink(claimId, link, ownerId, actorId) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    if (claim.state === 'RETIRED') fail('This claim is retired.');
    const pageId = parsePageRef(link) || fail('Paste a Confluence page link, for example https://your-site.atlassian.net/wiki/spaces/MKT/pages/12345/Pricing');
    const r = await addPagePlace(claim, pageId, ownerId, actorId);
    if (r.skipped) fail('That page is already tracked for this claim.');
    return { placeId: r.place.id };
  }

  async function addExternalPlace(claimId, input, actorId, { sample = false } = {}) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    if (claim.state === 'RETIRED') fail('This claim is retired.');
    const title = String(input?.title || '').trim();
    if (title.length < 2 || title.length > 120) fail('Name the place, for example "Public website pricing page".');
    const url = String(input?.url || '').trim();
    let parsed;
    try { parsed = new URL(url); } catch { fail('Enter a full link that starts with https://'); }
    if (parsed.protocol !== 'https:') fail('Only https:// links are accepted.');
    const ownerId = String(input?.ownerId || '').trim() || fail('Choose who owns this place.');
    const quote = String(input?.quote || '').trim().slice(0, 240) || null;
    const place = await store.createPlace(claim.id, {
      kind: 'external', pageId: null, title, url: parsed.toString(), ownerId, quote, state: 'OPEN', taskKey: null, taskDone: false,
      fixProof: null, fixedBy: null, fixedAt: null, excludedReason: null, addedBy: actorId, addedAt: now(), sample,
    });
    await store.addEvent(claim.id, 'place', actorId, `Added outside place "${title}"`, now());
    return { placeId: place.id };
  }

  async function removePlace(claimId, placeId, actorId) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    const place = await store.getPlace(claimId, placeId) || fail('That place no longer exists.');
    if (claim.state === 'RECALLING' || place.taskKey) fail('During a recall, mark the place as "Not a real use" instead.');
    await store.deletePlace(claimId, placeId);
    await store.addEvent(claimId, 'place', actorId, `Removed "${place.title}" from the places`, now());
    return { removed: placeId };
  }

  async function excludePlace(claimId, placeId, reason, actorId) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    if (claim.state !== 'RECALLING') fail('Places can be excluded during a recall. Before one, remove the place instead.');
    const place = await store.getPlace(claimId, placeId) || fail('That place no longer exists.');
    const why = String(reason || '').trim();
    if (why.length < 3 || why.length > 300) fail('Give a short reason why this is not a real use.');
    place.state = 'EXCLUDED';
    place.excludedReason = why;
    place.excludedBy = actorId;
    place.excludedAt = now();
    await store.savePlace(place);
    await store.addEvent(claimId, 'place', actorId, `${place.title}: marked as not a real use (${why})`, now());
    return { placeId };
  }

  async function includePlace(claimId, placeId, actorId) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    const place = await store.getPlace(claimId, placeId) || fail('That place no longer exists.');
    if (place.state !== 'EXCLUDED') return { placeId };
    place.state = 'OPEN';
    place.excludedReason = null;
    await store.savePlace(place);
    await store.addEvent(claimId, 'place', actorId, `${place.title}: counted as a real use again`, now());
    await recheckPlace(claim, place, { as: 'user', actorId });
    return { placeId };
  }

  async function confirmExternal(claimId, placeId, proofText, actorId) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    if (claim.state !== 'RECALLING') fail('This claim is not being recalled.');
    const place = await store.getPlace(claimId, placeId) || fail('That place no longer exists.');
    if (place.kind !== 'external') fail('Confluence pages are checked by The Recall, not confirmed by hand.');
    const proof = String(proofText || '').trim();
    if (proof.length < 3) fail('Add a link or a note that shows the claim is fixed.');
    if (proof.length > 500) fail('Keep the note under 500 characters.');
    if (/^[a-z][a-z0-9+.-]*:/i.test(proof) && !/^https:\/\//i.test(proof)) fail('Only https:// links are accepted.');
    place.fixProof = proof;
    place.fixedBy = actorId;
    place.fixedAt = now();
    place.state = core.placeState(place, {});
    await store.savePlace(place);
    await store.addEvent(claimId, 'place', actorId, `${place.title}: ${PLACE_LABEL[place.state]}`, now());
    return { place };
  }

  // ---------- Recall ----------

  function taskFields(claim, recall, place, settings) {
    const name = clip(place.title || 'place', 120);
    const quoted = clip(claim.text, 100);
    const summary = recall.newText ? `Replace "${quoted}" on ${name}` : `Remove "${quoted}" from ${name}`;
    const placeLink = place.url ? [{ text: place.url, href: place.url }] : ['(no link recorded)'];
    const check = place.kind === 'page'
      ? 'The Recall rechecks this Confluence page after every edit. It counts as fixed only when the old wording, and every other phrasing, is gone. Closing this task is not enough on its own.'
      : 'This place is outside Atlassian. When it is fixed, open The Recall panel on this task, add a link or note as proof, and click Confirm fixed.';
    const blocks = [
      [{ text: 'This claim is no longer true. ', strong: true }, claim.reason || ''],
      { list: [
        ['Old wording: ', { text: claim.text, strong: true }],
        ...(claim.variants?.length ? [['Also look for: ', claim.variants.join(' · ')]] : []),
        recall.newText ? ['New wording: ', { text: recall.newText, strong: true }] : ['New wording: ', { text: 'remove the claim entirely', strong: true }],
        ['Where: ', ...placeLink],
      ] },
      ['How it will be checked: ', check],
      [`Recall ${recall.id} · claim ${claim.id} · created by The Recall`],
    ];
    return {
      project: { id: String(recall.projectId) },
      issuetype: { id: String(recall.issueTypeId || settings.issueTypeId) },
      summary: clip(summary, 250),
      description: adfDoc(blocks),
      ...(place.ownerId ? { assignee: { accountId: place.ownerId } } : {}),
    };
  }

  async function createTasks(claimId, { placeIds = null } = {}) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    if (claim.state !== 'RECALLING') fail('This claim is not being recalled.');
    const recall = await store.getRecall(claim.recallId) || fail('The recall record is missing.');
    if (!await store.takeLock(`tasks:${claimId}`)) return { busy: true, created: 0, failed: 0, unassigned: 0 };
    try {
      const settings = await store.getSettings();
      const places = (await store.listPlaces(claimId)).filter((p) => !p.taskKey && p.state !== 'EXCLUDED' && !isFixed(p)
        && (!placeIds || placeIds.includes(p.id)));
      if (!places.length) return { created: 0, failed: 0, unassigned: 0 };
      let results = await atl.createIssues(places.map((p) => taskFields(claim, recall, p, settings)));
      // Owners that can't be assigned: create those tasks unassigned instead.
      const retry = places.map((p, i) => (results[i] && !results[i].ok && results[i].assigneeProblem && p.ownerId ? i : -1)).filter((i) => i >= 0);
      const unassigned = new Set();
      if (retry.length) {
        const again = await atl.createIssues(retry.map((i) => {
          const f = taskFields(claim, recall, places[i], settings);
          delete f.assignee;
          return f;
        }));
        results = results.slice();
        retry.forEach((i, j) => { results[i] = again[j]; if (again[j]?.ok) unassigned.add(i); });
      }
      let created = 0, failed = 0;
      for (let i = 0; i < places.length; i += 1) {
        const p = places[i], r = results[i];
        if (r?.ok) {
          p.taskKey = r.key;
          p.taskDone = false;
          p.taskError = null;
          p.unassigned = unassigned.has(i) || !p.ownerId;
          await store.savePlace(p);
          await store.saveTask(r.key, { claimId, placeId: p.id, recallId: recall.id });
          created += 1;
        } else {
          p.taskError = r?.error || 'Jira did not create this task';
          await store.savePlace(p);
          failed += 1;
        }
      }
      const unassignedCount = places.filter((p) => p.taskKey && p.unassigned).length;
      if (created) await store.addEvent(claimId, 'tasks', null, `Created ${created} Jira task${created === 1 ? '' : 's'}${unassignedCount ? ` (${unassignedCount} unassigned: owner can't be assigned in that project)` : ''}`, now());
      if (failed) await store.addEvent(claimId, 'tasks', null, `${failed} task${failed === 1 ? '' : 's'} could not be created`, now());
      return { created, failed, unassigned: unassignedCount, errors: places.filter((p) => p.taskError).map((p) => ({ title: p.title, error: p.taskError })) };
    } finally {
      await store.releaseLock(`tasks:${claimId}`);
    }
  }

  async function startRecall(claimId, input, { actorId, source = 'ui' } = {}) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    if (claim.state === 'RECALLING') return { started: false, already: true, recallId: claim.recallId, message: 'A recall is already open for this claim.' };
    if (claim.state === 'RETIRED') fail('This claim is already retired.');
    const early = String(input?.earlyReason || '').trim();
    if (claim.state !== 'FALSE') {
      if (source !== 'ui') fail(`This claim is "${CLAIM_LABEL[claim.state]}". A recall can only be started here when it is no longer true.`);
      if (early.length < 5) fail('This claim is not marked "No longer true". Give a reason to recall it early.');
    }
    const remove = Boolean(input?.remove) || String(input?.replacement || '').trim().toUpperCase() === 'REMOVE';
    const newText = remove ? null : String(input?.replacement || '').trim();
    if (!remove && (newText.length < 3 || newText.length > 300)) fail('Enter the approved new wording, or choose to remove the claim.');
    if (!remove && wordingsOf(claim).some((w) => core.findWording(newText, [w]))) fail('The new wording still contains the old claim, so pages could never be counted as fixed.');
    const settings = await store.getSettings();
    const projectId = String(input?.projectId || settings.projectId || '').trim() || fail('Choose the Jira project for the tasks.');
    if (!/^\d{1,18}$/.test(projectId)) fail('Choose a Jira project from the list.');
    let issueTypeId = String(input?.issueTypeId || (projectId === settings.projectId ? settings.issueTypeId : '') || '');
    if (!issueTypeId) {
      const t = await atl.listIssueTypes(projectId);
      issueTypeId = (t.ok && atl.defaultIssueType(t.issueTypes)?.id) || fail("Can't find an issue type to use in that project.");
    }
    const places = (await store.listPlaces(claimId)).filter((p) => p.state !== 'EXCLUDED');
    if (!places.length) fail('Add at least one place where the claim is used before starting a recall.');
    const placeIds = Array.isArray(input?.placeIds) ? input.placeIds.map(String).filter((id) => places.some((p) => p.id === id)) : places.map((p) => p.id);

    if (!await store.takeLock(`recall:${claimId}`)) {
      const latest = await store.getClaim(claimId);
      return { started: false, already: true, recallId: latest?.recallId || null, message: 'A recall is already being started for this claim.' };
    }
    const prevState = claim.state;
    let recall;
    try {
      recall = await store.createRecall({
        claimId, oldText: claim.text, newText, remove, projectId, issueTypeId, state: 'OPEN', earlyReason: early || null,
        reasonAtStart: claim.reason, startedBy: actorId, startedAt: now(), closedBy: null, closedAt: null, summary: null,
      });
      claim.state = 'RECALLING';
      claim.recallId = recall.id;
      claim.replacement = newText;
      claim.replacementRemove = remove;
      claim.keepRecalling = false;
      await store.saveClaim(claim);
      await store.addEvent(claimId, 'recall', actorId, `Recall started. ${remove ? 'The claim will be removed' : `New wording: "${newText}"`}${early ? ` (early: ${early})` : ''}`, now());
    } catch (e) {
      await store.releaseLock(`recall:${claimId}`);
      throw e;
    }

    let tasks;
    try {
      tasks = await createTasks(claimId, { placeIds });
    } catch (e) {
      tasks = { created: 0, failed: placeIds.length, error: e.message };
    }
    if (tasks.created === 0 && tasks.failed > 0) {
      // Complete failure: undo the recall so it can be tried again.
      claim.state = prevState;
      claim.recallId = null;
      claim.replacement = null;
      await store.saveClaim(claim);
      recall.state = 'FAILED';
      await store.saveRecall(recall);
      await store.addEvent(claimId, 'recall', actorId, 'Recall could not start: no Jira tasks were created', now());
      await store.releaseLock(`recall:${claimId}`);
      const why = tasks.errors?.[0]?.error || tasks.error || 'Jira refused the tasks';
      return { started: false, recallId: null, tasksCreated: 0, tasksFailed: tasks.failed, message: `No tasks were created, so the recall did not start. ${why}` };
    }
    // Make sure places reflect the live pages now that tasks exist.
    const fresh = await store.getClaim(claimId);
    for (const p of await store.listPlaces(claimId)) {
      try { await recheckPlace(fresh, p, { as: 'app', actorId }); } catch (e) { console.error('place check failed', claimId, p.id, e?.message); }
    }
    const notChosen = placeIds.length < places.length ? places.length - placeIds.length : 0;
    const parts = [`Created ${tasks.created} task${tasks.created === 1 ? '' : 's'}`];
    if (tasks.failed) parts.push(`${tasks.failed} failed`);
    if (tasks.unassigned) parts.push(`${tasks.unassigned} unassigned`);
    if (notChosen) parts.push(`${notChosen} place${notChosen === 1 ? '' : 's'} left without a task`);
    return { started: true, recallId: recall.id, tasksCreated: tasks.created, tasksFailed: tasks.failed, unassigned: tasks.unassigned || 0, message: `${parts.join(', ')}.` };
  }

  async function closeRecall(claimId, actorId) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    if (claim.state !== 'RECALLING') fail('This claim is not being recalled.');
    const recall = await store.getRecall(claim.recallId) || fail('The recall record is missing.');
    const places = await store.listPlaces(claimId);
    const prog = core.progress(places);
    if (!prog.complete) fail(`${prog.total - prog.fixed} place${prog.total - prog.fixed === 1 ? '' : 's'} still need fixing.`);
    const at = now();
    recall.state = 'CLOSED';
    recall.closedBy = actorId;
    recall.closedAt = at;
    recall.summary = {
      claim: claim.text, oldText: recall.oldText, newText: recall.newText, remove: recall.remove, reason: recall.reasonAtStart || claim.reason,
      startedAt: recall.startedAt, startedBy: recall.startedBy, closedAt: at, closedBy: actorId,
      verified: places.filter((p) => p.state === 'FIXED_VERIFIED').length,
      confirmed: places.filter((p) => p.state === 'FIXED_CONFIRMED').length,
      excluded: places.filter((p) => p.state === 'EXCLUDED').length,
      places: places.map((p) => ({
        placeId: p.id, title: p.title, kind: p.kind, pageId: p.pageId, url: p.url, state: p.state, taskKey: p.taskKey,
        fixedBy: p.fixedBy || null, fixedAt: p.fixedAt || null, fixProof: p.fixProof || null, note: p.note || null, excludedReason: p.excludedReason || null,
      })),
    };
    await store.saveRecall(recall);
    claim.state = 'RETIRED';
    claim.retiredAt = at;
    await store.saveClaim(claim);
    await store.addEvent(claimId, 'recall', actorId, `Recall closed: ${prog.fixed} of ${prog.total} places fixed. The claim is retired.`, at);
    await store.releaseLock(`recall:${claimId}`);
    return { closed: true, recallId: recall.id, summary: recall.summary };
  }

  async function keepRecalling(claimId, actorId) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    if (claim.state !== 'RECALLING') fail('This claim is not being recalled.');
    claim.keepRecalling = true;
    await store.saveClaim(claim);
    await store.addEvent(claimId, 'recall', actorId, 'Decided to keep the recall going even though the proof supports the claim again', now());
    return { ok: true };
  }

  async function cancelRecall(claimId, actorId) {
    const claim = await store.getClaim(claimId) || fail('That claim no longer exists.');
    if (claim.state !== 'RECALLING') fail('This claim is not being recalled.');
    if (claim.verdict !== 'TRUE') fail('A recall can only be cancelled when the proof supports the claim again.');
    const recall = await store.getRecall(claim.recallId);
    const tasks = [];
    for (const p of await store.listPlaces(claimId)) {
      if (p.taskKey) { tasks.push(p.taskKey); await store.removeTask(p.taskKey); }
      Object.assign(p, { taskKey: null, taskDone: false, taskError: null, warnedAt: null, fixProof: null, fixedBy: null, fixedAt: null,
        state: p.state === 'EXCLUDED' ? 'OPEN' : p.state, excludedReason: null });
      await store.savePlace(p);
    }
    if (recall) {
      recall.state = 'CANCELLED';
      recall.closedBy = actorId;
      recall.closedAt = now();
      recall.summary = { cancelled: true, reason: claim.reason, tasks };
      await store.saveRecall(recall);
    }
    claim.state = 'TRUE';
    claim.recallId = null;
    claim.replacement = null;
    claim.keepRecalling = false;
    await store.saveClaim(claim);
    await store.addEvent(claimId, 'recall', actorId, `Recall cancelled because the proof supports the claim again.${tasks.length ? ` Close these Jira tasks yourself: ${tasks.join(', ')}` : ''}`, now());
    await store.releaseLock(`recall:${claimId}`);
    const fresh = await store.getClaim(claimId);
    for (const p of await store.listPlaces(claimId)) await recheckPlace(fresh, p, { as: 'user', actorId });
    return { cancelled: true, tasks };
  }

  // ---------- Event handling ----------

  async function onPageEvent(pageId, { trashed = false } = {}) {
    const done = { claims: 0, places: 0, errors: 0 };
    if (!atl.isPageId(pageId)) return done;
    for (const claimId of await store.claimsForProofPage(pageId)) {
      try { await recheckClaim(claimId, { as: 'app' }); done.claims += 1; } catch (e) { done.errors += 1; console.error('proof recheck failed', claimId, e?.message); }
    }
    for (const { claimId, placeId } of await store.placesForPage(pageId)) {
      try { await recheckPlaceById(claimId, placeId, { as: 'app', trashed }); done.places += 1; } catch (e) { done.errors += 1; console.error('place recheck failed', claimId, placeId, e?.message); }
    }
    return done;
  }

  async function onIssueEvent(issueKey) {
    const done = { claims: 0, places: 0, errors: 0 };
    if (!atl.isIssueKey(issueKey)) return done;
    const task = await store.getTask(issueKey);
    if (task) {
      try { await recheckPlaceById(task.claimId, task.placeId, { as: 'app' }); done.places += 1; } catch (e) { done.errors += 1; console.error('task recheck failed', issueKey, e?.message); }
    }
    for (const claimId of await store.claimsForProofIssue(issueKey)) {
      try { await recheckClaim(claimId, { as: 'app' }); done.claims += 1; } catch (e) { done.errors += 1; console.error('proof recheck failed', claimId, e?.message); }
    }
    return done;
  }

  // Checks expiry dates, every proof and every place in an open recall. One failure never stops the rest.
  async function sweep({ as = 'app', actorId = null } = {}) {
    const done = { claims: 0, places: 0, errors: 0 };
    for (const c of await store.listClaims()) {
      if (c.state === 'RETIRED') continue;
      try {
        const claim = await recheckClaim(c.id, { as, actorId });
        done.claims += 1;
        const places = await store.listPlaces(c.id);
        if (claim.state !== 'RECALLING' && as === 'app') continue;
        for (const p of places) {
          try { await recheckPlace(claim, p, { as, actorId }); done.places += 1; } catch (e) { done.errors += 1; console.error('sweep place failed', c.id, p.id, e?.message); }
        }
      } catch (e) {
        done.errors += 1;
        console.error('sweep claim failed', c.id, e?.message);
      }
    }
    return done;
  }

  return {
    readProofSource, validateProof, testProof, recheckClaim, createClaim, deleteClaim,
    recheckPlace, recheckPlaceById, recheckAll, findPlaces, addPagePlace, addPages, addPageByLink, addExternalPlace,
    removePlace, excludePlace, includePlace, confirmExternal, createTasks, startRecall, closeRecall, keepRecalling, cancelRecall,
    onPageEvent, onIssueEvent, sweep, taskFields,
  };
}

export const service = createService();
