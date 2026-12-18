import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Reconnect matrix. Hard requirements under test: never two live XMPP
// clients at once, no lost or duplicate stanzas, no reconnect loops.
//
// The mock models the xmpp.js client closely enough for that: a real
// EventEmitter (removeAllListeners really silences a replaced client),
// a socket whose close() kills the client, and a stop() that can hang
// forever (half-open WebSocket). "Alive" = created and neither stop()
// resolved nor socket closed. Every creation checks the count, and so does
// every slice of fake time.
const H = vi.hoisted(() => {
  type Stanza = {
    name: string;
    attrs: Record<string, any>;
    children: any[];
    is: (n: string) => boolean;
    getChild: (n: string) => any;
    getChildren: (n?: string) => any[];
  };
  const mkStanza = (name: string, attrs: any, ...children: any[]): Stanza => {
    const a = typeof attrs === 'string' ? { xmlns: attrs } : attrs || {};
    const kids = children.filter((c) => c && typeof c === 'object');
    return {
      name,
      attrs: a,
      children: kids,
      is: (n) => n === name,
      getChild: (n) => kids.find((k) => k.name === n),
      getChildren: (n) => kids.filter((k) => !n || k.name === n),
    };
  };

  const cfg = {
    autoOnline: true,
    startMode: 'ok' as 'ok' | 'reject' | 'hang' | 'authError',
    stopHangs: false,
    silent: false, // half-open: nothing is ever answered
    closeSilent: false, // socket.close() emits no 'disconnect'
    autoPong: true,
    joinDelayMs: 0,
    factoryThrows: false,
  };
  const all: FakeClient[] = [];
  const violations: string[] = [];
  const alive = () => all.filter((c) => !c.stopped && !c.socketClosed);

  class FakeClient {
    id = all.length;
    listeners = new Map<string, Function[]>();
    sent: Stanza[] = [];
    stopCalls = 0;
    stopped = false;
    socketClosed = false;
    status = 'offline';
    stopHangs = cfg.stopHangs;
    startMode = cfg.startMode;
    silent = cfg.silent;
    closeSilent = cfg.closeSilent;
    autoPong = cfg.autoPong;
    jid = {
      toString: () => 'me@example.com/res',
      getLocal: () => 'me',
      domain: 'example.com',
    };
    reconnect = { stop: () => {} };
    transport = {
      socket: {
        close: () => {
          this.socketClosed = true;
        },
      },
    };
    constructor() {
      if (alive().length > 0) {
        violations.push(`client ${this.id} created while another is alive`);
      }
      all.push(this);
    }
    setMaxListeners() {}
    on(e: string, cb: Function) {
      this.listeners.set(e, [...(this.listeners.get(e) || []), cb]);
      return this;
    }
    once(e: string, cb: Function) {
      const w = (...a: any[]) => {
        this.off(e, w);
        return cb(...a);
      };
      this.on(e, w);
      // A closed (not half-open) socket reports its close right away.
      if (
        this.socketClosed &&
        !this.closeSilent &&
        (e === 'disconnect' || e === 'offline')
      ) {
        queueMicrotask(() => this.emit(e));
      }
      return this;
    }
    off(e: string, cb: Function) {
      this.listeners.set(
        e,
        (this.listeners.get(e) || []).filter((l) => l !== cb)
      );
      return this;
    }
    removeListener(e: string, cb: Function) {
      return this.off(e, cb);
    }
    removeAllListeners(e?: string) {
      if (e) this.listeners.delete(e);
      else this.listeners.clear();
      return this;
    }
    emit(e: string, ...a: any[]) {
      [...(this.listeners.get(e) || [])].forEach((l) => l(...a));
    }
    start() {
      this.emit('connecting');
      if (this.startMode === 'reject') {
        return Promise.reject(new Error('net down'));
      }
      if (this.startMode === 'hang') return new Promise(() => {});
      if (this.startMode === 'authError') {
        queueMicrotask(() =>
          this.emit(
            'error',
            Object.assign(new Error('not-authorized'), {
              condition: 'not-authorized',
            })
          )
        );
        return Promise.resolve();
      }
      if (cfg.autoOnline) queueMicrotask(() => this.goOnline());
      return Promise.resolve();
    }
    goOnline() {
      this.status = 'online';
      this.emit('online', { resource: 'res', toString: () => 'me@example.com/res' });
    }
    stop() {
      this.stopCalls += 1;
      if (this.stopHangs) return new Promise<void>(() => {});
      this.stopped = true;
      this.status = 'offline';
      return Promise.resolve();
    }
    serverStanza(s: Stanza) {
      this.emit('stanza', s);
    }
    send(s: Stanza) {
      this.sent.push(s);
      if (this.silent) return Promise.resolve();
      if (s.name === 'iq' && s.getChild('ping') && this.autoPong) {
        queueMicrotask(() =>
          this.serverStanza(mkStanza('iq', { id: s.attrs.id, type: 'result' }))
        );
      }
      if (s.name === 'presence' && s.attrs.to && s.attrs.id) {
        const reply = () =>
          this.serverStanza(
            mkStanza('presence', { id: s.attrs.id, from: s.attrs.to })
          );
        if (cfg.joinDelayMs) setTimeout(reply, cfg.joinDelayMs);
        else queueMicrotask(reply);
      }
      return Promise.resolve();
    }
    // Stanzas of a kind put on THIS socket.
    count(pred: (s: Stanza) => boolean) {
      return this.sent.filter(pred).length;
    }
  }
  return { cfg, all, violations, alive, FakeClient, mkStanza };
});

