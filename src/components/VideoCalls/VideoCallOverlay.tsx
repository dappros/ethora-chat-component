import { translateCallText } from '../../calls/callText';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { RootState, store } from '../../roomStore';
import {
  acceptIncomingCall,
  declineIncomingCall,
  endCall,
  resetCall,
  setCallE2eeKey,
  setCallError,
  setCallPhase,
} from '../../roomStore/callSlice';
import { isE2eeEnabled, isE2eeRoom } from '../../e2ee';
import { distributeCallKey, generateCallKey } from '../../e2ee/callKey';
import { addRoomMessage } from '../../roomStore/roomsSlice';
import { buildLocalCallLogMessage } from '../../helpers/callLogMessage';
import { useChatSettingState } from '../../hooks/useChatSettingState';
import { useResolvedColorScheme, useThemeTokenStyle } from '../../styles/tokens';
import { VideoCallSession } from './VideoCallSession';
import { P2PCallSession } from './P2PCallSession';
import { P2PCallRunner } from './P2PCallRunner';
import {
  CALL_NO_ANSWER_MESSAGE,
  NEUTRAL_INCOMING_CALL_LABEL,
} from '../../calls/callDisplay';
import {
  CALL_ANSWER_BUFFER_MS,
  CALL_RESULT_DELIVERY_TIMEOUT_MS,
  CALL_RING_TIMEOUT_MS,
} from '../../calls/callTiming';
import { reportCallDeclined } from '../../networking/api-requests/callState.api';
import { ProfileImagePlaceholder } from '../MainComponents/ProfileImagePlaceholder';
import {
  AudioCallIcon,
  HangUpIcon,
  VideoCallIcon,
} from '../../assets/icons';
import {
  CallSignalState,
  sendCallStateSignal,
} from '../../networking/callTokenStanza';
import { VideoCallIcons } from '../../types/models/config.model';
import { useDraggable } from '../../helpers/useDraggable';
import Button from '../styled/Button';
import { useTabVisibility } from '../../hooks/useTabVisibility';
import {
  callNotificationKey,
  callNotificationTag,
  closeCallNotifications,
  showCallNotification,
  showMissedCallNotification,
} from '../../utils/callNotifications';
import { wasCallRaisedFromPush } from '../../helpers/incomingCallPush';
import { runIfCallClaimed } from '../../helpers/callClaim';
import { jwtExpiresAtMs } from '../../helpers/callPush';
import { markCallHandled } from '../../utils/handledCalls';
import {
  silenceCallOutcome,
  startCallOutcomeSync,
} from '../../helpers/callOutcomeSync';
import { declineChatCall } from '../../networking/api-requests/rooms.api';
import { useT } from '../../i18n/useT';

const visuallyHidden: React.CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

// Floating panel shown when the call is minimized - non-blocking so the user
// can keep chatting. Dark rounded bar, draggable, bottom-right by default.
const floatingPanelBase: React.CSSProperties = {
  position: 'fixed',
  right: 24,
  bottom: 24,
  zIndex: 1001,
  width: 'min(340px, calc(100vw - 32px))',
  borderRadius: 16,
  background: '#0B1220',
  boxShadow: '0px 8px 28px rgba(0, 0, 0, 0.35)',
  cursor: 'grab',
  touchAction: 'none',
  userSelect: 'none',
};

const dialogWrapperStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1001,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 16,
};

// Focusable elements query for the focus trap.
const FOCUSABLE =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

const DEFAULT_PRIMARY = '#0052CD';
// Light surfaces read the chat's colour tokens with the original literals as
// fallbacks. The overlay renders outside the chat root, so it re-applies the
// token map itself in the dark scheme (see callSchemeStyle below). Muted text
// has no token with the same light value, so it goes through a call-local
// variable that is only set in dark: light keeps #8c8c8c exactly.
const TEXT_PRIMARY = 'var(--ethora-color-text, #141414)';
const TEXT_MUTED = 'var(--ethora-call-text-muted, #8c8c8c)';
const DIVIDER = 'var(--ethora-color-bg-hover, #f0f0f0)';
const DANGER = '#E53935';

