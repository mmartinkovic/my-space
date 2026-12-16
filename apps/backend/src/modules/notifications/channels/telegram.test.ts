import { describe, expect, it } from 'vitest';
import type { IntegrationError, IntegrationResult } from '../../../integrations/http/fetch-json.ts';
import type { SendMessageRequest, SentMessage } from '../../../integrations/telegram/client.ts';
import { renderHtml } from '../../../integrations/telegram/html.ts';
import type { NotificationContent } from '../dispatcher.ts';
import { createTelegramChannel } from './telegram.ts';

const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
const chatId = 987_654_321;
const textMaxLength = 4096;

const send = async ({
  telegram = { title: 'Title', body: 'Body' },
  answer = { ok: true, data: { messageId: 42, chatId } },
}: {
  readonly telegram?: NotificationContent['telegram'];
  readonly answer?: IntegrationResult<SentMessage>;
} = {}) => {
  const requests: SendMessageRequest[] = [];
  const channel = createTelegramChannel({
    client: {
      sendMessage: (request) => {
        requests.push(request);
        return Promise.resolve(answer);
      },
    },
    chatId,
  });
  const result = await channel({
    content: { webPush: { title: 'Push title', body: 'Push body', path: '/' }, telegram },
    locale: 'sk',
    expiresAt: null,
    log,
  });
  const [request] = requests;
  if (request === undefined || requests.length > 1) {
    throw new Error(`Expected one message, got ${String(requests.length)}`);
  }
  return { result, request, html: renderHtml(request.text) };
};

/** Title and body as Telegram shows them, for texts without entities. */
const shownTexts = (html: string) => {
  const [, title = '', body = ''] = /^<b>(.*)<\/b>\n(.*)$/su.exec(html) ?? [];
  return { title, body, length: title.length + 1 + body.length };
};

describe('createTelegramChannel', () => {
  it('sends the Telegram texts to the allowed chat and reports the message id', async () => {
    const { result, request, html } = await send();

    expect(result).toEqual({ status: 'sent', providerMessageId: '42' });
    expect(request.chatId).toBe(chatId);
    expect(html).toBe('<b>Title</b>\nBody');
    expect(request).not.toHaveProperty('keyboard');
  });

  it('escapes the title and the body and keeps line breaks', async () => {
    const { html } = await send({
      telegram: { title: 'R&D <b>exam</b>', body: 'a < b > c & "d"\n</b><a href="x">' },
    });

    expect(html).toBe(
      '<b>R&amp;D &lt;b&gt;exam&lt;/b&gt;</b>\n' +
        'a &lt; b &gt; c &amp; &quot;d&quot;\n&lt;/b&gt;&lt;a href=&quot;x&quot;&gt;',
    );
  });

  it('passes the keyboard on', async () => {
    const keyboard = [[{ text: 'Watched', callbackData: 'watch:1' }]];

    const { request } = await send({ telegram: { title: 'Title', body: 'Body', keyboard } });

    expect(request.keyboard).toEqual(keyboard);
  });

  it('shortens a long body so that the whole message fits the limit', async () => {
    const { html } = await send({ telegram: { title: 'Title', body: 'x'.repeat(5_000) } });

    const { title, body, length } = shownTexts(html);
    expect(title).toBe('Title');
    expect(body).toMatch(/^x+…$/);
    expect(length).toBe(textMaxLength);
  });

  it('leaves a body that just fits alone', async () => {
    const longest = 'x'.repeat(textMaxLength - 'Title\n'.length);

    const { html } = await send({ telegram: { title: 'Title', body: longest } });

    expect(shownTexts(html).body).toBe(longest);
  });

  it('counts the plain text, not the entities it is escaped to', async () => {
    const body = '&'.repeat(4_000);

    const { html } = await send({ telegram: { title: 'Title', body } });

    expect(html).toBe(`<b>Title</b>\n${'&amp;'.repeat(4_000)}`);
  });

  it('shortens a long title and still shows the body', async () => {
    const { html } = await send({
      telegram: { title: 'y'.repeat(5_000), body: 'x'.repeat(5_000) },
    });

    const { title, body, length } = shownTexts(html);
    expect(title).toBe(`${'y'.repeat(255)}…`);
    expect(body).toMatch(/^x+…$/);
    expect(length).toBe(textMaxLength);
  });

  it.each<{ readonly error: IntegrationError; readonly expected: string }>([
    {
      error: { kind: 'rate-limited', retryAfterMs: 4_200 },
      expected: 'Rate limited, retry in 5 s',
    },
    {
      error: { kind: 'timeout', timeoutMs: 10_000 },
      expected: 'No complete response within 10000 ms',
    },
    { error: { kind: 'network', cause: new Error('detail') }, expected: 'Connection failed' },
    {
      error: { kind: 'http-status', status: 403, bodySample: 'detail' },
      expected: 'Unexpected HTTP status 403',
    },
    {
      error: { kind: 'invalid-response', reason: 'not valid JSON', bodySample: 'detail' },
      expected: 'Invalid response: not valid JSON',
    },
  ])('reports a $error.kind error as failed', async ({ error, expected }) => {
    const { result } = await send({ answer: { ok: false, error } });

    expect(result).toEqual({ status: 'failed', error: expected });
  });
});
