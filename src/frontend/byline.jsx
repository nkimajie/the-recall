import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Stack, Text, Spinner, SectionMessage } from '@forge/react';
import { invoke } from '@forge/bridge';

// Phase 1: bare Confluence byline. Reads the value saved from Jira to prove storage is shared.
const App = () => {
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    invoke('pageClaims')
      .then((r) => setState({ status: 'ready', value: r.ok ? r.data : null }))
      .catch((e) => setState({ status: 'error', message: e?.message || 'Something went wrong' }));
  }, []);

  if (state.status === 'loading') return <Spinner label="Loading claims" />;
  if (state.status === 'error') {
    return (
      <SectionMessage appearance="error" title="Can't load claims">
        <Text>{state.message}</Text>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.100">
      <Text>No tracked claims on this page yet.</Text>
      <Text>
        {state.value ? `Tracked claims on this page: ${state.value.claims.length}` : 'Could not load.'}
      </Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
