import { formatNumber } from './format.ts';
import { pluralSk } from './plural.ts';

type Count = { count: number };

/** A length of time that is already formatted, e.g. "2 d 4 h". */
type Amount = { amount: string };

type Max = { max: number };

type OnDate = { date: string };

type Nickname = { nickname: string };

/** A subject's code and name, already joined ("PRPR · Programovanie"). */
type SubjectName = { name: string };

type DeviceLabel = { label: string };

type Host = { host: string };

type OnChannel = { channel: string };

type TypeOnChannel = OnChannel & { type: string };

type IpAddress = { ip: string };

/** Place in a list, counted from 1. */
type Position = { number: number };

/** Numbers of IP addresses. */
type AddressDemand = { required: number; available: number };

/** Name of a DNS resolver. */
type Resolver = { resolver: string };

type ResolverStatus = Resolver & { status: number };
type SearchQuery = { query: string };

type ShownOfTotal = { shown: number; total: number };

type Teams = { home: string; away: string };

type FootballResult = Teams & { homeScore: number; awayScore: number };

type AtTime = { time: string };

/** Display name of a data source. */
type SourceName = { source: string };

/** Whole degrees Celsius. */
type Temperatures = { temperature: number; min: number; max: number };

/** A bot command as the owner typed it, without the `/`. */
type CommandName = { name: string };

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
  /** Parts of `formatCountdown`. */
  countdown: {
    days: ({ count }: Count) => withNumber(count, 'd'),
    hours: ({ count }: Count) => withNumber(count, 'h'),
    minutes: ({ count }: Count) => withNumber(count, 'min'),
    now: 'teraz',
    remaining: ({ amount }: Amount) => `o ${amount}`,
    overdue: ({ amount }: Amount) => `${amount} po termíne`,
  },
  pwa: {
    /** Shown by the service worker when the server cannot be reached. */
    offline: {
      title: 'Si offline',
      intro: 'Server je nedostupný. Skontroluj pripojenie a skús to znova.',
      retry: 'Skúsiť znova',
    },
  },
  /** States shared by every dashboard widget. */
  dashboard: {
    widget: {
      loading: 'Načítavam…',
      broken: 'Túto časť sa nepodarilo zobraziť.',
      retry: 'Skúsiť znova',
      stale: ({ date }: OnDate) => `Neaktuálne · aktualizované ${date}`,
    },
  },
  /** The School page (features/deadlines.md). */
  school: {
    views: {
      label: 'Zobraziť',
      open: 'Otvorené',
      done: 'Hotové',
    },
    subjectFilter: 'Predmet',
    allSubjects: 'Všetky predmety',
    /** An archived subject in the filter. */
    archivedSubject: ({ name }: SubjectName) => `${name} (archivovaný)`,
    loading: 'Načítavam termíny…',
    empty: {
      open: 'Nemáš žiadne otvorené termíny.',
      done: 'Za posledných 60 dní nie je nič dokončené.',
    },
    due: 'Termín',
    completed: 'Dokončené',
    priorities: {
      low: 'Nízka priorita',
      medium: 'Stredná priorita',
      high: 'Vysoká priorita',
    },
  },
  auth: {
    login: {
      title: 'Prihlásenie',
      submit: 'Prihlásiť sa cez passkey',
      pending: 'Čakám na passkey…',
      recoveryLink: 'Nemáš prístup k passkey? Použi kód na obnovu',
    },
    setup: {
      title: 'Nastavenie',
      intro: 'Zadaj token na nastavenie zo servera a vytvor si prvý passkey.',
      tokenLabel: 'Token na nastavenie',
      tokenHint: 'SETUP_TOKEN zo súboru .env alebo token, ktorý vypísal príkaz auth:reset.',
      submit: 'Vytvoriť passkey',
      pending: 'Čakám na passkey…',
    },
    recovery: {
      title: 'Obnova prístupu',
      codeIntro: 'Zadaj jeden z kódov na obnovu. Každý kód funguje len raz.',
      codeLabel: 'Kód na obnovu',
      codeHint: 'Na medzerách, pomlčkách ani veľkosti písmen nezáleží.',
      codeSubmit: 'Pokračovať',
      codePending: 'Overujem kód…',
      passkeyIntro: 'Kód je platný. Teraz si zaregistruj nový passkey na tomto zariadení.',
      passkeySubmit: 'Vytvoriť passkey',
      passkeyPending: 'Čakám na passkey…',
    },
    /** Fields shared by the auth forms. */
    fields: {
      nicknameLabel: 'Názov passkey',
      nicknameHint: 'Napríklad iPhone alebo Notebook.',
    },
    validation: {
      tokenRequired: 'Zadaj token na nastavenie.',
      nicknameRequired: 'Zadaj názov passkey.',
      codeRequired: 'Zadaj kód na obnovu.',
      tooLong: ({ max }: Max) =>
        `Najviac ${withNumber(max, pluralSk(max, { one: 'znak', few: 'znaky', many: 'znaku', other: 'znakov' }))}.`,
    },
    /** The batch of recovery codes, shown once after setup and after regeneration. */
    recoveryCodes: {
      title: 'Kódy na obnovu',
      intro:
        'Ulož si tieto kódy na bezpečné miesto. Každý funguje len raz a zobrazia sa iba teraz.',
      copy: 'Kopírovať',
      copied: 'Skopírované.',
      copyFailed: 'Kopírovanie zlyhalo. Stiahni si kódy alebo si ich opíš.',
      download: 'Stiahnuť (.txt)',
      fileHeading: 'kódy na obnovu. Každý funguje len raz.',
      confirm: 'Kódy mám uložené',
      continue: 'Pokračovať',
    },
    /** Confirmation before a sensitive action (step-up, SECURITY.md §3 (3)). */
    stepUp: {
      title: 'Potvrď, že si to ty',
      intro: 'Táto akcia je citlivá. Potvrď ju svojím passkey.',
      confirm: 'Potvrdiť passkey',
      pending: 'Čakám na passkey…',
      cancel: 'Zrušiť',
    },
    /** Settings → Security. */
    security: {
      title: 'Zabezpečenie',
      passkeys: {
        title: 'Passkey',
        intro: 'Passkey, ktorými sa môžeš prihlásiť.',
        loading: 'Načítavam passkey…',
        added: ({ date }: OnDate) => `Pridaný ${date}`,
        lastUsed: ({ date }: OnDate) => `Naposledy použitý ${date}`,
        neverUsed: 'Zatiaľ nepoužitý',
        onlyPasskey:
          'Toto je tvoj jediný passkey, preto ho nemožno odstrániť. Najprv pridaj ďalší.',
        rename: 'Premenovať',
        save: 'Uložiť',
        saving: 'Ukladám…',
        cancel: 'Zrušiť',
        remove: 'Odstrániť',
        removeConfirm: ({ nickname }: Nickname) =>
          `Odstrániť passkey „${nickname}“? Už sa ním nebudeš môcť prihlásiť.`,
        removeSubmit: 'Odstrániť passkey',
        removing: 'Odstraňujem…',
        add: 'Pridať passkey',
        addIntro: 'Vytvor passkey na tomto zariadení alebo na bezpečnostnom kľúči.',
        addSubmit: 'Vytvoriť passkey',
        addPending: 'Čakám na passkey…',
        addDone: 'Passkey bol pridaný.',
      },
      recoveryCodes: {
        title: 'Kódy na obnovu',
        intro: 'Kódom na obnovu sa dostaneš späť, ak prídeš o všetky passkey.',
        loading: 'Načítavam počet kódov…',
        remaining: ({ count }: Count) => {
          const verb = pluralSk(count, {
            one: 'Zostáva',
            few: 'Zostávajú',
            many: 'Zostáva',
            other: 'Zostáva',
          });
          const codes = pluralSk(count, {
            one: 'nepoužitý kód',
            few: 'nepoužité kódy',
            many: 'nepoužitého kódu',
            other: 'nepoužitých kódov',
          });
          return `${verb} ${withNumber(count, codes)}.`;
        },
        noneLeft: 'Nezostáva žiadny nepoužitý kód. Vygeneruj si nové.',
        regenerate: 'Vygenerovať nové kódy',
        regenerateConfirm:
          'Vygenerovať nové kódy? Všetky doterajšie kódy okamžite prestanú fungovať.',
        regenerateSubmit: 'Nahradiť kódy',
        regenerating: 'Generujem…',
        cancel: 'Zrušiť',
      },
      sessions: {
        title: 'Aktívne prihlásenia',
        intro: 'Prehliadače a zariadenia, ktoré majú prístup k tvojmu účtu.',
        loading: 'Načítavam prihlásenia…',
        current: 'Toto prihlásenie',
        recovery: 'Otvorené kódom na obnovu',
        unknownDevice: 'Neznáme zariadenie',
        userAgent: 'Úplná identifikácia prehliadača',
        signedIn: ({ date }: OnDate) => `Prihlásené ${date}`,
        lastSeen: ({ date }: OnDate) => `Naposledy aktívne ${date}`,
        ipAddress: ({ ip }: IpAddress) => `IP adresa ${ip}`,
        revoke: 'Odhlásiť',
        revokeConfirm: 'Ukončiť toto prihlásenie? Zariadenie sa bude musieť prihlásiť znova.',
        revokeSubmit: 'Ukončiť prihlásenie',
        revoking: 'Odhlasujem…',
        cancel: 'Zrušiť',
      },
      signOut: {
        title: 'Odhlásenie',
        intro: 'Ukonči svoj prístup na tomto zariadení alebo naraz na všetkých.',
        here: 'Odhlásiť sa',
        everywhere: 'Odhlásiť sa všade',
        everywhereConfirm:
          'Odhlásiť sa na všetkých zariadeniach vrátane tohto? Na každom sa budeš musieť prihlásiť znova.',
        everywhereSubmit: 'Odhlásiť všetky zariadenia',
        pending: 'Odhlasujem…',
        cancel: 'Zrušiť',
      },
      events: {
        title: 'Posledné udalosti',
        intro: 'Prihlásenia a zmeny zabezpečenia tvojho účtu, od najnovších.',
        loading: 'Načítavam udalosti…',
        empty: 'Zatiaľ žiadne udalosti.',
        /**
         * One text per `auth_event` kind. `session_revoked` is a logout or the end of another
         * session, recorded with the device that asked for it, so its text names neither.
         */
        kinds: {
          setup_completed: 'Prvé nastavenie dokončené',
          login_succeeded: 'Prihlásenie cez passkey',
          login_failed: 'Neúspešný pokus o prihlásenie',
          passkey_added: 'Passkey pridaný',
          passkey_removed: 'Passkey odstránený',
          recovery_code_used: 'Použitý kód na obnovu',
          recovery_codes_regenerated: 'Vygenerované nové kódy na obnovu',
          session_revoked: 'Prihlásenie ukončené',
          ical_token_rotated: 'Odkaz na odber kalendára zmenený',
          auth_reset: 'Prístup resetovaný priamo na serveri',
        },
      },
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
        'passkey-not-found': 'Tento passkey už neexistuje.',
        'last-passkey': 'Posledný passkey nemožno odstrániť.',
        'session-not-found': 'Toto prihlásenie už neexistuje.',
      },
      network: 'Server je nedostupný. Skontroluj pripojenie a skús to znova.',
      unexpected: 'Niečo sa pokazilo. Skús to znova.',
    },
  },
  /** The System page (features/settings-and-system.md "System page"). */
  system: {
    title: 'Systém',
    loading: 'Načítavam stav servera…',
    never: 'Nikdy',
    dataSources: {
      title: 'Dátové zdroje',
      intro: 'Ako odpovedajú externé služby, s ktorými server komunikuje.',
      empty: 'Server zatiaľ nevolal žiadny zdroj.',
      /** One name per `data_source` value, as the provider writes it. */
      names: {
        open_meteo: 'Open-Meteo',
        football_data: 'football-data.org',
        jolpica: 'Jolpica F1',
        openf1: 'OpenF1',
        telegram: 'Telegram',
        web_push: 'Web Push',
      },
      healthy: 'V poriadku',
      failing: ({ count }: Count) =>
        `Zlyháva · ${withNumber(
          count,
          pluralSk(count, { one: 'zlyhanie', few: 'zlyhania', many: 'zlyhania', other: 'zlyhaní' }),
        )} za sebou`,
      lastSuccess: 'Posledný úspech',
      lastFailure: 'Posledné zlyhanie',
      lastError: 'Posledná chyba',
    },
    failedJobs: {
      title: 'Zlyhané úlohy',
      intro: 'Úlohy na pozadí, ktoré zlyhali aj po poslednom pokuse, za posledných 7 dní.',
      empty: 'Za posledných 7 dní nezlyhala žiadna úloha.',
      noError: 'Bez chybovej správy',
      partial: ({ shown, total }: ShownOfTotal) =>
        `Zobrazených ${formatNumber({ value: shown, locale: 'sk' })} najnovších z ${formatNumber({ value: total, locale: 'sk' })}.`,
    },
    backup: {
      title: 'Záloha',
      intro: 'Posledný beh zálohovacieho skriptu na serveri.',
      empty: 'Zálohovací skript zatiaľ nenahlásil žiadny beh.',
      status: { running: 'Beží', succeeded: 'Úspešná', failed: 'Zlyhala' },
      startedAt: 'Spustená',
      finishedAt: 'Dokončená',
      size: 'Veľkosť',
      message: 'Správa',
    },
    /** The notification types and channels are named in `notificationNames`. */
    notifications: {
      title: 'Upozornenia',
      intro: 'Čo server plánuje poslať a ako dopadli posledné upozornenia.',
      loading: 'Načítavam upozornenia…',
      upcoming: {
        title: 'Plánované',
        empty: 'Žiadne upozornenie nie je naplánované.',
      },
      recent: {
        title: 'Posledné',
        empty: 'Zatiaľ nebolo odoslané žiadne upozornenie.',
      },
      /** One name per `notification_status` value. */
      status: {
        pending: 'Čaká',
        sending: 'Odosiela sa',
        sent: 'Odoslané',
        failed: 'Zlyhalo',
        cancelled: 'Zrušené',
        expired: 'Vypršalo',
      },
      scheduledFor: 'Naplánované na',
      sentAt: 'Odoslané o',
      error: 'Chyba',
      delivered: 'Doručené',
      undelivered: 'Nedoručené',
      noPushSubscription: 'Upozornenia nie sú povolené na žiadnom zariadení.',
      enablePush: 'Povoliť v nastaveniach',
    },
    server: {
      title: 'Server',
      appVersion: 'Verzia aplikácie',
      unknownVersion: 'Neznáma (lokálny beh)',
      databaseSize: 'Veľkosť databázy',
    },
  },
  /** The Settings pages (features/settings-and-system.md "Settings"); Security is in `auth`. */
  settings: {
    notifications: {
      title: 'Upozornenia',
      loadingSettings: 'Načítavam nastavenia upozornení…',
      push: {
        title: 'Upozornenia na tomto zariadení',
        intro: 'Prídu, aj keď je aplikácia zatvorená.',
        loading: 'Zisťujem stav upozornení…',
        enable: 'Zapnúť na tomto zariadení',
        enabling: 'Zapínam…',
        enabled: 'Na tomto zariadení sú zapnuté.',
        blocked:
          'Upozornenia sú pre túto aplikáciu zakázané. Povoľ ich v nastaveniach zariadenia alebo prehliadača.',
        /** iOS gives Web Push only to apps opened from the Home Screen. */
        needsInstalledApp:
          'Na iPhone a iPade sa dajú zapnúť len v aplikácii otvorenej z plochy, nie v prehliadači.',
        unsupported: 'Tento prehliadač upozornenia nepodporuje.',
        notAllowed: 'Upozornenia neboli povolené.',
        notConfigured: 'Na serveri chýbajú kľúče VAPID, preto sa upozornenia nedajú použiť.',
        failed: 'Upozornenia sa nepodarilo zapnúť. Skús to znova.',
        testIntro: 'Testovacie upozornenie príde na každé zariadenie, kde sú zapnuté.',
        test: 'Poslať testovacie upozornenie',
        testing: 'Posielam…',
        delivered: ({ count }: Count) =>
          `Odoslané na ${withNumber(
            count,
            pluralSk(count, {
              one: 'zariadenie',
              few: 'zariadenia',
              many: 'zariadenia',
              other: 'zariadení',
            }),
          )}.`,
        undelivered: ({ count }: Count) =>
          `Zlyhalo na ${withNumber(
            count,
            pluralSk(count, {
              one: 'zariadení',
              few: 'zariadeniach',
              many: 'zariadenia',
              other: 'zariadeniach',
            }),
          )}.`,
        noDevices: 'Upozornenia zatiaľ nie sú zapnuté na žiadnom zariadení.',
      },
      devices: {
        title: 'Zariadenia s upozorneniami',
        intro: 'Zariadenia, na ktoré server posiela upozornenia.',
        loading: 'Načítavam zariadenia…',
        empty: 'Žiadne zariadenie zatiaľ nemá zapnuté upozornenia.',
        current: 'Toto zariadenie',
        pushService: ({ host }: Host) => `Push služba ${host}`,
        added: ({ date }: OnDate) => `Pridané ${date}`,
        lastDelivered: ({ date }: OnDate) => `Posledné doručené upozornenie ${date}`,
        neverDelivered: 'Zatiaľ nebolo doručené žiadne upozornenie',
        failing: ({ count }: Count) =>
          `Upozornenia sa nedarí doručiť · ${withNumber(
            count,
            pluralSk(count, {
              one: 'zlyhanie',
              few: 'zlyhania',
              many: 'zlyhania',
              other: 'zlyhaní',
            }),
          )} za sebou`,
        labelLabel: 'Názov zariadenia',
        labelHint: 'Napríklad iPhone alebo Notebook.',
        labelRequired: 'Zadaj názov zariadenia.',
        rename: 'Premenovať',
        save: 'Uložiť',
        saving: 'Ukladám…',
        cancel: 'Zrušiť',
        remove: 'Odstrániť',
        removeConfirm: ({ label }: DeviceLabel) =>
          `Odstrániť zariadenie „${label}“? Upozornenia naň prestanú chodiť.`,
        removeSubmit: 'Odstrániť zariadenie',
        removing: 'Odstraňujem…',
      },
      telegram: {
        title: 'Telegram',
        testIntro:
          'Testovacia správa od bota príde do tvojho chatu v Telegrame, aj počas tichých hodín.',
        test: 'Poslať testovaciu správu',
        testing: 'Posielam…',
        delivered: 'Odoslané. Správa je v tvojom chate v Telegrame.',
        /** One text per `reason` of `POST /api/telegram/test`. */
        failures: {
          rejected:
            'Telegram správu odmietol. Skontroluj token bota a ID chatu na serveri a to, či bot nie je zablokovaný.',
          'rate-limited': 'Telegram teraz obmedzuje správy od bota. Skús to neskôr.',
          unreachable: 'Server nedostal od Telegramu použiteľnú odpoveď. Skús to neskôr.',
        },
        notConfigured: 'Bot nie je na serveri nastavený: chýba token bota alebo ID chatu.',
        /** Whether messages sent to the bot reach this app (`GET /api/telegram/status`). */
        webhook: {
          loading: 'Zisťujem stav bota…',
          retry: 'Skúsiť znova',
          /** One text per `status` of the response. */
          status: {
            'not-configured':
              'Server správy pre bota neprijíma. V súbore .env musia byť TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET a TELEGRAM_ALLOWED_CHAT_ID.',
            unreachable:
              'Stav bota sa nepodarilo zistiť: server nedostal od Telegramu použiteľnú odpoveď.',
            registered: 'Správy, ktoré pošleš botovi, doručuje Telegram tejto aplikácii.',
            'other-url': 'Telegram doručuje správy pre bota na inú adresu, nie tejto aplikácii.',
            'not-registered': 'Telegram nevie, kam má správy pre bota doručovať.',
          },
          pendingUpdates: 'Čaká na doručenie',
          lastDeliveryError: 'Posledná chyba doručenia',
          lastDeliveryErrorAt: 'Čas chyby',
          noDeliveryError: 'Telegram nehlási žiadnu chybu doručenia.',
          findChatId: 'Pošli botovi /start. ID chatu potom vypíše tento príkaz na serveri:',
          registerAfterRestart: 'Po doplnení .env a reštarte backendu spusti na serveri:',
          register: 'Adresu tejto aplikácie nastaví tento príkaz na serveri:',
        },
      },
      matrix: {
        title: 'Kam chodia upozornenia',
        intro:
          'Pri každom druhu upozornenia vyber, či príde ako push na zariadenia, do Telegramu, oboma cestami alebo nikam. Zmena sa uloží hneď.',
        switchLabel: ({ type, channel }: TypeOnChannel) => `${type}: ${channel}`,
        nowhere: 'Neposiela sa nikam.',
        notSaved: ({ channel }: OnChannel) => `Zmena pre ${channel} sa neuložila.`,
      },
      quietHours: {
        title: 'Tiché hodiny',
        intro: 'Upozornenia, ktoré pripadnú do tohto času, počkajú do jeho konca.',
        start: 'Začiatok',
        end: 'Koniec',
        sameTimeOff: 'Rovnaký čas začiatku a konca tiché hodiny vypne.',
        exempt: 'Ranný prehľad a bezpečnostné udalosti prídu aj počas tichých hodín.',
        off: 'Tiché hodiny sú vypnuté.',
        timeRequired: 'Zadaj čas v tvare HH:mm.',
        save: 'Uložiť',
        saving: 'Ukladám…',
        saved: 'Uložené.',
      },
    },
  },
  /** Names of notification types and channels, shared by Settings and the System page. */
  notificationNames: {
    /** One name per `notification_type` value. */
    types: {
      morning_brief: 'Ranný prehľad',
      deadline_reminder: 'Pripomienka termínu',
      football_kickoff: 'Začiatok futbalového zápasu',
      football_result: 'Výsledok futbalového zápasu',
      f1_session_start: 'Začiatok jazdy F1',
      f1_result: 'Výsledky F1',
      budget_limit: 'Limit rozpočtu',
      system: 'Systém',
    },
    /** One name per `channel` value. */
    channels: {
      web_push: 'Web Push',
      telegram: 'Telegram',
    },
  },
  /** Texts of the notifications themselves, rendered by the backend when it sends them. */
  notifications: {
    test: {
      title: 'Testovacie upozornenie',
      body: 'Upozornenia na tomto zariadení fungujú.',
    },
    /** `system` notifications (features/notifications.md "Default routing"). */
    system: {
      sourceFailingTitle: 'Zdroj dát nefunguje',
      sourceFailing: ({ source }: SourceName) =>
        `${source} opakovane zlyháva. Podrobnosti sú na stránke Systém.`,
      backupFailedTitle: 'Záloha zlyhala',
      backupFailed: 'Posledná záloha servera sa nepodarila. Podrobnosti sú na stránke Systém.',
      securityEventTitle: 'Bezpečnostná udalosť',
      /** Follows the event name of the security log. */
      notYou:
        'Ak to nebolo od teba, otvor Nastavenia → Zabezpečenie, odstráň neznáme passkey a ukonči neznáme prihlásenia.',
    },
    /** Sent by `POST /api/telegram/test` to the allowed chat. */
    telegramTest: {
      title: 'Testovacia správa',
      body: 'Upozornenia do tohto chatu v Telegrame prichádzajú.',
    },
  },
  /** Replies of the Telegram bot (features/telegram-bot.md "Commands"), sent as plain text. */
  telegram: {
    /** One description per command of the core-domain catalogue, at most 256 characters. */
    commands: {
      start: 'Spustí bota a ukáže zoznam príkazov',
      help: 'Ukáže zoznam príkazov',
    },
    commandList: 'Príkazy',
    unknownCommand: ({ name }: CommandName) =>
      `Príkaz /${name} nepoznám. Zoznam príkazov ukáže /help.`,
    notACommand: 'Správy bez príkazu zatiaľ nespracúvam. Zoznam príkazov ukáže /help.',
  },
  /** Sport events in notifications (features/notifications.md, features/spoiler-mode.md). */
  sports: {
    /** One name per `f1_session_type` value. */
    f1Sessions: {
      fp1: '1. tréning',
      fp2: '2. tréning',
      fp3: '3. tréning',
      sprint_qualifying: 'Kvalifikácia na šprint',
      sprint: 'Šprint',
      qualifying: 'Kvalifikácia',
      race: 'Preteky',
    },
    notifications: {
      teams: ({ home, away }: Teams) => `${home} – ${away}`,
      /** `time` is a local time, or a local date and time when the event is not today. */
      kickoff: ({ time }: AtTime) => `Výkop: ${time}`,
      sessionStart: ({ time }: AtTime) => `Začiatok: ${time}`,
      footballFinished: ({ home, away }: Teams) => `${home} – ${away} skončil`,
      footballResult: ({ home, away, homeScore, awayScore }: FootballResult) =>
        `${home} – ${away} ${String(homeScore)}:${String(awayScore)}`,
      /** Shown after a result that was not decided in regular time. */
      afterExtraTime: 'po predĺžení',
      afterPenalties: 'p. pk.',
      f1ResultsAvailable: 'Výsledky sú k dispozícii',
      /** Telegram button that marks a hidden event as watched. */
      watched: '👀 Pozreté',
    },
  },
  /** The morning brief (features/morning-brief.md). */
  brief: {
    greeting: 'Dobré ráno',
    nothingScheduled: 'Dnes nie je nič naplánované.',
    more: ({ count }: Count) =>
      `+${withNumber(
        count,
        pluralSk(count, { one: 'ďalší', few: 'ďalšie', many: 'ďalšieho', other: 'ďalších' }),
      )}`,
    counts: {
      deadlines: ({ count }: Count) =>
        withNumber(
          count,
          pluralSk(count, { one: 'termín', few: 'termíny', many: 'termínu', other: 'termínov' }),
        ),
      matches: ({ count }: Count) =>
        withNumber(
          count,
          pluralSk(count, { one: 'zápas', few: 'zápasy', many: 'zápasu', other: 'zápasov' }),
        ),
      f1Sessions: ({ count }: Count) => `${formatNumber({ value: count, locale: 'sk' })}× F1`,
    },
    weather: {
      title: 'Počasie',
      unavailable: 'Počasie nie je k dispozícii',
      temperatures: ({ temperature, min, max }: Temperatures) =>
        `${formatNumber({ value: temperature, locale: 'sk' })} °C (${formatNumber({ value: min, locale: 'sk' })} až ${formatNumber({ value: max, locale: 'sk' })} °C)`,
      precipitation: ({ percent }: { percent: number }) =>
        `zrážky ${formatNumber({ value: percent, locale: 'sk' })} %`,
    },
    deadlines: {
      title: 'Termíny',
      today: ({ time }: { time: string }) => `dnes ${time}`,
      overdue: ({ date }: OnDate) => `po termíne od ${date}`,
    },
    sport: {
      title: 'Dnešný šport',
      mayBeOutdated: 'môže byť neaktuálny',
      /** Marks the Premier League match chosen as the headline of the round. */
      headline: '⭐ zápas kola',
    },
    results: {
      title: 'Včerajšie výsledky',
      hidden: 'výsledok skrytý',
      missing: 'výsledok zatiaľ nie je k dispozícii',
    },
  },
  /** Networking tools (features/network-tools.md). */
  tools: {
    subnet: {
      title: 'Kalkulačka IPv4 podsietí',
      inputLabel: 'Adresa s prefixom alebo maskou',
      inputHint: 'Napríklad 192.168.1.10/24 alebo 192.168.1.10 255.255.255.0.',
      /** One message per `Ipv4ParseError` of core-nettools; an empty field shows the hint. */
      errors: {
        missingMask: 'Doplň prefix alebo masku, napríklad /24.',
        invalidFormat: 'Zadaj jednu adresu a za ňu jeden prefix alebo jednu masku.',
        invalidAddress:
          'Adresa nie je platná. Má štyri čísla od 0 do 255 oddelené bodkami, bez núl na začiatku.',
        invalidMask:
          'Prefix alebo maska nie je platná. Prefix je číslo od 0 do 32, maska napríklad 255.255.255.0.',
      },
      results: {
        title: 'Výsledok',
        network: 'Sieť',
        broadcast: 'Broadcast',
        noBroadcast: 'Žiadny',
        firstHost: 'Prvý hostiteľ',
        lastHost: 'Posledný hostiteľ',
        hostCount: 'Počet hostiteľov',
        addressCount: 'Počet adries',
        mask: 'Maska',
        wildcard: 'Wildcard maska',
        addressClass: 'Trieda',
        addressType: 'Typ adresy',
      },
      addressClasses: {
        A: 'A',
        B: 'B',
        C: 'C',
        D: 'D (multicast)',
        E: 'E (rezervovaná)',
      },
      addressTypes: {
        thisNetwork: 'Táto sieť (0.0.0.0/8)',
        loopback: 'Loopback (127.0.0.0/8)',
        private: 'Súkromná (RFC 1918)',
        cgnat: 'CGNAT (100.64.0.0/10)',
        linkLocal: 'Link-local (169.254.0.0/16)',
        documentation: 'Na dokumentáciu (RFC 5737)',
        multicast: 'Multicast (224.0.0.0/4)',
        broadcast: 'Broadcast (255.255.255.255)',
        reserved: 'Rezervovaná (240.0.0.0/4)',
        public: 'Verejná',
      },
      binary: {
        title: 'Binárny zápis',
        address: 'Adresa',
        mask: 'Maska',
        networkBits: ({ count }: Count) =>
          `Sieť: ${withNumber(count, pluralSk(count, { one: 'bit', few: 'bity', many: 'bitu', other: 'bitov' }))}`,
        hostBits: ({ count }: Count) =>
          `Hostiteľ: ${withNumber(count, pluralSk(count, { one: 'bit', few: 'bity', many: 'bitu', other: 'bitov' }))}`,
      },
    },
    vlsm: {
      title: 'Plánovač VLSM',
      baseLabel: 'Základná sieť s prefixom alebo maskou',
      baseHint: 'Sieť, ktorú chceš rozdeliť, napríklad 192.168.1.0/24.',
      networks: {
        title: 'Potrebné siete',
        rowTitle: ({ number }: Position) => `Sieť ${String(number)}`,
        name: 'Názov',
        hosts: 'Počet hostiteľov',
        add: 'Pridať sieť',
        remove: 'Odstrániť',
        removeLabel: ({ number }: Position) => `Odstrániť sieť ${String(number)}`,
      },
      /** One message per `VlsmError` of core-nettools. */
      problems: {
        noRequirements: 'Zadaj aspoň jednu sieť a počet jej hostiteľov.',
        invalidHostsNeeded: 'Počet hostiteľov musí byť celé číslo, najmenej 1.',
        doesNotFit: ({ required, available }: AddressDemand) => {
          const addresses = (count: number): string =>
            withNumber(
              count,
              pluralSk(count, { one: 'adresu', few: 'adresy', many: 'adresy', other: 'adries' }),
            );
          return `Plán sa nezmestí: potrebuje ${addresses(required)}, ale základná sieť má ${addresses(available)}.`;
        },
      },
      results: {
        title: 'Plán',
        name: 'Názov',
        hostsNeeded: 'Potrebných',
        size: 'Veľkosť',
        network: 'Sieť',
        range: 'Rozsah hostiteľov',
        broadcast: 'Broadcast',
        waste: 'Nevyužitých',
      },
    },
    ipv6: {
      title: 'Kalkulačka IPv6',
      inputLabel: 'Adresa s prefixom',
      inputHint: 'Napríklad 2001:db8::1/64. Platí akýkoľvek skrátený zápis.',
      /** One message per `Ipv6ParseError` of core-nettools; an empty field shows the hint. */
      errors: {
        missingPrefix: 'Doplň prefix, napríklad /64.',
        invalidFormat: 'Zadaj jednu adresu a za ňu jeden prefix.',
        invalidAddress:
          'Adresa nie je platná. Má najviac osem skupín šestnástkových číslic oddelených dvojbodkami, :: môže nahradiť nulové skupiny.',
        invalidPrefix: 'Prefix nie je platný. Je to číslo od 0 do 128 bez núl na začiatku.',
      },
      results: {
        title: 'Výsledok',
        compressed: 'Skrátená adresa',
        full: 'Úplná adresa',
        network: 'Sieť',
        firstAddress: 'Prvá adresa',
        lastAddress: 'Posledná adresa',
        subnet64Count: 'Podsiete /64',
        addressType: 'Typ adresy',
      },
      addressTypes: {
        unspecified: 'Nešpecifikovaná (::)',
        loopback: 'Loopback (::1)',
        ipv4Mapped: 'Mapovaná IPv4 (::ffff:0:0/96)',
        documentation: 'Na dokumentáciu (2001:db8::/32, 3fff::/20)',
        uniqueLocal: 'Unikátna lokálna (fc00::/7)',
        linkLocal: 'Link-local (fe80::/10)',
        multicast: 'Multicast (ff00::/8)',
        globalUnicast: 'Globálna unicast (2000::/3)',
        reserved: 'Rezervovaná',
      },
    },
    dns: {
      title: 'Vyhľadávanie v DNS',
      nameLabel: 'Názov',
      nameHint: 'Doména, napríklad example.com; pri type PTR aj IPv4 alebo IPv6 adresa.',
      typeLabel: 'Typ záznamu',
      compare: 'Opýtať sa oboch resolverov a porovnať',
      submit: 'Vyhľadať',
      pending: 'Vyhľadávam…',
      /** One message per `DnsNameError` of core-nettools. */
      errors: {
        empty: 'Zadaj názov, ktorý chceš vyhľadať.',
        nonAscii: 'Názov s diakritikou zadaj v tvare punycode (xn--…).',
        invalidCharacter: 'Názov môže obsahovať len písmená bez diakritiky, číslice, -, _ a bodky.',
        invalidLabel: 'Každá časť medzi bodkami musí mať 1 až 63 znakov.',
        tooLong: 'Názov je dlhší ako 253 znakov.',
      },
      resolvers: {
        cloudflare: 'Cloudflare',
        google: 'Google',
      },
      failures: {
        network: ({ resolver }: Resolver) => `${resolver} je nedostupný.`,
        http: ({ resolver, status }: ResolverStatus) =>
          `${resolver} odpovedal HTTP stavom ${String(status)}.`,
        invalidResponse: ({ resolver }: Resolver) =>
          `${resolver} poslal odpoveď, ktorá sa nedá prečítať.`,
      },
      result: {
        title: 'Výsledok',
        resolver: 'Resolver',
        fallbackResolver: ({ resolver }: Resolver) => `${resolver} (záložný)`,
        status: 'Stav',
        dnssec: 'DNSSEC (AD)',
        validated: 'Overené',
        notValidated: 'Neoverené',
        answers: 'Odpovede',
        noAnswers: 'Žiadne záznamy.',
        name: 'Názov',
        type: 'Typ',
        ttl: 'TTL (s)',
        data: 'Údaje',
      },
    },
    encoders: {
      title: 'Kódovanie textu',
      encodingLabel: 'Kódovanie',
      /** One label per `TextEncoding` of core-nettools. */
      encodings: {
        base64: 'Base64',
        base64url: 'Base64 pre URL',
        hex: 'Hex',
        url: 'URL kódovanie',
      },
      plainLabel: 'Text',
      plainHint: 'Kóduje sa ako UTF-8.',
      encodedLabel: 'Zakódovaný text',
      encodedHint: 'Pri Base64 a hex sa medzery a nové riadky ignorujú.',
      /** One message per `EncodingError` of core-nettools. */
      errors: {
        invalidCharacter: 'Text obsahuje znak, ktorý do tohto kódovania nepatrí.',
        invalidLength:
          'Dĺžka nesedí: Base64 nemôže končiť jediným znakom a hex potrebuje párny počet číslic.',
        invalidPadding: 'Doplnenie znakmi = nie je platné.',
        malformedPercent: 'Za každým % musia nasledovať dve šestnástkové číslice.',
        invalidUtf8: 'Dekódované bajty nie sú platný text v UTF-8.',
        loneSurrogate: 'Text obsahuje neúplný znak (osamotený surrogate), ktorý sa nedá zakódovať.',
      },
    },
    hashes: {
      title: 'Hashe',
      sourceLabel: 'Čo hashovať',
      sources: { text: 'Text', file: 'Súbor' },
      textLabel: 'Text na hashovanie',
      textHint:
        'Hashuje sa ako UTF-8 presne tak, ako je napísaný, aj s medzerami a novými riadkami.',
      fileLabel: 'Súbor na hashovanie',
      fileHint: 'Súbor sa spracuje priamo v prehliadači a nikam sa neodosiela.',
      pending: 'Počítam hashe…',
      /** One message per `HashError` of the hashes page. */
      errors: {
        loneSurrogate: 'Text obsahuje neúplný znak (osamotený surrogate), ktorý sa nedá zakódovať.',
        fileFailed:
          'Súbor sa nepodarilo spracovať. Mohol byť presunutý alebo zmenený, alebo je pre prehliadač príliš veľký. Vyber ho znova.',
      },
      results: { title: 'Výsledok', hex: 'Hex', base64: 'Base64' },
    },
    whoami: {
      title: 'Moja IP a hlavičky',
      loading: 'Načítavam, ako ťa vidí server…',
      retry: 'Skúsiť znova',
      address: 'IP adresa',
      version: 'Verzia',
      ipVersions: { 4: 'IPv4', 6: 'IPv6' },
      headers: {
        title: 'Hlavičky požiadavky',
        intro:
          'Tak, ako ich dostal server, zoradené podľa názvu. Cookies, prihlasovacie a proxy hlavičky sa nezobrazujú.',
        name: 'Názov',
        value: 'Hodnota',
        empty: 'Server nedostal žiadne iné hlavičky.',
      },
    },
    ports: {
      title: 'Porty a protokoly',
      searchLabel: 'Hľadať port alebo službu',
      searchHint: 'Celé číslo portu alebo časť názvu služby, napríklad 443 alebo ssh.',
      noMatch: ({ query }: SearchQuery) => `Hľadaniu „${query}“ nezodpovedá žiadny port.`,
      table: {
        title: 'Bežné porty',
        port: 'Port',
        protocols: 'Protokol',
        service: 'Služba',
        note: 'Poznámka',
      },
      /** Names of the `PortProtocol` values of core-nettools. */
      protocolNames: { tcp: 'TCP', udp: 'UDP' },
      /** One sentence per `ianaMismatch` value of core-nettools. */
      ianaMismatch: {
        otherService: 'IANA tento port registruje pre inú službu.',
        unassigned: 'IANA tento port nepridelila.',
      },
      /** One note per `CommonPortId` of core-nettools; the ports page checks that none is missing. */
      notes: {
        ftpData: 'Dátové spojenie FTP v aktívnom režime.',
        ftp: 'Riadiace spojenie FTP; heslá idú nešifrovane.',
        ssh: 'Šifrovaný vzdialený prístup, SCP a SFTP.',
        telnet: 'Nešifrovaný vzdialený terminál, nahradený SSH.',
        smtp: 'Prenos pošty medzi poštovými servermi.',
        tacacs: 'Autentifikácia správcov sieťových zariadení (Cisco).',
        dns: 'Bežné dotazy idú cez UDP, veľké odpovede a prenosy zón cez TCP.',
        dhcpServer: 'Server, ktorý prideľuje adresy IPv4.',
        dhcpClient: 'Klient, ktorý žiada o adresu IPv4.',
        tftp: 'Jednoduchý prenos súborov bez autentifikácie, napríklad sieťové bootovanie.',
        http: 'Web bez šifrovania.',
        kerberos: 'Overovanie lístkami, napríklad v Active Directory.',
        pop3: 'Sťahovanie pošty zo schránky, nešifrovane.',
        rpcbind: 'Mapuje služby RPC na porty, potrebuje ho staršie NFS.',
        ntp: 'Synchronizácia času.',
        msRpc: 'Vyhľadávanie služieb RPC vo Windows.',
        netbiosName: 'Preklad mien NetBIOS v starších sieťach Windows.',
        netbiosDatagram: 'Správy NetBIOS bez spojenia.',
        netbiosSession: 'Zdieľanie súborov SMB cez NetBIOS (staršie).',
        imap: 'Prístup k poštovej schránke na serveri, nešifrovane.',
        snmp: 'Dotazy na stav sieťových zariadení.',
        snmpTrap: 'Upozornenia, ktoré zariadenia posielajú sami.',
        bgp: 'Smerovanie medzi autonómnymi systémami.',
        ldap: 'Adresárové služby, napríklad Active Directory.',
        https: 'Web cez TLS; cez UDP beží HTTP/3 (QUIC).',
        smb: 'Zdieľanie súborov a tlačiarní vo Windows priamo cez TCP.',
        smtps: 'Odosielanie pošty klientom cez TLS od začiatku spojenia.',
        ike: 'Dohoda kľúčov pre tunely IPsec.',
        syslog: 'Posielanie logov na centrálny server.',
        rip: 'Jednoduchý smerovací protokol podľa počtu skokov.',
        dhcpv6Client: 'Klient DHCPv6.',
        dhcpv6Server: 'Server DHCPv6.',
        smtpSubmission: 'Odosielanie pošty klientom so STARTTLS.',
        ipp: 'Tlač cez sieť, používa ho CUPS.',
        ldaps: 'LDAP cez TLS.',
        dnsOverTls: 'Šifrované DNS: DoT cez TCP, DoQ cez UDP.',
        rsync: 'Démon rsync na synchronizáciu súborov.',
        imaps: 'IMAP cez TLS.',
        pop3s: 'POP3 cez TLS.',
        openvpn: 'VPN cez TLS, predvolene UDP.',
        msSql: 'Databázový server Microsoft SQL Server.',
        oracle: 'Listener databázy Oracle.',
        l2tp: 'Tunel L2TP, zvyčajne spolu s IPsec.',
        pptp: 'Zastaraná VPN so slabým šifrovaním.',
        radius: 'Overovanie používateľov sietí, napríklad Wi-Fi s 802.1X.',
        radiusAccounting: 'Záznamy o využití siete pre RADIUS.',
        mqtt: 'Správy pre IoT zariadenia; 8883 je verzia cez TLS.',
        nfs: 'Zdieľanie súborov v Unixe a Linuxe.',
        mysql: 'Databázový server MySQL a MariaDB.',
        rdp: 'Vzdialená plocha Windows.',
        stun: 'Zisťovanie verejnej adresy za NAT a relé pre WebRTC.',
        ipsecNatT: 'IPsec zabalený v UDP, aby prešiel cez NAT.',
        vxlan: 'Siete L2 zabalené v UDP, napríklad v dátových centrách.',
        sip: 'Zostavovanie hovorov VoIP.',
        sips: 'SIP cez TLS.',
        mdns: 'Hľadanie zariadení v lokálnej sieti (Bonjour, Avahi).',
        postgresql: 'Databázový server PostgreSQL.',
        vnc: 'Zdieľanie obrazovky; ďalšie obrazovky na 5901 a vyšších.',
        redis: 'Úložisko kľúč–hodnota v pamäti.',
        kubernetesApi: 'API server klastra Kubernetes.',
        httpAlternate: 'Web na vývoj a proxy servery.',
        httpsAlternate: 'Šifrovaný web mimo 443, napríklad administrácia.',
        mongodb: 'Databázový server MongoDB.',
        wireguard: 'Bežný port VPN WireGuard; dá sa zmeniť.',
      },
      layers: {
        title: 'Vrstvy OSI a TCP/IP',
        osi: 'OSI',
        tcpIp: 'TCP/IP',
        examples: 'Príklady',
        /** Names of the `OsiLayerId` values of core-nettools. */
        osiNames: {
          application: 'Aplikačná',
          presentation: 'Prezentačná',
          session: 'Relačná',
          transport: 'Transportná',
          network: 'Sieťová',
          dataLink: 'Linková',
          physical: 'Fyzická',
        },
        /** Names of the `TcpIpLayer` values of core-nettools. */
        tcpIpNames: {
          application: 'Aplikačná',
          transport: 'Transportná',
          internet: 'Internetová',
          link: 'Sieťového rozhrania',
        },
      },
    },
  },
};

export type Dictionary = typeof sk;
