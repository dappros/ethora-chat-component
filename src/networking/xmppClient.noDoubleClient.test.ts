import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'events';

/**
 * Owner requirement: never two live XMPP clients / sockets at once, and
 * concurrent reconnect triggers collapse into one reconnect.
 */
const h = vi.hoisted(() => ({
  created: [] as any[],
  maxAlive: 0,
  failStarts: 0,
  sendMock: vi.fn(async () => true),
}));

vi.mock('./xmpp/sendTextMessage.xmpp', () => ({ sendTextMessage: h.sendMock }));

vi.mock('@xmpp/client', async () => {
  const { EventEmitter: EE } = await import('events');
  const alive = () => h.created.filter((c) => c.alive).length;
  const track = () => {
    h.maxAlive = Math.max(h.maxAlive, alive());
  };
  class Fake extends EE {
    alive = false;
    status = 'offline';
    sent: any[] = [];
    jid = { toString: () => 'me@example.com/res', domain: 'example.com' };
    reconnect = { stop: () => {} };
    transport = {
      socket: {
        close: () => {
          this.alive = false;
        },
      },
    };
    constructor() {
      super();
      h.created.push(this);
    }
    start() {
      if (h.failStarts > 0) {
        h.failStarts -= 1;
        return Promise.reject(new Error('connect failed'));
      }
      this.alive = true;
      track();
      queueMicrotask(() => this.emit('connecting'));
      return Promise.resolve();
    }
    stop() {
      this.alive = false;
      return Promise.resolve();
    }
    send(stanza: any) {
      this.sent.push(stanza);
      if (stanza?.name === 'iq' && this.autoPong && this.alive) {
        setTimeout(() => this.pong(stanza.attrs.id), 50);
      }
    }
    autoPong = false;
    pong(id: string) {
      this.emit('stanza', {
        name: 'iq',
        attrs: { id, type: 'result' },
        children: [],
        is: (n: string) => n === 'iq',
        getChild: () => undefined,
        getChildren: () => [],
        getChildText: () => null,
      });
    }
  }
  return {
    default: { client: vi.fn(() => new Fake()) },
    xml: (name: string, attrs?: any, ...children: any[]) => ({
      name,
      attrs: typeof attrs === 'object' ? attrs : {},
      children,
    }),
  };
});

import { XmppClient } from './xmppClient';

const aliveCount = () => h.created.filter((c) => c.alive).length;
const pings = (c: any) => c.sent.filter((s: any) => s?.name === 'iq');
const jid = { resource: 'res', toString: () => 'me@example.com/res' };

const goOnline = async (c: any) => {
  await vi.advanceTimersByTimeAsync(0); // let start()'s own 'connecting' land first
  c.status = 'online';
  c.alive = true;
  c.emit('connecting');
  await c.emit('online', jid);
  await vi.advanceTimersByTimeAsync(0);
};
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const visible = () => {
  Object.defineProperty(document, 'visibilityState', {
    value: 'visible',
    configurable: true,
  });
  document.dispatchEvent(new Event('visibilitychange'));
};
const safeEmit = (c: any, ev: string, ...a: any[]) => {
  try {
    c.emit(ev, ...a);
  } catch {
    // no listener for 'error' throws on a bare EventEmitter
  }
};

let xc: any;
const make = async () => {
  xc = new XmppClient('user', 'pass') as any;
  xc.sendAllPresencesAndMarkReady = vi.fn(async () => {});
  xc.ensureRoomPresence = vi.fn(async () => true);
  await goOnline(h.created[0]);
  return xc;
};
/** disconnect() waits on a 2s timer, so advance fake time alongside it. */
const logout = async () => {
  const p = xc.disconnect({ suppressReconnect: true });
  await tick(5000);
  await p;
};
/** Drive a client through ping timeout: idle ping unanswered. */
const pingTimeout = async () => {
  await tick(60000);
  await tick(4000);
};

