import { createSlice, PayloadAction, createAsyncThunk } from '@reduxjs/toolkit';
import {
  AddRoomMessageAction,
  ApiRoom,
  EditAction,
  IAttachment,
  IMessage,
  IRoom,
  ReactionAction,
  RoomMember,
  Translation,
} from '../types/types';
import { insertMessageWithDelimiter } from '../helpers/insertMessageWithDelimiter';
import type { TranslationObject } from '../helpers/transformTranslatations';
import XmppClient from '../networking/xmppClient';
import {
  createUserNameFromSetUser,
  resolveSenderDisplayName,
} from '../helpers/createUserNameFromSetUser';
// From xmppIdShape.ts, NOT xmppUsername.ts: this reducer file is imported
// by roomStore/index.ts to build the root reducer, and xmppUsername.ts
// imports `store` from that same index.ts - importing it here would create
// a circular dependency back into the module still assembling the store.
import { isOpaqueXmppUserId } from '../helpers/xmppIdShape';
import { extractUniqueMembersFromRooms } from '../helpers/extractUniqueMembersFromRooms';
import {
  getTimestampFromId,
  getTimestampFromUnknown,
} from '../helpers/timestamp';
import { isReservedName, isSafeKey } from './safeKey';
import {
  applyModeration,
  ModerationNotice,
  noticeTargets,
  tombstoneMessage,
} from '../helpers/moderation';
import { capUsersSet, mergeUsersSet } from './usersSetCap';

// Body strings the server uses for call signaling broadcasts (call-token,
// call-state ringing/ended, etc). These should never reach the chat
// transcript or the sidebar "last message" preview - they're control
// frames, not user-visible content. The XMPP handler (onCallTokenMessage)
// already swallows them in the live stream, but they can still arrive via
// MAM history, mucsub catchup, or be present in persisted state from
// before that filter existed. Drop them at the reducer boundary so the
// transcript stays clean regardless of source.
const CALL_SIGNAL_BODIES = new Set([
  'call-token',
  'call-state',
  'call-ringing',
  'call-ended',
  'call-declined',
  'call-cancelled',
  'call-canceled',
  'call-timeout',
  'call-rejected',
  'call-invite',
]);

const isCallSignalMessage = (message: IMessage | undefined | null): boolean => {
  if (!message) return false;
  const body = String(message.body || '')
    .trim()
    .toLowerCase();
  return CALL_SIGNAL_BODIES.has(body);
};

const stripCallSignals = (messages: IMessage[] | undefined): IMessage[] =>
  Array.isArray(messages)
    ? messages.filter((message) => !isCallSignalMessage(message))
    : [];

// True for the client-side call-log fallback written at hangup: it exists
// only in this client's store (id "calllog-<callId>"), never on the server.
const isLocalCallLogEntry = (message: IMessage | undefined | null): boolean =>
  String(message?.id || '').startsWith('calllog-');

// Merge two log entries for the SAME callId into one. Identity (id/date/
// xmppId) comes from the server copy when one side is the local fallback -
// the server archive id is what MAM pages and the catch-up anchor will match
// against later. Display (body/callLog) comes from whichever copy saw the
// explicit outcome, or the larger duration among older call-state entries.
const mergeCallLogEntries = (a: IMessage, b: IMessage): IMessage => {
  const aLocal = isLocalCallLogEntry(a);
  const bLocal = isLocalCallLogEntry(b);
  const identity = aLocal === bLocal ? a : aLocal ? b : a;
  const aHasOutcome = !!a.callLog?.outcome;
  const bHasOutcome = !!b.callLog?.outcome;
  const display = aHasOutcome === bHasOutcome
    ? ((a.callLog?.durationMs || 0) >= (b.callLog?.durationMs || 0) ? a : b)
    : aHasOutcome ? a : b;
  if (identity === display) return identity;
  return {
    ...display,
    id: identity.id,
    xmppId: (identity as IMessage).xmppId ?? (display as IMessage).xmppId,
    date: identity.date ?? display.date,
  };
};

// Collapse call-log duplicates for the same callId inside a merged history
// list (the live path dedups in addRoomMessage, but a MAM page merged over a
// persisted local fallback entry would otherwise show the call twice).
const collapseCallLogDuplicates = (messages: IMessage[]): IMessage[] => {
  const byCallId = new Map<string, IMessage>();
  let hasDuplicates = false;
  for (const message of messages) {
    const callId = message?.callLog?.callId;
    if (!callId) continue;
    const existing = byCallId.get(callId);
    if (existing) {
      hasDuplicates = true;
      byCallId.set(callId, mergeCallLogEntries(existing, message));
    } else {
      byCallId.set(callId, message);
    }
  }
  if (!hasDuplicates) return messages;
  const emitted = new Set<string>();
  return messages
    .filter((message) => {
      const callId = message?.callLog?.callId;
      if (!callId) return true;
      if (emitted.has(callId)) return false;
      emitted.add(callId);
      return true;
    })
    .map((message) => {
      const callId = message?.callLog?.callId;
      return callId ? byCallId.get(callId) || message : message;
    });
};

/**
 * Draft caps. Drafts ride along in the persisted rooms slice, so they have
 * to be bounded before they are written, not after:
 *
 *   30 rooms x 2,000 chars = 60,000 chars worst case, ~84,000 after the
 *   encrypt transform's ~1.4x inflation (~168 KB of the origin's ~5 MB).
 *
 * That is small next to PERSISTED_ROOMS_CHAR_BUDGET (1,000,000 chars) and,
 * because drafts are their own top-level slice key, it can never squeeze
 * the message cache the way the member roster once did. 2,000 chars is far
 * longer than any message anyone actually leaves half-typed; anything past
 * it is truncated rather than dropped, so the user still gets most of it
 * back.
 */
export const MAX_DRAFT_LENGTH = 2000;
export const MAX_PERSISTED_DRAFTS = 30;

/** A message found in the archive that the chat cannot show in place. */
export interface ArchivedMessage {
  roomJID: string;
  sender: string;
  body: string;
  /** ISO timestamp from the archive. */
  createdAt: string;
}

/** A request to scroll a room's transcript to one message. */
export interface PendingJump {
  roomJID: string;
  /** Any id the message may be known by: message id, stanza id, xmpp id. */
  ids: string[];
  /**
   * For a message that has no usable id (search archive rows often carry
   * none): its timestamp and text, matched against the loaded transcript.
   */
  createdAt?: string;
  body?: string;
  /**
   * What to show if the message cannot be reached in the transcript: the hit
   * itself, so a tap on a search result always ends with the message on
   * screen rather than an error.
   */
  preview?: ArchivedMessage;
  /** Epoch ms the request was made, to drop one nobody ever fulfilled. */
  at: number;
}

/**
 * A short slice of a room's archive around one message, shown INSTEAD of the
 * live list while the reader is away from the tail (a search jump to a message
 * far back). Separate from room.messages on purpose: it is not contiguous with
 * the live history, so it must not touch messageStats or historyComplete.
 */
export interface JumpWindow {
  roomJID: string;
  /** Ascending by time, like room.messages. */
  messages: IMessage[];
  /** Id of the message the jump named, as it appears in `messages`. */
  targetId: string;
  /** RSM cursor (microseconds) to continue older paging from. */
  olderCursor: number | null;
  hasOlder: boolean;
  /** RSM cursor (microseconds) to continue newer paging from. */
  newerCursor: number | null;
  hasNewer: boolean;
}

/** The window is trimmed on the far side past this many messages. */
export const JUMP_WINDOW_MAX_MESSAGES = 300;

const mergeWindowMessages = (a: IMessage[], b: IMessage[]): IMessage[] => {
  const seen = new Set<string>();
  const merged: IMessage[] = [];
  for (const message of [...a, ...b]) {
    const key = String(message.id);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(message);
  }
  const num = (message: IMessage) => {
    const id = Number(message.id);
    return Number.isFinite(id) && id > 0
      ? id
      : new Date(message.date).getTime();
  };
  // Archive ids are microsecond stanza ids and ascending in time; fall back to
  // the date when an id is not numeric.
  return merged.sort((x, y) => num(x) - num(y));
};

interface RoomMessagesState {
  rooms: { [jid: string]: IRoom };
  activeRoomJID: string;
  isChatUiVisible: boolean;
  editAction?: EditAction;
  isLoading: boolean;
  usersSet: Record<string, RoomMember>;
  // Online MUC occupants per room (xmppUsernames with an available presence),
  // fed by available / type='unavailable' presence stanzas. Ephemeral.
  presenceByRoom: Record<string, string[]>;
  reportRoom: {
    isOpen: boolean;
  };
  subscribedRooms: string[];
  pushSubscriptionStatus: Record<
    string,
    'pending' | 'subscribed' | 'error' | 'blocked'
  >;
  loadingText?: string;
  // True once the FIRST rooms fetch of this session has resolved, success or
  // failure. A positive-only signal: it starts false and only this reducer
  // ever flips it true, so a screen that reads it (ChatRoom's "No room. Let's
  // create one!" CTA) can never mistake "nothing has happened yet" for "we
  // checked and there is nothing". Reset on logout (setLogoutState) so the
  // next login gets its own latch.
  roomsLoadedOnce: boolean;
  // True when the MOST RECENT rooms-fetch attempt failed. Lets an empty room
  // list distinguish "we checked, the account really has none" (roomsLoadedOnce
  // true, roomsLoadError false) from "we couldn't check" (both true) - only
  // the former should show the CTA. A later successful retry clears it.
  roomsLoadError: boolean;
  // "Take me to that message", set by message search and consumed by the
  // MessageList of the room it names. A request rather than an imperative
  // call because the target room may not be mounted yet (a search hit from
  // another chat switches rooms first), and the message itself may not be
  // loaded (the list pages older history until it turns up). `at` bounds
  // how long a request may stay alive. Never persisted.
  pendingJump: PendingJump | null;
  // The message a failed jump falls back to showing. Never persisted.
  archivedMessage: ArchivedMessage | null;
  // The slice of archive around a jump target, rendered instead of the live
  // list until the reader returns to the latest messages. Never persisted.
  jumpWindow: JumpWindow | null;
  // The room this session is joining right now (opened by link or from
  // Discover) and is not in the room list yet. The server registers the
  // membership a few seconds after our presence join, so "not in the list"
  // is not yet "unavailable": ChatRoom shows a loader while this names the
  // active room. Set/cleared by useRoomInitialization, bounded by its retry
  // schedule. Never persisted.
  joiningRoomJID: string | null;
  // Unsent composer text per room JID. Lives here rather than in the
  // composer's own useState so switching rooms (which never unmounts
  // SendInput) can hand each room back its own text, and so a reload gets
  // it back through the rooms slice's persistence. Deliberately NOT stored
  // on the room object: rooms carry the message cache and are the blob the
  // persist char budget fights over, while drafts are their own small,
  // separately capped key (see compactDraftsForPersist in roomStore/index).
  drafts: Record<string, string>;
}

