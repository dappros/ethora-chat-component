import { useEffect } from 'react';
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

/**
 * Auto mode against a server that translates on demand (mod_translate's
 * on_demand mode): when the bubble of a message that needs translating
 * scrolls into view and has no translation in the reader's language, ask the
 * room for one. The answer lands on message.translations like any other
 * translation, so useMessageTranslation shows it.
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
  const { ref, inView } = useInView<T>({ rootMargin: '200px' });
  const { needsTranslation, hasTranslation } = resolveMessageTranslation(
    message,
    readerLocale
  );
  const archiveId = String(message.id ?? '');
  const roomJID = message.roomJid;

  useEffect(() => {
    if (!enabled || !inView || !requester || !roomJID || !readerLocale) return;
    if (!needsTranslation || hasTranslation || message.translationPending) return;
    if (!canRequestOnDemand(roomJID, archiveId, readerLocale)) return;
    void requestOnDemandTranslation(
      { roomJID, archiveId, readerLocale },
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
  }, [
    enabled,
    inView,
    requester,
    roomJID,
    archiveId,
    readerLocale,
    needsTranslation,
    hasTranslation,
    message.translationPending,
    dispatch,
  ]);

  return ref;
};
