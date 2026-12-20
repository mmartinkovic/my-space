// @vitest-environment jsdom
import { getDictionary } from '@projectu/core-i18n';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HashesForm } from './hashes-form.tsx';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const pagePath = '/tools/hashes';
const texts = getDictionary('en').tools.hashes;

const sha1 = {
  empty: 'da39a3ee5e6b4b0d3255bfef95601890afd80709',
  abc: 'a9993e364706816aba3e25717850c26c9cd0d89d',
  diacritics: 'bcb52806980d1d6c253babae1bbdd6c167da44c4',
};

beforeEach(() => {
  window.history.replaceState(null, '', pagePath);
});

afterEach(cleanup);

const textField = (): HTMLElement => screen.getByRole('textbox', { name: texts.textLabel });
const fileField = (): HTMLElement => screen.getByLabelText(texts.fileLabel);

const chooseSource = (label: string): void => {
  fireEvent.click(screen.getByRole('radio', { name: label }));
};

const chooseFile = (file: File): void => {
  fireEvent.change(fileField(), { target: { files: [file] } });
};

/** A file whose content arrives, or fails to, only when the test says so. */
const createSlowFile = (name: string) => {
  const content = Promise.withResolvers<ArrayBuffer>();
  const file = new File([], name);
  file.arrayBuffer = () => content.promise;
  return {
    file,
    finish: (text: string): void => {
      content.resolve(new TextEncoder().encode(text).buffer);
    },
    fail: (): void => {
      content.reject(new DOMException('The file was moved', 'NotReadableError'));
    },
  };
};

/** Lets everything that is already on its way (file content, digests, state) arrive. */
const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

describe('HashesForm', () => {
  it('hashes the typed text with every algorithm in hex and Base64', async () => {
    render(<HashesForm locale="en" />);

    fireEvent.change(textField(), { target: { value: 'abc' } });

    expect(await screen.findByText(sha1.abc)).toBeDefined();
    expect(screen.getByText('qZk+NkcGgWq6PiVxeFDCbJzQ2J0=')).toBeDefined();
    expect(screen.getAllByRole('heading', { level: 3 }).map((node) => node.textContent)).toEqual([
      'SHA-1',
      'SHA-256',
      'SHA-384',
      'SHA-512',
    ]);
  });

  it('shows the digests of the empty text at first', async () => {
    render(<HashesForm locale="en" />);

    expect(await screen.findByText(sha1.empty)).toBeDefined();
  });

  it('explains a lone surrogate and hides the digests', async () => {
    render(<HashesForm locale="en" />);
    fireEvent.change(textField(), { target: { value: 'ok\uD800' } });

    expect(await screen.findByText(texts.errors.loneSurrogate)).toBeDefined();
    expect(textField().getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByText(texts.results.title)).toBeNull();
  });

  it('hashes a chosen file', async () => {
    render(<HashesForm locale="en" />);
    chooseSource(texts.sources.file);
    expect(screen.queryByText(texts.results.title)).toBeNull();

    const { file, finish } = createSlowFile('horse.txt');
    chooseFile(file);
    expect(screen.getByRole('status').textContent).toBe(texts.pending);

    finish('Žltý kôň');
    expect(await screen.findByText(sha1.diacritics)).toBeDefined();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('explains a file that cannot be read and recovers with another one', async () => {
    render(<HashesForm locale="en" />);
    chooseSource(texts.sources.file);
    const unreadable = createSlowFile('moved.txt');
    chooseFile(unreadable.file);
    unreadable.fail();

    const error = await screen.findByRole('alert');
    expect(error.textContent).toBe(texts.errors.fileFailed);
    expect(fileField().getAttribute('aria-invalid')).toBe('true');
    expect(fileField().getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
    expect(screen.queryByText(texts.results.title)).toBeNull();

    const readable = createSlowFile('abc.txt');
    chooseFile(readable.file);
    readable.finish('abc');
    expect(await screen.findByText(sha1.abc)).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not replace a newer result with a late one', async () => {
    render(<HashesForm locale="en" />);
    chooseSource(texts.sources.file);
    const slow = createSlowFile('slow.txt');
    const quick = createSlowFile('quick.txt');
    chooseFile(slow.file);
    chooseFile(quick.file);
    quick.finish('abc');
    await screen.findByText(sha1.abc);

    slow.finish('Žltý kôň');
    await settle();

    expect(screen.getByText(sha1.abc)).toBeDefined();
    expect(screen.queryByText(sha1.diacritics)).toBeNull();
  });

  it('drops the result of a file after switching back to the text', async () => {
    render(<HashesForm locale="en" />);
    fireEvent.change(textField(), { target: { value: 'abc' } });
    chooseSource(texts.sources.file);
    const slow = createSlowFile('slow.txt');
    chooseFile(slow.file);
    chooseSource(texts.sources.text);
    await screen.findByText(sha1.abc);

    slow.finish('Žltý kôň');
    await settle();

    expect(screen.getByText(sha1.abc)).toBeDefined();
    expect(screen.queryByText(sha1.diacritics)).toBeNull();
  });

  it('clears the file when the picker is opened again, so the same file can be chosen', async () => {
    render(<HashesForm locale="en" />);
    chooseSource(texts.sources.file);
    const { file, finish } = createSlowFile('abc.txt');
    chooseFile(file);
    finish('abc');
    await screen.findByText(sha1.abc);

    fireEvent.click(fileField());

    expect(screen.queryByText(sha1.abc)).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps only the source in the URL, without adding history entries', () => {
    window.history.replaceState(null, '', `${pagePath}?other=1`);
    const entries = window.history.length;
    render(<HashesForm locale="en" />);

    fireEvent.change(textField(), { target: { value: 'secret password' } });
    chooseSource(texts.sources.file);

    const params = new URLSearchParams(window.location.search);
    expect([...params.entries()]).toEqual([
      ['other', '1'],
      ['source', 'file'],
    ]);
    expect(window.history.length).toBe(entries);
  });

  it.each([
    { search: '?source=file', checked: texts.sources.file },
    { search: '?source=clipboard', checked: texts.sources.text },
  ])('reads the source from "$search"', ({ search, checked }) => {
    window.history.replaceState(null, '', `${pagePath}${search}`);
    render(<HashesForm locale="en" />);

    expect(screen.getByRole('radio', { name: checked })).toHaveProperty('checked', true);
  });

  it('localises the page', async () => {
    const { hashes } = getDictionary('sk').tools;
    render(<HashesForm locale="sk" />);

    expect(screen.getByRole('textbox', { name: hashes.textLabel })).toBeDefined();
    expect(await screen.findByRole('heading', { name: hashes.results.title })).toBeDefined();
  });
});
