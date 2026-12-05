import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../test/renderWithProviders';
import MessageTranslate from './MessageTranslate';
import { IMessage, IRoom } from '../../types/types';

const fetchTranslationMock = vi.fn();
vi.mock('../../networking/api-requests/translate.api', () => ({
  fetchTranslation: (...args: unknown[]) => fetchTranslationMock(...args),
}));

const ROOM_JID = 'room1@conference.example.com';

const makeMessage = (overrides: Partial<IMessage> = {}): IMessage =>
  ({
    id: 'm1',
    body: 'Bonjour tout le monde',
    date: new Date().toISOString(),
    roomJid: ROOM_JID,
    user: { id: 'other', name: 'Other' },
    langSource: 'fr',
    ...overrides,
  }) as IMessage;

const makeRoom = (message: IMessage): IRoom =>
  ({
    jid: ROOM_JID,
    name: 'room1',
    title: 'Room 1',
    usersCnt: 0,
    messages: [message],
    isLoading: false,
    roomBg: '',
  }) as IRoom;

function renderTranslate(message: IMessage, config: any) {
  const storeRef: { current: any } = { current: null };
  const result = renderWithProviders(
    <MessageTranslate message={message} isUser={false} config={config} />,
    {
      storeRef,
      preloadedState: {
        chatSettingStore: { user: { xmppUsername: 'me' }, config } as any,
        rooms: {
          rooms: { [ROOM_JID]: makeRoom(message) },
          usersSet: {},
        } as any,
      },
    }
  );
  return { ...result, storeRef };
}

const baseConfig = {
  translates: { enabled: true, mode: 'manual', readerLocale: 'en' },
  // Looks like an Ethora API host - must NOT matter any more: no endpoint
  // is ever derived from it, only an explicit `translates.endpoint` counts.
  baseUrl: 'https://api.chat-qa.ethora.com/v1',
};

describe('MessageTranslate - no dead-end link', () => {
  it('renders no "Translate" link at all when nothing is attached, no onTranslate, and no endpoint - even with an api.*-shaped baseUrl', () => {
    const message = makeMessage();

    renderTranslate(message, baseConfig);

    expect(screen.queryByText('Translate')).toBeNull();
    expect(fetchTranslationMock).not.toHaveBeenCalled();
  });

  it('renders no link when the only attached translation is identical to the original', () => {
    const message = makeMessage({
      body: 'hello this is shapin',
      langSource: 'es',
      translations: {
        en: {
          translatedText: 'hello this is shapin',
          language: 'en',
          languageName: 'English',
        },
      },
    });

    renderTranslate(message, baseConfig);

    expect(screen.queryByText('Translate')).toBeNull();
  });

  it('renders no link when the message does not need translating at all (same base language)', () => {
    const message = makeMessage({ body: 'hello', langSource: 'en' });

    renderTranslate(message, baseConfig);

    expect(screen.queryByText('Translate')).toBeNull();
  });

  it('host showTranslateForMessage still overrides visibility either way', () => {
    const message = makeMessage({ body: 'hello', langSource: 'en' });
    const config = {
      ...baseConfig,
      translates: {
        ...baseConfig.translates,
        showTranslateForMessage: () => true,
      },
    };

    renderTranslate(message, config);

    expect(screen.getByText('Translate')).toBeTruthy();
  });
});

