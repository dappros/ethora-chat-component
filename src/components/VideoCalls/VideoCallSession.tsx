import { translateCallText } from '../../calls/callText';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ConnectionState,
  ExternalE2EEKeyProvider,
  Room,
  RoomConnectOptions,
  RoomEvent,
  RoomOptions,
  Track,
  VideoPresets,
  isE2EESupported,
} from 'livekit-client';
import {
  RoomAudioRenderer,
  RoomContext,
  VideoTrack,
  useConnectionState,
  useParticipants,
  useRemoteParticipants,
  useSpeakingParticipants,
  useTrackToggle,
  useTracks,
} from '@livekit/components-react';
import type { TrackReference } from '@livekit/components-react';
import { useSelector } from 'react-redux';
import { RootState } from '../../roomStore';
import { HangUpIcon } from '../../assets/icons';
import { ProfileImagePlaceholder } from '../MainComponents/ProfileImagePlaceholder';
import { VideoCallIcons } from '../../types/models/config.model';
import { useDraggable } from '../../helpers/useDraggable';
import { useT } from '../../i18n/useT';

interface VideoCallSessionProps {
  token: string;
  livekitUrl: string;
  kind?: 'audio' | 'video';
  primaryColor?: string;
  /** Host icon overrides for the control bar. */
  icons?: VideoCallIcons;
  /** Start with the camera on (video calls). Default true. */
  startWithCameraOn?: boolean;
  /** Start with the microphone on. Default true. */
  startWithMicOn?: boolean;
  /** Show the screen-share control. Default true. */
  showScreenShare?: boolean;
  /** Render the compact floating-panel layout instead of the full screen. */
  minimized?: boolean;
  /** Toggle between full and minimized layouts (keeps the session mounted). */
  onToggleMinimize?: () => void;
  onConnected?: () => void;
  onError?: (message: string) => void;
  onHangup: () => void;
  /** Request end-to-end encryption of the media for this call. */
  e2ee?: boolean;
  /** The shared media key (base64), delivered over OMEMO. May arrive late. */
  e2eeKey?: string | null;
  /** Host-supplied factory for the LiveKit E2EE worker (see VideoCallsConfig). */
  e2eeWorkerFactory?: () => Worker;
  /**
   * A remote participant just joined the LiveKit room. The key owner uses this
   * to re-send the E2EE media key over OMEMO: the newcomer is online now, so a
   * peer who missed the ephemeral key at call start (e.g. woken by push) still
   * receives it. See VideoCallOverlay.
   */
  onParticipantJoined?: () => void;
  /**
   * Group room call: render every participant in a grid and keep the call
   * alive while other people remain. A 1:1 call (default) ends locally as
   * soon as the single remote peer leaves.
   */
  isGroup?: boolean;
  onNoAnswer?: () => void;
  noAnswerDeadline?: number | null;
}

const DEFAULT_PRIMARY = '#0052CD';
// Light surfaces read the chat's colour tokens with the original literals as
// fallbacks; VideoCallOverlay publishes the tokens (and the call-local muted
// text variable) around this component in the dark scheme only. The dark
// video stage / minimized bar below stay literal: they are dark in both
// schemes on purpose.
export const TEXT_PRIMARY = 'var(--ethora-color-text, #141414)';
export const TEXT_MUTED = 'var(--ethora-call-text-muted, #8c8c8c)';
export const SURFACE = 'var(--ethora-color-bg, #fff)';
export const SURFACE_MUTED = 'var(--ethora-color-chat-bg, #f3f6fc)';
export const DIVIDER = 'var(--ethora-color-bg-hover, #f0f0f0)';
export const DANGER = '#E53935';

// ---------- inline icon set ---------------------------------------------

