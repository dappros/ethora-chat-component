import { User } from './user.model';
import { xmppSettingsInterface } from './xmpp.model';
import { ConfigRoom } from './room.model';
import { MessageProps, IMessage } from './message.model';
import { Iso639_1Codes } from './language.model';
import type { ScheduledCallsConfig } from './scheduledCall.model';
import { QuickReply } from '../../helpers/quickReplies';
import type { AccountBlockedInfo } from '../../helpers/accountBlocked';
import React from 'react'; // Assuming React types are globally available or managed by the project's tsconfig

import { MessageNotificationToastProps } from '../../components/MessageNotification/MessageNotificationToast';

/**
 * Override the icons used by the in-call control bar and the incoming-call
 * ring screen. Each value is any React node (an <svg>, an <img>, an icon
 * component element). When omitted, the chat's built-in icon is used. The
 * mic/camera/screen-share toggles take separate on/off icons so the host can
 * express the active vs muted state however they like.
 */
export interface VideoCallIcons {
  micOn?: React.ReactNode;
  micOff?: React.ReactNode;
  cameraOn?: React.ReactNode;
  cameraOff?: React.ReactNode;
  screenShareOn?: React.ReactNode;
  screenShareOff?: React.ReactNode;
  hangup?: React.ReactNode;
  accept?: React.ReactNode;
  decline?: React.ReactNode;
}

export interface VideoCallsConfig {
  enabled: boolean;
  livekitUrl: string;
  /**
   * Room types that can start and receive calls. Defaults to
   * `['private', 'group']`: 1:1 chats plus members-only group chats (group
   * calls always run over LiveKit and need a backend that accepts them; on an
   * older backend the call fails with an error). Pass `['private']` to keep
   * calls 1:1 only. The 1:1 transport (own WebRTC peer to peer, or LiveKit) is
   * chosen by the server per call, not by this config.
   */
  allowedRoomTypes?: Array<'private' | 'group'>;
  /**
   * Show the audio-only call button next to the video-call button. Off by
   * default: it's a separate opt-in feature. An audio call uses the same call
   * backend as video (no server changes needed); the client just starts the
   * session with `kind: 'audio'` so no camera track is published, and the
   * callee learns the kind from the direct `call-invite` signal. Requires
   * `enabled` and a `livekitUrl` like video calls.
   */
  enableAudioCalls?: boolean;
  /** Start a video call with the camera already on. Default true. */
  startWithCameraOn?: boolean;
  /** Start a call with the microphone already on. Default true. */
  startWithMicOn?: boolean;
  /** Show the screen-share control. Default true. */
  showScreenShare?: boolean;
  /** Custom icons for the call control bar / ring screen. See VideoCallIcons. */
  icons?: VideoCallIcons;
  /**
   * End-to-end encrypt the call media (LiveKit insertable streams). The media
   * key is exchanged over OMEMO - the same channel the chat uses - so the SFU
   * and the server never see it, which makes the call private even from the
   * operator. The trust model is OMEMO's (blind-trust-before-verification on
   * device fingerprints).
   *
   * Requires the chat's own encryption to be on (`config.e2ee.enabled`) and a
   * room the backend marked `e2ee`. A call that cannot set E2EE up - an
   * unsupported browser, an insecure (non-HTTPS) context, or a peer with no
   * published OMEMO device - falls back to a normal (transport-encrypted)
   * call rather than failing.
   */
  e2ee?: {
    enabled: boolean;
    /**
     * Supplies the Web Worker LiveKit needs for insertable-stream E2EE. The
     * library stays bundler-agnostic, so the host app creates it, typically:
     *   () => new Worker(
     *     new URL('livekit-client/e2ee-worker', import.meta.url),
     *     { type: 'module' }
     *   )
     * Without a factory, call E2EE stays off.
     */
    workerFactory?: () => Worker;
  };
}

export interface FBConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

/**
 * A single self-hosted font file to register via an injected `@font-face`
 * rule. Use this for fonts that are not on Google Fonts - e.g. the Ukrainian
 * government "e-Ukraine" family distributed from thedigital.gov.ua. Host the
 * `.woff2`/`.ttf` somewhere reachable and point `src` at it.
 */
export interface FontFaceSource {
  /** The `font-family` name this file provides, e.g. "e-Ukraine". */
  family: string;
  /** Absolute or relative URL to the font file (`.woff2`, `.woff`, `.ttf`, `.otf`). */
  src: string;
  /** Numeric weight this file covers (e.g. 400, 500, 700). Default 400. */
  weight?: number | string;
  /** Style this file covers. Default "normal". */
  style?: 'normal' | 'italic';
  /** `font-display` strategy. Default "swap" to avoid invisible text. */
  display?: 'auto' | 'block' | 'swap' | 'fallback' | 'optional';
}

/**
 * Font configuration for the chat UI. When omitted, the component keeps its
 * default system font stack, so existing integrations are unaffected.
 *
 * Two loading paths are supported and can be combined:
 *  - `googleFontsUrl` / `googleFontsFamily` → a Google Fonts stylesheet is
 *    injected at runtime (no host setup needed).
 *  - `fontFaces` → `@font-face` rules are injected for self-hosted files
 *    (e.g. e-Ukraine).
 *
 * `fontFamily` is the family actually applied to the chat (via the
 * `--ethora-font-family` CSS variable). It should match a family you loaded
 * above, optionally followed by fallbacks, e.g. "e-Ukraine, Inter, sans-serif".
 */
