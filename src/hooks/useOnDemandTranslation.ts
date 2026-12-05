import { useEffect, useRef } from 'react';
import { IMessage } from '../types/types';
import { resolveMessageTranslation } from '../helpers/resolveMessageTranslation';
import {
  applyTranslationUpdate,
  markTranslationRequested,
} from '../roomStore/roomsSlice';
import {
  canRequestOnDemand,
  requestOnDemandTranslation,
  TranslationRequester,
} from '../utils/onDemandTranslation';
import { useInView } from './useInView';
import { useAppDispatch } from './hooks';

type Message = Pick<
  IMessage,
  | 'id'
  | 'roomJid'
  | 'body'
  | 'langSource'
  | 'translations'
  | 'translationPending'
  | 'translationPendingSince'
  | 'date'
>;

/** How long a bubble stays on screen before its translation is asked for:
 * scrolling past a message is not reading it. */
export const ON_DEMAND_DWELL_MS = 700;

/**
 * Auto mode against a server that translates on demand (mod_translate's
 * on_demand mode): a message that needs translating and has no translation
 * in the reader's language is asked of the room once its bubble has been on
 * screen for ON_DEMAND_DWELL_MS. The answer lands on message.translations
 * like any other translation, so useMessageTranslation shows it. A bubble
 * that leaves the screen while its request still waits in the queue drops
 * the request; it is asked again when the bubble comes back.
 *
 * Asks nothing on a server that attaches translations itself (sync or async
 * mode): the first answer there says so and the whole session stops asking
 * (see utils/onDemandTranslation).
 *
 * Returns the ref to put on the element whose visibility counts.
 */
export const useOnDemandTranslation = <T extends Element>(
  message: Message,
  readerLocale: string | undefined,
  enabled: boolean,
  requester: TranslationRequester | undefined
) => {
  const dispatch = useAppDispatch();
  const { ref, inView } = useInView<T>({ rootMargin: '0px', once: false });
  const { needsTranslation, hasTranslation } = resolveMessageTranslation(
    message,
    readerLocale
  );
  const archiveId = String(message.id ?? '');
  const roomJID = message.roomJid;
  const wanted =
    enabled && !!requester && !!roomJID && !!readerLocale && needsTranslation && !hasTranslation;

  // Read when the dwell ends, not a reason to restart it: marking the
  // message "Translating…" must not cancel its own request.
  const pendingRef = useRef(message.translationPending);
  pendingRef.current = message.translationPending;

  useEffect(() => {
    if (!wanted || !inView || !requester || !roomJID || !readerLocale) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      // A server in async mode marked it pending: its translation is coming.
      if (pendingRef.current) return;
      if (!canRequestOnDemand(roomJID, archiveId, readerLocale)) return;
      void requestOnDemandTranslation(
        { roomJID, archiveId, readerLocale, signal: controller.signal },
        requester,
        {
          onStart: () =>
            dispatch(
              markTranslationRequested({ roomJID, messageId: archiveId, since: Date.now() })
            ),
          onSettle: (translations) =>
            dispatch(applyTranslationUpdate({ roomJID, ids: [archiveId], translations })),
        }
      );
    }, ON_DEMAND_DWELL_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [wanted, inView, requester, roomJID, archiveId, readerLocale, dispatch]);

  return ref;
};