describe('MessageTranslate - resolution order', () => {
  beforeEach(() => {
    fetchTranslationMock.mockReset();
  });

  it('host onTranslate wins even when a translation is already attached', async () => {
    const onTranslate = vi.fn().mockResolvedValue('hello from host');
    const message = makeMessage({
      translations: {
        en: { translatedText: 'hello from stanza', language: 'en', languageName: 'English' },
      },
    });
    const config = {
      ...baseConfig,
      translates: { ...baseConfig.translates, onTranslate },
    };

    renderTranslate(message, config);
    fireEvent.click(screen.getByText('Translate'));

    await waitFor(() => expect(screen.getByText('hello from host')).toBeTruthy());
    expect(onTranslate).toHaveBeenCalledWith(
      message.body,
      expect.objectContaining({ sourceLocale: 'fr', targetLocale: 'en' })
    );
    expect(fetchTranslationMock).not.toHaveBeenCalled();
  });

  it('host onTranslate failing (empty result) shows the retry link', async () => {
    const onTranslate = vi.fn().mockResolvedValue('');
    const message = makeMessage();
    const config = {
      ...baseConfig,
      translates: { ...baseConfig.translates, onTranslate },
    };

    renderTranslate(message, config);
    fireEvent.click(screen.getByText('Translate'));

    await waitFor(() => expect(screen.getByText('Could not translate')).toBeTruthy());

    onTranslate.mockResolvedValueOnce('hello on retry');
    fireEvent.click(screen.getByText('Could not translate'));

    await waitFor(() => expect(screen.getByText('hello on retry')).toBeTruthy());
    expect(fetchTranslationMock).not.toHaveBeenCalled();
  });

  it('uses an attached translation without making any request - shows exactly what auto mode would show', async () => {
    const message = makeMessage({
      translations: {
        en: { translatedText: 'Hello everyone', language: 'en', languageName: 'English' },
      },
    });

    renderTranslate(message, baseConfig);
    fireEvent.click(screen.getByText('Translate'));

    await waitFor(() => expect(screen.getByText('Hello everyone')).toBeTruthy());
    expect(fetchTranslationMock).not.toHaveBeenCalled();
  });

  it('config.translates.endpoint fetches from the translate service when nothing is attached, renders and caches the result', async () => {
    fetchTranslationMock.mockResolvedValue({
      translatedText: 'Hello everyone',
      language: 'en-CA',
      languageName: 'Canadian English',
    });
    const message = makeMessage();
    const config = {
      ...baseConfig,
      translates: {
        ...baseConfig.translates,
        endpoint: 'https://translate.api.chat-qa.ethora.com/translate',
      },
    };

    const { storeRef } = renderTranslate(message, config);
    fireEvent.click(screen.getByText('Translate'));

    await waitFor(() => expect(screen.getByText('Hello everyone')).toBeTruthy());

    expect(fetchTranslationMock).toHaveBeenCalledWith(
      message.body,
      'fr',
      'en',
      'https://translate.api.chat-qa.ethora.com/translate'
    );

    const cached =
      storeRef.current.getState().rooms.rooms[ROOM_JID].messages[0].translations;
    expect(cached['en-CA'].translatedText).toBe('Hello everyone');
  });

  it('a reader locale of "en" resolves and caches a returned "en-CA" entry (second click is free)', async () => {
    fetchTranslationMock.mockResolvedValue({
      translatedText: 'Hello everyone',
      language: 'en-CA',
      languageName: 'Canadian English',
    });
    const message = makeMessage();
    const config = {
      ...baseConfig,
      translates: {
        ...baseConfig.translates,
        endpoint: 'https://translate.api.chat-qa.ethora.com/translate',
      },
    };

    renderTranslate(message, config);
    fireEvent.click(screen.getByText('Translate'));
    await waitFor(() => expect(screen.getByText('Hello everyone')).toBeTruthy());

    expect(fetchTranslationMock).toHaveBeenCalledTimes(1);
  });

  it('shows "Could not translate" when the configured endpoint resolves with nothing, and a retry click fetches again', async () => {
    fetchTranslationMock.mockResolvedValueOnce(undefined);
    const message = makeMessage();
    const config = {
      ...baseConfig,
      translates: {
        ...baseConfig.translates,
        endpoint: 'https://translate.api.chat-qa.ethora.com/translate',
      },
    };

    renderTranslate(message, config);
    fireEvent.click(screen.getByText('Translate'));

    await waitFor(() => expect(screen.getByText('Could not translate')).toBeTruthy());
    expect(fetchTranslationMock).toHaveBeenCalledTimes(1);

    fetchTranslationMock.mockResolvedValueOnce({
      translatedText: 'Hello everyone',
      language: 'en-CA',
      languageName: 'Canadian English',
    });
    fireEvent.click(screen.getByText('Could not translate'));

    await waitFor(() => expect(screen.getByText('Hello everyone')).toBeTruthy());
    expect(fetchTranslationMock).toHaveBeenCalledTimes(2);
  });

  it('shows "Could not translate" when the configured endpoint fetch rejects', async () => {
    fetchTranslationMock.mockRejectedValueOnce(new Error('network down'));
    const message = makeMessage();
    const config = {
      ...baseConfig,
      translates: {
        ...baseConfig.translates,
        endpoint: 'https://translate.api.chat-qa.ethora.com/translate',
      },
    };

    renderTranslate(message, config);
    fireEvent.click(screen.getByText('Translate'));

    await waitFor(() => expect(screen.getByText('Could not translate')).toBeTruthy());
  });
});

