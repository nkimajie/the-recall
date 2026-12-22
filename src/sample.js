// Sample data loader and reset. Everything created here is recorded as sample data.
import * as realStore from './store.js';
import * as realAtl from './atlassian.js';
import { service as realService, UserError } from './service.js';

const fail = (message) => { throw new UserError(message); };

const BANNER = '<p><em>Sample data created by The Recall. Northwind Cloud is a fictional company.</em></p>';

export const SAMPLE_PAGES = [
  {
    key: 'metrics',
    title: 'Service metrics',
    storage: `${BANNER}<h2>Northwind Cloud service metrics</h2><p>Figures for the current quarter, maintained by the reliability team.</p>`
      + '<table><tbody><tr><th>Metric</th><th>Value</th></tr><tr><td>Monthly uptime</td><td>99.95%</td></tr>'
      + '<tr><td>Median response time</td><td>180 ms</td></tr><tr><td>Support first response</td><td>4 hours</td></tr></tbody></table>',
  },
  {
    key: 'compliance',
    title: 'Compliance status',
    storage: `${BANNER}<h2>Northwind Cloud compliance status</h2><p>SOC 2 Type II: valid</p><p>Report period: January to December. Owner: Security team.</p>`,
  },
  {
    key: 'pricing',
    title: 'Pricing page copy',
    storage: `${BANNER}<h2>Pricing</h2><p>Simple plans for growing teams.</p><p>Every plan includes 99.9% uptime.</p><p>Cancel any time.</p>`,
  },
  {
    key: 'pitch',
    title: 'Enterprise sales pitch',
    storage: `${BANNER}<h2>Why Northwind Cloud</h2><p>Trusted by teams who need 99.9% uptime.</p><p>Dedicated support and a named success manager.</p>`,
  },
  {
    key: 'faq',
    title: 'Security FAQ',
    storage: `${BANNER}<h2>Security FAQ</h2><p><strong>Is Northwind Cloud secure and reliable?</strong></p><p>We're SOC 2 certified and guarantee an uptime of 99.9%.</p>`,
  },
  {
    key: 'contoso',
    title: 'Customer proposal: Contoso',
    storage: `${BANNER}<h2>Proposal for Contoso</h2><p>Service levels</p><p>Northwind commits to 99.9% uptime.</p><p>Pricing as agreed with Contoso procurement.</p>`,
  },
];

export const SAMPLE_EXTERNAL = [
  { title: 'Public website pricing page', url: 'https://example.com/pricing', quote: 'Every plan includes 99.9% uptime.' },
  { title: 'Q4 sales deck', url: 'https://example.com/deck', quote: 'Slide 4: 99.9% uptime, guaranteed.' },
];