// Keep one set of @keyframes per app. Same trick the chat sidebar uses
// (no styled-components dependency for the overlay file).
const PULSE_STYLE_ID = 'ethora-call-pulse-keyframes';
const ensurePulseKeyframes = () => {
  if (typeof document === 'undefined') return;
  if (document.getElementById(PULSE_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = PULSE_STYLE_ID;
  style.textContent = `
    @keyframes ethora-call-pulse {
      0% { transform: scale(0.92); opacity: 0.55; }
      70% { transform: scale(1.4); opacity: 0; }
      100% { transform: scale(0.92); opacity: 0; }
    }
  `;
  document.head.appendChild(style);
};

// Convert "#RRGGBB" / "#RGB" to "rgba(r, g, b, alpha)" so the pulse rings
// can use the customer's primary color at a soft transparency without
// pulling in a CSS pre-processor.
const hexToRgba = (hex: string, alpha: number): string => {
  let value = String(hex || DEFAULT_PRIMARY).trim();
  if (value.startsWith('#')) value = value.slice(1);
  if (value.length === 3) {
    value = value
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  if (value.length !== 6) return `rgba(0, 82, 205, ${alpha})`;
  const num = parseInt(value, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const overlayBackdropStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1000,
  background: 'rgba(0, 0, 0, 0.5)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 16,
};

// Wide white card for the active video / audio session (full chat
// component look). The pre-connect / ringing card is narrower.
//
// Uses `svh` (small viewport height), not `vh`: on mobile, `100vh` is sized
// as if the browser's address/toolbar were hidden, so a card built from it
// is taller than what's actually visible once that chrome is showing - its
// bottom (the hangup/mic buttons) renders below the real fold and is
// unreachable. `svh` is the guaranteed-visible floor regardless of toolbar
// state, so the card never claims more height than the user can see.
const sessionCardStyle: React.CSSProperties = {
  width: 'min(920px, calc(100vw - 32px))',
  height: 'min(680px, calc(100svh - 32px))',
  borderRadius: 24,
  background: 'var(--ethora-color-bg, #fff)',
  boxShadow: '0px 4px 16px rgba(0, 0, 0, 0.2)',
  overflow: 'hidden',
  position: 'relative',
};

// Audio calls don't need the wide video canvas - reusing sessionCardStyle's
// fixed 680px height left a huge dead gap around the (much shorter) avatar
// + name + controls content, with the buttons stranded far from anything
// else. `maxHeight` instead of a fixed `height` lets the card shrink-wrap
// its actual content, up to the same safe-viewport cap.
const audioSessionCardStyle: React.CSSProperties = {
  width: 'min(420px, calc(100vw - 32px))',
  maxHeight: 'min(600px, calc(100svh - 32px))',
  borderRadius: 24,
  background: 'var(--ethora-color-bg, #fff)',
  boxShadow: '0px 4px 16px rgba(0, 0, 0, 0.2)',
  overflow: 'hidden',
  position: 'relative',
};

const ringingCardStyle: React.CSSProperties = {
  width: 'min(420px, calc(100vw - 32px))',
  boxSizing: 'border-box',
  padding: '32px',
  borderRadius: 24,
  background: 'var(--ethora-color-bg, #fff)',
  boxShadow: '0px 4px 16px rgba(0, 0, 0, 0.2)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 24,
  color: TEXT_PRIMARY,
};

// 56px circle (between the chat's default 40px square Button and the
// classic phone-call 64px circle) - feels native without breaking the
// chat's restrained scale.
const circleActionStyle = (background: string): React.CSSProperties => ({
  width: 56,
  height: 56,
  borderRadius: 999,
  border: 'none',
  background,
  color: '#FFFFFF',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
  transition: 'background-color 200ms ease, transform 120ms ease',
});

interface RingingCardProps {
  title: string;
  subtitle: string;
  roomName: string | null;
  kind: 'audio' | 'video';
  variant: 'incoming' | 'outgoing' | 'error';
  primaryColor: string;
  errorMessage?: string | null;
  icons?: VideoCallIcons;
  onAccept?: () => void;
  onDecline?: () => void;
  onHangup?: () => void;
  onDismiss?: () => void;
}

const RingingCard: React.FC<RingingCardProps> = ({
  title,
  subtitle,
  roomName,
  kind,
  variant,
  primaryColor,
  errorMessage,
  icons,
  onAccept,
  onDecline,
  onHangup,
  onDismiss,
}) => {
  const t = useT();
  // Sub-bar above the avatar - matches the chat's small grey LabelData
  // type used on profile / chat-info screens.
  return (
    <div style={ringingCardStyle}>
      <div
        style={{
          fontSize: 14,
          color: TEXT_MUTED,
          fontWeight: 400,
          letterSpacing: 0.2,
        }}
      >
        {title}
      </div>

      <div
        style={{
          position: 'relative',
          width: 160,
          height: 160,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {variant !== 'error' && (
          <>
            <span
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: '50%',
                border: `2px solid ${hexToRgba(primaryColor, 0.45)}`,
                background: 'transparent',
                animation: 'ethora-call-pulse 1.8s ease-out infinite',
              }}
            />
            <span
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: '50%',
                border: `2px solid ${hexToRgba(primaryColor, 0.3)}`,
                background: 'transparent',
                animation: 'ethora-call-pulse 1.8s ease-out infinite',
                animationDelay: '0.9s',
              }}
            />
          </>
        )}
        <div style={{ position: 'relative', zIndex: 1 }}>
          <ProfileImagePlaceholder
            name={roomName || t('call.title')}
            size={120}
          />
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 4,
        }}
      >
        <div
          style={{
            fontSize: 24,
            fontWeight: 400,
            color: TEXT_PRIMARY,
            textAlign: 'center',
          }}
        >
          {roomName ||
            (variant === 'incoming' ? t('call.incoming') : t('call.title'))}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            color: TEXT_MUTED,
            fontSize: 14,
          }}
        >
          {kind === 'audio' ? (
            <AudioCallIcon color={TEXT_MUTED} />
          ) : (
            <VideoCallIcon color={TEXT_MUTED} />
          )}
          <span>{subtitle}</span>
        </div>
      </div>

      {errorMessage && (
        <div
          style={{
            color: DANGER,
            fontSize: 14,
            textAlign: 'center',
            padding: '8px 12px',
            background: 'rgba(229, 57, 53, 0.06)',
            borderRadius: 12,
            border: `1px solid ${hexToRgba(DANGER, 0.18)}`,
            width: '100%',
            boxSizing: 'border-box',
          }}
        >
          {translateCallText(errorMessage, t)}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          gap: 24,
          marginTop: 4,
          width: '100%',
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        {variant === 'incoming' && (
          <>
            <button
              onClick={onDecline}
              aria-label={t('call.action.decline')}
              title={t('call.action.decline')}
              style={circleActionStyle(DANGER)}
            >
              {icons?.decline ?? <HangUpIcon color="#FFFFFF" />}
            </button>
            <button
              onClick={onAccept}
              aria-label={t('call.action.accept')}
              title={t('call.action.accept')}
              style={circleActionStyle('#10B981')}
            >
              {icons?.accept ??
                (kind === 'audio' ? (
                  <AudioCallIcon color="#FFFFFF" />
                ) : (
                  <VideoCallIcon color="#FFFFFF" />
                ))}
            </button>
          </>
        )}
        {variant === 'outgoing' && (
          <button
            onClick={onHangup}
            aria-label={t('call.action.cancel')}
            title={t('call.action.cancel')}
            style={circleActionStyle(DANGER)}
          >
            {icons?.hangup ?? <HangUpIcon color="#FFFFFF" />}
          </button>
        )}
        {variant === 'error' && (
          <Button
            onClick={onDismiss}
            text={t('call.action.dismiss')}
            style={{ minWidth: 120, width: 'auto', backgroundColor: primaryColor }}
            unstyled
            variant="filled"
          />
        )}
      </div>
    </div>
  );
};

