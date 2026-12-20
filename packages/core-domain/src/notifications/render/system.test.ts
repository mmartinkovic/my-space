import { authEventKinds, dataSources } from '@projectu/core-schemas';
import { describe, expect, it } from 'vitest';
import { renderSystemNotification } from './system.ts';

describe('failing source', () => {
  it.each([
    ['sk', 'open_meteo', 'Open-Meteo opakovane zlyháva. Podrobnosti sú na stránke Systém.'],
    [
      'sk',
      'football_data',
      'football-data.org opakovane zlyháva. Podrobnosti sú na stránke Systém.',
    ],
    ['sk', 'jolpica', 'Jolpica F1 opakovane zlyháva. Podrobnosti sú na stránke Systém.'],
    ['sk', 'openf1', 'OpenF1 opakovane zlyháva. Podrobnosti sú na stránke Systém.'],
    ['sk', 'telegram', 'Telegram opakovane zlyháva. Podrobnosti sú na stránke Systém.'],
    ['sk', 'web_push', 'Web Push opakovane zlyháva. Podrobnosti sú na stránke Systém.'],
    ['en', 'open_meteo', 'Open-Meteo keeps failing. See the System page for details.'],
    ['en', 'football_data', 'football-data.org keeps failing. See the System page for details.'],
    ['en', 'jolpica', 'Jolpica F1 keeps failing. See the System page for details.'],
    ['en', 'openf1', 'OpenF1 keeps failing. See the System page for details.'],
    ['en', 'telegram', 'Telegram keeps failing. See the System page for details.'],
    ['en', 'web_push', 'Web Push keeps failing. See the System page for details.'],
  ] as const)('names the source and opens the System page (%s, %s)', (locale, source, body) => {
    expect(
      renderSystemNotification({ params: { reason: 'source_failing', source }, locale }),
    ).toStrictEqual({
      title: locale === 'sk' ? 'Zdroj dát nefunguje' : 'Data source down',
      body,
      path: '/system',
    });
  });

  it('has a case for every source', () => {
    expect(new Set(dataSources)).toStrictEqual(
      new Set(['open_meteo', 'football_data', 'jolpica', 'openf1', 'telegram', 'web_push']),
    );
  });
});

describe('failed backup', () => {
  it.each([
    [
      'sk',
      'Záloha zlyhala',
      'Posledná záloha servera sa nepodarila. Podrobnosti sú na stránke Systém.',
    ],
    [
      'en',
      'Backup failed',
      'The last server backup did not succeed. See the System page for details.',
    ],
  ] as const)('opens the System page (%s)', (locale, title, body) => {
    expect(renderSystemNotification({ params: { reason: 'backup_failed' }, locale })).toStrictEqual(
      { title, body, path: '/system' },
    );
  });
});

describe('security event', () => {
  const notYou = {
    sk: 'Ak to nebolo od teba, otvor Nastavenia → Zabezpečenie, odstráň neznáme passkey a ukonči neznáme prihlásenia.',
    en: 'If this was not you, open Settings → Security, remove unknown passkeys and end unknown sessions.',
  } as const;

  it.each([
    ['sk', 'setup_completed', 'Prvé nastavenie dokončené'],
    ['sk', 'login_succeeded', 'Prihlásenie cez passkey'],
    ['sk', 'login_failed', 'Neúspešný pokus o prihlásenie'],
    ['sk', 'passkey_added', 'Passkey pridaný'],
    ['sk', 'passkey_removed', 'Passkey odstránený'],
    ['sk', 'recovery_code_used', 'Použitý kód na obnovu'],
    ['sk', 'recovery_codes_regenerated', 'Vygenerované nové kódy na obnovu'],
    ['sk', 'session_revoked', 'Prihlásenie ukončené'],
    ['sk', 'ical_token_rotated', 'Odkaz na odber kalendára zmenený'],
    ['sk', 'auth_reset', 'Prístup resetovaný priamo na serveri'],
    ['en', 'setup_completed', 'First setup completed'],
    ['en', 'login_succeeded', 'Signed in with a passkey'],
    ['en', 'login_failed', 'Failed sign-in attempt'],
    ['en', 'passkey_added', 'Passkey added'],
    ['en', 'passkey_removed', 'Passkey removed'],
    ['en', 'recovery_code_used', 'Recovery code used'],
    ['en', 'recovery_codes_regenerated', 'New recovery codes generated'],
    ['en', 'session_revoked', 'Session ended'],
    ['en', 'ical_token_rotated', 'Calendar subscription link changed'],
    ['en', 'auth_reset', 'Access reset directly on the server'],
  ] as const)(
    'names the event, says what to do and opens Settings → Security (%s, %s)',
    (locale, authEvent, eventName) => {
      expect(
        renderSystemNotification({ params: { reason: 'security_event', authEvent }, locale }),
      ).toStrictEqual({
        title: locale === 'sk' ? 'Bezpečnostná udalosť' : 'Security event',
        body: `${eventName}. ${notYou[locale]}`,
        path: '/settings/security',
      });
    },
  );

  it('has a case for every event', () => {
    expect(authEventKinds).toHaveLength(10);
  });
});