export interface TypographyConfig {
  /** Family applied to the chat UI, optionally with fallbacks. */
  fontFamily?: string;
  /**
   * Base font size for chat text. A number is treated as pixels (e.g. `18`),
   * a string is used verbatim if it carries a unit (`"1.1rem"`, `"18px"`) or
   * parsed as pixels otherwise. Published as the `--ethora-font-size` CSS
   * variable (plus derived `-xs` / `-sm` / `-lg` variants) which the chat's
   * text styles read, so message text, sender names, timestamps, inputs,
   * room names and badges all scale proportionally. Default 16px.
   */
  fontSize?: number | string;
  /** A full Google Fonts stylesheet URL, e.g.
   * "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap". */
  googleFontsUrl?: string;
  /** Convenience: a Google family name (e.g. "Inter"); a stylesheet URL is
   * built for the weights below. Ignored if `googleFontsUrl` is set. */
  googleFontsFamily?: string;
  /** Self-hosted `@font-face` sources (e.g. e-Ukraine .woff2 files). */
  fontFaces?: FontFaceSource[];
  /** Weight tokens used by the chat; also drives the generated Google URL. */
  weights?: {
    regular?: number;
    medium?: number;
    semibold?: number;
    bold?: number;
  };
}

/** Which part of the SDK an uncaught render error came from. */
export type ChatErrorScope = 'chat' | 'call-overlay';

/**
 * What the SDK reports when its error boundary catches an uncaught render
 * error: the error itself, React's component stack (when the runtime gives
 * one) and which subtree crashed.
 */
export interface ChatErrorInfo {
  error: Error;
  componentStack?: string;
  scope: ChatErrorScope;
}

/** An incoming XMPP `<message/>` stanza received by the SDK. */
export interface XmppMessageEvent {
  /** The complete stanza as XML, including its message payload. */
  stanza: string;
  from?: string;
  to?: string;
  id?: string;
  type?: string;
}

/**
 * Render-prop form of `fallbackScreens.error`. `reset()` clears the boundary
 * and re-mounts the chat subtree, so a host can build its own "try again".
 */
export type ChatErrorFallbackRenderer = (
  context: ChatErrorInfo & { reset: () => void }
) => React.ReactNode;

export type ChatColorScheme = 'light' | 'dark' | 'system';

/**
 * Delivery (XEP-0184 `<received/>`) and read (XEP-0333 `<displayed/>`)
 * receipts. The client always DISPLAYS the receipts it receives; these
 * options only control what this client SENDS, so large rooms do not turn
 * every message into a broadcast to every occupant.
 *
 * - `mode`: `'auto'` (default) sends delivery receipts only in rooms of up to
 *   `deliveryMaxRoomSize` other members and read markers only in rooms of up
 *   to `readMaxRoomSize` other members; `'all'` always sends (still coalesced);
 *   `'off'` never sends a delivery or read signal.
 * - `deliveryMaxRoomSize` / `readMaxRoomSize`: room size (other members, the
 *   sender excluded) above which the signal is skipped in `'auto'`. Private
 *   1:1 rooms and rooms whose size is unknown always send.
 * - `maxAgeDays`: in `'auto'`, messages older than this are not acknowledged
 *   (old history replays do not generate receipts).
 * - `coalesceMs`: delivery receipts are sent at most once per window per
 *   room; the first one goes out at once, the rest of the window is collapsed
 *   into one receipt for the newest message.
 */
export interface ReceiptsConfig {
  mode?: 'auto' | 'all' | 'off';
  deliveryMaxRoomSize?: number;
  readMaxRoomSize?: number;
  maxAgeDays?: number;
  coalesceMs?: number;
}

