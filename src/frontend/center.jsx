import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box, Stack, Inline, Heading, Text, Button, LoadingButton, ButtonGroup, Lozenge, SectionMessage, Spinner, Image, Link,
  User, UserPicker, Textfield, TextArea, Select, Checkbox, RadioGroup, DatePicker, Label, HelperMessage, ErrorMessage,
  Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle, ModalTransition, ProgressBar, Tabs, TabList, Tab, TabPanel,
  Icon, xcss,
} from '@forge/react';
import { rovo } from '@forge/bridge';
import { LOGO, EMPTY_ILLUSTRATION } from './images';
import {
  CLAIM_STATE, ClaimLozenge, Meta, Quote, SampleTag, call, formatDateTime, formatWhen, placeDisplay, plural, styles,
} from './shared';

// ---------- Styles ----------

const S = {
  tile: xcss({
    backgroundColor: 'elevation.surface.raised', borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width',
    borderRadius: 'radius.xlarge', padding: 'space.250', minWidth: '200px', flexGrow: 1,
  }),
  tileAlert: xcss({
    backgroundColor: 'color.background.danger', borderColor: 'color.border.danger', borderStyle: 'solid', borderWidth: 'border.width',
    borderRadius: 'radius.xlarge', padding: 'space.250', minWidth: '200px', flexGrow: 1,
  }),
  list: xcss({
    borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'radius.xlarge',
    overflow: 'hidden', backgroundColor: 'elevation.surface',
  }),
  listHead: xcss({ backgroundColor: 'elevation.surface.sunken', paddingBlock: 'space.100', paddingInline: 'space.200' }),
  row: xcss({
    paddingBlock: 'space.150', paddingInline: 'space.200', borderTopColor: 'color.border', borderTopStyle: 'solid', borderTopWidth: 'border.width',
  }),
  rowAlert: xcss({
    paddingBlock: 'space.150', paddingInline: 'space.200', borderTopColor: 'color.border', borderTopStyle: 'solid', borderTopWidth: 'border.width',
    backgroundColor: 'color.background.danger',
  }),
  colClaim: xcss({ flexGrow: 1, minWidth: '220px' }),
  colState: xcss({ width: '150px' }),
  colProof: xcss({ width: '280px' }),
  colPlaces: xcss({ width: '120px' }),
  colOwner: xcss({ width: '170px' }),
  colWhen: xcss({ width: '120px' }),
  card: xcss({
    width: '330px', borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'radius.large',
    overflow: 'hidden', backgroundColor: 'elevation.surface.raised', boxShadow: 'elevation.shadow.raised',
  }),
  strip: {
    'color.border.danger': xcss({ height: '6px', backgroundColor: 'color.background.danger.bold' }),
    'color.border.success': xcss({ height: '6px', backgroundColor: 'color.background.success.bold' }),
    'color.border.warning': xcss({ height: '6px', backgroundColor: 'color.background.warning.bold' }),
    'color.border': xcss({ height: '6px', backgroundColor: 'color.background.neutral' }),
  },
  cardBody: xcss({ padding: 'space.200' }),
  section: xcss({ paddingBlockStart: 'space.100' }),
  empty: xcss({ paddingBlock: 'space.600', paddingInline: 'space.300', maxWidth: '560px' }),
  candidate: xcss({
    padding: 'space.150', borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'radius.medium',
  }),
  historyItem: xcss({ paddingBlock: 'space.100', borderTopColor: 'color.border', borderTopStyle: 'solid', borderTopWidth: 'border.width' }),
  narrow: xcss({ maxWidth: '640px' }),
};

// ---------- Small pieces ----------

const Field = ({ id, label, required, help, error, children }) => (
  <Stack space="space.050">
    <Label labelFor={id}>{label}{required ? ' (required)' : ''}</Label>
    {children}
    {help && !error && <HelperMessage>{help}</HelperMessage>}
    {error && <ErrorMessage>{error}</ErrorMessage>}
  </Stack>
);

const ErrorBox = ({ message, onRetry }) => (
  <SectionMessage appearance="error" title="Something went wrong">
    <Stack space="space.100">
      <Text>{message}</Text>
      {onRetry && <Inline><Button onClick={onRetry}>Try again</Button></Inline>}
    </Stack>
  </SectionMessage>
);

const Flash = ({ flash, onClose }) => (flash ? (
  <SectionMessage appearance={flash.tone || 'success'} title={flash.title}>
    <Stack space="space.100">
      {flash.lines?.map((l, i) => <Text key={i}>{l}</Text>)}
      <Inline><Button appearance="subtle" onClick={onClose}>Dismiss</Button></Inline>
    </Stack>
  </SectionMessage>
) : null);

function useAsync() {
  const [busy, setBusy] = useState(null);
  const run = useCallback(async (key, fn) => {
    setBusy(key);
    try { return await fn(); } finally { setBusy(null); }
  }, []);
  return [busy, run];
}

// ---------- Header ----------

const Header = ({ onAdd, onCheck, checking, showActions }) => (
  <Inline spread="space-between" alignBlock="center" shouldWrap rowSpace="space.200">
    <Inline space="space.200" alignBlock="center">
      <Image src={LOGO} alt="" size="xsmall" />
      <Stack space="space.025">
        <Heading size="large" as="h1">The Recall</Heading>
        <Text color="color.text.subtle">When a business claim stops being true, find it everywhere and fix it.</Text>
      </Stack>
    </Inline>
    {showActions && (
      <ButtonGroup label="Claim actions">
        <LoadingButton iconBefore="refresh" isLoading={checking} onClick={onCheck}>Check now</LoadingButton>
        <Button appearance="primary" iconBefore="add" onClick={onAdd}>Add claim</Button>
      </ButtonGroup>
    )}
  </Inline>
);

// ---------- Recall center: list ----------

const StatTile = ({ label, value, hint, alert }) => (
  <Box xcss={alert ? S.tileAlert : S.tile}>
    <Stack space="space.050">
      <Text weight="medium" color={alert ? 'color.text.danger' : 'color.text.subtle'}>{label}</Text>
      <Heading size="xxlarge" as="div">{String(value)}</Heading>
      <Text size="small" color="color.text.subtlest">{hint}</Text>
    </Stack>
  </Box>
);

const EmptyCenter = ({ onAdd, onSample }) => (
  <Inline alignInline="center">
    <Box xcss={S.empty}>
      <Stack space="space.300" alignInline="center">
        <Image src={EMPTY_ILLUSTRATION} alt="" size="large" />
        <Heading size="large" as="h2">Track your first claim</Heading>
        <Text align="center" color="color.text.subtle">
          Add a claim such as "99.9% uptime", link it to the page or issue that proves it, and The Recall will tell you
          the moment it stops being true, and everywhere it's still used.
        </Text>
        <ButtonGroup label="Get started">
          <Button appearance="primary" iconBefore="add" onClick={onAdd}>Add claim</Button>
          <Button onClick={onSample}>Load sample data</Button>
        </ButtonGroup>
      </Stack>
    </Box>
  </Inline>
);

