import { describe, expect, it } from 'vitest';
import { osiLayers, tcpIpLayers } from './layers.ts';

describe('osiLayers', () => {
  it('lists the seven layers from top to bottom', () => {
    expect(osiLayers.map(({ number }) => number)).toEqual([7, 6, 5, 4, 3, 2, 1]);
  });

  it.each([
    ['application', 'application'],
    ['presentation', 'application'],
    ['session', 'application'],
    ['transport', 'transport'],
    ['network', 'internet'],
    ['dataLink', 'link'],
    ['physical', 'link'],
  ])('maps %s to the TCP/IP layer %s', (id, tcpIpLayer) => {
    expect(osiLayers.find((layer) => layer.id === id)?.tcpIpLayer).toBe(tcpIpLayer);
  });

  it('covers every TCP/IP layer in the same order', () => {
    expect([...new Set(osiLayers.map(({ tcpIpLayer }) => tcpIpLayer))]).toEqual(tcpIpLayers);
  });

  it.each(osiLayers)('$id has distinct example protocols', ({ examples }) => {
    expect(examples.length).toBeGreaterThanOrEqual(1);
    expect(new Set(examples).size).toBe(examples.length);
  });
});
