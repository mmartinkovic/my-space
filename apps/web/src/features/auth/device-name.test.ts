import { describe, expect, it } from 'vitest';
import { deviceName } from './device-name.ts';

const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
const linux = 'Mozilla/5.0 (X11; Linux x86_64)';
const chromeOs = 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)';
const android = 'Mozilla/5.0 (Linux; Android 10; K)';
const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)';
const ipad = 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X)';
const blink = 'AppleWebKit/537.36 (KHTML, like Gecko)';
const webkit = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';

describe('deviceName', () => {
  it.each([
    [`${windows} ${blink} Chrome/138.0.0.0 Safari/537.36`, 'Chrome · Windows'],
    [`${mac} ${blink} Chrome/138.0.0.0 Safari/537.36`, 'Chrome · macOS'],
    [`${linux} ${blink} Chrome/138.0.0.0 Safari/537.36`, 'Chrome · Linux'],
    [`${chromeOs} ${blink} Chrome/138.0.0.0 Safari/537.36`, 'Chrome · ChromeOS'],
    [`${android} ${blink} Chrome/138.0.0.0 Mobile Safari/537.36`, 'Chrome · Android'],
    [`${iphone} ${webkit} CriOS/138.0.7204.53 Mobile/15E148 Safari/604.1`, 'Chrome · iPhone'],
    [`${windows} ${blink} Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0`, 'Edge · Windows'],
    [`${mac} ${blink} Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0`, 'Edge · macOS'],
    [`${linux} ${blink} Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0`, 'Edge · Linux'],
    [`${android} ${blink} Chrome/138.0.0.0 Mobile Safari/537.36 EdgA/138.0.0.0`, 'Edge · Android'],
    [
      `${iphone} ${webkit} Version/18.0 EdgiOS/138.0.3351.65 Mobile/15E148 Safari/604.1`,
      'Edge · iPhone',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
      'Firefox · Windows',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0',
      'Firefox · macOS',
    ],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'Firefox · Linux'],
    ['Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0', 'Firefox · Android'],
    [`${iphone} ${webkit} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`, 'Firefox · iPhone'],
    [`${mac} ${webkit} Version/18.5 Safari/605.1.15`, 'Safari · macOS'],
    [`${iphone} ${webkit} Version/18.5 Mobile/15E148 Safari/604.1`, 'Safari · iPhone'],
    [`${ipad} ${webkit} Version/18.5 Mobile/15E148 Safari/604.1`, 'Safari · iPad'],
    [`${windows} ${blink} Chrome/137.0.0.0 Safari/537.36 OPR/121.0.0.0`, 'Opera · Windows'],
    [
      `${android} ${blink} SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`,
      'Samsung Internet · Android',
    ],
  ])('names %s', (userAgent, name) => {
    expect(deviceName(userAgent)).toBe(name);
  });

  it.each([
    {
      case: 'the system alone for the app on the iPhone Home Screen',
      userAgent: `${iphone} ${webkit} Mobile/15E148`,
      name: 'iPhone',
    },
    {
      case: 'the browser alone on an unknown system',
      userAgent: 'Mozilla/5.0 (X11; FreeBSD amd64; rv:140.0) Gecko/20100101 Firefox/140.0',
      name: 'Firefox',
    },
    {
      case: 'the system alone when the browser was cut off',
      userAgent: `${windows} ${blink}`,
      name: 'Windows',
    },
  ])('names $case', ({ userAgent, name }) => {
    expect(deviceName(userAgent)).toBe(name);
  });

  it.each(['curl/8.14.1', 'Firefox on a laptop', 'x'.repeat(300), ''])(
    'returns the unrecognised user agent "%s" unchanged',
    (userAgent) => {
      expect(deviceName(userAgent)).toBe(userAgent);
    },
  );
});