const ClaimsList = ({ claims, onOpen }) => (
  <Box xcss={S.list}>
    <Box xcss={S.listHead}>
      <Inline space="space.200" alignBlock="center">
        <Box xcss={S.colClaim}><Text size="small" weight="semibold" color="color.text.subtle">Claim</Text></Box>
        <Box xcss={S.colState}><Text size="small" weight="semibold" color="color.text.subtle">State</Text></Box>
        <Box xcss={S.colProof}><Text size="small" weight="semibold" color="color.text.subtle">Proof result</Text></Box>
        <Box xcss={S.colPlaces}><Text size="small" weight="semibold" color="color.text.subtle">Places</Text></Box>
        <Box xcss={S.colOwner}><Text size="small" weight="semibold" color="color.text.subtle">Owner</Text></Box>
        <Box xcss={S.colWhen}><Text size="small" weight="semibold" color="color.text.subtle">Last checked</Text></Box>
      </Inline>
    </Box>
    {claims.map((c) => (
      <Box key={c.id} xcss={c.state === 'FALSE' ? S.rowAlert : S.row}>
        <Inline space="space.200" alignBlock="center">
          <Box xcss={S.colClaim}>
            <Stack space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Button appearance="link" spacing="none" onClick={() => onOpen(c.id)}>{c.text}</Button>
                {c.sample && <SampleTag />}
              </Inline>
              {c.variants.length > 0 && <Text size="small" color="color.text.subtlest">Also: {c.variants.join(' · ')}</Text>}
            </Stack>
          </Box>
          <Box xcss={S.colState}><ClaimLozenge state={c.state} /></Box>
          <Box xcss={S.colProof}><Text size="small" maxLines={2}>{c.reason || 'Not checked yet'}</Text></Box>
          <Box xcss={S.colPlaces}>
            <Text size="small" weight={c.state === 'RECALLING' ? 'semibold' : 'regular'}>
              {c.state === 'RECALLING' || c.state === 'RETIRED' ? `${c.fixed} of ${c.total} fixed` : plural(c.placeCount, 'place')}
            </Text>
          </Box>
          <Box xcss={S.colOwner}>{c.ownerId ? <User accountId={c.ownerId} /> : <Text size="small">No owner</Text>}</Box>
          <Box xcss={S.colWhen}><Text size="small" color="color.text.subtle">{formatWhen(c.checkedAt)}</Text></Box>
        </Inline>
      </Box>
    ))}
  </Box>
);

const CenterList = ({ data, onOpen, onAdd, onSample, onBreak, breaking, onRemoveSample }) => {
  if (!data.claims.length) {
    return (
      <Stack space="space.300">
        {data.sample?.loading && <SectionMessage appearance="information" title="Sample data is loading"><Text>This takes a few seconds.</Text></SectionMessage>}
        {data.sample?.failed && (
          <SectionMessage appearance="warning" title="Sample data didn't finish loading">
            <Stack space="space.100">
              <Text>{data.sample.failed}</Text>
              <Inline><Button onClick={onRemoveSample}>Remove sample data</Button></Inline>
            </Stack>
          </SectionMessage>
        )}
        <EmptyCenter onAdd={onAdd} onSample={onSample} />
      </Stack>
    );
  }
  const { stats } = data;
  return (
    <Stack space="space.300">
      {data.sample && (
        <SectionMessage appearance="discovery" title="Sample data: Northwind Cloud (a fictional company)">
          <Stack space="space.150">
            <Text>
              {data.sample.canBreak
                ? 'Everything is green. Click "Break the proof" to drop Monthly uptime to 99.5% on the Service metrics page and watch the recall begin.'
                : data.sample.claimState === 'RETIRED'
                  ? 'The sample recall is finished and the claim is retired. To run it again, remove the sample data and load it again.'
                  : data.sample.claimState === 'RECALLING'
                    ? 'A recall is open. Fix a sample page in Confluence and watch its card turn green.'
                    : 'Open the "99.9% uptime" claim to start a recall, then fix a page and watch its card turn green.'}
            </Text>
            <ButtonGroup label="Sample data actions">
              {data.sample.canBreak && <LoadingButton appearance="warning" isLoading={breaking} onClick={onBreak}>Break the proof</LoadingButton>}
              {data.sample.claimId && !data.sample.canBreak && <Button onClick={() => onOpen(data.sample.claimId)}>Open the uptime claim</Button>}
              <Button appearance="subtle" onClick={onRemoveSample}>Remove sample data</Button>
            </ButtonGroup>
          </Stack>
        </SectionMessage>
      )}
      <Inline space="space.200" shouldWrap>
        <StatTile label="No longer true" value={stats.falseCount} alert={stats.falseCount > 0} hint={stats.falseCount ? 'Claims that need a recall' : 'Every claim is backed by its proof'} />
        <StatTile label="Places to fix" value={stats.placesToFix} alert={false} hint="Pages and outside places still using a false claim" />
        <StatTile label="Open recalls" value={stats.openRecalls} alert={false} hint={`${plural(data.claims.length, 'claim')} tracked`} />
      </Inline>
      <ClaimsList claims={data.claims} onOpen={onOpen} />
    </Stack>
  );
};

// ---------- Claim detail ----------

const PlaceCard = ({ place, claimState, siteUrl, onAction, busy }) => {
  const d = placeDisplay(place, claimState);
  const recalling = claimState === 'RECALLING';
  const fixed = place.state === 'FIXED_VERIFIED' || place.state === 'FIXED_CONFIRMED';
  const taskUrl = place.taskKey && siteUrl ? `${siteUrl}/browse/${place.taskKey}` : null;
  return (
    <Box xcss={S.card}>
      <Box xcss={S.strip[d.border] || S.strip['color.border']} />
      <Box xcss={S.cardBody}>
        <Stack space="space.150">
          <Inline spread="space-between" alignBlock="start" space="space.100">
            <Inline space="space.100" alignBlock="center">
              <Icon glyph={place.kind === 'page' ? 'page' : 'globe'} label={place.kind === 'page' ? 'Confluence page' : 'Outside Atlassian'} />
              <Stack space="space.0">
                {place.url
                  ? <Link href={place.url} openNewTab>{place.title}</Link>
                  : <Text weight="semibold">{place.title}</Text>}
                <Text size="small" color="color.text.subtlest">{place.kind === 'page' ? 'Confluence page' : 'Outside Atlassian'}</Text>
              </Stack>
            </Inline>
          </Inline>
          <Inline><Lozenge appearance={d.appearance} isBold={place.state !== 'EXCLUDED' && d.appearance !== 'default'}>{d.label}</Lozenge></Inline>
          {place.restricted
            ? <Text size="small" color="color.text.subtle">You can't open this page, so its title and quote are hidden.</Text>
            : place.quote && (fixed
              ? <Stack space="space.025"><Text size="small" color="color.text.subtlest">Used to say</Text><Text as="strike" color="color.text.subtlest">{place.quote}</Text></Stack>
              : <Quote>{place.quote}</Quote>)}
          {place.state === 'DONE_BUT_STILL_THERE' && (
            <Text color="color.text.danger" weight="semibold">This task is closed, but the claim is still on the page.</Text>
          )}
          <Stack space="space.075">
            <Meta label="Owner">{place.ownerId ? <User accountId={place.ownerId} /> : <Text size="small">No owner</Text>}</Meta>
            {place.taskKey && (
              <Meta label="Task">
                {taskUrl ? <Link href={taskUrl} openNewTab>{place.taskKey}</Link> : <Text size="small">{place.taskKey}</Text>}
                <Text size="small" color="color.text.subtle">{place.taskDone ? '(closed)' : '(open)'}{place.unassigned ? ' · unassigned' : ''}</Text>
              </Meta>
            )}
            {place.fixProof && <Meta label="Proof"><Text size="small">{place.fixProof}</Text></Meta>}
            {fixed && place.fixedAt && (
              <Meta label="Fixed">
                <Text size="small">{formatDateTime(place.fixedAt)}</Text>
                {place.fixedBy && <User accountId={place.fixedBy} />}
              </Meta>
            )}
            {place.note && !place.restricted && <Meta label="Note"><Text size="small">{place.note}</Text></Meta>}
            {place.excludedReason && <Meta label="Reason"><Text size="small">{place.excludedReason}</Text></Meta>}
            {place.taskError && <Text size="small" color="color.text.danger">Task not created: {place.taskError}</Text>}
          </Stack>
          <ButtonGroup label="Place actions">
            {place.kind === 'page' && claimState !== 'RETIRED' && place.state !== 'EXCLUDED' && (
              <LoadingButton spacing="compact" isLoading={busy === `check:${place.id}`} onClick={() => onAction('check', place)}>Check again</LoadingButton>
            )}
            {place.kind === 'external' && recalling && !fixed && place.state !== 'EXCLUDED' && (
              <Button spacing="compact" appearance="primary" onClick={() => onAction('confirm', place)}>Confirm fixed</Button>
            )}
            {recalling && !fixed && place.state !== 'EXCLUDED' && (
              <Button spacing="compact" appearance="subtle" onClick={() => onAction('exclude', place)}>Not a real use</Button>
            )}
            {recalling && place.state === 'EXCLUDED' && (
              <Button spacing="compact" appearance="subtle" onClick={() => onAction('include', place)}>Count it again</Button>
            )}
            {!recalling && claimState !== 'RETIRED' && !place.taskKey && (
              <Button spacing="compact" appearance="subtle" onClick={() => onAction('remove', place)}>Remove</Button>
            )}
          </ButtonGroup>
        </Stack>
      </Box>
    </Box>
  );
};

