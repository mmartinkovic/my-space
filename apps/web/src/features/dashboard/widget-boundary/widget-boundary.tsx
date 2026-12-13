'use client';

import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { Component, Suspense, useId, type ReactNode } from 'react';
import { WidgetFailure, WidgetLoading } from './widget-message.tsx';

type RenderErrorBoundaryProps = { readonly locale: Locale; readonly children: ReactNode };

type RenderErrorBoundaryState = { readonly failed: boolean };

/** React itself reports the caught error to the browser console, so it is not logged again here. */
class RenderErrorBoundary extends Component<RenderErrorBoundaryProps, RenderErrorBoundaryState> {
  override readonly state: RenderErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): RenderErrorBoundaryState {
    return { failed: true };
  }

  readonly #retry = () => {
    this.setState({ failed: false });
  };

  override render() {
    const { locale, children } = this.props;
    return this.state.failed ? (
      <WidgetFailure
        locale={locale}
        message={getDictionary(locale).dashboard.widget.broken}
        onRetry={this.#retry}
      />
    ) : (
      children
    );
  }
}

type WidgetBoundaryProps = {
  readonly locale: Locale;
  readonly title: string;
  readonly children: ReactNode;
};

/**
 * A titled dashboard card that contains the failures of its content (ARCHITECTURE.md §8): an error
 * thrown while rendering replaces the content of this card only. Error boundaries do not run on
 * the server; there the `Suspense` fallback takes over and the browser renders the content again.
 */
export const WidgetBoundary = ({ locale, title, children }: WidgetBoundaryProps) => {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <h2 id={headingId} className="text-lg font-title">
        {title}
      </h2>
      <RenderErrorBoundary locale={locale}>
        <Suspense fallback={<WidgetLoading locale={locale} />}>{children}</Suspense>
      </RenderErrorBoundary>
    </section>
  );
};
