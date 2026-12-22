// All storage reads and writes. Nothing else imports @forge/kvs.
import { kvs, WhereConditions } from '@forge/kvs';

const MAX_ID_TRIES = 200;

// Tests swap in an in-memory backend with the same API.
let backend = kvs;
export function useBackend(b) { backend = b || kvs; }

export async function get(key) {
  return (await backend.get(key)) ?? null;
}

export async function put(key, value) {
  await backend.set(key, value);
  return value;
}

export async function remove(key) {
  await backend.delete(key);
}

// Writes only if the key is new. Returns true when this call created it.
export async function putIfAbsent(key, value) {
  try {
    await backend.set(key, value, { keyPolicy: 'FAIL_IF_EXISTS' });
    return true;
  } catch (e) {
    // A real failure (not "already exists") would leave the key missing: surface that.
    if ((await backend.get(key)) === undefined) throw e;
    return false;
  }
}

export async function list(prefix) {
  const out = [];
  let cursor;
  do {
    let q = backend.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    out.push(...page.results);
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

export async function listValues(prefix) {
  return (await list(prefix)).map((r) => r.value);
}

async function nextId(prefix, keyFor, value) {
  const existing = await list(keyFor(''));
  let n = existing.length + 1;
  for (let i = 0; i < MAX_ID_TRIES; i += 1, n += 1) {
    const id = `${prefix}${n}`;
    if (await putIfAbsent(keyFor(id), { ...value, id })) return id;
  }
  throw new Error('Could not create a new ID');
}

// ----- Claims -----
export const claimKey = (id) => `claim:${id}`;
export const getClaim = (id) => get(claimKey(id));
export const saveClaim = (claim) => put(claimKey(claim.id), claim);
export const listClaims = () => listValues('claim:');
export async function createClaim(value) {
  const id = await nextId('CLM-', (id) => claimKey(id), value);
  return { ...value, id };
}
export async function deleteClaim(id) {
  for (const prefix of [`place:${id}:`, `event:${id}:`]) {
    for (const r of await list(prefix)) await remove(r.key);
  }
  await remove(claimKey(id));
  await remove(`lock:recall:${id}`);
  await remove(`lock:tasks:${id}`);
}

// ----- Places -----
export const placeKey = (claimId, placeId) => `place:${claimId}:${placeId}`;
export const getPlace = (claimId, placeId) => get(placeKey(claimId, placeId));
export const savePlace = (place) => put(placeKey(place.claimId, place.id), place);
export const listPlaces = (claimId) => listValues(`place:${claimId}:`);
export async function createPlace(claimId, value) {
  const id = await nextId('P', (pid) => placeKey(claimId, pid), { ...value, claimId });
  return { ...value, claimId, id };
}
export async function deletePlace(claimId, placeId) {
  const place = await getPlace(claimId, placeId);
  if (place?.pageId) await remove(`usepage:${place.pageId}:${claimId}`);
  if (place?.taskKey) await remove(`task:${place.taskKey}`);
  await remove(placeKey(claimId, placeId));
}

// ----- Recalls -----
export const recallKey = (id) => `recall:${id}`;
export const getRecall = (id) => (id ? get(recallKey(id)) : null);
export const saveRecall = (recall) => put(recallKey(recall.id), recall);
export const listRecalls = () => listValues('recall:');
export async function createRecall(value) {
  const id = await nextId('RCL-', (id) => recallKey(id), value);
  return { ...value, id };
}

// ----- History -----
export async function addEvent(claimId, type, actorId, message, now = new Date().toISOString()) {
  const rand = Math.random().toString(36).slice(2, 8);
  await put(`event:${claimId}:${now}:${rand}`, { type, actorId: actorId || null, message, at: now });
}
export async function listEvents(claimId) {
  return (await listValues(`event:${claimId}:`)).sort((a, b) => (a.at < b.at ? 1 : -1));
}

// ----- Indexes from Confluence pages and Jira issues back to claims -----
export const indexProofPage = (pageId, claimId) => put(`proofpage:${pageId}:${claimId}`, true);
export const unindexProofPage = (pageId, claimId) => remove(`proofpage:${pageId}:${claimId}`);
export const indexProofIssue = (issueKey, claimId) => put(`proofissue:${issueKey}:${claimId}`, true);
export const unindexProofIssue = (issueKey, claimId) => remove(`proofissue:${issueKey}:${claimId}`);
export const indexUsePage = (pageId, claimId, placeId) => put(`usepage:${pageId}:${claimId}`, placeId);
export const usePageFor = (pageId, claimId) => get(`usepage:${pageId}:${claimId}`);

export async function claimsForProofPage(pageId) {
  return (await list(`proofpage:${pageId}:`)).map((r) => r.key.split(':')[2]);
}
export async function claimsForProofIssue(issueKey) {
  return (await list(`proofissue:${issueKey}:`)).map((r) => r.key.split(':')[2]);
}
export async function placesForPage(pageId) {
  return (await list(`usepage:${pageId}:`)).map((r) => ({ claimId: r.key.split(':')[2], placeId: r.value }));
}

export const getTask = (issueKey) => get(`task:${issueKey}`);
export const saveTask = (issueKey, value) => put(`task:${issueKey}`, value);
export const removeTask = (issueKey) => remove(`task:${issueKey}`);

// ----- Locks -----
export const takeLock = (name) => putIfAbsent(`lock:${name}`, true);
export const releaseLock = (name) => remove(`lock:${name}`);

// ----- Settings and sample data -----
export const getSettings = async () => (await get('settings')) || {};
export async function saveSettings(patch) {
  const next = { ...(await getSettings()), ...patch };
  await put('settings', next);
  return next;
}
export const getSample = () => get('sample');
export const saveSample = (value) => put('sample', value);
export const removeSample = () => remove('sample');
