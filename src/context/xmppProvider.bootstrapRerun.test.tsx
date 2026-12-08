import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, cleanup } from '@testing-library/react';

// Regression coverage for: the initBeforeLoad sign-in in <XmppProvider> was
// dropped for good when its effect ran a second time with the same sign-in
// key while the first run was still waiting for the user (for jwtLogin, the
// POST /v1/users/client). The cleanup aborted the first run, and the second
// run skipped itself as "already in flight", so nothing ever connected and
// providerBootstrapStatus stayed 'running'. React.StrictMode's development
// double-run triggers it on every load; a host re-render that passes new
// xmppSettings / defaultRooms objects with the same values triggers it in
// production.

const resolveCalls: Array<{
  signal?: AbortSignal;
  resolve: (user: unknown) => void;
}> = [];

vi.mock('../helpers/resolveInitBeforeLoadUser', () => ({
  resolveInitBeforeLoadUser: vi.fn(
    ({ signal }: { signal?: AbortSignal }) =>
      // Like loginViaJwt, the request ignores the abort signal and still
      // comes back with a user.
      new Promise((resolve) => {
        resolveCalls.push({ signal, resolve });
      })
  ),
  applyResolvedUserToStore: vi.fn(),
}));

const createdClients: Array<{ username: string; password: string }> = [];

vi.mock('../networking/xmppClient', () => ({
  default: class FakeXmppClient {
    status = 'online';
    username: string;
    password: string;
    constructor(username: string, password: string) {
      this.username = username;
      this.password = password;
      createdClients.push({ username, password });
    }
    setCredentialsProvider() {}
    reconnect() {}
    async disconnect() {}
    async sendAllPresencesAndMarkReady() {}
    async getChatsPrivateStoreRequestStanza() {
      return {};
    }
  },
}));

vi.mock('../networking/api-requests/rooms.api', () => ({
  getRooms: vi.fn(async () => ({ items: [] })),
}));

vi.mock('../hooks/usePushNotifications', () => ({
  default: () => undefined,
}));

vi.mock('../components/VideoCalls/VideoCallOverlay', () => ({
  VideoCallOverlay: () => null,
}));