export interface IConfig {
  appId?: string;
  /**
   * End-to-end encryption (OMEMO 2, XEP-0384).
   *
   * Off by default, and off means nothing changes: no keys are generated, no
   * PEP node is touched, and stanzas are built exactly as before. With it on,
   * the SDK publishes this device's keys after connecting and encrypts
   * messages in rooms the backend marked `e2ee` - other rooms stay plain.
   *
   * Requires a backend that reports `e2ee` per chat and an XMPP server that
   * lets members read each other's OMEMO PEP nodes (`access_model: open`).
   */
  e2ee?: {
    enabled: boolean;
  };
  disableHeader?: boolean;
  disableMedia?: boolean;
  /** Composer attachment limits. Applies to the built-in SendInput. */
  attachments?: {
    /**
     * How many files one message may carry. Defaults to 10, which is also the
     * hard cap set by the stanza payload (MAX_ATTACHMENTS_PER_MESSAGE).
     */
    maxFiles?: number;
    /** Per-file ceiling in MB. Omit to skip the client-side size check. */
    maxFileSizeMb?: number;
    /** `accept` attribute handed to the file picker. Omit to allow anything. */
    accept?: string;
    /**
     * Where the text typed with the files goes. Default `'separate'`: the media
     * message is sent without the caption, and the caption follows as a normal
     * text message once the media send settles (the same wire shape as 26.9.8,
     * so readers that do not know `<data caption>` still show it). `'inline'`
     * carries the caption on the media message itself (`<data caption>`,
     * `captionMentions`), one message per send, but readers that predate it
     * (older web builds, React Native, server push) show no text for it.
     */
    captionMode?: 'inline' | 'separate';
  };
  /**
   * Which upload route chat attachments use. Default `'auto'`: try
   * `POST /v2/files/secure` and fall back to `POST /v1/files/` if the backend
   * rejects it. `'legacy'` posts straight to `/v1/files/` and never calls the
   * secure route; use it on a backend whose secure-files URLs cannot be read
   * yet. `'secure'` uses the secure route only and reports its errors without
   * falling back.
   */
  uploads?: {
    endpoint?: 'auto' | 'secure' | 'legacy';
  };
  /** First-page PDF thumbnails inside message bubbles. */
  pdfPreview?: {
    /** Set false to always show the static document card. Default true. */
    enabled?: boolean;
    /**
     * URL of a pdf.js worker script. Omit and pdf.js runs on the main
     * thread, which needs no bundler-specific asset wiring - fine for
     * thumbnails, worth overriding if your users open large documents.
     */
    workerSrc?: string;
    /**
     * URL of a pdf.js ES module build to load at runtime instead of the copy
     * bundled with the component. Pair it with `workerSrc`. For hosts that
     * ship the component as one self-contained script and do not want 1.7 MB
     * of pdf.js in it.
     */
    libUrl?: string;
    /** Documents above this are not auto-rendered. Default 25. */
    maxFileSizeMb?: number;
  };
  /**
   * Light or dark UI. `'system'` follows the viewer's OS / browser setting
   * (`prefers-color-scheme`) and updates live when it changes.
   *
   * Defaults to `'light'`, which is exactly the chat as it looked before
   * this option existed. Surfaces, text, borders and bubbles switch to a
   * dark palette; `colors.icons`, `colors.iconsBg`, the bubble/input
   * colours and `backgroundChat` are used as given in both schemes.
   * `colors.primary` is the exception: in dark it is lightened slightly so
   * primary-coloured text and icons stay legible on the dark surface while
   * buttons keep white text on them (see `--ethora-color-primary-text` for
   * the text-only variant). Pass an already-dark-suitable `primary` if the
   * exact brand value matters more. The
   * scheme is scoped to the chat's own elements - the host page is not
   * touched, so a host with its own dark mode should pass its resolved
   * choice here.
   */
  colorScheme?: ChatColorScheme;
  colors?: {
    primary: string;
    secondary: string;
    /**
     * Default colour applied to the chat's icons (attach, microphone, send,
     * file, empty-state illustrations, etc.). When omitted, icons fall back
     * to `primary`. Set to a specific colour to decouple icons from the
     * primary theme colour.
     */
    icons?: string;
    /**
     * Background colour of the chat's icon "chips" (attach, send, microphone,
     * file preview, etc.). When omitted, falls back to `secondary` and then to
     * white. Set to decouple the icon backgrounds from `secondary`.
     */
    iconsBg?: string;
    /** Background colour of the user's own message bubbles. Default #E7EDF9. */
    ownMessageBackground?: string;
    /** Background colour of other users' message bubbles. Default #FFFFFF. */
    otherMessageBackground?: string;
    /** Background colour of the message input bar. Default #FFFFFF. */
    inputBackground?: string;
    colorInput?: string;
  };
  /** Configurable font family / size / weights for the chat UI. See TypographyConfig. */
  typography?: TypographyConfig;
  /**
   * Custom screens shown instead of the built-in Ethora UI when the chat
   * cannot be displayed. Each value may be a plain string (rendered as
   * centered text) or any React node. When a value is omitted, the default
   * built-in UI for that state (e.g. the Ethora login form) is kept.
   */
  fallbackScreens?: {
    /** Replaces the default Ethora login form when there is no user session. */
    noUser?: React.ReactNode;
    /** Shown when the XMPP connection is lost / cannot be established. */
    noConnection?: React.ReactNode;
    /** Shown when the user has no chat room to display. */
    noRoom?: React.ReactNode;
    /**
     * Shown when an uncaught render error inside the chat is caught by the
     * SDK's error boundary (instead of white-screening the host app).
     *
     * Same shape as the screens above (string = centered text, React node =
     * rendered as-is) plus a render-function form, which is what you want if
     * the replacement screen needs its own retry control or wants to show
     * something about the error:
     *
     *   fallbackScreens: {
     *     error: ({ error, reset }) => (
     *       <MyErrorPanel message={error.message} onRetry={reset} />
     *     ),
     *   }
     *
     * Omit it to keep the built-in calm, themed, translated screen with its
     * own "try again" button.
     */
    error?: React.ReactNode | ChatErrorFallbackRenderer;
  };
  /**
   * Hide specific rooms from the room list and unread counters without
   * leaving them. Useful to suppress auto-created rooms such as the default
   * "Main chat" created with a new Ethora app.
   */
  hiddenRooms?: {
    /** Case-insensitive exact room titles to hide, e.g. ["Main chat"]. */
    titles?: string[];
    /** Full room JIDs to hide. */
    jids?: string[];
  };
  googleLogin?: {
    enabled: boolean;
    firebaseConfig: FBConfig;
  };
  // Legacy compatibility path. This exchanges a client JWT via /v1/users/client.
  // Prefer userLogin or customLogin for new integrations.
  jwtLogin?: {
    token: string;
    enabled: boolean;
    handleBadlogin?: React.ReactElement;
  };
  userLogin?: {
    enabled: boolean;
    user: User | null;
  };
  // Preferred embedded integration path: provide the final Ethora user/session
  // from your own backend or app auth flow.
  customLogin?: {
    enabled: boolean;
    loginFunction: () => Promise<User | null>;
  };
  baseUrl?: string;
  customAppToken?: string;
  xmppSettings?: xmppSettingsInterface;
  disableRooms?: boolean;
  defaultLogin?: boolean;
  disableInteractions?: boolean;
  chatHeaderBurgerMenu?: boolean;
  roomListStyles?: React.CSSProperties;
  chatRoomStyles?: React.CSSProperties;
  noMessagesPlaceholder?: React.ComponentType;
  setRoomJidInPath?: boolean;
  disableRoomMenu?: boolean;
  /**
   * Hide the "Mute/Unmute notifications" toggle from the chat header menu
   * and the room profile drawer. The toggle is only ever offered when the
   * backend has reported a `muted` boolean for the room in the first place
   * (see IRoom.muted) - this flag is for a host that wants to hide it
   * outright even then, e.g. because it renders its own mute control.
   */
  disableRoomMute?: boolean;
  /**
   * Hide the "Block user" action from a 1-1 private chat's header menu. Block
   * is only ever offered for private rooms with a resolvable peer; this flag
   * lets a host hide it outright (e.g. it renders its own block control, or
   * the backend predates the /v1/chats/blocked route).
   */
  disableUserBlock?: boolean;
  /**
   * Turn off the "Suspended" badges and the suspended-partner notice in 1:1
   * chats, and the `POST /v2/users/suspended-status` lookups behind them.
   * On by default; a backend without the route is detected (404) and not
   * asked again. A message the chat server bounces because the recipient is
   * suspended is still shown as not delivered.
   */
  disableSuspendedPeers?: boolean;
  /**
   * Opt-in backend features. Each flag turns on client code that calls a route
   * not every backend deployment serves yet, so the default keeps the control
   * hidden rather than showing an action that fails.
   */
  features?: {
    /**
     * Show the "Block user" item in a 1-1 chat's menu and enable the
     * /v1/chats/blocked calls behind it. Default false: the production backend
     * does not serve that route yet. `disableUserBlock: true` still hides the
     * item when this is true.
     */
    userBlock?: boolean;
  };
  defaultRooms?: ConfigRoom[];
  /**
   * The "Files" tab shown in the sidebar alongside "Chats". Backed by
   * `GET /v2/files`, which not every backend has yet, so this defaults to
   * an auto-detecting mode rather than always-on:
   *  - `enabled: true` always shows the tab - use this once you know your
   *    backend has /v2/files.
   *  - `enabled: false` always hides it.
   *  - omitted (default): the tab shows optimistically and only hides
   *    itself if the first files list request (when the user opens the tab)
   *    comes back 404/501, meaning this backend doesn't have the endpoint.
   *    No extra probe request is made just to decide this up front.
   */
  filesTab?: {
    enabled?: boolean;
  };
  refreshTokens?: {
    enabled: boolean;
    /**
     * Host-owned rotation. When set, the SDK calls this INSTEAD of
     * `/v1/users/login/refresh` - always, including during bootstrap -
     * and never rotates the Ethora refresh token itself. Serialised
     * through the same lock (and the same Web Lock) as the built-in path.
     *
     * Return `refreshToken` whenever the host's flow actually rotates an
     * Ethora refresh token: the backend now treats a re-presented one as
     * theft, so omitting it leaves a burned token in storage that ends
     * the session the next time it is used. It stays optional because
     * some hosts re-mint an access token from a different authority
     * (SuperTokens, an owner-session endpoint) and hold no Ethora
     * refresh token at all.
     */
    refreshFunction?: () => Promise<{
      accessToken: string;
      refreshToken?: string;
      fileToken?: string;
      xmppPassword?: string;
    } | null>;
  };
  /**
   * Called once when the API reports the signed-in account as suspended
   * (`USER_SUSPENDED`) or archived (`USER_ARCHIVED`). By then the chat
   * already shows its blocking notice in place of the chat, has closed the
   * XMPP connection and stopped every reconnect, token refresh and API
   * request except a new sign-in. The session is not cleared: a host that
   * wants to sign the user out (or show its own screen) does it here.
   * `info.suspension` (reason code, administrator message, `until`, support
   * contact) is present for suspended accounts only. A throw or rejected
   * promise is caught and logged.
   */
  onAccountBlocked?: (info: AccountBlockedInfo) => void | Promise<void>;
  backgroundChat?: {
    color?: string;
    image?: string | File;
  };
  /**
   * Host logo rendered at the left of the chat header, before the back
   * button / burger menu. A plain string is treated as an image URL and
   * rendered as an `<img>` (32px tall, aspect preserved); any other React
   * element is rendered as-is. Same string-or-node duality as
   * `fallbackScreens`. Omit to render no logo (the default).
   */
  headerLogo?: string | React.ReactElement;
  /**
   * Takes over the room-list burger menu. When set, the built-in
   * Profile/Settings/Logout dropdown is not rendered at all: the same burger
   * button just calls this handler, so the host can open its own account
   * menu or drawer.
   */
  headerMenu?: () => void;
  /**
   * Same idea for the chat header's room menu (the "more" button carrying
   * Report and Leave). When set, that dropdown is not rendered and the
   * button calls this handler instead.
   */
  headerChatMenu?: () => void;
  translates?: {
    enabled: boolean;
    translations?: Iso639_1Codes;
    /**
     * 'auto' shows the translation inline automatically. 'manual' shows a
     * "Translate" link the reader clicks (LinkedIn-style), then renders the
     * result inline with a "Show original" toggle. Default 'auto'.
     *
     * 'auto' is purely a display choice: it only ever reads
     * `message.translations`, whatever arrived attached to the stanza (see
     * `readerLocale` below), and never calls a translation service itself.
     * The one request it makes goes to the chat server: when the server
     * translates on demand (mod_translate's on_demand mode), a message with
     * no translation in the reader's language is asked of the room once its
     * bubble has stayed on screen for a moment (scrolling past is not
     * reading), and 'manual' asks the same on a click before trying
     * `endpoint`.
     * 'manual' shows exactly the same thing on click, via the same lookup -
     * no host function and no `endpoint` means no network request, just the
     * translation already attached (if any). 'manual' does one thing more:
     * on a click, if nothing is attached and the host hasn't supplied
     * `onTranslate`, it fetches a translation from `endpoint` ONLY when the
     * host has set that explicitly (see below) and caches the result onto
     * `message.translations` so a second click - and 'auto' mode, if the
     * reader switches to it - see it for free.
     */
    mode?: 'auto' | 'manual';
    /**
     * Pins `mode` as fixed host policy. When true, the language-selector
     * modal's auto/manual switcher does not render at all, and the reader
     * has no way to override `mode` - it's always whatever the host set.
     * Defaults to false: the reader can flip between auto and manual
     * themselves via the switcher, which then wins over `mode` (the host's
     * declared default, used until the reader touches it).
     */
    forceType?: boolean;
    /**
     * Reader's full locale (BCP-47, e.g. "fr-CA"). Falls back to
     * `config.i18n.locale`. The region is passed through to `onTranslate` so
     * the service can distinguish fr-CA vs fr-FR; the Translate button
     * visibility comparison ignores the region (en-US vs en-CA => no button).
     *
     * This is also how a host drives the reader's language from OUTSIDE the
     * chat component: set it (e.g. from your own app's language switcher)
     * and pass the updated config down as a normal prop. Whenever it
     * changes, the component syncs it into the same internal state the
     * in-chat language picker writes to - so it drives both what a reader
     * sees translated INTO and the source language declared on their own
     * outgoing messages. Leave unset to let the reader manage it themselves
     * via the picker (see `showLanguageSelector`).
     */
    readerLocale?: string;
    /**
     * Shows/hides the globe-icon language picker in the chat header.
     * Defaults to true whenever `enabled` is true. Set to false when the
     * host manages the reader's language itself (via `readerLocale`) and
     * an in-chat picker would just be a second, redundant control.
     */
    showLanguageSelector?: boolean;
    /**
     * Shows/hides the list of selectable languages INSIDE the picker
     * (English/Español/...). Defaults to true. Set to false to keep only
     * the enable/disable-translates toggle - for hosts that drive the
     * reader's language externally via `readerLocale` and don't want a
     * second, redundant language list, but still want the reader to control
     * whether their own outgoing messages get tagged for translation.
     */
    showLanguageList?: boolean;
    /**
     * Shows a small "Machine translation · may contain errors" line under
     * every translated message (auto mode: under the translated text; manual
     * mode: between the translation and "Show original"), in the reader's
     * interface language. Defaults to true; set to false to hide it. The
     * text can be overridden per language through `i18n.strings` under the
     * key `translation.machineNotice`.
     */
    showMachineTranslationNotice?: boolean;
    /**
     * The languages the install can translate into: pass the
     * `translateLanguages` field of `GET /v1/apps/get-config` as-is
     * (e.g. ["en-CA", "fr-CA", "es-US"]). The language picker in the
     * header and the profile's language select offer these. An empty array
     * means the install has no translation server: both are hidden. Omitted,
     * the built-in list is offered.
     */
    languages?: string[];
    /**
     * Host-provided translation function. When set, the manual Translate
     * action calls this - wire it to your own service - instead of reading
     * `message.translations` or falling back to the built-in translate
     * service. Optional; omit to use only what already arrived over XMPP
     * (and, in manual mode, the fetch described on `endpoint` below).
     */
    onTranslate?: (
      text: string,
      ctx: { sourceLocale?: string; targetLocale: string; message: IMessage }
    ) => Promise<string>;
    /**
     * Host predicate deciding whether to show the Translate action for a given
     * message. When omitted, the component compares base languages (message
     * source vs reader, region ignored) and shows the action when they differ,
     * AND only when something could actually answer the click (a translation
     * is already attached, `onTranslate` is set, or `endpoint` is set below) -
     * otherwise no Translate link is shown at all, rather than one that could
     * only ever end in "Could not translate".
     */
    showTranslateForMessage?: (message: IMessage) => boolean;
    /**
     * Explicit opt-in override for the built-in translate service's URL (e.g.
     * "https://translate.api.example.com/translate"), used by manual mode's
     * on-demand fetch (see `mode` above) when nothing is attached to the
     * message and the host hasn't supplied `onTranslate`.
     *
     * This is strictly opt-in: the built-in HTTP call is never made unless
     * this is set explicitly - there is no default derived from
     * `config.baseUrl`. Leave it unset to rely only on `onTranslate` and
     * whatever translation already arrived over XMPP. The call is made
     * directly from the browser, so a self-hosted endpoint must send
     * `Access-Control-Allow-Origin` for this origin or the fetch is blocked
     * with no error shown beyond the "Could not translate" retry link; if you
     * can't set that on the endpoint, use `onTranslate` and proxy the call
     * through your own backend instead.
     */
    endpoint?: string;
  };
  /**
   * Static UI i18n (interface captions like "Search...", "Type message").
   * `locale` is a BCP-47 tag the host passes from the device/user (e.g. "en",
   * "fr-CA", "es-US"); captions resolve to its base language. `strings`
   * overrides or extends any built-in caption by key (see src/i18n/strings.ts).
   * Built-in languages: en, fr, es. Independent from `translates` (dynamic
   * per-message translation).
   */
  i18n?: {
    locale?: string;
    strings?: Record<string, string>;
  };
  /**
   * Hide every control that mutates a room's configuration: the room avatar
   * upload/remove overlay, the "Delete chat" entry in the chat-details menu,
   * the add-members action and the per-member moderator menu (appoint as
   * admin / remove member). Read-only room details stay visible.
   */
  disableRoomConfig?: boolean;
  disableProfilesInteractions?: boolean;
  /**
   * Hide the member-count subtitle in the chat header ("N users", plus the
   * online-users popover that hangs off it). The 1:1 online/offline line is
   * a presence state, not a count, so it is unaffected.
   */
  disableUserCount?: boolean;
  /**
   * Opt in to message search: the "Search messages" button in the chat header
   * and profile panel, the Ctrl/Cmd+F shortcut inside the chat, and message
   * matches under the chat-list search box. Off by default. Needs `appId`
   * (the archive it queries is scoped by app) and a backend that serves
   * `GET /v2/apps/{appId}/messages/search`.
   */
  enableMessageSearch?: boolean;
  /**
   * @deprecated Search is off unless `enableMessageSearch` is set. Kept so
   * hosts that already pass `disableMessageSearch: true` stay off; it wins
   * over `enableMessageSearch`.
   */
  disableMessageSearch?: boolean;
  /**
   * Hide the "Discover chats" entry of the room list menu, the directory of
   * the app's public chats (GET /v1/chats/public).
   */
  disablePublicChatsDirectory?: boolean;
  disableSentLogic?: boolean;
  initBeforeLoad?: boolean;
  initBeforeLoadAuth?: {
    myEndpoint?: string;
  };
  newArch?: boolean;
  disableLastRead?: boolean;
  /** Delivery and read receipt sending policy. See ReceiptsConfig. */
  receipts?: ReceiptsConfig;
  qrUrl?: string;
  secondarySendButton?: {
    enabled: boolean;
    messageEdit: string;
    label?: React.ReactNode;
    buttonStyles?: React.CSSProperties;
    hideInputSendButton?: boolean;
    overwriteEnterClick?: true;
  };
  enableRoomsRetry?: { enabled: boolean; helperText: string };
  disableNewChatButton?: boolean;
  chatHeaderAdditional?: { enabled: boolean; element: any };
  messageTextFilter?: {
    enabled: boolean;
    filterFunction: (text: string) => string;
  };
  eventHandlers?: {
    /**
     * Called once for every incoming XMPP `<message/>` stanza, before the
     * SDK routes it to chat, archive, call, or protocol handlers. `stanza`
     * contains the raw XML; on end-to-end encrypted messages it may still be
     * encrypted. A thrown error or rejected promise is caught and logged.
     */
    onXmppEvent?: (event: XmppMessageEvent) => void | Promise<void>;
    onMessageSent?: (event: {
      message: string;
      roomJID: string;
      user: any;
      messageType: 'text' | 'media';
      metadata?: any;
    }) => void | Promise<void>;
    onMessageFailed?: (event: {
      message: string;
      roomJID: string;
      error: Error;
      messageType: 'text' | 'media';
    }) => void;
    onMessageEdited?: (event: {
      messageId: string;
      newMessage: string;
      roomJID: string;
      user: any;
    }) => void;
    /**
     * Called after the user taps a button a bot attached to its message.
     * The answer has ALREADY been sent into the room as an ordinary message
     * by the time this fires - this is a notification, not an interception
     * point, and a throw inside it is caught and logged.
     *
     * It exists so a host can drive a scripted flow (quiz, intake form,
     * onboarding) on top of the same buttons a bot would send.
     */
    onQuickReply?: (event: {
      /** Id of the bot message that offered the buttons. */
      messageId: string;
      roomJID: string;
      /** The button that was tapped. */
      reply: QuickReply;
      /** `reply.questionId`, or the button's index when the bot sent none. */
      questionId: string;
    }) => void | Promise<void>;
    /**
     * Called when the SDK's error boundary catches an uncaught render error,
     * i.e. the crash that would otherwise have taken the host app down with
     * it. Wire it to your own crash reporter (Sentry, Datadog, ...). A throw
     * inside this handler is caught and logged, never rethrown.
     */
    onError?: (event: ChatErrorInfo) => void;
    /**
     * Called when the server announces that the App's chat component config
     * (the admin's Chat component tab) changed: an `ethora-event` headline of
     * type `chat-component-config-updated` from the server. The event carries
     * no values, only the App id and an opaque `version`; read the config
     * again (`GET /v2/chat-component/config?appId=<appId>&v=<version>`, the
     * `v` steps around the endpoint's 30 s cache) and pass the result in
     * `config`, or set `config.remoteAppearance` and let the chat do both.
     *
     * Fires once per version, for the signed-in session's own App only
     * (`config.appId`, or `remoteAppearance.appId`), a few hundred ms after
     * the last of a burst. A throw inside it is caught and logged.
     */
    onChatComponentConfigUpdated?: (event: {
      appId: string;
      version: string;
    }) => void;
  };