interface PreloadRoomUpdate {
  jid: string;
  messages?: IMessage[];
  unreadCapped?: boolean;
  historyPreloadState?: 'idle' | 'loading' | 'partial' | 'done' | 'error';
}

const initialState: RoomMessagesState = {
  rooms: {},
  activeRoomJID: null,
  isChatUiVisible: false,
  isLoading: false,
  editAction: {
    isEdit: false,
    roomJid: '',
    messageId: '',
    text: '',
  },
  usersSet: {},
  presenceByRoom: {},
  reportRoom: {
    isOpen: false,
  },
  subscribedRooms: [],
  pushSubscriptionStatus: {},
  loadingText: undefined,
  roomsLoadedOnce: false,
  roomsLoadError: false,
  pendingJump: null,
  archivedMessage: null,
  jumpWindow: null,
  joiningRoomJID: null,
  drafts: {},
};

const firstPositiveTimestamp = (...values: unknown[]): number => {
  for (const value of values) {
    const ts = getTimestampFromUnknown(value);
    if (ts > 0) return ts;
  }
  return 0;
};

// A room without a read marker (the user never opened it on any device) must
// still get a non-zero unread cutoff, otherwise computeUnreadForRoom treats
// every message as "before the baseline" and the room-list badge can never
// appear for that room. Anchor the baseline at the newest message we already
// hold when the room first enters the store; rooms that arrive empty start
// counting from "now".
const resolveInitialUnreadBaseline = (messages: IMessage[]): number => {
  const latest = messages?.[messages.length - 1];
  const ts = firstPositiveTimestamp(
    latest?.date,
    (latest as { timestamp?: number })?.timestamp,
    latest?.id
  );
  return ts > 0 ? ts : Date.now();
};

const getNormalizedSubscribedRooms = (subscribedRooms: unknown): string[] =>
  Array.isArray(subscribedRooms)
    ? subscribedRooms.filter((room): room is string => typeof room === 'string')
    : [];

// MUC JIDs always look like `<localpart>@conference.<host>`. Slice keys leaking
// into `state.rooms` (e.g. when persisted state was double-wrapped and keys like
// 'rooms', 'subscribedRooms', 'usersSet', 'pushSubscriptionStatus' got rehydrated
// as room entries) corrupt the rooms map. The persist transform filters them on
// rehydrate, but reducers can still write a non-JID key if upstream code passes
// a malformed object. Guard at reducer entry so corrupt state can't be created
// in-memory either - without this, the next persist round would re-serialize
// the bad keys and presence/MAM keep targeting them.
const isValidRoomJid = (jid: unknown): jid is string => {
  if (!isSafeKey(jid)) return false;
  if (!jid.includes('@')) return false;
  return true;
};

/**
 * Visits every stored copy of one message: the live copy in
 * state.rooms[jid].messages and, when a jump window is open on that room, the
 * window's separate copy. The window is a second list of the same messages, so
 * every reducer that mutates ONE message must go through this or the reader
 * sees stale edits/reactions/delivery state while away from the live tail.
 * `matches` is an id, or a predicate when a reducer also matches on xmppId.
 */
const forEachMessageCopy = (
  state: RoomMessagesState,
  jid: string,
  matches: string | ((message: IMessage) => boolean),
  fn: (message: IMessage) => void
) => {
  const pred =
    typeof matches === 'function'
      ? matches
      : (message: IMessage) => message.id === matches;
  const live = state.rooms[jid]?.messages;
  if (Array.isArray(live)) {
    for (const message of live) if (pred(message)) fn(message);
  }
  const win = state.jumpWindow;
  if (win && win.roomJID === jid && Array.isArray(win.messages)) {
    for (const message of win.messages) if (pred(message)) fn(message);
  }
};

const getMessageTimestampValue = (message: IMessage): number => {
  const hasExplicitTimestamp = Object.prototype.hasOwnProperty.call(
    message || {},
    'messageTimestampMs'
  );
  if (hasExplicitTimestamp) {
    return getTimestampFromUnknown((message as any)?.messageTimestampMs);
  }

  return (
    getTimestampFromUnknown(message?.date) ||
    getTimestampFromUnknown((message as any)?.timestamp) ||
    getTimestampFromUnknown((message as any)?.xmppId) ||
    getTimestampFromUnknown(message?.id)
  );
};

const getMessageKey = (message: IMessage): string =>
  String(message?.id || message?.xmppId || '');

const getMessageStableTieBreaker = (message: IMessage): string =>
  String(message?.xmppId || message?.id || '');

const compareMessageOrder = (a: IMessage, b: IMessage): number => {
  const tsA = getMessageTimestampValue(a);
  const tsB = getMessageTimestampValue(b);
  if (tsA !== tsB) {
    return tsA - tsB;
  }

  const pendingDelta =
    Number(Boolean(a?.pending)) - Number(Boolean(b?.pending));
  if (pendingDelta !== 0) {
    return pendingDelta;
  }

  const keyA = getMessageStableTieBreaker(a);
  const keyB = getMessageStableTieBreaker(b);
  if (keyA !== keyB) {
    return keyA.localeCompare(keyB);
  }

  return String(a?.body || '').localeCompare(String(b?.body || ''));
};

const enrichMessageAuthor = (
  message: IMessage,
  usersSet: Record<string, RoomMember>
): IMessage => {
  const name = resolveSenderDisplayName(message, usersSet);
  // Identity-preserving fast path: when the resolved name is already what the
  // message carries, return the same object so memoized message rows don't
  // re-render on every history merge.
  if (message.user && message.user.name === name) return message;
  return {
    ...message,
    user: {
      ...message.user,
      name,
    },
  };
};

// Cheap O(n) check so hot paths can skip a full O(n log n) re-sort when the
// transcript is already in order (the common case for live messages).
const isSortedByMessageOrder = (messages: IMessage[]): boolean => {
  for (let i = 1; i < messages.length; i++) {
    if (compareMessageOrder(messages[i - 1], messages[i]) > 0) return false;
  }
  return true;
};

const mergeRoomMessages = (
  existing: IMessage[],
  incoming: IMessage[],
  usersSet: Record<string, RoomMember>
): IMessage[] => {
  if (!incoming?.length) return existing || [];
  if (!existing?.length) {
    return incoming.map((message) => enrichMessageAuthor(message, usersSet));
  }

  const all = [...existing, ...incoming];

  const echoedClientIds = new Set<string>();
  all.forEach((message) => {
    if (message && !message.pending && message.xmppId) {
      echoedClientIds.add(String(message.xmppId));
    }
  });

  const byId = new Map<string, IMessage>();
  all.forEach((message) => {
    if (!message) return;
    if (message.pending && echoedClientIds.has(String(message.id))) return;
    const key = getMessageKey(message);
    if (!key) return;
    const enriched = enrichMessageAuthor(message, usersSet);
    // `activeMessage` is a purely client-side UI flag (stamped by the
    // setActiveMessage reducer to mark which message's thread is open) -
    // it is never present on a wire-parsed stanza. A background merge
    // (history catch-up, preload) can deliver a fresh copy of the same
    // message id with no `activeMessage` field at all; a blind overwrite
    // here would silently clear the flag and kick the user out of an
    // open thread. Carry it forward from whichever copy already has it.
    const previous = byId.get(key);
    if (previous?.activeMessage && enriched.activeMessage === undefined) {
      enriched.activeMessage = true;
    }
    byId.set(key, enriched);
  });

  // A persisted local call-log fallback (id "calllog-<callId>") and its
  // server MAM copy have different ids, so the byId pass keeps both - collapse
  // them into the canonical server entry.
  const merged = [...byId.values()];
  if (!isSortedByMessageOrder(merged)) {
    merged.sort(compareMessageOrder);
  }
  return collapseCallLogDuplicates(merged);
};

const normalizeDelimiterPosition = (
  messages: IMessage[],
  lastViewedTimestamp?: number
): IMessage[] => {
  const list = (messages || []).filter((msg) => msg?.id !== 'delimiter-new');
  const lastViewed = getTimestampFromUnknown(lastViewedTimestamp);

  if (lastViewed <= 0 || list.length === 0) {
    return list;
  }

  const firstUnreadIndex = list.findIndex((msg) => {
    if (!msg || msg.pending) return false;
    const ts = getMessageTimestampValue(msg);
    return ts > lastViewed;
  });

  if (firstUnreadIndex === -1) {
    return list;
  }

  const delimiter: IMessage = {
    id: 'delimiter-new',
    body: 'New Messages',
    date: new Date(lastViewed).toISOString(),
    roomJid: list[firstUnreadIndex]?.roomJid || '',
    user: {
      id: 'system',
      name: 'system',
      token: '',
      refreshToken: '',
    },
  } as IMessage;

  list.splice(firstUnreadIndex, 0, delimiter);
  return list;
};

export const addRoomViaApi = createAsyncThunk(
  'roomMessages/addRoomViaApi',
  async (
    { room, xmpp: _xmpp }: { room: IRoom; xmpp: XmppClient },
    { dispatch }
  ) => {
    if (!room || !room.jid) return;
    dispatch(roomsStore.actions.addRoomFromApi({ room }));
  }
);