const WHY_APPEARANCE = { TRUE: 'success', FALSE: 'error', UNKNOWN: 'warning', RECALLING: 'information', RETIRED: 'information' };

const ClaimView = ({ claimId, siteUrl, onBack, onChanged }) => {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState(null);
  const [flash, setFlash] = useState(null);
  const [modal, setModal] = useState(null);
  const [rovoOn, setRovoOn] = useState(false);
  const [busy, run] = useAsync();
  const timer = useRef(null);

  const load = useCallback(async () => {
    try {
      setDetail(await call('claim', { claimId }));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [claimId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { rovo.isEnabled().then((on) => setRovoOn(Boolean(on))).catch(() => setRovoOn(false)); }, []);

  // Refresh every 5 seconds while a recall is open; stop when the screen closes.
  const recalling = detail?.claim?.state === 'RECALLING';
  useEffect(() => {
    if (!recalling) return undefined;
    timer.current = setInterval(load, 5000);
    return () => clearInterval(timer.current);
  }, [recalling, load]);

  const act = async (key, fn, success) => {
    setFlash(null);
    try {
      const r = await run(key, fn);
      if (success) setFlash(typeof success === 'function' ? success(r) : success);
      await load();
      onChanged();
      return r;
    } catch (e) {
      setFlash({ tone: 'error', title: "That didn't work", lines: [e.message] });
      return null;
    }
  };

  const onPlaceAction = (kind, place) => {
    if (kind === 'check') return act(`check:${place.id}`, () => call('checkPlace', { claimId, placeId: place.id }));
    if (kind === 'confirm') return setModal({ name: 'confirm', place });
    if (kind === 'exclude') return setModal({ name: 'exclude', place });
    if (kind === 'include') return act('include', () => call('includePlace', { claimId, placeId: place.id }));
    if (kind === 'remove') return act('remove', () => call('removePlace', { claimId, placeId: place.id }), { title: `Removed "${place.title}"` });
    return null;
  };

  if (error && !detail) return <Stack space="space.200"><Inline><Button appearance="subtle" iconBefore="arrow-left" onClick={onBack}>All claims</Button></Inline><ErrorBox message={error} onRetry={load} /></Stack>;
  if (!detail) return <Inline alignInline="center"><Spinner size="large" label="Loading claim" /></Inline>;

  const { claim, places, progress, recall } = detail;
  const state = claim.state;
  const canClose = state === 'RECALLING' && progress.complete;
  const pagePlaces = places.filter((p) => p.kind === 'page').length;
  const askRovo = () => rovo.open({
    type: 'forge', agentKey: 'claims-agent', agentName: 'The Recall',
    prompt: `Can I still say "${claim.text}"?`,
  });

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Button appearance="subtle" iconBefore="arrow-left" onClick={onBack}>All claims</Button>
        <Text size="small" color="color.text.subtlest">{claim.id} · last checked {formatWhen(claim.checkedAt).toLowerCase()}</Text>
      </Inline>

      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center">
          <ClaimLozenge state={state} />
          {claim.sample && <SampleTag />}
        </Inline>
        <Heading size="xlarge" as="h2">{claim.text}</Heading>
        {claim.variants.length > 0 && <Text color="color.text.subtle">Also matches: {claim.variants.map((v) => `"${v}"`).join(', ')}</Text>}
        <Meta label="Claim owner">{claim.ownerId ? <User accountId={claim.ownerId} /> : <Text size="small">No owner</Text>}</Meta>
      </Stack>

      <SectionMessage appearance={WHY_APPEARANCE[state] || 'information'} title={`Why: ${CLAIM_STATE[state]?.label || state}`}>
        <Stack space="space.100">
          <Text>{claim.reason}</Text>
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text size="small" color="color.text.subtle">Proof: {claim.proof.describe}{claim.proof.expiresOn ? ` · expires after ${claim.proof.expiresOn}` : ''}</Text>
            {claim.proof.url && <Link href={claim.proof.url} openNewTab>{`Open ${claim.proof.title}`}</Link>}
            {!claim.proof.url && claim.proof.issueKey && siteUrl && <Link href={`${siteUrl}/browse/${claim.proof.issueKey}`} openNewTab>{`Open ${claim.proof.issueKey}`}</Link>}
          </Inline>
          {(state === 'FALSE' || state === 'RECALLING' || state === 'RETIRED') && (
            <Text size="small" color="color.text.subtle">
              {claim.replacementRemove ? 'Approved change: remove the claim.' : claim.replacement ? `Approved new wording: "${claim.replacement}"` : ''}
            </Text>
          )}
        </Stack>
      </SectionMessage>

      {claim.trueAgain && (
        <SectionMessage appearance="warning" title="The proof supports this claim again">
          <Stack space="space.100">
            <Text>The recall stays open until a person decides. Keep going if the claim should still be replaced, or cancel the recall.</Text>
            <ButtonGroup label="Decide">
              <LoadingButton isLoading={busy === 'keep'} onClick={() => act('keep', () => call('keepRecalling', { claimId }), { title: 'The recall continues' })}>Keep the recall going</LoadingButton>
              <LoadingButton appearance="warning" isLoading={busy === 'cancel'} onClick={() => act('cancel', () => call('cancelRecall', { claimId }), (r) => ({ title: 'Recall cancelled', lines: r?.tasks?.length ? [`Close these Jira tasks yourself: ${r.tasks.join(', ')}`] : [] }))}>Cancel the recall</LoadingButton>
            </ButtonGroup>
          </Stack>
        </SectionMessage>
      )}

      <Flash flash={flash} onClose={() => setFlash(null)} />

      <Inline space="space.100" shouldWrap>
        {state === 'FALSE' && <Button appearance="primary" iconBefore="flag" onClick={() => setModal({ name: 'recall' })}>Start recall</Button>}
        {state === 'RECALLING' && (
          <LoadingButton appearance="primary" isDisabled={!canClose} isLoading={busy === 'close'}
            onClick={() => act('close', () => call('closeRecall', { claimId }), { title: 'Recall closed', lines: ['The claim is retired. The closing record is below.'] })}>
            Close recall
          </LoadingButton>
        )}
        <LoadingButton iconBefore="refresh" isLoading={busy === 'recheck'} onClick={() => act('recheck', () => call('checkClaim', { claimId }), { title: 'Checked just now' })}>Check now</LoadingButton>
        {state !== 'RETIRED' && <Button iconBefore="search" onClick={() => setModal({ name: 'places' })}>Find places</Button>}
        {rovoOn && <Button iconBefore="ai-chat" onClick={askRovo}>Ask Rovo</Button>}
        {(state === 'TRUE' || state === 'UNKNOWN') && <Button appearance="subtle" onClick={() => setModal({ name: 'recall', early: true })}>Recall early</Button>}
        {state !== 'RECALLING' && <Button appearance="subtle" onClick={() => setModal({ name: 'delete' })}>Delete claim</Button>}
      </Inline>

      {(state === 'RECALLING' || (state === 'RETIRED' && recall)) && (
        <Box xcss={styles.surface}>
          <Stack space="space.150">
            <Inline spread="space-between" alignBlock="center">
              <Heading size="medium" as="h3">{state === 'RECALLING' ? 'Recall progress' : 'Recall finished'}</Heading>
              <Text weight="semibold">{`${progress.fixed} of ${progress.total} fixed`}</Text>
            </Inline>
            <ProgressBar value={progress.total ? progress.fixed / progress.total : 0} appearance={progress.complete ? 'success' : 'default'} ariaLabel={`${progress.fixed} of ${progress.total} places fixed`} />
            {recall && (
              <Text size="small" color="color.text.subtle">
                {`${recall.id} · started ${formatDateTime(recall.startedAt)}`}
                {recall.earlyReason ? ` · early recall: ${recall.earlyReason}` : ''}
              </Text>
            )}
            {state === 'RECALLING' && !progress.complete && <Text size="small" color="color.text.subtle">Close recall becomes available when every place is fixed or marked as not a real use. This page refreshes every 5 seconds.</Text>}
            {state === 'RECALLING' && detail.missingTasks > 0 && (
              <Inline space="space.100" alignBlock="center">
                <LoadingButton isLoading={busy === 'retry'} onClick={() => act('retry', () => call('retryTasks', { claimId }), (r) => ({ title: r?.busy ? 'Tasks are already being created' : `Created ${plural(r?.created || 0, 'task')}`, tone: r?.failed ? 'warning' : 'success', lines: r?.failed ? [`${r.failed} still failed.`] : [] }))}>
                  {detail.failedTasks > 0 ? `Retry ${plural(detail.failedTasks, 'failed task')}` : `Create ${plural(detail.missingTasks, 'missing task')}`}
                </LoadingButton>
              </Inline>
            )}
          </Stack>
        </Box>
      )}

      <Stack space="space.200">
        <Inline spread="space-between" alignBlock="center">
          <Heading size="medium" as="h3">Where it's used</Heading>
          <Text color="color.text.subtle">{`${plural(places.length, 'place')} · ${pagePlaces} in Confluence, ${places.length - pagePlaces} outside`}</Text>
        </Inline>
        {places.length === 0 ? (
          <Box xcss={styles.surface}>
            <Stack space="space.100" alignInline="start">
              <Text weight="semibold">No places recorded yet</Text>
              <Text color="color.text.subtle">Search Confluence for this claim, add a page by its link, or add an outside place such as a website or a sales deck.</Text>
              <Button onClick={() => setModal({ name: 'places' })}>Find places</Button>
            </Stack>
          </Box>
        ) : (
          <Inline space="space.200" rowSpace="space.200" shouldWrap>
            {places.map((p) => <PlaceCard key={p.id} place={p} claimState={state} siteUrl={siteUrl} onAction={onPlaceAction} busy={busy} />)}
          </Inline>
        )}
      </Stack>

      {state === 'RETIRED' && recall?.summary && <ClosingRecord recall={recall} />}

      <Stack space="space.100">
        <Heading size="medium" as="h3">History</Heading>
        {detail.events.length === 0 ? <Text color="color.text.subtle">Nothing has happened yet.</Text> : (
          <Box>
            {detail.events.map((e, i) => (
              <Box key={`${e.at}-${i}`} xcss={S.historyItem}>
                <Inline space="space.200" alignBlock="start">
                  <Box xcss={xcss({ width: '140px' })}><Text size="small" color="color.text.subtlest">{formatDateTime(e.at)}</Text></Box>
                  <Box xcss={xcss({ flexGrow: 1 })}><Text size="small">{e.message}</Text></Box>
                  <Box xcss={xcss({ width: '180px' })}>{e.actorId ? <User accountId={e.actorId} /> : <Text size="small" color="color.text.subtlest">The Recall</Text>}</Box>
                </Inline>
              </Box>
            ))}
          </Box>
        )}
      </Stack>

      <ModalTransition>
        {modal?.name === 'recall' && <StartRecallModal claimId={claimId} early={Boolean(modal.early)} onClose={() => setModal(null)} onDone={async (r) => { setModal(null); setFlash({ title: r.started ? 'Recall started' : 'Recall not started', tone: r.started ? (r.tasksFailed ? 'warning' : 'success') : 'error', lines: [r.message] }); await load(); onChanged(); }} />}
        {modal?.name === 'places' && <FindPlacesModal claimId={claimId} onClose={() => setModal(null)} onDone={async (msg) => { setModal(null); if (msg) setFlash(msg); await load(); onChanged(); }} />}
        {modal?.name === 'confirm' && <ConfirmFixedModal claimId={claimId} place={modal.place} onClose={() => setModal(null)} onDone={async () => { setModal(null); setFlash({ title: `"${modal.place.title}" confirmed fixed` }); await load(); onChanged(); }} />}
        {modal?.name === 'exclude' && <ExcludeModal claimId={claimId} place={modal.place} onClose={() => setModal(null)} onDone={async () => { setModal(null); await load(); onChanged(); }} />}
        {modal?.name === 'delete' && <DeleteClaimModal claim={claim} onClose={() => setModal(null)} onDone={() => { setModal(null); onChanged(); onBack(); }} />}
      </ModalTransition>
    </Stack>
  );
};

const ClosingRecord = ({ recall }) => {
  const s = recall.summary;
  return (
    <Box xcss={styles.surface}>
      <Stack space="space.150">
        <Heading size="medium" as="h3">Closing record</Heading>
        <Text>{`"${s.oldText}" was ${s.remove ? 'removed' : `replaced with "${s.newText}"`}. Reason: ${s.reason}`}</Text>
        <Inline space="space.300" shouldWrap>
          <Meta label="Started"><Text size="small">{formatDateTime(s.startedAt)}</Text>{s.startedBy && <User accountId={s.startedBy} />}</Meta>
          <Meta label="Closed"><Text size="small">{formatDateTime(s.closedAt)}</Text>{s.closedBy && <User accountId={s.closedBy} />}</Meta>
        </Inline>
        <Text size="small" color="color.text.subtle">{`${s.verified} checked by The Recall · ${s.confirmed} confirmed by a person · ${s.excluded} not a real use`}</Text>
        <Box>
          {s.places.map((p) => (
            <Box key={p.placeId} xcss={S.historyItem}>
              <Inline space="space.200" alignBlock="center" shouldWrap>
                <Box xcss={xcss({ minWidth: '220px', flexGrow: 1 })}><Text size="small" weight="semibold">{p.title}</Text></Box>
                <Box xcss={xcss({ width: '230px' })}><Lozenge appearance={p.state === 'EXCLUDED' ? 'default' : 'success'}>{p.state === 'FIXED_VERIFIED' ? 'Checked by The Recall' : p.state === 'FIXED_CONFIRMED' ? 'Confirmed by a person' : 'Not a real use'}</Lozenge></Box>
                <Box xcss={xcss({ width: '170px' })}>{p.fixedBy ? <User accountId={p.fixedBy} /> : <Text size="small" color="color.text.subtlest">{p.note || p.excludedReason || 'No editor recorded'}</Text>}</Box>
                <Box xcss={xcss({ width: '130px' })}><Text size="small" color="color.text.subtle">{formatDateTime(p.fixedAt)}</Text></Box>
              </Inline>
            </Box>
          ))}
        </Box>
      </Stack>
    </Box>
  );
};

// ---------- Dialogs ----------

const AddClaimModal = ({ me, onClose, onDone }) => {
  const [text, setText] = useState('');
  const [variants, setVariants] = useState('');
  const [ownerId, setOwnerId] = useState(me || null);
  const [type, setType] = useState('page_number');
  const [pageId, setPageId] = useState('');
  const [label, setLabel] = useState('');
  const [operator, setOperator] = useState('>=');
  const [target, setTarget] = useState('');
  const [proofText, setProofText] = useState('');
  const [issueKey, setIssueKey] = useState('');
  const [allowed, setAllowed] = useState('Done');
  const [expiresOn, setExpiresOn] = useState('');
  const [tested, setTested] = useState(null);
  const [error, setError] = useState(null);
  const [busy, run] = useAsync();

  const proof = { type, pageId, label, operator, target, text: proofText, issueKey, allowed, expiresOn: expiresOn || null };
  const proofKey = JSON.stringify(proof);
  const testedOk = tested && tested.key === proofKey;
  const reset = (fn) => (v) => { fn(v); setTested(null); };

  const test = async () => {
    setError(null);
    try { const r = await run('test', () => call('testProof', { proof })); setTested({ key: proofKey, result: r }); } catch (e) { setError(e.message); }
  };
  const save = async () => {
    setError(null);
    try {
      const r = await run('save', () => call('createClaim', { claim: { text, variants, ownerId, proof } }));
      onDone(r.claimId);
    } catch (e) { setError(e.message); }
  };
  const verdictTone = { TRUE: 'success', FALSE: 'error', UNKNOWN: 'warning' };

  return (
    <Modal onClose={onClose} width="large">
      <ModalHeader><ModalTitle>Add claim</ModalTitle></ModalHeader>
      <ModalBody>
        <Stack space="space.250">
          <Field id="claim-text" label="Claim wording" required help="Exactly as it's published, for example: 99.9% uptime">
            <Textfield id="claim-text" defaultValue={text} onChange={(e) => setText(e.target.value)} placeholder="99.9% uptime" />
          </Field>
          <Field id="claim-variants" label="Other phrasings" help="One per line, for example: uptime of 99.9%">
            <TextArea id="claim-variants" defaultValue={variants} onChange={(e) => setVariants(e.target.value)} placeholder="uptime of 99.9%" />
          </Field>
          <Field id="claim-owner" label="Claim owner" required>
            <UserPicker id="claim-owner" name="owner" label="Claim owner" defaultValue={me || undefined} onChange={(u) => setOwnerId(u?.id || null)} />
          </Field>
          <Stack space="space.100">
            <Heading size="small" as="h3">Proof that makes it true</Heading>
            <RadioGroup name="proof-type" value={type} onChange={(e) => reset(setType)(e.target.value)} options={[
              { name: 'proof-type', value: 'page_number', label: 'A number on a Confluence page' },
              { name: 'proof-type', value: 'page_text', label: 'Text on a Confluence page' },
              { name: 'proof-type', value: 'issue_status', label: 'The status of a Jira issue' },
            ]} />
          </Stack>
          {type !== 'issue_status' && (
            <Field id="proof-page" label="Proof page link" required help="Paste the Confluence page link, or its page ID">
              <Textfield id="proof-page" defaultValue={pageId} onChange={(e) => reset(setPageId)(e.target.value)} placeholder="https://your-site.atlassian.net/wiki/spaces/OPS/pages/123456/Service+metrics" />
            </Field>
          )}
          {type === 'page_number' && (
            <Inline space="space.200" shouldWrap>
              <Box xcss={xcss({ minWidth: '240px', flexGrow: 1 })}>
                <Field id="proof-label" label="Label before the number" required>
                  <Textfield id="proof-label" defaultValue={label} onChange={(e) => reset(setLabel)(e.target.value)} placeholder="Monthly uptime" />
                </Field>
              </Box>
              <Box xcss={xcss({ width: '180px' })}>
                <Field id="proof-op" label="Must be" required>
                  <Select inputId="proof-op" value={operator === '>=' ? { label: 'At least', value: '>=' } : { label: 'At most', value: '<=' }}
                    options={[{ label: 'At least', value: '>=' }, { label: 'At most', value: '<=' }]} onChange={(o) => reset(setOperator)(o?.value || '>=')} />
                </Field>
              </Box>
              <Box xcss={xcss({ width: '140px' })}>
                <Field id="proof-target" label="Target" required>
                  <Textfield id="proof-target" defaultValue={target} onChange={(e) => reset(setTarget)(e.target.value)} placeholder="99.9" />
                </Field>
              </Box>
            </Inline>
          )}
          {type === 'page_text' && (
            <Field id="proof-text" label="Text the page must contain" required>
              <Textfield id="proof-text" defaultValue={proofText} onChange={(e) => reset(setProofText)(e.target.value)} placeholder="SOC 2 Type II: valid" />
            </Field>
          )}
          {type === 'issue_status' && (
            <Inline space="space.200" shouldWrap>
              <Box xcss={xcss({ width: '200px' })}>
                <Field id="proof-issue" label="Jira issue key" required>
                  <Textfield id="proof-issue" defaultValue={issueKey} onChange={(e) => reset(setIssueKey)(e.target.value)} placeholder="SEC-12" />
                </Field>
              </Box>
              <Box xcss={xcss({ minWidth: '240px', flexGrow: 1 })}>
                <Field id="proof-allowed" label="Status it must have" required help="Separate several statuses with commas">
                  <Textfield id="proof-allowed" defaultValue={allowed} onChange={(e) => reset(setAllowed)(e.target.value)} placeholder="Done" />
                </Field>
              </Box>
            </Inline>
          )}
          <Box xcss={xcss({ width: '240px' })}>
            <Field id="proof-expiry" label="Proof expires on" help="Optional. The claim becomes false the day after.">
              <DatePicker id="proof-expiry" value={expiresOn} onChange={(v) => reset(setExpiresOn)(v || '')} />
            </Field>
          </Box>
          {testedOk && (
            <SectionMessage appearance={verdictTone[tested.result.verdict] || 'information'} title={`Proof check: ${CLAIM_STATE[tested.result.verdict]?.label || tested.result.verdict}`}>
              <Text>{tested.result.reason}</Text>
            </SectionMessage>
          )}
          {error && <SectionMessage appearance="error" title="Can't continue"><Text>{error}</Text></SectionMessage>}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Cancel</Button>
        <LoadingButton isLoading={busy === 'test'} appearance={testedOk ? 'default' : 'primary'} onClick={test}>Test proof</LoadingButton>
        <LoadingButton isLoading={busy === 'save'} appearance="primary" isDisabled={!testedOk} onClick={save}>Save claim</LoadingButton>
      </ModalFooter>
    </Modal>
  );
};

const FindPlacesModal = ({ claimId, onClose, onDone }) => {
  const [tab, setTab] = useState(0);
  const [search, setSearch] = useState(null);
  const [picked, setPicked] = useState({});
  const [link, setLink] = useState('');
  const [ext, setExt] = useState({ title: '', url: '', ownerId: null, quote: '' });
  const [error, setError] = useState(null);
  const [busy, run] = useAsync();

  const doSearch = async () => {
    setError(null);
    try {
      const r = await run('search', () => call('findPlaces', { claimId }));
      setSearch(r);
      const next = {};
      r.candidates.filter((c) => !c.alreadyAdded).forEach((c) => { next[c.pageId] = true; });
      setPicked(next);
    } catch (e) { setError(e.message); }
  };
  useEffect(() => { doSearch(); }, []);

  const chosen = search ? search.candidates.filter((c) => !c.alreadyAdded && picked[c.pageId]) : [];
  const addPicked = async () => {
    setError(null);
    try {
      const r = await run('add', () => call('addPages', { claimId, items: chosen.map((c) => ({ pageId: c.pageId, ownerId: c.ownerId })) }));
      onDone({ title: `Added ${plural(r.added, 'page')}`, tone: r.skipped.length ? 'warning' : 'success', lines: r.skipped.map((s) => s.reason) });
    } catch (e) { setError(e.message); }
  };
  const addLink = async () => {
    setError(null);
    try { await run('link', () => call('addPageByLink', { claimId, link })); onDone({ title: 'Page added' }); } catch (e) { setError(e.message); }
  };
  const addExt = async () => {
    setError(null);
    try { await run('ext', () => call('addExternal', { claimId, place: ext })); onDone({ title: `Added "${ext.title}"` }); } catch (e) { setError(e.message); }
  };

  const primary = tab === 0
    ? <LoadingButton appearance="primary" isLoading={busy === 'add'} isDisabled={!chosen.length} onClick={addPicked}>{`Add ${plural(chosen.length, 'page')}`}</LoadingButton>
    : tab === 1
      ? <LoadingButton appearance="primary" isLoading={busy === 'link'} isDisabled={!link.trim()} onClick={addLink}>Add page</LoadingButton>
      : <LoadingButton appearance="primary" isLoading={busy === 'ext'} onClick={addExt}>Add outside place</LoadingButton>;

  return (
    <Modal onClose={onClose} width="large">
      <ModalHeader><ModalTitle>Find where this claim is used</ModalTitle></ModalHeader>
      <ModalBody>
        <Tabs id="place-tabs" onChange={(i) => { setTab(i); setError(null); }} selected={tab}>
          <TabList>
            <Tab>Search Confluence</Tab>
            <Tab>Add page by link</Tab>
            <Tab>Outside place</Tab>
          </TabList>
          <TabPanel>
            <Box xcss={S.section}>
              {busy === 'search' && <Inline alignInline="center"><Spinner label="Searching Confluence" /></Inline>}
              {search && busy !== 'search' && (
                <Stack space="space.150">
                  <Text color="color.text.subtle">
                    {search.candidates.length
                      ? `Every page below was opened and checked: it really contains the claim. Untick any that aren't real uses.`
                      : 'No pages contain this claim yet. Search can lag behind new pages: add a page by its link instead.'}
                  </Text>
                  {search.searchError && <Text color="color.text.warning">{`Search problem: ${search.searchError}`}</Text>}
                  {search.candidates.map((c) => (
                    <Box key={c.pageId} xcss={S.candidate}>
                      <Stack space="space.100">
                        <Inline spread="space-between" alignBlock="center">
                          {c.alreadyAdded
                            ? <Text weight="semibold">{c.title}</Text>
                            : <Checkbox isChecked={Boolean(picked[c.pageId])} onChange={(e) => setPicked({ ...picked, [c.pageId]: e.target.checked })} label={c.title} />}
                          {c.alreadyAdded ? <Lozenge>Already tracked</Lozenge> : (c.url && <Link href={c.url} openNewTab>Open</Link>)}
                        </Inline>
                        <Quote>{c.quote}</Quote>
                        {c.ownerId && <Meta label="Owner"><User accountId={c.ownerId} /></Meta>}
                      </Stack>
                    </Box>
                  ))}
                  <Inline><Button appearance="subtle" iconBefore="refresh" onClick={doSearch}>Search again</Button></Inline>
                </Stack>
              )}
            </Box>
          </TabPanel>
          <TabPanel>
            <Box xcss={S.section}>
              <Field id="page-link" label="Confluence page link" required help="The Recall opens the page and checks the claim is really there.">
                <Textfield id="page-link" defaultValue={link} onChange={(e) => setLink(e.target.value)} placeholder="https://your-site.atlassian.net/wiki/spaces/MKT/pages/123456/Pricing" />
              </Field>
            </Box>
          </TabPanel>
          <TabPanel>
            <Box xcss={S.section}>
              <Stack space="space.200">
                <Text color="color.text.subtle">Websites, decks and proposals outside Atlassian. During a recall, their owner confirms the fix with a link or note.</Text>
                <Field id="ext-title" label="Name" required>
                  <Textfield id="ext-title" defaultValue={ext.title} onChange={(e) => setExt({ ...ext, title: e.target.value })} placeholder="Public website pricing page" />
                </Field>
                <Field id="ext-url" label="Link" required help="Must start with https://">
                  <Textfield id="ext-url" defaultValue={ext.url} onChange={(e) => setExt({ ...ext, url: e.target.value })} placeholder="https://example.com/pricing" />
                </Field>
                <Field id="ext-owner" label="Owner" required>
                  <UserPicker id="ext-owner" name="ext-owner" label="Owner" onChange={(u) => setExt({ ...ext, ownerId: u?.id || null })} />
                </Field>
                <Field id="ext-quote" label="Where it says it" help="Optional, for example: Slide 4">
                  <Textfield id="ext-quote" defaultValue={ext.quote} onChange={(e) => setExt({ ...ext, quote: e.target.value })} />
                </Field>
              </Stack>
            </Box>
          </TabPanel>
        </Tabs>
        {error && <SectionMessage appearance="error" title="Can't add that"><Text>{error}</Text></SectionMessage>}
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Close</Button>
        {primary}
      </ModalFooter>
    </Modal>
  );
};

const StartRecallModal = ({ claimId, early, onClose, onDone }) => {
  const [setup, setSetup] = useState(null);
  const [error, setError] = useState(null);
  const [replacement, setReplacement] = useState('');
  const [remove, setRemove] = useState(false);
  const [projectId, setProjectId] = useState(null);
  const [picked, setPicked] = useState({});
  const [earlyReason, setEarlyReason] = useState('');
  const [busy, run] = useAsync();

  useEffect(() => {
    call('recallSetup', { claimId }).then((s) => {
      setSetup(s);
      setProjectId(s.defaultProjectId || s.projects[0]?.id || null);
      const next = {};
      s.places.filter((p) => p.state !== 'FIXED_VERIFIED' && p.state !== 'FIXED_CONFIRMED').forEach((p) => { next[p.id] = true; });
      setPicked(next);
    }).catch((e) => setError(e.message));
  }, [claimId]);

  const chosen = setup ? setup.places.filter((p) => picked[p.id]) : [];
  const start = async () => {
    setError(null);
    try {
      const r = await run('start', () => call('startRecall', {
        claimId, replacement: remove ? '' : replacement, remove, projectId, placeIds: chosen.map((p) => p.id), earlyReason,
      }));
      if (r.started || r.already) onDone(r); else setError(r.message);
    } catch (e) { setError(e.message); }
  };
  const projectOptions = setup ? setup.projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.id })) : [];

  return (
    <Modal onClose={onClose} width="large">
      <ModalHeader><ModalTitle>{early ? 'Recall this claim early' : 'Start recall'}</ModalTitle></ModalHeader>
      <ModalBody>
        {!setup && !error && <Inline alignInline="center"><Spinner label="Loading places" /></Inline>}
        {setup && (
          <Stack space="space.250">
            <Text>{`Each place gets a Jira task assigned to its owner, with the old wording, the new wording and a link. Confluence pages count as fixed only when the claim is really gone.`}</Text>
            {early && (
              <Field id="early-reason" label="Why recall it now?" required help={`This claim is "${CLAIM_STATE[setup.claim.state]?.label}", so a reason is recorded.`}>
                <Textfield id="early-reason" defaultValue={earlyReason} onChange={(e) => setEarlyReason(e.target.value)} placeholder="Legal asked us to stop using it" />
              </Field>
            )}
            <Field id="new-wording" label="Approved new wording" required={!remove}>
              <Textfield id="new-wording" defaultValue={replacement} isDisabled={remove} onChange={(e) => setReplacement(e.target.value)} placeholder="99.5% uptime" />
            </Field>
            <Checkbox isChecked={remove} onChange={(e) => setRemove(e.target.checked)} label="Remove it: there's no replacement wording" />
            <Field id="recall-project" label="Jira project for the tasks" required error={setup.projectsError}>
              <Select inputId="recall-project" options={projectOptions} value={projectOptions.find((o) => o.value === projectId) || null} onChange={(o) => setProjectId(o?.value || null)} placeholder="Choose a project" />
            </Field>
            <Stack space="space.100">
              <Text weight="semibold">Places</Text>
              {setup.places.map((p) => {
                const fixed = p.state === 'FIXED_VERIFIED' || p.state === 'FIXED_CONFIRMED';
                return (
                  <Inline key={p.id} space="space.100" alignBlock="center">
                    <Checkbox isChecked={Boolean(picked[p.id])} isDisabled={fixed} onChange={(e) => setPicked({ ...picked, [p.id]: e.target.checked })}
                      label={`${p.title}${p.kind === 'external' ? ' (outside Atlassian)' : ''}${fixed ? ' — already fixed' : ''}`} />
                  </Inline>
                );
              })}
              {chosen.length < setup.places.length && <HelperMessage>Unticked places stay on the claim without a task. You can create their tasks later.</HelperMessage>}
            </Stack>
          </Stack>
        )}
        {error && <SectionMessage appearance="error" title="The recall didn't start"><Text>{error}</Text></SectionMessage>}
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Cancel</Button>
        <LoadingButton appearance="primary" isLoading={busy === 'start'} isDisabled={!setup || !projectId || (!remove && !replacement.trim()) || (early && earlyReason.trim().length < 5)} onClick={start}>
          {`Create ${plural(chosen.length, 'task')} and start recall`}
        </LoadingButton>
      </ModalFooter>
    </Modal>
  );
};

