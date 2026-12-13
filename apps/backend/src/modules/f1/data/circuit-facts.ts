/**
 * Lap lengths in km by Jolpica `circuitId`, because Jolpica does not serve them (DATA-SOURCES.md
 * §3). Source: the "Circuit Length" of the formula1.com race pages of 2025 and 2026, checked on
 * 2026-12-13. Review before each season: a new circuit needs a line, a changed layout a new length.
 */
const lengthKmByCircuit: ReadonlyMap<string, number> = new Map([
  ['albert_park', 5.278],
  ['americas', 5.513],
  ['bahrain', 5.412],
  ['baku', 6.003],
  ['catalunya', 4.657],
  ['hungaroring', 4.381],
  ['imola', 4.909],
  ['interlagos', 4.309],
  ['jeddah', 6.174],
  ['losail', 5.419],
  ['madring', 5.414],
  ['marina_bay', 4.927],
  ['miami', 5.412],
  ['monaco', 3.337],
  ['monza', 5.793],
  ['red_bull_ring', 4.326],
  ['rodriguez', 4.304],
  ['sepang', 5.543],
  ['shanghai', 5.451],
  ['silverstone', 5.891],
  ['spa', 7.004],
  ['suzuka', 5.807],
  ['vegas', 6.201],
  ['villeneuve', 4.361],
  ['yas_marina', 5.281],
  ['zandvoort', 4.259],
]);

/** Length of the current Grand Prix layout; `undefined` when the circuit is not curated. */
export const findCircuitLengthKm = (jolpicaCircuitId: string): number | undefined =>
  lengthKmByCircuit.get(jolpicaCircuitId);