vi.mock('@xmpp/client', () => ({
  default: {
    client: vi.fn(() => {
      if (H.cfg.factoryThrows) throw new Error('factory boom');
      return new H.FakeClient();
    }),
  },
  xml: (name: string, attrs?: any, ...children: any[]) =>
    H.mkStanza(name, attrs, ...children),
}));

import { XmppClient } from './xmppClient';
import { store } from '../roomStore';
import { addRoom } from '../roomStore/roomsSlice';
import { addMessageToHeap, clearHeap } from '../roomStore/roomHeapSlice';
import {
  armSendFailureWatchdog,
  clearAllSendFailureWatchdogs,
} from '../helpers/sendFailureWatchdog';

const ROOM = 'room1@conference.example.com';
const instances: any[] = [];
const mk = (): any => {
  const c: any = new XmppClient('user', 'pass');
  instances.push(c);
  return c;
};
const assertAlive = () => {
  expect(H.alive().length).toBeLessThanOrEqual(1);
  expect(H.violations).toEqual([]);
};
// Advances fake time in slices, checking the alive-client invariant on each.
const adv = async (ms: number, step = 250) => {
  for (let t = 0; t < ms; t += step) {
    await vi.advanceTimersByTimeAsync(Math.min(step, ms - t));
    assertAlive();
  }
};
const visible = () => document.dispatchEvent(new Event('visibilitychange'));
const winOnline = () => window.dispatchEvent(new Event('online'));
const isMsg = (id: string) => (s: any) =>
  s.name === 'message' && s.attrs.id === id;
const isPing = (s: any) => s.name === 'iq' && !!s.getChild('ping');
const pings = () =>
  H.all.reduce((n, c) => n + c.count(isPing), 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  H.all.length = 0;
  H.violations.length = 0;
  Object.assign(H.cfg, {
    autoOnline: true,
    startMode: 'ok',
    stopHangs: false,
    silent: false,
    closeSilent: false,
    autoPong: true,
    joinDelayMs: 0,
    factoryThrows: false,
  });
});

