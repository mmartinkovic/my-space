import { serviceWorkerPath } from './paths.ts';

/** Registers the worker for the whole app; a worker that is already registered is kept or updated. */
export const registerServiceWorker = (): Promise<ServiceWorkerRegistration> =>
  navigator.serviceWorker.register(serviceWorkerPath, { scope: '/', updateViaCache: 'none' });