describe('XmppClient never has two live clients', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    h.created.length = 0;
    h.maxAlive = 0;
    h.failStarts = 0;
    h.sendMock.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(async () => {
    try {
      if (xc) await logout();
    } catch {
      // ignore
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. ping timeout while online -> exactly one reconnect, rooms rejoined once', async () => {
    await make();
    await pingTimeout();
    expect(xc.status).toBe('offline');
    await tick(10000);
    expect(h.created.length).toBe(2);
    expect(aliveCount()).toBe(1);
    await goOnline(h.created[1]);
    expect(xc.sendAllPresencesAndMarkReady).toHaveBeenCalledTimes(2);
    await tick(10000);
    expect(h.created.length).toBe(2);
    expect(h.maxAlive).toBe(1);
  });

  it('2. ping timeout + browser online + visibility together -> one reconnect', async () => {
    await make();
    await pingTimeout();
    window.dispatchEvent(new Event('online'));
    visible();
    window.dispatchEvent(new Event('online'));
    visible();
    await tick(10000);
    expect(h.created.length).toBe(2);
    expect(h.maxAlive).toBe(1);
  });

  it('3. visibility spam -> at most one ping while online, one reconnect when dead', async () => {
    await make();
    xc.lastActivityTs = Date.now() - 120000;
    for (let i = 0; i < 50; i++) visible();
    expect(pings(h.created[0]).length).toBe(1);
    await tick(4000); // unanswered
    for (let i = 0; i < 50; i++) visible();
    await tick(10000);
    expect(h.created.length).toBe(2);
    expect(h.maxAlive).toBe(1);
  });

  it('4. retryNow during pending timer and in-flight reconnect -> no second client', async () => {
    await make();
    await pingTimeout();
    for (let i = 0; i < 3; i++) xc.retryNow();
    await tick(1000); // timer fires, reconnect now closing the old socket
    for (let i = 0; i < 3; i++) xc.retryNow();
    await tick(5000);
    await goOnline(h.created[1]);
    xc.retryNow();
    await tick(20000);
    expect(h.created.length).toBe(2);
    expect(h.maxAlive).toBe(1);
  });

  it('5. late disconnect/offline/error from the old socket is ignored', async () => {
    await make();
    const old = h.created[0];
    await pingTimeout();
    await tick(10000);
    await goOnline(h.created[1]);
    safeEmit(old, 'disconnect');
    safeEmit(old, 'offline');
    safeEmit(old, 'error', new Error('late'));
    await tick(20000);
    expect(xc.status).toBe('online');
    expect(h.created.length).toBe(2);
    expect(h.created[1].alive).toBe(true);
    expect(h.maxAlive).toBe(1);
  });

  it('6. late pong from the old client is ignored and never condemns the new one', async () => {
    await make();
    const old = h.created[0];
    await pingTimeout();
    const staleId = pings(old)[0].attrs.id;
    await tick(10000);
    await goOnline(h.created[1]);
    old.pong(staleId);
    expect(xc.lastPingId).toBeNull();
    h.created[1].autoPong = true;
    await tick(5 * 60000);
    expect(h.created.length).toBe(2);
    expect(xc.status).toBe('online');
  });

  it('7. intentional logout during pending or in-flight reconnect -> no live clients', async () => {
    await make();
    await pingTimeout(); // reconnect timer pending
    await logout();
    await tick(30000);
    expect(h.created.length).toBe(1);
    expect(aliveCount()).toBe(0);

    h.created.length = 0;
    await make();
    await pingTimeout();
    await tick(1000); // reconnect in flight
    await logout();
    await tick(30000);
    expect(h.created.length).toBe(1);
    expect(aliveCount()).toBe(0);
  });

  it('8. auth_failed -> no reconnect loop', async () => {
    await make();
    safeEmit(h.created[0], 'error', new Error('not-authorized'));
    safeEmit(h.created[0], 'disconnect');
    await tick(5 * 60000);
    expect(xc.status).toBe('auth_failed');
    expect(h.created.length).toBe(1);
  });

  it('9. cap reached stops; retryNow resets and reconnects exactly once', async () => {
    await make();
    xc.maxOfflineReconnectAttempts = 2;
    h.failStarts = 100;
    safeEmit(h.created[0], 'disconnect');
    await tick(60000);
    const afterCap = h.created.length;
    expect(afterCap).toBe(3);
    expect(xc.reconnectGaveUp).toBe(true);
    await tick(60000);
    expect(h.created.length).toBe(afterCap);
    h.failStarts = 0;
    for (let i = 0; i < 3; i++) xc.retryNow();
    await tick(10000);
    expect(h.created.length).toBe(afterCap + 1);
    expect(aliveCount()).toBe(1);
    expect(h.maxAlive).toBe(1);
  });

  it('10. failing connects retry with growing backoff, still max one client', async () => {
    await make();
    h.failStarts = 3;
    const times: number[] = [];
    safeEmit(h.created[0], 'disconnect');
    for (let i = 0; i < 60; i++) {
      await tick(500);
      if (times.length < h.created.length - 1) times.push(Date.now());
    }
    expect(h.created.length).toBe(5);
    expect(aliveCount()).toBe(1);
    expect(h.maxAlive).toBe(1);
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    expect(gaps[gaps.length - 1]).toBeGreaterThanOrEqual(gaps[0]);
  });

  it('11. healthy pings with pongs for 30 minutes -> zero reconnects', async () => {
    await make();
    h.created[0].autoPong = true;
    await tick(30 * 60000);
    expect(h.created.length).toBe(1);
    expect(pings(h.created[0]).length).toBeGreaterThan(5);
    expect(xc.status).toBe('online');
  });

  it('12. message queued while the socket was dead is sent exactly once after reconnect', async () => {
    await make();
    await pingTimeout();
    const sent = xc.sendMessage(
      'room@conference.example.com',
      'a',
      'b',
      '',
      '',
      'hi',
      undefined,
      false,
      false,
      undefined,
      'msg-1'
    );
    await tick(10000);
    expect(h.sendMock).not.toHaveBeenCalled();
    h.created[1].autoPong = true;
    await goOnline(h.created[1]);
    await tick(1000);
    window.dispatchEvent(new Event('online'));
    visible();
    await tick(10000);
    await expect(sent).resolves.toBe(true);
    expect(h.sendMock).toHaveBeenCalledTimes(1);
    expect(h.created.length).toBe(2);
  });
});
