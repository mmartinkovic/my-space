import { describe, expect, it } from 'vitest';
import { telegramUpdateSchema } from './update.ts';

const ownerId = 123_456_789;
/** 2026-03-01T12:00:00Z */
const date = 1_772_366_400;

const message = {
  message_id: 7,
  from: { id: ownerId, is_bot: false, first_name: 'Owner' },
  chat: { id: ownerId, type: 'private' },
  date,
  text: '/note hello',
};

const callbackQuery = {
  id: '4382bfdwdsb323b2d9',
  from: { id: ownerId, is_bot: false, first_name: 'Owner' },
  message: { message_id: 7, chat: { id: ownerId, type: 'private' }, date },
  chat_instance: '-123',
  data: 'watch:1',
};

describe('telegramUpdateSchema', () => {
  it('reads a text message and drops the fields the bot does not use', () => {
    expect(telegramUpdateSchema.parse({ update_id: 10, message })).toEqual({
      kind: 'message',
      updateId: 10,
      chatId: ownerId,
      fromId: ownerId,
      text: '/note hello',
      sentAt: new Date('2026-03-01T12:00:00Z'),
    });
  });

  it('reads a message without text or sender', () => {
    const photo = { ...message, text: undefined, from: undefined };
    expect(telegramUpdateSchema.parse({ update_id: 10, message: photo })).toMatchObject({
      kind: 'message',
      fromId: null,
      text: null,
    });
  });

  it('reads a button press', () => {
    expect(telegramUpdateSchema.parse({ update_id: 11, callback_query: callbackQuery })).toEqual({
      kind: 'callback',
      updateId: 11,
      chatId: ownerId,
      fromId: ownerId,
      callbackQueryId: '4382bfdwdsb323b2d9',
      messageId: 7,
      data: 'watch:1',
    });
  });

  it('reads a button press on a message that is no longer accessible (date 0)', () => {
    const inaccessible = { ...callbackQuery, message: { ...callbackQuery.message, date: 0 } };
    expect(
      telegramUpdateSchema.parse({ update_id: 11, callback_query: inaccessible }),
    ).toMatchObject({ kind: 'callback', messageId: 7 });
  });

  it('reads a button press without a message as one without a chat', () => {
    const inline = { ...callbackQuery, message: undefined, data: undefined };
    expect(telegramUpdateSchema.parse({ update_id: 11, callback_query: inline })).toMatchObject({
      kind: 'callback',
      chatId: null,
      messageId: null,
      data: null,
    });
  });

  it.each(['edited_message', 'channel_post', 'business_message', 'guest_message'])(
    'does not support %s',
    (type) => {
      expect(telegramUpdateSchema.parse({ update_id: 12, [type]: message })).toEqual({
        kind: 'unsupported',
        updateId: 12,
      });
    },
  );

  it.each([
    ['no update id', { message }],
    ['an update id of 0', { update_id: 0, message }],
    ['a fractional update id', { update_id: 1.5, message }],
    ['an update id above the safe integers', { update_id: 2 ** 53, message }],
    ['a message without a chat', { update_id: 1, message: { ...message, chat: undefined } }],
    ['a chat id as a string', { update_id: 1, message: { ...message, chat: { id: '1' } } }],
    ['an array', []],
    ['null', null],
  ])('refuses %s', (_case, update) => {
    expect(telegramUpdateSchema.safeParse(update).success).toBe(false);
  });
});
