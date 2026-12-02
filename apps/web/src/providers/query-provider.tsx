'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { createGuardedQueryClient } from '../features/auth/auth-guard.ts';

type QueryProviderProps = { readonly children: ReactNode };

/** One `QueryClient` per browser session; created lazily so each server render gets its own. */
export const QueryProvider = ({ children }: QueryProviderProps) => {
  const [queryClient] = useState(() => createGuardedQueryClient());
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
};