// Shared by the updateRoom and updateRooms reducers so the batched form
// behaves identically to dispatching updateRoom once per room.
const applyRoomUpdate = (
  state: RoomMessagesState,
  jid: string,
  updates: Partial<IRoom>
) => {
  if (!isSafeKey(jid)) return;
  const existingRoom = state.rooms[jid];
  if (!existingRoom) return;

  const merged: IRoom = {
    ...existingRoom,
    ...updates,
  };

  if (typeof updates.usersCnt === 'number') {
    const incoming = updates.usersCnt;
    const newMembers = Array.isArray(updates.members)
      ? updates.members
      : existingRoom.members;
    const floor = Array.isArray(newMembers) ? newMembers.length : 0;
    merged.usersCnt = Math.max(incoming, floor);
  } else if (Array.isArray(updates.members)) {
    // A members-only refresh of a truncated big room (usersCnt > the first
    // page) must not collapse the true total to the page length.
    const prevMembers = Array.isArray(existingRoom.members)
      ? existingRoom.members.length
      : 0;
    const prevCnt =
      typeof existingRoom.usersCnt === 'number' ? existingRoom.usersCnt : 0;
    merged.usersCnt =
      prevCnt > prevMembers
        ? Math.max(prevCnt, updates.members.length)
        : updates.members.length;
  }
  if (
    jid === '__proto__' ||
    jid === 'constructor' ||
    jid === 'prototype'
  ) {
    return;
  }
  state.rooms[jid] = merged;
};

/**
 * True when moving a read/delivery watermark from `previous` to `next` would
 * take it backwards. Both positions are compared in the loaded list; when one
 * of them is not loaded, the time encoded in the ids decides. Unknown order
 * never blocks an update.
 */
const watermarkWouldRegress = (
  messages: readonly IMessage[],
  previous: string | undefined,
  next: string
): boolean => {
  if (!previous || previous === next) return false;
  const prevIndex = messages.findIndex((m) => m.id === previous);
  const nextIndex = messages.findIndex((m) => m.id === next);
  if (prevIndex !== -1 && nextIndex !== -1) return nextIndex < prevIndex;
  const prevTs = getTimestampFromId(previous);
  const nextTs = getTimestampFromId(next);
  return prevTs > 0 && nextTs > 0 && nextTs < prevTs;
};

