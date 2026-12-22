import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Stack, Heading, Text, Button, SectionMessage, Spinner } from '@forge/react';
import { invoke } from '@forge/bridge';

// Phase 1: bare Recall center. Saves a value that the Confluence byline reads back.
const App = () => {
  const [status, setStatus] = useState('loading');
  const [shared, setShared] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    invoke('center')
      .then((r) => { setShared(r.ok ? r.data : null); setStatus('ready'); })
      .catch((e) => { setError(e?.message || 'Something went wrong'); setStatus('error'); });
  }, []);

  const save = async () => {
    setError(null);
    try {
      const r = await invoke('center'); setShared(r.ok ? r.data : null);
    } catch (e) {
      setError(e?.message || 'Could not save');
    }
  };

  if (status === 'loading') return <Spinner label="Loading The Recall" />;

  return (
    <Stack space="space.200">
      <Heading size="large">The Recall</Heading>
      <Text>When a business claim stops being true, find it everywhere and fix it.</Text>
      {error && (
        <SectionMessage appearance="error" title="Something went wrong">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      <SectionMessage appearance="information" title="Setup check">
        <Text>
          {shared ? `Tracked claims: ${shared.claims.length}` : 'Could not load.'}
        </Text>
      </SectionMessage>
      <Button appearance="primary" onClick={save}>Refresh</Button>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
