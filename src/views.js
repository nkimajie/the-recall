// Builds what each screen, Rovo and MCP may show. Page titles, quotes and proof details are only
// included when this user can open the page (checked with asUser()).
import * as core from './core/claims.js';
import * as realStore from './store.js';
import * as realAtl from './atlassian.js';
import { CLAIM_LABEL, PLACE_LABEL, bySeverity, isFixed, wordingsOf } from './service.js';

export const RESTRICTED = 'Restricted page';

export function createViews({ store = realStore, atl = realAtl } = {}) {
  async function visible(pageIds) {
    if (!pageIds.length) return new Set();
    try { return await atl.visiblePageIds(pageIds); } catch { return new Set(); }
  }

  function maskPlace(p, vis) {
    const base = {
      id: p.id, claimId: p.claimId, kind: p.kind, state: p.state, label: PLACE_LABEL[p.state] || p.state, ownerId: p.ownerId || null,
      taskKey: p.taskKey || null, taskDone: Boolean(p.taskDone), taskError: p.taskError || null, unassigned: Boolean(p.unassigned),
      fixProof: p.fixProof || null, fixedBy: p.fixedBy || null, fixedAt: p.fixedAt || null, excludedReason: p.excludedReason || null,
      checkedAt: p.checkedAt || null, sample: Boolean(p.sample), removed: Boolean(p.removed),
    };
    if (p.kind === 'page' && !vis.has(p.pageId)) return { ...base, restricted: true, title: RESTRICTED, quote: null, url: null, note: null };
    return { ...base, restricted: false, pageId: p.pageId || null, title: p.title, quote: p.quote || null, url: p.url || null, note: p.note || null };
  }

  function proofView(claim, vis) {
    const p = claim.proof || {};
    const canSee = p.type === 'issue_status' ? true : vis.has(p.pageId);
    const describe = p.type === 'page_number' ? `"${p.label}" must be ${p.operator === '>=' ? 'at least' : 'at most'} ${p.target}`
      : p.type === 'page_text' ? `The page must say "${p.text}"`
      : p.type === 'issue_status' ? `${p.issueKey} must be ${p.allowed.join(' or ')}` : 'Unknown proof';
    return {
      type: p.type, expiresOn: p.expiresOn || null, canSee,
      describe: canSee ? describe : 'The proof is on a page you can\'t open',
      title: canSee ? (p.type === 'issue_status' ? p.issueKey : claim.proofTitle || 'Proof page') : RESTRICTED,
      url: canSee ? (claim.proofUrl || null) : null,
      issueKey: p.issueKey || null,
    };
  }

  function claimRow(claim, places, vis) {
    const prog = core.progress(places);
    const canSeeProof = claim.proof?.type === 'issue_status' || vis.has(claim.proof?.pageId);
    return {
      id: claim.id, text: claim.text, variants: claim.variants || [], state: claim.state, label: CLAIM_LABEL[claim.state] || claim.state,
      verdict: claim.verdict, reason: canSeeProof ? claim.reason : 'The proof is on a page you can\'t open',
      ownerId: claim.ownerId, checkedAt: claim.checkedAt, sample: Boolean(claim.sample), recallId: claim.recallId || null,
      fixed: prog.fixed, total: prog.total, placeCount: places.length,
      toFix: (claim.state === 'FALSE' || claim.state === 'RECALLING') ? places.filter((p) => p.state !== 'EXCLUDED' && !isFixed(p)).length : 0,
      replacement: claim.replacement || null, replacementRemove: Boolean(claim.replacementRemove),
    };
  }

  // History messages can name pages: replace titles of pages this user can't open.
  function maskEvents(events, places, vis, claim) {
    const hiddenTitles = places.filter((p) => p.kind === 'page' && !vis.has(p.pageId) && p.title).map((p) => p.title)
      .sort((x, y) => y.length - x.length);
    const proofHidden = claim.proof?.pageId && !vis.has(claim.proof.pageId);
    return events.map((e) => {
      let message = e.message || '';
      for (const t of hiddenTitles) message = message.split(t).join(RESTRICTED);
      if (proofHidden && e.type === 'state') message = message.replace(/:.*$/, ': the proof is on a page you can\'t open');
      if (proofHidden && e.type === 'proof') message = 'The proof supports the claim again. A person needs to decide what happens to the recall.';
      return { ...e, message };
    });
  }

  async function center() {
    const claims = (await store.listClaims()).sort(bySeverity);
    const placesBy = {};
    for (const c of claims) placesBy[c.id] = await store.listPlaces(c.id);
    const vis = await visible(claims.map((c) => c.proof?.pageId).filter(Boolean));
    const rows = claims.map((c) => claimRow(c, placesBy[c.id], vis));
    const [settings, sample] = await Promise.all([store.getSettings(), store.getSample()]);
    return {
      claims: rows,
      stats: {
        falseCount: rows.filter((r) => r.state === 'FALSE').length,
        placesToFix: rows.reduce((n, r) => n + r.toFix, 0),
        openRecalls: rows.filter((r) => r.state === 'RECALLING').length,
        trueCount: rows.filter((r) => r.state === 'TRUE').length,
        unknownCount: rows.filter((r) => r.state === 'UNKNOWN').length,
        retiredCount: rows.filter((r) => r.state === 'RETIRED').length,
        totalPlaces: rows.reduce((n, r) => n + r.placeCount, 0),
      },
      settings: { projectId: settings.projectId || null, issueTypeName: settings.issueTypeName || null },
      sample: sample ? {
        loaded: !sample.loading && !sample.failed, loading: Boolean(sample.loading), failed: sample.failed || null,
        canBreak: Boolean(sample.claimIds?.[0]) && rows.some((r) => r.id === sample.claimIds[0] && r.state === 'TRUE'),
        claimId: sample.claimIds?.[0] || null,
        claimState: rows.find((r) => r.id === sample.claimIds?.[0])?.state || null,
      } : null,
    };
  }

  async function claimDetail(claimId) {
    const claim = await store.getClaim(claimId);
    if (!claim) return null;
    const [places, recall, events] = await Promise.all([store.listPlaces(claimId), store.getRecall(claim.recallId), store.listEvents(claimId)]);
    let lastRecall = null;
    if (!recall && claim.state === 'RETIRED') {
      const all = (await store.listRecalls()).filter((r) => r.claimId === claimId && r.state === 'CLOSED');
      lastRecall = all.sort((a, b) => (a.closedAt < b.closedAt ? 1 : -1))[0] || null;
    }
    const pageIds = [...places.filter((p) => p.kind === 'page').map((p) => p.pageId), claim.proof?.pageId].filter(Boolean);
    const vis = await visible(pageIds);
    const masked = places.map((p) => maskPlace(p, vis)).sort((a, b) => (a.kind === b.kind ? String(a.id).localeCompare(String(b.id), undefined, { numeric: true }) : a.kind === 'page' ? -1 : 1));
    const prog = core.progress(places);
    const r = recall || lastRecall;
    const summary = r?.summary ? {
      ...r.summary,
      places: (r.summary.places || []).map((sp) => (sp.kind === 'page' && !vis.has(sp.pageId) ? { ...sp, title: RESTRICTED, url: null } : sp)),
    } : null;
    return {
      claim: {
        ...claimRow(claim, places, vis),
        proof: proofView(claim, vis),
        createdAt: claim.createdAt, createdBy: claim.createdBy,
        trueAgain: claim.state === 'RECALLING' && claim.verdict === 'TRUE' && !claim.keepRecalling,
      },
      places: masked,
      progress: prog,
      recall: r ? {
        id: r.id, state: r.state, oldText: r.oldText, newText: r.newText, remove: Boolean(r.remove), projectId: r.projectId,
        startedBy: r.startedBy, startedAt: r.startedAt, closedBy: r.closedBy, closedAt: r.closedAt, earlyReason: r.earlyReason || null, summary,
      } : null,
      failedTasks: claim.state === 'RECALLING' ? places.filter((p) => !p.taskKey && p.taskError && p.state !== 'EXCLUDED' && !isFixed(p)).length : 0,
      missingTasks: claim.state === 'RECALLING' ? places.filter((p) => !p.taskKey && p.state !== 'EXCLUDED' && !isFixed(p)).length : 0,
      events: maskEvents(events.slice(0, 60), places, vis, claim),
      wordings: wordingsOf(claim),
    };
  }

  async function taskPanel(issueKey) {
    const task = issueKey && await store.getTask(issueKey);
    if (!task) return { partOfRecall: false };
    const claim = await store.getClaim(task.claimId);
    const place = claim && await store.getPlace(task.claimId, task.placeId);
    if (!claim || !place) return { partOfRecall: false };
    const recall = await store.getRecall(task.recallId);
    const vis = await visible(place.kind === 'page' ? [place.pageId] : []);
    return {
      partOfRecall: true,
      claim: { id: claim.id, text: claim.text, variants: claim.variants || [], state: claim.state, label: CLAIM_LABEL[claim.state] },
      oldText: recall?.oldText || claim.text,
      newText: recall?.newText ?? claim.replacement ?? null,
      remove: Boolean(recall?.remove ?? claim.replacementRemove),
      recall: recall ? { id: recall.id, state: recall.state } : null,
      place: maskPlace(place, vis),
    };
  }

  // Claims found on one Confluence page, plus claims this page is the proof for.
  async function pageClaims(pageId) {
    if (!atl.isPageId(pageId)) return { claims: [], proofFor: [] };
    const r = await atl.getPage(pageId, 'user');
    if (!r.ok) return { error: r.error, claims: [], proofFor: [] };
    const text = core.storageToText(r.page.storage);
    const claims = await store.listClaims();
    const found = [];
    for (const c of claims) {
      const hit = core.findWording(text, wordingsOf(c));
      const placeId = await store.usePageFor(pageId, c.id);
      const place = placeId ? await store.getPlace(c.id, placeId) : null;
      if (!hit && !place) continue;
      found.push({
        id: c.id, text: c.text, state: c.state, label: CLAIM_LABEL[c.state], onPage: Boolean(hit), quote: hit?.quote || null,
        tracked: Boolean(place), placeState: place?.state || null, placeLabel: place ? PLACE_LABEL[place.state] : null,
        replacement: c.replacement || null, replacementRemove: Boolean(c.replacementRemove), taskKey: place?.taskKey || null,
      });
    }
    const proofFor = claims.filter((c) => c.proof?.pageId === pageId)
      .map((c) => ({ id: c.id, text: c.text, state: c.state, label: CLAIM_LABEL[c.state], reason: c.reason }));
    return { claims: found.sort(bySeverity), proofFor };
  }

  return { center, claimDetail, taskPanel, pageClaims, maskPlace, proofView, visible };
}

export const views = createViews();