const roomsStore = createSlice({
  name: 'roomMessages',
  initialState,
  reducers: {
    addRoom(state, action: PayloadAction<{ roomData: IRoom }>) {
      const { roomData } = action.payload;
      if (!isValidRoomJid(roomData?.jid)) return;
      const existing = state.rooms[roomData.jid];
      const incomingMessages = Array.isArray(roomData.messages)
        ? roomData.messages
        : [];
      const existingMessages = Array.isArray(existing?.messages)
        ? existing!.messages
        : [];
      const roomJid = roomData.jid;
      if (
        roomJid === '__proto__' ||
        roomJid === 'constructor' ||
        roomJid === 'prototype'
      ) {
        return;
      }
      state.rooms[roomJid] = {
        ...existing,
        ...roomData,
        title: roomData.title || existing?.title || roomData.title,
        usersCnt: (() => {
          if (Array.isArray(roomData.members)) {
            // /chats/my caps members (30) on big rooms but reports the true
            // total in usersCnt: never shrink the count to the page size.
            return typeof roomData.usersCnt === 'number' &&
              roomData.usersCnt > roomData.members.length
              ? roomData.usersCnt
              : roomData.members.length;
          }
          if (typeof roomData.usersCnt === 'number' && roomData.usersCnt > 0) {
            return roomData.usersCnt;
          }
          return existing?.usersCnt ?? roomData.usersCnt;
        })(),
        icon: roomData.icon ?? existing?.icon,
        messages:
          existingMessages.length > 0 ? existingMessages : incomingMessages,
        // See addRoomFromApi's identical line - same reasoning: a seed
        // used only while `messages` is empty, so take the freshest value
        // but never let a `roomData` with no `lastMessage` erase one that
        // was already there.
        lastMessage: roomData.lastMessage ?? existing?.lastMessage,
        unreadMessages:
          existing?.unreadMessages ?? roomData.unreadMessages ?? 0,
        lastViewedTimestamp:
          existing?.lastViewedTimestamp ?? roomData.lastViewedTimestamp ?? 0,
        unreadBaselineTimestamp:
          firstPositiveTimestamp(
            existing?.unreadBaselineTimestamp,
            existing?.lastViewedTimestamp,
            roomData.unreadBaselineTimestamp,
            roomData.lastViewedTimestamp
          ) ||
          resolveInitialUnreadBaseline(
            existingMessages.length > 0 ? existingMessages : incomingMessages
          ),
        composingList: existing?.composingList ?? roomData.composingList,
        composing: existing?.composing ?? roomData.composing,
        unreadCapped: existing?.unreadCapped ?? roomData.unreadCapped ?? false,
        historyPreloadState:
          existing?.historyPreloadState ??
          roomData.historyPreloadState ??
          'idle',
        messageStats: existing?.messageStats ?? roomData.messageStats,
        historyComplete: existing?.historyComplete ?? roomData.historyComplete,
      };
    },
    deleteRoom(state, action: PayloadAction<{ jid: string }>) {
      const { jid } = action.payload;
      if (!isSafeKey(jid)) return;
      if (state.rooms[jid]) {
        delete state.rooms[jid];
      }
      if (state.presenceByRoom?.[jid] !== undefined) {
        delete state.presenceByRoom[jid];
      }
      if (state.joiningRoomJID === jid) state.joiningRoomJID = null;
      if (state.pendingJump?.roomJID === jid) state.pendingJump = null;
      if (state.archivedMessage?.roomJID === jid) state.archivedMessage = null;
      if (state.jumpWindow?.roomJID === jid) state.jumpWindow = null;
      if (state.editAction?.roomJid === jid) {
        state.editAction = {
          isEdit: false,
          roomJid: '',
          messageId: '',
          text: '',
        };
      }
      if (state.subscribedRooms?.includes(jid)) {
        state.subscribedRooms = state.subscribedRooms.filter(
          (subscribedJid) => subscribedJid !== jid
        );
      }
      if (state.pushSubscriptionStatus?.[jid] !== undefined) {
        delete state.pushSubscriptionStatus[jid];
      }
      if (state.drafts?.[jid] !== undefined) {
        if (
          jid === '__proto__' ||
          jid === 'constructor' ||
          jid === 'prototype'
        ) {
          return;
        }
        delete state.drafts[jid];
      }
    },
    /**
     * Stores (or clears, when `text` is empty) one room's unsent composer
     * text. The composer debounces these, so this runs on a pause in typing
     * rather than per keystroke.
     */
    setRoomDraft(state, action: PayloadAction<{ jid: string; text: string }>) {
      const jid = action.payload?.jid;
      if (!isValidRoomJid(jid)) return;
      if (!state.drafts) state.drafts = {};

      const text = String(action.payload?.text ?? '').slice(
        0,
        MAX_DRAFT_LENGTH
      );

      if (!text) {
        if (
          jid === '__proto__' ||
          jid === 'constructor' ||
          jid === 'prototype'
        ) {
          return;
        }
        if (state.drafts[jid] !== undefined) delete state.drafts[jid];
        return;
      }
      // Unchanged text must not produce a new state object: the composer's
      // save path can legitimately re-submit the same string (a restore, a
      // re-render), and every state change here costs a persist write of
      // the whole rooms slice.
      if (state.drafts[jid] === text) return;

      // Key insertion order IS the recency order the cap below trims by, so
      // re-insert the room just typed in as the newest entry.
      if (
        jid === '__proto__' ||
        jid === 'constructor' ||
        jid === 'prototype'
      ) {
        return;
      }
      delete state.drafts[jid];
      state.drafts[jid] = text;

      const keys = Object.keys(state.drafts);
      if (keys.length > MAX_PERSISTED_DRAFTS) {
        keys
          .slice(0, keys.length - MAX_PERSISTED_DRAFTS)
          .forEach((stale) => delete state.drafts[stale]);
      }
    },
    /** Drops one room's draft: what sending a message does. */
    clearRoomDraft(state, action: PayloadAction<{ jid: string }>) {
      const jid = action.payload?.jid;
      if (!isSafeKey(jid) || !state.drafts) return;
      if (state.drafts[jid] !== undefined) delete state.drafts[jid];
    },
    updateRoom(
      state,
      action: PayloadAction<{ jid: string; updates: Partial<IRoom> }>
    ) {
      const { jid, updates } = action.payload;
      applyRoomUpdate(state, jid, updates);
    },
    // Batched form of updateRoom - one dispatch (and one Redux notification)
    // for many rooms instead of a dispatch-per-room loop. Used by
    // stanzaHandlers' onUserUpdate, which can touch every room a user is a
    // member of from a single headline stanza.
    updateRooms(
      state,
      action: PayloadAction<Array<{ jid: string; updates: Partial<IRoom> }>>
    ) {
      for (const { jid, updates } of action.payload) {
        applyRoomUpdate(state, jid, updates);
      }
    },
    setRoomMessages(
      state,
      action: PayloadAction<{ roomJID: string; messages: IMessage[] }>
    ) {
      const { roomJID, messages } = action.payload;
      if (isSafeKey(roomJID) && state.rooms[roomJID]) {
        const merged = mergeRoomMessages(
          stripCallSignals(state.rooms[roomJID].messages),
          stripCallSignals(messages),
          state.usersSet
        );
        const effectiveLastViewed =
          state.activeRoomJID === roomJID
            ? 0
            : state.rooms[roomJID].lastViewedTimestamp;
        if (
          roomJID === '__proto__' ||
          roomJID === 'constructor' ||
          roomJID === 'prototype'
        ) {
          return;
        }
        state.rooms[roomJID].messages = normalizeDelimiterPosition(
          merged,
          effectiveLastViewed
        );
      }
    },
    replaceRoomMessages(
      state,
      action: PayloadAction<{ roomJID: string; messages: IMessage[] }>
    ) {
      const { roomJID, messages } = action.payload;
      if (isSafeKey(roomJID) && state.rooms[roomJID]) {
        const enriched = stripCallSignals(messages).map((message) =>
          enrichMessageAuthor(message, state.usersSet)
        );
        const sorted = isSortedByMessageOrder(enriched)
          ? enriched
          : [...enriched].sort(compareMessageOrder);
        const effectiveLastViewed =
          state.activeRoomJID === roomJID
            ? 0
            : state.rooms[roomJID].lastViewedTimestamp;
        if (
          roomJID === '__proto__' ||
          roomJID === 'constructor' ||
          roomJID === 'prototype'
        ) {
          return;
        }
        state.rooms[roomJID].messages = normalizeDelimiterPosition(
          sorted,
          effectiveLastViewed
        );
      }
    },
    deleteRoomMessage(
      state,
      action: PayloadAction<{ roomJID: string; messageId: string }>
    ) {
      const { roomJID, messageId } = action.payload;
      if (!isSafeKey(roomJID)) return;
      // Tombstone the message instead of removing it so the bubble can
      // render a "deleted" placeholder and ordering / replies / quoting
      // stay intact. Edited in place so every copy (live + jump window)
      // gets the same treatment.
      forEachMessageCopy(state, roomJID, messageId, tombstoneMessage);
    },
    /**
     * Trust & Safety: a live moderation notice (see helpers/moderation.ts).
     * Applied in place to every matching copy, like `<replace>` and
     * `<delete>`; a notice that names a sender (and no message) applies to
     * all of that sender's messages in the room. Nothing is inserted, so a
     * notice never shows as a bubble or moves the unread count.
     */
    applyModerationNotice(state, action: PayloadAction<ModerationNotice>) {
      const notice = action.payload;
      if (!notice?.roomJID || !isSafeKey(notice.roomJID)) return;
      forEachMessageCopy(
        state,
        notice.roomJID,
        (message) => noticeTargets(message, notice),
        (message) =>
          applyModeration(message, notice.action, notice.category, notice.by, {
            maskName: notice.maskName,
          })
      );
    },
    /**
     * Trust & Safety `restore`: archive copies re-read after a restore notice
     * replace the stored copies of the same messages (and only those: nothing
     * is inserted, so no hole in the history is papered over). Client-side
     * state the archive does not carry (reactions, receipts, the open thread)
     * is kept.
     */
    refreshArchivedMessages(
      state,
      action: PayloadAction<{ roomJID: string; messages: IMessage[] }>
    ) {
      const { roomJID, messages } = action.payload;
      if (!isSafeKey(roomJID) || !Array.isArray(messages)) return;
      for (const incoming of messages) {
        if (!incoming?.id) continue;
        const fresh = enrichMessageAuthor(incoming, state.usersSet);
        forEachMessageCopy(state, roomJID, String(incoming.id), (message) => {
          const keep = {
            reaction: message.reaction,
            receivedBy: message.receivedBy,
            activeMessage: message.activeMessage,
            reply: message.reply,
            numberOfReplies: message.numberOfReplies,
            xmppId: message.xmppId,
          };
          for (const key of Object.keys(message)) {
            delete (message as unknown as Record<string, unknown>)[key];
          }
          Object.assign(message, fresh);
          for (const [key, value] of Object.entries(keep)) {
            if (value !== undefined && (message as any)[key] === undefined) {
              (message as any)[key] = value;
            }
          }
        });
      }
    },
    /**
     * Hard removal, unlike `deleteRoomMessage`'s tombstone. For optimistic
     * messages that never made it onto the wire: a failed upload has no
     * server-side counterpart, so leaving a "deleted message" placeholder
     * behind would be a lie - and leaving it pending is worse, it sits at
     * "sending..." forever.
     */
    removeRoomMessage(
      state,
      action: PayloadAction<{ roomJID: string; messageId: string }>
    ) {
      const { roomJID, messageId } = action.payload;
      if (!isSafeKey(roomJID)) return;
      if (state.rooms[roomJID]) {
        if (
          roomJID === '__proto__' ||
          roomJID === 'constructor' ||
          roomJID === 'prototype'
        ) {
          return;
        }
        state.rooms[roomJID].messages = state.rooms[roomJID].messages.filter(
          (message) => message.id !== messageId
        );
      }
      const win = state.jumpWindow;
      if (win && win.roomJID === roomJID) {
        win.messages = win.messages.filter(
          (message) => message.id !== messageId
        );
      }
    },
    setReactions: (
      state,
      action: PayloadAction<ReactionAction | undefined>
    ) => {
      const { roomJID, messageId, reactions, from, data } = action.payload;
      if (!isSafeKey(roomJID) || !from) return;
      const fromId = from.split('@')[0];
      // `fromId` becomes a property name on the message's reaction map.
      if (!isSafeKey(fromId)) return;

      forEachMessageCopy(state, roomJID, messageId, (message) => {
        if (!message.reaction) {
          message.reaction = {};
        }
        if (
          fromId === '__proto__' ||
          fromId === 'constructor' ||
          fromId === 'prototype'
        ) {
          return;
        }
        if (reactions.length === 0) {
          delete message.reaction[fromId];
        } else {
          message.reaction[fromId] = {
            emoji: reactions,
            data: data,
          };
        }
      });
    },
    // The send-failure watchdog gave up waiting for the MUC echo. This only
    // flips a DISPLAY flag - the message keeps its id and stays `pending`,
    // so a late echo still reconciles onto the same entry (addRoomMessage
    // clears `failed` there) instead of arriving as a second message.
    setMessageSendFailed(
      state,
      action: PayloadAction<{ roomJID: string; messageId: string }>
    ) {
      const { roomJID, messageId } = action.payload;
      // No entry means the user deleted it, or the echo already collapsed
      // it into the server copy - either way there is nothing to fail.
      forEachMessageCopy(
        state,
        roomJID,
        (msg) => msg.id === messageId || msg.xmppId === messageId,
        (message) => {
          if (message.pending === false) return;
          message.failed = true;
        }
      );
    },
    // The chat server bounced this message for good (the recipient is
    // suspended). The bounce names the recipient, not the room, so every
    // room is searched; it is rare and only touches our own pending sends.
    markMessageUndeliverable(
      state,
      action: PayloadAction<{
        messageId: string;
        reason: 'peer-suspended';
        roomJID?: string;
      }>
    ) {
      const { messageId, reason, roomJID } = action.payload;
      if (!messageId) return;
      const jids = roomJID ? [roomJID] : Object.keys(state.rooms);
      for (const jid of jids) {
        forEachMessageCopy(
          state,
          jid,
          (msg) => msg.id === messageId || msg.xmppId === messageId,
          (message) => {
            message.pending = false;
            message.failed = true;
            message.failedReason = reason;
          }
        );
      }
    },
    // Multi-file send in flight: replaces the optimistic attachment list
    // (per-file progress / failed state) and the message's sending flags.
    // Unlike addRoomMessage this never forces `pending`/`failed` back to a
    // fixed value, and it is a no-op once the message has been removed.
    setMediaUploadState(
      state,
      action: PayloadAction<{
        roomJID: string;
        messageId: string;
        attachments?: IAttachment[];
        pending?: boolean;
        failed?: boolean;
      }>
    ) {
      const { roomJID, messageId, attachments, pending, failed } = action.payload;
      forEachMessageCopy(
        state,
        roomJID,
        (msg) => msg.id === messageId || msg.xmppId === messageId,
        (message) => {
          if (attachments !== undefined) message.attachments = attachments;
          if (pending !== undefined) message.pending = pending;
          if (failed !== undefined) message.failed = failed;
        }
      );
    },

    confirmMessageDelivered(
      state,
      action: PayloadAction<{ roomJID: string; messageId: string }>
    ) {
      const { roomJID, messageId } = action.payload;
      forEachMessageCopy(
        state,
        roomJID,
        (msg) => msg.id === messageId || msg.xmppId === messageId,
        (message) => {
          message.pending = false;
          message.failed = false;
        }
      );
    },
    // Retry: put the message back into the sending state under its ORIGINAL
    // id, so the retry send and any late echo of the first attempt land on
    // the same entry.
    setMessageSendRetrying(
      state,
      action: PayloadAction<{ roomJID: string; messageId: string }>
    ) {
      const { roomJID, messageId } = action.payload;
      forEachMessageCopy(
        state,
        roomJID,
        (msg) => msg.id === messageId || msg.xmppId === messageId,
        (message) => {
          message.failed = false;
          message.pending = true;
        }
      );
    },
    setReceivedReceipt: (
      state,
      action: PayloadAction<{
        roomJID: string;
        messageId: string;
        fromXmppUsername: string;
        timestamp: number;
      }>
    ) => {
      const { roomJID, messageId, fromXmppUsername, timestamp } =
        action.payload;
      // Both keys become property names (room, then the receipt map): an
      // unsafe key must never reach the write, not even through a read that
      // resolves to Object.prototype.
      if (!isSafeKey(roomJID) || !isSafeKey(fromXmppUsername)) return;
      if (isReservedName(fromXmppUsername)) return;
      if (!state.rooms[roomJID]) return;

      state.rooms[roomJID].messages.forEach((message) => {
        if (message.id === messageId) {
          if (!message.receivedBy) {
            message.receivedBy = {};
          }
          if (
            fromXmppUsername === '__proto__' ||
            fromXmppUsername === 'constructor' ||
            fromXmppUsername === 'prototype'
          ) {
            return;
          }
          message.receivedBy[fromXmppUsername] = timestamp;
        }
      });
    },
    // Delivery watermark: the newest message `xmppUsername` has acknowledged
    // with a <received/>. A watermark can only move forward, so an older
    // receipt arriving late is ignored when both positions are loaded.
    setReceivedWatermark: (
      state,
      action: PayloadAction<{
        roomJID: string;
        xmppUsername: string;
        messageId: string;
      }>
    ) => {
      const { roomJID, xmppUsername, messageId } = action.payload;
      if (!isSafeKey(roomJID) || !isSafeKey(xmppUsername)) return;
      if (isReservedName(xmppUsername)) return;
      if (!messageId || !state.rooms[roomJID]) return;
      if (
        xmppUsername === '__proto__' ||
        xmppUsername === 'constructor' ||
        xmppUsername === 'prototype'
      ) {
        return;
      }
      const room = state.rooms[roomJID];
      if (
        watermarkWouldRegress(
          room.messages,
          room.lastReceivedByUser?.[xmppUsername],
          messageId
        )
      ) {
        return;
      }
      if (!room.lastReceivedByUser) {
        room.lastReceivedByUser = {};
      }
      room.lastReceivedByUser[xmppUsername] = messageId;
    },
    setDisplayedMarker: (
      state,
      action: PayloadAction<{
        roomJID: string;
        xmppUsername: string;
        messageId: string;
      }>
    ) => {
      const { roomJID, xmppUsername, messageId } = action.payload;
      if (!isSafeKey(roomJID) || !isSafeKey(xmppUsername)) return;
      if (isReservedName(xmppUsername)) return;
      if (!state.rooms[roomJID]) return;

      if (
        roomJID === '__proto__' ||
        roomJID === 'constructor' ||
        roomJID === 'prototype'
      ) {
        return;
      }
      if (!state.rooms[roomJID].lastDisplayedByUser) {
        state.rooms[roomJID].lastDisplayedByUser = {};
      }
      if (
        xmppUsername === '__proto__' ||
        xmppUsername === 'constructor' ||
        xmppUsername === 'prototype'
      ) {
        return;
      }
      if (
        watermarkWouldRegress(
          state.rooms[roomJID].messages,
          state.rooms[roomJID].lastDisplayedByUser[xmppUsername],
          messageId
        )
      ) {
        return;
      }
      state.rooms[roomJID].lastDisplayedByUser[xmppUsername] = messageId;
    },
    setEditAction: (state, action: PayloadAction<EditAction | undefined>) => {
      const { isEdit } = action.payload;
      if (isEdit) {
        state.editAction = action.payload;
      } else {
        state.editAction = {
          isEdit: false,
          roomJid: '',
          messageId: '',
          text: '',
        };
      }
    },
    // Shared by two callers that must agree on the result: the optimistic
    // apply in useSendMessage (fired the moment the author confirms an
    // edit) and the server echo (onEditMessage in stanzaHandlers.ts). Both
    // just set body/isEdited unconditionally, which is what makes a
    // same-text echo a no-op and a different-text echo (another client's
    // edit won the race) simply win - there is no "already edited" branch
    // to get out of sync.
    editRoomMessage(
      state,
      action: PayloadAction<{
        roomJID: string;
        messageId: string;
        text: string;
        // Defaults to true (a genuine edit). The optimistic-apply rollback
        // in useSendMessage passes the pre-edit value back through here so
        // a message that was already edited before this attempt doesn't
        // lose its "edited" label when the failed attempt is undone.
        isEdited?: boolean;
        // What the server's relay of the edit says about the translations
        // of the new text: they came with it (mod_edit, sync mode), or they
        // follow as a <translation-update/> (async mode).
        translations?: TranslationObject;
        translationPending?: boolean;
        receivedAt?: number;
      }>
    ) {
      const {
        roomJID,
        messageId,
        text,
        isEdited = true,
        translations,
        translationPending,
        receivedAt,
      } = action.payload;
      forEachMessageCopy(state, roomJID, messageId, (message) => {
        message.body = text;
        message.isEdited = isEdited;
        // The cached translation was computed for the OLD body, so a stale
        // entry would render as if it were a translation of text that no
        // longer exists: only what the edit brings counts. Without anything
        // (the optimistic apply, an older server, a failed translation) the
        // reader sees the plain (correct) new body. `translations` is
        // deliberately not persisted and re-syncs from the server on room
        // open (see PERSISTED_MESSAGE_FIELDS in roomStore/index.ts).
        if (translations) {
          message.translations = translations;
        } else {
          delete message.translations;
        }
        message.translationPending = !translations && !!translationPending;
        if (message.translationPending) {
          message.translationPendingSince = receivedAt;
        } else {
          delete message.translationPendingSince;
        }
      });
    },
    // Caches a single on-demand translation (manual mode's "Translate"
    // click, see MessageTranslate.tsx) onto the message it belongs to,
    // keyed by whatever locale string the translate service echoed back
    // (a full regional tag like "fr-CA", matching what getDataFromXml
    // already keys server-attached translations by). Landing it in the
    // store rather than component state means:
    //  - a second click on the same message is free, even after the
    //    bubble unmounted and remounted (long rooms remount bubbles on
    //    scroll, wiping any local useState);
    //  - 'auto' mode (useMessageTranslation) sees it too, since it just
    //    reads message.translations - no separate cache to keep in sync.
    // Deliberately not persisted (see PERSISTED_MESSAGE_FIELDS in
    // roomStore/index.ts) for the same reason editRoomMessage above drops
    // `translations` on an edit: a stale fetched entry is worse than
    // re-fetching, and it re-syncs from the server on room open anyway.
    setMessageTranslation(
      state,
      action: PayloadAction<{
        roomJID: string;
        messageId: string;
        locale: string;
        entry: Translation;
      }>
    ) {
      const { roomJID, messageId, locale, entry } = action.payload;
      if (!isSafeKey(locale)) return;
      forEachMessageCopy(state, roomJID, messageId, (message) => {
        if (!message.translations) message.translations = {};
        if (
          locale === '__proto__' ||
          locale === 'constructor' ||
          locale === 'prototype'
        ) {
          return;
        }
        message.translations[locale] = entry;
      });
    },
    // mod_translate's on_demand mode: a translation was asked for and its
    // answer goes through applyTranslationUpdate, which clears the mark.
    // Until then the bubble shows "Translating…" (resolveMessageTranslation
    // reads translationPending/translationPendingSince).
    markTranslationRequested(
      state,
      action: PayloadAction<{ roomJID: string; messageId: string; since: number }>
    ) {
      const { roomJID, messageId, since } = action.payload;
      if (!isSafeKey(roomJID)) return;
      forEachMessageCopy(state, roomJID, messageId, (message) => {
        message.translationPending = true;
        message.translationPendingSince = since;
      });
    },
    applyTranslationUpdate(
      state,
      action: PayloadAction<{
        roomJID: string;
        ids: string[];
        translations?: TranslationObject;
      }>
    ) {
      const { roomJID, ids, translations } = action.payload;
      if (!isSafeKey(roomJID) || !Array.isArray(ids) || !ids.length) return;
      forEachMessageCopy(
        state,
        roomJID,
        (message) =>
          ids.includes(String(message.id)) ||
          (!!message.xmppId && ids.includes(String(message.xmppId))),
        (message) => {
          if (translations) message.translations = translations;
          message.translationPending = false;
        }
      );
    },
    addRoomMessage(state, action: PayloadAction<AddRoomMessageAction>) {
      const { roomJID, message, start } = action.payload;

      if (!isSafeKey(roomJID)) return;
      // A message moderation hid has no body but still holds its place.
      if (!message?.body && !(message as IMessage)?.moderation) return;
      // Call signaling broadcasts ("call-token", "call-state", etc.)
      // sometimes slip past the live XMPP filter (e.g. MAM history,
      // mucsub catch-up) - drop them here so they never land in the
      // transcript or the sidebar "last message" preview.
      if (isCallSignalMessage(message)) return;

      const roomMessages = state.rooms[roomJID]?.messages;

      const roomsExist = Object.keys(state.rooms).length > 0;

      const roomExist = !!state?.rooms[roomJID];
      if (!roomsExist || !roomExist) {
        return;
      }

      if (!roomMessages) {
        if (
          roomJID === '__proto__' ||
          roomJID === 'constructor' ||
          roomJID === 'prototype'
        ) {
          return;
        }
        state.rooms[roomJID].messages = [];
      }

      // Collapse multiple call-state events for the same call into a single
      // log entry. Sources: the client-side fallback written at hangup (id
      // "calllog-<callId>", exists only locally) and the server broadcast(s),
      // which can fire once per participant leaving (earlier ones carry a
      // partial durationMs). Rules:
      //  - the SERVER copy is canonical for identity (id/date/xmppId): its
      //    archive id is what MAM and the catch-up anchor return later, so
      //    keeping a local "calllog-" id around breaks anchor matching and
      //    duplicates the entry on the next history merge;
      //  - an explicit server outcome wins for display. When neither has one,
      //    the longest duration wins.
      const incomingCallLog = (message as IMessage).callLog;
      if (incomingCallLog?.callId) {
        const list = state.rooms[roomJID].messages;
        const existingCallIdx = list.findIndex(
          (msg) => msg.callLog?.callId === incomingCallLog.callId
        );
        if (existingCallIdx !== -1) {
          const existing = list[existingCallIdx];
          const merged = mergeCallLogEntries(existing, message as IMessage);
          if (merged !== existing) {
            list[existingCallIdx] = merged;
          }
          const win = state.jumpWindow;
          if (win && win.roomJID === roomJID) {
            const wi = win.messages.findIndex(
              (msg) => msg.callLog?.callId === incomingCallLog.callId
            );
            if (wi !== -1) {
              const wExisting = win.messages[wi];
              const wMerged = mergeCallLogEntries(
                wExisting,
                message as IMessage
              );
              if (wMerged !== wExisting) win.messages[wi] = wMerged;
            }
          }
          return;
        }
      }

      const existingIndex = roomMessages.findIndex(
        (msg) =>
          msg.id === message.id ||
          (message.xmppId && msg.id === message.xmppId) ||
          (msg.xmppId && msg.xmppId === message.id)
      );
      if (existingIndex !== -1) {
        // `failed: false` alongside `pending: false`: the echo IS the
        // server's acceptance, and it can arrive after the send-failure
        // watchdog already gave up (slow network, a long message behind a
        // burst). The server's word always wins over our timeout, and
        // because the echo carries the same client id it lands on this
        // existing entry - the sender sees one message that flips from
        // "not delivered" back to sent, never a second copy.
        roomMessages[existingIndex] = deepMerge(
          { ...roomMessages[existingIndex] },
          { ...message, pending: false, failed: false }
        );
        // Same reconciliation on the jump window's copy, so a message the
        // reader is looking at there flips from "sending" to delivered too.
        const win = state.jumpWindow;
        if (win && win.roomJID === roomJID) {
          const wi = win.messages.findIndex(
            (msg) =>
              msg.id === message.id ||
              (message.xmppId && msg.id === message.xmppId) ||
              (msg.xmppId && msg.xmppId === message.id)
          );
          if (wi !== -1) {
            win.messages[wi] = deepMerge(
              { ...win.messages[wi] },
              { ...message, pending: false, failed: false }
            );
          }
        }
        return;
      }

      // Run the full author-resolution pipeline so newly-arrived messages honor
      // the sender's <data fullName>/senderFirstName/senderLastName attrs from the
      // stanza (bots + regular users both emit those). Previously we only used
      // createUserNameFromSetUser here, which returns the literal "Deleted User"
      // string the instant usersSet doesn't yet know the sender - precisely the
      // case for live bot messages that arrive before usersSet is hydrated.
      const enriched = enrichMessageAuthor(message as IMessage, state.usersSet);
      const updMessage = {
        ...enriched,
        user: {
          // Keep photoURL etc. from the incoming message, but use enriched `name`.
          ...message.user,
          ...enriched.user,
        },
      };

      if (roomMessages.length === 0 || start) {
        const index = roomMessages.findIndex(
          (msg) => msg.id === message.xmppId || msg.id === message.id
        );
        if (index !== -1) {
          roomMessages[index] = {
            ...updMessage,
            id: updMessage.id,
            pending: false,
            failed: false,
          };
        } else {
          roomMessages.unshift(updMessage);
        }
      } else {
        const lastViewedTimestamp = state.rooms[roomJID].lastViewedTimestamp
          ? new Date(state.rooms[roomJID].lastViewedTimestamp)
          : null;

        insertMessageWithDelimiter(
          roomMessages,
          updMessage,
          lastViewedTimestamp
        );
      }

      // A reader parked at the LIVE END of a jump window (hasNewer false: the
      // window already reaches the tail) must see what arrives next, or the
      // window would silently go stale while the live list moves on. The
      // message is by definition the newest, so it is appended as-is (the
      // window's id-based sort is not safe for client-uuid ids). While
      // hasNewer is true the window is not adjacent to the tail, and the
      // message must wait in room.messages until the reader returns to live.
      const winForNew = state.jumpWindow;
      if (
        winForNew &&
        winForNew.roomJID === roomJID &&
        !winForNew.hasNewer &&
        !start &&
        winForNew.messages.length > 0 &&
        !winForNew.messages.some(
          (msg) =>
            msg.id === updMessage.id ||
            (updMessage.xmppId && msg.id === updMessage.xmppId) ||
            (msg.xmppId && msg.xmppId === updMessage.id)
        )
      ) {
        winForNew.messages.push({ ...updMessage });
        if (winForNew.messages.length > JUMP_WINDOW_MAX_MESSAGES) {
          winForNew.messages = winForNew.messages.slice(
            -JUMP_WINDOW_MAX_MESSAGES
          );
          const oldest = Number(winForNew.messages[0].id);
          winForNew.olderCursor = Number.isFinite(oldest)
            ? oldest
            : winForNew.olderCursor;
          winForNew.hasOlder = true;
        }
      }

      // insertMessageWithDelimiter already places the message in order, so a
      // full O(n log n) re-sort is only needed when something is actually out
      // of order (rare: e.g. server echo with a corrected archive id).
      const currentMessages = state.rooms[roomJID].messages;
      const ordered = isSortedByMessageOrder(currentMessages)
        ? currentMessages
        : [...currentMessages].sort(compareMessageOrder);
      if (
        roomJID === '__proto__' ||
        roomJID === 'constructor' ||
        roomJID === 'prototype'
      ) {
        return;
      }
      state.rooms[roomJID].messages = normalizeDelimiterPosition(
        ordered,
        state.activeRoomJID === roomJID
          ? 0
          : state.rooms[roomJID].lastViewedTimestamp
      );
    },
    deleteAllRooms(state) {
      state.rooms = {};
      state.drafts = {};
    },
    insertUsers(state, action: PayloadAction<{ newUsers: RoomMember[] }>) {
      const { newUsers } = action.payload;
      if (!newUsers || newUsers.length === 0) return;

      // Detect whether this batch actually changes any display name before
      // walking every message of every room below (that walk is
      // O(rooms x messages) through the Immer draft and insertUsers fires
      // once per stanza on the hot path). If every user is already cached
      // with the same name fields, messages were already enriched on insert
      // and the walk can't change anything.
      let hasNameChanges = false;
      let addedUsers = false;
      newUsers.forEach((user) => {
        // xmppUsername is a property name on usersSet.
        if (!isSafeKey(user?.xmppUsername)) return;
        const existing = state.usersSet[user.xmppUsername];
        if (!existing) addedUsers = true;
        if (
          !existing ||
          existing.firstName !== user.firstName ||
          existing.lastName !== user.lastName
        ) {
          hasNameChanges = true;
        }
        const memberKey = user.xmppUsername;
        if (
          memberKey === '__proto__' ||
          memberKey === 'constructor' ||
          memberKey === 'prototype'
        ) {
          return;
        }
        state.usersSet[memberKey] = user;
      });
      if (addedUsers) capUsersSet(state.usersSet);
      if (!hasNameChanges) return;

      const updatedUsernames = new Set(newUsers.map((u) => u.xmppUsername));
      Object.values(state.rooms).forEach((room) => {
        room.messages.forEach((message) => {
          const msgUserLocal = message.user?.id?.split('@')[0] ?? '';
          const rawId = message.user?.id ?? '';
          const matched =
            (msgUserLocal && state.usersSet[msgUserLocal]) ||
            (rawId && state.usersSet[rawId]) ||
            null;

          // Upgrade the rendered name when:
          //  (a) this is one of the newly-inserted users, OR
          //  (b) the message was previously stamped with "Deleted User" (or, same
          //      idea, a raw opaque xmpp id baked in as the name - see
          //      isOpaqueXmppUserId) and we now have an identity we can use (either
          //      from usersSet or from in-message <data> fullName fields) - fixes
          //      the sticky-"Deleted User"/sticky-raw-id bug users hit after an
          //      ai-service bot restart, or right after a brand-new user's first
          //      message, respectively.
          const currentMessageName = String(message.user?.name || '');
          const stale =
            currentMessageName === 'Deleted User' ||
            isOpaqueXmppUserId(currentMessageName);
          const isTargetedUpdate =
            updatedUsernames.has(msgUserLocal) || updatedUsernames.has(rawId);
          if (!isTargetedUpdate && !stale) return;

          if (matched) {
            const upgraded =
              createUserNameFromSetUser(state.usersSet, msgUserLocal) ||
              createUserNameFromSetUser(state.usersSet, rawId);
            // createUserNameFromSetUser falls back to echoing the lookup key
            // back when the matched usersSet entry has no firstName/lastName
            // (a real hit, but a nameless one - e.g. a profile that hasn't
            // finished populating for a brand-new user). Treating that echo
            // as a genuine "upgrade" used to overwrite an already-good name
            // (resolved from the message's own <data> fields at insert time)
            // with the raw xmpp id, and it would keep doing so on every later
            // insertUsers call for this sender until a reload rebuilt
            // usersSet from scratch. Only accept it when it's an actual name.
            const isRealName =
              !!upgraded &&
              upgraded !== 'Deleted User' &&
              upgraded !== msgUserLocal &&
              upgraded !== rawId;
            if (isRealName) {
              message.user = { ...message.user, name: upgraded };
              return;
            }
          }
          if (stale) {
            // Try the in-message <data> fullName fields as a last resort so old
            // messages that landed before usersSet hydrated stop displaying
            // "Deleted User" even when no API lookup ever succeeds.
            const dataFull = String((message as any)?.fullName || '').trim();
            const dataFirst = String(
              (message as any)?.senderFirstName || ''
            ).trim();
            const dataLast = String(
              (message as any)?.senderLastName || ''
            ).trim();
            const fromData = dataFull || `${dataFirst} ${dataLast}`.trim();
            if (fromData) {
              message.user = { ...message.user, name: fromData };
            }
          }
        });
      });
    },
    setComposing(
      state,
      action: PayloadAction<{
        chatJID: string;
        composing: boolean;
        composingList?: string[];
      }>
    ) {
      const { chatJID, composing, composingList } = action.payload;
      if (!isSafeKey(chatJID) || !state.rooms[chatJID]) {
        return;
      }
      if (
        chatJID === '__proto__' ||
        chatJID === 'constructor' ||
        chatJID === 'prototype'
      ) {
        return;
      }
      state.rooms[chatJID].composing = composing;
      state.rooms[chatJID].composingList = composingList;
    },
    setIsLoading: (
      state,
      action: PayloadAction<{
        chatJID?: string;
        loading: boolean;
        loadingText?: string;
      }>
    ) => {
      const { chatJID, loading, loadingText } = action.payload;
      if (isSafeKey(chatJID) && state.rooms?.[chatJID]) {
        if (
          chatJID === '__proto__' ||
          chatJID === 'constructor' ||
          chatJID === 'prototype'
        ) {
          return;
        }
        state.rooms[chatJID].isLoading = loading;
      }
      if (!chatJID) {
        state.isLoading = loading;
      }
      if (Object.prototype.hasOwnProperty.call(action.payload, 'loadingText')) {
        state.loadingText = loadingText;
      }
    },
    setLastViewedTimestamp: (
      state,
      action: PayloadAction<{ chatJID: string; timestamp: number }>
    ) => {
      const { chatJID, timestamp } = action.payload;
      if (isSafeKey(chatJID) && state.rooms[chatJID]) {
        const previousLastViewed = getTimestampFromUnknown(
          state.rooms[chatJID].lastViewedTimestamp
        );
        const baseline = getTimestampFromUnknown(
          state.rooms[chatJID].unreadBaselineTimestamp
        );
        const normalizedTimestamp = getTimestampFromUnknown(timestamp);
        if (
          chatJID === '__proto__' ||
          chatJID === 'constructor' ||
          chatJID === 'prototype'
        ) {
          return;
        }
        state.rooms[chatJID].lastViewedTimestamp = normalizedTimestamp;
        const isEnteringActive = state.activeRoomJID === chatJID;
        if (isEnteringActive) {
          state.rooms[chatJID].unreadMessages = 0;
          state.rooms[chatJID].apiUnreadCount = undefined;
          state.rooms[chatJID].apiUnreadSeededAt = undefined;
        }
        const delimiterCutoff = isEnteringActive
          ? previousLastViewed > 0
            ? previousLastViewed
            : baseline
          : normalizedTimestamp;
        state.rooms[chatJID].messages = normalizeDelimiterPosition(
          state.rooms[chatJID].messages,
          delimiterCutoff
        );
        state.rooms[chatJID].unreadCapped = false;
      }
    },
    // Marks the outcome of one rooms-fetch attempt. Dispatched from
    // useChatWrapperInit exactly where it already decides an attempt is
    // done: on success (alongside setInited(true)) and on failure (the init
    // catch blocks). See the `roomsLoadedOnce`/`roomsLoadError` field
    // comments above for what each one means.
    requestJumpToMessage: (
      state,
      action: PayloadAction<{
        roomJID: string;
        ids: string[];
        createdAt?: string;
        body?: string;
        preview?: ArchivedMessage;
      }>
    ) => {
      const ids = action.payload.ids.filter(Boolean);
      const canMatchByContent = Boolean(
        action.payload.createdAt && action.payload.body
      );
      if (!action.payload.roomJID || (ids.length === 0 && !canMatchByContent)) {
        return;
      }
      state.pendingJump = {
        roomJID: action.payload.roomJID,
        ids,
        createdAt: action.payload.createdAt,
        body: action.payload.body,
        preview: action.payload.preview,
        at: Date.now(),
      };
    },
    clearPendingJump: (state) => {
      state.pendingJump = null;
    },
    showArchivedMessage: (state, action: PayloadAction<ArchivedMessage>) => {
      state.archivedMessage = action.payload;
    },
    clearArchivedMessage: (state) => {
      state.archivedMessage = null;
    },
    setJumpWindow: (state, action: PayloadAction<JumpWindow>) => {
      state.jumpWindow = {
        ...action.payload,
        messages: mergeWindowMessages(action.payload.messages, []),
      };
    },
    prependJumpWindowMessages: (
      state,
      action: PayloadAction<{
        roomJID: string;
        messages: IMessage[];
        olderCursor: number | null;
        hasOlder: boolean;
      }>
    ) => {
      const win = state.jumpWindow;
      if (!win || win.roomJID !== action.payload.roomJID) return;
      win.messages = mergeWindowMessages(action.payload.messages, win.messages);
      win.olderCursor = action.payload.olderCursor;
      win.hasOlder = action.payload.hasOlder;
      if (win.messages.length > JUMP_WINDOW_MAX_MESSAGES) {
        // Reader is going up: drop the far (newest) side and page it again if
        // they come back down.
        win.messages = win.messages.slice(0, JUMP_WINDOW_MAX_MESSAGES);
        const newest = Number(win.messages[win.messages.length - 1].id);
        win.newerCursor = Number.isFinite(newest) ? newest : win.newerCursor;
        win.hasNewer = true;
      }
    },
    appendJumpWindowMessages: (
      state,
      action: PayloadAction<{
        roomJID: string;
        messages: IMessage[];
        newerCursor: number | null;
        hasNewer: boolean;
      }>
    ) => {
      const win = state.jumpWindow;
      if (!win || win.roomJID !== action.payload.roomJID) return;
      win.messages = mergeWindowMessages(win.messages, action.payload.messages);
      win.newerCursor = action.payload.newerCursor;
      win.hasNewer = action.payload.hasNewer;
      if (win.messages.length > JUMP_WINDOW_MAX_MESSAGES) {
        win.messages = win.messages.slice(-JUMP_WINDOW_MAX_MESSAGES);
        const oldest = Number(win.messages[0].id);
        win.olderCursor = Number.isFinite(oldest) ? oldest : win.olderCursor;
        win.hasOlder = true;
      }
    },
    clearJumpWindow: (state) => {
      state.jumpWindow = null;
    },
    setJoiningRoom: (state, action: PayloadAction<string>) => {
      state.joiningRoomJID = action.payload || null;
    },
    // Only clears when it still names that room, so a slow retry loop for a
    // room the user already left cannot wipe the join of the current one.
    clearJoiningRoom: (state, action: PayloadAction<string>) => {
      if (state.joiningRoomJID === action.payload) state.joiningRoomJID = null;
    },
    setRoomsLoadResolved: (
      state,
      action: PayloadAction<{ success: boolean }>
    ) => {
      state.roomsLoadedOnce = true;
      state.roomsLoadError = !action.payload.success;
    },
    setRoomRole: (
      state,
      action: PayloadAction<{ chatJID: string; role: string }>
    ) => {
      const { chatJID, role } = action.payload;
      if (isSafeKey(chatJID) && state.rooms[chatJID]) {
        if (
          chatJID === '__proto__' ||
          chatJID === 'constructor' ||
          chatJID === 'prototype'
        ) {
          return;
        }
        state.rooms[chatJID].role = role;
      }
    },
    setRoomNoMessages: (
      state,
      action: PayloadAction<{ value: boolean; chatJID?: string }>
    ) => {
      const { value, chatJID } = action.payload;
      if (isSafeKey(chatJID) && state.rooms[chatJID]) {
        if (
          chatJID === '__proto__' ||
          chatJID === 'constructor' ||
          chatJID === 'prototype'
        ) {
          return;
        }
        state.rooms[chatJID].noMessages = value;
      }
    },
    setCurrentRoom: (
      state,
      action: PayloadAction<{ roomJID: string | null }>
    ) => {
      const { roomJID } = action.payload;
      if (roomJID !== null && !isSafeKey(roomJID)) return;
      state.activeRoomJID = roomJID;
      // Opening a room reads it: the server's earlier unread count no longer
      // applies (the unread middleware would otherwise bring it back the
      // moment the user leaves the room again).
      if (roomJID && state.rooms[roomJID]?.apiUnreadCount !== undefined) {
        if (
          roomJID === '__proto__' ||
          roomJID === 'constructor' ||
          roomJID === 'prototype'
        ) {
          return;
        }
        state.rooms[roomJID].apiUnreadCount = undefined;
        state.rooms[roomJID].apiUnreadSeededAt = undefined;
      }
    },
    setMemberOnline: (
      state,
      action: PayloadAction<{ roomJID: string; xmppUsername: string }>
    ) => {
      const { roomJID, xmppUsername } = action.payload;
      if (!isSafeKey(roomJID) || !xmppUsername) return;
      if (
        roomJID === '__proto__' ||
        roomJID === 'constructor' ||
        roomJID === 'prototype'
      ) {
        return;
      }
      const list =
        state.presenceByRoom[roomJID] ?? (state.presenceByRoom[roomJID] = []);
      if (!list.includes(xmppUsername)) list.push(xmppUsername);
    },
    setMemberOffline: (
      state,
      action: PayloadAction<{ roomJID: string; xmppUsername: string }>
    ) => {
      const { roomJID, xmppUsername } = action.payload;
      if (!isSafeKey(roomJID)) return;
      const list = state.presenceByRoom[roomJID];
      if (list) {
        if (
          roomJID === '__proto__' ||
          roomJID === 'constructor' ||
          roomJID === 'prototype'
        ) {
          return;
        }
        state.presenceByRoom[roomJID] = list.filter((u) => u !== xmppUsername);
      }
    },
    setChatUiVisible: (state, action: PayloadAction<boolean>) => {
      state.isChatUiVisible = action.payload;
    },
    setLogoutState: (state) => {
      state.rooms = {};
      state.activeRoomJID = null;
      state.isChatUiVisible = false;
      state.isLoading = false;
      state.usersSet = {};
      state.presenceByRoom = {};
      // Half-typed messages are user content: logging out must not leave
      // them behind for whoever logs in next.
      state.drafts = {};
      state.jumpWindow = null;
      // Reset the rooms-load latch: without this, the second login of a
      // session would see roomsLoadedOnce still true from the first one and
      // show the "No room" CTA immediately, before the new account's own
      // fetch even starts.
      state.roomsLoadedOnce = false;
      state.roomsLoadError = false;
    },
    setActiveMessage: (
      state,
      action: PayloadAction<{ id: string; chatJID: string }>
    ) => {
      const { id, chatJID } = action.payload;
      if (!isSafeKey(chatJID) || !state.rooms[chatJID]) return;

      const flag = (message: IMessage) => {
        message.activeMessage = message.id === id;
      };
      state.rooms[chatJID].messages.forEach(flag);
      if (state.jumpWindow?.roomJID === chatJID) {
        state.jumpWindow.messages.forEach(flag);
      }
    },
    setCloseActiveMessage: (
      state,
      action: PayloadAction<{ chatJID: string }>
    ) => {
      const { chatJID } = action.payload;
      if (!isSafeKey(chatJID) || !state.rooms[chatJID]) return;

      state.rooms[chatJID].messages.forEach((message) => {
        message.activeMessage = false;
      });
      if (state.jumpWindow?.roomJID === chatJID) {
        state.jumpWindow.messages.forEach((message) => {
          message.activeMessage = false;
        });
      }
    },
    addRoomFromApi: (state, action: PayloadAction<{ room: IRoom }>) => {
      const { room } = action.payload;
      if (!isValidRoomJid(room?.jid)) return;
      const existing = state.rooms[room.jid];
      const incomingMessages = Array.isArray(room.messages)
        ? room.messages
        : [];
      const existingMessages = Array.isArray(existing?.messages)
        ? existing!.messages
        : [];
      const roomJid = room.jid;
      if (
        roomJid === '__proto__' ||
        roomJid === 'constructor' ||
        roomJid === 'prototype'
      ) {
        return;
      }
      state.rooms[roomJid] = {
        ...existing,
        ...room,
        title: room.title || existing?.title || room.title,
        usersCnt: (() => {
          if (Array.isArray(room.members)) {
            // /chats/my caps members (30) on big rooms but reports the true
            // total in usersCnt: never shrink the count to the page size.
            return typeof room.usersCnt === 'number' &&
              room.usersCnt > room.members.length
              ? room.usersCnt
              : room.members.length;
          }
          if (typeof room.usersCnt === 'number' && room.usersCnt > 0) {
            return room.usersCnt;
          }
          return existing?.usersCnt ?? room.usersCnt;
        })(),
        icon: room.icon ?? existing?.icon,
        messages:
          existingMessages.length > 0 ? existingMessages : incomingMessages,
        // A seed for the room-list preview, used only while `messages` is
        // empty (see ChatRoomItem) - so it is safe to just take the
        // freshest API value here. Falling back to `existing?.lastMessage`
        // (rather than letting `...room` write `undefined` over it) matters
        // because this reducer runs on every /chats/my refresh: a refresh
        // that doesn't carry `lastMessage` (prod, or a stripped-down
        // response) must not erase one a previous, richer response already
        // set.
        lastMessage: room.lastMessage ?? existing?.lastMessage,
        unreadMessages: existing?.unreadMessages ?? room.unreadMessages ?? 0,
        // Server-reported unread: the freshest API value wins while the
        // user is not looking at the room; one being read right now keeps
        // none (see setCurrentRoom). Absent from the response = keep what
        // an earlier, richer response set.
        ...(state.activeRoomJID === room.jid && state.isChatUiVisible
          ? { apiUnreadCount: undefined, apiUnreadSeededAt: undefined }
          : room.apiUnreadCount !== undefined
            ? {
                apiUnreadCount: room.apiUnreadCount,
                apiUnreadSeededAt: room.apiUnreadSeededAt ?? Date.now(),
              }
            : {
                apiUnreadCount: existing?.apiUnreadCount,
                apiUnreadSeededAt: existing?.apiUnreadSeededAt,
              }),
        lastViewedTimestamp:
          existing?.lastViewedTimestamp ?? room.lastViewedTimestamp ?? 0,
        unreadBaselineTimestamp:
          firstPositiveTimestamp(
            existing?.unreadBaselineTimestamp,
            existing?.lastViewedTimestamp,
            room.unreadBaselineTimestamp,
            room.lastViewedTimestamp
          ) ||
          resolveInitialUnreadBaseline(
            existingMessages.length > 0 ? existingMessages : incomingMessages
          ),
        composingList: existing?.composingList ?? room.composingList,
        composing: existing?.composing ?? room.composing,
        unreadCapped: existing?.unreadCapped ?? room.unreadCapped ?? false,
        historyPreloadState:
          existing?.historyPreloadState ?? room.historyPreloadState ?? 'idle',
        messageStats: existing?.messageStats ?? room.messageStats,
        historyComplete: existing?.historyComplete ?? room.historyComplete,
      };
    },
    applyRoomsPreloadBatch: (
      state,
      action: PayloadAction<{ rooms: PreloadRoomUpdate[] }>
    ) => {
      const { rooms } = action.payload;
      if (!rooms?.length) return;

      rooms.forEach((update) => {
        if (!isValidRoomJid(update?.jid)) return;
        const room = state.rooms[update.jid];
        // Defensive: a corrupt rehydration can leave non-object entries here
        // (e.g. an array with stringified props). Mutating them via Immer
        // throws "Immer only supports setting array indices and the 'length'
        // property" which then nukes the entire history scheduler. Skip
        // anything that isn't a plain room object.
        if (!room || typeof room !== 'object' || Array.isArray(room)) return;

        if (typeof update.historyPreloadState !== 'undefined') {
          room.historyPreloadState = update.historyPreloadState;
        }

        if (typeof update.unreadCapped !== 'undefined') {
          room.unreadCapped = update.unreadCapped;
        }

        if (update.messages) {
          const merged = mergeRoomMessages(
            Array.isArray(room.messages) ? room.messages : [],
            update.messages,
            state.usersSet
          );
          room.messages = normalizeDelimiterPosition(
            merged,
            state.activeRoomJID === update.jid ? 0 : room.lastViewedTimestamp
          );
        }
      });
    },
    updateUsersSet: (state, action: PayloadAction<{ rooms: ApiRoom[] }>) => {
      const { rooms } = action.payload;
      // Merge, not overwrite: /chats/my lists at most 30 members of a big
      // room, and wiping usersSet here dropped every sender resolved lazily.
      mergeUsersSet(state.usersSet, extractUniqueMembersFromRooms(rooms).object);
    },
    setOpenReportModal: (state, action: PayloadAction<{ isOpen: boolean }>) => {
      if (!state.reportRoom) {
        state.reportRoom = { isOpen: false };
      }
      state.reportRoom.isOpen = action.payload.isOpen;
    },
    setPushSubscriptionStatus: (
      state,
      action: PayloadAction<{
        jid: string;
        status: 'pending' | 'subscribed' | 'error' | 'blocked';
      }>
    ) => {
      const { jid, status } = action.payload;
      if (!isSafeKey(jid)) return;
      const subscribedRooms = getNormalizedSubscribedRooms(
        state.subscribedRooms
      );

      if (subscribedRooms !== state.subscribedRooms) {
        state.subscribedRooms = subscribedRooms;
      }

      if (
        jid === '__proto__' ||
        jid === 'constructor' ||
        jid === 'prototype'
      ) {
        return;
      }
      state.pushSubscriptionStatus[jid] = status;
      if (status === 'subscribed') {
        if (!subscribedRooms.includes(jid)) {
          subscribedRooms.push(jid);
        }
      } else if (status === 'blocked' || status === 'error') {
        state.subscribedRooms = subscribedRooms.filter((id) => id !== jid);
      }
    },
    clearPushSubscriptions: (state) => {
      state.subscribedRooms = [];
      state.pushSubscriptionStatus = {};
    },
    // Sets the caller's own mute preference for one room. `undefined` clears
    // the field back to "unsupported" instead of writing `false` - used to
    // roll back an optimistic toggle that started from a room the backend
    // had never reported a `muted` value for (see useRoomMute).
    setRoomMuted: (
      state,
      action: PayloadAction<{ jid: string; muted: boolean | undefined }>
    ) => {
      const { jid, muted } = action.payload;
      if (!isSafeKey(jid)) return;
      const room = state.rooms[jid];
      if (!room) return;
      if (muted === undefined) {
        delete room.muted;
      } else {
        room.muted = muted;
      }
    },
  },
});

