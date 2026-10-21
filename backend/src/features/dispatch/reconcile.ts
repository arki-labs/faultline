import { eq } from '@arki/db/orm';
import { plugin, service } from '@arki/dot/plugin';
import { isFailure } from '@arki/failure';
import { createClient } from '@arki/http/client';
import { defineSchedule } from '@arki/schedule';
import { createScheduleRuntime } from '@arki/schedule/runtime';

import type { Database } from '../../db';
import { env } from '../../env';
import { hooksEngine } from '../../hooks';
import { providerLookupRoute, WORKER_SECRET_HEADER } from '../../protocol';
import { journal, reconcileMail } from './journal';
import { Dispatch } from './schema';

// #region reconcile
/**
 * An uncertain mail is never sent again blindly: the provider may have it.
 * This step asks the provider, by the same idempotency key the send used,
 * and records what it learned. Found: the mail went out. Not found: it is
 * lost, and only then would a resend be safe.
 */
export async function reconcileUncertainMail(db: Database): Promise<{ checked: number }> {
  const engine = hooksEngine(db);
  const lookup = createClient(providerLookupRoute, {
    baseUrl: 'http://faultline.internal',
    fetch: (url, init) => engine.fetch(new Request(url, init)),
  });
  const uncertain = await db.select({ id: Dispatch.id }).from(Dispatch).where(eq(Dispatch.mailStatus, 'uncertain'));
  for (const { id } of uncertain) {
    const answer = await lookup({
      params: { key: `dispatch:${id}` },
      headers: { [WORKER_SECRET_HEADER]: env.WORKER_SECRET },
    });
    if (isFailure(answer)) continue;
    await journal.run(
      db,
      reconcileMail,
      { dispatchId: id, found: answer.found, messageId: answer.id },
      { actor: 'schedule' },
    );
  }
  return { checked: uncertain.length };
}
// #endregion reconcile

/** Every 5 seconds, with `overlap: 'skip'`: a slow pass is never doubled. */
export const RECONCILE_SCHEDULE = 'mail.reconcile-uncertain';

/** `@arki/schedule` as a DOT plugin: armed on `start`, stopped on `stop`. */
export const reconcileSchedule = plugin({
  name: 'schedule',
  needs: { db: service<Database>() },
  provides: {
    scheduler: ({ db }) =>
      createScheduleRuntime({
        schedules: [
          defineSchedule({
            name: RECONCILE_SCHEDULE,
            every: '5s',
            overlap: 'skip',
            handler: () => reconcileUncertainMail(db),
          }),
        ],
      }),
  },
  start: ({ scheduler }) => {
    scheduler.start();
  },
  stop: async ({ scheduler }) => {
    await scheduler.stop();
  },
});
