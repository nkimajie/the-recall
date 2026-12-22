// End-to-end tests of the recall flow with in-memory storage and a fake Jira and Confluence.
import { test } from 'node:test';
import a from 'node:assert/strict';
import * as store from '../src/store.js';
import * as realAtl from '../src/atlassian.js';
import { createService } from '../src/service.js';
import { createSample } from '../src/sample.js';
import { createViews } from '../src/views.js';
import { matchClaims } from '../src/actions.js';

function fakeKvs() {
  const data = new Map();
  return {
    data,
    async get(k) { return data.has(k) ? structuredClone(data.get(k)) : undefined; },
    async set(k, v, opts) {
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && data.has(k)) { const e = new Error('exists'); e.code = 'KEY_ALREADY_EXISTS'; throw e; }
      data.set(k, structuredClone(v));
    },
    async delete(k) { data.delete(k); },
    query() {
      let prefix = '', limit = 100, cursor = 0;
      const q = {
        where(_p, clause) { prefix = clause.values[0]; return q; },
        limit(n) { limit = n; return q; },
        cursor(c) { cursor = Number(c); return q; },
        async getMany() {
          const keys = [...data.keys()].filter((k) => k.startsWith(prefix)).sort();
          const slice = keys.slice(cursor, cursor + limit);
          const next = cursor + limit < keys.length ? String(cursor + limit) : undefined;
          return { results: slice.map((key) => ({ key, value: structuredClone(data.get(key)) })), nextCursor: next };
        },
      };
      return q;
    },
  };
}

function fakeAtl() {
  const pages = new Map();
  const issues = new Map();
  const comments = [];
  const hidden = new Set();
  let pageSeq = 1000, issueSeq = 0;
  const unassignable = new Set();
  const atl = {
    pages, issues, comments, hidden, unassignable, bulkCalls: 0,
    isIssueKey: realAtl.isIssueKey, isPageId: realAtl.isPageId, defaultIssueType: realAtl.defaultIssueType,
    async getPage(id) {
      const p = pages.get(id);
      if (!p) return { ok: false, status: 404, error: 'Not found in Confluence, or no permission to see it' };
      return { ok: true, page: { ...p, url: `https://x.atlassian.net/wiki/pages/${id}` } };
    },
    async visiblePageIds(ids) { return new Set(ids.filter((id) => pages.has(id) && !hidden.has(id))); },
    async searchPages(phrase) { return { ok: true, pages: [...pages.values()].filter((p) => p.storage.includes(phrase)).map((p) => ({ id: p.id, title: p.title })) }; },
    async listSpaces() { return { ok: true, spaces: [{ id: '1', key: 'MKT', name: 'Marketing' }] }; },
    async confluenceStatus() { return { connected: true }; },
    async createPage({ spaceId, title, storage }) {
      if ([...pages.values()].some((p) => p.title === title)) return { ok: false, status: 400, error: 'exists' };
      const id = String(pageSeq += 1);
      pages.set(id, { id, title, spaceId, storage, status: 'current', version: 1, ownerId: 'u-owner', authorId: 'u-owner', lastEditorId: 'u-owner' });
      return { ok: true, page: { id, title, url: `https://x.atlassian.net/wiki/pages/${id}` } };
    },
    async updatePage(page, storage) { const p = pages.get(page.id); p.storage = storage; p.version += 1; return { ok: true }; },
    async deletePage(id) { pages.delete(id); return { ok: true }; },
    async getIssue(key) {
      const i = issues.get(key);
      return i ? { ok: true, issue: { key, status: i.done ? 'Done' : 'To Do', done: i.done } } : { ok: false, status: 404, error: 'nf' };
    },
    async listProjects() { return { ok: true, projects: [{ id: '10000', key: 'MKT', name: 'Marketing' }] }; },
    async listIssueTypes() { return { ok: true, issueTypes: [{ id: '1', name: 'Epic' }, { id: '2', name: 'Task' }] }; },
    async createIssues(list) {
      atl.bulkCalls += 1;
      await new Promise((r) => setTimeout(r, 5));
      return list.map((fields) => {
        if (fields.assignee && unassignable.has(fields.assignee.accountId)) return { ok: false, error: 'assignee: cannot be assigned', assigneeProblem: true };
        issueSeq += 1;
        const key = `MKT-${issueSeq}`;
        issues.set(key, { fields, done: false });
        return { ok: true, key, id: String(issueSeq) };
      });
    },
    async addComment(key, body) { comments.push({ key, body }); return { ok: true }; },
    async getUserName() { return 'Sam Owner'; },
  };
  return atl;
}

