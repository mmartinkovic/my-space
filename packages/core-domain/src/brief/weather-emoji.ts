/** WMO weather interpretation codes as Open-Meteo reports them (DATA-SOURCES.md §1). */
const emojiByCodes = [
  { emoji: '☀️', codes: [0] },
  { emoji: '🌤️', codes: [1] },
  { emoji: '⛅', codes: [2] },
  { emoji: '☁️', codes: [3] },
  { emoji: '🌫️', codes: [45, 48] },
  { emoji: '🌦️', codes: [51, 53, 55, 56, 57, 80, 81, 82] },
  { emoji: '🌧️', codes: [61, 63, 65, 66, 67] },
  { emoji: '🌨️', codes: [71, 73, 75, 77, 85, 86] },
  { emoji: '⛈️', codes: [95, 96, 99] },
] as const satisfies readonly { emoji: string; codes: readonly number[] }[];

const emojiOfCode = new Map<number, string>(
  emojiByCodes.flatMap(({ emoji, codes }) => codes.map((code) => [code, emoji] as const)),
);

/** Weather icon for plain-text messages; a thermometer for a code outside the documented set. */
export const weatherEmoji = (weatherCode: number): string => emojiOfCode.get(weatherCode) ?? '🌡️';