const ConfirmFixedModal = ({ claimId, place, onClose, onDone }) => {
  const [proof, setProof] = useState('');
  const [error, setError] = useState(null);
  const [busy, run] = useAsync();
  const save = async () => {
    setError(null);
    try { await run('save', () => call('confirmFixed', { claimId, placeId: place.id, proof })); onDone(); } catch (e) { setError(e.message); }
  };
  return (
    <Modal onClose={onClose}>
      <ModalHeader><ModalTitle>Confirm the fix</ModalTitle></ModalHeader>
      <ModalBody>
        <Stack space="space.200">
          <Text>{`"${place.title}" is outside Atlassian, so The Recall can't check it. Add proof that the claim is gone.`}</Text>
          <Field id="fix-proof" label="Link or note" required help="For example the updated page link, or 'Deck v5 uploaded to the sales drive'">
            <Textfield id="fix-proof" defaultValue={proof} onChange={(e) => setProof(e.target.value)} />
          </Field>
          {error && <ErrorMessage>{error}</ErrorMessage>}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Cancel</Button>
        <LoadingButton appearance="primary" isLoading={busy === 'save'} isDisabled={proof.trim().length < 3} onClick={save}>Confirm fixed</LoadingButton>
      </ModalFooter>
    </Modal>
  );
};