function setup() {
  const kv = fakeKvs();
  store.useBackend(kv);
  const atl = fakeAtl();
  let t = Date.parse('2026-12-22T15:00:00Z');
  const now = () => new Date(t += 1000).toISOString();
  const service = createService({ store, atl, now });
  const sample = createSample({ store, atl, service, now });
  const views = createViews({ store, atl });
  return { kv, atl, service, sample, views };
}

const editPage = (atl, id, from, to) => { const p = atl.pages.get(id); p.storage = p.storage.replace(from, to); p.version += 1; p.lastEditorId = 'u-editor'; };

test('sample data loads once, and breaking the proof turns the claim red with six places', async () => {
  const { service, sample, views, atl } = setup();
  const first = await sample.loadSample({ spaceId: '1', projectId: '10000' }, { actorId: 'u-me' });
  a.ok(first.loaded);
  const second = await sample.loadSample({ spaceId: '1', projectId: '10000' }, { actorId: 'u-me' });
  a.ok(second.already);
  a.equal(atl.pages.size, 6);
  let center = await views.center();
  a.equal(center.claims.length, 2);
  a.deepEqual(center.claims.map((c) => c.state), ['TRUE', 'TRUE']);
  a.ok(center.sample.canBreak);

  const broken = await sample.breakProof({ actorId: 'u-me' });
  a.equal(broken.claim.state, 'FALSE');
  a.equal(broken.claim.reason, 'Monthly uptime is 99.5; the claim needs >= 99.9');
  const detail = await views.claimDetail(broken.claim.id);
  a.equal(detail.places.length, 6);
  a.equal(detail.places.filter((p) => p.kind === 'page').every((p) => p.quote && p.quote.includes('99.9')), true);
  center = await views.center();
  a.equal(center.claims[0].state, 'FALSE');
  a.equal(center.stats.falseCount, 1);
  a.equal(center.stats.placesToFix, 6);
  a.equal(center.sample.canBreak, false);
  await service.sweep({ as: 'app' });
  a.equal((await views.center()).claims[0].state, 'FALSE');
});

test('recall: exactly six tasks on a double click, verified fixes, closed-but-still-there, close', async () => {
  const { service, sample, views, atl } = setup();
  await sample.loadSample({ spaceId: '1', projectId: '10000' }, { actorId: 'u-me' });
  const { claim } = await sample.breakProof({ actorId: 'u-me' });
  const input = { replacement: '99.5% uptime', projectId: '10000' };
  const [r1, r2] = await Promise.all([
    service.startRecall(claim.id, input, { actorId: 'u-me' }),
    service.startRecall(claim.id, input, { actorId: 'u-me' }),
  ]);
  a.equal([r1, r2].filter((r) => r.started).length, 1);
  a.equal([r1, r2].filter((r) => r.already).length, 1);
  a.equal(atl.issues.size, 6);
  const again = await service.startRecall(claim.id, input, { actorId: 'u-me' });
  a.ok(again.already);
  a.equal(atl.issues.size, 6);

  let d = await views.claimDetail(claim.id);
  a.equal(d.claim.state, 'RECALLING');
  a.deepEqual(d.progress, { fixed: 0, total: 6, complete: false });
  a.ok(d.places.every((p) => p.taskKey));
  const summary = [...atl.issues.values()].map((i) => i.fields.summary);
  a.ok(summary.includes('Replace "99.9% uptime" on Pricing page copy (sample)'));

  // Fixing a page turns its card green.
  const pricing = d.places.find((p) => p.title.startsWith('Pricing'));
  editPage(atl, pricing.pageId, 'Every plan includes 99.9% uptime.', 'Every plan includes 99.5% uptime.');
  await service.onPageEvent(pricing.pageId);
  await service.onPageEvent(pricing.pageId); // events can arrive twice
  d = await views.claimDetail(claim.id);
  const fixed = d.places.find((p) => p.id === pricing.id);
  a.equal(fixed.state, 'FIXED_VERIFIED');
  a.equal(fixed.fixedBy, 'u-editor');

  // Closing a task without fixing the page does not count.
  const pitch = d.places.find((p) => p.title.startsWith('Enterprise'));
  atl.issues.get(pitch.taskKey).done = true;
  await service.onIssueEvent(pitch.taskKey);
  await service.onIssueEvent(pitch.taskKey);
  d = await views.claimDetail(claim.id);
  a.equal(d.places.find((p) => p.id === pitch.id).state, 'DONE_BUT_STILL_THERE');
  a.equal(atl.comments.filter((c) => c.key === pitch.taskKey).length, 1);

  // The claim coming back on a fixed page reopens it.
  editPage(atl, pricing.pageId, '99.5% uptime', '99.9% uptime');
  await service.onPageEvent(pricing.pageId);
  a.equal((await views.claimDetail(claim.id)).places.find((p) => p.id === pricing.id).state, 'OPEN');
  editPage(atl, pricing.pageId, '99.9% uptime', '99.5% uptime');
  await service.onPageEvent(pricing.pageId);

  // An outside place can't be fixed without a link or note.
  const site = d.places.find((p) => p.kind === 'external');
  await a.rejects(service.confirmExternal(claim.id, site.id, '', 'u-me'), /link or a note/);
  await a.rejects(service.confirmExternal(claim.id, site.id, 'http://example.com/pricing', 'u-me'), /https/);

  // Can't close with places left.
  await a.rejects(service.closeRecall(claim.id, 'u-me'), /still need fixing/);

  // Fix everything else.
  await service.confirmExternal(claim.id, site.id, 'https://example.com/pricing (updated)', 'u-me');
  const deck = d.places.filter((p) => p.kind === 'external')[1];
  await service.confirmExternal(claim.id, deck.id, 'Deck v5 uploaded to the sales drive', 'u-me');
  for (const p of d.places.filter((x) => x.kind === 'page' && x.id !== pricing.id)) {
    const page = atl.pages.get(p.pageId);
    page.storage = page.storage.replace('99.9% uptime', '99.5% uptime').replace('uptime of 99.9%', 'uptime of 99.5%');
    await service.onPageEvent(p.pageId);
  }
  d = await views.claimDetail(claim.id);
  a.deepEqual(d.progress, { fixed: 6, total: 6, complete: true });
  a.equal(d.places.filter((p) => p.state === 'FIXED_CONFIRMED').length, 2);
  a.equal(d.places.filter((p) => p.state === 'FIXED_VERIFIED').length, 4);

  const closed = await service.closeRecall(claim.id, 'u-me');
  a.ok(closed.closed);
  a.equal(closed.summary.verified, 4);
  a.equal(closed.summary.confirmed, 2);
  d = await views.claimDetail(claim.id);
  a.equal(d.claim.state, 'RETIRED');
  a.equal(d.recall.state, 'CLOSED');
  a.ok(d.events.length > 5);
});

