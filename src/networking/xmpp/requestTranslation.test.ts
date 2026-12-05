import { describe, expect, it, vi } from 'vitest';
import { xml } from '@xmpp/client';
import { requestTranslation } from './requestTranslation.xmpp';

const NS = 'ethora:translate';
const ROOM = 'app_room@conference.example.com';

const answer = (value: string) =>
  xml('iq', { type: 'result' }, xml('translation', { xmlns: NS, id: '17', lang: 'fr', value }));

const clientResolving = (res: unknown) => ({ iqCaller: { request: vi.fn().mockResolvedValue(res) } }) as any;
const clientRejecting = (err: unknown) => ({ iqCaller: { request: vi.fn().mockRejectedValue(err) } }) as any;

const FR = { translatedText: 'Bonjour', language: 'fr', languageName: 'French' };
const DE = { translatedText: 'Hallo', language: 'de', languageName: 'German' };

describe('requestTranslation', () => {
  it('asks the room for one message in one language', async () => {
    const client = clientResolving(answer(JSON.stringify({ translates: [FR] })));
    await requestTranslation(ROOM, '1796456421673119', 'fr', client, 1234);
    const [iq, timeout] = client.iqCaller.request.mock.calls[0];
    expect(iq.attrs).toMatchObject({ type: 'get', to: ROOM });
    expect(iq.getChild('translation', NS)?.attrs).toMatchObject({ id: '1796456421673119', lang: 'fr' });
    expect(timeout).toBe(1234);
  });

  it('returns every translation the message has, keyed by language', async () => {
    const res = await requestTranslation(ROOM, '17', 'fr', clientResolving(answer(JSON.stringify({ translates: [DE, FR] }))));
    expect(res).toEqual({ status: 'done', translations: { de: DE, fr: FR } });
  });

  it('treats a result without a value as a failure', async () => {
    const res = await requestTranslation(ROOM, '17', 'fr', clientResolving(xml('iq', { type: 'result' })));
    expect(res).toEqual({ status: 'failed', condition: 'bad-response' });
  });

  it('tells a server without on-demand translation from a failed one', async () => {
    expect(await requestTranslation(ROOM, '17', 'fr', clientRejecting({ condition: 'feature-not-implemented' }))).toEqual({ status: 'unsupported' });
    expect(await requestTranslation(ROOM, '17', 'fr', clientRejecting({ condition: 'service-unavailable' }))).toEqual({ status: 'unsupported' });
    expect(await requestTranslation(ROOM, '17', 'fr', clientRejecting({ condition: 'internal-server-error' }))).toEqual({ status: 'failed', condition: 'internal-server-error' });
    expect(await requestTranslation(ROOM, '17', 'fr', clientRejecting({ condition: 'not-acceptable' }))).toEqual({ status: 'failed', condition: 'not-acceptable' });
    expect(await requestTranslation(ROOM, '17', 'fr', clientRejecting(new Error('Timeout')))).toEqual({ status: 'failed', condition: 'timeout' });
  });
});