const ExcludeModal = ({ claimId, place, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [busy, run] = useAsync();
  const save = async () => {
    setError(null);
    try { await run('save', () => call('excludePlace', { claimId, placeId: place.id, reason })); onDone(); } catch (e) { setError(e.message); }
  };
  return (
    <Modal onClose={onClose}>
      <ModalHeader><ModalTitle>Not a real use</ModalTitle></ModalHeader>
      <ModalBody>
        <Stack space="space.200">
          <Text>{`"${place.title}" won't count toward the recall. The reason is kept in the closing record.`}</Text>
          <Field id="exclude-reason" label="Reason" required>
            <Textfield id="exclude-reason" defaultValue={reason} onChange={(e) => setReason(e.target.value)} placeholder="It quotes a competitor's claim" />
          </Field>
          {error && <ErrorMessage>{error}</ErrorMessage>}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Cancel</Button>
        <LoadingButton appearance="primary" isLoading={busy === 'save'} isDisabled={reason.trim().length < 3} onClick={save}>Mark as not a real use</LoadingButton>
      </ModalFooter>
    </Modal>
  );
};

const DeleteClaimModal = ({ claim, onClose, onDone }) => {
  const [error, setError] = useState(null);
  const [busy, run] = useAsync();
  const del = async () => {
    try { await run('del', () => call('deleteClaim', { claimId: claim.id })); onDone(); } catch (e) { setError(e.message); }
  };
  return (
    <Modal onClose={onClose}>
      <ModalHeader><ModalTitle>Delete this claim?</ModalTitle></ModalHeader>
      <ModalBody>
        <Stack space="space.150">
          <Text>{`"${claim.text}", its places and its history will be deleted from The Recall. Pages and Jira tasks are not changed.`}</Text>
          {error && <ErrorMessage>{error}</ErrorMessage>}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Cancel</Button>
        <LoadingButton appearance="danger" isLoading={busy === 'del'} onClick={del}>Delete claim</LoadingButton>
      </ModalFooter>
    </Modal>
  );
};

const LoadSampleModal = ({ onClose, onDone }) => {
  const [setup, setSetup] = useState(null);
  const [spaceId, setSpaceId] = useState(null);
  const [projectId, setProjectId] = useState(null);
  const [error, setError] = useState(null);
  const [busy, run] = useAsync();
  useEffect(() => {
    call('sampleSetup').then((s) => { setSetup(s); setSpaceId(s.spaces[0]?.id || null); setProjectId((s.defaultProjectId && s.projects.some((p) => p.id === s.defaultProjectId) ? s.defaultProjectId : s.projects[0]?.id) || null); }).catch((e) => setError(e.message));
  }, []);
  const load = async () => {
    setError(null);
    try { const r = await run('load', () => call('loadSample', { spaceId, projectId })); onDone(r); } catch (e) { setError(e.message); }
  };
  const spaceOptions = setup ? setup.spaces.map((s) => ({ label: `${s.name} (${s.key})`, value: s.id })) : [];
  const projectOptions = setup ? setup.projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.id })) : [];
  return (
    <Modal onClose={onClose}>
      <ModalHeader><ModalTitle>Load sample data</ModalTitle></ModalHeader>
      <ModalBody>
        {!setup && !error && <Inline alignInline="center"><Spinner label="Loading spaces and projects" /></Inline>}
        {setup && (
          <Stack space="space.200">
            <Text>Creates six short Confluence pages for Northwind Cloud, a fictional company, and two claims: "99.9% uptime" (used in six places) and "SOC 2 certified". Everything is labelled as sample data and can be removed later.</Text>
            {!setup.confluence.connected && (
              <SectionMessage appearance="warning" title="Confluence isn't connected">
                <Text>Install The Recall in Confluence on this site too, then try again. Sample pages need Confluence.</Text>
              </SectionMessage>
            )}
            <Field id="sample-space" label="Confluence space for the sample pages" required error={setup.spacesError}>
              <Select inputId="sample-space" options={spaceOptions} value={spaceOptions.find((o) => o.value === spaceId) || null} onChange={(o) => setSpaceId(o?.value || null)} placeholder="Choose a space" />
            </Field>
            <Field id="sample-project" label="Jira project for recall tasks" required error={setup.projectsError}>
              <Select inputId="sample-project" options={projectOptions} value={projectOptions.find((o) => o.value === projectId) || null} onChange={(o) => setProjectId(o?.value || null)} placeholder="Choose a project" />
            </Field>
          </Stack>
        )}
        {error && <SectionMessage appearance="error" title="Sample data didn't load"><Text>{error}</Text></SectionMessage>}
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Cancel</Button>
        <LoadingButton appearance="primary" isLoading={busy === 'load'} isDisabled={!spaceId || !projectId} onClick={load}>Load sample data</LoadingButton>
      </ModalFooter>
    </Modal>
  );
};

