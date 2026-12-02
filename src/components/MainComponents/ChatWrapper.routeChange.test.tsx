import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup } from '@testing-library/react';
import { renderWithProviders } from '../../test/renderWithProviders';
import { setCurrentRoom } from '../../roomStore/roomsSlice';

// A chat that stays mounted while the host SPA navigates (a floating widget,
// a persistent layout) must stay on screen.
vi.mock('../../hooks/useChatWrapperInit.ts', () => ({
  default: () => ({
    client: { promoteRoomHistory: vi.fn(), getHistoryStanza: vi.fn() },
    inited: true,
    isRetrying: false,
    showModal: false,
    setShowModal: vi.fn(),
    isConnectionLost: false,
  }),
}));
vi.mock('../../hooks/useQRCodeChatHandler', () => ({
  useQRCodeChat: () => ({ wasAutoSelected: false }),
}));
vi.mock('./RoomList', () => ({
  default: () => <div data-testid="room-list-stub" />,
}));
vi.mock('./ChatRoom', () => ({
  default: () => <div data-testid="chat-room-stub" />,
}));
vi.mock('../Modals/Modal/Modal', () => ({
  default: () => null,
}));

import { ChatWrapper } from './ChatWrapper';

const ROOM = 'room1@conference.example.com';

const USER = {
  xmppUsername: 'appid_alice',
  xmppPassword: 'secret',
} as any;

const ROOMS = {
  [ROOM]: {
    jid: ROOM,
    title: 'Room One',
    name: 'Room One',
    messages: [],
    unreadMessages: 0,
  },
} as any;

const mount = (config: any, activeRoomJID: string | null) =>
  renderWithProviders(<ChatWrapper config={config} />, {
    preloadedState: {
      chatSettingStore: { user: USER, config: {} } as any,
      rooms: { rooms: ROOMS, activeRoomJID, isLoading: false } as any,
    },
  });

const navigate = (path: string) => {
  act(() => {
    window.history.pushState(null, '', path);
  });
  act(() => {
    vi.advanceTimersByTime(600);
  });
};

describe('ChatWrapper - the host navigates while the chat stays mounted', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.history.replaceState(null, '', '/');
  });

  it('single room: keeps the conversation on screen and selected', () => {
    const { queryByTestId, store } = mount({ disableRooms: true }, ROOM);
    const seen: Array<string | null> = [];
    store.subscribe(() => seen.push((store.getState() as any).rooms.activeRoomJID));

    navigate('/v-magazyni');

    expect(queryByTestId('chat-room-stub')).not.toBeNull();
    expect((store.getState() as any).rooms.activeRoomJID).toBe(ROOM);
    expect(seen).not.toContain(null);
  });

  // The embeddable widget re-selects its room from a store subscriber, so the
  // active room never appears to change from React's point of view.
  it('stays on screen when the host re-selects the room synchronously', () => {
    const { queryByTestId, store } = mount({ disableRooms: true }, ROOM);
    store.subscribe(() => {
      if ((store.getState() as any).rooms.activeRoomJID !== ROOM) {
        store.dispatch(setCurrentRoom({ roomJID: ROOM }));
      }
    });

    navigate('/v-magazyni');

    expect(queryByTestId('chat-room-stub')).not.toBeNull();
  });

  it('room list with nothing selected: stays on screen', () => {
    const { queryByTestId } = mount({}, null);

    navigate('/somewhere-else');

    expect(queryByTestId('room-list-stub')).not.toBeNull();
  });

  it('multi room: still deselects the open room on a path change, once', () => {
    const { queryByTestId, store } = mount({}, ROOM);
    let deselects = 0;
    store.subscribe(() => {
      if ((store.getState() as any).rooms.activeRoomJID === null) deselects += 1;
    });

    navigate('/somewhere-else');

    expect((store.getState() as any).rooms.activeRoomJID).toBeNull();
    expect(deselects).toBe(1);
    expect(queryByTestId('room-list-stub')).not.toBeNull();
  });

  it('multi room: a query or hash change keeps the open room', () => {
    const { store } = mount({}, ROOM);

    navigate('/?chatId=room1#top');

    expect((store.getState() as any).rooms.activeRoomJID).toBe(ROOM);
  });
});
