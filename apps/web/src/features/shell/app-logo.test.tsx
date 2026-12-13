// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AppLogo } from './app-logo.tsx';

afterEach(cleanup);

describe('AppLogo', () => {
  it('paints the mark with the page colour tokens instead of its own colour scheme', () => {
    const { container } = render(<AppLogo height={28} />);

    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.querySelector('path')?.getAttribute('class')).toBe('stroke-text');
    expect(svg?.querySelector('circle')?.getAttribute('class')).toBe('fill-accent');
    expect(container.querySelector('img, style')).toBeNull();
  });

  it('keeps the 68 × 48 aspect ratio of the mark', () => {
    const { container } = render(<AppLogo height={28} />);

    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('height')).toBe('28');
    expect(svg?.getAttribute('width')).toBe('40');
  });
});