vi.mock('./MessageNotificationContext', () => ({
  MessageNotificationProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock('../helpers/historyPreloadScheduler', () => ({
  runHistoryPreloadScheduler: vi.fn(async () => undefined),
}));

vi.mock('../helpers/cacheScope', () => ({
  ensureScopedChatCache: vi.fn(),
}));

import { XmppProvider, useXmppClient } from './xmppProvider';
import { resolveInitBeforeLoadUser } from '../helpers/resolveInitBeforeLoadUser';
import { setGlobalXmppClient } from '../utils/clientRegistry';

const Probe = () => {
  const { providerBootstrapStatus, client } = useXmppClient();
  return (
    <div>
      <span data-testid="status">{providerBootstrapStatus}</span>
      <span data-testid="client">{client ? 'client' : 'none'}</span>
    </div>
  );
};

const makeConfig = (token = 'jwt-1') =>
  ({
    initBeforeLoad: true,
    jwtLogin: { enabled: true, token },
    xmppSettings: { devServer: 'wss://xmpp.example.test/ws' },
    defaultRooms: [],
  }) as any;

const jwtUser = (name = 'alice') => ({
  xmppUsername: name,
  xmppPassword: `${name}-pass`,
});

const flush = () => act(async () => {
  await new Promise((r) => setTimeout(r, 0));
});

describe('XmppProvider initBeforeLoad - effect re-run while signing in', () => {
  beforeEach(() => {
    resolveCalls.length = 0;
    createdClients.length = 0;
    vi.mocked(resolveInitBeforeLoadUser).mockClear();
    setGlobalXmppClient(null);
  });

  afterEach(() => {
    cleanup();
    setGlobalXmppClient(null);
  });

  it('connects under React.StrictMode (dev double-run of the effect)', async () => {
    render(
      <React.StrictMode>
        <XmppProvider config={makeConfig()}>
          <Probe />
        </XmppProvider>
      </React.StrictMode>
    );

    // One sign-in, not two: the re-run keeps the first one.
    expect(resolveCalls).toHaveLength(1);

    await act(async () => {
      resolveCalls[0].resolve(jwtUser());
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('ready');
    });
    expect(screen.getByTestId('client').textContent).toBe('client');
    expect(createdClients).toEqual([
      { username: 'alice', password: 'alice-pass' },
    ]);
    expect(resolveCalls[0].signal?.aborted).toBe(false);
  });

  it('connects when the host re-renders with new, equal xmppSettings / defaultRooms objects', async () => {
    const { rerender } = render(
      <XmppProvider config={makeConfig()}>
        <Probe />
      </XmppProvider>
    );
    expect(resolveCalls).toHaveLength(1);

    // Inline config: every host render hands in new objects.
    rerender(
      <XmppProvider config={makeConfig()}>
        <Probe />
      </XmppProvider>
    );
    rerender(
      <XmppProvider config={makeConfig()}>
        <Probe />
      </XmppProvider>
    );
    await flush();

    expect(resolveCalls).toHaveLength(1);

    await act(async () => {
      resolveCalls[0].resolve(jwtUser());
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('ready');
    });
    expect(createdClients).toHaveLength(1);
  });

  it('still drops the sign-in when the provider unmounts before it finishes', async () => {
    const { unmount } = render(
      <XmppProvider config={makeConfig()}>
        <Probe />
      </XmppProvider>
    );
    expect(resolveCalls).toHaveLength(1);

    unmount();
    await flush();
    expect(resolveCalls[0].signal?.aborted).toBe(true);

    await act(async () => {
      resolveCalls[0].resolve(jwtUser());
    });
    await flush();

    expect(createdClients).toHaveLength(0);
  });

  it('still drops the old sign-in when the jwt token changes before it finishes', async () => {
    const { rerender } = render(
      <XmppProvider config={makeConfig('jwt-1')}>
        <Probe />
      </XmppProvider>
    );
    expect(resolveCalls).toHaveLength(1);

    rerender(
      <XmppProvider config={makeConfig('jwt-2')}>
        <Probe />
      </XmppProvider>
    );
    await flush();
    expect(resolveCalls[0].signal?.aborted).toBe(true);

    await act(async () => {
      resolveCalls[0].resolve(jwtUser('old-user'));
    });
    await flush();

    expect(createdClients.find((c) => c.username === 'old-user')).toBeUndefined();
  });

  it('signs in with the new token when it changes before the first sign-in finishes', async () => {
    const { rerender } = render(
      <XmppProvider config={makeConfig('jwt-1')}>
        <Probe />
      </XmppProvider>
    );

    rerender(
      <XmppProvider config={makeConfig('jwt-2')}>
        <Probe />
      </XmppProvider>
    );
    expect(resolveCalls).toHaveLength(2);

    // The superseded response arrives last and must not win.
    await act(async () => {
      resolveCalls[1].resolve(jwtUser('new-user'));
    });
    await act(async () => {
      resolveCalls[0].resolve(jwtUser('old-user'));
    });
    await flush();

    expect(createdClients.map((c) => c.username)).toEqual(['new-user']);
    expect(screen.getByTestId('client').textContent).toBe('client');
  });

  it('still drops the sign-in when the provider unmounts under React.StrictMode', async () => {
    const { unmount } = render(
      <React.StrictMode>
        <XmppProvider config={makeConfig()}>
          <Probe />
        </XmppProvider>
      </React.StrictMode>
    );
    expect(resolveCalls).toHaveLength(1);

    unmount();
    await flush();
    expect(resolveCalls[0].signal?.aborted).toBe(true);

    await act(async () => {
      resolveCalls[0].resolve(jwtUser());
    });
    await flush();

    expect(createdClients).toHaveLength(0);
  });

  it('tries again on the next re-run after a sign-in that found no user', async () => {
    const { rerender } = render(
      <XmppProvider config={makeConfig()}>
        <Probe />
      </XmppProvider>
    );
    await act(async () => {
      resolveCalls[0].resolve(null);
    });
    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('idle');
    });

    rerender(
      <XmppProvider config={makeConfig()}>
        <Probe />
      </XmppProvider>
    );
    await flush();

    expect(resolveCalls).toHaveLength(2);
  });

  it('does not sign in again on a re-run after a sign-in that completed', async () => {
    const { rerender } = render(
      <XmppProvider config={makeConfig()}>
        <Probe />
      </XmppProvider>
    );
    await act(async () => {
      resolveCalls[0].resolve(jwtUser());
    });
    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('ready');
    });

    rerender(
      <XmppProvider config={makeConfig()}>
        <Probe />
      </XmppProvider>
    );
    await flush();

    expect(resolveCalls).toHaveLength(1);
    expect(createdClients).toHaveLength(1);
  });
});
