import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/dm-sans';
import './app/globals.css';
import Home from './app/page';
const Join = lazy(() => import('./components/walky/join'));
const Legal = lazy(() => import('./components/walky/legal'));
const path = window.location.pathname.replace(/\/+$/, '') || '/';
const titles: Record<string, string> = {
  '/join': 'Join a Walky',
  '/privacy': 'Privacy — Walky',
  '/terms': 'Terms — Walky',
};
if (titles[path]) document.title = titles[path];
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      {path === '/join' ? (
        <Join />
      ) : path === '/privacy' || path === '/terms' ? (
        <Legal page={path === '/privacy' ? 'privacy' : 'terms'} />
      ) : (
        <Home />
      )}
    </Suspense>
  </React.StrictMode>,
);
