// @vitest-environment jsdom
import { cookieAuth, createApiClient, type FetchLike } from '@projectu/core-api-client';
import { formatDateTime } from '@projectu/core-i18n';
import type { Deadline, Locale, Subject } from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSchoolSource } from './school-api.ts';
import { SchoolView } from './school-view.tsx';

/** Deadlines and subjects as the API sends them: the branded ids exist only after parsing. */
type WireDeadline = Omit<Deadline, 'id' | 'subjectId'> & {
  readonly id: string;
  readonly subjectId: string | null;
};
type WireSubject = Omit<Subject, 'id'> & { readonly id: string };

const now = new Date('2026-12-20T10:00:00.000Z');

const programming: WireSubject = {
  id: '0192f3a4-5b6c-7d8e-8f01-000000000001',
  code: 'PRPR',
  name: 'Programming',
  color: '#3f6e9a',
  status: 'active',
};

const networks: WireSubject = {
  id: '0192f3a4-5b6c-7d8e-8f01-000000000002',
  code: 'SIETE',
  name: 'Networks',
  color: '#4f7f5c',
  status: 'archived',
};

const assignment: WireDeadline = {
  id: '0192f3a4-5b6c-7d8e-9f01-000000000001',
  title: 'Assignment 3',
  subjectId: programming.id,
  dueAt: '2026-12-22T14:20:00.000Z',
  priority: 'high',
  status: 'open',
  completedAt: null,
  notes: '',
  reminderOffsetsDays: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
};

const overdue: WireDeadline = {
  ...assignment,
  id: '0192f3a4-5b6c-7d8e-9f01-000000000002',
  title: 'Lab report',
  subjectId: null,
  dueAt: '2026-12-19T09:00:00.000Z',
  priority: 'medium',
};

const done: WireDeadline = {
  ...assignment,
  id: '0192f3a4-5b6c-7d8e-9f01-000000000003',
  title: 'Essay',
  subjectId: networks.id,
  status: 'done',
  completedAt: '2026-12-18T12:00:00.000Z',
};

type Server = {
  readonly open?: readonly WireDeadline[];
  readonly done?: readonly WireDeadline[];
  readonly subjects?: readonly WireSubject[];
};

const json = (body: object) => Promise.resolve(new Response(JSON.stringify(body)));

/** A fake API: the subjects, and the deadlines of the view the query asks for. */
const answering = ({ open = [], done = [], subjects = [programming, networks] }: Server) =>
  vi.fn<FetchLike>((url) => {
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    if (pathname === '/api/subjects') {
      return json({ subjects });
    }
    return json({ deadlines: searchParams.get('status') === 'done' ? done : open });
  });

