import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Stack, Inline, Text, Button, LoadingButton, Lozenge, SectionMessage, Spinner, Link, Textfield, Label, HelperMessage, ErrorMessage,
} from '@forge/react';
import { ClaimLozenge, Meta, Quote, call, formatWhen, placeDisplay } from './shared';

// Recall task panel: old wording, new wording, a link to the place and the current check result.
const App = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [proof, setProof] = useState('');
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(() => call('taskPanel').then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  if (error) {
    return (
      <SectionMessage appearance="error" title="Can't load The Recall">
        <Stack space="space.100"><Text>{error}</Text><Inline><Button onClick={load}>Try again</Button></Inline></Stack>
      </SectionMessage>
    );
  }
  if (!data) return <Spinner label="Loading recall task" />;
  if (!data.partOfRecall) return <Text color="color.text.subtle">This issue isn't part of a recall.</Text>;

  const { claim, place } = data;
  const d = placeDisplay(place, claim.state);
  const fixed = place.state === 'FIXED_VERIFIED' || place.state === 'FIXED_CONFIRMED';
  const act = async (name, payload) => {
    setActionError(null);
    setBusy(name);
    try { setData(await call(name, { claimId: claim.id, placeId: place.id, ...payload })); setProof(''); } catch (e) { setActionError(e.message); } finally { setBusy(null); }
  };

  return (
    <Stack space="space.200">
      {place.state === 'DONE_BUT_STILL_THERE' && (
        <SectionMessage appearance="error" title="Not fixed yet">
          <Text>This task is closed, but the claim is still on the page.</Text>
        </SectionMessage>
      )}
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Lozenge appearance={d.appearance} isBold>{d.label}</Lozenge>
        <Text size="small" color="color.text.subtlest">{`Checked ${formatWhen(place.checkedAt).toLowerCase()}`}</Text>
      </Inline>
      <Stack space="space.075">
        <Text size="small" weight="semibold" color="color.text.subtle">Old wording</Text>
        <Text as="strike">{data.oldText}</Text>
        {claim.variants.length > 0 && <Text size="small" color="color.text.subtle">{`Also remove: ${claim.variants.join(' · ')}`}</Text>}
      </Stack>
      <Stack space="space.075">
        <Text size="small" weight="semibold" color="color.text.subtle">New wording</Text>
        <Text weight="semibold">{data.remove ? 'Remove the claim entirely' : data.newText}</Text>
      </Stack>
      <Stack space="space.075">
        <Text size="small" weight="semibold" color="color.text.subtle">{place.kind === 'page' ? 'Confluence page' : 'Outside Atlassian'}</Text>
        {place.url ? <Link href={place.url} openNewTab>{place.title}</Link> : <Text>{place.title}</Text>}
        {place.restricted && <Text size="small" color="color.text.subtle">You can't open this page, so its title and quote are hidden.</Text>}
        {!place.restricted && place.quote && !fixed && <Quote>{place.quote}</Quote>}
      </Stack>
      <Meta label="Claim"><ClaimLozenge state={claim.state} bold={false} /></Meta>

      {place.kind === 'page' ? (
        <Stack space="space.100">
          <Text size="small" color="color.text.subtle">The Recall checks the page after every edit. This counts as fixed only when the old wording is gone.</Text>
          {claim.state === 'RECALLING' && <Inline><LoadingButton isLoading={busy === 'taskCheckAgain'} onClick={() => act('taskCheckAgain')}>Check again</LoadingButton></Inline>}
        </Stack>
      ) : fixed ? (
        <Meta label="Proof"><Text size="small">{place.fixProof}</Text></Meta>
      ) : claim.state === 'RECALLING' ? (
        <Stack space="space.100">
          <Label labelFor="fix-proof">Link or note that shows it's fixed (required)</Label>
          <Textfield id="fix-proof" defaultValue="" onChange={(e) => setProof(e.target.value)} placeholder="https://example.com/pricing" />
          <HelperMessage>This place is outside Atlassian, so a person confirms the fix.</HelperMessage>
          <Inline><LoadingButton appearance="primary" isLoading={busy === 'taskConfirmFixed'} isDisabled={proof.trim().length < 3} onClick={() => act('taskConfirmFixed', { proof })}>Confirm fixed</LoadingButton></Inline>
        </Stack>
      ) : null}
      {actionError && <ErrorMessage>{actionError}</ErrorMessage>}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