const RemoveSampleModal = ({ onClose, onDone }) => {
  const [error, setError] = useState(null);
  const [busy, run] = useAsync();
  const remove = async () => {
    try { const r = await run('rm', () => call('removeSample')); onDone(r); } catch (e) { setError(e.message); }
  };
  return (
    <Modal onClose={onClose}>
      <ModalHeader><ModalTitle>Remove sample data?</ModalTitle></ModalHeader>
      <ModalBody>
        <Stack space="space.150">
          <Text>This deletes the sample claims, their history and the six sample Confluence pages. Nothing else is touched. Jira tasks created during a sample recall are listed afterwards for you to delete.</Text>
          {error && <ErrorMessage>{error}</ErrorMessage>}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Cancel</Button>
        <LoadingButton appearance="danger" isLoading={busy === 'rm'} onClick={remove}>Remove sample data</LoadingButton>
      </ModalFooter>
    </Modal>
  );
};

// ---------- Settings ----------

const SettingsView = ({ onSample, onRemoveSample }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [projectId, setProjectId] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, run] = useAsync();
  const load = useCallback(() => call('settings').then((d) => { setData(d); setProjectId(d.projectId); setError(null); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (!data) return <Inline alignInline="center"><Spinner label="Loading settings" /></Inline>;
  const options = data.projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.id }));
  const save = async () => {
    setSaved(null);
    try { const s = await run('save', () => call('saveSettings', { projectId })); setSaved(`Saved. New tasks use the "${s.issueTypeName}" issue type.`); await load(); } catch (e) { setSaved(e.message); }
  };
  return (
    <Box xcss={S.narrow}>
      <Stack space="space.400">
        <Stack space="space.150">
          <Heading size="medium" as="h2">Default Jira project</Heading>
          <Text color="color.text.subtle">Recall tasks are created here unless you choose another project when starting a recall.</Text>
          <Field id="settings-project" label="Project" error={data.projectsError}>
            <Select inputId="settings-project" options={options} value={options.find((o) => o.value === projectId) || null} onChange={(o) => setProjectId(o?.value || null)} placeholder="Choose a project" />
          </Field>
          {data.issueTypeName && <Text size="small" color="color.text.subtle">{`Issue type: ${data.issueTypeName}`}</Text>}
          <Inline space="space.100" alignBlock="center">
            <LoadingButton appearance="primary" isLoading={busy === 'save'} isDisabled={!projectId} onClick={save}>Save project</LoadingButton>
            {saved && <Text size="small">{saved}</Text>}
          </Inline>
        </Stack>
        <Stack space="space.150">
          <Heading size="medium" as="h2">Confluence connection</Heading>
          {data.confluence.connected ? (
            <Inline space="space.100" alignBlock="center"><Lozenge appearance="success" isBold>Connected</Lozenge><Text>The Recall can read pages, find claims and recheck fixes.</Text></Inline>
          ) : (
            <SectionMessage appearance="warning" title="Confluence isn't connected">
              <Stack space="space.100">
                <Text>The Recall needs Confluence to read proof pages and check fixes. A site admin can connect it by installing The Recall in Confluence on this site with the same installation link, or from Confluence admin, Connected apps.</Text>
                <Text size="small" color="color.text.subtle">{`Details: ${data.confluence.error || 'no answer'}`}</Text>
              </Stack>
            </SectionMessage>
          )}
        </Stack>
        <Stack space="space.150">
          <Heading size="medium" as="h2">Sample data</Heading>
          {data.sample?.loaded ? (
            <Stack space="space.100">
              <Text>Sample data for Northwind Cloud is loaded. Sample pages:</Text>
              {data.sample.pages.map((p) => <Inline key={p.title}>{p.url ? <Link href={p.url} openNewTab>{p.title}</Link> : <Text>{p.title}</Text>}</Inline>)}
              <Inline><Button appearance="danger" onClick={onRemoveSample}>Remove sample data</Button></Inline>
            </Stack>
          ) : (
            <Stack space="space.100">
              <Text color="color.text.subtle">Load a ready-made example to see a full recall in under a minute.</Text>
              <Inline><Button onClick={onSample}>Load sample data</Button></Inline>
            </Stack>
          )}
        </Stack>
        <Stack space="space.100">
          <Heading size="medium" as="h2">How verdicts are made</Heading>
          <Text color="color.text.subtle">Fixed rules decide whether a claim is true and whether a place is fixed, so every verdict can be explained. No AI takes part in the verdict, and The Recall sends nothing outside Atlassian. Rovo only explains results in chat.</Text>
        </Stack>
      </Stack>
    </Box>
  );
};