function deepMerge(target: any, source: any): any {
  // Own keys only, and never a key that would reach Object.prototype.
  for (const key of Object.keys(source)) {
    if (!isSafeKey(key)) continue;
    if (
      key === '__proto__' ||
      key === 'constructor' ||
      key === 'prototype'
    ) {
      continue;
    }
    const value = source[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const current = Object.prototype.hasOwnProperty.call(target, key)
        ? target[key]
        : undefined;
      target[key] = deepMerge(current || {}, value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

const countNewerMessages = (
  messages: IMessage[],
  timestamp: number
): number => {
  const normalizedTimestamp = getTimestampFromUnknown(timestamp);
  if (normalizedTimestamp <= 0) return 0;

  return messages.filter((message) => {
    if (
      !message ||
      message.id === 'delimiter-new' ||
      message.pending ||
      String((message as any)?.isSystemMessage || '') === 'true'
    ) {
      return false;
    }
    const ts = getMessageTimestampValue(message);
    return ts > normalizedTimestamp;
  }).length;
};

export const getLastMessageTimestamp = (
  state: RoomMessagesState,
  jid: string
): string | null => {
  const room = state.rooms[jid];
  if (!room || room.messages.length === 0) {
    return null;
  }
  const lastMessage = room.messages[room.messages.length - 1];
  return lastMessage.id;
};

export const {
  addRoom,
  deleteAllRooms,
  setRoomMessages,
  replaceRoomMessages,
  addRoomMessage,
  deleteRoomMessage,
  applyModerationNotice,
  refreshArchivedMessages,
  removeRoomMessage,
  setEditAction,
  setMessageSendFailed,
  markMessageUndeliverable,
  setMessageSendRetrying,
  confirmMessageDelivered,
  setMediaUploadState,
  editRoomMessage,
  setMessageTranslation,
  markTranslationRequested,
  applyTranslationUpdate,
  setComposing,
  setIsLoading,
  setLastViewedTimestamp,
  setRoomNoMessages,
  setRoomsLoadResolved,
  requestJumpToMessage,
  clearPendingJump,
  showArchivedMessage,
  clearArchivedMessage,
  setJumpWindow,
  prependJumpWindowMessages,
  appendJumpWindowMessages,
  clearJumpWindow,
  setJoiningRoom,
  clearJoiningRoom,
  setCurrentRoom,
  setMemberOnline,
  setMemberOffline,
  setChatUiVisible,
  setRoomRole,
  setReactions,
  setReceivedReceipt,
  setReceivedWatermark,
  setDisplayedMarker,
  setLogoutState,
  setActiveMessage,
  setCloseActiveMessage,
  deleteRoom,
  updateRoom,
  updateRooms,
  updateUsersSet,
  setOpenReportModal,
  insertUsers,
  setPushSubscriptionStatus,
  clearPushSubscriptions,
  applyRoomsPreloadBatch,
  setRoomDraft,
  clearRoomDraft,
  setRoomMuted,
} = roomsStore.actions;

export default roomsStore.reducer;