afterEach(() => {
  // Detach window/document listeners of every instance so a later test's
  // events never reach a client of an earlier one.
  instances.splice(0).forEach((c) => {
    c.markIntentionalLogout();
    window.removeEventListener('online', c.onBrowserOnline);
    window.removeEventListener('offline', c.onBrowserOffline);
    document.removeEventListener('visibilitychange', c.onVisible);
  });
  store.dispatch(clearHeap());
  clearAllSendFailureWatchdogs();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// A tab whose socket died silently: nothing is answered and close() is mute.
const goHalfOpen = (f: any) => {
  f.silent = true;
  f.closeSilent = true;
};

describe('XmppClient reconnect matrix', () => {
  it('1. ping timeout while online: exactly one new client, old one stopped', async () => {
    const c = mk();
    await adv(100);
    expect(c.status).toBe('online');
    goHalfOpen(H.all[0]);

    await adv(60_000 + 4_000 + 1_000 + 6_000);

    expect(H.all).toHaveLength(2);
    expect(H.all[0].stopCalls).toBe(1);
    expect(H.all[0].stopped).toBe(true);
    expect(H.alive()).toEqual([H.all[1]]);
    expect(c.status).toBe('online');
    await adv(5_000);
    expect(H.all).toHaveLength(2);
  });

  it('2. ping timeout + window online + visibilitychange: exactly one reconnect', async () => {
    const c = mk();
    await adv(100);
    goHalfOpen(H.all[0]);
    await adv(60_000 + 4_000); // ping just timed out
    expect(c.status).toBe('offline');
    expect(c.reconnectTimer).not.toBeNull();

    winOnline();
    visible();
    await adv(1_500); // timer fired, disconnect() in flight
    expect(c.reconnecting).toBe(true);
    winOnline();
    visible();
    visible();
    await adv(10_000);

    expect(H.all).toHaveLength(2);
    expect(c.status).toBe('online');
  });

  it('3. visibilitychange x20 while online: zero reconnects, at most one ping in flight', async () => {
    const c = mk();
    await adv(100);
    // Fresh activity: nothing to probe.
    c.lastActivityTs = Date.now();
    for (let i = 0; i < 20; i++) visible();
    await adv(100);
    expect(pings()).toBe(0);
    expect(H.all).toHaveLength(1);

    // Stale activity: the burst may start ONE probe, not twenty.
    H.all[0].silent = true; // pong cannot arrive inside this tick
    c.lastActivityTs = Date.now() - 120_000;
    for (let i = 0; i < 20; i++) visible();
    expect(pings()).toBe(1);
    expect(c.pingInFlight).toBe(true);
    expect(H.all).toHaveLength(1);
  });

  it('4. retryNow during reconnect in flight / timer pending / connecting <20s: no extra client; connecting >20s: exactly one restart', async () => {
    H.cfg.closeSilent = true; // half-open: disconnect() waits its 2s timer
    const c = mk();
    await adv(100);

    // (a) reconnectTimer pending
    c.handlePingTimeout();
    expect(c.reconnectTimer).not.toBeNull();
    c.retryNow();
    c.retryNow();
    // (b) reconnect in flight (timer fired, disconnect() waiting)
    await adv(1_200);
    expect(c.reconnecting).toBe(true);
    c.retryNow();
    c.retryNow();
    await adv(10_000);
    expect(H.all).toHaveLength(2);
    expect(c.status).toBe('online');

    // (c) stuck connecting: client 3 never comes online
    H.cfg.autoOnline = false;
    c.handlePingTimeout();
    await adv(1_000 + 2_500);
    expect(H.all).toHaveLength(3);
    expect(c.status).toBe('connecting');
    await adv(10_000);
    c.retryNow(); // ~10s into connecting
    c.retryNow();
    await adv(2_000);
    expect(H.all).toHaveLength(3);
    expect(c.status).toBe('connecting');

    await adv(12_000); // now >20s stuck
    c.retryNow();
    c.retryNow();
    c.retryNow();
    await adv(10_000);
    expect(H.all).toHaveLength(4);
    expect(H.all[2].stopped || H.all[2].socketClosed).toBe(true);
  });

  it('5. late disconnect/offline/error/online from the replaced client are ignored', async () => {
    const c = mk();
    await adv(100);
    const old = H.all[0];
    goHalfOpen(old);
    await adv(60_000 + 4_000 + 1_000 + 6_000);
    expect(H.all).toHaveLength(2);
    expect(c.status).toBe('online');

    old.emit('disconnect');
    old.emit('offline');
    old.emit('error', new Error('socket reset'));
    old.emit('online', { resource: 'res' });
    old.emit('connecting');
    await adv(30_000);

    expect(c.status).toBe('online');
    expect(c.reconnectTimer).toBeNull();
    expect(c.reconnecting).toBe(false);
    expect(H.all).toHaveLength(2);
    expect(H.alive()).toEqual([H.all[1]]);
  });

  it('5b. old client reporting disconnect/error while the reconnect timer is pending: still exactly one reconnect', async () => {
    const c = mk();
    await adv(100);
    const old = H.all[0];
    goHalfOpen(old);
    await adv(60_000 + 4_000);
    expect(c.reconnectTimer).not.toBeNull();
    old.emit('disconnect');
    old.emit('error', new Error('socket reset'));
    await adv(10_000);
    expect(H.all).toHaveLength(2);
    expect(c.status).toBe('online');
  });

  it('6. late pong from the old client after timeout is ignored', async () => {
    const c = mk();
    await adv(100);
    const old = H.all[0];
    goHalfOpen(old);
    await adv(60_000);
    const pingId = old.sent.find(isPing)!.attrs.id;
    await adv(4_000);
    expect(c.status).toBe('offline');

    const pong = H.mkStanza('iq', { id: pingId, type: 'result' });
    old.serverStanza(pong); // during the pending window
    await adv(10_000);
    expect(H.all).toHaveLength(2);
    expect(c.status).toBe('online');

    // After the swap: pong on the old AND on the new client, old ping id.
    old.serverStanza(pong);
    H.all[1].serverStanza(pong);
    await adv(30_000);
    expect(c.status).toBe('online');
    expect(c.reconnectTimer).toBeNull();
    expect(H.all).toHaveLength(2);
  });

  it('7. disconnect({suppressReconnect:true}) during a pending reconnect timer: no reconnect, 0 alive', async () => {
    const c = mk();
    await adv(100);
    c.handlePingTimeout();
    expect(c.reconnectTimer).not.toBeNull();
    const done = c.disconnect({ suppressReconnect: true });
    await adv(5_000);
    await done;
    winOnline();
    visible();
    c.retryNow();
    await adv(120_000);
    expect(H.all).toHaveLength(1);
    expect(H.alive()).toHaveLength(0);
  });

  it('8. auth_failed: no reconnect loop over long fake time', async () => {
    H.cfg.autoOnline = false;
    const c = mk();
    H.all[0].emit('error', Object.assign(new Error('not-authorized'), { condition: 'not-authorized' }));
    await adv(1_000);
    expect(c.status).toBe('auth_failed');
    winOnline();
    visible();
    c.retryNow();
    await adv(3_600_000, 10_000);
    expect(H.all).toHaveLength(1);

    // With a credentials provider the recovery is bounded (3 attempts), and a
    // credential that keeps failing must not spin.
    H.all.length = 0;
    H.cfg.startMode = 'authError';
    const d = mk();
    d.setCredentialsProvider(async () => ({ username: 'user', password: 'fresh' }));
    await adv(600_000, 5_000);
    const created = H.all.length;
    expect(created).toBeLessThanOrEqual(1 + 3);
    await adv(3_600_000, 10_000);
    expect(H.all).toHaveLength(created);
  });

  it('9. attempt cap: gives up, stays stopped; retryNow resets and reconnects exactly once', async () => {
    const c = mk();
    await adv(100);
    H.cfg.startMode = 'reject';
    c.handlePingTimeout();
    await adv(900_000, 1_000);
    expect(c.reconnectGaveUp).toBe(true);
    const created = H.all.length;
    expect(created).toBeLessThanOrEqual(1 + 10 + 1);
    await adv(900_000, 5_000);
    expect(H.all).toHaveLength(created);

    H.cfg.startMode = 'ok';
    c.retryNow();
    expect(c.reconnectGaveUp).toBe(false);
    await adv(20_000);
    expect(H.all).toHaveLength(created + 1);
    expect(c.status).toBe('online');
  });

  it('10. old stop() hangs forever: reconnect completes, flag released, 1 alive', async () => {
    const c = mk();
    await adv(100);
    H.all[0].stopHangs = true;
    goHalfOpen(H.all[0]);
    c.handlePingTimeout();

    await adv(1_000 + 2_000 + 3_000 + 500);
    expect(H.all).toHaveLength(2);
    expect(c.reconnecting).toBe(false);
    expect(c.status).toBe('online');
    expect(H.alive()).toEqual([H.all[1]]);

    // And the NEXT reconnect is not blocked by a latched flag.
    c.handlePingTimeout();
    await adv(10_000);
    expect(H.all).toHaveLength(3);
    expect(H.alive()).toEqual([H.all[2]]);
  });

  it('11a. start() rejects: backoff retries, <=1 alive, no tight loop', async () => {
    const c = mk();
    await adv(100);
    H.cfg.startMode = 'reject';
    c.handlePingTimeout();
    await adv(300_000, 500);
    expect(H.all.length).toBeGreaterThan(2); // it does retry
    // 10 attempts max, never more than one per second.
    expect(H.all.length).toBeLessThanOrEqual(12);
  });

  it('11b. xmpp.client() throws: still retries with backoff, never two alive', async () => {
    const c = mk();
    await adv(100);
    H.cfg.factoryThrows = true;
    c.handlePingTimeout();
    await adv(8_000, 500); // a few failed attempts, still under the cap
    expect(H.all).toHaveLength(1);
    H.cfg.factoryThrows = false;
    // The network came back: without any further user action the client
    // must have kept trying and be online again.
    await adv(120_000, 500);
    expect(c.status).toBe('online');
    expect(H.alive()).toHaveLength(1);
  });

  it('12. healthy connection with pongs over 2h: zero reconnects', async () => {
    const c = mk();
    await adv(100);
    await adv(2 * 3_600_000, 5_000);
    expect(H.all).toHaveLength(1);
    expect(c.status).toBe('online');
    expect(pings()).toBeGreaterThan(50); // it really probed, and every pong landed
  });

  it('13a. message sent into a half-open socket, then reconnect: re-sent exactly once on the new client', async () => {
    const c = mk();
    await adv(100);
    const old = H.all[0];
    goHalfOpen(old);
    const msg: any = {
      id: 'm1',
      roomJid: ROOM,
      body: 'hello',
      user: { firstName: 'A', lastName: 'B', walletAddress: '' },
    };
    store.dispatch(addMessageToHeap(msg));
    void c.sendMessage(ROOM, 'A', 'B', '', '', 'hello', '', false, false, undefined, 'm1');
    await adv(150_000);

    expect(H.all).toHaveLength(2);
    expect(old.count(isMsg('m1'))).toBe(1); // went into the dead socket
    expect(H.all[1].count(isMsg('m1'))).toBe(1); // and once on the live one
    expect(
      (store.getState() as any).roomHeapSlice.messageHeap.some((m: any) => m.id === 'm1')
    ).toBe(false);
  });

  it('13b. message typed while offline (reconnect pending): sent once, by the queue only', async () => {
    const c = mk();
    await adv(100);
    c.handlePingTimeout();
    const msg: any = {
      id: 'm2',
      roomJid: ROOM,
      body: 'hi',
      user: { firstName: 'A', lastName: 'B', walletAddress: '' },
    };
    store.dispatch(addMessageToHeap(msg));
    void c.sendMessage(ROOM, 'A', 'B', '', '', 'hi', '', false, false, undefined, 'm2');
    await adv(30_000);

    expect(H.all).toHaveLength(2);
    expect(H.all[0].count(isMsg('m2'))).toBe(0);
    expect(H.all[1].count(isMsg('m2'))).toBe(1);
  });

  it('13c. message already shown as failed by the watchdog is NOT auto-resent (the retry button owns it)', async () => {
    const c = mk();
    await adv(100);
    goHalfOpen(H.all[0]);
    store.dispatch(
      addRoom({
        roomData: { jid: ROOM, name: 'r', title: 'r', messages: [{ id: 'm3', pending: true, body: 'x', user: {} }] } as any,
      })
    );
    store.dispatch(
      addMessageToHeap({ id: 'm3', roomJid: ROOM, body: 'x', user: {} } as any)
    );
    armSendFailureWatchdog({ roomJID: ROOM, messageId: 'm3', body: 'x' });
    await adv(150_000);
    expect(H.all).toHaveLength(2);
    // Contract: not silently lost (user sees FAILED + retry), not sent twice.
    expect(H.all[1].count(isMsg('m3'))).toBe(0);
  });

  it('14. rooms are re-joined exactly once per connection after a reconnect', async () => {
    const rooms = ['ra@conference.example.com', 'rb@conference.example.com', 'rc@conference.example.com'];
    rooms.forEach((jid) =>
      store.dispatch(addRoom({ roomData: { jid, name: jid, title: jid, messages: [] } as any }))
    );
    const joinsOn = (f: any, jid: string) =>
      f.count((s: any) => s.name === 'presence' && String(s.attrs.to || '').startsWith(jid));

    const c = mk();
    await adv(5_000);
    rooms.forEach((jid) => expect(joinsOn(H.all[0], jid)).toBe(1));

    goHalfOpen(H.all[0]);
    H.cfg.joinDelayMs = 2_000; // slow joins: sweep still running when events pile in
    await adv(60_000 + 4_000 + 1_000 + 3_000);
    expect(H.all).toHaveLength(2);
    winOnline();
    visible();
    await adv(40_000);

    expect(H.all).toHaveLength(2);
    rooms.forEach((jid) => expect(joinsOn(H.all[1], jid)).toBe(1));
    expect(c.status).toBe('online');
  });
});