  disableTypingIndicator?: boolean;
  blockMessageSendingWhenProcessing?:
    | boolean
    | {
        enabled: boolean;
        timeout?: number;
        onTimeout?: (roomJID: string) => void;
      };
  customTypingIndicator?: {
    enabled: boolean;
    text?: string | ((usersTyping: string[]) => string);
    position?: 'bottom' | 'top' | 'overlay' | 'floating';
    styles?: React.CSSProperties;
    customComponent?: React.ComponentType<{
      usersTyping: string[];
      text: string;
      isVisible: boolean;
    }>;
  };
  whitelistSystemMessage?: string[];
  customSystemMessage?: React.ComponentType<MessageProps>;
  disableChatInfo?: {
    disableHeader?: boolean;
    disableDescription?: boolean;
    disableType?: boolean;
    disableMembers?: boolean;
    hideMembers?: boolean;
    disableChatHeaderMenu?: boolean;
  };
  chatHeaderSettings?: {
    hide?: boolean;
    disableCreate?: boolean;
    disableMenu?: boolean;
    hideSearch?: boolean;
  };
  useStoreConsoleEnabled?: boolean;
  /**
   * Route for looking up one unknown sender. `'auto'` (default) tries
   * `GET /v1/apps/users/<xmppUsername>` and, when the backend does not accept
   * the user token there (400/401, or a missing route), remembers that for 10
   * minutes and uses `GET /v2/chats/users?xmppUsername=` instead, probing v1
   * again after that. `'v1'` / `'v2'` pin one route with no fallback.
   */
  userLookupRoute?: 'auto' | 'v1' | 'v2';
  /**
   * Who may push `ethora-event` headlines (`urn:ethora:events:1`,
   * user-profile-updated / chat-meta-updated). Default (unset or empty): any
   * bare JID without a resource on the account's own XMPP domain, which is
   * how the server sends them (from its admin account); room occupants,
   * other users and other domains are never trusted. Set it to pin the exact
   * sender(s), as full bare JIDs (`admin@xmpp.example.com`) or local parts
   * (`admin`).
   */
  trustedEventSenders?: string[];
  /**
   * Let the chat read the App's look from the server and keep it current:
   * the colours, fonts, layout switches and AI display options the admin
   * saved in the Chat component tab. Opt in by naming the App.
   *
   * The chat reads `GET /v2/chat-component/config?appId=` once at start and
   * holds its first paint for it (at most `initialWaitMs`), lays the saved
   * values over `config` (the server wins for the keys it holds), and reads
   * again whenever the server announces a new version, applying the result to
   * the open chat without reconnecting or resetting anything. Only the keys
   * the chat can change live are accepted from the server (see the README
   * table), each validated; nothing else in `config` is ever touched. A
   * failed read keeps the look you already have.
   */
  remoteAppearance?: {
    /** The App whose config to read. Usually the same as `config.appId`. */
    appId: string;
    /** API origin. Default: `config.baseUrl`, then the SDK's own default. */
    baseUrl?: string;
    /** Longest the first paint waits for the first read, in ms. Default 2500. */
    initialWaitMs?: number;
  };
  /**
   * Background history preload after connect. Default `{ mode: 'staged',
   * topRooms: 8, concurrency: 3 }`.
   * - `'staged'`: the `topRooms` most recently active rooms are preloaded
   *   (a one-message preview pass for rooms the API gave no `lastMessage`
   *   for, then a full page), `concurrency` at a time; every other room
   *   loads when the user opens it.
   * - `'all'`: preload every room (the pre-staged behaviour; for accounts
   *   with few rooms).
   * - `'off'`: no background preload, rooms load when opened.
   * A room the user opens jumps the queue; a reconnect only re-queues rooms
   * that are not already preloaded.
   * Falls back to the older `historyQoS.preloadTopKRooms` /
   * `stagedPreloadConcurrency` when the matching field is not set.
   */
  historyPreload?: {
    mode?: 'staged' | 'all' | 'off';
    topRooms?: number;
    concurrency?: number;
  };
  historyQoS?: {
    maxInFlightHistory?: number;
    softPauseAfterSendMs?: number;
    activeRoomBoostTtlMs?: number;
    activeSendBoostMs?: number;
    alwaysPrioritizeActiveRoom?: boolean;
    backgroundWhileCriticalSend?: boolean;
    preloadTopKRooms?: number;
    presenceFailureBackoffMs?: number;
    startupPrivateStoreTimeoutMs?: number;
    startupPrivateStoreTtlMs?: number;
    stagedPreloadEnabled?: boolean;
    stagedPreloadFirstPassSize?: number;
    stagedPreloadSecondPassSize?: number;
    stagedPreloadConcurrency?: number;
    /**
     * Messages the MUC service replays on every room join, sent as
     * `<history maxstanzas="N"/>`. Default 0: history comes from MAM only, so
     * joining many rooms no longer pulls up to the server default (20) per
     * room. Raise it only if a host relies on the join replay (a room without
     * MAM archiving).
     */
    joinHistoryStanzas?: number;
    /**
     * Rooms joined in parallel by the background join sweep that runs after
     * the room list is shown (active room first, then most recent activity).
     * Default 5.
     */
    joinConcurrency?: number;
  };
  inAppNotifications?: {
    enabled?: boolean;
    showInContext?: boolean;
    position?: {
      horizontal?: 'left' | 'right' | 'center';
      vertical?: 'top' | 'bottom';
      offset?: {
        top?: number | string;
        bottom?: number | string;
        left?: number | string;
        right?: number | string;
      };
    };
    maxNotifications?: number;
    duration?: number;
    onClick?: (params: {
      roomJID: string;
      messageId: string;
      message: IMessage;
      roomName: string;
      senderName: string;
    }) => void | Promise<void>;
    customComponent?: React.ComponentType<MessageNotificationToastProps>;
  };