test('deleting the proof label gives "Can\'t verify", not "No longer true"', async () => {
  const { service, sample, atl } = setup();
  await sample.loadSample({ spaceId: '1', projectId: '10000' }, { actorId: 'u-me' });
  const s = await store.getSample();
  editPage(atl, s.pages.metrics.id, 'Monthly uptime', 'Uptime this month');
  const c = await service.recheckClaim(s.claimIds[0]);
  a.equal(c.state, 'UNKNOWN');
  a.match(c.reason, /was not found/);
  // UNKNOWN never starts a recall from Rovo, and needs a reason in the UI.
  await a.rejects(service.startRecall(c.id, { replacement: 'x uptime', projectId: '10000' }, { actorId: 'u', source: 'rovo' }), /no longer true/);
  await a.rejects(service.startRecall(c.id, { replacement: 'x uptime', projectId: '10000' }, { actorId: 'u' }), /reason/);
  // A proof page that can't be read is UNKNOWN too.
  atl.pages.delete(s.pages.compliance.id);
  a.equal((await service.recheckClaim(s.claimIds[1])).state, 'UNKNOWN');
});

test('owners who cannot be assigned get unassigned tasks; failures can be retried', async () => {
  const { service, sample, atl, views } = setup();
  await sample.loadSample({ spaceId: '1', projectId: '10000' }, { actorId: 'u-me' });
  const { claim } = await sample.breakProof({ actorId: 'u-me' });
  atl.unassignable.add('u-me');
  const r = await service.startRecall(claim.id, { remove: true, projectId: '10000' }, { actorId: 'u-me' });
  a.ok(r.started);
  a.equal(r.tasksCreated, 6);
  a.equal(r.unassigned, 6);
  a.ok([...atl.issues.values()].every((i) => !i.fields.assignee));
  a.ok([...atl.issues.values()][0].fields.summary.startsWith('Remove "99.9% uptime" from'));
  const d = await views.claimDetail(claim.id);
  a.equal(d.missingTasks, 0);
  const retry = await service.createTasks(claim.id);
  a.equal(retry.created, 0);
  a.equal(atl.issues.size, 6);
});

test('restricted pages show no title or quote', async () => {
  const { sample, views, atl } = setup();
  await sample.loadSample({ spaceId: '1', projectId: '10000' }, { actorId: 'u-me' });
  const s = await store.getSample();
  atl.hidden.add(s.pages.pricing.id);
  atl.hidden.add(s.pages.metrics.id);
  const d = await views.claimDetail(s.claimIds[0]);
  const p = d.places.find((x) => x.pageId === undefined && x.restricted);
  a.ok(p);
  a.equal(p.title, 'Restricted page');
  a.equal(p.quote, null);
  a.equal(p.url, null);
  a.equal(d.claim.proof.title, 'Restricted page');
  a.doesNotMatch(d.claim.reason, /Monthly uptime is/);
  a.ok(!JSON.stringify(d).includes('Pricing page copy'));
  a.ok(!JSON.stringify(d).includes('Simple plans'));
});