// Clean, cohesive call-control glyphs (24px). The off variants overlay a
// two-tone diagonal slash - a thick `cutColor` line (matches the red muted
// button) under a thin icon-color line - so the slash reads clearly against
// the glyph on any background. `cutColor` defaults to the danger red used by
// the muted buttons.
export const MicOnIcon: React.FC<{ color?: string }> = ({ color = '#FFFFFF' }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <rect x="8.5" y="2" width="7" height="12" rx="3.5" fill={color} />
    <path
      d="M5 11a7 7 0 0 0 14 0"
      fill="none"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path
      d="M12 18v3M9 21h6"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

export const MicOffIcon: React.FC<{ color?: string; cutColor?: string }> = ({
  color = '#FFFFFF',
  cutColor = DANGER,
}) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <rect x="8.5" y="2" width="7" height="12" rx="3.5" fill={color} />
    <path
      d="M5 11a7 7 0 0 0 14 0"
      fill="none"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path
      d="M12 18v3M9 21h6"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
    />
    <line
      x1="3"
      y1="2"
      x2="21"
      y2="22"
      stroke={cutColor}
      strokeWidth="5"
      strokeLinecap="round"
    />
    <line
      x1="3"
      y1="2"
      x2="21"
      y2="22"
      stroke={color}
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

export const CamOnIcon: React.FC<{ color?: string }> = ({ color = '#FFFFFF' }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <rect x="2" y="6" width="14" height="12" rx="2.5" fill={color} />
    <path
      d="M17.5 10l4-2.6a1 1 0 0 1 1.5.85v7.5a1 1 0 0 1-1.5.85l-4-2.6Z"
      fill={color}
    />
  </svg>
);

export const CamOffIcon: React.FC<{ color?: string; cutColor?: string }> = ({
  color = '#FFFFFF',
  cutColor = DANGER,
}) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <rect x="2" y="6" width="14" height="12" rx="2.5" fill={color} />
    <path
      d="M17.5 10l4-2.6a1 1 0 0 1 1.5.85v7.5a1 1 0 0 1-1.5.85l-4-2.6Z"
      fill={color}
    />
    <line
      x1="2"
      y1="2"
      x2="22"
      y2="22"
      stroke={cutColor}
      strokeWidth="5"
      strokeLinecap="round"
    />
    <line
      x1="2"
      y1="2"
      x2="22"
      y2="22"
      stroke={color}
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

const ShareScreenIcon: React.FC<{ color?: string }> = ({
  color = '#FFFFFF',
}) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <rect
      x="1.5"
      y="3.5"
      width="21"
      height="14"
      rx="2.2"
      fill="none"
      stroke={color}
      strokeWidth="2"
    />
    <path d="M12 6l-4.2 4.5H10.4V14h3.2v-3.5h2.6Z" fill={color} />
    <path
      d="M8 21h8"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

export const MinimizeIcon: React.FC<{ color?: string }> = ({ color = '#FFFFFF' }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
    <path
      d="M6 14h6v6M18 10h-6V4"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ExpandIcon: React.FC<{ color?: string }> = ({ color = '#FFFFFF' }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
    <path
      d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

// ---------- helpers -----------------------------------------------------

export const hexToRgba = (hex: string, alpha: number): string => {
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

// Elapsed call seconds anchored to a value BOTH sides agree on: the moment
// the last participant joined (= when the call truly connected). LiveKit sets
// `joinedAt` server-side, so every client reads the same timestamp - unlike
// the old "start a local timer when I first see the peer" approach, where the
// caller and callee began counting at different local moments and drifted.
// Returns null until the peer is present (caller still sees "Ringing…").
const useSharedCallElapsed = (group = false): number | null => {
  const participants = useParticipants();
  const [, forceTick] = useState(0);

  const joinTimes = participants
    .map((p) => (p.joinedAt ? new Date(p.joinedAt).getTime() : 0))
    .filter((t) => t > 0);
  const peerPresent = participants.length >= 2;
  // 1:1: the call connected when the LAST of the two joined. Group: it began
  // when the first participant joined, later joiners do not restart the clock.
  const anchor =
    peerPresent && joinTimes.length >= 2
      ? group
        ? Math.min(...joinTimes)
        : Math.max(...joinTimes)
      : null;

  useEffect(() => {
    if (anchor === null) return;
    const id = window.setInterval(() => forceTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [anchor]);

  if (anchor === null) return null;
  return Math.max(0, Math.floor((Date.now() - anchor) / 1000));
};

export const formatDuration = (totalSeconds: number): string => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
};

// 48px chat-component-sized round control button. Three styles:
//  - 'neutral': light surface, dark icon (mic on, cam on, share off)
//  - 'active': primary-tinted surface, primary icon (share on)
//  - 'danger': red surface, white icon (mic off, cam off, hangup)
type ToneVariant = 'neutral' | 'active' | 'danger';

export const toneStyle = (
  tone: ToneVariant,
  primary: string,
  background: string = SURFACE_MUTED
): React.CSSProperties => {
  if (tone === 'danger') {
    return { background: DANGER, color: '#FFFFFF', border: 'none' };
  }
  if (tone === 'active') {
    return {
      background: hexToRgba(primary, 0.12),
      color: primary,
      border: `1px solid ${hexToRgba(primary, 0.25)}`,
    };
  }
  return {
    background,
    color: TEXT_PRIMARY,
    border: `1px solid ${DIVIDER}`,
  };
};

export const controlButtonBase: React.CSSProperties = {
  width: 48,
  height: 48,
  borderRadius: 999,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxShadow: '0 2px 6px rgba(0, 0, 0, 0.06)',
  transition: 'background 200ms ease, transform 120ms ease',
};

// Audio-call pulse keyframes - same animation, light surface.
const AUDIO_PULSE_STYLE_ID = 'ethora-audio-call-pulse-keyframes';
const ensureAudioPulseKeyframes = () => {
  if (typeof document === 'undefined') return;
  if (document.getElementById(AUDIO_PULSE_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = AUDIO_PULSE_STYLE_ID;
  style.textContent = `
    @keyframes ethora-audio-call-pulse {
      0% { transform: scale(0.94); opacity: 0.5; }
      70% { transform: scale(1.35); opacity: 0; }
      100% { transform: scale(0.94); opacity: 0; }
    }
  `;
  document.head.appendChild(style);
};

// ---------- shared controls --------------------------------------------

interface CallControlsProps {
  primaryColor: string;
  onHangup: () => void;
  includeCamera?: boolean;
  includeScreenShare?: boolean;
  layout?: 'light' | 'overlay';
  icons?: VideoCallIcons;
}

const CallControls: React.FC<CallControlsProps> = ({
  primaryColor,
  onHangup,
  includeCamera = false,
  includeScreenShare = false,
  layout = 'light',
  icons,
}) => {
  const t = useT();
  const mic = useTrackToggle({ source: Track.Source.Microphone });
  const cam = useTrackToggle({ source: Track.Source.Camera });
  const screen = useTrackToggle({ source: Track.Source.ScreenShare });

  // For controls overlaid on dark video, use translucent dark surfaces so
  // the bar reads as a glass tray. For the light audio screen, use the
  // chat's neutral surface tokens.
  const neutralBg = layout === 'overlay' ? 'rgba(255,255,255,0.14)' : SURFACE_MUTED;
  const neutralBorder =
    layout === 'overlay' ? 'rgba(255,255,255,0.18)' : DIVIDER;
  const iconColor = layout === 'overlay' ? '#FFFFFF' : TEXT_PRIMARY;

  return (
    <div
      style={{
        display: 'flex',
        gap: 16,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <button
        onClick={() => mic.toggle()}
        aria-label={mic.enabled ? t('call.action.muteMic') : t('call.action.unmuteMic')}
        title={mic.enabled ? t('call.notification.mute') : t('call.notification.unmute')}
        style={{
          ...controlButtonBase,
          ...(mic.enabled
            ? { background: neutralBg, color: iconColor, border: `1px solid ${neutralBorder}` }
            : toneStyle('danger', primaryColor)),
        }}
      >
        {mic.enabled
          ? icons?.micOn ?? <MicOnIcon color={iconColor} />
          : icons?.micOff ?? <MicOffIcon />}
      </button>

      {includeCamera && (
        <button
          onClick={() => cam.toggle()}
          aria-label={cam.enabled ? t('call.action.stopCamera') : t('call.action.startCamera')}
          title={cam.enabled ? t('call.notification.cameraOff') : t('call.notification.cameraOn')}
          style={{
            ...controlButtonBase,
            ...(cam.enabled
              ? { background: neutralBg, color: iconColor, border: `1px solid ${neutralBorder}` }
              : toneStyle('danger', primaryColor)),
          }}
        >
          {cam.enabled
            ? icons?.cameraOn ?? <CamOnIcon color={iconColor} />
            : icons?.cameraOff ?? <CamOffIcon />}
        </button>
      )}

      {includeScreenShare && (
        <button
          onClick={() => screen.toggle()}
          aria-label={
            screen.enabled ? t('call.action.stopSharing') : t('call.action.shareScreen')
          }
          title={screen.enabled ? t('call.action.stopSharing') : t('call.action.shareScreen')}
          style={{
            ...controlButtonBase,
            ...(screen.enabled
              ? toneStyle('active', primaryColor)
              : { background: neutralBg, color: iconColor, border: `1px solid ${neutralBorder}` }),
          }}
        >
          {screen.enabled
            ? icons?.screenShareOn ?? (
                <ShareScreenIcon color={primaryColor} />
              )
            : icons?.screenShareOff ?? <ShareScreenIcon color={iconColor} />}
        </button>
      )}

      <button
        onClick={onHangup}
        aria-label={t('call.action.end')}
        title={t('call.action.end')}
        style={{
          ...controlButtonBase,
          ...toneStyle('danger', primaryColor),
        }}
      >
        {icons?.hangup ?? <HangUpIcon color="#FFFFFF" />}
      </button>
    </div>
  );
};

// ---------- video content ----------------------------------------------

const VideoCallContent: React.FC<{
  primaryColor: string;
  onHangup: () => void;
  icons?: VideoCallIcons;
  showScreenShare?: boolean;
  onToggleMinimize?: () => void;
}> = ({
  primaryColor,
  onHangup,
  icons,
  showScreenShare = true,
  onToggleMinimize,
}) => {
  const t = useT();
  const roomName = useSelector((state: RootState) => state.call.roomName);
  const remoteParticipants = useRemoteParticipants();
  const peerJoined = remoteParticipants.length > 0;

  const cameraTracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: false }],
    { onlySubscribed: false }
  );
  const screenTracks = useTracks(
    [{ source: Track.Source.ScreenShare, withPlaceholder: false }],
    { onlySubscribed: false }
  );
  const micTracks = useTracks(
    [{ source: Track.Source.Microphone, withPlaceholder: false }],
    { onlySubscribed: false }
  );

  const localCamera = cameraTracks.find((t) => t.participant.isLocal);
  const remoteCamera = cameraTracks.find((t) => !t.participant.isLocal);
  const remoteScreen = screenTracks.find((t) => !t.participant.isLocal);
  const remoteMic = micTracks.find((t) => !t.participant.isLocal);
  const localMic = micTracks.find((t) => t.participant.isLocal);
  // Peer's mic is "muted" when they have no published audio track or it's
  // muted. Only show once they've joined to avoid a false badge while ringing.
  const remoteMuted =
    peerJoined && (!remoteMic || remoteMic.publication?.isMuted !== false);
  const localMuted = !localMic || localMic.publication?.isMuted !== false;

  // A TrackReference exists even when the camera is muted/off. We render our
  // OWN <VideoTrack> (not LiveKit's ParticipantTile) so there's no built-in
  // grey-silhouette placeholder, name label or connection bars - and we only
  // mount the <video> for a live, unmuted track so the layout never jumps
  // between an avatar and a video of a different size/position.
  const hasLiveVideo = (t: typeof remoteCamera): boolean =>
    !!t && !!t.publication && !t.publication.isMuted && !!t.publication.track;

  const remoteScreenLive = hasLiveVideo(remoteScreen);
  const remoteCameraLive = hasLiveVideo(remoteCamera);
  const localCameraLive = hasLiveVideo(localCamera);
  const mainTrack = remoteScreenLive
    ? remoteScreen
    : remoteCameraLive
      ? remoteCamera
      : null;

  // Shared, server-anchored duration so both sides show the same time.
  const elapsed = useSharedCallElapsed();
  const headerStatus = elapsed === null ? t('call.status.ringing') : formatDuration(elapsed);

  // Draggable self-view (picture-in-picture). Offset from its default corner.
  const selfView = useDraggable();

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        // Video stage stays dark - that's the convention for video tiles
        // (high contrast for skin tones), but the rest of the chrome
        // (top bar, controls tray) uses the chat's light tokens.
        background: '#0B1220',
      }}
    >
      {/* Top header strip - matches the chat header pattern */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          padding: '14px 20px',
          background:
            'linear-gradient(180deg, rgba(0,0,0,0.55), rgba(0,0,0,0))',
          color: '#FFFFFF',
          zIndex: 10,
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
        }}
      >
        <span style={{ fontSize: 15, fontWeight: 600 }}>
          {roomName || t('call.videoCall')}
        </span>
        <span
          style={{
            fontSize: 13,
            color: 'rgba(255,255,255,0.7)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {headerStatus}
        </span>
        {remoteMuted && (
          <span
            style={{
              marginTop: 4,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              alignSelf: 'flex-start',
              padding: '3px 8px',
              borderRadius: 999,
              background: 'rgba(0,0,0,0.45)',
              fontSize: 12,
              color: '#fff',
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
              <rect x="8.5" y="2" width="7" height="12" rx="3.5" fill="#fff" />
              <path
                d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"
                stroke="#fff"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <line x1="3" y1="3" x2="21" y2="21" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
            </svg>
            {t('call.participant.micOff')}
          </span>
        )}
      </div>

      {onToggleMinimize && (
        <button
          onClick={onToggleMinimize}
          aria-label={t('call.action.minimize')}
          title={t('call.action.minimize')}
          style={{
            position: 'absolute',
            top: 12,
            insetInlineEnd: 12,
            zIndex: 11,
            width: 36,
            height: 36,
            borderRadius: 999,
            border: 'none',
            background: 'rgba(255,255,255,0.14)',
            color: '#FFFFFF',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <MinimizeIcon />
        </button>
      )}

      {/* Main stage: remote video AND placeholder both absolutely fill the
          same box, so toggling between them never shifts layout. The video
          sits on top when live; otherwise the centered avatar shows. */}
      <div style={{ position: 'absolute', inset: 0 }}>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            color: '#FFFFFF',
            padding: 24,
          }}
        >
          <ProfileImagePlaceholder name={roomName || t('call.videoCall')} size={120} />
          <div style={{ fontSize: 20, fontWeight: 500 }}>
            {roomName || t('call.videoCall')}
          </div>
          <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.65)' }}>
            {peerJoined ? t('call.status.peerCameraOff') : t('call.status.ringing')}
          </div>
        </div>
        {mainTrack && (
          <VideoTrack
            trackRef={mainTrack as TrackReference}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              background: '#0B1220',
            }}
          />
        )}
      </div>

      {/* Local self-view - draggable picture-in-picture. Only mount the tile
          when our camera is actually producing video; otherwise a small
          avatar instead of a black rectangle. */}
      <div
        onPointerDown={selfView.onPointerDown}
        style={{
          position: 'absolute',
          right: 16,
          bottom: 96,
          width: 200,
          height: 112,
          borderRadius: 16,
          overflow: 'hidden',
          background: '#111827',
          border: '1px solid rgba(255,255,255,0.18)',
          boxShadow: '0 8px 20px rgba(0,0,0,0.35)',
          zIndex: 20,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'grab',
          touchAction: 'none',
          transform: selfView.pos
            ? `translate(${selfView.pos.x}px, ${selfView.pos.y}px)`
            : undefined,
        }}
      >
        {localCameraLive && localCamera ? (
          <VideoTrack
            trackRef={localCamera as TrackReference}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              // Mirror the local self-view like every major call app.
              transform: 'scaleX(-1)',
            }}
          />
        ) : (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 6,
              color: 'rgba(255,255,255,0.7)',
            }}
          >
            <ProfileImagePlaceholder name={t('call.participant.you')} size={44} />
            <span style={{ fontSize: 12 }}>{t('call.status.cameraOff')}</span>
          </div>
        )}
        {localMuted && (
          <span
            aria-label={t('call.selfMuted')}
            title={t('call.selfMuted')}
            style={{
              position: 'absolute',
              insetInlineStart: 8,
              bottom: 8,
              width: 26,
              height: 26,
              borderRadius: 999,
              background: DANGER,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
              <rect x="8.5" y="2" width="7" height="12" rx="3.5" fill="#fff" />
              <path
                d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"
                stroke="#fff"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <line x1="3" y1="3" x2="21" y2="21" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </span>
        )}
      </div>

      {/* Bottom control tray */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 30,
          padding: '16px',
          background:
            'linear-gradient(0deg, rgba(0,0,0,0.55), rgba(0,0,0,0))',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <CallControls
          primaryColor={primaryColor}
          onHangup={onHangup}
          includeCamera
          includeScreenShare={showScreenShare}
          layout="overlay"
          icons={icons}
        />
      </div>

      <RoomAudioRenderer />
    </div>
  );
};

// ---------- audio content ----------------------------------------------

const AudioCallContent: React.FC<{
  primaryColor: string;
  onHangup: () => void;
  icons?: VideoCallIcons;
  onToggleMinimize?: () => void;
  deviceError?: string | null;
  onDismissDeviceError?: () => void;
}> = ({
  primaryColor,
  onHangup,
  icons,
  onToggleMinimize,
  deviceError,
  onDismissDeviceError,
}) => {
  const t = useT();
  const connectionState = useConnectionState();
  const isConnected = connectionState === ConnectionState.Connected;

  const roomName = useSelector((state: RootState) => state.call.roomName);

  const speakingParticipants = useSpeakingParticipants();
  const peerSpeaking = speakingParticipants.some((p) => !p.isLocal);
  const remoteParticipants = useRemoteParticipants();
  const peerJoined = remoteParticipants.length > 0;
  const micTracks = useTracks(
    [{ source: Track.Source.Microphone, withPlaceholder: false }],
    { onlySubscribed: false }
  );
  const remoteMic = micTracks.find((t) => !t.participant.isLocal);
  const remoteMuted =
    peerJoined && (!remoteMic || remoteMic.publication?.isMuted !== false);

  const { enabled: micEnabled } = useTrackToggle({
    source: Track.Source.Microphone,
  });

  useEffect(() => {
    ensureAudioPulseKeyframes();
  }, []);

  // Shared, server-anchored duration (same on both sides). Null until the
  // peer joins, so the dialer keeps seeing "Ringing…" until the callee picks
  // up rather than flipping to 00:00 when its own token arrives.
  const elapsed = useSharedCallElapsed();

  const statusText = (() => {
    if (elapsed !== null) return formatDuration(elapsed);
    if (isConnected) return t('call.status.ringing');
    return t('call.connecting');
  })();

  return (
    // No fixed/100% height here (unlike the video-call layout) - this card
    // is sized to its content (see audioSessionCardStyle's max-height, not
    // height). Deliberate, uneven spacing instead of one uniform gap: a
    // small gap under the "Audio call" eyebrow label, a generous gap before
    // the identity block (the establishing shot of the screen), and the
    // biggest gap before the controls - they're a different zone (actions,
    // not identity) and read better set apart from it.
    <div
      style={{
        position: 'relative',
        width: '100%',
        boxSizing: 'border-box',
        background: SURFACE,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        color: TEXT_PRIMARY,
        padding: '28px 24px 24px',
      }}
    >
      <div
        style={{
          fontSize: 14,
          color: TEXT_MUTED,
          fontWeight: 400,
        }}
      >
        Audio call
      </div>

      {onToggleMinimize && (
        <button
          onClick={onToggleMinimize}
          aria-label={t('call.action.minimize')}
          title={t('call.action.minimize')}
          style={{
            position: 'absolute',
            top: 12,
            insetInlineEnd: 12,
            width: 36,
            height: 36,
            borderRadius: 999,
            border: `1px solid ${DIVIDER}`,
            background: SURFACE_MUTED,
            color: TEXT_PRIMARY,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <MinimizeIcon color={TEXT_PRIMARY} />
        </button>
      )}

      <div
        style={{
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 18,
          marginTop: 28,
        }}
      >
        <div
          style={{
            position: 'relative',
            width: 168,
            height: 168,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {peerSpeaking && (
            <>
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: '50%',
                  border: `2px solid ${hexToRgba(primaryColor, 0.45)}`,
                  background: 'transparent',
                  animation:
                    'ethora-audio-call-pulse 1.6s ease-out infinite',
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
                  animation:
                    'ethora-audio-call-pulse 1.6s ease-out infinite',
                  animationDelay: '0.8s',
                }}
              />
            </>
          )}
          <div style={{ position: 'relative', zIndex: 1 }}>
            <ProfileImagePlaceholder
              name={roomName || t('call.audioCall')}
              size={120}
            />
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 6,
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
            {roomName || t('call.audioCall')}
          </div>
          <div
            style={{
              fontSize: 16,
              color: TEXT_MUTED,
              fontWeight: 400,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {statusText}
          </div>
          {deviceError ? (
            // Supersedes the plain "muted" pill below - when access is
            // actually blocked, micEnabled is also false, and showing both
            // just repeats the same fact twice. This is that same pill's
            // visual language (light fill, hairline border, same radius
            // family), just wide enough to hold the full explanation and
            // wrap instead of a full-width alert box.
            <div
              role="alert"
              style={{
                marginTop: 6,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                maxWidth: 260,
                boxSizing: 'border-box',
                textAlign: 'start',
                fontSize: 13,
                color: DANGER,
                background: 'rgba(229,57,53,0.06)',
                border: `1px solid ${hexToRgba(DANGER, 0.18)}`,
                padding: '6px 10px 6px 12px',
                borderRadius: 14,
                lineHeight: 1.35,
              }}
            >
              <span style={{ flex: 1 }}>{translateCallText(deviceError, t)}</span>
              {onDismissDeviceError && (
                <button
                  onClick={onDismissDeviceError}
                  aria-label={t('call.action.dismiss')}
                  style={{
                    flexShrink: 0,
                    border: 'none',
                    background: 'transparent',
                    color: DANGER,
                    cursor: 'pointer',
                    fontSize: 15,
                    lineHeight: 1,
                    padding: 0,
                  }}
                >
                  ×
                </button>
              )}
            </div>
          ) : (
            !micEnabled && (
              <div
                style={{
                  marginTop: 6,
                  fontSize: 13,
                  color: DANGER,
                  background: 'rgba(229,57,53,0.06)',
                  border: `1px solid ${hexToRgba(DANGER, 0.18)}`,
                  padding: '4px 10px',
                  borderRadius: 999,
                }}
              >
                {t('call.selfMuted')}
              </div>
            )
          )}
          {remoteMuted && (
            <div
              style={{
                marginTop: 6,
                fontSize: 13,
                color: TEXT_MUTED,
                background: SURFACE_MUTED,
                border: `1px solid ${DIVIDER}`,
                padding: '4px 10px',
                borderRadius: 999,
              }}
            >
              {t('call.peerMuted', {
                name: roomName || t('call.participant.default'),
              })}
            </div>
          )}
        </div>
      </div>

      <div style={{ flexShrink: 0, marginTop: 32 }}>
        <CallControls
          primaryColor={primaryColor}
          onHangup={onHangup}
          icons={icons}
        />
      </div>

      <RoomAudioRenderer />
    </div>
  );
};

// ---------- group content ----------------------------------------------

const trackIsLive = (t: { publication?: any } | undefined): boolean =>
  !!t && !!t.publication && !t.publication.isMuted && !!t.publication.track;

interface ParticipantTileProps {
  name: string;
  isLocal: boolean;
  video: TrackReference | null;
  muted: boolean;
  speaking: boolean;
  primaryColor: string;
  dark: boolean;
  isScreen?: boolean;
}

// One participant in the group grid: live video when there is one, otherwise
// an avatar. Same visual language as the 1:1 stage (dark tiles for video
// calls, light cards for audio calls).
const ParticipantTile: React.FC<ParticipantTileProps> = ({
  name,
  isLocal,
  video,
  muted,
  speaking,
  primaryColor,
  dark,
  isScreen,
}) => {
  const t = useT();
  const shownName =
    isLocal && name !== t('call.participant.you')
      ? `${name} (${t('call.participant.you')})`
      : name;
  return (
  <div
    style={{
      position: 'relative',
      minHeight: dark ? 0 : 150,
      aspectRatio: dark ? '16 / 9' : undefined,
      borderRadius: 16,
      overflow: 'hidden',
      background: dark ? '#111827' : SURFACE_MUTED,
      border: speaking
        ? `2px solid ${hexToRgba(primaryColor, 0.9)}`
        : `1px solid ${dark ? 'rgba(255,255,255,0.12)' : DIVIDER}`,
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      color: dark ? '#FFFFFF' : TEXT_PRIMARY,
    }}
  >
    {video ? (
      <VideoTrack
        trackRef={video}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: isScreen ? 'contain' : 'cover',
          background: '#0B1220',
          // Mirror our own camera like every call app; never a screen share.
          transform: isLocal && !isScreen ? 'scaleX(-1)' : undefined,
        }}
      />
    ) : (
      <ProfileImagePlaceholder name={name} size={dark ? 64 : 72} />
    )}
    <div
      style={{
        position: video ? 'absolute' : 'static',
        insetInlineStart: 8,
        bottom: 8,
        maxWidth: 'calc(100% - 16px)',
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: video ? '3px 8px' : 0,
        borderRadius: 999,
        background: video ? 'rgba(0,0,0,0.5)' : 'transparent',
        color: video || dark ? '#FFFFFF' : TEXT_PRIMARY,
        fontSize: 13,
      }}
    >
      {muted && (
        <span
          aria-label={t('call.participant.micOff')}
          title={t('call.participant.micOff')}
          style={{
            width: 18,
            height: 18,
            borderRadius: 999,
            background: DANGER,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none">
            <rect x="8.5" y="2" width="7" height="12" rx="3.5" fill="#fff" />
            <path
              d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"
              stroke="#fff"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <line
              x1="3"
              y1="3"
              x2="21"
              y2="21"
              stroke="#fff"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </span>
      )}
      <span
        style={{
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {isScreen ? t('call.participant.screen', { name: shownName }) : shownName}
      </span>
    </div>
  </div>
  );
};

// Group calls: a grid of everyone in the room instead of the 1:1 "remote
// fills the stage, me in a corner" layout. Works for audio (avatars) and video
// (camera tiles + shared screens). Nothing here assumes exactly two people.
const GroupCallContent: React.FC<{
  kind: 'audio' | 'video';
  primaryColor: string;
  onHangup: () => void;
  icons?: VideoCallIcons;
  showScreenShare?: boolean;
  onToggleMinimize?: () => void;
  deviceError?: string | null;
  onDismissDeviceError?: () => void;
}> = ({
  kind,
  primaryColor,
  onHangup,
  icons,
  showScreenShare = true,
  onToggleMinimize,
  deviceError,
  onDismissDeviceError,
}) => {
  const t = useT();
  const roomName = useSelector((state: RootState) => state.call.roomName);
  const participants = useParticipants();
  const speaking = useSpeakingParticipants();
  const connectionState = useConnectionState();
  const cameraTracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: false }],
    { onlySubscribed: false }
  );
  const screenTracks = useTracks(
    [{ source: Track.Source.ScreenShare, withPlaceholder: false }],
    { onlySubscribed: false }
  );
  const micTracks = useTracks(
    [{ source: Track.Source.Microphone, withPlaceholder: false }],
    { onlySubscribed: false }
  );
  const elapsed = useSharedCallElapsed(true);
  const dark = kind === 'video';

  useEffect(() => {
    ensureAudioPulseKeyframes();
  }, []);

  // Local participant first, then the others in join order.
  const ordered = [...participants].sort(
    (a, b) => Number(b.isLocal) - Number(a.isLocal)
  );
  const speakingIds = new Set(speaking.map((p) => p.identity));

  const nameOf = (p: { name?: string; identity: string; isLocal: boolean }) =>
    (p.name || p.identity || (p.isLocal ? t('call.participant.you') : t('call.participant.default'))) as string;

  const statusText =
    elapsed !== null
      ? `${participants.length} participants · ${formatDuration(elapsed)}`
      : connectionState === ConnectionState.Connected
        ? t('call.status.waitingForOthers')
        : t('call.connecting');

  const tiles: React.ReactNode[] = [];
  for (const p of ordered) {
    const screen = screenTracks.find((t) => t.participant.identity === p.identity);
    if (kind === 'video' && trackIsLive(screen)) {
      tiles.push(
        <ParticipantTile
          key={`${p.identity}:screen`}
          name={nameOf(p)}
          isLocal={p.isLocal}
          video={screen as TrackReference}
          muted={false}
          speaking={false}
          primaryColor={primaryColor}
          dark={dark}
          isScreen
        />
      );
    }
    const camera = cameraTracks.find((t) => t.participant.identity === p.identity);
    const mic = micTracks.find((t) => t.participant.identity === p.identity);
    tiles.push(
      <ParticipantTile
        key={p.identity}
        name={nameOf(p)}
        isLocal={p.isLocal}
        video={kind === 'video' && trackIsLive(camera) ? (camera as TrackReference) : null}
        muted={!mic || mic.publication?.isMuted !== false}
        speaking={speakingIds.has(p.identity)}
        primaryColor={primaryColor}
        dark={dark}
      />
    );
  }

  const title = roomName || (kind === 'video' ? t('call.groupVideoCall') : t('call.groupAudioCall'));

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        background: dark ? '#0B1220' : SURFACE,
        color: dark ? '#FFFFFF' : TEXT_PRIMARY,
      }}
    >
      <div
        style={{
          padding: '14px 56px 10px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          flexShrink: 0,
        }}
      >
        <span style={{ fontSize: 15, fontWeight: 600 }}>{title}</span>
        <span
          style={{
            fontSize: 13,
            color: dark ? 'rgba(255,255,255,0.7)' : TEXT_MUTED,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {statusText}
        </span>
      </div>

      {onToggleMinimize && (
        <button
          onClick={onToggleMinimize}
          aria-label={t('call.action.minimize')}
          title={t('call.action.minimize')}
          style={{
            position: 'absolute',
            top: 12,
            insetInlineEnd: 12,
            zIndex: 11,
            width: 36,
            height: 36,
            borderRadius: 999,
            border: dark ? 'none' : `1px solid ${DIVIDER}`,
            background: dark ? 'rgba(255,255,255,0.14)' : SURFACE_MUTED,
            color: dark ? '#FFFFFF' : TEXT_PRIMARY,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <MinimizeIcon color={dark ? '#FFFFFF' : TEXT_PRIMARY} />
        </button>
      )}

      {deviceError && kind === 'audio' && (
        <div
          role="alert"
          style={{
            margin: '0 20px 8px',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
            color: DANGER,
            background: 'rgba(229,57,53,0.06)',
            border: `1px solid ${hexToRgba(DANGER, 0.18)}`,
            padding: '6px 10px 6px 12px',
            borderRadius: 14,
          }}
        >
          <span style={{ flex: 1 }}>{translateCallText(deviceError, t)}</span>
          {onDismissDeviceError && (
            <button
              onClick={onDismissDeviceError}
              aria-label={t('call.action.dismiss')}
              style={{
                border: 'none',
                background: 'transparent',
                color: DANGER,
                cursor: 'pointer',
                fontSize: 15,
                lineHeight: 1,
                padding: 0,
              }}
            >
              ×
            </button>
          )}
        </div>
      )}

      <div
        data-testid="group-call-grid"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          padding: '4px 12px 12px',
          display: 'grid',
          gridTemplateColumns: `repeat(auto-fit, minmax(${dark ? 220 : 140}px, 1fr))`,
          gridAutoRows: dark ? undefined : 'min-content',
          alignContent: 'start',
          gap: 8,
        }}
      >
        {tiles}
      </div>

      <div
        style={{
          flexShrink: 0,
          padding: '12px 16px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: dark
            ? 'linear-gradient(0deg, rgba(0,0,0,0.55), rgba(0,0,0,0))'
            : undefined,
        }}
      >
        <CallControls
          primaryColor={primaryColor}
          onHangup={onHangup}
          includeCamera={kind === 'video'}
          includeScreenShare={kind === 'video' && showScreenShare}
          layout={dark ? 'overlay' : 'light'}
          icons={icons}
        />
      </div>

      <RoomAudioRenderer />
    </div>
  );
};

// ---------- peer-leave watcher -----------------------------------------

// End a 1:1 call locally as soon as the remote peer leaves the LiveKit room
// (they hung up, dropped, or closed the tab). Without this the survivor sits
// on a "Ringing…" screen forever, because the only other teardown path is an
// XMPP `call-state ended` signal that isn't guaranteed to arrive. Fires once,
// and only after the peer had actually joined (so the outgoing "Ringing…"
// pre-answer state, where remoteParticipants is legitimately 0, is ignored).
const PeerLeaveWatcher: React.FC<{ onPeerLeft: () => void }> = ({
  onPeerLeft,
}) => {
  const remoteParticipants = useRemoteParticipants();
  const everJoinedRef = useRef(false);
  const firedRef = useRef(false);
  const cbRef = useRef(onPeerLeft);
  useEffect(() => {
    cbRef.current = onPeerLeft;
  }, [onPeerLeft]);
  useEffect(() => {
    if (remoteParticipants.length > 0) {
      everJoinedRef.current = true;
      return;
    }
    if (everJoinedRef.current && !firedRef.current) {
      firedRef.current = true;
      cbRef.current?.();
    }
  }, [remoteParticipants.length]);
  return null;
};

const NoAnswerWatcher: React.FC<{ onNoAnswer: () => void; deadline: number }> = ({
  onNoAnswer,
  deadline,
}) => {
  const remoteParticipants = useRemoteParticipants();
  const peerJoined = remoteParticipants.length > 0;
  const everJoinedRef = useRef(false);
  const cbRef = useRef(onNoAnswer);
  useEffect(() => {
    cbRef.current = onNoAnswer;
  }, [onNoAnswer]);
  if (peerJoined) everJoinedRef.current = true;
  useEffect(() => {
    if (everJoinedRef.current) return;
    const timer = window.setTimeout(() => {
      if (!everJoinedRef.current) cbRef.current?.();
    }, Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [deadline, peerJoined]);
  return null;
};

// ---------- compact (minimized) content --------------------------------

// Rendered inside the same RoomContext as the full UI, so the LiveKit room
// stays connected while the call is minimized. Shows just enough to keep the
// call usable while the user is back in the chat: name, timer, mute, hangup,
// and expand. The whole bar is the drag handle (the parent panel handles the
// pointer events) except the buttons.
const CompactCallContent: React.FC<{
  primaryColor: string;
  onHangup: () => void;
  onToggleMinimize?: () => void;
  icons?: VideoCallIcons;
  isGroup?: boolean;
}> = ({ primaryColor, onHangup, onToggleMinimize, icons, isGroup }) => {
  const t = useT();
  const roomName = useSelector((state: RootState) => state.call.roomName);
  const elapsed = useSharedCallElapsed(isGroup);
  const mic = useTrackToggle({ source: Track.Source.Microphone });

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '10px 12px',
        width: '100%',
        boxSizing: 'border-box',
        color: '#fff',
      }}
    >
      <ProfileImagePlaceholder name={roomName || t('call.title')} size={36} />
      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
        <span
          style={{
            fontSize: 14,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {roomName || t('call.title')}
        </span>
        <span
          style={{
            fontSize: 12,
            color: 'rgba(255,255,255,0.7)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {elapsed === null
            ? isGroup
              ? t('call.status.waitingForOthers')
              : t('call.status.ringing')
            : formatDuration(elapsed)}
        </span>
      </div>

      <button
        onClick={() => mic.toggle()}
        aria-label={mic.enabled ? t('call.action.muteMic') : t('call.action.unmuteMic')}
        title={mic.enabled ? t('call.notification.mute') : t('call.notification.unmute')}
        style={{
          ...controlButtonBase,
          width: 38,
          height: 38,
          ...(mic.enabled
            ? {
                background: 'rgba(255,255,255,0.14)',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.18)',
              }
            : toneStyle('danger', primaryColor)),
        }}
      >
        {mic.enabled
          ? icons?.micOn ?? <MicOnIcon />
          : icons?.micOff ?? <MicOffIcon />}
      </button>

      <button
        onClick={onHangup}
        aria-label={t('call.action.end')}
        title={t('call.action.end')}
        style={{
          ...controlButtonBase,
          width: 38,
          height: 38,
          ...toneStyle('danger', primaryColor),
        }}
      >
        {icons?.hangup ?? <HangUpIcon color="#FFFFFF" />}
      </button>

      {onToggleMinimize && (
        <button
          onClick={onToggleMinimize}
          aria-label={t('call.action.expand')}
          title={t('call.action.expand')}
          style={{
            ...controlButtonBase,
            width: 38,
            height: 38,
            background: 'rgba(255,255,255,0.14)',
            color: '#fff',
            border: '1px solid rgba(255,255,255,0.18)',
          }}
        >
          <ExpandIcon />
        </button>
      )}

      <RoomAudioRenderer />
    </div>
  );
};

// ---------- session shell ----------------------------------------------

const getErrorMessage = (error: unknown): string => {
  const fallback = 'Failed to join call';
  if (!(error instanceof Error)) return fallback;

  const text = error.message?.toLowerCase() || '';
  if (text.includes('permission') || text.includes('notallowederror')) {
    return 'Camera or microphone permission denied';
  }
  return error.message || fallback;
};

// A device error during enable (vs. a connect failure). Permission denial must
// NOT fail the call - the user can still talk/hear once they re-allow - so we
// surface a dismissible hint instead of tearing the call down.
const humanizeDeviceError = (error: unknown): string => {
  const name = (error as { name?: string })?.name || '';
  const text = String((error as Error)?.message || '').toLowerCase();
  if (name === 'NotAllowedError' || text.includes('permission') || text.includes('denied')) {
    return 'Camera/microphone access is blocked. Allow it in your browser (the lock icon in the address bar), then tap the mic or camera button again.';
  }
  if (name === 'NotFoundError' || text.includes('not found')) {
    return 'No camera or microphone found on this device.';
  }
  if (name === 'NotReadableError' || text.includes('in use')) {
    return 'Your camera or microphone is already in use by another app.';
  }
  return 'Could not access your camera or microphone.';
};

export const VideoCallSession: React.FC<VideoCallSessionProps> = ({
  token,
  livekitUrl,
  kind = 'video',
  primaryColor = DEFAULT_PRIMARY,
  icons,
  startWithCameraOn = true,
  startWithMicOn = true,
  showScreenShare = true,
  minimized = false,
  onToggleMinimize,
  onConnected,
  onError,
  onHangup,
  e2ee = false,
  e2eeKey,
  e2eeWorkerFactory,
  onParticipantJoined,
  isGroup = false,
  onNoAnswer,
  noAnswerDeadline,
}) => {
  const t = useT();
  const isAudioOnly = kind === 'audio';
  // Read the initial device state from refs so the connect effect stays
  // dependency-stable (it must run exactly once - see the callback refs below).
  const startCameraRef = useRef(startWithCameraOn);
  const startMicRef = useRef(startWithMicOn);

  // E2EE is possible only with a host-supplied worker, in a secure context,
  // and a browser that supports insertable streams. When any of those is
  // missing the call still runs - just transport-encrypted, not end-to-end -
  // so the key provider/worker are simply never created.
  const canE2ee =
    Boolean(e2ee) &&
    typeof e2eeWorkerFactory === 'function' &&
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    isE2EESupported();

  // Create the key provider + worker once per session. Keeping them in a memo
  // keeps `roomOptions` (and therefore `room`) stable, so the connect effect
  // still runs exactly once.
  const e2eeSetup = useMemo(() => {
    if (!canE2ee || !e2eeWorkerFactory) return undefined;
    try {
      return {
        keyProvider: new ExternalE2EEKeyProvider(),
        worker: e2eeWorkerFactory(),
      };
    } catch (err) {
      console.warn('call E2EE: could not initialise key provider/worker', err);
      return undefined;
    }
    // e2eeWorkerFactory is treated as stable (it comes from config); the worker
    // must be created only once, so it is deliberately not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canE2ee]);

  const roomOptions: RoomOptions = useMemo(
    () => ({
      publishDefaults: {
        videoSimulcastLayers: [VideoPresets.h540, VideoPresets.h216],
      },
      adaptiveStream: { pixelDensity: 'screen' },
      dynacast: true,
      singlePeerConnection: false,
      ...(e2eeSetup
        ? {
            e2ee: {
              keyProvider: e2eeSetup.keyProvider,
              worker: e2eeSetup.worker,
            },
          }
        : {}),
    }),
    [e2eeSetup]
  );

  const room = useMemo(() => new Room(roomOptions), [roomOptions]);

  // Apply the shared key and turn encryption on once the key arrives (it is
  // exchanged over OMEMO, which can land before or after this session mounts).
  // Both peers set the same key, so the SFU only ever forwards opaque frames.
  useEffect(() => {
    if (!e2eeSetup || !e2eeKey) return;
    let cancelled = false;
    void (async () => {
      try {
        await e2eeSetup.keyProvider.setKey(e2eeKey);
        if (!cancelled) await room.setE2EEEnabled(true);
      } catch (err) {
        console.warn('call E2EE: failed to enable encryption', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [e2eeSetup, e2eeKey, room]);

  // Tear the worker down with the session so it does not leak between calls.
  useEffect(
    () => () => {
      try {
        e2eeSetup?.worker.terminate();
      } catch {
        // worker may already be gone; nothing to do
      }
    },
    [e2eeSetup]
  );

  const connectOptions = useMemo(
    (): RoomConnectOptions => ({ autoSubscribe: true }),
    []
  );

  // Keep the latest callbacks in refs so the connect effect below does NOT
  // depend on their identity. The parent (VideoCallOverlay) passes inline
  // arrows that change on every render - and onConnected itself dispatches a
  // redux action that re-renders the parent. If those were in the dep array
  // the effect would re-run, its cleanup would `room.disconnect()` the call
  // we JUST joined, the server would see the participant leave and broadcast
  // a "call ended" log - so accepting a call instantly tore it down.
  const onConnectedRef = useRef(onConnected);
  const onErrorRef = useRef(onError);
  const onParticipantJoinedRef = useRef(onParticipantJoined);
  useEffect(() => {
    onConnectedRef.current = onConnected;
    onErrorRef.current = onError;
    onParticipantJoinedRef.current = onParticipantJoined;
  }, [onConnected, onError, onParticipantJoined]);

  // Re-send the E2EE media key whenever a remote participant joins. The key is
  // distributed over OMEMO once at call start, as an ephemeral signal the
  // server does not store; a peer who was offline then (woken by the call
  // push) would otherwise join with encryption armed but no key. Firing on the
  // live join means the newcomer is online, so the re-sent key reaches them.
  // Kept out of the connect effect so it never re-runs room.connect.
  useEffect(() => {
    const onJoin = () => onParticipantJoinedRef.current?.();
    room.on(RoomEvent.ParticipantConnected, onJoin);
    return () => {
      room.off(RoomEvent.ParticipantConnected, onJoin);
    };
  }, [room]);

  // Device (camera/mic) permission/availability problems - shown as a
  // dismissible hint, never fail the whole call.
  const [deviceError, setDeviceError] = useState<string | null>(null);
  useEffect(() => {
    const onDeviceErr = (e: unknown) => setDeviceError(humanizeDeviceError(e));
    room.on(RoomEvent.MediaDevicesError, onDeviceErr);
    return () => {
      room.off(RoomEvent.MediaDevicesError, onDeviceErr);
    };
  }, [room]);

  useEffect(() => {
    let mounted = true;

    const startCall = async () => {
      // Joining the LiveKit room is the only step whose failure should fail
      // the call (bad token, network, etc.).
      try {
        await room.connect(livekitUrl, token, connectOptions);
      } catch (error) {
        if (!mounted) return;
        onErrorRef.current?.(getErrorMessage(error));
        return;
      }
      if (!mounted) return;

      // Devices are best-effort: if the user blocks the camera/mic prompt the
      // call still connects (they can hear the peer and re-enable later via
      // the control buttons). A failure here surfaces a dismissible hint
      // instead of tearing the call down.
      const micOn = startMicRef.current !== false;
      const camOn = !isAudioOnly && startCameraRef.current !== false;
      try {
        await room.localParticipant.setMicrophoneEnabled(micOn);
      } catch (error) {
        if (mounted) setDeviceError(humanizeDeviceError(error));
      }
      if (!isAudioOnly) {
        try {
          await room.localParticipant.setCameraEnabled(camOn);
        } catch (error) {
          if (mounted) setDeviceError(humanizeDeviceError(error));
        }
      }
      onConnectedRef.current?.();
    };

    void startCall();

    return () => {
      mounted = false;
      room.disconnect();
    };
    // Connect exactly once per (room, url, token, kind) - callbacks are read
    // from refs so their changing identity can't retrigger a disconnect.
  }, [room, livekitUrl, token, connectOptions, isAudioOnly]);

  return (
    <RoomContext.Provider value={room}>
      {/* A 1:1 call is over when the one remote peer leaves. A group call must
          NOT end that way: the others are still in the room. It ends when the
          local user hangs up (or the server reports the room empty). */}
      {!isGroup && <PeerLeaveWatcher onPeerLeft={onHangup} />}
      {onNoAnswer && noAnswerDeadline != null && (
        <NoAnswerWatcher onNoAnswer={onNoAnswer} deadline={noAnswerDeadline} />
      )}
      {/* Audio renders its own in-flow banner (below, inside AudioCallContent)
          - this overlay-on-canvas style only makes sense for video's
          full-bleed dark stage. */}
      {deviceError && !minimized && !isAudioOnly && (
        <div
          role="alert"
          style={{
            position: 'absolute',
            top: 12,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 40,
            maxWidth: 'min(520px, calc(100% - 96px))',
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '10px 12px',
            borderRadius: 12,
            background: 'rgba(229, 57, 53, 0.96)',
            color: '#fff',
            fontSize: 13,
            lineHeight: 1.35,
            boxShadow: '0 6px 18px rgba(0,0,0,0.25)',
          }}
        >
          <span style={{ flex: 1 }}>{translateCallText(deviceError, t)}</span>
          <button
            onClick={() => setDeviceError(null)}
            aria-label={t('call.action.dismiss')}
            style={{
              border: 'none',
              background: 'transparent',
              color: '#fff',
              cursor: 'pointer',
              fontSize: 16,
              lineHeight: 1,
              padding: 0,
            }}
          >
            ×
          </button>
        </div>
      )}
      {minimized ? (
        <CompactCallContent
          primaryColor={primaryColor}
          onHangup={onHangup}
          onToggleMinimize={onToggleMinimize}
          icons={icons}
          isGroup={isGroup}
        />
      ) : isGroup ? (
        <GroupCallContent
          kind={kind}
          primaryColor={primaryColor}
          onHangup={onHangup}
          icons={icons}
          showScreenShare={showScreenShare}
          onToggleMinimize={onToggleMinimize}
          deviceError={deviceError}
          onDismissDeviceError={() => setDeviceError(null)}
        />
      ) : isAudioOnly ? (
        <AudioCallContent
          primaryColor={primaryColor}
          onHangup={onHangup}
          icons={icons}
          onToggleMinimize={onToggleMinimize}
          deviceError={deviceError}
          onDismissDeviceError={() => setDeviceError(null)}
        />
      ) : (
        <VideoCallContent
          primaryColor={primaryColor}
          onHangup={onHangup}
          icons={icons}
          showScreenShare={showScreenShare}
          onToggleMinimize={onToggleMinimize}
        />
      )}
    </RoomContext.Provider>
  );
};
