import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fakeXmppClient = {
  jid: { toString: () => 'me@example.com/res', domain: 'example.com' },
  setMaxListeners: vi.fn(),
  reconnect: { stop: vi.fn() },
  on: vi.fn(),
  once: vi.fn(),
  removeAllListeners: vi.fn(),
  start: vi.fn(() => Promise.resolve()),
  stop: vi.fn(() => Promise.resolve()),
  send: vi.fn(),
};

vi.mock('@xmpp/client', () => ({
  default: { client: vi.fn(() => fakeXmppClient) },
  xml: (...args: unknown[]) => ({ args }),
}));

import { XmppClient } from './xmppClient';

describe('XmppClient ping timeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('ping timeout while status is online marks it offline and schedules a reconnect', () => {
    const client = new XmppClient('user', 'pass') as any;
    client.status = 'online';
    expect(client.reconnectTimer).toBeNull();

    client.handlePingTimeout();

    expect(client.status).toBe('offline');
    expect(client.reconnectTimer).not.toBeNull();
  });
});
