// Product triggers and the hourly sweep. Handlers reload current data, never edit pages, and are
// safe to run twice or out of order.
import { service } from './service.js';

export async function onPageChanged(event) {
  const id = event?.content?.id ?? event?.page?.id;
  if (id === undefined || id === null) return;
  const trashed = /trashed/.test(String(event?.eventType || ''));
  const done = await service.onPageEvent(String(id), { trashed });
  if (done.errors) console.error('page event finished with errors:', done.errors);
}

export async function onIssueChanged(event) {
  const key = event?.issue?.key;
  if (!key) return;
  const done = await service.onIssueEvent(String(key));
  if (done.errors) console.error('issue event finished with errors:', done.errors);
}

export async function sweep() {
  const done = await service.sweep({ as: 'app' });
  console.log(`sweep checked ${done.claims} claims and ${done.places} places, ${done.errors} errors`);
}
