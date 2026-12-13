'use client';

import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { loadErrorMessage } from '../../auth/auth-error.ts';
import { StaleIndicator } from './stale-indicator.tsx';
import { WidgetFailure, WidgetLoading } from './widget-message.tsx';

type WidgetQueryProps<Data> = {
  readonly locale: Locale;
  readonly query: UseQueryResult<Data>;
  readonly children: (data: Data) => ReactNode;
};

/**
 * Renders a widget's query: its data once there is any, even when reloading it fails or the
 * device is offline (then marked as stale), otherwise the loading or the failure state.
 */
export const WidgetQuery = <Data,>({ locale, query, children }: WidgetQueryProps<Data>) => {
  if (query.data !== undefined) {
    return (
      <>
        {(query.isRefetchError || query.isPaused) && (
          <StaleIndicator locale={locale} updatedAt={new Date(query.dataUpdatedAt)} />
        )}
        {children(query.data)}
      </>
    );
  }

  const retry = () => void query.refetch();
  if (query.isError) {
    return (
      <WidgetFailure
        locale={locale}
        message={loadErrorMessage(query.error, locale)}
        onRetry={retry}
      />
    );
  }
  if (query.isPaused) {
    const message = getDictionary(locale).auth.errors.network;
    return <WidgetFailure locale={locale} message={message} onRetry={retry} />;
  }
  return <WidgetLoading locale={locale} />;
};
