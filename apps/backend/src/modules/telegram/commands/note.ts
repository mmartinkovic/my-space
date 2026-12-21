import { inboxItemCreateRequestSchema } from '@projectu/core-schemas';
import type { Transaction } from '../../../db/client.ts';
import { tgHtml } from '../../../integrations/telegram/html.ts';
import { createInboxRepository } from '../../inbox/repository.ts';
import type { Reply } from './reply.ts';

/**
 * `/note <text>` and plain text: stores the text as an open inbox item, captured when the message
 * was sent, which may be long before a delayed delivery.
 */
export const captureNote = async ({
  text,
  sentAt,
  tx,
}: {
  readonly text: string;
  readonly sentAt: Date;
  readonly tx: Transaction;
}): Promise<Reply> => {
  if (text === '') {
    return ({ dictionary }) => tgHtml`${dictionary.telegram.note.empty}`;
  }
  // A Telegram message can be a little longer than an inbox item.
  const note = inboxItemCreateRequestSchema.safeParse({ body: text });
  if (!note.success) {
    return ({ dictionary }) => tgHtml`${dictionary.telegram.note.tooLong}`;
  }
  await createInboxRepository(tx).create({
    body: note.data.body,
    source: 'telegram',
    now: sentAt,
  });
  return ({ dictionary }) => tgHtml`${dictionary.telegram.note.saved}`;
};
