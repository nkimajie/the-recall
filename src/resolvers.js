// UI endpoints. Every input from the browser is untrusted: check it, take the actor from the
// Forge context, then call the service.
import * as resolverModule from '@forge/resolver';
import * as store from './store.js';
import * as atl from './atlassian.js';
import { service, UserError } from './service.js';
import { sample } from './sample.js';
import { views } from './views.js';

// With "type": "module" the bundler hands a default import the whole CommonJS exports object,
// so take the class from it (works with either interop).
const Resolver = resolverModule.default?.default ?? resolverModule.default;
const resolver = new Resolver();

const CLAIM_ID = /^CLM-\d{1,6}$/;
const PLACE_ID = /^P\d{1,6}$/;
const ACCOUNT_ID = /^[\w:-]{1,128}$/;
const NUM_ID = /^\d{1,20}$/;

const bad = (m) => { throw new UserError(m); };
const claimId = (v) => (typeof v === 'string' && CLAIM_ID.test(v) ? v : bad('Unknown claim.'));
const placeId = (v) => (typeof v === 'string' && PLACE_ID.test(v) ? v : bad('Unknown place.'));
const accountId = (v, required = false) => {
  if (v === undefined || v === null || v === '') return required ? bad('Choose a person.') : null;
  return typeof v === 'string' && ACCOUNT_ID.test(v) ? v : bad('That person is not valid.');
};
const numId = (v, what) => (typeof v === 'string' && NUM_ID.test(v) ? v : bad(`Choose a ${what}.`));
const str = (v, max, what) => {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' && typeof v !== 'number') bad(`${what} is not valid.`);
  const s = String(v);
  return s.length > max ? bad(`${what} is too long.`) : s;
};

function define(name, fn) {
  resolver.define(name, async (req) => {
    const ctx = {
      actorId: req.context?.accountId || null,
      siteUrl: req.context?.siteUrl || null,
      extension: req.context?.extension || {},
    };
    try {
      if (!ctx.actorId) bad('Sign in to use The Recall.');
      return { ok: true, data: await fn(req.payload || {}, ctx) };
    } catch (e) {
      if (e?.userError) return { ok: false, error: e.message };
      // Never log page content or claim text: only the endpoint and the error type.
      console.error(`resolver ${name} failed:`, e?.name || 'Error', e?.code || '');
      return { ok: false, error: 'Something went wrong. Try again in a moment.' };
    }
  });
}

// ---------- Recall center ----------

define('center', async (_p, ctx) => {
  const data = await views.center();
  const settings = await store.getSettings();
  if (ctx.siteUrl && settings.siteUrl !== ctx.siteUrl) await store.saveSettings({ siteUrl: ctx.siteUrl });
  return { ...data, siteUrl: ctx.siteUrl, me: ctx.actorId };
});

define('claim', async (p) => {
  const detail = await views.claimDetail(claimId(p.claimId));
  return detail || bad('That claim no longer exists.');
});

define('checkNow', async (_p, ctx) => service.sweep({ as: 'user', actorId: ctx.actorId }));

define('checkClaim', async (p, ctx) => {
  const id = claimId(p.claimId);
  await service.recheckAll(id, { as: 'user', actorId: ctx.actorId });
  return views.claimDetail(id);
});

// ---------- Adding claims and places ----------

function proofInput(p) {
  const proof = p && typeof p === 'object' ? p : bad('Add the proof that makes this claim true.');
  return {
    type: str(proof.type, 20, 'Proof type'),
    pageId: str(proof.pageId, 500, 'Proof page'),
    label: str(proof.label, 100, 'Label'),
    operator: str(proof.operator, 2, 'Comparison'),
    target: str(proof.target, 30, 'Target'),
    text: str(proof.text, 200, 'Proof text'),
    issueKey: str(proof.issueKey, 30, 'Issue key'),
    allowed: str(Array.isArray(proof.allowed) ? proof.allowed.join(',') : proof.allowed, 300, 'Status'),
    expiresOn: str(proof.expiresOn, 10, 'Expiry date') || null,
  };
}

