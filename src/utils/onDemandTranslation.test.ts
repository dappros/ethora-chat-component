import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canRequestOnDemand,
  isOnDemandAvailable,
  requestOnDemandTranslation,
  resetOnDemandTranslationForTests,
} from './onDemandTranslation';
import type { TranslationRequestResult } from '../networking/xmpp/requestTranslation.xmpp';

const ROOM = 'app_room@conference.example.com';
const FR = { fr: { translatedText: 'Bonjour', language: 'fr', languageName: 'French' } };
const done: TranslationRequestResult = { status: 'done', translations: FR };

const deferred = () => {
  let resolve!: (r: TranslationRequestResult) => void;
  const promise = new Promise<TranslationRequestResult>((r) => (resolve = r));
  return { promise, resolve };
};

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('onDemandTranslation', () => {
  beforeEach(() => resetOnDemandTranslationForTests());

  it('asks with the base language and reports start and settle', async () => {
    const requester = vi.fn().mockResolvedValue(done);
    const onStart = vi.fn();
    const onSettle = vi.fn();
    const res = await requestOnDemandTranslation({ roomJID: ROOM, archiveId: '17', readerLocale: 'fr-CA' }, requester, { onStart, onSettle });
    expect(requester).toHaveBeenCalledWith(ROOM, '17', 'fr');
    expect(res).toEqual(done);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onSettle).toHaveBeenCalledWith(FR);
  });

  it('shares one request between two asks for the same message and language', async () => {
    const d = deferred();
    const requester = vi.fn().mockReturnValue(d.promise);
    const a = requestOnDemandTranslation({ roomJID: ROOM, archiveId: '17', readerLocale: 'fr' }, requester);
    const b = requestOnDemandTranslation({ roomJID: ROOM, archiveId: '17', readerLocale: 'fr-FR' }, requester);
    expect(canRequestOnDemand(ROOM, '17', 'fr')).toBe(false);
    await flush();
    d.resolve(done);
    expect(await a).toEqual(done);
    expect(await b).toEqual(done);
    expect(requester).toHaveBeenCalledTimes(1);
  });

  it('does not ask for a message without an archive id', async () => {
    const requester = vi.fn();
    expect(canRequestOnDemand(ROOM, 'send-message:123', 'fr')).toBe(false);
    const res = await requestOnDemandTranslation({ roomJID: ROOM, archiveId: 'send-message:123', readerLocale: 'fr' }, requester);
    expect(res.status).toBe('failed');
    expect(requester).not.toHaveBeenCalled();
  });

  it('does not ask again after a failure unless forced', async () => {
    const requester = vi.fn().mockResolvedValue({ status: 'failed', condition: 'internal-server-error' });
    const onSettle = vi.fn();
    await requestOnDemandTranslation({ roomJID: ROOM, archiveId: '17', readerLocale: 'fr' }, requester, { onSettle });
    expect(onSettle).toHaveBeenCalledWith(undefined);
    expect(canRequestOnDemand(ROOM, '17', 'fr')).toBe(false);
    expect(canRequestOnDemand(ROOM, '18', 'fr')).toBe(true);
    await requestOnDemandTranslation({ roomJID: ROOM, archiveId: '17', readerLocale: 'fr' }, requester);
    expect(requester).toHaveBeenCalledTimes(1);
    requester.mockResolvedValue(done);
    expect(await requestOnDemandTranslation({ roomJID: ROOM, archiveId: '17', readerLocale: 'fr', force: true }, requester)).toEqual(done);
    expect(requester).toHaveBeenCalledTimes(2);
  });

  it('stops asking for the session once the server does not translate on demand', async () => {
    const requester = vi.fn().mockResolvedValue({ status: 'unsupported' });
    await requestOnDemandTranslation({ roomJID: ROOM, archiveId: '17', readerLocale: 'fr' }, requester);
    expect(isOnDemandAvailable()).toBe(false);
    expect(canRequestOnDemand(ROOM, '18', 'fr')).toBe(false);
    const res = await requestOnDemandTranslation({ roomJID: ROOM, archiveId: '18', readerLocale: 'fr', force: true }, requester);
    expect(res).toEqual({ status: 'unsupported' });
    expect(requester).toHaveBeenCalledTimes(1);
  });

  it('keeps at most four requests in flight', async () => {
    const pending: ReturnType<typeof deferred>[] = [];
    const requester = vi.fn().mockImplementation(() => {
      const d = deferred();
      pending.push(d);
      return d.promise;
    });
    const all = Array.from({ length: 6 }, (_, i) =>
      requestOnDemandTranslation({ roomJID: ROOM, archiveId: String(100 + i), readerLocale: 'fr' }, requester)
    );
    await flush();
    expect(requester).toHaveBeenCalledTimes(4);
    pending[0].resolve(done);
    await flush();
    await flush();
    expect(requester).toHaveBeenCalledTimes(5);
    pending.slice(1).forEach((d) => d.resolve(done));
    await flush();
    await flush();
    expect(requester).toHaveBeenCalledTimes(6);
    pending[5].resolve(done);
    await Promise.all(all);
  });

  it('drops a queued request when the only asker gives up, and can ask again later', async () => {
    const pending: ReturnType<typeof deferred>[] = [];
    const requester = vi.fn().mockImplementation(() => {
      const d = deferred();
      pending.push(d);
      return d.promise;
    });
    // Fill the four slots.
    const busy = Array.from({ length: 4 }, (_, i) =>
      requestOnDemandTranslation({ roomJID: ROOM, archiveId: String(200 + i), readerLocale: 'fr' }, requester)
    );
    const controller = new AbortController();
    const onSettle = vi.fn();
    const queued = requestOnDemandTranslation(
      { roomJID: ROOM, archiveId: '300', readerLocale: 'fr', signal: controller.signal },
      requester,
      { onSettle }
    );
    controller.abort();
    expect(await queued).toEqual({ status: 'cancelled' });
    expect(onSettle).toHaveBeenCalledWith(undefined);
    // Not a failure: it may be asked again.
    expect(canRequestOnDemand(ROOM, '300', 'fr')).toBe(true);
    // The freed turn goes to the next waiting request, not the cancelled one.
    const next = requestOnDemandTranslation({ roomJID: ROOM, archiveId: '301', readerLocale: 'fr' }, requester);
    pending[0].resolve(done);
    await flush();
    await flush();
    expect(requester).toHaveBeenCalledTimes(5);
    expect(requester.mock.calls.map((c) => c[1])).not.toContain('300');
    pending.slice(1).forEach((d) => d.resolve(done));
    await Promise.all([...busy, next]);
  });

  it('keeps a queued request while another asker still wants it, or a click pinned it', async () => {
    const pending: ReturnType<typeof deferred>[] = [];
    const requester = vi.fn().mockImplementation(() => {
      const d = deferred();
      pending.push(d);
      return d.promise;
    });
    const busy = Array.from({ length: 4 }, (_, i) =>
      requestOnDemandTranslation({ roomJID: ROOM, archiveId: String(400 + i), readerLocale: 'fr' }, requester)
    );
    const a = new AbortController();
    const b = new AbortController();
    const first = requestOnDemandTranslation({ roomJID: ROOM, archiveId: '500', readerLocale: 'fr', signal: a.signal }, requester);
    void requestOnDemandTranslation({ roomJID: ROOM, archiveId: '500', readerLocale: 'fr', signal: b.signal }, requester);
    a.abort();
    const c = new AbortController();
    const pinned = requestOnDemandTranslation({ roomJID: ROOM, archiveId: '501', readerLocale: 'fr', signal: c.signal }, requester);
    void requestOnDemandTranslation({ roomJID: ROOM, archiveId: '501', readerLocale: 'fr', force: true }, requester);
    c.abort();
    await flush();
    pending.forEach((d) => d.resolve(done));
    await flush();
    await flush();
    pending.slice(4).forEach((d) => d.resolve(done));
    expect(await first).toEqual(done);
    expect(await pinned).toEqual(done);
    expect(requester.mock.calls.map((x) => x[1])).toEqual(expect.arrayContaining(['500', '501']));
    await Promise.all(busy);
  });

  it('a request already sent runs to the end when its asker gives up', async () => {
    const d = deferred();
    const requester = vi.fn().mockReturnValue(d.promise);
    const controller = new AbortController();
    const res = requestOnDemandTranslation({ roomJID: ROOM, archiveId: '17', readerLocale: 'fr', signal: controller.signal }, requester);
    await flush();
    expect(requester).toHaveBeenCalledTimes(1);
    controller.abort();
    d.resolve(done);
    expect(await res).toEqual(done);
  });

  it('a requester that throws counts as a failure', async () => {
    const requester = vi.fn().mockRejectedValue(new Error('boom'));
    const res = await requestOnDemandTranslation({ roomJID: ROOM, archiveId: '17', readerLocale: 'fr' }, requester);
    expect(res).toEqual({ status: 'failed', condition: 'error' });
  });
});
