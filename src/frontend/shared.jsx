// State labels, colours, date formatting and small shared pieces for every screen.
import React from 'react';
import { Box, Inline, Lozenge, Text, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';

export const CLAIM_STATE = {
  TRUE: { label: 'Still true', appearance: 'success' },
  FALSE: { label: 'No longer true', appearance: 'removed' },
  UNKNOWN: { label: "Can't verify", appearance: 'moved' },
  RECALLING: { label: 'Being recalled', appearance: 'inprogress' },
  RETIRED: { label: 'Retired', appearance: 'default' },
};

export const PLACE_STATE = {
  OPEN: { label: 'Needs fixing', appearance: 'removed', border: 'color.border.danger' },
  DONE_BUT_STILL_THERE: { label: 'Task closed, claim still there', appearance: 'removed', border: 'color.border.danger' },
  FIXED_VERIFIED: { label: 'Fixed, checked by The Recall', appearance: 'success', border: 'color.border.success' },
  FIXED_CONFIRMED: { label: 'Fixed, confirmed by a person', appearance: 'success', border: 'color.border.success' },
  UNKNOWN: { label: "Can't verify", appearance: 'moved', border: 'color.border.warning' },
  EXCLUDED: { label: 'Not a real use', appearance: 'default', border: 'color.border' },
};

// Before a recall, a place that still has the claim is simply "in use" unless the claim is false.
export function placeDisplay(place, claimState) {
  if (place.state === 'OPEN' && (claimState === 'TRUE' || claimState === 'UNKNOWN')) {
    return { label: 'In use', appearance: 'default', border: 'color.border' };
  }
  if (place.state === 'OPEN' && claimState === 'RETIRED') return { label: 'Still uses the claim', appearance: 'removed', border: 'color.border.danger' };
  if (place.state === 'FIXED_VERIFIED' && claimState !== 'RECALLING' && claimState !== 'RETIRED') {
    return { label: place.removed ? 'Page removed' : 'Claim not found on page', appearance: 'default', border: 'color.border' };
  }
  return PLACE_STATE[place.state] || { label: place.state, appearance: 'default', border: 'color.border' };
}

export const ClaimLozenge = ({ state, bold = true }) => {
  const s = CLAIM_STATE[state] || { label: state, appearance: 'default' };
  return <Lozenge appearance={s.appearance} isBold={bold}>{s.label}</Lozenge>;
};

// Calls a resolver and returns its data, or throws an Error with a plain message.
export async function call(name, payload = {}) {
  const r = await invoke(name, payload);
  if (!r || typeof r !== 'object') throw new Error('No answer from The Recall. Try again.');
  if (!r.ok) throw new Error(r.error || 'Something went wrong.');
  return r.data;
}

export function formatWhen(iso) {
  if (!iso) return 'Never';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 'Unknown';
  const secs = Math.round((Date.now() - t) / 1000);
  if (secs < 45) return 'Just now';
  if (secs < 90) return '1 minute ago';
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso) {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  return new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const styles = {
  surface: xcss({
    backgroundColor: 'elevation.surface.raised',
    borderColor: 'color.border',
    borderStyle: 'solid',
    borderWidth: 'border.width',
    borderRadius: 'radius.xlarge',
    padding: 'space.250',
  }),
  quote: xcss({
    backgroundColor: 'color.background.neutral',
    borderRadius: 'radius.medium',
    paddingBlock: 'space.100',
    paddingInline: 'space.150',
  }),
  pill: xcss({
    backgroundColor: 'color.background.neutral',
    borderRadius: 'radius.full',
    paddingBlock: 'space.025',
    paddingInline: 'space.100',
  }),
};

export const Quote = ({ children }) => (
  <Box xcss={styles.quote}>
    <Text as="em" color="color.text.subtle">“{children}”</Text>
  </Box>
);

export const Meta = ({ label, children }) => (
  <Inline space="space.075" alignBlock="center">
    <Text size="small" color="color.text.subtlest">{label}</Text>
    {children}
  </Inline>
);

export const SampleTag = () => (
  <Box xcss={styles.pill}>
    <Text size="small" color="color.text.subtle">Sample data</Text>
  </Box>
);
