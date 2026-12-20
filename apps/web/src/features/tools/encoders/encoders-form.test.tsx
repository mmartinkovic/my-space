// @vitest-environment jsdom
import { getDictionary } from '@projectu/core-i18n';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EncodersForm } from './encoders-form.tsx';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const pagePath = '/tools/encoders';
const texts = getDictionary('en').tools.encoders;

beforeEach(() => {
  window.history.replaceState(null, '', pagePath);
});

afterEach(cleanup);

const plainField = (): HTMLElement => screen.getByRole('textbox', { name: texts.plainLabel });
const encodedField = (): HTMLElement => screen.getByRole('textbox', { name: texts.encodedLabel });
const valueOf = (field: HTMLElement): string =>
  field instanceof HTMLTextAreaElement ? field.value : '';

const chooseEncoding = (label: string): void => {
  fireEvent.click(screen.getByRole('radio', { name: label }));
};

describe('EncodersForm', () => {
  it.each([
    { encoding: texts.encodings.base64, plain: 'Ahoj, svet! ✓', encoded: 'QWhvaiwgc3ZldCEg4pyT' },
    { encoding: texts.encodings.base64url, plain: '??>', encoded: 'Pz8-' },
    { encoding: texts.encodings.hex, plain: 'čaj', encoded: 'c48d616a' },
    { encoding: texts.encodings.url, plain: 'a b&c=ď', encoded: 'a%20b%26c%3D%C4%8F' },
  ])('encodes the typed text with $encoding', ({ encoding, plain, encoded }) => {
    render(<EncodersForm locale="en" />);
    chooseEncoding(encoding);

    fireEvent.change(plainField(), { target: { value: plain } });

    expect(valueOf(encodedField())).toBe(encoded);
    expect(plainField().getAttribute('aria-invalid')).toBe('false');
  });

  it.each([
    { encoding: texts.encodings.base64, encoded: 'QWhvaiwgc3ZldCEg4pyT', plain: 'Ahoj, svet! ✓' },
    { encoding: texts.encodings.base64url, encoded: 'Pz8-', plain: '??>' },
    { encoding: texts.encodings.hex, encoded: 'C4 8D 61 6A', plain: 'čaj' },
    { encoding: texts.encodings.url, encoded: 'a+b%C4%8F', plain: 'a+bď' },
  ])('decodes the typed $encoding text', ({ encoding, encoded, plain }) => {
    render(<EncodersForm locale="en" />);
    chooseEncoding(encoding);

    fireEvent.change(encodedField(), { target: { value: encoded } });

    expect(valueOf(plainField())).toBe(plain);
    expect(encodedField().getAttribute('aria-invalid')).toBe('false');
  });

  it('encodes the text again when another encoding is chosen', () => {
    render(<EncodersForm locale="en" />);
    fireEvent.change(plainField(), { target: { value: 'Hi?' } });
    expect(valueOf(encodedField())).toBe('SGk/');

    chooseEncoding(texts.encodings.hex);
    expect(valueOf(encodedField())).toBe('48693f');

    chooseEncoding(texts.encodings.url);
    expect(valueOf(encodedField())).toBe('Hi%3F');
    expect(valueOf(plainField())).toBe('Hi?');
  });

  it.each([
    { code: 'invalidCharacter', encoding: texts.encodings.base64, encoded: 'SGk_' },
    { code: 'invalidLength', encoding: texts.encodings.hex, encoded: 'abc' },
    { code: 'invalidPadding', encoding: texts.encodings.base64, encoded: 'SGk=x' },
    { code: 'malformedPercent', encoding: texts.encodings.url, encoded: '100%' },
    { code: 'invalidUtf8', encoding: texts.encodings.hex, encoded: 'ff' },
  ] as const)('explains $code and leaves the text alone', ({ code, encoding, encoded }) => {
    render(<EncodersForm locale="en" />);
    chooseEncoding(encoding);
    fireEvent.change(plainField(), { target: { value: 'kept' } });

    fireEvent.change(encodedField(), { target: { value: encoded } });

    const error = screen.getByText(texts.errors[code]);
    expect(encodedField().getAttribute('aria-invalid')).toBe('true');
    expect(encodedField().getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
    expect(valueOf(plainField())).toBe('kept');
    expect(valueOf(encodedField())).toBe(encoded);
  });

  it('explains a lone surrogate in the text and leaves the encoded text alone', () => {
    render(<EncodersForm locale="en" />);
    fireEvent.change(plainField(), { target: { value: 'ok' } });

    fireEvent.change(plainField(), { target: { value: 'ok\uD800' } });

    expect(screen.getByText(texts.errors.loneSurrogate)).toBeDefined();
    expect(plainField().getAttribute('aria-invalid')).toBe('true');
    expect(valueOf(encodedField())).toBe('b2s=');
  });

  it('clears the message once the encoded text is valid again', () => {
    render(<EncodersForm locale="en" />);
    fireEvent.change(encodedField(), { target: { value: 'SGk_' } });

    fireEvent.change(encodedField(), { target: { value: 'SGk' } });

    expect(screen.queryByText(texts.errors.invalidCharacter)).toBeNull();
    expect(valueOf(plainField())).toBe('Hi');
  });

  it('localises the messages', () => {
    render(<EncodersForm locale="sk" />);
    chooseEncoding('URL kódovanie');
    fireEvent.change(screen.getByRole('textbox', { name: 'Zakódovaný text' }), {
      target: { value: '%' },
    });

    expect(
      screen.getByText(getDictionary('sk').tools.encoders.errors.malformedPercent),
    ).toBeDefined();
  });

  it('reads the encoding from the URL and falls back to Base64', () => {
    window.history.replaceState(null, '', `${pagePath}?encoding=hex`);
    render(<EncodersForm locale="en" />);
    expect(screen.getByRole('radio', { name: texts.encodings.hex })).toHaveProperty(
      'checked',
      true,
    );
    cleanup();

    window.history.replaceState(null, '', `${pagePath}?encoding=rot13`);
    render(<EncodersForm locale="en" />);
    expect(screen.getByRole('radio', { name: texts.encodings.base64 })).toHaveProperty(
      'checked',
      true,
    );
  });

  it('keeps only the encoding in the URL, without adding history entries', () => {
    window.history.replaceState(null, '', `${pagePath}?other=1`);
    const entries = window.history.length;
    render(<EncodersForm locale="en" />);

    fireEvent.change(plainField(), { target: { value: 'secret token' } });
    chooseEncoding(texts.encodings.url);

    const params = new URLSearchParams(window.location.search);
    expect([...params.entries()]).toEqual([
      ['other', '1'],
      ['encoding', 'url'],
    ]);
    expect(window.history.length).toBe(entries);
  });
});