define('testProof', async (p) => service.testProof(proofInput(p.proof), 'user'));

define('createClaim', async (p, ctx) => {
  const c = p.claim && typeof p.claim === 'object' ? p.claim : bad('Fill in the claim.');
  const claim = await service.createClaim({
    text: str(c.text, 200, 'Claim'),
    variants: str(Array.isArray(c.variants) ? c.variants.join('\n') : c.variants, 2200, 'Other phrasings'),
    ownerId: accountId(c.ownerId, true),
    proof: proofInput(c.proof),
  }, ctx.actorId);
  return { claimId: claim.id };
});

define('deleteClaim', async (p, ctx) => service.deleteClaim(claimId(p.claimId), ctx.actorId));

define('findPlaces', async (p) => service.findPlaces(claimId(p.claimId)));

define('addPages', async (p, ctx) => {
  const items = Array.isArray(p.items) ? p.items.slice(0, 40) : bad('Choose at least one page.');
  return service.addPages(claimId(p.claimId), items.map((i) => ({ pageId: numId(String(i?.pageId ?? ''), 'page'), ownerId: accountId(i?.ownerId) })), ctx.actorId);
});

define('addPageByLink', async (p, ctx) => service.addPageByLink(claimId(p.claimId), str(p.link, 500, 'Link'), accountId(p.ownerId), ctx.actorId));

define('addExternal', async (p, ctx) => {
  const x = p.place && typeof p.place === 'object' ? p.place : bad('Fill in the place.');
  return service.addExternalPlace(claimId(p.claimId), {
    title: str(x.title, 120, 'Name'), url: str(x.url, 500, 'Link'), ownerId: accountId(x.ownerId, true), quote: str(x.quote, 240, 'Quote'),
  }, ctx.actorId);
});

define('removePlace', async (p, ctx) => service.removePlace(claimId(p.claimId), placeId(p.placeId), ctx.actorId));
define('excludePlace', async (p, ctx) => service.excludePlace(claimId(p.claimId), placeId(p.placeId), str(p.reason, 300, 'Reason'), ctx.actorId));
define('includePlace', async (p, ctx) => service.includePlace(claimId(p.claimId), placeId(p.placeId), ctx.actorId));

// ---------- Recall ----------

define('recallSetup', async (p) => {
  const id = claimId(p.claimId);
  const [detail, projects, settings] = await Promise.all([views.claimDetail(id), atl.listProjects(), store.getSettings()]);
  if (!detail) bad('That claim no longer exists.');
  return {
    claim: detail.claim,
    places: detail.places.filter((pl) => pl.state !== 'EXCLUDED'),
    projects: projects.ok ? projects.projects : [],
    projectsError: projects.ok ? null : projects.error,
    defaultProjectId: settings.projectId || null,
  };
});

define('startRecall', async (p, ctx) => service.startRecall(claimId(p.claimId), {
  replacement: str(p.replacement, 300, 'New wording'),
  remove: p.remove === true,
  projectId: numId(String(p.projectId ?? ''), 'Jira project'),
  placeIds: Array.isArray(p.placeIds) ? p.placeIds.slice(0, 200).map(placeId) : null,
  earlyReason: str(p.earlyReason, 300, 'Reason'),
}, { actorId: ctx.actorId, source: 'ui' }));

define('retryTasks', async (p) => service.createTasks(claimId(p.claimId)));
define('closeRecall', async (p, ctx) => service.closeRecall(claimId(p.claimId), ctx.actorId));
define('keepRecalling', async (p, ctx) => service.keepRecalling(claimId(p.claimId), ctx.actorId));
define('cancelRecall', async (p, ctx) => service.cancelRecall(claimId(p.claimId), ctx.actorId));

// ---------- Task panel (Jira issue) ----------

function contextIssueKey(ctx) {
  const key = ctx.extension?.issue?.key;
  return atl.isIssueKey(key) ? key : null;
}

