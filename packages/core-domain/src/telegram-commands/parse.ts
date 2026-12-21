/**
 * The bot commands that work. `name` is the one `/help` and the bot menu show; aliases are other
 * spellings of the same command. All are lowercase without the leading `/`.
 */
export const TELEGRAM_COMMANDS = [
  { name: 'note', aliases: ['n'] },
  { name: 'deadlines', aliases: ['terminy'] },
  { name: 'start', aliases: [] },
  { name: 'help', aliases: ['pomoc'] },
] as const;

export type TelegramCommandName = (typeof TELEGRAM_COMMANDS)[number]['name'];

export type ParsedTelegramMessage =
  | {
      kind: 'command';
      command: TelegramCommandName;
      /** Everything after the command, trimmed, line breaks kept; empty without arguments. */
      argumentText: string;
    }
  /** `name` is spelled as the sender typed it, without the `/` and the bot name. */
  | { kind: 'unknown-command'; name: string }
  | { kind: 'text'; text: string }
  | { kind: 'empty' };

const commandBySpelling: ReadonlyMap<string, TelegramCommandName> = new Map(
  TELEGRAM_COMMANDS.flatMap(({ name, aliases }) =>
    [name, ...aliases].map((spelling) => [spelling, name] as const),
  ),
);

/** `/name`, optionally `@SomeBot`, then whitespace and the arguments. */
const commandPattern = /^\/(?<name>[^\s@]+)(?:@\S*)?(?<argumentText>\s[\s\S]*)?$/;

/**
 * Splits the text of a Telegram message into a command and its arguments. Any message starting
 * with `/` and a name is a command, so a mistyped one is reported as unknown instead of being
 * taken for plain text. A `/` without a name is plain text.
 */
export const parseTelegramMessage = (messageText: string): ParsedTelegramMessage => {
  const text = messageText.trim();
  if (text === '') {
    return { kind: 'empty' };
  }
  const groups = commandPattern.exec(text)?.groups;
  const name = groups?.['name'];
  if (name === undefined) {
    return { kind: 'text', text };
  }
  const command = commandBySpelling.get(name.toLowerCase());
  if (command === undefined) {
    return { kind: 'unknown-command', name };
  }
  return { kind: 'command', command, argumentText: groups?.['argumentText']?.trim() ?? '' };
};
