import xmpp, { Client, xml } from '@xmpp/client';
import { requestSendersOf } from '../helpers/userResolver';
import { Element } from 'ltx';
import { sendMediaMessage } from './xmpp/sendMediaMessage.xmpp';
import { getChatsPrivateStoreRequest } from './xmpp/getChatsPrivateStoreRequest.xmpp';
import { actionSetTimestampToPrivateStore } from './xmpp/actionSetTimestampToPrivateStore.xmpp';
import { sendTypingRequest } from './xmpp/sendTypingRequest.xmpp';
import { sendTextMessage } from './xmpp/sendTextMessage.xmpp';
import { deleteMessage } from './xmpp/deleteMessage.xmpp';
import { presenceInRoom } from './xmpp/presenceInRoom.xmpp';
import { accountDomain, isE2eeEnabled, onOnline } from '../e2ee';
import { decryptStanzaInPlace } from '../e2ee/stanza';
import { getLastMessage } from './xmpp/getLastMessageArchive.xmpp';
import { createRoom } from './xmpp/createRoom.xmpp';
import { setRoomImage } from './xmpp/setRoomImage.xmpp';
import { getRoomMembers } from './xmpp/getRoomMembers.xmpp';
import { getRoomInfo } from './xmpp/getRoomInfo.xmpp';
import { getRoomAccess, RoomAccess } from './xmpp/getRoomAccess.xmpp';
import {
  requestTranslation,
  TranslationRequestResult,
} from './xmpp/requestTranslation.xmpp';
import { leaveTheRoom } from './xmpp/leaveTheRoom.xmpp';
import { editMessage } from './xmpp/editMessage.xmpp';
import { inviteRoomRequest } from './xmpp/inviteRoomRequest.xmpp';
import { notifyMembersChanged } from './xmpp/notifyMembersChanged.xmpp';
import { getRooms } from './xmpp/getRooms.xmpp';
import { handleStanza } from './xmpp/handleStanzas.xmpp';
import { notifyXmppEvent } from './xmpp/notifyXmppEvent';
import { setVcard } from './xmpp/setVCard.xmpp';
import {
  Iso639_1Codes,
  XmppClientInterface,
  xmppSettingsInterface,
  IMessage,
  IMentionSpan,
} from '../types/types';
import { createPrivateRoom } from './xmpp/createPrivateRoom.xmpp';
import { sendMessageReaction, type ReactionStanzaData } from './xmpp/sendMessageReaction.xmpp';
import { sendReceivedReceipt } from './xmpp/sendReceivedReceipt.xmpp';
import { sendDisplayedMarker } from './xmpp/sendDisplayedMarker.xmpp';
import { DeliveryReceiptBatcher } from './deliveryReceiptBatcher';
import { sendTextMessageWithTranslateTag } from './xmpp/sendTextMessageWithTranslateTag.xmpp';
import { getRoomsPaged } from './xmpp/getRoomsPaged.xmpp';
import {
  allRoomPresences,
  type AllRoomPresenceSummary,
} from './xmpp/allRoomPresences.xmpp';
import { sendPing } from './xmpp/sendPing.xmpp';
import { buildXmppClientIdentityHost } from '../utils/runtimeHostConfig';
import { isPong } from './xmpp/handlePong.xmpp';
import { store } from '../roomStore';
import { isAccountBlocked } from './accountBlockedGate';
import { removeMessageFromHeapById } from '../roomStore/roomHeapSlice';
import { hasEchoLanded } from '../helpers/scheduleAckCatchup';
import {
  armSendFailureWatchdog,
  isMessageMarkedFailed,
  isSendRetryInFlight,
} from '../helpers/sendFailureWatchdog';
import {
  SERVICE,
  VITE_APP_XMPP_BASEDOMAIN,
  VITE_APP_XMPP_CONFERENCE,
} from '../config';
import { formatError } from '../utils/formatError';
import { toRoomJid, isLikelyMucJid } from '../helpers/isLikelyMucJid';
import { getDataFromXml } from '../helpers/getDataFromXml';
import { createMessageFromXml } from '../helpers/createMessageFromXml';
import { parseModerationMarker } from '../helpers/moderation';
import { transformCallLogMessage } from '../helpers/callLogMessage';
import { applyMamReactions } from '../helpers/mamReactions';
import {
  setRoomMessages,
  replaceRoomMessages,
  setReactions,
  updateRoom,
  applyRoomsPreloadBatch,
} from '../roomStore/roomsSlice';
import { ethoraLogger } from '../helpers/ethoraLogger';
import {
  getMessageTimestamp,
  getRoomLastActivityScore,
} from '../helpers/roomActivityScore';
import { getBooleanFromString } from '../helpers/getBooleanFromString';
import { getNumberFromString } from '../helpers/getNumberFromString';

type HistoryPriority = 0 | 1 | 2;
type HistorySource = 'active' | 'send_ack' | 'background' | 'default';
type SendLane = 'high' | 'normal';

interface SendQueueEntry {
  id?: string;
  roomJid?: string;
  lane: SendLane;
  createdAt: number;
  attempts: number;
  state: 'queued' | 'sending' | 'sent_echoed' | 'failed';
  task: () => Promise<boolean>;
}

interface MamRequestState {
  id: string;
  chatJID: string;
  // The cursor this page was requested before: undefined = the LATEST page.
  before?: number;
  messages: Element[];
  startedAt: number;
  timeout: NodeJS.Timeout;
  resolve: (messages: IMessage[] | undefined) => void;
  // Set when the request timed out client-side but the server may still be
  // streaming the page: the entry is kept as a tombstone so late <result>
  // stanzas are consumed (and dropped) by routeMamStanza instead of hitting
  // the generic per-message handler one by one.
  abandoned?: boolean;
  // A windowed query (around a jump target): its page is returned to the
  // caller only. It must not write messageStats / historyComplete (those
  // describe the live contiguous history) nor merge into the room's messages.
  detached?: boolean;
  onFin?: (fin: HistoryWindowFin) => void;
}

/** What the server's <fin> said about one windowed MAM page. */
export interface HistoryWindowFin {
  complete: boolean;
  first: number | null;
  last: number | null;
}

/** One page of a windowed history query, returned instead of stored. */
export interface HistoryWindowPage extends HistoryWindowFin {
  ok: boolean;
  /** Ascending by time (oldest first), whichever direction was paged. */
  messages: IMessage[];
}

interface HistoryQueueTask {
  id: string;
  chatJID: string;
  max: number;
  before?: number;
  source: HistorySource;
  priority: HistoryPriority;
  epoch: number;
  queuedAt: number;
  resolve: (messages: IMessage[] | undefined) => void;
}

interface PrivateStoreCache {
  fetchedAt: number;
  data: Record<string, string | number> | null;
}

interface HistoryInFlightEntry {
  max: number;
  promise: Promise<IMessage[] | undefined>;
  source?: HistorySource;
}

export type XmppCredentialsProvider = () => Promise<{
  username: string;
  password: string;
}>;

const warnMamRowSkipped = (error: unknown): void => {
  ethoraLogger.log('[MAM] skipped a row that could not be parsed', error);
};

export class XmppClient implements XmppClientInterface {
  client!: Client;
  devServer: string | undefined;
  host: string;
  // xmppSettings.host as the host app configured it ('' when it did not).
  private configuredHost: string;
  // xmppSettings.conference likewise. `conference` below is derived from the
  // host only when the app did not name one: an install can run its MUC
  // service under a name that is not `conference.<xmpp domain>`.
  private configuredConference: string;
  service: string;
  conference: string;
  username: string;
  status: string = 'offline';
  resource: string;

  password = '';
  reconnectAttempts = 0;
  maxReconnectAttempts = 5;
  reconnectDelay = 2000;

  private reconnecting: boolean = false;
  private connectingSince = 0;
  private static readonly CONNECTING_STUCK_MS = 20000;
  private reconnectPromise: Promise<void> | null = null;
  presencesReady: boolean = false;
  // True once the first wave of the background join sweep (the active room
  // plus the most recently active rooms) has settled. Consumers that only
  // need "joining works" (the offline heap drain) gate on this instead of
  // the whole sweep, which for hundreds of rooms runs for a long time.
  priorityPresencesReady: boolean = false;
  // Bumped on every disconnect: a sweep started on an older connection stops
  // joining and must not mark anything ready or joined.
  private sweepEpoch = 0;
  // Bounded retry of rooms a sweep left unjoined (failed, or skipped while
  // backing off): at most SWEEP_RETRY_DELAYS_MS.length rounds per connection.
  private sweepRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private sweepRetryRunning = false;
  private static readonly SWEEP_RETRY_DELAYS_MS = [2000, 5000, 10000];
  private joinConcurrency = 5;
  // sendAllPresencesAndMarkReady() is called independently from three
  // unrelated places (the online-event handler in this class, loadRooms() in
  // useChatWrapperInit.ts, and xmppProvider.tsx's initBeforeLoad path) with
  // no coordination between them. Observed live: 2-3 full presence sweeps
  // for the same ~10 rooms firing back-to-back, each its own concurrency
  // worker-pool competing for the same WS connection, turning a ~1.6s sweep
  // into an 8-11s one and dragging the whole catchup phase down with it
  // (13-14.5s total instead of the ~6.5s a single clean sweep gets). This
  // in-flight promise makes every caller share the same underlying sweep.
  private sendAllPresencesInFlight: Promise<void> | null = null;

  private connectionSteps: Array<{ ts: number; step: string }> = [];

  private messageQueue: Record<SendLane, SendQueueEntry[]> = {
    high: [],
    normal: [],
  };
  private highLaneBurstLimit = 5;
  private highLaneStreak = 0;
  private pendingSendById: Map<
    string,
    { state: 'queued' | 'sending' | 'sent_echoed' | 'failed'; roomJid?: string }
  > = new Map();
  private inFlightIds: Set<string> = new Set();
  private processingQueue: boolean = false;
  private currentlyProcessingQueueId: string | null = null;
  // Resolves the in-flight send to `false` when called, used on disconnect
  // so a stuck send (e.g. laptop sleep killed the WS) doesn't pin processQueue
  // forever. The queue then unshifts the entry and resumes after reconnect.
  private currentSendCancel: (() => void) | null = null;
  private isRecoveringRoomPresence: boolean = false;
  private recoveryRoomJid: string | null = null;
  private joinedRooms: Set<string> = new Set();
  private roomPresenceInFlight: Map<string, Promise<boolean>> = new Map();
  private historyPreloadInFlight: Map<string, HistoryInFlightEntry> = new Map();
  private mamRequestRegistry: Map<string, MamRequestState> = new Map();
  private historyQueue: HistoryQueueTask[] = [];
  private historyQueueInFlight = 0;
  private historyQueueInFlightHigh = 0;
  private historyQueueWorkerScheduled = false;
  private historyQueueWorkerTimer: ReturnType<typeof setTimeout> | null = null;
  private roomHistoryEpoch: Map<string, number> = new Map();
  // Coalesces XEP-0184 delivery receipts per room (live and MAM replay
  // alike): one stanza per window instead of one per message, and no
  // repeat for an id already acked, so re-fetching a history page never
  // re-sends a <received>. See deliveryReceiptBatcher.ts.
  private readonly deliveryBatcher = new DeliveryReceiptBatcher({
    send: (roomJid, messageId) =>
      this.sendReceivedReceiptStanza(messageId, roomJid),
  });
  private criticalSendUntil = 0;
  private activeRoomBoostUntil = 0;
  private sendStartedAtById: Map<string, number> = new Map();
  // When the current connection came online, and when each message id was
  // last put on the wire by the send queue. drainHeap() only resends what has
  // not gone out on this connection: anything the queue sent since 'online'
  // is in flight and owned by the ack catch-up / failure watchdog.
  private sessionOnlineAt = 0;
  private lastSentAtById: Map<string, number> = new Map();
  private pendingSendIdsByRoom: Map<string, Set<string>> = new Map();
  private maxInFlightHistory = 1;
  // <history maxstanzas=N/> sent with every MUC join presence (0 = none).
  private joinHistoryStanzas = 0;
  private softPauseAfterSendMs = 0;
  private activeRoomBoostTtlMs = 2000;
  private activeSendBoostMs = 2000;
  private alwaysPrioritizeActiveRoom = true;
  private backgroundWhileCriticalSend = false;
  private disableLastRead = false;
  private presenceFailureBackoffMs = 10000;
  private startupPrivateStoreTimeoutMs = 2000;
  private startupPrivateStoreTtlMs = 60000;
  private roomPresenceBlockedUntil: Map<string, number> = new Map();
  private activeHistoryInFlight: Map<string, Promise<IMessage[] | undefined>> =
    new Map();
  private chatsPrivateStoreCache: PrivateStoreCache = {
    fetchedAt: 0,
    data: null,
  };
  private chatsPrivateStoreInFlight: Promise<Record<
    string,
    string | number
  > | null> | null = null;
  private activeRoomJid: string | null = null;
  private sendIsActiveById: Map<string, boolean> = new Map();
  private sendClickToEchoByScope: Record<'active' | 'nonactive', number[]> = {
    active: [],
    nonactive: [],
  };
  private sendSlaWarningThresholdMs = 1500;
  private backgroundSuppressedStartedAt: number | null = null;

  checkOnline() {
    return this.client && this.client.status === 'online';
  }

  pingInterval: any = null;
  pingTimeout: any = null;
  lastPingId: string | null = null;
  pingIntervalMs = 60000;
  pongTimeoutMs = 1000;
  pingOnSendEnabled: boolean = false;

  idleThresholdMs = 60000;
  lastActivityTs: number = Date.now();
  pingInFlight: boolean = false;

  private idlePingTimeout: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private offlineReconnectAttempts: number = 0;
  private maxOfflineReconnectAttempts: number = 10;
  private reconnectBaseDelayMs: number = 1000;
  private pausedDueToOfflineCap: boolean = false;
  private authFailureDetected: boolean = false;
  private intentionalLogout: boolean = false;

  /**
   * Ported from the RN client (bug #17). The XMPP password now expires
   * after an hour, so a SASL `not-authorized` is no longer a dead end -
   * it is the normal, expected end of a credential's life.
   *
   * Note the shape of the failure, confirmed with the backend: an
   * ALREADY-ESTABLISHED connection is NOT dropped when its password
   * expires - authentication happens once, at SASL bind. So a tab that
   * simply stays open keeps working indefinitely, and the expiry only
   * bites on the next (re)connect: a network blip, a laptop waking from
   * sleep, a server restart. That makes it rare, intermittent and easy
   * to misdiagnose - and before this hook it was permanent, because the
   * client latched `authFailureDetected` and refused to reconnect for
   * the rest of the page's life. Only a reload brought the chat back.
   */
  private credentialsProvider: XmppCredentialsProvider | null = null;
  private credentialsRefreshInFlight: Promise<void> | null = null;
  /**
   * Bounded so a genuinely dead session (revoked account, wrong host)
   * can't spin refresh -> reconnect -> auth-fail forever. Reset on every
   * successful 'online'.
   */
  private authRecoveryAttempts: number = 0;
  private maxAuthRecoveryAttempts: number = 3;
  /**
   * True for the whole span of a bounded, self-healing credential
   * refresh - from the moment `recoverFromAuthFailure` commits to trying
   * again through to it either reconnecting online or giving up. While
   * this is true, `status` cycles through 'auth_failed' -> 'offline' ->
   * 'connecting' purely as a side effect of the refresh-and-reconnect
   * dance, not because anything is actually wrong with the network - see
   * `isRecoveringAuth` and its use in useChatWrapperInit's
   * `isStatusConnectionLost`.
   */
  private authRecoveryActive: boolean = false;

