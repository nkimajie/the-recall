// Rovo and MCP handlers. Small objects with plain text. Nothing from pages this user can't open.
import * as core from './core/claims.js';
import * as store from './store.js';
import * as atl from './atlassian.js';
import { service, CLAIM_LABEL, PLACE_LABEL, bySeverity, wordingsOf } from './service.js';
import { views, RESTRICTED } from './views.js';

const ANSWER = { TRUE: 'Yes', FALSE: 'No', RECALLING: 'No', RETIRED: 'No', UNKNOWN: "I can't verify that" };

function actorOf(payload, context) {
  return context?.principal?.accountId || payload?.context?.accountId || context?.accountId || null;
}

function input(payload, name, max = 2000) {
  const v = payload?.[name] ?? payload?.inputs?.[name];
  return v === undefined || v === null ? '' : String(v).slice(0, max).trim();
}

async function safe(name, fn) {
  try {
    return await fn();
  } catch (e) {
    if (e?.userError) return { error: e.message };
    console.error(`action ${name} failed:`, e?.name || 'Error');
    return { error: 'The Recall could not answer right now. Try again in a moment.' };
  }
}

// Matches a sentence against every tracked claim. Whole-wording matches first, then the
// case where the user typed part of a tracked claim (for example "SOC 2").
export async function matchClaims(text) {
  const claims = await store.listClaims();
  const exact = claims.filter((c) => core.findWording(text, wordingsOf(c)));
  if (exact.length) return { claims: exact.sort(bySeverity), match: 'exact' };
  const q = core.normalize(text).replace(/^(the|our|we have|we're|we are)\s+/, '').replace(/\s+claim$/, '');
  if (q.length >= 3) {
    const partial = claims.filter((c) => wordingsOf(c).some((w) => core.findWording(w, [q])));
    if (partial.length) return { claims: partial.sort(bySeverity), match: 'partial' };
  }
  return { claims: [], match: 'none' };
}

async function resolveClaim(ref) {
  const s = String(ref || '').trim();
  if (/^CLM-\d{1,6}$/i.test(s)) return store.getClaim(s.toUpperCase());
  if (!s) return null;
  return (await matchClaims(s)).claims[0] || null;
}

async function describeClaim(claim) {
  const vis = await views.visible(claim.proof?.pageId ? [claim.proof.pageId] : []);
  const proof = views.proofView(claim, vis);
  const replacement = claim.replacementRemove ? 'Remove the claim; there is no approved replacement.' : (claim.replacement || null);
  return {
    claimId: claim.id,
    claim: claim.text,
    verdict: ANSWER[claim.state] || "I can't verify that",
    state: CLAIM_LABEL[claim.state] || claim.state,
    reason: proof.canSee ? claim.reason : 'The proof is on a page you cannot open.',
    proof: proof.describe,
    proofUrl: proof.url,
    replacement,
    checkedAt: claim.checkedAt,
  };
}

export async function checkClaim(payload) {
  return safe('check-claim', async () => {
    const text = input(payload, 'text');
    if (text.length < 2) return { found: false, message: 'Give the claim or sentence to check.' };
    const { claims, match } = await matchClaims(text);
    if (!claims.length) {
      return { found: false, message: "No tracked claim matches. It isn't tracked, so it shouldn't be treated as approved." };
    }
    const [first, ...rest] = await Promise.all(claims.slice(0, 5).map(describeClaim));
    return {
      found: true,
      match: match === 'exact' ? 'The text contains this tracked claim' : 'Closest tracked claim (partial match): confirm this is the claim meant',
      ...first,
      otherMatches: rest.map((r) => ({ claimId: r.claimId, claim: r.claim, verdict: r.verdict, state: r.state })),
    };
  });
}

export async function listClaimUses(payload) {
  return safe('list-claim-uses', async () => {
    const claim = await resolveClaim(input(payload, 'claimId', 200));
    if (!claim) return { found: false, message: 'No tracked claim has that ID. Call check-claim first to find the claim ID.' };
    const places = await store.listPlaces(claim.id);
    const vis = await views.visible(places.filter((p) => p.kind === 'page').map((p) => p.pageId));
    const prog = core.progress(places);
    const names = new Map();
    const out = [];
    for (const p of places.slice(0, 20)) {
      const m = views.maskPlace(p, vis);
      if (m.ownerId && !names.has(m.ownerId)) names.set(m.ownerId, await atl.getUserName(m.ownerId));
      out.push({
        title: m.title,
        url: m.url,
        where: m.kind === 'page' ? (m.restricted ? 'Confluence page you cannot open' : 'Confluence page') : 'Outside Atlassian',
        state: PLACE_LABEL[m.state] || m.state,
        owner: (m.ownerId && names.get(m.ownerId)) || (m.ownerId ? 'Unknown person' : 'No owner'),
        task: m.taskKey,
      });
    }
    return {
      claimId: claim.id, claim: claim.text, claimState: CLAIM_LABEL[claim.state], total: prog.total, fixed: prog.fixed,
      places: out, ...(places.length > 20 ? { note: `Showing 20 of ${places.length} places.` } : {}),
    };
  });
}

export async function getRecallStatus(payload) {
  return safe('get-recall-status', async () => {
    const ref = input(payload, 'claimId', 200);
    let claims;
    if (ref) {
      const c = await resolveClaim(ref);
      if (!c) return { recalls: [], message: 'No tracked claim has that ID.' };
      claims = [c];
    } else {
      claims = (await store.listClaims()).filter((c) => c.state === 'RECALLING');
    }
    const recalls = [];
    for (const c of claims) {
      const prog = core.progress(await store.listPlaces(c.id));
      const recall = await store.getRecall(c.recallId);
      recalls.push({
        claimId: c.id, claim: c.text, fixed: prog.fixed, total: prog.total,
        state: c.state === 'RECALLING' ? `Being recalled: ${prog.fixed} of ${prog.total} fixed` : CLAIM_LABEL[c.state],
        replacement: c.replacementRemove ? 'Remove the claim' : c.replacement || null,
        recallId: recall?.id || null,
      });
    }
    return { recalls, ...(recalls.length ? {} : { message: 'No recalls are open right now.' }) };
  });
}

export async function startRecallAction(payload, context) {
  return safe('start-recall', async () => {
    const claim = await resolveClaim(input(payload, 'claimId', 200));
    if (!claim) return { started: false, message: 'No tracked claim has that ID.' };
    if (claim.state !== 'FALSE') {
      return { started: false, message: `"${claim.text}" is "${CLAIM_LABEL[claim.state]}". A recall can only be started when a claim is no longer true.` };
    }
    const replacement = input(payload, 'replacementText', 300);
    const settings = await store.getSettings();
    if (!settings.projectId) return { started: false, message: 'Set a default Jira project in The Recall settings first.' };
    const r = await service.startRecall(claim.id, {
      replacement, remove: replacement.toUpperCase() === 'REMOVE', projectId: settings.projectId,
    }, { actorId: actorOf(payload, context), source: 'rovo' });
    return { started: Boolean(r.started), recallId: r.recallId || null, tasksCreated: r.tasksCreated || 0, tasksFailed: r.tasksFailed || 0, message: r.message };
  });
}
