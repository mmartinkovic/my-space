// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecoveryCodes, recoveryCodesFileName } from './recovery-codes.tsx';

const codes = Array.from(
  { length: 10 },
  (_, index) => `${String.fromCharCode(65 + index).repeat(4)}-2345-6723-4567`,
);

const stubClipboard = (writeText: (text: string) => Promise<void>) => {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
};

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('RecoveryCodes', () => {
  it('lists every code of the batch', () => {
    render(<RecoveryCodes locale="en" codes={codes} onDone={vi.fn()} />);

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(codes);
  });

  it('copies the codes, one per line, and confirms it', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    stubClipboard(writeText);
    render(<RecoveryCodes locale="en" codes={codes} onDone={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    expect(await screen.findByText('Copied.')).toBeDefined();
    expect(writeText).toHaveBeenCalledWith(codes.join('\n'));
  });

  it.each([
    { case: 'the clipboard refuses', clipboard: true },
    { case: 'there is no clipboard', clipboard: false },
  ])('points to the download when $case', async ({ clipboard }) => {
    if (clipboard)
      stubClipboard(() => Promise.reject(new DOMException('Denied', 'NotAllowedError')));
    render(<RecoveryCodes locale="sk" codes={codes} onDone={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Kopírovať' }));

    expect(
      await screen.findByText('Kopírovanie zlyhalo. Stiahni si kódy alebo si ich opíš.'),
    ).toBeDefined();
  });

  it('offers the codes as a text file download', () => {
    render(<RecoveryCodes locale="en" codes={codes} onDone={vi.fn()} />);

    const link = screen.getByRole('link', { name: 'Download (.txt)' });
    expect(link.getAttribute('download')).toBe(recoveryCodesFileName);
    const href = link.getAttribute('href') ?? '';
    const prefix = 'data:text/plain;charset=utf-8,';
    expect(href.startsWith(prefix)).toBe(true);
    expect(decodeURIComponent(href.slice(prefix.length))).toBe(
      `My Space – recovery codes. Each one works once.\n\n${codes.join('\n')}\n`,
    );
  });

  it('continues only after the owner confirms the codes are saved', () => {
    const onDone = vi.fn();
    render(<RecoveryCodes locale="en" codes={codes} onDone={onDone} />);
    const continueButton = screen.getByRole('button', { name: 'Continue' });

    expect(continueButton.hasAttribute('disabled')).toBe(true);

    fireEvent.click(screen.getByRole('checkbox', { name: 'I have saved the codes' }));
    fireEvent.click(continueButton);

    expect(onDone).toHaveBeenCalledOnce();
  });
});