  /**
   * Whether a bounded, provider-backed credential recovery is currently
   * in flight (see `authRecoveryActive` above). Consumers use this to
   * avoid painting a "Connection lost" banner for a recoverable, expected
   * token refresh - only a status change that happens OUTSIDE this window
   * (a real socket/network drop, or a recovery that has already given up)
   * should read as a genuine connection loss.
   */
  get isRecoveringAuth(): boolean {
    return this.authRecoveryActive;
  }

  /**
   * Bug C, part 2: a client that has never once reached 'online' is
   * mid-FIRST-connect, not "lost" - the WS handshake + SASL bind for a
   * brand new session routinely spends a second or two sitting in
   * 'connecting'/'offline' before its first 'online', and
   * isStatusConnectionLost used to paint that identically to a real
   * dropped connection, flashing "Connection lost. Retrying..." on every
   * cold start (measured live: ~2s, samples 4-13 of a 200ms poll) even
   * though nothing had ever been connected in the first place.
   *
   * Set once, on the first 'online' event, and deliberately never reset -
   * a later real drop (offline/error) or auth-triggered reconnect must
   * still read as connection-lost once this session has actually been
   * online before. `authFailureDetected`/`authRecoveryAttempts` reset on
   * every reconnect; this one is a one-way latch for the life of the
   * client instance.
   */
  private everOnline: boolean = false;

  get hasEverBeenOnline(): boolean {
    return this.everOnline;
  }

  /**
   * Inject (or replace) the callback used to fetch fresh XMPP
   * credentials after a SASL `not-authorized`. The provider refreshes
   * whatever upstream credential is needed (the REST session, which now
   * re-issues the hourly XMPP password) and returns username+password.
   */
  setCredentialsProvider(provider: XmppCredentialsProvider | null) {
    this.credentialsProvider = provider;
  }

  updateCredentials(username: string, password: string) {
    this.username = username;
    this.password = password;
  }

  /**
   * Single-flight wrapper around the provider. Several reconnect paths
   * (error handler, watchdog, visibility) can fire at once; they share
   * one request and update the credentials exactly once.
   */
  private refreshCredentialsOnce(): Promise<void> {
    if (this.credentialsRefreshInFlight) return this.credentialsRefreshInFlight;
    if (!this.credentialsProvider) return Promise.resolve();
    const provider = this.credentialsProvider;

    this.credentialsRefreshInFlight = (async () => {
      try {
        const fresh = await provider();
        if (fresh?.username && fresh?.password) {
          // Apply whatever comes back and retry. We deliberately do NOT
          // compare against the current password to decide whether the
          // session is recoverable: an unchanged password is the normal
          // case for a transient blip, and treating it as expiry bricked
          // recoverable sessions in the RN client.
          this.updateCredentials(fresh.username, fresh.password);
        }
      } finally {
        this.credentialsRefreshInFlight = null;
      }
    })();

    return this.credentialsRefreshInFlight;
  }

  /**
   * A SASL failure used to be terminal here. With an hourly XMPP
   * password it is routine, so try to re-mint credentials and come back
   * instead of latching the connection off for the rest of the page's
   * life. Returns true when a retry was started.
   */
  private async recoverFromAuthFailure(reason: string): Promise<boolean> {
    if (!this.credentialsProvider) return false;
    if (this.intentionalLogout) return false;
    // A suspended or archived account fails SASL on purpose. The block is
    // only ever learned from the API (the credential refresh below is the
    // one call that surfaces it), never inferred from `not-authorized`.
    if (isAccountBlocked()) {
      this.logStep(`auth-recovery:account-blocked:${reason}`);
      return false;
    }
    if (this.authRecoveryAttempts >= this.maxAuthRecoveryAttempts) {
      this.logStep(`auth-recovery:exhausted:${reason}`);
      return false;
    }

    // From here on we are actually going to try - the status this attempt
    // produces (offline -> connecting -> online/error) is a side effect of
    // an expected credential refresh, not a real outage. Set the latch
    // before any `await` so a poller reading `status` in the same tick
    // never observes 'auth_failed' without also seeing recovery in flight.
    this.authRecoveryActive = true;
    this.authRecoveryAttempts += 1;
    this.logStep(`auth-recovery:start:${reason}:${this.authRecoveryAttempts}`);

    try {
      await this.refreshCredentialsOnce();
    } catch (error) {
      console.warn(`[XMPP] credential refresh failed: ${formatError(error)}`);
      this.authRecoveryActive = false;
      return false;
    }

    if (isAccountBlocked()) {
      // The refresh was refused with USER_SUSPENDED / USER_ARCHIVED: keep
      // the auth latch set and stop here.
      this.authRecoveryActive = false;
      this.logStep(`auth-recovery:account-blocked:${reason}`);
      return false;
    }

    // Clear the latch ONLY once we hold new credentials, otherwise
    // reconnect() would bail at its own auth guard.
    this.authFailureDetected = false;
    this.status = 'offline';

    try {
      await this.reconnect();
      return true;
    } catch (error) {
      console.warn(
        `[XMPP] reconnect after credential refresh failed: ${formatError(error)}`
      );
      return false;
    } finally {
      this.authRecoveryActive = false;
    }
  }

  private isTerminalAuthFailure(error: unknown): boolean {
    const candidate = error as any;
    const message = [
      candidate?.message,
      candidate?.condition,
      candidate?.name,
      candidate?.toString?.(),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (
      message.includes('not-authorized') ||
      message.includes('not authorized') ||
      message.includes('authentication') ||
      message.includes('invalid credentials') ||
      message.includes('forbidden') ||
      message.includes('sasl')
    ) {
      return true;
    }

    const stanza = candidate?.stanza || candidate?.element;
    try {
      if (!stanza?.getChild) return false;
      return Boolean(
        stanza.getChild('not-authorized') ||
          stanza.getChild('forbidden') ||
          stanza.getChild('policy-violation') ||
          stanza.getChild('authentication-failed')
      );
    } catch {
      return false;
    }
  }

  constructor(
    username: string,
    password: string,
    xmppSettings?: xmppSettingsInterface
  ) {
    this.devServer = xmppSettings?.devServer || SERVICE;
    this.configuredHost = (xmppSettings?.host || '').trim();
    this.configuredConference = (xmppSettings?.conference || '').trim();
    this.host = xmppSettings?.host || VITE_APP_XMPP_BASEDOMAIN;
    this.service = xmppSettings?.conference || VITE_APP_XMPP_CONFERENCE;

    this.conference = this.configuredConference || `conference.${this.host}`;
    this.username = username;
    this.password = password;
    this.pingOnSendEnabled = xmppSettings?.xmppPingOnSendEnabled === true;
    // Was 2, tighter than historyPreloadScheduler's own concurrency=3, the
    // two gates disagreeing meant the scheduler could never actually run 3
    // rooms in parallel, it always serialized down to 2. A background
    // preload burst of N rooms round-trips to the server sequentially in
    // batches of `min(scheduler concurrency, maxInFlightHistory)`, so raising
    // this to 4 lets the scheduler's own concurrency setting actually apply,
    // and leaves headroom for an active-room fast-path request landing in
    // the same window.
    this.maxInFlightHistory = Math.max(
      1,
      Number(xmppSettings?.historyQoS?.maxInFlightHistory || 4)
    );
    this.softPauseAfterSendMs = Math.max(
      0,
      Number(xmppSettings?.historyQoS?.softPauseAfterSendMs || 0)
    );
    this.activeRoomBoostTtlMs = Math.max(
      0,
      Number(xmppSettings?.historyQoS?.activeRoomBoostTtlMs || 2000)
    );
    this.activeSendBoostMs = Math.max(
      0,
      Number(xmppSettings?.historyQoS?.activeSendBoostMs || 2000)
    );
    this.alwaysPrioritizeActiveRoom =
      xmppSettings?.historyQoS?.alwaysPrioritizeActiveRoom !== false;
    this.backgroundWhileCriticalSend =
      xmppSettings?.historyQoS?.backgroundWhileCriticalSend === true;
    this.disableLastRead = xmppSettings?.disableLastRead === true;
    this.joinConcurrency = Math.max(
      1,
      Math.floor(Number(xmppSettings?.historyQoS?.joinConcurrency) || 5)
    );
    this.presenceFailureBackoffMs = Math.max(
      0,
      Number(xmppSettings?.historyQoS?.presenceFailureBackoffMs || 10000)
    );
    this.startupPrivateStoreTimeoutMs = Math.max(
      200,
      Number(xmppSettings?.historyQoS?.startupPrivateStoreTimeoutMs || 2000)
    );
    this.startupPrivateStoreTtlMs = Math.max(
      0,
      Number(xmppSettings?.historyQoS?.startupPrivateStoreTtlMs || 60000)
    );
    this.joinHistoryStanzas = Math.max(
      0,
      Math.floor(Number(xmppSettings?.historyQoS?.joinHistoryStanzas) || 0)
    );
    this.initializeClient();
  }

  async initializeClient() {
    try {
      this.intentionalLogout = false;
      this.logStep('initializeClient:start');

      if (this.client) {
        this.logStep('initializeClient:disconnect-previous');
        await this.disconnect();
      }
      const url = this.devServer || SERVICE;

      // The XMPP domain is the configured host when the app set one, else the
      // host of the WebSocket URL (ws:// or wss://). The two differ when the
      // WebSocket endpoint is not served on the XMPP domain itself (a proxy
      // on another name, or one origin that serves the API, web app and
      // /ws by path): the stream must still be opened `to` the XMPP domain,
      // or the server answers host-unknown.
      this.host = buildXmppClientIdentityHost({
        host: this.configuredHost,
        devServer: url,
      });
      // The configured conference domain wins, same as `this.service` (which
      // the room JIDs are built from). Overwriting it with
      // `conference.<host>` here left the two disagreeing whenever an
      // install's MUC service is not named that way, and `conference` is
      // what rooms created from an API refresh are built with.
      this.conference = this.configuredConference || `conference.${this.host}`;
      ethoraLogger.log('+-+-+-+-+-+-+-+-+ ', { username: this.username });
      this.devServer = url;

      this.client = xmpp.client({
        service: url,
        ...(this.host ? { domain: this.host } : {}),
        username: this.username,
        password: this.password,
      });

      if (this.client.setMaxListeners) {
        this.client.setMaxListeners(50);
      }

      try {
        (this.client as any)?.reconnect?.stop?.();
      } catch (error) {
        ethoraLogger.log('[XMPP] failed to stop @xmpp/reconnect plugin', error);
      }

      this.attachEventListeners();
      const startedClient = this.client;
      this.client.start().catch((error) => {
        console.error('Error starting client:', error);
        // Not every connect failure also emits 'error'; without this the
        // client would sit dead. scheduleReconnect dedups against the
        // 'error' handler and keeps the attempts cap.
        // Wait out an in-flight reconnect (it still owns `reconnecting`).
        void Promise.resolve(this.reconnectPromise).then(() => {
          if (this.client !== startedClient || this.intentionalLogout) return;
          if (this.status !== 'auth_failed') this.status = 'error';
          this.scheduleReconnect('start-failed');
        });
      });
      this.logStep('initializeClient:started');
    } catch (error) {
      console.error('Error initializing client:', error);
      // Factory threw: no client exists, so no event will ever retry. Deferred
      // because scheduleReconnect bails while reconnect() is still in flight.
      if (!this.intentionalLogout) {
        this.status = 'error';
        setTimeout(() => this.scheduleReconnect('init-failed'), 0);
      }
    }
  }

  async disconnect(options?: { suppressReconnect?: boolean }) {
    if (!this.client) return;
    try {
      if (options?.suppressReconnect) {
        this.intentionalLogout = true;
      }
      if (this.pingInterval) clearInterval(this.pingInterval);
      if (this.pingTimeout) clearTimeout(this.pingTimeout);
      if (this.idlePingTimeout) clearTimeout(this.idlePingTimeout as any);
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      try {
        if (typeof window !== 'undefined') {
          window.removeEventListener('online', this.onBrowserOnline);
          window.removeEventListener('offline', this.onBrowserOffline);
          document.removeEventListener('visibilitychange', this.onVisible);
        }
      } catch {
        // Ignore browser listener cleanup failures during disconnect.
      }
      if (this.client.removeAllListeners) {
        this.client.removeAllListeners();
        ['stanza', 'online', 'disconnect', 'error', 'connecting'].forEach(
          (event) => this.client.removeAllListeners(event)
        );
      }

      try {
        // @ts-ignore: underlying transport/socket is not typed in xmpp.js
        this.client?.transport?.socket?.close?.();
      } catch (e) {
        ethoraLogger.log('err', e);
      }

      await new Promise<void>((resolve) => {
        let resolved = false;
        const cleanup = () => {
          if (!resolved) {
            resolved = true;
            resolve();
          }
        };
        this.client.once && this.client.once('disconnect', cleanup);
        this.client.once && this.client.once('offline', cleanup);
        setTimeout(cleanup, 2000);
      });

      // On a half-open socket stop() can wait forever for the close
      // handshake, which would leave `reconnecting` latched and block
      // every later reconnect. The socket was already closed above.
      await Promise.race([
        this.client.stop().catch(() => {}),
        new Promise<void>((resolve) => setTimeout(resolve, 3000)),
      ]);
      this.client = null;
      this.sweepEpoch += 1;
      this.clearSweepRetry();
      this.joinedRooms.clear();
      this.deliveryBatcher.clear();
      this.roomPresenceInFlight.clear();
      this.historyPreloadInFlight.clear();
      this.activeHistoryInFlight.clear();
      this.roomPresenceBlockedUntil.clear();
      this.clearMamRegistry();
      this.clearHistoryQueue();
      // The socket may be dead without a 'disconnect' event ever firing (ping
      // timeout), so clear the in-flight send state that handler would clear.
      this.sendAllPresencesInFlight = null;
      this.sendIsActiveById.clear();
      try {
        this.currentSendCancel?.();
      } catch {
        // ignore
      }
      this.currentSendCancel = null;
      this.processingQueue = false;
      this.currentlyProcessingQueueId = null;
      this.pingInFlight = false;
      this.lastPingId = null;
      ethoraLogger.log('Client disconnected');
    } catch (error) {
      console.error('Error disconnecting client:', error);
    }
  }

  markIntentionalLogout = () => {
    this.intentionalLogout = true;
    this.status = 'offline';

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.idlePingTimeout) {
      clearTimeout(this.idlePingTimeout);
      this.idlePingTimeout = null;
    }
    if (this.pingTimeout) {
      clearTimeout(this.pingTimeout);
      this.pingTimeout = null;
    }
  };