const VideoCallOverlayView: React.FC = () => {
  const t = useT();
  const dispatch = useDispatch();
  const reduxStore = useStore<RootState>();
  const call = useSelector((state: RootState) => state.call);
  const { config, user } = useChatSettingState();

  const videoCallsConfig = config?.videoCalls;
  const enabled = videoCallsConfig?.enabled === true;
  // The server's own LiveKit URL (create response) wins over the host config.
  const livekitUrl = (
    call.livekitUrl ||
    videoCallsConfig?.livekitUrl ||
    ''
  ).trim();
  const isP2P = call.mode === 'p2p';
  const primaryColor = config?.colors?.primary || DEFAULT_PRIMARY;

  // Caller side of call E2EE: once an outgoing call has its room, mint a fresh
  // media key, apply it to our own session, and hand it to the peer over OMEMO
  // (encrypted end-to-end, so the server never sees it). The callee receives
  // it via onCallKeyStanza into call.e2eeKey. No-op unless E2EE is configured
  // and the room is one the backend marked e2ee.
  const callE2eeEnabled = videoCallsConfig?.e2ee?.enabled === true;
  const e2eeDistributedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!callE2eeEnabled) return;
    // A p2p call is already end-to-end encrypted by DTLS-SRTP; no media key.
    if (isP2P) return;
    if (call.direction !== 'outgoing') return;
    const roomJid = call.roomJid;
    if (!roomJid || call.phase === 'idle' || call.phase === 'error') return;
    if (e2eeDistributedRef.current === roomJid) return;
    if (!isE2eeEnabled() || !isE2eeRoom(roomJid)) return;
    e2eeDistributedRef.current = roomJid;
    const key = call.e2eeKey || generateCallKey();
    if (!call.e2eeKey) {
      dispatch(setCallE2eeKey({ key, callId: call.callId || null }));
    }
    void distributeCallKey(roomJid, call.callId || '', key);
  }, [
    callE2eeEnabled,
    isP2P,
    call.direction,
    call.roomJid,
    call.phase,
    call.callId,
    call.e2eeKey,
    dispatch,
  ]);
  useEffect(() => {
    if (call.phase === 'idle') e2eeDistributedRef.current = null;
  }, [call.phase]);
  // Re-send the already-generated key when a peer joins the LiveKit room. The
  // caller owns the key (it was dispatched by the effect above), so only the
  // outgoing side re-distributes; the joiner is online now, so the ephemeral
  // OMEMO signal reaches a peer who missed it at call start (e.g. woken by the
  // call push). Same key, so no rekey is needed for the 1-to-1 case; the newly
  // online peer simply receives it. No-op until the key exists.
  const redistributeCallKey = useCallback(() => {
    if (!callE2eeEnabled || isP2P || call.direction !== 'outgoing') return;
    const roomJid = call.roomJid;
    if (!roomJid || !call.e2eeKey) return;
    if (!isE2eeEnabled() || !isE2eeRoom(roomJid)) return;
    void distributeCallKey(roomJid, call.callId || '', call.e2eeKey);
  }, [
    callE2eeEnabled,
    isP2P,
    call.direction,
    call.roomJid,
    call.callId,
    call.e2eeKey,
  ]);
  // Whether THIS call should be end-to-end encrypted: the feature is on, the
  // chat's OMEMO is running (app gate), and the room is one the backend marked
  // e2ee. LiveKit needs the key provider at Room construction, so the session
  // is armed from this flag rather than waiting for the key.
  const callIsE2ee =
    callE2eeEnabled &&
    !isP2P &&
    !!call.roomJid &&
    isE2eeEnabled() &&
    isE2eeRoom(call.roomJid);
  // The overlay is mounted beside the chat (in XmppProvider), not inside the
  // chat root that carries the colour tokens, so in the dark scheme it
  // carries them itself. Light is left exactly as before (no tokens applied
  // here), so every literal fallback below still wins in light.
  const colorScheme = useResolvedColorScheme(config?.colorScheme);
  const darkTokenStyle = useThemeTokenStyle(
    config?.colors,
    config?.typography,
    'dark'
  );
  const callSchemeStyle = useMemo<React.CSSProperties>(
    () =>
      colorScheme === 'dark'
        ? ({
            display: 'contents',
            ...darkTokenStyle,
            '--ethora-call-text-muted': 'var(--ethora-color-text-muted)',
          } as React.CSSProperties)
        : { display: 'contents' },
    [colorScheme, darkTokenStyle]
  );

  const isOpen = enabled && call.phase !== 'idle';

  const hasUser = !!user?.xmppUsername;

  // OS notification settings, shared by the ring and the "Missed call" ones.
  const notificationScope = config?.pushNotifications?.serviceWorkerScope || '/';
  const pushServiceWorkerEnabled = config?.pushNotifications?.enabled === true;
  const pushIconPath = config?.pushNotifications?.iconPath || '/favicon.ico';
  const pushBadgePath =
    config?.pushNotifications?.badgePath ||
    config?.pushNotifications?.iconPath ||
    '/favicon.ico';

  useEffect(() => {
    if (isOpen) ensurePulseKeyframes();
  }, [isOpen]);

  // Other tabs of this origin: a ring that ends here (answered, declined,
  // cancelled by the caller) is announced to them, and a ring here that another
  // tab ended is ended quietly (no "Missed call", nothing sent to the caller).
  useEffect(
    () => startCallOutcomeSync(reduxStore),
    [reduxStore]
  );

  const ringEndsAt =
    call.ringExpiresAt ??
    (call.startedAt === null ? null : call.startedAt + CALL_RING_TIMEOUT_MS);
  // Give the server time to settle the call and deliver its final state.
  const resultDeadline =
    ringEndsAt === null ? null : ringEndsAt + CALL_RESULT_DELIVERY_TIMEOUT_MS;
  useEffect(() => {
    if (
      call.phase !== 'requesting' ||
      call.direction !== 'outgoing' ||
      resultDeadline === null
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      const current = reduxStore.getState().call;
      if (
        current.phase === 'requesting' &&
        current.direction === 'outgoing' &&
        current.startedAt === call.startedAt &&
        (!current.ringExpiresAt ||
          Date.now() >= current.ringExpiresAt + CALL_RESULT_DELIVERY_TIMEOUT_MS)
      ) {
        dispatch(setCallError(CALL_NO_ANSWER_MESSAGE));
      }
    }, Math.max(0, resultDeadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [call.phase, call.direction, call.startedAt, resultDeadline, dispatch, reduxStore]);

  const tokenExpiresAt = jwtExpiresAtMs(call.token);
  const answerUntil =
    call.answerUntil ??
    (call.startedAt === null
      ? null
      : Math.min(
          call.startedAt + CALL_RING_TIMEOUT_MS - CALL_ANSWER_BUFFER_MS,
          tokenExpiresAt === null ? Infinity : tokenExpiresAt - CALL_ANSWER_BUFFER_MS
        ));

  useEffect(() => {
    if (
      call.phase !== 'ringing-incoming' ||
      call.direction !== 'incoming' ||
      answerUntil === null
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      const ringing = reduxStore.getState().call;
      if (
        ringing.phase !== 'ringing-incoming' ||
        ringing.direction !== 'incoming' ||
        ringing.callId !== call.callId ||
        ringing.startedAt !== call.startedAt ||
        (ringing.answerUntil !== null && ringing.answerUntil > Date.now())
      ) {
        return;
      }
      const key = callNotificationKey(
        ringing.callId,
        ringing.roomBareName || ringing.roomJid
      );
      // Nobody answered. In a hidden tab leave a "Missed call" behind, the
      // same notification the service worker swaps its ring for at the answer
      // deadline (same tag and data, shown at most once): the worker wakes at the
      // same moment, finds the ring already closed and would otherwise return
      // with nothing shown. A visible tab saw the ring on screen and the call
      // log lands in the chat, so it gets no extra OS notification.
      if (
        typeof document !== 'undefined' &&
        document.visibilityState !== 'visible' &&
        hasUser
      ) {
        void showMissedCallNotification(
          {
            key,
            kind: ringing.kind === 'audio' ? 'audio' : 'video',
            callerName: ringing.roomName,
            roomBareName: ringing.roomBareName,
          },
          {
            icon: pushIconPath,
            badge: pushBadgePath,
            scope: notificationScope,
            useServiceWorker: pushServiceWorkerEnabled,
            onClick: () => window.focus(),
            text: {
              title: t(
                ringing.kind === 'audio' ? 'call.missedAudio' : 'call.missedVideo'
              ),
              body: t('notification.tapToOpen'),
            },
          }
        );
      }
      // A timeout is each tab's own: not announced to the others.
      silenceCallOutcome(key);
      markCallHandled(key);
      dispatch(declineIncomingCall());
    }, Math.max(0, answerUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [
    call.phase,
    call.direction,
    call.startedAt,
    call.callId,
    answerUntil,
    dispatch,
    hasUser,
    reduxStore,
    pushIconPath,
    pushBadgePath,
    notificationScope,
    pushServiceWorkerEnabled,
    t,
  ]);

  // Whenever a ring ends (answered, declined, cancelled by the caller, timed
  // out) its OS notification goes with it, whoever showed it: this page, or
  // the service worker while no page was listening. A new call replacing a ring
  // closes the old one's too.
  const ringKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const ringing =
      call.direction === 'incoming' && call.phase === 'ringing-incoming';
    const key = ringing
      ? callNotificationKey(call.callId, call.roomBareName || call.roomJid)
      : null;
    const previous = ringKeyRef.current;
    ringKeyRef.current = key;
    if (previous && previous !== key) {
      void closeCallNotifications(previous, notificationScope);
    }
  }, [
    call.direction,
    call.phase,
    call.callId,
    call.roomJid,
    call.roomBareName,
    notificationScope,
  ]);

  // An incoming call rings via this overlay whenever the tab is open and
  // focused (it now lives in XmppProvider - see that file - specifically so
  // this still happens on any in-app page, not just while <Chat> is
  // mounted). But the overlay itself is silent to a user who isn't looking
  // at the tab at all: backgrounded (another tab focused) or the browser
  // window minimized/hidden. The live call-token that opened this ring was
  // already intercepted before it could reach the normal message/push
  // pipeline (see callTokenStanza.ts), so without this, that case had no
  // notification at all - unlike the fully-offline path, which gets one via
  // the service worker's call-styled push. Re-checks on every visibility
  // flip while still ringing, not just once, so backgrounding mid-ring
  // still notifies.
  const isTabVisible = useTabVisibility();
  const notifiedIncomingCallKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const isRingingIncoming =
      call.direction === 'incoming' && call.phase === 'ringing-incoming';
    if (!isRingingIncoming) {
      notifiedIncomingCallKeyRef.current = null;
      return;
    }
    // This overlay lives above the login gate and never unmounts on
    // logout - without this, a call-state stanza that slips in on a still
    // -live socket (same class of bug as messageNotificationManager, see
    // MessageNotificationContext.tsx) could pop a "you're being called"
    // notification for a user the UI already shows as logged out.
    if (!user?.xmppUsername) return;
    if (isTabVisible) return; // ring modal is on screen - that IS the notification
    const key = callNotificationKey(
      call.callId,
      call.roomBareName || call.roomJid
    );
    if (notifiedIncomingCallKeyRef.current === key) return;
    notifiedIncomingCallKeyRef.current = key;
    // A ring whose push this tab did not ack is announced by the service worker
    // (it shows the notification): one OS notification per call, not two. A
    // ring this tab did ack was never announced by the worker, so leaving the
    // tab mid-ring notifies from here (same tag, so nothing is duplicated).
    if (wasCallRaisedFromPush(key)) return;

    const title = `${t(
      call.kind === 'audio' ? 'call.incomingAudio' : 'call.incomingVideo'
    )}${call.roomName ? ` · ${call.roomName}` : ''}`;
    void showCallNotification(
      title,
      {
        body: t('call.notification.tapToAnswer'),
        icon: config?.pushNotifications?.iconPath || '/favicon.ico',
        badge:
          config?.pushNotifications?.badgePath ||
          config?.pushNotifications?.iconPath ||
          '/favicon.ico',
        tag: callNotificationTag(key),
        requireInteraction: true,
        // Same call fields as the worker's own call notification, so an
        // Answer / Decline tap on it is routed the same way.
        data: {
          type: 'call',
          callId: call.callId || '',
          callToken: call.token || '',
          room: call.roomBareName || '',
          kind: call.kind,
          mode: call.mode,
          group: String(call.isGroup),
          ...(answerUntil === null ? {} : { answerUntil: String(answerUntil) }),
          callerName: call.roomName || '',
          callerXmppUsername: call.peerXmppUsername || '',
        },
      },
      {
        scope: notificationScope,
        useServiceWorker: config?.pushNotifications?.enabled === true,
        onClick: () => window.focus(),
        expiresAt: answerUntil,
        actions: [
          { action: 'answer', title: t('call.action.answer') },
          { action: 'decline', title: t('call.action.reject') },
        ],
      }
    );
  }, [
    call.direction,
    call.phase,
    call.kind,
    call.mode,
    call.isGroup,
    answerUntil,
    call.roomName,
    call.callId,
    call.roomJid,
    call.token,
    call.roomBareName,
    call.peerXmppUsername,
    isTabVisible,
    user?.xmppUsername,
    config?.pushNotifications?.enabled,
    config?.pushNotifications?.iconPath,
    config?.pushNotifications?.badgePath,
    notificationScope,
    t,
  ]);

  const noAnswer = call.phase === 'error' && call.error === CALL_NO_ANSWER_MESSAGE;
  const ringingHeader = useMemo(() => {
    if (noAnswer) return t('call.noAnswer');
    if (call.direction === 'incoming') {
      if (call.isGroup) {
        return t(
          call.kind === 'audio'
            ? 'call.incomingGroupAudio'
            : 'call.incomingGroupVideo'
        );
      }
      return t(
        call.kind === 'audio' ? 'call.incomingAudio' : 'call.incomingVideo'
      );
    }
    if (call.phase === 'requesting') return t('call.calling');
    if (call.phase === 'connecting') return t('call.connecting');
    if (call.phase === 'error') return t('call.failed');
    return t('call.title');
  }, [call.direction, call.phase, call.kind, call.isGroup, noAnswer, t]);

  const ringingSubtitle = useMemo(() => {
    // The card title is the room's name; make it clear it is a group ring.
    const label = call.isGroup
      ? t(call.kind === 'audio' ? 'call.groupAudioCall' : 'call.groupVideoCall')
      : t(call.kind === 'audio' ? 'call.audioCall' : 'call.videoCall');
    if (call.direction === 'incoming') {
      // "<person> is calling in <room>" once both are known.
      return call.isGroup && call.callerName && call.roomName
        ? t('call.callingIn', { name: call.callerName, room: call.roomName })
        : label;
    }
    if (call.phase === 'connecting') {
      return isP2P ? t('call.connecting') : t('call.connectingToRoom');
    }
    if (call.phase === 'error' && !noAnswer) return t('call.tryAgainLater');
    return label;
  }, [
    call.direction,
    call.kind,
    call.phase,
    call.isGroup,
    call.callerName,
    call.roomName,
    isP2P,
    noAnswer,
    t,
  ]);

  const terminateCall = useCallback(
    (state: CallSignalState) => {
      // Write a local "call ended" log entry BEFORE endCall() wipes the call
      // slice. The authoritative entry is a server call-state broadcast, but
      // that isn't guaranteed to arrive, so we synthesize our own. It's
      // deduped against any server copy by callId in addRoomMessage.
      const snap = store.getState().call;
      if (snap.roomJid && (snap.callId || snap.connectedAt)) {
        const durationMs = snap.connectedAt
          ? Math.max(0, Date.now() - snap.connectedAt)
          : 0;
        dispatch(
          addRoomMessage({
            roomJID: snap.roomJid,
            message: buildLocalCallLogMessage({
              callId: snap.callId || '',
              direction: snap.direction === 'incoming' ? 'incoming' : 'outgoing',
              durationMs,
              kind: snap.kind === 'audio' ? 'audio' : 'video',
              selfXmppUsername:
                store.getState().chatSettingStore.user?.xmppUsername || '',
            }),
          })
        );
      }
      sendCallStateSignal(state);
      dispatch(endCall());
    },
    [dispatch]
  );

  // Accept and Decline take the same per-call claim as the notification's
  // Answer and Decline (see callClaim): with the call ringing in several tabs,
  // only the tab that gets the claim acts, and the others' rings end when it
  // announces the outcome.
  const incomingKey = callNotificationKey(
    call.callId,
    call.roomBareName || call.roomJid
  );
  const acceptCall = useCallback(() => {
    runIfCallClaimed(incomingKey, () => dispatch(acceptIncomingCall()));
  }, [incomingKey, dispatch]);

  const declineCall = useCallback(() => {
    runIfCallClaimed(incomingKey, () => {
      // XMPP tells the caller when the socket is up; the REST decline covers a
      // dead socket (a ring that came from a push). p2p has no LiveKit
      // webhook, so the server learns of the decline (and relays it to the
      // caller) only from this report. A 1:1 LiveKit call is torn down by the
      // same REST decline. In a group call one member declining must not end
      // the room for everybody, so no REST decline is sent there.
      sendCallStateSignal('declined');
      if (call.mode === 'p2p') {
        reportCallDeclined(call.callId);
      } else if (!call.isGroup && call.callId) {
        void declineChatCall(call.callId);
      }
      dispatch(declineIncomingCall());
    });
  }, [incomingKey, call.mode, call.isGroup, call.callId, dispatch]);

  // Hang up / dismiss whatever call state we're in (used by Esc).
  const hangupCurrent = useCallback(() => {
    if (call.direction === 'incoming' && call.phase === 'ringing-incoming') {
      declineCall();
    } else if (call.phase === 'error') {
      dispatch(resetCall());
    } else {
      terminateCall(call.phase === 'requesting' ? 'cancelled' : 'ended');
    }
  }, [call.direction, call.phase, declineCall, terminateCall, dispatch]);

  const [minimized, setMinimized] = useState(false);
  const panel = useDraggable();
  const dialogRef = useRef<HTMLDivElement>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  // A call that's just an active session can be minimized; ringing/error are
  // always modal.
  const inSessionPhase =
    call.phase === 'connecting' || call.phase === 'in-call';
  const canRenderSession = isP2P
    ? inSessionPhase
    : !!call.token && inSessionPhase && !!livekitUrl;
  const isMinimized = minimized && canRenderSession;

  // Reset the minimized flag whenever the call ends, so the next call opens
  // full-screen.
  useEffect(() => {
    if (call.phase === 'idle') setMinimized(false);
  }, [call.phase]);

  // Esc = hang up (full modal only - a minimized panel shouldn't swallow Esc).
  useEffect(() => {
    if (!isOpen || isMinimized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        hangupCurrent();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isMinimized, hangupCurrent]);

  // Focus trap + restore for the modal dialog (full mode only).
  useEffect(() => {
    if (!isOpen || isMinimized) return;
    lastFocusedRef.current = (document.activeElement as HTMLElement) || null;
    const node = dialogRef.current;
    if (!node) return;
    const focusFirst = () => {
      const els = node.querySelectorAll<HTMLElement>(FOCUSABLE);
      (els[0] || node).focus();
    };
    focusFirst();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const els = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null
      );
      if (els.length === 0) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    node.addEventListener('keydown', onKeyDown);
    return () => {
      node.removeEventListener('keydown', onKeyDown);
      lastFocusedRef.current?.focus?.();
    };
  }, [isOpen, isMinimized]);

  if (!isOpen) {
    return null;
  }

  const showIncomingDecision =
    call.direction === 'incoming' && call.phase === 'ringing-incoming';
  const showSession = canRenderSession;

  const dialogAriaLabel =
    call.direction === 'incoming'
      ? ringingHeader
      : showSession
        ? t('call.with', {
            name: call.roomName || t('call.participant.default'),
          })
        : ringingHeader;

  // Screen-reader status announcement.
  const liveStatus = showSession
    ? t('call.with', { name: call.roomName || t('call.participant.default') })
    : `${ringingHeader}${call.roomName ? `, ${call.roomName}` : ''}`;

  // The active session lives in one stable element whether full or minimized,
  // so toggling minimize never unmounts VideoCallSession (LiveKit stays up).
  if (showSession) {
    return (
      <div style={callSchemeStyle} data-ethora-color-scheme={colorScheme}>
          <div aria-live="polite" role="status" style={visuallyHidden}>
            {liveStatus}
          </div>
          {!isMinimized && <div style={overlayBackdropStyle} aria-hidden="true" />}
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal={!isMinimized}
            aria-label={dialogAriaLabel}
            tabIndex={-1}
            onPointerDown={isMinimized ? panel.onPointerDown : undefined}
            style={
              isMinimized
                ? {
                    ...floatingPanelBase,
                    transform: panel.pos
                      ? `translate(${panel.pos.x}px, ${panel.pos.y}px)`
                      : undefined,
                  }
                : dialogWrapperStyle
            }
          >
            <div
              style={
                isMinimized
                  ? undefined
                  : call.kind === 'audio' && !call.isGroup
                    ? audioSessionCardStyle
                    : sessionCardStyle
              }
            >
              {isP2P ? (
                <P2PCallSession
                  kind={call.kind}
                  primaryColor={primaryColor}
                  icons={videoCallsConfig?.icons}
                  minimized={isMinimized}
                  onToggleMinimize={() => setMinimized((m) => !m)}
                  onHangup={() => terminateCall('ended')}
                />
              ) : (
                <VideoCallSession
                  token={call.token as string}
                  livekitUrl={livekitUrl}
                  kind={call.kind}
                  isGroup={call.isGroup}
                  primaryColor={primaryColor}
                  icons={videoCallsConfig?.icons}
                  startWithCameraOn={videoCallsConfig?.startWithCameraOn}
                  startWithMicOn={videoCallsConfig?.startWithMicOn}
                  showScreenShare={videoCallsConfig?.showScreenShare}
                  minimized={isMinimized}
                  onToggleMinimize={() => setMinimized((m) => !m)}
                  onConnected={() => dispatch(setCallPhase('in-call'))}
                  onError={(message) => dispatch(setCallError(message))}
                  onHangup={() => terminateCall('ended')}
                  e2ee={callIsE2ee}
                  e2eeKey={call.e2eeKey}
                  e2eeWorkerFactory={videoCallsConfig?.e2ee?.workerFactory}
                  onParticipantJoined={redistributeCallKey}
                  noAnswerDeadline={resultDeadline}
                  onNoAnswer={
                    call.direction === 'outgoing'
                      ? () => dispatch(setCallError(CALL_NO_ANSWER_MESSAGE))
                      : undefined
                  }
                />
              )}
            </div>
          </div>
      </div>
    );
  }

  return (
    <div style={callSchemeStyle} data-ethora-color-scheme={colorScheme}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={dialogAriaLabel}
        tabIndex={-1}
        style={overlayBackdropStyle}
      >
        <div aria-live="polite" role="status" style={visuallyHidden}>
          {liveStatus}
        </div>
        {showIncomingDecision ? (
          <RingingCard
            title={ringingHeader}
            subtitle={ringingSubtitle}
            roomName={call.roomName}
            kind={call.kind}
            variant="incoming"
            primaryColor={primaryColor}
            icons={videoCallsConfig?.icons}
            onAccept={acceptCall}
            onDecline={declineCall}
          />
        ) : call.phase === 'error' ? (
          <RingingCard
            title={ringingHeader}
            subtitle={ringingSubtitle}
            roomName={call.roomName}
            kind={call.kind}
            variant="error"
            primaryColor={primaryColor}
            errorMessage={
              noAnswer
                ? null
                : call.error ||
                  (!livekitUrl && !isP2P
                    ? t('call.error.missingLivekitUrl')
                    : null)
            }
            onDismiss={() => dispatch(resetCall())}
          />
        ) : (
          <RingingCard
            title={ringingHeader}
            subtitle={ringingSubtitle}
            roomName={call.roomName}
            kind={call.kind}
            variant="outgoing"
            primaryColor={primaryColor}
            icons={videoCallsConfig?.icons}
            onHangup={() => terminateCall('cancelled')}
          />
        )}
      </div>
    </div>
  );
};

// The runner is headless and owns the p2p controller; it is mounted beside the
// view (not inside it) so it outlives the ring -> session switch.
export const VideoCallOverlay: React.FC = () => (
  <>
    <P2PCallRunner />
    <VideoCallOverlayView />
  </>
);
