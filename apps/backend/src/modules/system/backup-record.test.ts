import { describe, expect, it } from 'vitest';
import { backupMessageMaxLength, parseBackupRecordArgs } from './backup-record.ts';

const startedAt = '2026-03-01T01:30:00Z';

describe('parseBackupRecordArgs', () => {
  it.each<[string, string[], unknown]>([
    [
      'a success with its size',
      ['--started-at', startedAt, '--outcome', 'success', '--size-bytes', '5000000000'],
      { outcome: 'success', startedAt: new Date(startedAt), sizeBytes: 5_000_000_000 },
    ],
    [
      'a success with a message',
      [
        '--started-at',
        startedAt,
        '--outcome',
        'success',
        '--size-bytes',
        '0',
        '--message',
        'db-20260301-0230.dump.age',
      ],
      {
        outcome: 'success',
        startedAt: new Date(startedAt),
        sizeBytes: 0,
        message: 'db-20260301-0230.dump.age',
      },
    ],
    [
      'a failure with its message',
      ['--started-at', startedAt, '--outcome', 'failure', '--message', ' upload failed '],
      { outcome: 'failure', startedAt: new Date(startedAt), message: 'upload failed' },
    ],
    [
      'a start time with an offset',
      ['--started-at', '2026-03-01T02:30:00+01:00', '--outcome', 'failure', '--message', 'x'],
      { outcome: 'failure', startedAt: new Date(startedAt), message: 'x' },
    ],
  ])('accepts %s', (_case, args, report) => {
    expect(parseBackupRecordArgs(args)).toEqual({ ok: true, report });
  });

  it('shortens a long message', () => {
    const result = parseBackupRecordArgs([
      '--started-at',
      startedAt,
      '--outcome',
      'failure',
      '--message',
      'x'.repeat(backupMessageMaxLength + 1),
    ]);

    expect(result.ok && result.report.message).toHaveLength(backupMessageMaxLength);
  });

  it.each<[string, string[], string]>([
    ['no options', [], '--outcome'],
    [
      'an unknown outcome',
      ['--started-at', startedAt, '--outcome', 'partial', '--message', 'x'],
      '--outcome',
    ],
    [
      'a success without its size',
      ['--started-at', startedAt, '--outcome', 'success'],
      '--size-bytes',
    ],
    [
      'a negative size',
      ['--started-at', startedAt, '--outcome', 'success', '--size-bytes', '-1'],
      '--size-bytes',
    ],
    [
      'a fractional size',
      ['--started-at', startedAt, '--outcome', 'success', '--size-bytes', '1.5'],
      '--size-bytes',
    ],
    [
      'a size beyond the safe integer range',
      ['--started-at', startedAt, '--outcome', 'success', '--size-bytes', '9007199254740993'],
      '--size-bytes',
    ],
    [
      'a failure with a size',
      ['--started-at', startedAt, '--outcome', 'failure', '--size-bytes', '1', '--message', 'x'],
      '--size-bytes',
    ],
    [
      'a failure without a message',
      ['--started-at', startedAt, '--outcome', 'failure'],
      '--message',
    ],
    [
      'a blank message',
      ['--started-at', startedAt, '--outcome', 'failure', '--message', '  '],
      '--message',
    ],
    [
      'a start time without a zone',
      ['--started-at', '2026-03-01T01:30:00', '--outcome', 'failure', '--message', 'x'],
      '--started-at',
    ],
    ['a missing start time', ['--outcome', 'failure', '--message', 'x'], '--started-at'],
    [
      'an unknown option',
      ['--started-at', startedAt, '--outcome', 'failure', '--message', 'x', '--size', '1'],
      "'--size'",
    ],
    ['a positional argument', ['success'], "'success'"],
    ['an option without its value', ['--outcome'], "'--outcome"],
  ])('rejects %s', (_case, args, mentioned) => {
    const result = parseBackupRecordArgs(args);

    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.error).toContain(mentioned);
  });
});