describe('MessageTranslate - "Show original" and the machine translation notice', () => {
  const NOTICE = 'Machine translation · may contain errors';
  const attachedMessage = () =>
    makeMessage({
      translations: {
        en: { translatedText: 'Hello everyone', language: 'en', languageName: 'English' },
      },
    });

  beforeEach(() => {
    fetchTranslationMock.mockReset();
  });

  // The bubble body above this component is already the original in manual
  // mode. "Show original" used to swap the original in under the divider -
  // the same text twice, translation block still open. It now collapses the
  // block back to the "Translate" link, as in the RN SDK.
  it('"Show original" closes the translation instead of printing the original a second time', async () => {
    const message = attachedMessage();
    const { container } = renderTranslate(message, baseConfig);

    fireEvent.click(screen.getByText('Translate'));
    await waitFor(() => expect(screen.getByText('Hello everyone')).toBeTruthy());

    fireEvent.click(screen.getByText('Show original'));

    expect(screen.queryByText('Hello everyone')).toBeNull();
    expect(screen.queryByText('Show original')).toBeNull();
    expect(container.textContent).not.toContain(message.body);
    expect(screen.getByText('Translate')).toBeTruthy();

    fireEvent.click(screen.getByText('Translate'));
    await waitFor(() => expect(screen.getByText('Hello everyone')).toBeTruthy());
  });

  it('re-opening a host translation does not call the host translator again', async () => {
    const onTranslate = vi.fn().mockResolvedValue('hello from host');
    const config = {
      ...baseConfig,
      translates: { ...baseConfig.translates, onTranslate },
    };

    renderTranslate(makeMessage(), config);
    fireEvent.click(screen.getByText('Translate'));
    await waitFor(() => expect(screen.getByText('hello from host')).toBeTruthy());

    fireEvent.click(screen.getByText('Show original'));
    expect(screen.queryByText('hello from host')).toBeNull();

    fireEvent.click(screen.getByText('Translate'));
    expect(screen.getByText('hello from host')).toBeTruthy();
    expect(onTranslate).toHaveBeenCalledTimes(1);
  });

  it('shows the notice between the translation and "Show original", and hides it with the translation', async () => {
    renderTranslate(attachedMessage(), baseConfig);
    expect(screen.queryByText(NOTICE)).toBeNull();

    fireEvent.click(screen.getByText('Translate'));
    await waitFor(() => expect(screen.getByText('Hello everyone')).toBeTruthy());

    const translation = screen.getByText('Hello everyone');
    const notice = screen.getByText(NOTICE);
    const showOriginal = screen.getByText('Show original');
    expect(
      translation.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      notice.compareDocumentPosition(showOriginal) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    fireEvent.click(showOriginal);
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('does not show the notice when the host turns it off', async () => {
    const config = {
      ...baseConfig,
      translates: { ...baseConfig.translates, showMachineTranslationNotice: false },
    };
    renderTranslate(attachedMessage(), config);

    fireEvent.click(screen.getByText('Translate'));
    await waitFor(() => expect(screen.getByText('Hello everyone')).toBeTruthy());
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('shows the notice in the reader\'s interface language', async () => {
    const config = { ...baseConfig, i18n: { locale: 'es' } };
    renderTranslate(attachedMessage(), config);

    fireEvent.click(screen.getByText('Traducir'));
    await waitFor(() => expect(screen.getByText('Hello everyone')).toBeTruthy());
    expect(
      screen.getByText('Traducción automática · puede contener errores')
    ).toBeTruthy();
    expect(screen.getByText('Ver original')).toBeTruthy();
  });
});

describe('MessageTranslate - a server that translates on demand', () => {
  beforeEach(async () => {
    fetchTranslationMock.mockReset();
    const { resetOnDemandTranslationForTests } = await import('../../utils/onDemandTranslation');
    resetOnDemandTranslationForTests();
  });

  const renderWithRequester = (message: IMessage, config: any, requestTranslation: any) => {
    const storeRef: { current: any } = { current: null };
    renderWithProviders(
      <MessageTranslate message={message} isUser={false} config={config} requestTranslation={requestTranslation} />,
      {
        storeRef,
        preloadedState: {
          chatSettingStore: { user: { xmppUsername: 'me' }, config } as any,
          rooms: { rooms: { [ROOM_JID]: makeRoom(message) }, usersSet: {} } as any,
        },
      }
    );
    return storeRef;
  };

  const EN = { translatedText: 'Hello everyone', language: 'en', languageName: 'English' };

  it('asks the room on a click, shows the translation and stores it on the message', async () => {
    const message = makeMessage({ id: '1796456421673119' });
    const requestTranslation = vi.fn().mockResolvedValue({ status: 'done', translations: { en: EN } });
    const storeRef = renderWithRequester(message, baseConfig, requestTranslation);

    fireEvent.click(screen.getByText('Translate'));

    expect(await screen.findByText('Hello everyone')).toBeTruthy();
    expect(requestTranslation).toHaveBeenCalledWith(ROOM_JID, '1796456421673119', 'en');
    expect(fetchTranslationMock).not.toHaveBeenCalled();
    const stored = storeRef.current.getState().rooms.rooms[ROOM_JID].messages[0];
    expect(stored.translations.en.translatedText).toBe('Hello everyone');
  });

  it('offers no link for a message without an archive id', () => {
    renderWithRequester(makeMessage({ id: 'send-message:1' }), baseConfig, vi.fn());
    expect(screen.queryByText('Translate')).toBeNull();
  });

  it('falls back to the configured endpoint when the server does not translate on demand', async () => {
    const message = makeMessage({ id: '17' });
    const requestTranslation = vi.fn().mockResolvedValue({ status: 'unsupported' });
    fetchTranslationMock.mockResolvedValue(EN);
    renderWithRequester(message, { ...baseConfig, translates: { ...baseConfig.translates, endpoint: 'https://t.example/translate' } }, requestTranslation);

    fireEvent.click(screen.getByText('Translate'));

    expect(await screen.findByText('Hello everyone')).toBeTruthy();
    expect(requestTranslation).toHaveBeenCalledTimes(1);
    expect(fetchTranslationMock).toHaveBeenCalledTimes(1);
  });
});
