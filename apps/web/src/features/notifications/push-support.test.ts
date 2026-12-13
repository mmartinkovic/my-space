import { describe, expect, it } from 'vitest';
import { pushSupport } from './push-support.ts';

const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15';
const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';
const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/150.0.0.0';

describe('pushSupport', () => {
  it.each([
    {
      name: 'iPhone app',
      userAgent: iphone,
      touch: 5,
      standalone: true,
      apis: true,
      expected: 'supported',
    },
    {
      name: 'iPhone app before iOS 16.4',
      userAgent: iphone,
      touch: 5,
      standalone: true,
      apis: false,
      expected: 'unsupported',
    },
    {
      name: 'iPhone browser tab',
      userAgent: iphone,
      touch: 5,
      standalone: false,
      apis: false,
      expected: 'needs-installed-app',
    },
    {
      name: 'iPhone tab with push APIs',
      userAgent: iphone,
      touch: 5,
      standalone: false,
      apis: true,
      expected: 'needs-installed-app',
    },
    {
      name: 'iPad tab in desktop mode',
      userAgent: mac,
      touch: 5,
      standalone: false,
      apis: true,
      expected: 'needs-installed-app',
    },
    {
      name: 'iPad app in desktop mode',
      userAgent: mac,
      touch: 5,
      standalone: true,
      apis: true,
      expected: 'supported',
    },
    {
      name: 'Mac browser tab',
      userAgent: mac,
      touch: 0,
      standalone: false,
      apis: true,
      expected: 'supported',
    },
    {
      name: 'Windows tab with a touch screen',
      userAgent: windows,
      touch: 10,
      standalone: false,
      apis: true,
      expected: 'supported',
    },
    {
      name: 'desktop browser without push',
      userAgent: windows,
      touch: 0,
      standalone: false,
      apis: false,
      expected: 'unsupported',
    },
  ])('$name → $expected', ({ userAgent, touch, standalone, apis, expected }) => {
    expect(pushSupport({ userAgent, maxTouchPoints: touch, standalone, hasPushApis: apis })).toBe(
      expected,
    );
  });
});
