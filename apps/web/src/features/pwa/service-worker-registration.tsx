'use client';

import { useEffect } from 'react';
import { registerServiceWorker } from './register-service-worker.ts';

/**
 * Registers the service worker in production builds; in development it would only get in the way
 * of changing assets. Renders nothing.
 */
export const ServiceWorkerRegistration = () => {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    // Not caught on purpose: the app works without the worker, and the browser reports the reason.
    void registerServiceWorker();
  }, []);
  return null;
};
