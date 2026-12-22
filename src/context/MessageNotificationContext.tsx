// Context for managing in-app notifications (Telegram-style)
import { ChatDirection, useUiDirection } from '../i18n/ChatDirection';
import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  ReactNode,
  useEffect,
} from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import styled from 'styled-components';
import { IMessage } from '../types/models/message.model';
import { MessageNotificationData } from '../components/MessageNotification/MessageNotificationToast';
import MessageNotificationToast from '../components/MessageNotification/MessageNotificationToast';
import { messageNotificationManager } from '../utils/messageNotificationManager';
import { useTabVisibility } from '../hooks/useTabVisibility';
import { openRoomAtMessage } from '../helpers/openRoomAtMessage';
import { IConfig } from '../types/types';
import { RootState } from '../roomStore';
import {
  shouldShowForegroundOsPush,
  buildNotificationUrl,
} from '../utils/notificationPolicy';
import { showBrowserNotification } from '../utils/notificationUtils';
import { buildNotificationContent } from '../utils/messageNotificationContent';
import { ethoraLogger } from '../helpers/ethoraLogger';
import {
  useResolvedColorScheme,
  useThemeTokenStyle,
} from '../styles/tokens';
import {
  CHAT_ROOT_CLASS,
  NOTIFICATION_CONTAINER_CLASS,
} from '../styles/classNames';
import { useT } from '../i18n/useT';

interface MessageNotificationContextType {
  showMessageNotification: (
    message: IMessage,
    roomName: string,
    senderName: string,
    roomJID: string
  ) => void;
}

const MessageNotificationContext = createContext<
  MessageNotificationContextType | undefined
>(undefined);

const DEFAULT_MAX_NOTIFICATIONS = 3;
const DEFAULT_NOTIFICATION_DURATION = 30000; // 30 seconds

// Light values are the original literals; the dark override only applies
// when an ancestor carries data-ethora-color-scheme (the notification
// container can sit outside the chat root, where it stays light).
const ClearAllButton = styled.button`
  margin-top: 4px;
  width: 100%;
  border: none;
  border-radius: 10px;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.2;
  cursor: pointer;
  background: #efefef;
  color: #2f2f2f;

  [data-ethora-color-scheme='dark'] & {
    background: var(--ethora-color-bg-hover, #efefef);
    color: var(--ethora-color-text, #2f2f2f);
  }
`;