  attachEventListeners() {
    this.client.on('disconnect', () => {
      ethoraLogger.log('Disconnected from server.');
      this.status = this.authFailureDetected ? 'auth_failed' : 'offline';
      this.presencesReady = false;
      this.priorityPresencesReady = false;
      this.sweepEpoch += 1;
      this.clearSweepRetry();
      this.sendAllPresencesInFlight = null;
      this.joinedRooms.clear();
      this.deliveryBatcher.clear();
      this.roomPresenceInFlight.clear();
      this.historyPreloadInFlight.clear();
      this.activeHistoryInFlight.clear();
      this.roomPresenceBlockedUntil.clear();
      this.clearMamRegistry();
      this.clearHistoryQueue();
      // Don't clear pendingSendById, the messageQueue entries survive disconnect
      // and we need their metadata so reconnect can resume them. Just unstick
      // any in-flight send so processQueue can exit and retry on reconnect.
      this.sendIsActiveById.clear();
      try {
        this.currentSendCancel?.();
      } catch {
        // ignore
      }
      this.currentSendCancel = null;
      this.processingQueue = false;
      this.currentlyProcessingQueueId = null;
      this.isRecoveringRoomPresence = false;
      this.recoveryRoomJid = null;
      this.logStep('event:disconnect');
      if (this.pingInterval) clearInterval(this.pingInterval);
      if (this.pingTimeout) clearTimeout(this.pingTimeout);
      this.pingInFlight = false;
      this.lastPingId = null;
      if (this.authFailureDetected) {
        // Same reasoning as the error handler: an expired hourly
        // password lands here too, and the recovery attempt is bounded.
        void this.recoverFromAuthFailure('event:disconnect').then(
          (recovered) => {
            if (!recovered) {
              this.logStep('event:disconnect:auth-failed-no-reconnect');
            }
          }
        );
        return;
      }
      if (this.intentionalLogout) {
        this.logStep('event:disconnect:intentional-no-reconnect');
        return;
      }
      this.scheduleReconnect('event:disconnect');
    });

    this.client.on('online', async (jid) => {
      try {
        this.resource = jid.resource || 'default';
        ethoraLogger.log('Client is online.', new Date());
        this.status = 'online';
        this.sessionOnlineAt = Date.now();
        this.everOnline = true;
        // Publishes this device's OMEMO keys. No-op unless the host app
        // enabled e2ee; never blocks the rest of the online handler.
        onOnline(this.client);
        this.authFailureDetected = false;
        this.authRecoveryAttempts = 0;
        this.reconnectAttempts = 0;
        this.offlineReconnectAttempts = 0;
        this.pausedDueToOfflineCap = false;
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        try {
          const sendPresenceStart = Date.now();
          ethoraLogger.log('[XMPP] online: sendPresence:start');
          this.client.send(xml('presence'));
          ethoraLogger.log('[XMPP] online: sendPresence:done');
          ethoraLogger.log(
            `[InitTiming] online:send_presence ${Date.now() - sendPresenceStart}ms`
          );
        } catch (error) {
          console.error(
            '[XMPP] online: sendPresence:error',
            formatError(error)
          );
        }

        const allPresenceStart = Date.now();
        ethoraLogger.log('[XMPP] online: sendAllPresences:start');
        this.sendAllPresencesAndMarkReady()
          .then(() => {
            ethoraLogger.log('[XMPP] online: sendAllPresences:done');
            ethoraLogger.log(
              `[InitTiming] online:all_room_presences ${Date.now() - allPresenceStart}ms`
            );
          })
          .catch((error) => {
            console.error(
              '[XMPP] online: sendAllPresences:error',
              formatError(error)
            );
          });

        this.logStep('event:online');

        try {
          ethoraLogger.log('[XMPP] online: processQueue:start');
          await this.processQueue();
          ethoraLogger.log('[XMPP] online: processQueue:done');
        } catch (error) {
          console.error(
            '[XMPP] online: processQueue:error',
            formatError(error)
          );
        }

        try {
          ethoraLogger.log('[XMPP] online: drainHeap:start');
          await this.drainHeap();
          ethoraLogger.log('[XMPP] online: drainHeap:done');
        } catch (error) {
          console.error('[XMPP] online: drainHeap:error', formatError(error));
        }

        this.scheduleHistoryQueue();
      } catch (error) {
        console.error('XMPP client online handler error:', formatError(error));
      }
    });

    this.client.on('connecting', () => {
      ethoraLogger.log('Client is connecting...');
      this.status = 'connecting';
      this.connectingSince = Date.now();
      this.logStep('event:connecting');
    });

    this.client.on('error', (error) => {
      if (this.intentionalLogout) {
        this.logStep('event:error:intentional-ignore');
        return;
      }
      const terminalAuthFailure = this.isTerminalAuthFailure(error);
      console.error('XMPP client error:', error);
      this.status = terminalAuthFailure ? 'auth_failed' : 'error';
      if (terminalAuthFailure) {
        this.authFailureDetected = true;
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
      }
      this.logStep('event:error');
      if (terminalAuthFailure) {
        // The XMPP password expires hourly, so this is usually just
        // "your credential aged out", not "your account is gone". Try to
        // re-mint and come back; the latch above stays set if that
        // fails, preserving the old give-up behaviour.
        void this.recoverFromAuthFailure('event:error').then((recovered) => {
          if (!recovered) {
            this.logStep('event:error:auth-failed-no-reconnect');
          }
        });
        return;
      }
      this.scheduleReconnect('event:error');
    });

    this.client.on('stanza', (stanza) => {
      this.lastActivityTs = Date.now();
      // Run before the MAM router so archive messages and protocol messages
      // reach the host callback too; it is guarded to never interrupt XMPP.
      notifyXmppEvent(stanza as Element);
      try {
        if (this.lastPingId && isPong(stanza, this.lastPingId)) {
          this.handlePong();
        }
      } catch {
        // Ignore malformed pong checks and continue stanza handling.
      }
      const handledByMamRouter = this.routeMamStanza(stanza as Element);
      if (handledByMamRouter) {
        return;
      }
      handleStanza.bind(this, stanza, this)();
    });

    this.startAdaptivePing();

    try {
      if (typeof window !== 'undefined') {
        window.addEventListener('online', this.onBrowserOnline);
        window.addEventListener('offline', this.onBrowserOffline);
        document.addEventListener('visibilitychange', this.onVisible);
      }
    } catch {
      // Ignore browser event binding failures in non-browser runtimes.
    }
  }

  private scheduleAdaptivePing() {
    if (this.idlePingTimeout) clearTimeout(this.idlePingTimeout);

    const idleTime = this.idleThresholdMs;

    this.idlePingTimeout = setTimeout(() => {
      if (this.status !== 'online' || this.pingInFlight) return;

      // Every stanza refreshes lastActivityTs; if the connection saw traffic
      // recently there is nothing to probe, re-arm instead of spending a
      // ping/pong round trip on a provably alive connection.
      if (Date.now() - this.lastActivityTs < this.idleThresholdMs) {
        this.scheduleAdaptivePing();
        return;
      }

      this.sendLivenessPing();
    }, idleTime);
  }

  private sendLivenessPing() {
    const pongWait = Math.max(this.pongTimeoutMs, 4000);
    this.pingInFlight = true;
    const pingClient = this.client;
    const pingId = sendPing(pingClient, this.host);
    this.lastPingId = pingId;

    let pongReceived = false;

    const pongListener = (stanza: any) => {
      if (isPong(stanza, pingId)) {
        pongReceived = true;
        if (this.pingTimeout) clearTimeout(this.pingTimeout);
        pingClient.removeListener('stanza', pongListener);
        this.lastPingId = null;
        this.pingInFlight = false;
        this.markActivity();
      }
    };

    pingClient.on('stanza', pongListener);

    this.pingTimeout = setTimeout(() => {
      // A ping from a replaced client must never condemn the new one.
      if (this.client !== pingClient) return;
      if (!pongReceived) {
        pingClient.removeListener('stanza', pongListener);
        this.lastPingId = null;
        this.pingInFlight = false;
        console.warn('Ping timeout, scheduling reconnect...');
        this.handlePingTimeout();
      }
    }, pongWait);
  }

  private startAdaptivePing() {
    if (this.idlePingTimeout) {
      clearTimeout(this.idlePingTimeout);
    }

    this.idlePingTimeout = setTimeout(() => {
      if (this.status === 'online') {
        // Same idle guard as scheduleAdaptivePing: skip the very first ping
        // when the post-connect burst (presence sweep, history preload) is
        // already proving the connection alive.
        if (Date.now() - this.lastActivityTs < this.idleThresholdMs) {
          this.scheduleAdaptivePing();
          return;
        }
        this.pingInFlight = true;
        const firstPingClient = this.client;
        const pingId = sendPing(this.client, this.host);
        this.lastPingId = pingId;

        // Match scheduleAdaptivePing's floor: pongTimeoutMs alone (1000ms) is
        // too tight for THIS, the very first ping after connect, it fires
        // while the connection is busiest (presence sweep + history preload
        // racing for the same WS), so any round-trip over 1s would read as a
        // dead connection and force a reconnect that wipes joinedRooms and
        // restarts the whole presence sweep from zero. (The actual cause of
        // the mid-load slowdowns observed live turned out to be a duplicate
        // presence sweep, see sendAllPresencesAndMarkReady's in-flight guard
        //, not this timeout; keeping the floor here regardless, since 1s is
        // still an unreasonably tight window for the busiest ping.)
        const pongWait = Math.max(this.pongTimeoutMs, 4000);
        this.pingTimeout = setTimeout(() => {
          if (this.client !== firstPingClient) return;
          this.pingInFlight = false;
          this.handlePingTimeout();
        }, pongWait);

        const pongListener = (stanza: any) => {
          if (isPong(stanza, pingId)) {
            if (this.pingTimeout) clearTimeout(this.pingTimeout);
            this.lastPingId = null;
            this.pingInFlight = false;
            this.client.removeListener('stanza', pongListener);
            this.markActivity();
          }
        };
        this.client.on('stanza', pongListener);
      }
    }, this.idleThresholdMs);
  }

  private markActivity() {
    this.lastActivityTs = Date.now();
    this.scheduleAdaptivePing();
  }

  async sendAllPresencesAndMarkReady() {
    if (this.sendAllPresencesInFlight) {
      return this.sendAllPresencesInFlight;
    }
    // A prior sweep already confirmed presence for the current room set,
    // one of the three independent callers just arrived late. `reconnect()`
    // explicitly resets presencesReady to false before the next online
    // cycle, so this never suppresses a sweep that's actually needed again.
    // ...unless rooms appeared since (a /chats/my that returned after the
    // sweep ran on the persisted set): then sweep just those.
    if (this.presencesReady && !this.hasUnjoinedRooms()) {
      return;
    }
    const run: Promise<void> = this.runAllPresencesSweep().finally(() => {
      if (this.sendAllPresencesInFlight === run) {
        this.sendAllPresencesInFlight = null;
      }
    });
    this.sendAllPresencesInFlight = run;
    return run;
  }

  // Store rooms this connection has not joined and is not backing off from.
  private hasUnjoinedRooms(): boolean {
    const rooms = store.getState().rooms.rooms;
    const now = Date.now();
    return Object.keys(rooms || {}).some(
      (jid) =>
        isLikelyMucJid(jid) &&
        !this.joinedRooms.has(jid) &&
        now >= (this.roomPresenceBlockedUntil.get(jid) || 0)
    );
  }

  private async runAllPresencesSweep() {
    const epoch = this.sweepEpoch;
    this.presencesReady = false;
    const start = Date.now();
    let summary: AllRoomPresenceSummary = {
      total: 0,
      success: 0,
      failed: 0,
      failedRooms: [] as string[],
      sweptRooms: [] as string[],
      failures: [],
    };
    try {
      summary = await this.allRoomPresencesStanza(epoch);
    } catch (error) {
      console.warn(
        `[XMPP] allRoomPresences fallback reason=${formatError(error)}`
      );
    }
    // The connection dropped mid-sweep: a newer connection owns the state.
    if (epoch !== this.sweepEpoch) return;
    if (summary.total > 0) {
      // Only rooms the sweep actually sent a presence for count as joined.
      // Reading the store here instead would also mark rooms that were
      // discovered DURING the sweep (onGetChatRooms skips presence while a
      // sweep runs), and ensureRoomPresence would then short-circuit for
      // them forever: MAM queried unjoined, empty pages, blank rooms.
      summary.sweptRooms.forEach((jid) => {
        if (!summary.failedRooms.includes(jid)) {
          this.joinedRooms.add(jid);
        }
      });
    }
    ethoraLogger.log(
      `[InitTiming] xmpp:allRoomPresences ${Date.now() - start}ms`
    );
    ethoraLogger.log(
      `[XMPP] allRoomPresences summary total=${summary.total} success=${summary.success} failed=${summary.failed}`
    );
    if (summary.failed > 0 && summary.failures?.length) {
      const topFailures = summary.failures.slice(0, 3);
      const text = topFailures
        .map((item) => `${item.roomJid}:${item.reason}`)
        .join(' | ');
      console.warn(`[XMPP] allRoomPresences failures_top3=${text}`);
    }
    this.priorityPresencesReady = true;
    this.presencesReady = true;
    this.scheduleSweepRetry(epoch, 0);
  }

  private clearSweepRetry() {
    if (this.sweepRetryTimer) clearTimeout(this.sweepRetryTimer);
    this.sweepRetryTimer = null;
    this.sweepRetryRunning = false;
  }

  // Rooms the connection has not joined that a retry can still help: not
  // joined, not a long-lived (hard) block. Returns the soonest moment a retry
  // is worthwhile (0 = now) or null when nothing is left.
  private nextSweepRetryAt(): number | null {
    const rooms = store.getState().rooms?.rooms;
    const now = Date.now();
    let soonest: number | null = null;
    Object.keys(rooms || {}).forEach((jid) => {
      if (!isLikelyMucJid(jid) || this.joinedRooms.has(jid)) return;
      const until = this.roomPresenceBlockedUntil.get(jid) || 0;
      // Hard failures (1h) and invalid JIDs (24h) are not worth a retry.
      if (until - now > Math.max(this.presenceFailureBackoffMs, 1000) * 2)
        return;
      const at = Math.max(until, now);
      if (soonest === null || at < soonest) soonest = at;
    });
    return soonest;
  }

  private scheduleSweepRetry(epoch: number, round: number) {
    if (epoch !== this.sweepEpoch) return;
    const delays = XmppClient.SWEEP_RETRY_DELAYS_MS;
    if (round >= delays.length) return;
    const at = this.nextSweepRetryAt();
    if (at === null) return;
    if (this.sweepRetryTimer) clearTimeout(this.sweepRetryTimer);
    const delay = Math.max(delays[round], at - Date.now() + 100);
    this.sweepRetryTimer = setTimeout(() => {
      this.sweepRetryTimer = null;
      void this.runSweepRetry(epoch, round);
    }, delay);
  }

  private async runSweepRetry(epoch: number, round: number) {
    if (epoch !== this.sweepEpoch || !this.client) return;
    // A fresh full sweep owns the pool right now: try again after it.
    if (this.sweepRetryRunning || this.sendAllPresencesInFlight) {
      this.scheduleSweepRetry(epoch, round);
      return;
    }
    if (this.nextSweepRetryAt() === null) return;
    this.sweepRetryRunning = true;
    try {
      const summary = await this.allRoomPresencesStanza(epoch);
      if (epoch !== this.sweepEpoch) return;
      const failed = new Set(summary.failedRooms);
      summary.sweptRooms.forEach((jid) => {
        if (!failed.has(jid)) this.joinedRooms.add(jid);
      });
      ethoraLogger.log(
        `[XMPP] sweep_retry round=${round + 1} total=${summary.total} failed=${summary.failed}`
      );
    } catch (error) {
      console.warn(`[XMPP] sweep_retry:error ${formatError(error)}`);
    } finally {
      this.sweepRetryRunning = false;
    }
    this.scheduleSweepRetry(epoch, round + 1);
  }