test('remove sample data deletes only samples and lists the Jira tasks', async () => {
  const { service, sample, atl } = setup();
  await sample.loadSample({ spaceId: '1', projectId: '10000' }, { actorId: 'u-me' });
  atl.pages.set('77', { id: '77', title: 'Real page', storage: '<p>Our 99.9% uptime</p>', status: 'current', version: 1 });
  const { claim } = await sample.breakProof({ actorId: 'u-me' });
  await service.startRecall(claim.id, { replacement: '99.5% uptime', projectId: '10000' }, { actorId: 'u-me' });
  const r = await sample.removeSample();
  a.equal(r.tasks.length, 6);
  a.equal(atl.pages.size, 1);
  a.ok(atl.pages.has('77'));
  a.deepEqual(await store.listClaims(), []);
  const again = await sample.loadSample({ spaceId: '1', projectId: '10000' }, { actorId: 'u-me' });
  a.ok(again.loaded);
});

test('finding places confirms each page and skips the proof page', async () => {
  const { service, sample, atl } = setup();
  await sample.loadSample({ spaceId: '1', projectId: '10000' }, { actorId: 'u-me' });
  const s = await store.getSample();
  atl.pages.set('88', { id: '88', title: 'Blog draft', storage: '<p>Now with 99.9% uptime!</p>', status: 'current', version: 1, ownerId: 'u-blog' });
  atl.pages.set('89', { id: '89', title: 'Near miss', storage: '<p>We hit 99.95% uptime</p>', status: 'current', version: 1 });
  const r = await service.findPlaces(s.claimIds[0]);
  const blog = r.candidates.find((c) => c.pageId === '88');
  a.ok(blog);
  a.equal(blog.ownerId, 'u-blog');
  a.ok(!r.candidates.some((c) => c.pageId === '89'));
  a.ok(!r.candidates.some((c) => c.pageId === s.pages.metrics.id));
  a.equal(r.candidates.filter((c) => c.alreadyAdded).length, 4);
  await a.rejects(service.addPageByLink(s.claimIds[0], 'https://x.atlassian.net/wiki/spaces/M/pages/89/Near', null, 'u-me'), /doesn't contain/);
  const added = await service.addPageByLink(s.claimIds[0], 'https://x.atlassian.net/wiki/spaces/M/pages/88/Blog', null, 'u-me');
  a.ok(added.placeId);
  await a.rejects(service.addExternalPlace(s.claimIds[0], { title: 'Site', url: 'http://example.com', ownerId: 'u' }, 'u'), /https/);
});

test('proof that becomes true again during a recall needs a person to decide', async () => {
  const { service, sample, atl, views } = setup();
  await sample.loadSample({ spaceId: '1', projectId: '10000' }, { actorId: 'u-me' });
  const { claim } = await sample.breakProof({ actorId: 'u-me' });
  await service.startRecall(claim.id, { replacement: '99.5% uptime', projectId: '10000' }, { actorId: 'u-me' });
  const s = await store.getSample();
  editPage(atl, s.pages.metrics.id, '99.5%', '99.97%');
  await service.onPageEvent(s.pages.metrics.id);
  const d = await views.claimDetail(claim.id);
  a.equal(d.claim.state, 'RECALLING');
  a.equal(d.claim.trueAgain, true);
  await service.keepRecalling(claim.id, 'u-me');
  a.equal((await views.claimDetail(claim.id)).claim.trueAgain, false);
  const c = await service.cancelRecall(claim.id, 'u-me');
  a.equal(c.tasks.length, 6);
  a.equal((await store.getClaim(claim.id)).state, 'TRUE');
});

test('Rovo matching: whole sentences, partial names and untracked claims', async () => {
  const { sample } = setup();
  await sample.loadSample({ spaceId: '1', projectId: '10000' }, { actorId: 'u-me' });
  const m1 = await matchClaims('Can I still say we have 99.9% uptime?');
  a.equal(m1.match, 'exact');
  a.equal(m1.claims[0].text, '99.9% uptime');
  const m2 = await matchClaims('SOC 2');
  a.equal(m2.match, 'partial');
  a.equal(m2.claims[0].text, 'SOC 2 certified');
  const m3 = await matchClaims('We offer 24/7 phone support');
  a.equal(m3.match, 'none');
  const m4 = await matchClaims("We're SOC 2 certified with an uptime of 99.9%");
  a.equal(m4.claims.length, 2);
});
