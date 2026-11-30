'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

/** Client cache policy (ARCHITECTURE.md §7): data is fresh for 60 s and refetched on focus. */
const createQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000, refetchOnWindowFocus: true } },
  });

type QueryProviderProps = { readonly children: ReactNode };

/** One `QueryClient` per browser session; created lazily so each server render gets its own. */
export const QueryProvider = ({ children }: QueryProviderProps) => {
  const [queryClient] = useState(createQueryClient);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
};