  async reconnect() {
    this.presencesReady = false;
    this.priorityPresencesReady = false;

    if (this.reconnecting) {
      return this.reconnectPromise;
    }
    if (this.authFailureDetected || this.status === 'auth_failed') {
      this.logStep('reconnect:skip-auth-failed');
      return Promise.resolve();
    }
    if (isAccountBlocked()) {
      this.logStep('reconnect:skip-account-blocked');
      return Promise.resolve();
    }
    if (this.intentionalLogout) {
      this.logStep('reconnect:skip-intentional-logout');
      return Promise.resolve();
    }
    if (!this.isBrowserOnline()) {
      this.logStep('reconnect:skipped-offline');
      return Promise.resolve();
    }
    if (this.pausedDueToOfflineCap) {
      this.logStep('reconnect:paused-due-to-cap');
      return Promise.resolve();
    }
    this.reconnecting = true;
    this.reconnectPromise = (async () => {
      try {
        this.logStep('reconnect:start');
        await this.disconnect();
        // A logout that landed while the old socket was closing wins.
        if (this.intentionalLogout) {
          this.logStep('reconnect:aborted-intentional-logout');
          return;
        }
        await this.initializeClient();
      } finally {
        this.reconnecting = false;
        this.reconnectPromise = null;
        this.logStep('reconnect:end');
      }
    })();
    return this.reconnectPromise;
  }

  async allRoomPresencesStanza(
    epoch: number = this.sweepEpoch
  ): Promise<AllRoomPresenceSummary> {
    const start = Date.now();
    try {
      const summary = await allRoomPresences(
        this.client,
        (roomJid) =>
          this.ensureRoomPresence(roomJid, {
            settleDelay: 0,
            timeoutMs: 5000,
            waitForJoin: true,
            source: 'background',
          }),
        {
          concurrency: this.joinConcurrency,
          isJoined: (jid) => this.joinedRooms.has(jid),
          getActiveRoomJid: () => store.getState().rooms.activeRoomJID,
          rank: (jid) =>
            getRoomLastActivityScore(store.getState().rooms.rooms?.[jid]),
          isCancelled: () => epoch !== this.sweepEpoch,
          onPriorityDone: () => {
            if (epoch === this.sweepEpoch) this.priorityPresencesReady = true;
          },
        }
      );
      ethoraLogger.log(
        `[InitTiming] xmpp:allRoomPresencesStanza ${Date.now() - start}ms`
      );
      return summary;
    } catch (error) {
      console.warn(`[XMPP] allRoomPresencesStanza:error ${formatError(error)}`);
      return {
        total: 0,
        success: 0,
        failed: 0,
        failedRooms: [],
        sweptRooms: [],
        failures: [],
      };
    }
  }

  async ensureConnected(timeout: number = 10000): Promise<void> {
    if (this.status === 'online') {
      return;
    }

    if (this.status === 'auth_failed') {
      throw new Error('XMPP authentication failed');
    }

    if (this.status === 'offline' || this.status === 'error') {
      this.logStep(`ensureConnected:trigger-reconnect:${this.status}`);
      this.scheduleReconnect('ensure-connected');
      throw new Error('Not connected');
    }

    if (this.status === 'connecting') {
      await new Promise<void>((resolve, reject) => {
        const timeoutId = setTimeout(() => {
          reject(
            new Error('Connection timeout while waiting for XMPP connection')
          );
        }, timeout);

        const checkStatus = () => {
          if (this.status === 'online') {
            clearTimeout(timeoutId);
            resolve();
          } else if (
            this.status === 'error' ||
            this.status === 'offline' ||
            this.status === 'auth_failed'
          ) {
            clearTimeout(timeoutId);
            reject(new Error('Connection error while waiting'));
          } else {
            setTimeout(checkStatus, 500);
          }
        };

        checkStatus();
      });
    }
  }

  async close() {
    if (this.client) {
      this.status = 'offline';
      try {
        await this.client.stop();
        this.client = null;
        ethoraLogger.log('Client connection closed.');
      } catch (error) {
        console.error('Error closing the client:', error);
      }
    }
  }

  async wrapWithConnectionCheck<T>(operation: () => Promise<T>): Promise<T> {
    try {
      await this.ensureConnected();
      return await operation();
    } catch (error) {
      if (error) {
        ethoraLogger.error('Operation failed due to connection issues:', error);
      }
      throw error;
    }
  }

  private clearMamRegistry() {
    this.mamRequestRegistry.forEach((entry) => {
      clearTimeout(entry.timeout);
      entry.resolve(undefined);
    });
    this.mamRequestRegistry.clear();
  }

  // An in-flight history task or request older than this is aborted.
  private static readonly HISTORY_WATCHDOG_MS = 15000;
  // Bumped when the queue is reset, so a task of the previous connection that
  // finishes late does not decrement the new connection's counters.
  private historyQueueGeneration = 0;

  // Gives up on a MAM request nobody will answer: resolves it undefined and
  // keeps the registry tombstone so a late page is dropped quietly.
  private abandonMamRequest(requestId: string) {
    const entry = this.mamRequestRegistry.get(requestId);
    if (!entry) return;
    clearTimeout(entry.timeout);
    this.mamRequestRegistry.delete(requestId);
    entry.resolve(undefined);
  }

  private clearHistoryQueue() {
    this.historyQueueGeneration += 1;
    this.historyQueue.forEach((task) => task.resolve(undefined));
    this.historyQueue = [];
    this.historyQueueInFlight = 0;
    this.historyQueueInFlightHigh = 0;
    this.historyQueueWorkerScheduled = false;
    if (this.historyQueueWorkerTimer) {
      clearTimeout(this.historyQueueWorkerTimer);
      this.historyQueueWorkerTimer = null;
    }
  }

  private getSendLane(roomJid?: string): SendLane {
    if (roomJid && this.activeRoomJid && roomJid === this.activeRoomJid) {
      return 'high';
    }
    return 'normal';
  }

  setActiveRoomJid(roomJID: string | null): void {
    const nextRoomJid = roomJID || null;
    const previousRoomJid = this.activeRoomJid;

    if (previousRoomJid === nextRoomJid) {
      if (nextRoomJid) {
        this.promoteRoomHistory(nextRoomJid);
      }
      return;
    }

    if (previousRoomJid) {
      const prevEpoch = this.getRoomEpoch(previousRoomJid);
      this.roomHistoryEpoch.set(previousRoomJid, prevEpoch + 1);

      const staleTasks = this.historyQueue.filter(
        (task) => task.chatJID === previousRoomJid
      );
      if (staleTasks.length > 0) {
        const currentMessages =
          store.getState().rooms.rooms?.[previousRoomJid]?.messages || [];
        staleTasks.forEach((task) => task.resolve(currentMessages));
        this.historyQueue = this.historyQueue.filter(
          (task) => task.chatJID !== previousRoomJid
        );
      }
    }

    this.activeRoomJid = nextRoomJid;

    if (!nextRoomJid) {
      this.scheduleHistoryQueue();
      return;
    }

    this.promoteRoomHistory(nextRoomJid);
    this.prioritizeRoomPresence(nextRoomJid).catch(() => {});
    this.getHistoryStanza(nextRoomJid, 30, undefined, undefined, {
      source: 'active',
      coalesceRoom: true,
      skipIfPreloaded: true,
    }).catch(() => {});
    this.scheduleHistoryQueue();
  }

  private getTotalSendQueueLength(): number {
    return this.messageQueue.high.length + this.messageQueue.normal.length;
  }

  private hasPendingActiveRoomPresenceRequest(): boolean {
    if (!this.activeRoomJid) return false;
    return this.roomPresenceInFlight.has(this.activeRoomJid);
  }

  private hasPendingActiveRoomHistoryRequest(): boolean {
    const activeRoomJid = this.activeRoomJid;
    if (!activeRoomJid) return false;

    const hasQueuedHighPriority = this.historyQueue.some(
      (task) => task.chatJID === activeRoomJid && task.priority <= 1
    );
    if (hasQueuedHighPriority) return true;

    const hasMamInFlight = Array.from(this.mamRequestRegistry.values()).some(
      (entry) =>
        !entry.abandoned &&
        String(entry.chatJID || '').split('/')[0] === activeRoomJid
    );
    if (hasMamInFlight) return true;

    // A key of a BACKGROUND request does not count: it is the preload's own
    // fetch for this room, which waits in the very queue this gate holds
    // shut. Counting it deadlocked the room (background suppressed because a
    // request is pending, the request pending because background is
    // suppressed) and left an opened room empty forever.
    const activeHistoryPrefix = `${activeRoomJid}:`;
    return Array.from(this.activeHistoryInFlight.keys()).some(
      (key) =>
        key.startsWith(activeHistoryPrefix) && !key.endsWith(':background')
    );
  }

  isActiveRoomGateOpen(): boolean {
    if (!this.alwaysPrioritizeActiveRoom) return true;
    if (!this.activeRoomJid) return true;
    return !(
      this.hasPendingActiveRoomPresenceRequest() ||
      this.hasPendingActiveRoomHistoryRequest()
    );
  }

  private hasPendingSendsForActiveRoom(): boolean {
    if (!this.activeRoomJid) return false;
    const activePending = this.pendingSendIdsByRoom.get(this.activeRoomJid);
    return Boolean(activePending && activePending.size > 0);
  }

  private shouldSuppressBackgroundHistory(): boolean {
    if (this.alwaysPrioritizeActiveRoom && !this.isActiveRoomGateOpen()) {
      return true;
    }
    if (this.backgroundWhileCriticalSend) {
      return false;
    }
    const now = Date.now();
    return now < this.criticalSendUntil || this.hasPendingSendsForActiveRoom();
  }

  private updateBackgroundSuppressionMetrics(
    hasBlockedBackground: boolean
  ): void {
    if (hasBlockedBackground) {
      if (this.backgroundSuppressedStartedAt === null) {
        this.backgroundSuppressedStartedAt = Date.now();
      }
      return;
    }
    if (this.backgroundSuppressedStartedAt !== null) {
      const duration = Date.now() - this.backgroundSuppressedStartedAt;
      ethoraLogger.log(`[XMPP] background_suppression_ms duration=${duration}`);
      this.backgroundSuppressedStartedAt = null;
    }
  }

  private pickNextSendEntry(): SendQueueEntry | undefined {
    const highQueue = this.messageQueue.high;
    const normalQueue = this.messageQueue.normal;

    if (highQueue.length > 0) {
      if (
        normalQueue.length > 0 &&
        this.highLaneStreak >= this.highLaneBurstLimit
      ) {
        this.highLaneStreak = 0;
        return normalQueue.shift();
      }
      this.highLaneStreak += 1;
      return highQueue.shift();
    }

    this.highLaneStreak = 0;
    return normalQueue.shift();
  }

  private recordSendClickToEchoMetric(
    isActiveSend: boolean,
    elapsedMs: number
  ): void {
    const scope: 'active' | 'nonactive' = isActiveSend ? 'active' : 'nonactive';
    const bucket = this.sendClickToEchoByScope[scope];
    bucket.push(elapsedMs);
    if (bucket.length > 200) {
      bucket.shift();
    }

    const sorted = [...bucket].sort((a, b) => a - b);
    const p50 = sorted[Math.floor((sorted.length - 1) * 0.5)] || elapsedMs;
    const p95 = sorted[Math.floor((sorted.length - 1) * 0.95)] || elapsedMs;
    ethoraLogger.log(
      `[XMPP] send_click_to_echo_stats scope=${scope} n=${sorted.length} p50=${p50} p95=${p95}`
    );

    if (scope === 'active' && p95 > this.sendSlaWarningThresholdMs) {
      console.warn(
        `[XMPP] active_send_sla_warning p95=${p95} threshold=${this.sendSlaWarningThresholdMs}`
      );
    }
  }

  private getRoomEpoch(roomJID: string): number {
    return this.roomHistoryEpoch.get(roomJID) || 0;
  }

  private getHistoryPriority(source: HistorySource): HistoryPriority {
    if (source === 'active') return 0;
    if (source === 'send_ack') return 1;
    if (source === 'background') return 2;
    return 1;
  }

  private nextHistoryTaskId() {
    return `get-history:${Date.now().toString()}:${Math.random().toString(16).slice(2, 8)}`;
  }

  private getHistoryInFlightKey(chatJID: string, before?: number): string {
    const fixedChatJid =
      toRoomJid(chatJID, this.service || VITE_APP_XMPP_CONFERENCE) || chatJID;
    return `${fixedChatJid}:${String(before || '')}`;
  }

  private scheduleHistoryQueue(delayMs = 0) {
    if (this.historyQueueWorkerScheduled) {
      if (delayMs <= 0 && this.historyQueueWorkerTimer) {
        clearTimeout(this.historyQueueWorkerTimer);
        this.historyQueueWorkerTimer = null;
        this.historyQueueWorkerScheduled = false;
      } else {
        return;
      }
    }

    this.historyQueueWorkerScheduled = true;
    this.historyQueueWorkerTimer = setTimeout(
      () => {
        this.historyQueueWorkerTimer = null;
        this.historyQueueWorkerScheduled = false;
        this.processHistoryQueue().catch(() => {});
      },
      Math.max(0, delayMs)
    );
  }

