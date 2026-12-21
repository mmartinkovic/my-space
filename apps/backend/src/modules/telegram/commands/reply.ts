import type { Dictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import type { TelegramHtml } from '../../../integrations/telegram/html.ts';

/** Builds a reply in the owner's language, which is read only when the reply is sent. */
export type Reply = (language: {
  readonly locale: Locale;
  readonly dictionary: Dictionary;
}) => TelegramHtml;
