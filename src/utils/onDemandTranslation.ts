import type { TranslationRequestResult } from '../networking/xmpp/requestTranslation.xmpp';
import type { TranslationObject } from '../helpers/transformTranslatations';
import { toBaseLanguage } from '../helpers/toBaseLanguage';

/**
 * Translations asked of the server one message at a time (mod_translate's
 * on_demand mode), for the messages a reader actually opens.
 *
 * - One request per message and language at a time; a second ask for the
 *   same pair shares the first one's answer.
 * - At most MAX_CONCURRENT requests in flight: opening a room full of
 *   foreign messages queues them instead of firing them all at once.
 * - A request still waiting in the queue is dropped when everyone who asked
 *   for it gives up (the bubble scrolled away, see `signal`), so scrolling
 *   fast through a long history does not translate what nobody read. Once
 *   sent it runs to the end: the server translates it either way.
 * - A pair that failed is not asked again on its own (auto mode would
 *   otherwise retry it on every render); a reader's click can.
 * - Once the server says it does not translate on demand (sync or async
 *   mode, or no mod_translate), nothing more is asked for the rest of the
 *   session: those servers attach translations to the stanza themselves.
 */

export type TranslationRequester = (
  roomJID: string,
  archiveId: string,
  lang: string
) => Promise<TranslationRequestResult>;

/** A request that never went out: everyone who asked gave up while it
 * waited in the queue. */
export type OnDemandResult = TranslationRequestResult | { status: 'cancelled' };

export interface OnDemandHooks {
  /** The request is queued: show "Translating…". */
  onStart?: () => void;
  /** Done, failed or cancelled, the request is over: store what came back
   * (if anything) and drop the "Translating…" mark. */
  onSettle?: (translations?: TranslationObject) => void;
}

const MAX_CONCURRENT = 4;

interface Entry {
  promise: Promise<OnDemandResult>;
  /** Askers that can give up (auto mode, with a signal). */
  holders: number;
  /** An asker without a signal (a click) keeps the entry to the end. */
  pinned: boolean;
  /** Still in the queue, not sent yet. */
  waiting: boolean;
  cancel: () => void;
}

let unsupported = false;
const entries = new Map<string, Entry>();
const failed = new Set<string>();
let running = 0;
const queue: { start: () => void; cancelled: boolean }[] = [];

const keyOf = (roomJID: string, archiveId: string, lang: string) =>
  `${roomJID}|${archiveId}|${lang}`;

// The server keys a message by its archive id: a numeric <stanza-id/>. A
// message the client only knows by its own send id (still unconfirmed) has
// nothing to ask for yet.
const isArchiveId = (id: unknown): id is string =>
  typeof id === 'string' && /^\d+$/.test(id);

/** False once this server has said it does not translate on demand. */
export const isOnDemandAvailable = (): boolean => !unsupported;

/** Whether auto mode may ask for this message in this language now. */
export const canRequestOnDemand = (
  roomJID: string | undefined,
  archiveId: unknown,
  readerLocale: string | undefined
): boolean => {
  if (unsupported || !roomJID || !isArchiveId(archiveId) || !readerLocale) {
    return false;
  }
  const key = keyOf(roomJID, archiveId, toBaseLanguage(readerLocale));
  return !failed.has(key) && !entries.has(key);
};

const pump = () => {
  while (running < MAX_CONCURRENT && queue.length) {
    const next = queue.shift()!;
    if (next.cancelled) continue;
    running += 1;
    next.start();
  }
};

const done = () => {
  running -= 1;
  pump();
};

const hold = (entry: Entry, signal?: AbortSignal) => {
  if (!signal) {
    entry.pinned = true;
    return;
  }
  entry.holders += 1;
  const giveUp = () => {
    entry.holders -= 1;
    if (entry.holders <= 0 && !entry.pinned && entry.waiting) entry.cancel();
  };
  if (signal.aborted) giveUp();
  else signal.addEventListener('abort', giveUp, { once: true });
};

/**
 * Asks for one message in the reader's language. `signal` (auto mode: the
 * bubble left the screen) drops the request while it still waits in the
 * queue; without one (a reader's click) it always runs. `force` asks again
 * for a pair that failed before; nothing asks again once the server has said
 * it does not translate on demand.
 */
export const requestOnDemandTranslation = (
  {
    roomJID,
    archiveId,
    readerLocale,
    force = false,
    signal,
  }: {
    roomJID: string;
    archiveId: string;
    readerLocale: string;
    force?: boolean;
    signal?: AbortSignal;
  },
  requester: TranslationRequester,
  hooks: OnDemandHooks = {}
): Promise<OnDemandResult> => {
  const lang = toBaseLanguage(readerLocale);
  if (unsupported) return Promise.resolve({ status: 'unsupported' });
  if (!isArchiveId(archiveId) || !lang) {
    return Promise.resolve({ status: 'failed', condition: 'bad-request' });
  }
  const key = keyOf(roomJID, archiveId, lang);
  const existing = entries.get(key);
  if (existing) {
    hold(existing, signal);
    return existing.promise;
  }
  if (failed.has(key) && !force) {
    return Promise.resolve({ status: 'failed', condition: 'failed-before' });
  }
  if (signal?.aborted) return Promise.resolve({ status: 'cancelled' });
  failed.delete(key);

  let settle!: (result: OnDemandResult) => void;
  const outcome = new Promise<OnDemandResult>((resolve) => (settle = resolve));
  const slot = { start: () => {}, cancelled: false };
  const entry: Entry = {
    promise: outcome.then((result) => {
      entries.delete(key);
      if (result.status === 'unsupported') unsupported = true;
      if (result.status === 'failed') failed.add(key);
      hooks.onSettle?.(result.status === 'done' ? result.translations : undefined);
      return result;
    }),
    holders: 0,
    pinned: false,
    waiting: true,
    cancel: () => {
      slot.cancelled = true;
      entry.waiting = false;
      settle({ status: 'cancelled' });
    },
  };
  slot.start = () => {
    entry.waiting = false;
    // Another message may have found out meanwhile.
    const run = unsupported
      ? Promise.resolve<TranslationRequestResult>({ status: 'unsupported' })
      : Promise.resolve()
          .then(() => requester(roomJID, archiveId, lang))
          .catch(
            (): TranslationRequestResult => ({ status: 'failed', condition: 'error' })
          );
    run.then(settle).finally(done);
  };
  entries.set(key, entry);
  hold(entry, signal);
  hooks.onStart?.();
  queue.push(slot);
  pump();
  return entry.promise;
};

/** Test-only: forget what this session has learned. */
export const resetOnDemandTranslationForTests = () => {
  unsupported = false;
  entries.clear();
  failed.clear();
  running = 0;
  queue.length = 0;
};