export function createSample({ store = realStore, atl = realAtl, service = realService, now = () => new Date().toISOString() } = {}) {
  async function createSamplePage(spaceId, page) {
    const base = `${page.title} (sample)`;
    for (let n = 1; n <= 5; n += 1) {
      const title = n === 1 ? base : `${base} ${n}`;
      const r = await atl.createPage({ spaceId, title, storage: page.storage });
      if (r.ok) return r.page;
      // A page with that title may already exist in the space: try the next title.
      if (r.status !== 400 && r.status !== 409) fail(`Couldn't create the sample page "${title}": ${r.detail || r.error}`);
    }
    return fail(`Couldn't create the sample page "${base}". Pages with that title already exist.`);
  }

  async function loadSample({ spaceId, projectId } = {}, { actorId } = {}) {
    const space = String(spaceId || '').trim();
    const project = String(projectId || '').trim();
    if (!/^\d{1,20}$/.test(space)) fail('Choose a Confluence space for the sample pages.');
    if (!/^\d{1,18}$/.test(project)) fail('Choose a Jira project for the sample recall tasks.');
    if (!await store.takeLock('sample')) {
      const existing = await store.getSample();
      return { already: true, sample: existing, message: existing?.loading ? 'Sample data is still loading.' : 'Sample data is already loaded.' };
    }
    const sample = { loading: true, spaceId: space, projectId: project, pages: {}, claimIds: [], createdBy: actorId, createdAt: now() };
    await store.saveSample(sample);
    try {
      const types = await atl.listIssueTypes(project);
      const issueType = types.ok ? atl.defaultIssueType(types.issueTypes) : null;
      if (!issueType) fail("Can't read issue types in that Jira project. Choose a project you can create tasks in.");

      for (const page of SAMPLE_PAGES) {
        const created = await createSamplePage(space, page);
        sample.pages[page.key] = { id: created.id, title: created.title, url: created.url };
        await store.saveSample(sample);
      }
      await store.saveSettings({ projectId: project, issueTypeId: issueType.id, issueTypeName: issueType.name });

      const uptime = await service.createClaim({
        text: '99.9% uptime', variants: ['uptime of 99.9%'], ownerId: actorId, sample: true,
        proof: { type: 'page_number', pageId: sample.pages.metrics.id, label: 'Monthly uptime', operator: '>=', target: 99.9 },
      }, actorId);
      sample.claimIds.push(uptime.id);
      await store.saveSample(sample);
      const soc2 = await service.createClaim({
        text: 'SOC 2 certified', variants: [], ownerId: actorId, sample: true,
        proof: { type: 'page_text', pageId: sample.pages.compliance.id, text: 'SOC 2 Type II: valid' },
      }, actorId);
      sample.claimIds.push(soc2.id);
      await store.saveSample(sample);

      // Register sample pages directly by ID. Search indexing can lag behind new pages.
      for (const key of ['pricing', 'pitch', 'faq', 'contoso']) {
        await service.addPagePlace(uptime, sample.pages[key].id, actorId, actorId, { sample: true });
      }
      for (const ext of SAMPLE_EXTERNAL) {
        await service.addExternalPlace(uptime.id, { ...ext, ownerId: actorId }, actorId, { sample: true });
      }
      await service.addPagePlace(soc2, sample.pages.faq.id, actorId, actorId, { sample: true });

      sample.loading = false;
      sample.loadedAt = now();
      await store.saveSample(sample);
      return { loaded: true, sample };
    } catch (e) {
      sample.loading = false;
      sample.failed = e.message;
      await store.saveSample(sample);
      throw e;
    }
  }

  // Changes Monthly uptime to 99.5% as the user, then runs the check.
  async function breakProof({ actorId } = {}) {
    const sample = await store.getSample();
    if (!sample?.pages?.metrics) fail('Load the sample data first.');
    const r = await atl.getPage(sample.pages.metrics.id, 'user');
    if (!r.ok) fail(`Can't open the sample "Service metrics" page: ${r.error}`);
    const before = r.page.storage;
    const after = before.replace(/(<td>\s*Monthly uptime\s*<\/td>\s*<td>)\s*99\.95%\s*(<\/td>)/i, '$199.5%$2');
    if (after !== before) {
      const u = await atl.updatePage(r.page, after, 'Monthly uptime dropped to 99.5% (sample data)');
      if (!u.ok) fail(`Couldn't update the sample "Service metrics" page: ${u.error}`);
    }
    const claim = sample.claimIds?.[0] && await service.recheckAll(sample.claimIds[0], { as: 'user', actorId });
    return { changed: after !== before, claim };
  }

  // Deletes only what the app recorded as sample data. Jira tasks are listed for the user to delete.
  async function removeSample() {
    const sample = await store.getSample();
    if (!sample) {
      await store.releaseLock('sample');
      return { removed: true, tasks: [], pageErrors: [] };
    }
    const tasks = [];
    const claimIds = new Set(sample.claimIds || []);
    for (const c of await store.listClaims()) if (c.sample) claimIds.add(c.id);
    for (const id of claimIds) {
      const claim = await store.getClaim(id);
      if (!claim) continue;
      for (const p of await store.listPlaces(id)) if (p.taskKey) tasks.push(p.taskKey);
      if (claim.recallId) {
        const recall = await store.getRecall(claim.recallId);
        if (recall) await store.remove(store.recallKey(recall.id));
      }
      if (claim.proof?.pageId) await store.unindexProofPage(claim.proof.pageId, id);
      if (claim.proof?.issueKey) await store.unindexProofIssue(claim.proof.issueKey, id);
      for (const p of await store.listPlaces(id)) await store.deletePlace(id, p.id);
      await store.deleteClaim(id);
    }
    for (const r of await store.listRecalls()) if (claimIds.has(r.claimId)) await store.remove(store.recallKey(r.id));
    const pageErrors = [];
    for (const page of Object.values(sample.pages || {})) {
      const r = await atl.deletePage(page.id);
      if (!r.ok) pageErrors.push({ title: page.title, url: page.url, error: r.error });
    }
    await store.removeSample();
    await store.releaseLock('sample');
    return { removed: true, tasks, pageErrors };
  }

  return { loadSample, breakProof, removeSample };
}

export const sample = createSample();
