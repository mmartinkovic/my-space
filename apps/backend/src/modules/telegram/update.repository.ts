import type { Database, Transaction } from '../../db/client.ts';
import { telegramUpdate } from '../../db/schema/index.ts';

export type ProcessOnceResult<Value> =
  { readonly status: 'processed'; readonly value: Value } | { readonly status: 'duplicate' };

/** Updates already processed (`telegram_update`). */
export type TelegramUpdateRepository = {
  /**
   * Records the update and calls `run` in one transaction, unless it was recorded before. When
   * `run` fails, nothing stays recorded and the next delivery runs again. A second delivery that
   * arrives meanwhile waits for the first one to commit or roll back.
   */
  readonly processOnce: <Value>(input: {
    readonly updateId: number;
    readonly run: (tx: Transaction) => Promise<Value>;
  }) => Promise<ProcessOnceResult<Value>>;
};

export const createTelegramUpdateRepository = ({
  db,
  clock,
}: {
  readonly db: Database;
  readonly clock: () => Date;
}): TelegramUpdateRepository => ({
  processOnce: ({ updateId, run }) =>
    db.transaction(async (tx) => {
      const recorded = await tx
        .insert(telegramUpdate)
        .values({ updateId, receivedAt: clock() })
        .onConflictDoNothing()
        .returning({ updateId: telegramUpdate.updateId });
      return recorded.length === 0
        ? { status: 'duplicate' }
        : { status: 'processed', value: await run(tx) };
    }),
});
