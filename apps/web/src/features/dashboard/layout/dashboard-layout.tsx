import type { Locale } from '@projectu/core-schemas';
import type { ReactNode } from 'react';
import { WidgetBoundary } from '../widget-boundary/widget-boundary.tsx';

export type DashboardWidget = {
  readonly id: string;
  readonly title: string;
  readonly content: ReactNode;
};

type DashboardLayoutProps = {
  readonly locale: Locale;
  /** In display order. */
  readonly widgets: readonly DashboardWidget[];
};

/**
 * The dashboard's widgets: one column, two on wide screens. Each one gets its own boundary here,
 * so a widget cannot be added without it.
 */
export const DashboardLayout = ({ locale, widgets }: DashboardLayoutProps) => (
  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
    {widgets.map(({ id, title, content }) => (
      <WidgetBoundary key={id} locale={locale} title={title}>
        {content}
      </WidgetBoundary>
    ))}
  </div>
);