// ---------- App ----------

const App = () => {
  const [tab, setTab] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [claimId, setClaimId] = useState(null);
  const [modal, setModal] = useState(null);
  const [flash, setFlash] = useState(null);
  const [busy, run] = useAsync();
  const timer = useRef(null);

  const load = useCallback(async () => {
    try { setData(await call('center')); setError(null); } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Keep the list fresh while recalls are open, and while sample data is loading.
  const live = Boolean(data && (data.stats?.openRecalls > 0 || data.sample?.loading)) && !claimId;
  useEffect(() => {
    if (!live) return undefined;
    timer.current = setInterval(load, 5000);
    return () => clearInterval(timer.current);
  }, [live, load]);

  const checkNow = async () => {
    setFlash(null);
    try {
      const r = await run('check', () => call('checkNow'));
      setFlash({ title: 'Checked just now', tone: r.errors ? 'warning' : 'success', lines: [`${plural(r.claims, 'claim')} and ${plural(r.places, 'place')} checked${r.errors ? `, ${r.errors} could not be checked` : ''}.`] });
      await load();
    } catch (e) { setFlash({ tone: 'error', title: "Couldn't check", lines: [e.message] }); }
  };
  const breakProof = async () => {
    setFlash(null);
    try {
      const r = await run('break', () => call('breakProof'));
      await load();
      if (r.claim?.id) setClaimId(r.claim.id);
    } catch (e) { setFlash({ tone: 'error', title: "Couldn't break the proof", lines: [e.message] }); }
  };

  if (error && !data) return <Stack space="space.300"><Header showActions={false} /><ErrorBox message={error} onRetry={load} /></Stack>;
  if (!data) return <Stack space="space.300"><Header showActions={false} /><Inline alignInline="center"><Spinner size="large" label="Loading The Recall" /></Inline></Stack>;

  return (
    <Stack space="space.300">
      <Header showActions={!claimId && tab === 0 && data.claims.length > 0} checking={busy === 'check'} onCheck={checkNow} onAdd={() => setModal('add')} />
      <Tabs id="recall-tabs" selected={tab} onChange={(i) => { setTab(i); setClaimId(null); }}>
        <TabList>
          <Tab>Claims</Tab>
          <Tab>Settings</Tab>
        </TabList>
        <TabPanel>
          <Box xcss={S.section}>
            <Stack space="space.300">
              <Flash flash={flash} onClose={() => setFlash(null)} />
              {claimId
                ? <ClaimView claimId={claimId} siteUrl={data.siteUrl} onBack={() => { setClaimId(null); load(); }} onChanged={load} />
                : <CenterList data={data} breaking={busy === 'break'} onOpen={setClaimId} onAdd={() => setModal('add')} onSample={() => setModal('sample')} onBreak={breakProof} onRemoveSample={() => setModal('removeSample')} />}
            </Stack>
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={S.section}>
            <SettingsView onSample={() => setModal('sample')} onRemoveSample={() => setModal('removeSample')} />
          </Box>
        </TabPanel>
      </Tabs>
      <ModalTransition>
        {modal === 'add' && <AddClaimModal me={data.me} onClose={() => setModal(null)} onDone={async (id) => { setModal(null); await load(); setTab(0); setClaimId(id); }} />}
        {modal === 'sample' && <LoadSampleModal onClose={() => setModal(null)} onDone={async (r) => { setModal(null); setFlash(r.already ? { title: r.message, tone: 'information' } : { title: 'Sample data loaded', lines: ['Two claims and six places are ready. Next: Break the proof.'] }); setTab(0); setClaimId(null); await load(); }} />}
        {modal === 'removeSample' && <RemoveSampleModal onClose={() => setModal(null)} onDone={async (r) => { setModal(null); setClaimId(null); setTab(0); setFlash({ title: 'Sample data removed', tone: r.tasks.length || r.pageErrors.length ? 'warning' : 'success', lines: [...(r.tasks.length ? [`Delete these Jira tasks yourself: ${r.tasks.join(', ')}`] : []), ...r.pageErrors.map((p) => `Couldn't delete the page "${p.title}": ${p.error}`)] }); await load(); }} />}
      </ModalTransition>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
