// All Jira and Confluence calls. Every URL is built with the `route` tag.
// `as` is 'user' for anything a person clicks, 'app' for triggers, the sweep and background checks.
import { asApp, asUser, route } from '@forge/api';

const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,19}-\d{1,9}$/;
const PAGE_ID = /^\d{1,20}$/;

export const isIssueKey = (k) => typeof k === 'string' && ISSUE_KEY.test(k);
export const isPageId = (id) => typeof id === 'string' && PAGE_ID.test(id);

function client(as) {
  return as === 'app' ? asApp() : asUser();
}

function describeStatus(status, product) {
  if (status === 401) return `${product} isn't connected, or the app has no access`;
  if (status === 403) return `No permission to open it in ${product}`;
  if (status === 404) return `Not found in ${product}, or no permission to see it`;
  if (status === 429) return `${product} is busy (rate limited). Try again shortly`;
  if (status >= 500) return `${product} had a server error (${status})`;
  return `${product} answered ${status}`;
}

// Retries once on 429 or 5xx, then reports the failure.
async function call(as, product, path, options = {}) {
  const request = (p, o) => (product === 'Jira' ? client(as).requestJira(p, o) : client(as).requestConfluence(p, o));
  const opts = {
    ...options,
    headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) },
  };
  let res;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      res = await request(path, opts);
    } catch (e) {
      if (attempt === 1) return { ok: false, status: 0, error: `${product} could not be reached` };
      continue;
    }
    if (res.status !== 429 && res.status < 500) break;
    if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
  }
  let data = null;
  if (res.status !== 204) {
    const raw = await res.text();
    try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  }
  if (!res.ok) return { ok: false, status: res.status, data, error: describeStatus(res.status, product) };
  return { ok: true, status: res.status, data };
}

const jira = (as, path, options) => call(as, 'Jira', path, options);
const conf = (as, path, options) => call(as, 'Confluence', path, options);

// ---------- Confluence ----------

function pageUrl(data, base) {
  const webui = data?._links?.webui;
  const b = data?._links?.base || base || '';
  return webui ? `${b}${webui}` : null;
}

export async function getPage(pageId, as = 'user') {
  if (!isPageId(pageId)) return { ok: false, status: 400, error: 'Not a valid page ID' };
  const r = await conf(as, route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
  if (!r.ok) return r;
  const d = r.data;
  return {
    ok: true,
    page: {
      id: String(d.id),
      title: d.title,
      status: d.status,
      spaceId: d.spaceId ? String(d.spaceId) : null,
      version: d.version?.number ?? null,
      lastEditorId: d.version?.authorId || null,
      ownerId: d.ownerId || null,
      authorId: d.authorId || null,
      url: pageUrl(d),
      storage: d.body?.storage?.value ?? '',
    },
  };
}

// Returns the set of page IDs this user can open. Never throws.
export async function visiblePageIds(pageIds) {
  const ids = [...new Set(pageIds.filter(isPageId))];
  const visible = new Set();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const r = await conf('user', route`/wiki/api/v2/pages?id=${chunk.join(',')}&limit=${String(chunk.length)}`);
    if (!r.ok) {
      // Fall back to one call per page so one bad ID can't hide the rest.
      for (const id of chunk) {
        const one = await conf('user', route`/wiki/api/v2/pages/${id}`);
        if (one.ok) visible.add(id);
      }
      continue;
    }
    for (const p of r.data?.results || []) visible.add(String(p.id));
  }
  return visible;
}

// Finds pages that may contain the phrase. Results must still be confirmed with findWording,
// so quotes and backslashes are dropped from the search text rather than escaped twice.
export function phraseCql(phrase) {
  const clean = String(phrase).replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim();
  return `type=page AND text ~ "\\"${clean}\\""`;
}

export async function searchPages(phrase, as = 'user', limit = 25) {
  const cql = phraseCql(phrase);
  const r = await conf(as, route`/wiki/rest/api/search?cql=${cql}&limit=${String(limit)}`);
  if (!r.ok) return r;
  const base = r.data?._links?.base;
  const pages = (r.data?.results || [])
    .filter((x) => x.content?.id && x.content?.type === 'page')
    .map((x) => ({ id: String(x.content.id), title: x.content.title || x.title, url: pageUrl(x.content, base) }));
  return { ok: true, pages };
}

export async function listSpaces() {
  const r = await conf('user', route`/wiki/api/v2/spaces?limit=${'100'}&status=${'current'}`);
  if (!r.ok) return r;
  return { ok: true, spaces: (r.data?.results || []).map((s) => ({ id: String(s.id), key: s.key, name: s.name, type: s.type })) };
}

export async function confluenceStatus() {
  const r = await conf('app', route`/wiki/api/v2/spaces?limit=${'1'}`);
  return r.ok ? { connected: true } : { connected: false, status: r.status, error: r.error };
}

export async function createPage({ spaceId, title, storage }) {
  const r = await conf('user', route`/wiki/api/v2/pages`, {
    method: 'POST',
    body: JSON.stringify({ spaceId, status: 'current', title, body: { representation: 'storage', value: storage } }),
  });
  if (!r.ok) return { ...r, detail: r.data?.errors?.[0]?.title || r.data?.message || null };
  return { ok: true, page: { id: String(r.data.id), title: r.data.title, url: pageUrl(r.data) } };
}