const renderView = (fetch: FetchLike, locale: Locale = 'en') => {
  const api = createApiClient({ baseUrl: '', auth: cookieAuth, fetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <SchoolView locale={locale} source={createSchoolSource({ api })} />
    </QueryClientProvider>,
  );
};

const deadlineRequests = (fetch: ReturnType<typeof answering>) =>
  fetch.mock.calls.map(([url]) => url).filter((url) => url.startsWith('/api/deadlines'));

const at = (instant: string, locale: Locale = 'en') =>
  formatDateTime({ instant: new Date(instant), locale, timeZone: 'Europe/Bratislava' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(now);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('SchoolView', () => {
  it('shows a loading state, then the open deadlines of all subjects', async () => {
    const fetch = answering({ open: [overdue, assignment] });
    renderView(fetch);

    expect(screen.getByRole('status').textContent).toBe('Loading the deadlines…');
    const list = await screen.findByRole('list', { name: 'Open' });
    expect(screen.queryByRole('status')).toBeNull();
    expect(
      within(list)
        .getAllByRole('heading', { level: 3 })
        .map(({ textContent }) => textContent),
    ).toEqual(['Lab report', 'Assignment 3']);

    const row = within(list).getByRole('listitem', { name: 'Assignment 3' });
    expect(row.textContent).toContain('in 2 d 4 h');
    expect(row.textContent).toContain(`PRPRDue ${at(assignment.dueAt)}·High priority`);
    expect(within(row).getByText('PRPR').style.backgroundColor).toBe('rgb(63, 110, 154)');
    expect(row.textContent).not.toContain('Completed');

    expect(screen.getByRole('button', { name: 'Open' }).getAttribute('aria-pressed')).toBe('true');
    expect(deadlineRequests(fetch)).toEqual(['/api/deadlines?status=open']);
  });

  it('says that a deadline is overdue in words and in the accent', async () => {
    renderView(answering({ open: [overdue, assignment] }));

    const late = await screen.findByRole('listitem', { name: 'Lab report' });
    expect(within(late).getByText('overdue by 1 d').className).toContain('text-accent');
    expect(late.textContent).toContain(`Due ${at(overdue.dueAt)}·Medium priority`);

    const onTime = screen.getByRole('listitem', { name: 'Assignment 3' });
    expect(within(onTime).getByText('in 2 d 4 h').className).toContain('text-muted');
  });

  it('asks for the done view and shows when each deadline was completed', async () => {
    const fetch = answering({ open: [assignment], done: [done] });
    renderView(fetch);
    await screen.findByRole('list', { name: 'Open' });

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    const row = await screen.findByRole('listitem', { name: 'Essay' });
    expect(row.textContent).toContain(`Completed ${at('2026-12-18T12:00:00.000Z')}`);
    expect(row.textContent).toContain('SIETE');
    expect(row.textContent).not.toContain('in 2 d');
    expect(screen.getByRole('button', { name: 'Done' }).getAttribute('aria-pressed')).toBe('true');
    expect(deadlineRequests(fetch)).toEqual([
      '/api/deadlines?status=open',
      '/api/deadlines?status=done',
    ]);
  });

  it('asks for the deadlines of the chosen subject, and of all again', async () => {
    const fetch = answering({ open: [assignment] });
    renderView(fetch);
    const filter = await screen.findByRole('combobox', { name: 'Subject' });
    await screen.findByRole('option', { name: 'PRPR · Programming' });
    expect(
      within(filter).getByRole('option', { name: 'SIETE · Networks (archived)' }),
    ).toBeDefined();

    fireEvent.change(filter, { target: { value: programming.id } });
    await screen.findByRole('list', { name: 'Open' });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await screen.findByText('Nothing was completed in the last 60 days.');
    fireEvent.change(filter, { target: { value: '' } });
    await screen.findByText('Nothing was completed in the last 60 days.');

    expect(deadlineRequests(fetch)).toEqual([
      '/api/deadlines?status=open',
      `/api/deadlines?status=open&subjectId=${programming.id}`,
      `/api/deadlines?status=done&subjectId=${programming.id}`,
      '/api/deadlines?status=done',
    ]);
  });

  it.each([
    { view: 'Open', text: 'You have no open deadlines.' },
    { view: 'Done', text: 'Nothing was completed in the last 60 days.' },
  ])('says when the $view view is empty', async ({ view, text }) => {
    renderView(answering({}));
    await screen.findByText('You have no open deadlines.');

    fireEvent.click(screen.getByRole('button', { name: view }));

    expect((await screen.findByText(text)).className).toContain('text-muted');
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('moves the countdown on every minute while the page is open', async () => {
    renderView(answering({ open: [{ ...assignment, dueAt: '2026-12-20T13:20:30.000Z' }] }));
    const row = await screen.findByRole('listitem', { name: 'Assignment 3' });
    expect(row.textContent).toContain('in 3 h 20 min');

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(row.textContent).toContain('in 3 h 19 min');
  });

  it('says why the deadlines could not be loaded and keeps the controls', async () => {
    renderView(() => Promise.reject(new TypeError('Failed to fetch')));

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.map(({ textContent }) => textContent)).toContain(
      'The server cannot be reached. Check your connection and try again.',
    );
    expect(screen.getByRole('button', { name: 'Done' })).toBeDefined();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('still lists the deadlines when the subjects cannot be loaded', async () => {
    const fetch = vi.fn<FetchLike>((url) =>
      url.startsWith('/api/subjects')
        ? Promise.resolve(new Response(null, { status: 503 }))
        : json({ deadlines: [assignment] }),
    );
    renderView(fetch);

    const row = await screen.findByRole('listitem', { name: 'Assignment 3' });
    expect(row.textContent).not.toContain('PRPR');
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Try again.');
    expect(screen.getAllByRole('option').map(({ textContent }) => textContent)).toEqual([
      'All subjects',
    ]);
  });

  it('speaks Slovak', async () => {
    renderView(answering({ open: [overdue, assignment] }), 'sk');

    const list = await screen.findByRole('list', { name: 'Otvorené' });
    const row = within(list).getByRole('listitem', { name: 'Assignment 3' });
    expect(row.textContent).toContain('o 2 d 4 h');
    expect(row.textContent).toContain(`Termín ${at(assignment.dueAt, 'sk')}·Vysoká priorita`);
    expect(within(list).getByText('1 d po termíne').className).toContain('text-accent');
    expect(screen.getByRole('group', { name: 'Zobraziť' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Hotové' })).toBeDefined();
    expect(screen.getByRole('combobox', { name: 'Predmet' })).toBeDefined();
    expect(screen.getByRole('option', { name: 'Všetky predmety' })).toBeDefined();
  });
});
