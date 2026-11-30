import { formatNumber } from './format.ts';
import { pluralSk } from './plural.ts';

type Count = { count: number };

const withNumber = (count: number, noun: string): string =>
  `${formatNumber({ value: count, locale: 'sk' })} ${noun}`;

/** Source dictionary: its shape is the `Dictionary` type every other language must satisfy. */
export const sk = {
  nav: {
    dashboard: 'Prehľad',
    calendar: 'Kalendár',
    school: 'Škola',
    inbox: 'Schránka',
    budget: 'Rozpočet',
    f1: 'F1',
    tools: 'Nástroje',
    settings: 'Nastavenia',
  },
  duration: {
    days: ({ count }: Count) =>
      withNumber(count, pluralSk(count, { one: 'deň', few: 'dni', many: 'dňa', other: 'dní' })),
    hours: ({ count }: Count) =>
      withNumber(
        count,
        pluralSk(count, { one: 'hodina', few: 'hodiny', many: 'hodiny', other: 'hodín' }),
      ),
    minutes: ({ count }: Count) =>
      withNumber(
        count,
        pluralSk(count, { one: 'minúta', few: 'minúty', many: 'minúty', other: 'minút' }),
      ),
  },
  auth: {
    login: {
      title: 'Prihlásenie',
      submit: 'Prihlásiť sa cez passkey',
      pending: 'Čakám na passkey…',
      recoveryLink: 'Nemáš prístup k passkey? Použi kód na obnovu',
    },
    errors: {
      /** Failures of the browser's passkey prompt, by reason. */
      ceremony: {
        unsupported: 'Tento prehliadač alebo zariadenie nepodporuje passkey.',
        cancelled: 'Overenie passkey bolo zrušené alebo mu vypršal čas. Skús to znova.',
        'already-registered': 'Tento passkey je už zaregistrovaný. Vyber iné zariadenie.',
        failed: 'Passkey sa nepodarilo použiť. Skús to znova.',
      },
      /** API error codes of the auth routes. */
      api: {
        'challenge-expired': 'Platnosť požiadavky vypršala. Skús to znova.',
        'passkey-verification-failed': 'Passkey sa nepodarilo overiť. Skús to znova.',
        'unknown-passkey': 'Tento passkey tu nie je zaregistrovaný.',
        'invalid-setup-token': 'Token na nastavenie je neplatný alebo mu vypršala platnosť.',
        'setup-unavailable': 'Nastavenie nie je dostupné. Ak už máš passkey, prihlás sa.',
        'invalid-recovery-code': 'Kód na obnovu je neplatný alebo už bol použitý.',
        'passkey-already-registered': 'Tento passkey je už zaregistrovaný.',
        'rate-limited': 'Príliš veľa pokusov. Chvíľu počkaj a skús to znova.',
        unauthorized: 'Platnosť prihlásenia vypršala. Začni odznova.',
        validation: 'Zadané údaje nie sú platné.',
      },
      network: 'Server je nedostupný. Skontroluj pripojenie a skús to znova.',
      unexpected: 'Niečo sa pokazilo. Skús to znova.',
    },
  },
};

export type Dictionary = typeof sk;
