import React from 'react';
import ForgeReconciler, { Text } from '@forge/react';

// Phase 1: bare issue panel.
const App = () => <Text>This issue isn't part of a recall.</Text>;

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
