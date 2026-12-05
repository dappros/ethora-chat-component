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

export interface OnDemandHooks {
  /** The request is about to go out: show "Translating…". */
  onStart?: () => void;
  /** Done or not, the request is over: store what came back (if anything). */
  onSettle?: (translations?: TranslationObject) => void;
}

const MAX_CONCURRENT = 4;

let unsupported = false;
const inFlight = new Map<string, Promise<TranslationRequestResult>>();
const failed = new Set<string>();
let running = 0;
const waiting: (() => void)[] = [];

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
  return !failed.has(key) && !inFlight.has(key);
};

const acquire = (): Promise<void> => {
  if (running < MAX_CONCURRENT) {
    running += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(resolve));
};

const release = () => {
  const next = waiting.shift();
  if (next) next();
  else running -= 1;
};

/**
 * Asks for one message in the reader's language. `force` (a reader's click)
 * asks again for a pair that failed before; nothing asks again once the
 * server has said it does not translate on demand.
 */
export const requestOnDemandTranslation = (
  {
    roomJID,
    archiveId,
    readerLocale,
    force = false,
  }: {
    roomJID: string;
    archiveId: string;
    readerLocale: string;
    force?: boolean;
  },
  requester: TranslationRequester,
  hooks: OnDemandHooks = {}
): Promise<TranslationRequestResult> => {
  const lang = toBaseLanguage(readerLocale);
  if (unsupported) return Promise.resolve({ status: 'unsupported' });
  if (!isArchiveId(archiveId) || !lang) {
    return Promise.resolve({ status: 'failed', condition: 'bad-request' });
  }
  const key = keyOf(roomJID, archiveId, lang);
  const pending = inFlight.get(key);
  if (pending) return pending;
  if (failed.has(key) && !force) {
    return Promise.resolve({ status: 'failed', condition: 'failed-before' });
  }
  failed.delete(key);

  hooks.onStart?.();
  const request = (async (): Promise<TranslationRequestResult> => {
    await acquire();
    try {
      // Another message may have found out meanwhile.
      if (unsupported) return { status: 'unsupported' } as const;
      return await requester(roomJID, archiveId, lang);
    } finally {
      release();
    }
  })()
    .catch(
      (): TranslationRequestResult => ({ status: 'failed', condition: 'error' })
    )
    .then((result) => {
      inFlight.delete(key);
      if (result.status === 'unsupported') unsupported = true;
      if (result.status === 'failed') failed.add(key);
      hooks.onSettle?.(result.status === 'done' ? result.translations : undefined);
      return result;
    });
  inFlight.set(key, request);
  return request;
};

/** Test-only: forget what this session has learned. */
export const resetOnDemandTranslationForTests = () => {
  unsupported = false;
  inFlight.clear();
  failed.clear();
  running = 0;
  waiting.length = 0;
};
