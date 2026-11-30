import { describe, expect, it } from 'vitest';
import { createJobRegistry, type JobDefinition } from './registry.ts';

const handler = () => Promise.resolve();

describe('createJobRegistry', () => {
  it('accepts distinct job names', () => {
    const definitions: JobDefinition[] = [
      { name: 'system.cleanup', cronUtc: '0 3 * * *', handler },
      { name: 'system.heartbeat', cronUtc: '*/5 * * * *', handler },
    ];

    expect(createJobRegistry(definitions)).toEqual(definitions);
  });

  it('rejects a job name registered twice', () => {
    expect(() =>
      createJobRegistry([
        { name: 'system.cleanup', handler },
        { name: 'system.cleanup', cronUtc: '0 3 * * *', handler },
      ]),
    ).toThrow('Job "system.cleanup" is registered more than once');
  });
});
