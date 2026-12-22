import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, { Box, Stack, Inline, Text, Button, Spinner, SectionMessage, Lozenge, Link, xcss } from '@forge/react';
import { view } from '@forge/bridge';
import { ClaimLozenge, call } from './shared';

const item = xcss({ paddingBlock: 'space.100', borderTopColor: 'color.border', borderTopStyle: 'solid', borderTopWidth: 'border.width' });
const wrap = xcss({ minWidth: '280px', maxWidth: '420px' });

// Claims on this page: tracked claims found here, with their state and, during a recall, the replacement.
const App = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [siteUrl, setSiteUrl] = useState(null);

  const load = useCallback(() => call('pageClaims').then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { view.getContext().then((c) => setSiteUrl(c?.siteUrl || null)).catch(() => {}); }, []);

  if (error) {
    return (
      <Box xcss={wrap}>
        <SectionMessage appearance="error" title="Can't load claims">
          <Stack space="space.100"><Text>{error}</Text><Inline><Button onClick={load}>Try again</Button></Inline></Stack>
        </SectionMessage>
      </Box>
    );
  }
  if (!data) return <Spinner label="Loading claims" />;

  return (
    <Box xcss={wrap}>
      <Stack space="space.150">
        <Text weight="semibold">The Recall</Text>
        {data.error && <Text color="color.text.subtle">{`This page couldn't be checked: ${data.error}`}</Text>}
        {!data.error && data.claims.length === 0 && data.proofFor.length === 0 && (
          <Text color="color.text.subtle">No tracked claims on this page.</Text>
        )}
        {data.claims.length > 0 && (
          <Box>
            {data.claims.map((c) => (
              <Box key={c.id} xcss={item}>
                <Stack space="space.075">
                  <Inline spread="space-between" alignBlock="center" space="space.100">
                    <Text weight="medium">{`"${c.text}"`}</Text>
                    <ClaimLozenge state={c.state} />
                  </Inline>
                  {!c.onPage && c.tracked && <Text size="small" color="color.text.success">No longer on this page</Text>}
                  {c.state === 'RECALLING' && c.onPage && (
                    <Text size="small">{c.replacementRemove ? 'Remove this claim from the page.' : `Replace it with: "${c.replacement}"`}</Text>
                  )}
                  {c.placeLabel && c.state === 'RECALLING' && <Inline><Lozenge appearance={c.placeState?.startsWith('FIXED') ? 'success' : 'removed'}>{c.placeLabel}</Lozenge></Inline>}
                  {c.taskKey && (siteUrl ? <Link href={`${siteUrl}/browse/${c.taskKey}`} openNewTab>{`Task ${c.taskKey}`}</Link> : <Text size="small">{`Task ${c.taskKey}`}</Text>)}
                  {c.onPage && !c.tracked && c.state !== 'RETIRED' && <Text size="small" color="color.text.subtlest">Found here, but this page isn't recorded as a place yet.</Text>}
                </Stack>
              </Box>
            ))}
          </Box>
        )}
        {data.proofFor.length > 0 && (
          <Stack space="space.075">
            <Text size="small" weight="semibold" color="color.text.subtle">This page is the proof for</Text>
            {data.proofFor.map((c) => (
              <Inline key={c.id} spread="space-between" alignBlock="center" space="space.100">
                <Text size="small">{`"${c.text}"`}</Text>
                <ClaimLozenge state={c.state} bold={false} />
              </Inline>
            ))}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