async function ownTask(ctx, p) {
  const key = contextIssueKey(ctx) || bad("This issue isn't part of a recall.");
  const task = await store.getTask(key);
  if (!task || task.claimId !== claimId(p.claimId) || task.placeId !== placeId(p.placeId)) bad("This issue isn't part of a recall.");
  return task;
}

define('taskPanel', async (_p, ctx) => views.taskPanel(contextIssueKey(ctx)));

define('taskCheckAgain', async (p, ctx) => {
  const task = await ownTask(ctx, p);
  await service.recheckPlaceById(task.claimId, task.placeId, { as: 'user', actorId: ctx.actorId });
  return views.taskPanel(contextIssueKey(ctx));
});

define('taskConfirmFixed', async (p, ctx) => {
  const task = await ownTask(ctx, p);
  await service.confirmExternal(task.claimId, task.placeId, str(p.proof, 500, 'Link or note'), ctx.actorId);
  return views.taskPanel(contextIssueKey(ctx));
});

define('confirmFixed', async (p, ctx) => service.confirmExternal(claimId(p.claimId), placeId(p.placeId), str(p.proof, 500, 'Link or note'), ctx.actorId));
define('checkPlace', async (p, ctx) => service.recheckPlaceById(claimId(p.claimId), placeId(p.placeId), { as: 'user', actorId: ctx.actorId }));

// ---------- Confluence byline ----------

define('pageClaims', async (_p, ctx) => {
  const id = ctx.extension?.content?.id;
  return views.pageClaims(id === undefined || id === null ? '' : String(id));
});

// ---------- Settings and sample data ----------

define('settings', async () => {
  const [settings, confluence, projects, sampleState] = await Promise.all([
    store.getSettings(), atl.confluenceStatus(), atl.listProjects(), store.getSample(),
  ]);
  return {
    projectId: settings.projectId || null,
    issueTypeId: settings.issueTypeId || null,
    issueTypeName: settings.issueTypeName || null,
    confluence,
    projects: projects.ok ? projects.projects : [],
    projectsError: projects.ok ? null : projects.error,
    sample: sampleState ? { loaded: !sampleState.loading && !sampleState.failed, loading: Boolean(sampleState.loading), failed: sampleState.failed || null, pages: Object.values(sampleState.pages || {}).map((pg) => ({ title: pg.title, url: pg.url })) } : null,
  };
});

define('saveSettings', async (p) => {
  const projectId = numId(String(p.projectId ?? ''), 'Jira project');
  const types = await atl.listIssueTypes(projectId);
  if (!types.ok) bad(`Can't read issue types in that project: ${types.error}`);
  const chosen = (p.issueTypeId && types.issueTypes.find((t) => t.id === String(p.issueTypeId))) || atl.defaultIssueType(types.issueTypes);
  if (!chosen) bad('That project has no issue type The Recall can use.');
  return store.saveSettings({ projectId, issueTypeId: chosen.id, issueTypeName: chosen.name });
});

define('issueTypes', async (p) => {
  const r = await atl.listIssueTypes(numId(String(p.projectId ?? ''), 'Jira project'));
  return r.ok ? r.issueTypes : bad(r.error);
});

define('sampleSetup', async () => {
  const [spaces, projects, confluence, settings] = await Promise.all([atl.listSpaces(), atl.listProjects(), atl.confluenceStatus(), store.getSettings()]);
  return {
    defaultProjectId: settings.projectId || null,
    spaces: spaces.ok ? spaces.spaces : [], spacesError: spaces.ok ? null : spaces.error,
    projects: projects.ok ? projects.projects : [], projectsError: projects.ok ? null : projects.error,
    confluence,
  };
});

define('loadSample', async (p, ctx) => sample.loadSample({ spaceId: numId(String(p.spaceId ?? ''), 'Confluence space'), projectId: numId(String(p.projectId ?? ''), 'Jira project') }, { actorId: ctx.actorId }));
define('breakProof', async (_p, ctx) => sample.breakProof({ actorId: ctx.actorId }));
define('removeSample', async () => sample.removeSample());

export const handler = resolver.getDefinitions();