  pushNotifications?: {
    enabled?: boolean;
    vapidPublicKey?: string;
    firebaseConfig?: FBConfig;
    serviceWorkerPath?: string;
    serviceWorkerScope?: string;
    iconPath?: string;
    badgePath?: string;
    /**
     * Same-origin path a push tap opens when no window is open yet (for
     * example `/app/chat`). Use it when the chat is not mounted at the origin
     * root. The tapped room and message are appended as `fromPush=1&chatId=...`
     * (ids only). Default: the origin root.
     */
    clickPath?: string;
    softAsk?: boolean;
    /**
     * In-app banner that nudges the user to turn on browser notifications.
     * Off by default. The banner renders one of two states automatically from
     * the current `Notification.permission`:
     *  - "default" (never asked) → an "Enable notifications" card with a button
     *    that triggers the browser permission prompt;
     *  - "denied" (blocked) → a "Notifications are blocked" card explaining how
     *    to re-allow it from the browser's site settings.
     * It hides itself entirely once permission is "granted", when the browser
     * has no Notification API, or when `pushNotifications.enabled` is not true.
     * Every label is overridable so it can be localised.
     */
    permissionBanner?: {
      /** Master switch for the banner. Default false (opt-in). */
      enabled?: boolean;
      /** Show the prompt while permission is "default". Default true. */
      showWhenDefault?: boolean;
      /**
       * Show the notice while permission is "denied". Default false: a blocked
       * state can only be fixed by hand in the browser's site settings, so by
       * default we don't nag. Set true to opt back into the reminder.
       */
      showWhenBlocked?: boolean;
      /** Render a dismiss (×) control. Default true. Dismissal lasts the tab session. */
      dismissible?: boolean;
      /** Where the fixed banner is anchored. Default "bottom-right". */
      position?:
        | 'top-left'
        | 'top-right'
        | 'top-center'
        | 'bottom-left'
        | 'bottom-right'
        | 'bottom-center';
      /** Title for the "enable" state. Default "Enable notifications". */
      enableTitle?: string;
      /** Description for the "enable" state. */
      enableDescription?: string;
      /** Button label for the "enable" state. Default "Enable notifications". */
      enableButtonLabel?: string;
      /** Title for the "blocked" state. Default "Notifications are blocked". */
      blockedTitle?: string;
      /** Description for the "blocked" state. */
      blockedDescription?: string;
      /** Inline style overrides merged onto the banner container. */
      style?: React.CSSProperties;
    };
    onClick?: (params: {
      roomJID?: string;
      messageId?: string;
      url?: string;
      data?: Record<string, any>;
      notification?: { title?: string; body?: string };
      source?: 'service_worker' | 'foreground';
    }) => void | Promise<void>;
  };
  videoCalls?: VideoCallsConfig;
  /**
   * Scheduled calls (booking): a "Schedule call" action next to the call
   * buttons, and invite cards with Add to calendar and Join in the room. On by
   * default whenever `videoCalls.enabled` is on. See ScheduledCallsConfig.
   */
  scheduledCalls?: ScheduledCallsConfig;
}