export async function updatePage(page, storage, message) {
  const r = await conf('user', route`/wiki/api/v2/pages/${page.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      id: page.id,
      status: 'current',
      title: page.title,
      body: { representation: 'storage', value: storage },
      version: { number: page.version + 1, message: message || 'Updated by The Recall' },
    }),
  });
  return r.ok ? { ok: true } : r;
}

export async function deletePage(pageId) {
  if (!isPageId(pageId)) return { ok: false, error: 'Not a valid page ID' };
  const r = await conf('user', route`/wiki/api/v2/pages/${pageId}`, { method: 'DELETE' });
  return r.ok || r.status === 404 ? { ok: true } : r;
}

// ---------- Jira ----------

export async function getIssue(issueKey, as = 'user') {
  if (!isIssueKey(issueKey)) return { ok: false, status: 400, error: 'Not a valid issue key' };
  const r = await jira(as, route`/rest/api/3/issue/${issueKey}?fields=${'status,summary,assignee'}`);
  if (!r.ok) return r;
  const f = r.data?.fields || {};
  return {
    ok: true,
    issue: {
      key: r.data.key,
      summary: f.summary,
      status: f.status?.name || 'Unknown',
      done: f.status?.statusCategory?.key === 'done',
      assigneeId: f.assignee?.accountId || null,
    },
  };
}

export async function listProjects() {
  const r = await jira('user', route`/rest/api/3/project/search?maxResults=${'100'}&orderBy=${'name'}`);
  if (!r.ok) return r;
  return { ok: true, projects: (r.data?.values || []).map((p) => ({ id: String(p.id), key: p.key, name: p.name })) };
}

export async function listIssueTypes(projectId) {
  const r = await jira('user', route`/rest/api/3/issue/createmeta/${projectId}/issuetypes`);
  if (!r.ok) return r;
  const types = (r.data?.issueTypes || r.data?.values || [])
    .filter((t) => !t.subtask)
    .map((t) => ({ id: String(t.id), name: t.name }));
  return { ok: true, issueTypes: types };
}

export function defaultIssueType(types) {
  return types.find((t) => /^task$/i.test(t.name)) || types.find((t) => !/epic/i.test(t.name)) || types[0] || null;
}

function issueErrorText(e) {
  const errs = e?.elementErrors?.errors || e?.errors || {};
  const msgs = e?.elementErrors?.errorMessages || e?.errorMessages || [];
  return [...Object.entries(errs).map(([k, v]) => `${k}: ${v}`), ...msgs].join('; ') || 'Jira refused this task';
}

// Creates issues in bulk as the user. Returns one result per input, in order.
export async function createIssues(fieldsList) {
  const results = new Array(fieldsList.length).fill(null);
  for (let start = 0; start < fieldsList.length; start += 50) {
    const chunk = fieldsList.slice(start, start + 50);
    const r = await jira('user', route`/rest/api/3/issue/bulk`, {
      method: 'POST',
      body: JSON.stringify({ issueUpdates: chunk.map((fields) => ({ fields })) }),
    });
    const issues = r.data?.issues || [];
    const errors = r.data?.errors || [];
    if (!r.ok && !issues.length && !errors.length) {
      // Bulk endpoint failed outright: fall back to one at a time.
      for (let i = 0; i < chunk.length; i += 1) results[start + i] = await createIssue(chunk[i]);
      continue;
    }
    const failed = new Map(errors.map((e) => [e.failedElementNumber, e]));
    let next = 0;
    for (let i = 0; i < chunk.length; i += 1) {
      if (failed.has(i)) {
        const e = failed.get(i);
        results[start + i] = { ok: false, error: issueErrorText(e), assigneeProblem: Boolean(e?.elementErrors?.errors?.assignee) };
      } else if (issues[next]) {
        results[start + i] = { ok: true, key: issues[next].key, id: issues[next].id };
        next += 1;
      } else {
        results[start + i] = { ok: false, error: 'Jira did not confirm this task' };
      }
    }
  }
  return results;
}

export async function createIssue(fields) {
  const r = await jira('user', route`/rest/api/3/issue`, { method: 'POST', body: JSON.stringify({ fields }) });
  if (r.ok) return { ok: true, key: r.data.key, id: r.data.id };
  return { ok: false, error: issueErrorText(r.data) || r.error, assigneeProblem: Boolean(r.data?.errors?.assignee) };
}

export async function addComment(issueKey, adfBody) {
  if (!isIssueKey(issueKey)) return { ok: false };
  const r = await jira('app', route`/rest/api/3/issue/${issueKey}/comment`, { method: 'POST', body: JSON.stringify({ body: adfBody }) });
  return r.ok ? { ok: true } : r;
}

export async function getUserName(accountId) {
  if (!accountId || !/^[\w:-]{1,128}$/.test(accountId)) return null;
  const r = await jira('app', route`/rest/api/3/user?accountId=${accountId}`);
  return r.ok ? r.data?.displayName || null : null;
}