  private pickNextHistoryTask(): HistoryQueueTask | null {
    if (this.historyQueue.length === 0) return null;
    const now = Date.now();
    const suppressBackground = this.shouldSuppressBackgroundHistory();
    const backgroundPausedUntil = Math.max(
      this.criticalSendUntil,
      this.activeRoomBoostUntil
    );
    const hasBlockedBackgroundTasks =
      this.historyQueue.some((task) => task.priority === 2) &&
      (suppressBackground || now < backgroundPausedUntil);
    this.updateBackgroundSuppressionMetrics(hasBlockedBackgroundTasks);
    if (hasBlockedBackgroundTasks) {
      const resumeAt = Math.max(
        backgroundPausedUntil,
        suppressBackground ? now + 120 : now
      );
      this.scheduleHistoryQueue(Math.max(80, resumeAt - now));
    }
    const runnable = this.historyQueue
      .filter(
        (task) =>
          !(
            task.priority === 2 &&
            (now < backgroundPausedUntil || suppressBackground)
          )
      )
      .sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        if (a.priority === 2 && b.priority === 2) {
          const scoreA = getRoomLastActivityScore(
            store.getState().rooms.rooms?.[a.chatJID]
          );
          const scoreB = getRoomLastActivityScore(
            store.getState().rooms.rooms?.[b.chatJID]
          );
          if (scoreA !== scoreB) return scoreB - scoreA;
        }
        return a.queuedAt - b.queuedAt;
      });

    if (runnable.length === 0) return null;
    const task = runnable[0];
    this.historyQueue = this.historyQueue.filter((q) => q.id !== task.id);
    return task;
  }

  private async processHistoryQueue(): Promise<void> {
    if (this.status !== 'online') return;
    if (this.historyQueue.length === 0) {
      this.updateBackgroundSuppressionMetrics(false);
    }

    while (true) {
      const hasHighPending = this.historyQueue.some(
        (task) => task.priority <= 1
      );
      const canRunRegular = this.historyQueueInFlight < this.maxInFlightHistory;
      const canRunHighBypass =
        hasHighPending && this.historyQueueInFlightHigh < 1;
      if (!canRunRegular && !canRunHighBypass) break;

      const task = this.pickNextHistoryTask();
      if (!task) break;
      if (!canRunRegular && task.priority === 2) break;

      this.historyQueueInFlight += 1;
      if (task.priority <= 1) {
        this.historyQueueInFlightHigh += 1;
      }
      const queueWaitMs = Date.now() - task.queuedAt;
      ethoraLogger.log(
        `[XMPP] queue_wait_ms_by_priority priority=${task.priority} room=${task.chatJID} wait=${queueWaitMs}`
      );
      ethoraLogger.log(
        `[XMPP] history_inflight_count count=${this.historyQueueInFlight}`
      );

      // Every task settles and frees its slot exactly once, whichever comes
      // first: it finishing, or the watchdog (a hung parse/join must not hold
      // the only history slot, and with it every room, forever).
      const epochAtStart = this.historyQueueGeneration;
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        clearTimeout(watchdog);
        // clearHistoryQueue() zeroed the counters for a newer connection.
        if (epochAtStart === this.historyQueueGeneration) {
          this.historyQueueInFlight = Math.max(
            0,
            this.historyQueueInFlight - 1
          );
          if (task.priority <= 1) {
            this.historyQueueInFlightHigh = Math.max(
              0,
              this.historyQueueInFlightHigh - 1
            );
          }
        }
        ethoraLogger.log(
          `[XMPP] history_inflight_count count=${this.historyQueueInFlight}`
        );
        this.scheduleHistoryQueue();
      };
      const watchdog = setTimeout(() => {
        if (released) return;
        console.warn(
          `[XMPP] history_task_watchdog room=${task.chatJID} source=${task.source} ms=${XmppClient.HISTORY_WATCHDOG_MS}`
        );
        this.abandonMamRequest(task.id);
        task.resolve(undefined);
        release();
      }, XmppClient.HISTORY_WATCHDOG_MS);

      this.executeHistoryTask(task)
        .catch(() => {})
        .finally(release);
    }
  }

  private async executeHistoryTask(task: HistoryQueueTask): Promise<void> {
    try {
      if (this.status !== 'online') {
        task.resolve(undefined);
        return;
      }

      if (task.priority <= 1) {
        const isActiveRoomTask = task.priority === 0;
        await this.ensureRoomPresence(task.chatJID, {
          settleDelay: 0,
          // Took main's tighter timeouts + waitForJoin: false (matches main's
          // useRoomInitialization refactor that uses prioritizeRoomPresence
          // separately instead of waiting in-call). tf-dev's 5000ms+wait was
          // tuned for the migrated-rooms case (commit 62b0b6d) - if Roman's
          // refactor regresses migrated-room joins, these are the knobs to revert.
          timeoutMs: isActiveRoomTask ? 1200 : 1200,
          waitForJoin: false,
          source: isActiveRoomTask ? 'active_room' : 'send',
        }).catch(() => {});
      } else {
        // Background preload used to skip presence entirely and query MAM
        // for rooms it had never joined - the server then answers with an
        // empty page, so the room sat in the sidebar with no preview until
        // the user opened it by hand (which does join first). ensureRoomPresence
        // returns immediately for already-joined rooms, so this only costs
        // anything the first time. Waiting for the join here is what makes
        // the following MAM query actually return the archive.
        await this.ensureRoomPresence(task.chatJID, {
          settleDelay: 0,
          timeoutMs: 2000,
          waitForJoin: true,
          source: 'background',
        }).catch(() => {});
      }

      const messages = await this.requestMamHistory(
        task.chatJID,
        task.max,
        task.before,
        task.id,
        task.priority === 0 ? 2800 : 10000
      );
      // Resolve the senders now so names are there before a bubble mounts.
      requestSendersOf(messages);

      const currentEpoch = this.getRoomEpoch(task.chatJID);
      if (task.source === 'background' && task.epoch !== currentEpoch) {
        const currentMessages =
          store.getState().rooms.rooms?.[task.chatJID]?.messages || [];
        // The epoch moves when the room is promoted (the user opened it)
        // while this background fetch was already on the wire. Dropping the
        // page then left the freshly opened room with NOTHING: the active
        // request had been coalesced onto this very in-flight promise (see
        // getHistoryStanza), so it received the empty list too and never
        // asked again - a room that stayed at 0 messages until reopened.
        // The page is current archive data, so keep it when the room is the
        // active one or has nothing yet; only a stale result for a room
        // that already shows messages is dropped.
        const roomNow = store.getState().rooms.rooms?.[task.chatJID];
        const roomIsEmpty = !(roomNow?.messages?.length || 0);
        if (
          messages &&
          messages.length > 0 &&
          (this.activeRoomJid === task.chatJID || roomIsEmpty)
        ) {
          this.storeHistoryPage(task, messages);
          task.resolve(messages);
          return;
        }
        task.resolve(currentMessages);
        return;
      }

      if (messages && messages.length > 0) {
        this.storeHistoryPage(task, messages);
      }

      task.resolve(messages);
    } catch {
      task.resolve(undefined);
    }
  }

  /**
   * Writes one archive page into the store. A LATEST page (no `before`)
   * that is full and starts after everything the room has cached means more
   * than a page arrived while this client was away: merging it would leave a
   * silent hole between the cache and the page, so the cache is replaced
   * (the same "cache reset" the startup catch-up does when its anchor is
   * missing). Anything overlapping the cache is merged as before.
   */
  private storeHistoryPage(
    task: Pick<HistoryQueueTask, 'chatJID' | 'before' | 'max'>,
    messages: IMessage[]
  ): void {
    const cached = store.getState().rooms.rooms?.[task.chatJID]?.messages;
    if (!task.before && cached?.length && messages.length >= task.max) {
      let cachedNewest = 0;
      for (let i = cached.length - 1; i >= 0; i -= 1) {
        const message = cached[i];
        if (!message || message.id === 'delimiter-new' || message.pending) {
          continue;
        }
        // Client-only call-log fallbacks never exist on the server.
        if (String(message.id || '').startsWith('calllog-')) continue;
        const ts = getMessageTimestamp(message);
        if (ts > 0) {
          cachedNewest = ts;
          break;
        }
      }
      const pageOldest = messages.reduce((min, message) => {
        const ts = getMessageTimestamp(message);
        return ts > 0 ? Math.min(min, ts) : min;
      }, Number.MAX_SAFE_INTEGER);
      if (cachedNewest > 0 && pageOldest > cachedNewest) {
        store.dispatch(
          replaceRoomMessages({ roomJID: task.chatJID, messages })
        );
        // The cache was dropped for this page: the cursor of the dropped
        // range no longer borders what is shown. Archive ids are the message
        // ids (microseconds); anything else cannot serve as a cursor.
        const pageOldestId = messages.reduce((min, message) => {
          const id = Number(message?.id);
          return Number.isFinite(id) && id > 1e14 ? Math.min(min, id) : min;
        }, Number.MAX_SAFE_INTEGER);
        const knownStats =
          store.getState().rooms.rooms?.[task.chatJID]?.messageStats;
        if (pageOldestId !== Number.MAX_SAFE_INTEGER && knownStats) {
          store.dispatch(
            updateRoom({
              jid: task.chatJID,
              updates: {
                messageStats: {
                  ...knownStats,
                  firstMessageTimestamp: pageOldestId,
                },
              },
            })
          );
        }
        return;
      }
    }
    store.dispatch(setRoomMessages({ roomJID: task.chatJID, messages }));
    this.clearPreloadError(task.chatJID);
  }

  // A page arrived for a room an earlier preload marked 'error' (opening the
  // room fetches regardless of that state): the failure is stale, so the room
  // goes back to the retryable 'partial'.
  private clearPreloadError(chatJID: string): void {
    if (
      store.getState().rooms.rooms?.[chatJID]?.historyPreloadState !== 'error'
    )
      return;
    store.dispatch(
      applyRoomsPreloadBatch({
        rooms: [{ jid: chatJID, historyPreloadState: 'partial' }],
      })
    );
  }

  private async parseMamMessages(messages: Element[]): Promise<IMessage[]> {
    const parsed: IMessage[] = [];
    // Reaction stanzas carry <reactions> but no body. They must update their
    // target message's reactions, not be rendered as standalone messages, so
    // they are set aside and applied after the page's messages are built.
    const reactionStanzas: Element[] = [];

    for (const msg of messages) {
      // One row the parser cannot handle must not cost the whole page. This
      // used to be a single try/catch around the entire archive page (in the
      // caller), so one malformed stanza threw away up to a hundred good
      // messages, the request resolved as a failure, and the history behind
      // that page looked empty. Found when a jump to a June message paged back
      // to a page that the server answered fine and that displayed nothing.
      try {
        // Archive pages never reach handleStanza - routeMamStanza collects them
        // straight off the wire - so the decryption seam has to be here too, or
        // history in an encrypted room renders as the sender's fallback body.
        if (isE2eeEnabled()) {
          const outcome = await decryptStanzaInPlace(
            msg as Element,
            accountDomain(this.client)
          );
          if (outcome === 'drop') continue;
        }
        if (msg?.getChild('reactions')) {
          reactionStanzas.push(msg);
          continue;
        }
        const text = msg.getChild('body')?.getText();
        // A message moderation hid has its body blanked in the archive but
        // keeps its place in the transcript ("hidden by moderators"). A live
        // moderation notice that got archived is not a message: skip it, the
        // archived copy of its target already carries the result.
        if (!text && !parseModerationMarker(msg as Element)) continue;

        const { data, id, body, ...rest } = await getDataFromXml(msg as any);
        if (!data) continue;
        const rawMessage = await createMessageFromXml({
          data,
          id,
          body,
          ...rest,
        });
        // Turn server `call-state` archives into a friendly call-log entry
        // ("Outgoing call · 12 sec" / "Missed call"). Without this the raw
        // message keeps body "call-state" and is dropped by stripCallSignals in
        // setRoomMessages, so call history silently disappears on reload.
        const message = transformCallLogMessage(
          rawMessage,
          store.getState().chatSettingStore.user?.xmppUsername || ''
        );
        parsed.push(message);
      } catch (error) {
        warnMamRowSkipped(error);
      }
    }

    // Reactions only ever reached the store via the live handler; the MAM fetch
    // path bypasses onReactionHistory (routeMamStanza consumes the stanza), so
    // without this they vanished on refresh. applyMamReactions merges onto the
    // in-page target; reactions whose target lives in an earlier page or arrived
    // live are dispatched to the store.
    const { deferred } = applyMamReactions(parsed, reactionStanzas);
    for (const reaction of deferred) {
      // A store/middleware failure on one reaction must not fail the whole
      // archive page (it would resolve as a timeout and mark the room
      // 'error').
      try {
        store.dispatch({
          ...setReactions(reaction),
          meta: { fromHistory: true },
        });
      } catch (error) {
        warnMamRowSkipped(error);
      }
    }

    return parsed;
  }

  private routeMamStanza(stanza: Element): boolean {
    if (stanza?.is?.('message')) {
      const result = stanza.getChild('result');
      const queryId = result?.attrs?.queryid;
      if (!queryId) return false;

      const request = this.mamRequestRegistry.get(queryId);
      if (!request) return false;

      // Late result for a timed-out request: keep collecting; the <fin>
      // branch merges the page into the store since nobody awaits it.
      const messageEl = result?.getChild('forwarded')?.getChild('message');
      if (messageEl) {
        request.messages.push(messageEl as Element);
      }
      return true;
    }

    if (stanza?.is?.('iq')) {
      const requestId = stanza?.attrs?.id;
      if (!requestId) return false;
      const request = this.mamRequestRegistry.get(requestId);
      if (!request) return false;

      if (stanza.attrs.type === 'result') {
        const roomJid = String(
          stanza?.attrs?.from || request.chatJID || ''
        ).split('/')[0];
        const fin = stanza.getChild('fin');
        if (roomJid && fin) {
          const historyComplete = getBooleanFromString(fin?.attrs?.complete);
          const set = fin.getChild('set');
          const first = set?.getChildText('first');
          const last = set?.getChildText('last');
          const firstMessageTimestamp = getNumberFromString(first);
          const lastMessageTimestamp = getNumberFromString(last);

          if (request.detached) {
            request.onFin?.({
              complete: historyComplete,
              first: first ? firstMessageTimestamp : null,
              last: last ? lastMessageTimestamp : null,
            });
          } else {
            // A LATEST-page answer that arrives after the reader (or the
            // opening fill) already paged further back must not pull the
            // paging cursor forward again: the list would ask for the page it
            // already holds, see the same request, and stop, leaving a room
            // of receipts showing one message.
            const knownRoom = store.getState().rooms.rooms?.[roomJid];
            const knownCursor = knownRoom?.messageStats?.firstMessageTimestamp;
            const keepOlderCursor =
              request.before === undefined &&
              (knownRoom?.messages?.length || 0) > 0 &&
              typeof knownCursor === 'number' &&
              knownCursor > 0 &&
              knownCursor < firstMessageTimestamp;
            store.dispatch(
              updateRoom({
                jid: roomJid,
                updates: {
                  historyComplete,
                  ...(set
                    ? {
                        messageStats: {
                          firstMessageTimestamp: keepOlderCursor
                            ? (knownCursor as number)
                            : firstMessageTimestamp,
                          lastMessageTimestamp,
                        },
                      }
                    : {}),
                },
              })
            );
          }
        }

        clearTimeout(request.timeout);
        this.mamRequestRegistry.delete(requestId);
        this.parseMamMessages(request.messages)
          .then((messages) => {
            if (request.abandoned) {
              if (request.detached) return;
              // The caller already gave up (resolved undefined on timeout),
              // but the archive page is real: merge it so a slow server
              // still fills the room instead of the data being dropped.
              if (messages.length && request.chatJID) {
                store.dispatch(
                  setRoomMessages({ roomJID: request.chatJID, messages })
                );
              }
              return;
            }
            request.resolve(messages);
          })
          .catch(() => {
            request.resolve(undefined);
          });
        return true;
      }

      if (stanza.attrs.type === 'error') {
        clearTimeout(request.timeout);
        this.mamRequestRegistry.delete(requestId);
        request.resolve(undefined);
        return true;
      }
    }

    return false;
  }

  private requestMamHistory(
    chatJID: string,
    max: number,
    before: number | undefined,
    requestId: string,
    timeoutMs = 10000,
    windowQuery?: {
      after?: number;
      /**
       * MAM time filter (ISO strings). With one and no before/after cursor the
       * server answers with the FIRST page of the filtered range, oldest
       * first, which is how a row with no archive id is located by its time.
       */
      start?: string;
      end?: string;
      onFin: (fin: HistoryWindowFin) => void;
    }
  ): Promise<IMessage[] | undefined> {
    if (!chatJID) return Promise.resolve(undefined);
    // Drop the request instead of manufacturing a JID out of a non-room value.
    // Slice keys (`usersSet`, `activeRoomJID`, ...) used to reach here and were
    // turned into `usersSet@conference.host`, producing a stream of
    // "Conference room does not exist" errors against rooms that never existed.
    const fixedChatJid = toRoomJid(
      chatJID,
      this.service || VITE_APP_XMPP_CONFERENCE
    );
    if (!fixedChatJid) return Promise.resolve(undefined);

    return new Promise<IMessage[] | undefined>((resolve) => {
      const timeout = setTimeout(() => {
        const entry = this.mamRequestRegistry.get(requestId);
        if (entry) {
          // Keep a short-lived tombstone (see MamRequestState.abandoned) so
          // the server's late page is still routed here and dropped quietly.
          entry.abandoned = true;
          setTimeout(() => {
            const current = this.mamRequestRegistry.get(requestId);
            if (current?.abandoned) {
              this.mamRequestRegistry.delete(requestId);
            }
          }, 15_000);
        }
        resolve(undefined);
      }, timeoutMs);

      this.mamRequestRegistry.set(requestId, {
        id: requestId,
        chatJID: fixedChatJid,
        before,
        messages: [],
        startedAt: Date.now(),
        timeout,
        resolve,
        ...(windowQuery ? { detached: true, onFin: windowQuery.onFin } : {}),
      });

      const message = xml(
        'iq',
        {
          type: 'set',
          to: fixedChatJid,
          id: requestId,
        },
        xml(
          'query',
          { xmlns: 'urn:xmpp:mam:2', queryid: requestId },
          windowQuery?.start || windowQuery?.end
            ? xml(
                'x',
                { xmlns: 'jabber:x:data', type: 'submit' },
                xml(
                  'field',
                  { var: 'FORM_TYPE', type: 'hidden' },
                  xml('value', {}, 'urn:xmpp:mam:2')
                ),
                windowQuery.start
                  ? xml(
                      'field',
                      { var: 'start' },
                      xml('value', {}, windowQuery.start)
                    )
                  : null,
                windowQuery.end
                  ? xml(
                      'field',
                      { var: 'end' },
                      xml('value', {}, windowQuery.end)
                    )
                  : null
              )
            : null,
          xml(
            'set',
            { xmlns: 'http://jabber.org/protocol/rsm' },
            xml('max', {}, max.toString()),
            windowQuery?.after !== undefined
              ? xml('after', {}, String(windowQuery.after))
              : before
                ? xml('before', {}, before.toString())
                : windowQuery?.start || windowQuery?.end
                  ? null
                  : xml('before')
          )
        )
      );

      this.client.send(message).catch(() => {
        clearTimeout(timeout);
        this.mamRequestRegistry.delete(requestId);
        resolve(undefined);
      });
    });
  }

  promoteRoomHistory(roomJID: string): void {
    if (!roomJID) return;
    const currentEpoch = this.getRoomEpoch(roomJID);
    this.roomHistoryEpoch.set(roomJID, currentEpoch + 1);
    this.activeRoomBoostUntil = Date.now() + this.activeRoomBoostTtlMs;
    this.historyQueue = this.historyQueue.map((task) =>
      task.chatJID === roomJID
        ? {
            ...task,
            priority: 0,
            source: task.source === 'background' ? 'active' : task.source,
          }
        : task
    );
    this.scheduleHistoryQueue();
  }

  onCriticalSend(roomJID: string, messageId?: string): void {
    this.criticalSendUntil = Date.now() + this.softPauseAfterSendMs;
    this.activeRoomBoostUntil = Date.now() + this.activeSendBoostMs;
    this.promoteRoomHistory(roomJID);
    if (messageId) {
      this.sendStartedAtById.set(messageId, Date.now());
      this.sendIsActiveById.set(
        messageId,
        Boolean(this.activeRoomJid && roomJID === this.activeRoomJid)
      );
      const pending =
        this.pendingSendIdsByRoom.get(roomJID) || new Set<string>();
      pending.add(messageId);
      this.pendingSendIdsByRoom.set(roomJID, pending);
    }
    this.scheduleHistoryQueue();
  }

  acknowledgeSentMessage(roomJID: string, messageId?: string): void {
    if (!roomJID || !messageId) return;
    const startedAt = this.sendStartedAtById.get(messageId);
    if (startedAt) {
      const elapsed = Date.now() - startedAt;
      ethoraLogger.log(
        `[XMPP] send_click_to_echo_ms id=${messageId} room=${roomJID} ms=${elapsed}`
      );
      const isActiveSend = this.sendIsActiveById.get(messageId) === true;
      this.recordSendClickToEchoMetric(isActiveSend, elapsed);
      this.sendStartedAtById.delete(messageId);
      this.sendIsActiveById.delete(messageId);
    }
    this.sendIsActiveById.delete(messageId);
    this.lastSentAtById.delete(messageId);

    const pending = this.pendingSendIdsByRoom.get(roomJID);
    if (!pending) return;
    pending.delete(messageId);
    if (pending.size === 0) {
      this.pendingSendIdsByRoom.delete(roomJID);
      if (this.pendingSendIdsByRoom.size === 0) {
        this.criticalSendUntil = Date.now();
        this.scheduleHistoryQueue();
      }
    } else {
      this.pendingSendIdsByRoom.set(roomJID, pending);
    }
  }

  enqueueHistoryTask(params: {
    chatJID: string;
    max: number;
    before?: number;
    id?: string;
    source?: HistorySource;
  }): Promise<IMessage[] | undefined> {
    // The room the user has open is never "background": a preload fetch for
    // it (the scheduler's page, or its follow-up pages) enqueued after the
    // room was promoted would otherwise sit at background priority behind
    // the active-room gate.
    const source: HistorySource =
      (params.source || 'default') === 'background' &&
      this.activeRoomJid &&
      params.chatJID === this.activeRoomJid
        ? 'active'
        : params.source || 'default';
    const taskId = params.id || this.nextHistoryTaskId();
    const priority = this.getHistoryPriority(source);
    const epoch = this.getRoomEpoch(params.chatJID);

    return new Promise<IMessage[] | undefined>((resolve) => {
      if (source === 'background') {
        const stale = this.historyQueue.filter(
          (task) =>
            task.source === 'background' && task.chatJID === params.chatJID
        );
        if (stale.length) {
          const currentMessages =
            store.getState().rooms.rooms?.[params.chatJID]?.messages || [];
          stale.forEach((task) => task.resolve(currentMessages));
          this.historyQueue = this.historyQueue.filter(
            (task) =>
              !(task.source === 'background' && task.chatJID === params.chatJID)
          );
        }
      }

      this.historyQueue.push({
        id: taskId,
        chatJID: params.chatJID,
        max: params.max,
        before: params.before,
        source,
        priority,
        epoch,
        queuedAt: Date.now(),
        resolve,
      });
      if (source === 'background') {
        const orderPreview = this.historyQueue
          .filter((task) => task.source === 'background')
          .map((task) => ({
            jid: task.chatJID,
            activityScore: getRoomLastActivityScore(
              store.getState().rooms.rooms?.[task.chatJID]
            ),
          }))
          .sort((a, b) => b.activityScore - a.activityScore);
        ethoraLogger.log('[XMPP] history_queue_order', orderPreview);
      }
      this.scheduleHistoryQueue();
    });
  }

  private enqueue(
    task: () => Promise<boolean>,
    id?: string,
    roomJid?: string,
    lane?: SendLane
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (id) {
        const existing = this.pendingSendById.get(id);
        if (
          existing &&
          (existing.state === 'queued' || existing.state === 'sending')
        ) {
          resolve(true);
          return;
        }
        this.pendingSendById.set(id, { state: 'queued', roomJid });
      }

      const targetLane = lane || this.getSendLane(roomJid);

      this.messageQueue[targetLane].push({
        id,
        roomJid,
        lane: targetLane,
        createdAt: Date.now(),
        attempts: 0,
        state: 'queued',
        task: async () => {
          try {
            const res = await task();
            if (id && res) {
              this.pendingSendById.set(id, { state: 'sent_echoed', roomJid });
            }
            if (id && !res) {
              this.pendingSendById.set(id, { state: 'failed', roomJid });
            }
            resolve(res);
            return res;
          } catch (e) {
            if (id) {
              this.pendingSendById.set(id, { state: 'failed', roomJid });
            }
            resolve(false);
            return false;
          }
        },
      });

      this.processQueue().catch(() => {});
    });
  }

  private async processQueue(): Promise<void> {
    if (this.processingQueue) return;
    this.processingQueue = true;
    try {
      while (this.getTotalSendQueueLength() > 0) {
        if (this.status !== 'online') {
          if (!this.reconnectTimer) {
            this.scheduleReconnect('queue-not-online');
          }
          break;
        }
        const nextEntry = this.pickNextSendEntry();
        if (!nextEntry) break;
        nextEntry.state = 'sending';
        nextEntry.attempts += 1;
        this.currentlyProcessingQueueId = nextEntry.id || null;
        if (nextEntry.id) {
          this.pendingSendById.set(nextEntry.id, {
            state: 'sending',
            roomJid: nextEntry.roomJid,
          });
        }
        const cancelPromise = new Promise<boolean>((resolve) => {
          this.currentSendCancel = () => resolve(false);
        });
        const okRaw = await Promise.race([nextEntry.task(), cancelPromise]);
        this.currentSendCancel = null;
        this.currentlyProcessingQueueId = null;
        const ok = okRaw !== false;
        if (ok) {
          if (nextEntry.id) {
            this.pendingSendById.delete(nextEntry.id);
            this.lastSentAtById.set(nextEntry.id, Date.now());
          }
          if (nextEntry.createdAt) {
            const waitMs = Date.now() - nextEntry.createdAt;
            ethoraLogger.log(
              `[XMPP] send_wait_ms lane=${nextEntry.lane} id=${nextEntry.id || 'unknown'} room=${nextEntry.roomJid || 'unknown'} wait=${waitMs}`
            );
          }
        } else {
          nextEntry.state = 'failed';
          if (nextEntry.id) {
            this.pendingSendById.set(nextEntry.id, {
              state: 'failed',
              roomJid: nextEntry.roomJid,
            });
          }
          this.messageQueue[nextEntry.lane].unshift(nextEntry);
          break;
        }
      }
    } finally {
      this.currentlyProcessingQueueId = null;
      this.processingQueue = false;
    }

    if (this.getTotalSendQueueLength() > 0) {
      setTimeout(() => this.processQueue().catch(() => {}), 60);
    }
  }

  private async withIdLock<T>(
    id: string | undefined,
    fn: () => Promise<T>
  ): Promise<any> {
    if (!id) return fn();
    if (this.inFlightIds.has(id)) {
      return Promise.resolve(true);
    }
    this.inFlightIds.add(id);
    try {
      const res = await fn();
      return res;
    } finally {
      this.inFlightIds.delete(id);
    }
  }

  private onBrowserOnline = () => {
    if (this.intentionalLogout) return;
    this.logStep('browser:online');
    this.offlineReconnectAttempts = 0;
    this.pausedDueToOfflineCap = false;
    this.processQueue().catch(() => {});
    this.scheduleHistoryQueue();
    if (this.status !== 'online') {
      this.scheduleReconnect('browser:online');
    }
  };

  // A background tab can sit on a half-open socket for hours (timers are
  // throttled, no 'disconnect' fires). On return, lift the attempts cap and
  // either reconnect or probe the socket right away.
  private onVisible = () => {
    if (this.intentionalLogout) return;
    if (document.visibilityState !== 'visible') return;
    this.logStep('browser:visible');
    this.retryNow();
    if (
      this.status === 'online' &&
      !this.pingInFlight &&
      Date.now() - this.lastActivityTs >= this.idleThresholdMs
    ) {
      this.sendLivenessPing();
    }
  };

  /** Sends one liveness ping now; a missing pong triggers the reconnect. */
  probeConnection() {
    if (this.status !== 'online' || this.pingInFlight || !this.client) return;
    this.sendLivenessPing();
  }

  /** True once automatic reconnects hit the attempts cap and stopped. */
  get reconnectGaveUp(): boolean {
    return this.pausedDueToOfflineCap;
  }

  /** Lifts the attempts cap and reconnects now if not online. */
  retryNow() {
    this.offlineReconnectAttempts = 0;
    this.pausedDueToOfflineCap = false;
    if (this.status === 'online' || this.reconnecting) return;
    // A connect in progress must not be torn down and restarted, unless it
    // has been stuck long enough that it will never finish.
    if (
      this.status === 'connecting' &&
      Date.now() - this.connectingSince < XmppClient.CONNECTING_STUCK_MS
    ) {
      return;
    }
    if (this.status === 'connecting') this.status = 'offline';
    this.scheduleReconnect('retry-now');
  }

  private onBrowserOffline = () => {
    this.logStep('browser:offline');
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  };

  getConnectionSteps(): Array<{ ts: number; step: string }> {
    return [...this.connectionSteps];
  }

  private logStep(step: string) {
    this.connectionSteps.push({ ts: Date.now(), step });
    if (this.connectionSteps.length > 200) {
      this.connectionSteps.shift();
    }
  }

  getRoomsStanza = async (disableGetRooms?: boolean) => {
    return this.wrapWithConnectionCheck(async () => {
      !disableGetRooms && (await getRooms(this.client));
    });
  };

  async getRoomsPagedStanza(
    maxResults?: number,
    after?: string | null
  ): Promise<void> {
    return this.wrapWithConnectionCheck(async () => {
      await getRoomsPaged(this.client);
    });
  }

  //room functions

  async createRoomStanza(title: string, description: string) {
    return this.wrapWithConnectionCheck(async () => {
      return await createRoom(title, description, this.client);
    });
  }

  async inviteRoomRequestStanza(to: string, roomJid: string) {
    return this.wrapWithConnectionCheck(async () => {
      await inviteRoomRequest(this.client, to, roomJid);
    });
  }

  async notifyMembersChangedStanza(roomJid: string) {
    return this.wrapWithConnectionCheck(async () => {
      await notifyMembersChanged(this.client, roomJid, this.username);
    });
  }

  leaveTheRoomStanza = (roomJID: string) => {
    this.deliveryBatcher.clearRoom(roomJID);
    this.wrapWithConnectionCheck(async () => {
      leaveTheRoom(roomJID, this.client);
    });
  };

  private isValidMucRoomJid = (roomJID: unknown): roomJID is string => {
    if (typeof roomJID !== 'string' || !roomJID) return false;
    const at = roomJID.indexOf('@');
    if (at <= 0) return false;
    const domain = roomJID.slice(at + 1).split('/')[0];
    if (!domain || !domain.includes('.')) return false;
    return domain.startsWith('conference.');
  };

  private ensureRoomPresence = async (
    roomJID: string,
    options?: {
      settleDelay?: number;
      timeoutMs?: number;
      waitForJoin?: boolean;
      source?: 'active_room' | 'send' | 'background' | 'other';
    }
  ): Promise<boolean> => {
    if (!roomJID) return true;
    if (!this.isValidMucRoomJid(roomJID)) {
      console.warn(
        `[XMPP] room_presence_skipped_invalid_jid jid=${String(roomJID)} source=${
          options?.source || 'other'
        }`
      );
      // Block for a long time so repeated callers don't keep retrying.
      this.roomPresenceBlockedUntil.set(
        roomJID,
        Date.now() + 24 * 60 * 60 * 1000
      );
      return false;
    }
    if (this.joinedRooms.has(roomJID)) return true;
    const blockedUntil = this.roomPresenceBlockedUntil.get(roomJID) || 0;
    if (Date.now() < blockedUntil) {
      return false;
    }

    const settleDelay = options?.settleDelay ?? 0;
    const timeoutMs = options?.timeoutMs ?? 2000;
    const waitForJoin = options?.waitForJoin ?? true;
    const source = options?.source || 'other';

    const existing = this.roomPresenceInFlight.get(roomJID);
    if (existing) {
      if (!waitForJoin) return true;
      // Piggyback on someone else's in-flight join, but never wait past OUR
      // OWN declared budget. That join may have been started with a much
      // longer timeout than this caller wants (the startup presence sweep
      // uses 5000ms, background history preload uses 2000ms, while a send
      // only wants to wait 900ms) - blindly awaiting `existing` here means
      // a send arriving while one of those longer background joins is
      // in-flight would inherit ITS timeout instead of its own, so the
      // optimistic-send fallback below never gets a chance to kick in on
      // schedule. Race against our own timeoutMs instead; the original join
      // keeps running in the background regardless of which caller races it.
      const OWN_TIMEOUT = Symbol('ensureRoomPresence_own_timeout');
      const ownTimeout = new Promise<typeof OWN_TIMEOUT>((resolve) => {
        setTimeout(() => resolve(OWN_TIMEOUT), timeoutMs);
      });
      const result = await Promise.race([existing, ownTimeout]);
      return result === OWN_TIMEOUT ? false : result;
    }

    // A join that outlives its connection (socket dropped while it waited)
    // must not write into the NEW connection's state: neither joined nor a
    // failure backoff.
    const joinEpoch = this.sweepEpoch;
    const promise: Promise<boolean> = this.wrapWithConnectionCheck(async () => {
      await presenceInRoom(
        this.client,
        roomJID,
        settleDelay,
        timeoutMs,
        this.joinHistoryStanzas
      );
      if (joinEpoch !== this.sweepEpoch) return false;
      this.joinedRooms.add(roomJID);
      this.roomPresenceBlockedUntil.delete(roomJID);
      return true;
    })
      .catch(async (error) => {
        if (joinEpoch !== this.sweepEpoch) {
          ethoraLogger.log(
            `[XMPP] room_presence_stale_failure_ignored room=${roomJID}`
          );
          return false;
        }
        const normalizedError = String(formatError(error));
        // Permanent / long-lived failures: server says "you are not a member"
        // or "this room/domain doesn't exist". No point retrying for hours.
        const isHardFailure =
          normalizedError.includes('presence_error:forbidden') ||
          normalizedError.includes('presence_error:not-allowed') ||
          normalizedError.includes('presence_error:remote-server-not-found') ||
          normalizedError.includes('presence_error:item-not-found') ||
          normalizedError.includes('presence_invalid_jid');
        if (isHardFailure) {
          this.roomPresenceBlockedUntil.set(
            roomJID,
            Date.now() + 60 * 60 * 1000 // 1h
          );
        } else if (
          normalizedError.includes('presence_timeout') ||
          normalizedError.includes('presence_send_failed') ||
          normalizedError.includes('presence_error')
        ) {
          this.roomPresenceBlockedUntil.set(
            roomJID,
            Date.now() + this.presenceFailureBackoffMs
          );
        }
        console.warn(
          `[XMPP] room_presence_failed room=${roomJID} source=${source} error=${formatError(error)}`
        );
        return false;
      })
      .finally(() => {
        // The map was cleared on disconnect: only drop our own entry.
        if (this.roomPresenceInFlight.get(roomJID) === promise) {
          this.roomPresenceInFlight.delete(roomJID);
        }
      });

    this.roomPresenceInFlight.set(roomJID, promise);
    if (waitForJoin) {
      return promise;
    }
    return true;
  };

  presenceInRoomStanza = async (
    roomJID: string,
    settleDelay = 0,
    timeoutMs = 2000,
    waitForJoin = true
  ): Promise<boolean> => {
    return this.ensureRoomPresence(roomJID, {
      settleDelay,
      timeoutMs,
      waitForJoin,
      source: 'other',
    });
  };

  prioritizeRoomPresence = async (roomJID: string): Promise<boolean> => {
    return this.ensureRoomPresence(roomJID, {
      settleDelay: 0,
      timeoutMs: 900,
      waitForJoin: false,
      source: 'active_room',
    });
  };

  getHistoryStanza = async (
    chatJID: string,
    max: number,
    before?: number,
    otherStanzaId?: string,
    options?: {
      coalesceRoom?: boolean;
      skipIfPreloaded?: boolean;
      source?: HistorySource;
      // Internal: this call is the single re-issue after a watchdog abort or
      // a reused request that produced nothing.
      reissued?: boolean;
    }
  ): Promise<IMessage[] | undefined> => {
    const source = options?.source || 'default';
    const shouldCoalesceActive =
      source === 'active' || source === 'send_ack' || options?.coalesceRoom;
    const inFlightKey = this.getHistoryInFlightKey(chatJID, before);
    const existingInFlight = this.historyPreloadInFlight.get(inFlightKey);

    if (options?.skipIfPreloaded) {
      const currentRoom = store.getState().rooms.rooms?.[chatJID];
      if (
        currentRoom?.historyPreloadState === 'done' &&
        currentRoom?.messages?.length
      ) {
        return currentRoom.messages;
      }
    }

    // A one-message teaser page (the staged preload's preview pass) must not
    // stand in for the full page an opened room asks for: wait for it to
    // finish, then issue the real request below instead of reusing it.
    const existingIsTeaser =
      !!existingInFlight &&
      existingInFlight.max < Math.min(max, 5) &&
      (source === 'active' || source === 'send_ack');
    if (existingInFlight && existingIsTeaser) {
      this.promoteRoomHistory(chatJID);
      await existingInFlight.promise.catch(() => undefined);
      // A sibling active request (the room-open effect fires one too) may
      // have issued the real page while this one waited: share it.
      const sibling = this.historyPreloadInFlight.get(inFlightKey);
      if (sibling && sibling !== existingInFlight) return sibling.promise;
    }

    if (existingInFlight && !existingIsTeaser) {
      if (source === 'active' || source === 'send_ack') {
        this.promoteRoomHistory(chatJID);
      }
      ethoraLogger.log(
        `[XMPP] history_inflight_reuse room=${chatJID} source=${source} requestedMax=${max} existingMax=${existingInFlight.max}`
      );
      const reused = await existingInFlight.promise;
      // The request we piggybacked on may have been a background one that was
      // discarded or aborted, settling with no stored page: an opened room
      // must not stay empty because of it, so ask again once as ourselves.
      if (
        (source === 'active' || source === 'send_ack') &&
        !options?.reissued &&
        existingInFlight.source === 'background' &&
        !(reused && reused.length > 0)
      ) {
        const room = store.getState().rooms.rooms?.[chatJID];
        if (!(room?.messages?.length || 0) && room?.historyComplete !== true) {
          ethoraLogger.log(
            `[XMPP] history_inflight_reissue room=${chatJID} reason=reused_empty`
          );
          return this.getHistoryStanza(chatJID, max, before, otherStanzaId, {
            ...options,
            reissued: true,
          });
        }
      }
      return reused;
    }

    if (shouldCoalesceActive) {
      const inFlight = this.activeHistoryInFlight.get(
        `${chatJID}:${String(before || '')}:${source}`
      );
      if (inFlight) {
        return inFlight;
      }
    }

    const requestPromise = this.guardHistoryRequest(
      this.enqueueHistoryTask({
        chatJID,
        max,
        before,
        id: otherStanzaId,
        source,
      }),
      chatJID,
      before,
      source
    );
    const entry: HistoryInFlightEntry = {
      max,
      promise: requestPromise.then((r) => r.messages),
      source,
    };
    this.historyPreloadInFlight.set(inFlightKey, entry);
    const activeKey = shouldCoalesceActive
      ? `${chatJID}:${String(before || '')}:${source}`
      : null;
    if (activeKey) this.activeHistoryInFlight.set(activeKey, entry.promise);

    // Keys are released exactly once, and only if they are still ours (a
    // newer request may have replaced them after a watchdog abort).
    const settled = await requestPromise.finally(() => {
      if (this.historyPreloadInFlight.get(inFlightKey) === entry) {
        this.historyPreloadInFlight.delete(inFlightKey);
      }
      if (
        activeKey &&
        this.activeHistoryInFlight.get(activeKey) === entry.promise
      ) {
        this.activeHistoryInFlight.delete(activeKey);
      }
    });
    if (
      settled.aborted &&
      (source === 'active' || source === 'send_ack') &&
      !options?.reissued
    ) {
      return this.getHistoryStanza(chatJID, max, before, otherStanzaId, {
        ...options,
        reissued: true,
      });
    }
    return settled.messages;
  };

  // Settles a history request no later than the watchdog: a task that never
  // ran (stuck behind a gate) or never answered is dropped from the queue and
  // resolves as aborted, so its in-flight keys are released.
  private guardHistoryRequest(
    request: Promise<IMessage[] | undefined>,
    chatJID: string,
    before: number | undefined,
    source: HistorySource
  ): Promise<{ messages: IMessage[] | undefined; aborted: boolean }> {
    return new Promise((resolve) => {
      let done = false;
      // A background request may legitimately wait a long time in the queue
      // (hundreds of rooms, one slot): only its execution is watched, by the
      // queue worker. Everything else is expected to run promptly.
      const timer =
        source === 'background'
          ? null
          : setTimeout(() => {
              if (done) return;
              done = true;
              console.warn(
                `[XMPP] history_request_watchdog room=${chatJID} before=${String(before || '')}`
              );
              const stuck = this.historyQueue.filter(
                (task) => task.chatJID === chatJID && task.before === before
              );
              stuck.forEach((task) => {
                this.abandonMamRequest(task.id);
                task.resolve(undefined);
              });
              this.historyQueue = this.historyQueue.filter(
                (task) => !(task.chatJID === chatJID && task.before === before)
              );
              resolve({ messages: undefined, aborted: true });
            }, XmppClient.HISTORY_WATCHDOG_MS);
      request.then(
        (messages) => {
          if (done) return;
          done = true;
          if (timer) clearTimeout(timer);
          resolve({ messages, aborted: false });
        },
        () => {
          if (done) return;
          done = true;
          if (timer) clearTimeout(timer);
          resolve({ messages: undefined, aborted: false });
        }
      );
    });
  }

  /**
   * One page of archive for a window around a message, RETURNED rather than
   * stored: no setRoomMessages, no messageStats / historyComplete update, so
   * the live history is untouched. Pass `before` for the page ending just
   * before that archive id, or `after` for the page starting just after it
   * (both exclusive; microsecond MAM ids). Messages come back oldest first.
   */
  getHistoryWindow = async (
    chatJID: string,
    max: number,
    cursor: { before?: number; after?: number; start?: string; end?: string }
  ): Promise<HistoryWindowPage> => {
    const failed: HistoryWindowPage = {
      ok: false,
      messages: [],
      complete: false,
      first: null,
      last: null,
    };
    if (this.status !== 'online') return failed;
    const finBox: { value: HistoryWindowFin | null } = { value: null };
    const messages = await this.requestMamHistory(
      chatJID,
      max,
      cursor.before,
      this.nextHistoryTaskId(),
      8000,
      {
        after: cursor.after,
        start: cursor.start,
        end: cursor.end,
        onFin: (value) => {
          finBox.value = value;
        },
      }
    );
    if (!messages || !finBox.value) return failed;
    return { ok: true, messages, ...finBox.value };
  };

  getLastMessageArchiveStanza(roomJID: string) {
    this.wrapWithConnectionCheck(async () => {
      getLastMessage(this.client, roomJID);
    });
  }

  setRoomImageStanza = (
    roomJid: string,
    roomThumbnail: string,
    type: string,
    roomBackground?: string
  ) => {
    this.wrapWithConnectionCheck(async () => {
      setRoomImage(roomJid, roomThumbnail, type, this.client, roomBackground);
    });
  };

  getRoomInfoStanza = (roomJID: string) => {
    // Fire-and-forget: swallow the rejection here, otherwise a call made
    // while the client is still connecting surfaces as an uncaught
    // "Connection timeout" (callers never consume this promise).
    this.wrapWithConnectionCheck(async () => {
      getRoomInfo(roomJID, this.client);
    }).catch(() => {});
  };

  getRoomAccessStanza = (roomJID: string, timeoutMs?: number): Promise<RoomAccess> =>
    this.wrapWithConnectionCheck(() => getRoomAccess(roomJID, this.client, timeoutMs)).catch(
      () => 'unknown' as const
    );

  // mod_translate's on_demand mode: one message, one language. Never
  // rejects: a connection problem reads as a failed request.
  requestTranslationStanza = (
    roomJID: string,
    archiveId: string,
    lang: string
  ): Promise<TranslationRequestResult> =>
    this.wrapWithConnectionCheck(() =>
      requestTranslation(roomJID, archiveId, lang, this.client)
    ).catch(() => ({ status: 'failed' as const, condition: 'not-connected' }));

  getRoomMembersStanza = (roomJID: string) => {
    this.wrapWithConnectionCheck(async () => {
      getRoomMembers(roomJID, this.client);
    });
  };

  setVCardStanza(xmppUsername: string) {
    this.wrapWithConnectionCheck(async () => {
      setVcard(xmppUsername, this.client);
    });
  }

  //messages
  async sendMessageWithPingCheck(
    sendFn: () => Promise<boolean>
  ): Promise<boolean> {
    this.markActivity();

    try {
      return await sendFn();
    } catch {
      return false;
    }
  }

  sendMessage = (
    roomJID: string,
    firstName: string,
    lastName: string,
    photo: string,
    walletAddress: string,
    userMessage: string,
    notDisplayedValue?: string,
    isReply?: boolean,
    showInChannel?: boolean,
    mainMessage?: string,
    customId?: string,
    mentions?: IMentionSpan[]
  ): Promise<boolean> => {
    this.onCriticalSend(roomJID, customId);
    const lane = this.getSendLane(roomJID);
    return this.enqueue(
      async () => {
        return this.withIdLock(customId, async () => {
          return this.sendMessageWithPingCheck(async () => {
            if (this.status !== 'online') {
              throw new Error('not_online');
            }
            // Short join attempt; if it times out, continue with optimistic send and keep joining in background.
            const joined = await this.ensureRoomPresence(roomJID, {
              settleDelay: 0,
              timeoutMs: 900,
              waitForJoin: true,
              source: 'send',
            });
            if (!joined) {
              this.prioritizeRoomPresence(roomJID).catch(() => {});
            }
            return this.wrapWithConnectionCheck(async () => {
              return sendTextMessage(
                this.client,
                roomJID,
                firstName,
                lastName,
                photo,
                walletAddress,
                userMessage,
                notDisplayedValue,
                isReply,
                showInChannel,
                mainMessage,
                this.devServer || SERVICE,
                customId,
                mentions
              );
            });
          });
        });
      },
      customId,
      roomJID,
      lane
    );
  };

  // NOTE: this deliberately does NOT translate. Pre-translating here meant
  // every send waited on an HTTP round trip to the translation service
  // before the stanza could even be queued - latency paid by the SENDER, on
  // every message, to produce translations for every configured language
  // whether or not anyone in the room ever reads them. The sender wrote the
  // message; they don't need it translated. Translation now happens on the
  // READER's side, for the one language they actually read, and only for
  // messages they actually look at (see useMessageTranslation). The stanza
  // still carries `<translate source="xx"/>` so readers know what language
  // to translate FROM.
  sendTextMessageWithTranslateTagStanza = (
    roomJID: string,
    firstName: string,
    lastName: string,
    photo: string,
    walletAddress: string,
    userMessage: string,
    notDisplayedValue?: string,
    isReply?: boolean,
    showInChannel?: boolean,
    mainMessage?: string,
    langSource?: Iso639_1Codes,
    customId?: string,
    mentions?: IMentionSpan[]
  ): Promise<boolean> => {
    this.onCriticalSend(roomJID, customId);
    const lane = this.getSendLane(roomJID);
    return this.enqueue(
      async () => {
        return this.withIdLock(customId, async () => {
          return this.sendMessageWithPingCheck(async () => {
            if (this.status !== 'online') {
              throw new Error('not_online');
            }
            const joined = await this.ensureRoomPresence(roomJID, {
              settleDelay: 0,
              timeoutMs: 900,
              waitForJoin: true,
              source: 'send',
            });
            if (!joined) {
              this.prioritizeRoomPresence(roomJID).catch(() => {});
            }
            return this.wrapWithConnectionCheck(async () => {
              return sendTextMessageWithTranslateTag(
                this.client,
                {
                  roomJID,
                  firstName,
                  lastName,
                  photo,
                  walletAddress,
                  userMessage,
                  notDisplayedValue,
                  isReply,
                  showInChannel,
                  mainMessage,
                  devServer: this.devServer || SERVICE,
                  mentions,
                },
                langSource,
                customId
              );
            });
          });
        });
      },
      customId,
      roomJID,
      lane
    );
  };

  deleteMessageStanza(room: string, msgId: string) {
    this.wrapWithConnectionCheck(async () => {
      deleteMessage(this.client, room, msgId);
    });
  }

  editMessageStanza(room: string, msgId: string, text: string) {
    this.wrapWithConnectionCheck(async () => {
      editMessage(this.client, room, msgId, text);
    });
  }

  sendMessageReactionStanza(
    messageId: string,
    roomJid: string,
    reactionsList: string[],
    data?: ReactionStanzaData
  ) {
    this.wrapWithConnectionCheck(async () => {
      sendMessageReaction(
        this.client,
        messageId,
        roomJid,
        reactionsList,
        data
      );
    });
  }

  sendReceivedReceiptStanza(messageId: string, roomJid: string) {
    this.wrapWithConnectionCheck(async () => {
      sendReceivedReceipt(this.client, messageId, roomJid);
    });
  }

  sendDisplayedMarkerStanza(messageId: string, roomJid: string) {
    this.wrapWithConnectionCheck(async () => {
      sendDisplayedMarker(this.client, messageId, roomJid);
    });
  }

  // Queues a delivery receipt through the per-room batcher. `timestamp` is
  // the message time (ms) and `coalesceMs` the window length; both come from
  // the receipts config at the call site.
  queueDeliveryReceipt(
    roomJid: string,
    messageId: string,
    timestamp?: number,
    coalesceMs = 1500
  ) {
    this.deliveryBatcher.enqueue(roomJid, messageId, coalesceMs, timestamp);
  }

  // Kept for MAM catch-up callers; same path as queueDeliveryReceipt.
  sendHistoryReceivedReceiptStanza(
    roomJid: string,
    messageId: string,
    timestamp?: number,
    coalesceMs?: number
  ) {
    this.queueDeliveryReceipt(roomJid, messageId, timestamp, coalesceMs);
  }

  sendTypingRequestStanza(chatId: string, fullName: string, start: boolean) {
    // Don't send chatstates before we have a fully-bound session and have
    // joined the target room, server returns "User session not found" or
    // routes the message to nowhere if `to` is empty/invalid.
    if (!chatId || !this.isValidMucRoomJid(chatId)) {
      return;
    }
    if (this.status !== 'online') return;
    if (!this.client?.jid) return;
    if (!this.joinedRooms.has(chatId)) return;
    this.wrapWithConnectionCheck(async () => {
      sendTypingRequest(this.client, chatId, fullName, start);
    });
  }

  getChatsPrivateStoreRequestStanza = async (): Promise<Record<
    string,
    string | number
  > | null> => {
    if (this.disableLastRead) {
      return null;
    }
    const now = Date.now();
    if (
      this.chatsPrivateStoreCache.data &&
      now - this.chatsPrivateStoreCache.fetchedAt <
        this.startupPrivateStoreTtlMs
    ) {
      return this.chatsPrivateStoreCache.data;
    }
    if (this.chatsPrivateStoreInFlight) {
      return this.chatsPrivateStoreInFlight;
    }

    this.chatsPrivateStoreInFlight = this.wrapWithConnectionCheck<Record<
      string,
      string | number
    > | null>(async () => {
      try {
        const timeoutPromise = new Promise<null>((resolve) =>
          setTimeout(resolve, this.startupPrivateStoreTimeoutMs)
        );
        const result = (await Promise.race([
          getChatsPrivateStoreRequest(this.client),
          timeoutPromise,
        ])) as Record<string, string | number> | null;
        const fetchedAt = Date.now();
        if (result) {
          this.chatsPrivateStoreCache = {
            fetchedAt,
            data: result,
          };
          return this.chatsPrivateStoreCache.data;
        }
        this.chatsPrivateStoreCache = {
          fetchedAt,
          data: this.chatsPrivateStoreCache.data,
        };
        return this.chatsPrivateStoreCache.data;
      } catch (error) {
        ethoraLogger.log('error getChatsPrivateStoreRequest', error);
        this.chatsPrivateStoreCache = {
          fetchedAt: Date.now(),
          data: this.chatsPrivateStoreCache.data,
        };
        return this.chatsPrivateStoreCache.data;
      }
    }).finally(() => {
      this.chatsPrivateStoreInFlight = null;
    });

    return this.chatsPrivateStoreInFlight;
  };

  async actionSetTimestampToPrivateStoreStanza(
    chatId: string,
    timestamp: number,
    chats?: string[]
  ) {
    if (this.disableLastRead) {
      return;
    }
    return this.wrapWithConnectionCheck(async () => {
      try {
        await actionSetTimestampToPrivateStore(
          this.client,
          chatId,
          timestamp,
          chats
        );
      } catch (error) {
        // Best-effort private store sync should not break the caller.
      }
    });
  }

  async createPrivateRoomStanza(
    title: string,
    description: string,
    to: string
  ) {
    return this.wrapWithConnectionCheck(async () => {
      return await createPrivateRoom(title, description, to, this.client);
    });
  }

  sendMediaMessageStanza(
    roomJID: string,
    data: any,
    id: string
  ): Promise<boolean> {
    this.onCriticalSend(roomJID, id);
    const lane = this.getSendLane(roomJID);
    return this.enqueue(
      async () => {
        return this.withIdLock(id, async () => {
          if (this.status !== 'online') {
            return true;
          }
          return this.wrapWithConnectionCheck(async () => {
            // Awaited: in an e2ee room this encrypts the attachment keys, and a
            // failure there must reach the caller rather than resolving true.
            await sendMediaMessage(this.client, roomJID, data, id);
          }).then(() => true);
        });
      },
      id,
      roomJID,
      lane
    );
  }

  async recoverRoomPresenceOnly(roomJID: string): Promise<boolean> {
    if (!roomJID) return false;
    if (this.isRecoveringRoomPresence && this.recoveryRoomJid === roomJID) {
      return false;
    }

    this.isRecoveringRoomPresence = true;
    this.recoveryRoomJid = roomJID;
    ethoraLogger.log(`[XMPP] recover:start room=${roomJID}`);

    try {
      const joined = await this.ensureRoomPresence(roomJID, {
        settleDelay: 0,
        timeoutMs: 1200,
        waitForJoin: true,
        source: 'send',
      });
      if (joined) {
        ethoraLogger.log(`[XMPP] recover:presence_ok room=${roomJID}`);
      } else {
        console.warn(`[XMPP] recover:presence_failed room=${roomJID}`);
      }
      return joined;
    } catch (error) {
      console.warn(
        `[XMPP] recover:error room=${roomJID} error=${formatError(error)}`
      );
      return false;
    } finally {
      this.isRecoveringRoomPresence = false;
      this.recoveryRoomJid = null;
      this.processQueue().catch(() => {});
      ethoraLogger.log('[XMPP] recover:queue_resume');
    }
  }

  sendPingStanza() {
    if (!this.client || this.status !== 'online') return;
    const pingId = sendPing(this.client, this.host);
    this.lastPingId = pingId;
    if (this.pingTimeout) clearTimeout(this.pingTimeout);
    this.pingTimeout = setTimeout(() => {}, this.pongTimeoutMs);
  }

  handlePong() {
    if (this.pingTimeout) {
      clearTimeout(this.pingTimeout);
      this.pingTimeout = null;
    }
    this.lastPingId = null;
  }

  handlePingTimeout() {
    console.warn('No pong received, forcing reconnect...');
    // Half-open socket: no 'disconnect' event will ever fire, so declare the
    // connection dead ourselves or scheduleReconnect bails on status 'online'.
    if (this.status === 'online') this.status = 'offline';
    this.scheduleReconnect('ping-timeout');
  }

  /**
   * Is this message id already owned by another outbound path?
   *
   * The reconnect drain, the send queue and the manual retry can all reach
   * for the same message. Only one of them may put it on the wire, or the
   * ROOM (not just our local list) ends up with two copies - the duplicate
   * half of React Native defect #31.
   */
  isSendPending(messageId?: string): boolean {
    if (!messageId) return false;
    return (
      this.pendingSendById.has(messageId) || this.inFlightIds.has(messageId)
    );
  }

  private async drainHeap(): Promise<void> {
    try {
      const state = store.getState();
      const heap = Array.isArray((state as any)?.roomHeapSlice?.messageHeap)
        ? ((state as any).roomHeapSlice.messageHeap as IMessage[]).filter(
            (message): message is IMessage =>
              Boolean(message) && typeof message === 'object'
          )
        : [];
      if (!heap || heap.length === 0) return;

      const start = Date.now();
      for (const msg of heap) {
        // Ownership rules that keep the automatic reconnect resend from
        // duplicating what another path already handled:
        //
        //  1. the echo already landed  -> the server has it, nothing to do;
        //  2. the send queue still holds this id (processQueue runs just
        //     before this drain and re-issues entries that survived the
        //     disconnect) -> that entry will send it;
        //  3. a manual retry is on the wire -> the user's tap owns it;
        //  4. the message is showing as FAILED -> it is the user's to
        //     resend. This is the contract with the retry button: once we
        //     have told someone their message was not delivered, we never
        //     also send it behind their back. Otherwise a reconnect plus a
        //     tap on Retry delivers it twice.
        if (!msg?.id || !msg?.roomJid) continue;
        if (hasEchoLanded(msg.roomJid, msg.id)) continue;
        if (this.isSendPending(msg.id)) continue;
        //  5. the queue already put it on THIS connection -> its echo is simply
        //     still on its way. This drain runs after the queue flush in the
        //     same online handler, so a message typed while connecting was
        //     sent by the flush, cleared from the pending map, and then sent
        //     again here under the same id: two copies in the room.
        const sentAt = this.lastSentAtById?.get(msg.id);
        if (sentAt && sentAt >= (this.sessionOnlineAt || 0)) continue;
        if (isSendRetryInFlight(msg.id)) continue;
        if (isMessageMarkedFailed(msg.roomJid, msg.id)) continue;
        const isTranslate = !!msg.langSource;
        const firstName = (msg.user as any)?.firstName || '';
        const lastName = (msg.user as any)?.lastName || '';
        const wallet = (msg.user as any)?.walletAddress || '';

        if (isTranslate) {
          const ok = await this.sendTextMessageWithTranslateTagStanza(
            msg.roomJid,
            firstName,
            lastName,
            '',
            wallet,
            msg.body,
            '',
            !!msg.isReply,
            (msg.showInChannel as any) === 'true',
            msg.mainMessage,
            (msg as any).langSource as any,
            msg.id,
            msg.mentions
          );
          if (ok === false) break;
        } else {
          const ok = await this.sendMessage(
            msg.roomJid,
            firstName,
            lastName,
            '',
            wallet,
            msg.body,
            '',
            !!msg.isReply,
            (msg.showInChannel as any) === 'true',
            msg.mainMessage,
            msg.id,
            msg.mentions
          );
          if (ok === false) break;
        }

        // An auto-resend is a send like any other, so give it the same
        // deadline: without this the reconnect path could put a message
        // back on the wire and leave it spinning forever all over again.
        armSendFailureWatchdog({
          roomJID: msg.roomJid,
          messageId: msg.id,
          body: msg.body,
        });
        // Drop only what we actually re-sent. The blanket clearHeap() that
        // used to run here also threw away the entries this loop skipped
        // (still queued, mid-retry, or failed and waiting on the user) and
        // everything after an early `break`, silently losing the outbound
        // copy of messages that had not been delivered yet.
        store.dispatch(removeMessageFromHeapById(msg.id));
      }
      ethoraLogger.log(`[InitTiming] xmpp:drainHeap ${Date.now() - start}ms`);
    } catch {
      // Ignore heap drain failures; pending messages stay queued for retry.
    }
  }

  private isBrowserOnline(): boolean {
    try {
      if (typeof navigator !== 'undefined' && 'onLine' in navigator) {
        return (navigator as any).onLine !== false;
      }
    } catch {
      // Fall back to optimistic online mode if navigator is unavailable.
    }
    return true;
  }

  private scheduleReconnect(reason: string) {
    if (this.status === 'online') return;
    if (this.intentionalLogout) {
      this.logStep(`scheduleReconnect:skip-intentional:${reason}`);
      return;
    }
    if (this.authFailureDetected || this.status === 'auth_failed') {
      this.logStep(`scheduleReconnect:skip-auth-failed:${reason}`);
      return;
    }
    if (isAccountBlocked()) {
      this.logStep(`scheduleReconnect:skip-account-blocked:${reason}`);
      return;
    }
    if (this.reconnectTimer || this.reconnecting) return;
    if (!this.isBrowserOnline()) {
      this.logStep(`scheduleReconnect:skip-offline:${reason}`);
      return;
    }
    if (this.pausedDueToOfflineCap) {
      this.logStep(`scheduleReconnect:paused-cap:${reason}`);
      return;
    }

    if (this.offlineReconnectAttempts >= this.maxOfflineReconnectAttempts) {
      this.pausedDueToOfflineCap = true;
      this.logStep(`scheduleReconnect:cap-reached:${reason}`);
      return;
    }

    const attempt = this.offlineReconnectAttempts + 1;
    const delay = Math.min(this.reconnectBaseDelayMs * attempt, 10000);
    this.logStep(`scheduleReconnect:${reason}:in:${delay}`);
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      if (
        !this.isBrowserOnline() ||
        this.pausedDueToOfflineCap ||
        this.status === 'online'
      ) {
        return;
      }
      // Never tear down a handshake that is still making progress (a queued
      // send schedules a reconnect while the new client is 'connecting').
      if (
        this.status === 'connecting' &&
        Date.now() - this.connectingSince < XmppClient.CONNECTING_STUCK_MS
      ) {
        this.scheduleReconnect('connecting-wait');
        return;
      }
      this.offlineReconnectAttempts += 1;
      await this.reconnect();
    }, delay);
  }
}

export default XmppClient;
