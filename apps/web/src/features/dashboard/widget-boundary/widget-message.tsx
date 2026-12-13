import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { secondaryButtonClassName } from '../../auth/guarded-change.tsx';

export const WidgetLoading = ({ locale }: { readonly locale: Locale }) => (
  <p role="status" className="text-muted">
    {getDictionary(locale).dashboard.widget.loading}
  </p>
);

type WidgetFailureProps = {
  readonly locale: Locale;
  readonly message: string;
  readonly onRetry: () => void;
};

/** What a widget shows instead of its content when it has none to show. */
export const WidgetFailure = ({ locale, message, onRetry }: WidgetFailureProps) => (
  <div className="flex flex-col items-start gap-3">
    <p role="alert" className="text-sm text-accent">
      {message}
    </p>
    <button type="button" onClick={onRetry} className={secondaryButtonClassName}>
      {getDictionary(locale).dashboard.widget.retry}
    </button>
  </div>
);
