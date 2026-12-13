// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BackLink } from './back-link.tsx';

afterEach(cleanup);

describe('BackLink', () => {
  it('links to the parent page and is named after it, without the decorative arrow', () => {
    render(<BackLink href="/" label="Prehľad" />);

    const link = screen.getByRole('link', { name: 'Prehľad' });
    expect(link.getAttribute('href')).toBe('/');
    expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});
