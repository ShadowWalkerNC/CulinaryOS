import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ErrorBoundary } from '@culinaryos/ui';
import { Station } from './pages/Station';
import { KitchenGate } from './KitchenGate';
import './index.css';

const routerBasename =
  typeof window !== 'undefined' &&
  (window.location.pathname === '/kds' || window.location.pathname.startsWith('/kds/'))
    ? '/kds'
    : '/';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary fallbackTitle="Amber OS KDS Recovery">
      <BrowserRouter basename={routerBasename}>
        <Routes>
          {/* Default station — station id from URL param */}
          <Route path="/station/:stationId" element={<KitchenGate><Station /></KitchenGate>} />
          {/* Redirect root and unknown subpaths to expo station */}
          <Route path="/" element={<Navigate to="/station/expo" replace />} />
          <Route path="*" element={<Navigate to="/station/expo" replace />} />
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>
);
