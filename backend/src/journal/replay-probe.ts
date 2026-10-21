import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Did the command handler run, or did the journal answer from a receipt?
 *
 * `journal.run(..., { idempotencyKey })` returns the stored result of the
 * first run and does not call the handler again. The result looks the same
 * either way, so the demo asks: a probe rides in async context, and the
 * handler marks it. No mark means the journal replayed the receipt.
 */
type HandlerProbe = { ran: boolean };

const probes = new AsyncLocalStorage<HandlerProbe>();

/** Called first thing in a command handler. */
export function markHandlerRan(): void {
  const probe = probes.getStore();
  if (probe) probe.ran = true;
}

/** True when the current run has a probe and its handler never ran. */
export function replayedInContext(): boolean | undefined {
  const probe = probes.getStore();
  return probe ? !probe.ran : undefined;
}

/** Run a journal command and say whether it was replayed from its receipt. */
export async function withReplayProbe<T>(run: () => Promise<T>): Promise<{ value: T; replayed: boolean }> {
  const probe: HandlerProbe = { ran: false };
  const value = await probes.run(probe, run);
  return { value, replayed: !probe.ran };
}
