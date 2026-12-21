import { describe, expect, it } from 'vitest';
import { parseTelegramMessage, TELEGRAM_COMMANDS } from './parse.ts';

const spellings = TELEGRAM_COMMANDS.flatMap(({ name, aliases }) =>
  [name, ...aliases].map((spelling) => ({ spelling, name })),
);

describe('TELEGRAM_COMMANDS', () => {
  it('has no name or alias twice', () => {
    const all = spellings.map(({ spelling }) => spelling);
    expect(all).toEqual([...new Set(all)]);
  });

  it.each(spellings)('resolves /$spelling to $name', ({ spelling, name }) => {
    expect(parseTelegramMessage(`/${spelling}`)).toEqual({
      kind: 'command',
      command: name,
      argumentText: '',
    });
  });
});

describe('parseTelegramMessage', () => {
  it.each([
    ['/note kúpiť lístky', 'note', 'kúpiť lístky'],
    ['/n https://example.com/a?b=1', 'note', 'https://example.com/a?b=1'],
    ['/N@SomeBot\nprvý riadok\ndruhý', 'note', 'prvý riadok\ndruhý'],
    ['/note', 'note', ''],
    ['/deadlines', 'deadlines', ''],
    ['/terminy', 'deadlines', ''],
    ['/Terminy', 'deadlines', ''],
    ['/start', 'start', ''],
    ['/help', 'help', ''],
    ['/pomoc', 'help', ''],
    ['/HELP', 'help', ''],
    ['/Pomoc', 'help', ''],
    ['/help@SomeBot', 'help', ''],
    ['/Help@some_bot budget', 'help', 'budget'],
    ['  /help  ', 'help', ''],
    ['\n/help\n', 'help', ''],
    ['/help budget', 'help', 'budget'],
    ['/help   budget  limits ', 'help', 'budget  limits'],
    ['/help\tbudget', 'help', 'budget'],
    ['/help budget', 'help', 'budget'],
    ['/help\nfirst\n\nsecond\n', 'help', 'first\n\nsecond'],
    ['/help first\r\nsecond', 'help', 'first\r\nsecond'],
    ['/help me@example.com', 'help', 'me@example.com'],
    ['/help /start', 'help', '/start'],
  ])('parses %j as the command %s with the arguments %j', (text, command, argumentText) => {
    expect(parseTelegramMessage(text)).toEqual({ kind: 'command', command, argumentText });
  });

  it.each([
    ['/unknown', 'unknown'],
    ['/Unknown some text', 'Unknown'],
    ['/unknown@SomeBot', 'unknown'],
    ['/unknown\nsecond line', 'unknown'],
    ['/helpme', 'helpme'],
    ['/help/start', 'help/start'],
    ['//help', '/help'],
    ['/poznámka', 'poznámka'],
    ['/ntoe kúpiť lístky', 'ntoe'],
    ['/<b>', '<b>'],
    ['/constructor', 'constructor'],
  ])('reports %j as the unknown command %j', (text, name) => {
    expect(parseTelegramMessage(text)).toEqual({ kind: 'unknown-command', name });
  });

  it.each([
    ['kúpiť lístky', 'kúpiť lístky'],
    ['  kúpiť\nlístky \n', 'kúpiť\nlístky'],
    ['help', 'help'],
    ['use /help', 'use /help'],
    ['1/2 l mlieka', '1/2 l mlieka'],
    ['https://example.com/help', 'https://example.com/help'],
    ['/', '/'],
    [' / ', '/'],
    ['/ help', '/ help'],
    ['/@SomeBot', '/@SomeBot'],
  ])('keeps %j as plain text', (text, expected) => {
    expect(parseTelegramMessage(text)).toEqual({ kind: 'text', text: expected });
  });

  it.each(['', '   ', '\n\t '])('reports %j as empty', (text) => {
    expect(parseTelegramMessage(text)).toEqual({ kind: 'empty' });
  });
});