export const MessageNotificationProvider: React.FC<{
  children: ReactNode;
  config?: IConfig;
}> = ({ children, config: propConfig }) => {
  const t = useT();
  const [notifications, setNotifications] = useState<MessageNotificationData[]>(
    []
  );
  const isTabVisible = useTabVisibility();
  const dispatch = useDispatch();
  const reduxStore = useStore<RootState>();
  const activeRoomJID = useSelector((state: RootState) => state.rooms.activeRoomJID);
  // True exactly while the chat UI (ChatWrapper) is mounted - see
  // useChatWrapperInit's mount/unmount effect. Distinct from activeRoomJID:
  // this tells us the user is looking at the chat page at all, regardless
  // of which room is open.
  const isChatUiVisible = useSelector(
    (state: RootState) => state.rooms.isChatUiVisible ?? false
  );
  const contextConfig = useSelector(
    (state: RootState) => state.chatSettingStore?.config
  );
  // This provider lives inside <XmppProvider>, above the login gate, so it
  // never unmounts on logout - without this, a still-connecting/live XMPP
  // socket (explicit logout's disconnect() is async; an automatic logout
  // from a failed token refresh has no synchronous teardown at all) could
  // keep delivering stanzas into notifications for a user the UI already
  // shows as logged out.
  const currentXmppUsername = useSelector(
    (state: RootState) => state.chatSettingStore?.user?.xmppUsername
  );
  const isLoggedIn = !!currentXmppUsername;

  // Prefer the config <Chat> itself dispatched to Redux over the prop passed
  // to this provider - this provider now lives in <XmppProvider>, which may
  // be mounted well before (and stay mounted well after) <Chat>, so <Chat>'s
  // own richer config (position, custom component, etc.) should win once it
  // exists.
  const config = contextConfig || propConfig;
  const notificationConfig = config?.inAppNotifications;
  const isEnabled = notificationConfig?.enabled === true;

  const MAX_NOTIFICATIONS = notificationConfig?.maxNotifications ?? DEFAULT_MAX_NOTIFICATIONS;
  const NOTIFICATION_DURATION = notificationConfig?.duration ?? DEFAULT_NOTIFICATION_DURATION;
  
  // Determine if we should render in-app notifications.
  const shouldRender = isEnabled;
  
  // Get position from config
  const position = notificationConfig?.position || {};
  const horizontal = position.horizontal || 'left';
  const vertical = position.vertical || 'bottom';
  const offset = position.offset || {};
  
  // Calculate container styles based on position
  const containerStyles: React.CSSProperties = {
    position: 'fixed',
    display: 'flex',
    flexDirection: 'column',
    zIndex: 10000,
    pointerEvents: 'none',
    width: 'auto',
  };
  
  // Set vertical position
  if (vertical === 'top') {
    containerStyles.top = offset.top ?? 20;
    containerStyles.bottom = 'auto';
  } else {
    containerStyles.bottom = offset.bottom ?? 20;
    containerStyles.top = 'auto';
  }
  
  // Set horizontal position
  if (horizontal === 'left') {
    containerStyles.left = offset.left ?? 20;
    containerStyles.right = 'auto';
    containerStyles.alignItems = 'flex-start';
  } else if (horizontal === 'right') {
    containerStyles.right = offset.right ?? 20;
    containerStyles.left = 'auto';
    containerStyles.alignItems = 'flex-end';
  } else {
    // center
    containerStyles.left = '50%';
    containerStyles.right = 'auto';
    containerStyles.transform = 'translateX(-50%)';
    containerStyles.alignItems = 'center';
  }
  
  // Mobile responsive styles come from index.css. This provider lives in
  // <XmppProvider>, ABOVE <Chat>, so the container is not inside the chat's
  // `.ethora-chat-root` wrapper - it carries the root class itself so the
  // toasts keep the chat's typography and scrollbar styling.
  const containerClassName = `${CHAT_ROOT_CLASS} ${NOTIFICATION_CONTAINER_CLASS}`;

  // For the same reason the container carries the design tokens (and the
  // colour scheme) itself: it is outside every element <Chat> themes.
  const colorScheme = useResolvedColorScheme(config?.colorScheme);
  const tokenStyle = useThemeTokenStyle(
    config?.colors,
    config?.typography,
    colorScheme
  );

  const direction = useUiDirection();

  // Add data attributes for CSS targeting
  const containerProps = {
    className: containerClassName,
    dir: direction,
    'data-ethora-color-scheme': colorScheme,
    'data-position-horizontal': horizontal,
    'data-position-vertical': vertical,
  };

  const removeNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  // Remove expired notifications (older than NOTIFICATION_DURATION)
  const removeExpiredNotifications = useCallback(() => {
    const now = Date.now();
    setNotifications((prev) =>
      prev.filter((n) => now - n.timestamp < NOTIFICATION_DURATION)
    );
  }, [NOTIFICATION_DURATION]);

  // Check for expired notifications periodically
  useEffect(() => {
    const interval = setInterval(() => {
      // If tab is hidden, we might want to keep notifications longer so the user sees them when they return
      if (isTabVisible) {
        removeExpiredNotifications();
      }
    }, 1000); // Check every second

    return () => clearInterval(interval);
  }, [isTabVisible, removeExpiredNotifications]);

  // When tab becomes visible, remove expired notifications
  useEffect(() => {
    if (isTabVisible) {
      removeExpiredNotifications();
    }
  }, [isTabVisible, removeExpiredNotifications]);

  const clearNotificationsByRoom = useCallback((roomJID: string | null | undefined) => {
    if (!roomJID) return;
    setNotifications((prev) => prev.filter((n) => n.roomJID !== roomJID));
  }, []);
  
  useEffect(() => {
    if (!activeRoomJID) return;
    clearNotificationsByRoom(activeRoomJID);
  }, [activeRoomJID, clearNotificationsByRoom]);

  // Request browser notification permission if in-app notifications are enabled
  useEffect(() => {
    if (isEnabled && typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        void Notification.requestPermission();
      }
    }
  }, [isEnabled]);

  const clearAllNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  const navigateToMessage = useCallback(
    (roomJID: string, messageId: string, message: IMessage, roomName: string, senderName: string) => {
      clearNotificationsByRoom(roomJID);

      const customOnClick = notificationConfig?.onClick;
      if (customOnClick) {
        Promise.resolve(customOnClick({
          roomJID,
          messageId,
          message,
          roomName,
          senderName,
        })).catch((error) => {
          console.error('Error in custom notification onClick handler:', error);
        });
        return;
      }

      if (!roomJID) return;

      // The toast may carry the client id, the stanza id or the stored id of
      // the message, and the message itself can be unmounted or unloaded by the
      // time of the tap, so this goes through the jump mechanism (scrolls,
      // widens the window or pages history, toasts when unreachable).
      openRoomAtMessage(
        dispatch,
        roomJID,
        messageId,
        message?.id,
        (message as any)?.xmppId
      );
    },
    [clearNotificationsByRoom, dispatch, notificationConfig]
  );

  const showToastNotification = useCallback(
    (message: IMessage, roomName: string, senderName: string, roomJID: string) => {
      const dedupeKey = `${roomJID}:${String((message as any)?.xmppId || message?.id || '').trim()}`;
      const notificationId = `msg-notification-${message.id}-${Date.now()}`;
      const newNotification: MessageNotificationData = {
        id: notificationId,
        message,
        roomName,
        senderName,
        roomJID,
        timestamp: Date.now(),
      };

      setNotifications((prev) => {
        const now = Date.now();
        const validNotifications = prev.filter((n) => now - n.timestamp < NOTIFICATION_DURATION);
        if (dedupeKey !== `${roomJID}:` ) {
          const hasDuplicate = validNotifications.some((item) => {
            const itemKey = `${item.roomJID}:${String((item.message as any)?.xmppId || item.message?.id || '').trim()}`;
            return itemKey === dedupeKey;
          });
          if (hasDuplicate) {
            return validNotifications;
          }
        }
        const updated = [...validNotifications, newNotification];
        return updated.length > MAX_NOTIFICATIONS ? updated.slice(-MAX_NOTIFICATIONS) : updated;
      });
    },
    [MAX_NOTIFICATIONS, NOTIFICATION_DURATION]
  );

  const showMessageNotification = useCallback(
    (message: IMessage, roomName: string, senderName: string, roomJID: string) => {
      // Belt-and-suspenders: the registration effect below already
      // unregisters this callback the instant the user is logged out, but
      // guard here too in case a call was already in flight.
      if (!isLoggedIn) return;

      // Toast only when the tab is focused AND the user isn't on the chat
      // page at all - not just "not this specific room". While chat is open
      // they already see unread state/messages live in the UI; while
      // backgrounded, shouldShowForegroundOsPush below takes over instead.
      if (isEnabled && isTabVisible && !isChatUiVisible) {
        showToastNotification(message, roomName, senderName, roomJID);
      }

      const osPushDecision = shouldShowForegroundOsPush({
        config,
        tabVisible: isTabVisible,
      });

      if (osPushDecision.show) {
        // Title/body come from the store (profile name, room name, message
        // text or attachment label), not from the raw stanza ids the caller
        // may only have; null means this message must not raise an alert.
        const state = reduxStore.getState();
        const content = buildNotificationContent({
          message,
          roomJID,
          room: state.rooms.rooms[roomJID],
          usersSet: state.rooms.usersSet,
          currentXmppUsername: state.chatSettingStore?.user?.xmppUsername,
          activeRoomJID: state.rooms.activeRoomJID,
          tabVisible: isTabVisible,
          locale: config?.i18n?.locale || state.chatSettingStore?.langSource,
          strings: config?.i18n?.strings,
        });
        if (!content) return;

        const notificationIcon = config?.pushNotifications?.iconPath || '/favicon.ico';
        const notificationBadge =
          config?.pushNotifications?.badgePath ||
          config?.pushNotifications?.iconPath ||
          '/favicon.ico';
        const url = buildNotificationUrl(
          { data: { jid: roomJID, msgID: message.id } },
          window.location.origin
        );

        void showBrowserNotification(
          content.title,
          {
            body: content.body,
            icon: notificationIcon,
            badge: notificationBadge,
            // One entry per room; a newer message replaces it and re-alerts.
            tag: content.tag,
            renotify: true,
            data: { url, roomJID, messageId: message.id },
          } as NotificationOptions & { data?: any },
          config?.pushNotifications?.serviceWorkerScope || '/',
          () => {
            window.focus();
            navigateToMessage(roomJID, message.id, message, roomName, senderName);
          }
        );
      }
    },
    [config, reduxStore, isEnabled, isTabVisible, isChatUiVisible, isLoggedIn, showToastNotification, navigateToMessage]
  );

  // Register the callback with the global manager - gated on isLoggedIn so
  // it unregisters the instant Redux's logout() clears the user, on the
  // very next render, independent of how long the underlying XMPP socket
  // actually takes to disconnect.
  useEffect(() => {
    if (!isEnabled || !isLoggedIn) return;
    const unsubscribe = messageNotificationManager.addCallback(
      showMessageNotification
    );
    if (config?.useStoreConsoleEnabled) {
      ethoraLogger.log(
        `[NotifyPolicy] source=in_app action=callback_registered count=${messageNotificationManager.getCallbackCount()}`
      );
    }
    return () => {
      unsubscribe();
    };
  }, [config?.useStoreConsoleEnabled, isEnabled, isLoggedIn, showMessageNotification]);

  // Stable context value: this provider sits above the whole chat tree, so a
  // fresh object per render (every notification tick) re-rendered all
  // consumers.
  const contextValue = useMemo(
    () => ({ showMessageNotification }),
    [showMessageNotification]
  );

  return (
    <MessageNotificationContext.Provider value={contextValue}>
      {children}
      {shouldRender && (
        <div style={{ ...tokenStyle, ...containerStyles }} {...containerProps}>
          <ChatDirection>
          {notifications.map((notification) => {
            const NotificationComponent = notificationConfig?.customComponent || MessageNotificationToast;
            return (
              <div key={notification.id} style={{ pointerEvents: 'auto' }}>
                <NotificationComponent
                  {...notification}
                  onClose={() => removeNotification(notification.id)}
                  onNavigateToMessage={(roomJID, messageId, message, roomName, senderName) =>
                    navigateToMessage(roomJID, messageId, message, roomName, senderName)
                  }
                  duration={NOTIFICATION_DURATION}
                />
              </div>
            );
          })}
          {notifications.length > 2 && (
            <div style={{ pointerEvents: 'auto', width: '100%' }}>
              <ClearAllButton type="button" onClick={clearAllNotifications}>
                {t('notification.clearAll')}
              </ClearAllButton>
            </div>
          )}
          </ChatDirection>
        </div>
      )}
    </MessageNotificationContext.Provider>
  );
};

export const useMessageNotification = () => {
  const context = useContext(MessageNotificationContext);
  if (!context) {
    throw new Error(
      'useMessageNotification must be used within a MessageNotificationProvider'
    );
  }
  return context;
};
