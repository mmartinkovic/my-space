// @vitest-environment jsdom
import { getDictionary } from '@projectu/core-i18n';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DnsLookup } from './dns-lookup.tsx';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const pagePath = '/tools/dns';
const texts = getDictionary('en').tools.dns;

type FakeAnswer = { name: string; type: number; TTL: number; data: string };

const dohBody = ({
  status = 0,
  ad = false,
  answers,
}: {
  status?: number;
  ad?: boolean;
  answers?: FakeAnswer[];
}): string =>
  JSON.stringify({
    Status: status,
    TC: false,
    RD: true,
    RA: true,
    AD: ad,
    CD: false,
    Question: [{ name: 'example.com', type: 1 }],
    ...(answers === undefined ? {} : { Answer: answers }),
  });

type FakeReply = { status: number; body: string } | 'unreachable';

/** A fake `fetch` that answers per resolver host and records the requested URLs. */
const fakeResolvers = (replies: { cloudflare: FakeReply; google?: FakeReply }) => {
  const send = vi.fn((url: string) => {
    const reply = new URL(url).host === 'cloudflare-dns.com' ? replies.cloudflare : replies.google;
    if (reply === undefined || reply === 'unreachable') {
      return Promise.reject(new TypeError('Failed to fetch'));
    }
    return Promise.resolve({
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      text: () => Promise.resolve(reply.body),
    });
  });
  vi.stubGlobal('fetch', send);
  return send;
};

const requestedUrls = (send: ReturnType<typeof fakeResolvers>): URL[] =>
  send.mock.calls.map(([url]) => new URL(url));

