import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { mapSeasonSchedule } from '../../../integrations/jolpica/mapper.ts';
import { seasonScheduleSchema } from '../../../integrations/jolpica/schemas.ts';
import { findCircuitLengthKm } from './circuit-facts.ts';

const schedule2026: unknown = JSON.parse(
  await readFile(
    new URL('../../../integrations/jolpica/__fixtures__/races-2026.json', import.meta.url),
    'utf8',
  ),
);
const circuitIds = mapSeasonSchedule(seasonScheduleSchema.parse(schedule2026)).map(
  ({ circuit }) => circuit.jolpicaCircuitId,
);

describe('findCircuitLengthKm', () => {
  it.each(circuitIds)('knows a plausible length of the 2026 circuit %s', (circuitId) => {
    const lengthKm = findCircuitLengthKm(circuitId);

    expect(lengthKm).toBeGreaterThan(3);
    expect(lengthKm).toBeLessThan(8);
  });

  it('has no length for a circuit that is not curated', () => {
    expect(findCircuitLengthKm('aintree')).toBeUndefined();
  });
});
