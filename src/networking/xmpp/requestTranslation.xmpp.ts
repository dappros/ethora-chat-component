import { Client, xml } from '@xmpp/client';
import {
  parseTranslationsValue,
  TRANSLATE_NS,
  TranslationObject,
} from '../../helpers/transformTranslatations';

type IqRequester = { iqCaller: Pick<Client['iqCaller'], 'request'> };

export type TranslationRequestResult =
  /** Every translation the message has now, the requested one included. */
  | { status: 'done'; translations: TranslationObject }
  /** The server does not translate on demand (sync or async mode, or no
   * mod_translate at all): asking again cannot help. */
  | { status: 'unsupported' }
  /** This message cannot be translated now; others may. */
  | { status: 'failed'; condition?: string };

// A room without mod_translate answers an IQ it does not know with
// service-unavailable; mod_translate in sync or async mode answers
// feature-not-implemented.
const UNSUPPORTED = new Set(['service-unavailable', 'feature-not-implemented']);

/**
 * Asks the room for one message in one language (mod_translate's on_demand
 * mode):
 *
 *   <iq type="get" to="room@conference.host">
 *     <translation xmlns="ethora:translate" id="ARCHIVE_ID" lang="fr"/>
 *   </iq>
 *
 * The answer carries every translation the message has, the same JSON as on
 * `<translations value=.../>`. The server translates into that language
 * only when nobody asked for it before, so a message nobody reads in
 * another language costs nothing.
 */
export const requestTranslation = async (
  roomJID: string,
  archiveId: string,
  lang: string,
  client: IqRequester,
  timeoutMs = 30000
): Promise<TranslationRequestResult> => {
  try {
    const res = await client.iqCaller.request(
      xml(
        'iq',
        { type: 'get', to: roomJID },
        xml('translation', { xmlns: TRANSLATE_NS, id: archiveId, lang })
      ),
      timeoutMs
    );
    const translations = parseTranslationsValue(
      res?.getChild('translation', TRANSLATE_NS)?.attrs?.value
    );
    return translations
      ? { status: 'done', translations }
      : { status: 'failed', condition: 'bad-response' };
  } catch (error) {
    const condition = (error as { condition?: string } | null)?.condition;
    if (condition && UNSUPPORTED.has(condition)) return { status: 'unsupported' };
    return { status: 'failed', condition: condition || 'timeout' };
  }
};