beforeEach(() => {
  window.history.replaceState(null, '', pagePath);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const nameInput = (): HTMLElement => screen.getByRole('textbox', { name: texts.nameLabel });

const lookUp = ({ name, type = 'A' }: { name: string; type?: string }): void => {
  fireEvent.change(nameInput(), { target: { value: name } });
  fireEvent.change(screen.getByRole('combobox', { name: texts.typeLabel }), {
    target: { value: type },
  });
  fireEvent.click(screen.getByRole('button', { name: texts.submit }));
};

/** The definition list of a result section as a map from label to value. */
const detailsOf = (section: HTMLElement): Map<string | null, string | null> => {
  const values = within(section).getAllByRole('definition');
  return new Map(
    within(section)
      .getAllByRole('term')
      .map((term, index) => [term.textContent, values[index]?.textContent ?? null] as const),
  );
};

const answerRowsOf = (section: HTMLElement): (string | null)[][] => {
  const table = within(section).getByRole('table');
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    );
};

describe('DnsLookup', () => {
  it.each([
    { value: '', code: 'empty' },
    { value: 'exa mple.com', code: 'invalidCharacter' },
    { value: 'bad..example', code: 'invalidLabel' },
    { value: 'príklad.sk', code: 'nonAscii' },
  ] as const)(
    'rejects "$value" at the field without asking a resolver',
    async ({ value, code }) => {
      const send = fakeResolvers({ cloudflare: { status: 200, body: dohBody({}) } });
      render(<DnsLookup locale="en" />);

      lookUp({ name: value });

      const error = await screen.findByText(texts.errors[code]);
      expect(nameInput().getAttribute('aria-invalid')).toBe('true');
      expect(nameInput().getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
      expect(send).not.toHaveBeenCalled();
      expect(screen.queryByRole('region', { name: texts.result.title })).toBeNull();
    },
  );

  it('clears the name error when the name is edited', async () => {
    fakeResolvers({ cloudflare: { status: 200, body: dohBody({}) } });
    render(<DnsLookup locale="en" />);
    lookUp({ name: 'exa mple.com' });
    await screen.findByText(texts.errors.invalidCharacter);

    fireEvent.change(nameInput(), { target: { value: 'example.com' } });

    expect(screen.queryByText(texts.errors.invalidCharacter)).toBeNull();
    expect(nameInput().getAttribute('aria-invalid')).toBe('false');
  });

  it('shows the answers with type, TTL and the DNSSEC flag', async () => {
    const send = fakeResolvers({
      cloudflare: {
        status: 200,
        body: dohBody({
          ad: true,
          answers: [
            { name: 'www.example.com', type: 5, TTL: 300, data: 'example.com' },
            { name: 'example.com', type: 1, TTL: 60, data: '93.184.215.14' },
          ],
        }),
      },
    });
    render(<DnsLookup locale="en" />);

    lookUp({ name: ' www.example.com ', type: 'A' });

    const result = await screen.findByRole('region', { name: texts.result.title });
    expect(detailsOf(result)).toEqual(
      new Map([
        ['Resolver', 'Cloudflare'],
        ['Status', 'NOERROR'],
        ['DNSSEC (AD)', 'Validated'],
      ]),
    );
    expect(answerRowsOf(result)).toEqual([
      ['www.example.com', 'CNAME', '300', 'example.com'],
      ['example.com', 'A', '60', '93.184.215.14'],
    ]);
    const [url] = requestedUrls(send);
    expect(url?.searchParams.get('name')).toBe('www.example.com');
    expect(url?.searchParams.get('type')).toBe('A');
  });

  it('shows the NXDOMAIN status without records', async () => {
    fakeResolvers({ cloudflare: { status: 200, body: dohBody({ status: 3 }) } });
    render(<DnsLookup locale="en" />);

    lookUp({ name: 'does-not-exist.example', type: 'MX' });

    const result = await screen.findByRole('region', { name: texts.result.title });
    expect(detailsOf(result).get('Status')).toBe('NXDOMAIN');
    expect(detailsOf(result).get('DNSSEC (AD)')).toBe('Not validated');
    expect(within(result).getByText(texts.result.noAnswers)).toBeDefined();
    expect(within(result).queryByRole('table')).toBeNull();
  });

  it.each([
    { name: 'unreachable', cloudflare: 'unreachable' },
    { name: 'a 5xx', cloudflare: { status: 503, body: '' } },
  ] as const)('names Google as the fallback when Cloudflare is $name', async ({ cloudflare }) => {
    const send = fakeResolvers({
      cloudflare,
      google: {
        status: 200,
        body: dohBody({
          answers: [{ name: 'example.com.', type: 1, TTL: 60, data: '93.184.215.14' }],
        }),
      },
    });
    render(<DnsLookup locale="en" />);

    lookUp({ name: 'example.com' });

    const result = await screen.findByRole('region', { name: texts.result.title });
    expect(detailsOf(result).get('Resolver')).toBe('Google (fallback)');
    expect(answerRowsOf(result)).toEqual([['example.com.', 'A', '60', '93.184.215.14']]);
    expect(requestedUrls(send).map((url) => url.host)).toEqual([
      'cloudflare-dns.com',
      'dns.google',
    ]);
  });

  it.each([
    {
      name: 'both are unreachable',
      cloudflare: 'unreachable',
      google: 'unreachable',
      message: 'Google could not be reached.',
    },
    {
      name: 'Cloudflare is rate limited',
      cloudflare: { status: 429, body: '' },
      google: undefined,
      message: 'Cloudflare answered with HTTP status 429.',
    },
    {
      name: 'the body is not a DoH answer',
      cloudflare: { status: 200, body: '<html></html>' },
      google: undefined,
      message: 'Cloudflare sent an answer that cannot be read.',
    },
  ] as const)('explains the failure when $name', async ({ cloudflare, google, message }) => {
    fakeResolvers(google === undefined ? { cloudflare } : { cloudflare, google });
    render(<DnsLookup locale="en" />);

    lookUp({ name: 'example.com' });

    const result = await screen.findByRole('region', { name: texts.result.title });
    expect(within(result).getByText(message)).toBeDefined();
  });

  it('asks both resolvers and shows them side by side when comparing', async () => {
    const send = fakeResolvers({
      cloudflare: {
        status: 200,
        body: dohBody({
          answers: [{ name: 'example.com', type: 16, TTL: 300, data: '"v=spf1 -all"' }],
        }),
      },
      google: { status: 503, body: '' },
    });
    render(<DnsLookup locale="en" />);
    fireEvent.click(screen.getByRole('checkbox', { name: texts.compare }));

    lookUp({ name: 'example.com', type: 'TXT' });

    const cloudflare = await screen.findByRole('region', { name: 'Cloudflare' });
    expect(detailsOf(cloudflare).get('Resolver')).toBe('Cloudflare');
    expect(answerRowsOf(cloudflare)).toEqual([['example.com', 'TXT', '300', '"v=spf1 -all"']]);
    const google = screen.getByRole('region', { name: 'Google' });
    expect(within(google).getByText('Google answered with HTTP status 503.')).toBeDefined();
    expect(screen.queryByRole('region', { name: texts.result.title })).toBeNull();
    expect(
      requestedUrls(send)
        .map((url) => url.host)
        .sort(),
    ).toEqual(['cloudflare-dns.com', 'dns.google']);
  });

  it.each([
    { address: '192.0.2.1', reverse: '1.2.0.192.in-addr.arpa' },
    {
      address: '2001:db8::1',
      reverse: '1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa',
    },
  ])('looks up the reverse name of $address for PTR', async ({ address, reverse }) => {
    const send = fakeResolvers({ cloudflare: { status: 200, body: dohBody({ status: 3 }) } });
    render(<DnsLookup locale="en" />);

    lookUp({ name: address, type: 'PTR' });

    await screen.findByRole('region', { name: texts.result.title });
    const [url] = requestedUrls(send);
    expect(url?.searchParams.get('name')).toBe(reverse);
    expect(url?.searchParams.get('type')).toBe('PTR');
  });

  it('reads the query from the URL', () => {
    window.history.replaceState(null, '', `${pagePath}?name=example.org&type=MX&compare=1`);
    render(<DnsLookup locale="en" />);

    expect(screen.getByDisplayValue('example.org')).toBe(nameInput());
    expect(screen.getByRole('combobox', { name: texts.typeLabel })).toHaveProperty('value', 'MX');
    expect(screen.getByRole('checkbox', { name: texts.compare })).toHaveProperty('checked', true);
  });

  it('ignores an unknown record type in the URL', () => {
    window.history.replaceState(null, '', `${pagePath}?type=ANY`);
    render(<DnsLookup locale="en" />);

    expect(screen.getByRole('combobox', { name: texts.typeLabel })).toHaveProperty('value', 'A');
    expect(screen.getByRole('checkbox', { name: texts.compare })).toHaveProperty('checked', false);
  });

  it('writes the query to the URL on lookup without adding history entries', async () => {
    fakeResolvers({ cloudflare: { status: 200, body: dohBody({}) } });
    window.history.replaceState(null, '', `${pagePath}?other=1`);
    const entries = window.history.length;
    render(<DnsLookup locale="en" />);

    lookUp({ name: 'example.com', type: 'AAAA' });
    await screen.findByRole('region', { name: texts.result.title });

    const params = new URLSearchParams(window.location.search);
    expect(window.location.pathname).toBe(pagePath);
    expect(params.get('name')).toBe('example.com');
    expect(params.get('type')).toBe('AAAA');
    expect(params.get('compare')).toBeNull();
    expect(params.get('other')).toBe('1');
    expect(window.history.length).toBe(entries);
  });

  it('localises the result', async () => {
    fakeResolvers({ cloudflare: 'unreachable', google: { status: 200, body: dohBody({}) } });
    render(<DnsLookup locale="sk" />);
    const sk = getDictionary('sk').tools.dns;

    fireEvent.change(screen.getByRole('textbox', { name: sk.nameLabel }), {
      target: { value: 'example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: sk.submit }));

    const result = await screen.findByRole('region', { name: sk.result.title });
    expect(detailsOf(result).get('Resolver')).toBe('Google (záložný)');
    expect(detailsOf(result).get('DNSSEC (AD)')).toBe('Neoverené');
  });
});
