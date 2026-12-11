import React, {
  ReactNode,
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import { Provider } from 'react-redux';
import XmppClient, {
  XmppCredentialsProvider,
} from '../networking/xmppClient';
import { refreshAuthTokensQuietly } from '../networking/authRefresh';
import { fetchFreshXmppPassword } from '../networking/api-requests/xmppToken.api';
import {
  accountBlockedRejection,
  isAccountBlocked,
} from '../networking/accountBlockedGate';
import { ACCOUNT_BLOCKED_EVENT } from '../roomStore/Middleware/accountBlockedMiddleware';
import {
  buildXmppClientKey,
  getGlobalXmppClient,
  getGlobalXmppClientKey,
  getReusableXmppClientByKey,
  isXmppClientReusable,
  setGlobalXmppClient,
  withXmppClientInitLock,
} from '../utils/clientRegistry';
import { IConfig, IRoom, xmppSettingsInterface } from '../types/types';
import { getRooms } from '../networking/api-requests/rooms.api';
import { createRoomFromApi } from '../helpers/createRoomFromApi';
import { store } from '../roomStore';
import {
  addRoomViaApi,
  setLogoutState as resetRoomsState,
  updateUsersSet,
} from '../roomStore/roomsSlice';
import usePushNotifications from '../hooks/usePushNotifications';
import {
  setConfig as setChatConfig,
  setBlockedUserIds,
} from '../roomStore/chatSettingsSlice';
import { updatedChatLastTimestamps } from '../helpers/updatedChatLastTimestamps';
import { runHistoryPreloadScheduler } from '../helpers/historyPreloadScheduler';
import { resolveHistoryPreloadConfig } from '../helpers/historyPreloadConfig';
import {
  applyResolvedUserToStore,
  resolveInitBeforeLoadUser,
} from '../helpers/resolveInitBeforeLoadUser';
import { setBaseURL } from '../networking/apiClient';
import { ensureScopedChatCache } from '../helpers/cacheScope';
import { ethoraLogger } from '../helpers/ethoraLogger';
import { MessageNotificationProvider } from './MessageNotificationContext';
import ChatErrorBoundary from '../components/MainComponents/ChatErrorBoundary';
// Lazy for the same reason ChatWrapper.tsx used to lazy-load this: it pulls
// in livekit-client + @livekit/components-react, a large dependency that a
// static import would bundle into every consumer regardless of whether they
// use calls. Every call entry point already gates on config.videoCalls
// .enabled, so it's safe to only fetch this chunk for hosts that opt in.
const VideoCallOverlay = React.lazy(() =>
  import('../components/VideoCalls/VideoCallOverlay').then((module) => ({
    default: module.VideoCallOverlay,
  }))
);

// Declare XmppContext
interface XmppContextType {
  client: XmppClient | null;
  providerBootstrapStatus: 'idle' | 'running' | 'ready' | 'failed';
  initMode: 'provider' | 'chat';
  setClient: (client: XmppClient | null) => void;
  initializeClient: (
    username: string,
    password: string,
    xmppSettings?: xmppSettingsInterface,
    roomsList?: { [jid: string]: IRoom }
  ) => Promise<XmppClient>;
}

const XmppContext = createContext<XmppContextType | null>(null);

interface XmppProviderProps {
  children: ReactNode;
  config?: IConfig;
  pushNotifications?: IConfig['pushNotifications'];
}

const XmppProviderPushNotificationsEnabler: React.FC<{
  pushNotifications?: IConfig['pushNotifications'];
}> = ({ pushNotifications }) => {
  usePushNotifications({
    enabled: pushNotifications?.enabled,
    vapidPublicKey: pushNotifications?.vapidPublicKey,
    firebaseConfig: pushNotifications?.firebaseConfig,
    serviceWorkerPath: pushNotifications?.serviceWorkerPath,
    serviceWorkerScope: pushNotifications?.serviceWorkerScope,
    iconPath: pushNotifications?.iconPath,
    badgePath: pushNotifications?.badgePath,
    clickPath: pushNotifications?.clickPath,
    softAsk: pushNotifications?.softAsk,
    onClick: pushNotifications?.onClick,
  });

  return null;
};

interface InFlightInitBeforeLoad {
  key: string;
  controller: AbortController;
  abortTicket: number;
}

const scheduleInitBeforeLoadAbort = (run: InFlightInitBeforeLoad) => {
  const ticket = ++run.abortTicket;
  void Promise.resolve().then(() => {
    if (run.abortTicket === ticket) run.controller.abort();
  });
};

const cancelInitBeforeLoadAbort = (run: InFlightInitBeforeLoad) => {
  run.abortTicket += 1;
};

export const XmppProvider: React.FC<XmppProviderProps> = ({
  children,
  config,
  pushNotifications,
}) => {
  const [client, setClient] = useState<XmppClient | null>(null);
  const [providerBootstrapStatus, setProviderBootstrapStatus] = useState<
    'idle' | 'running' | 'ready' | 'failed'
  >('idle');
  const [password, setPassword] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [reconnectAttempts, setReconnectAttempts] = useState<number>(0);
  const initializingRef = useRef<Promise<XmppClient> | null>(null);
  const completedInitBeforeLoadKeyRef = useRef<string | null>(null);
  const inFlightInitBeforeLoadRef = useRef<InFlightInitBeforeLoad | null>(
    null
  );

  const resetProviderState = useCallback(() => {
    setClient(null);
    setGlobalXmppClient(null);
    setPassword(null);
    setEmail(null);
    setReconnectAttempts(0);
    initializingRef.current = null;
  }, []);

  const prefetchRoomsViaRest = async (
    targetClient: XmppClient | null,
    signal?: AbortSignal
  ) => {
    // Forward the bootstrap AbortController's signal so a superseded
    // prefetch (e.g. login retried, provider unmounted) actually cancels
    // the in-flight request instead of finishing pointlessly and racing a
    // newer one into the rooms cache.
    const roomsResponse = await getRooms(signal).catch(() => ({ items: [] }));
    const items = roomsResponse?.items || [];
    if (signal?.aborted || !items.length) return [];

    // Hydrate the blocked-users list from the same /chats/my response that
    // the other sync path (useGetNewArchRoom) uses. Without this, right after
    // login this preload path left blockedUserIds empty until a page refresh
    // rehydrated it from persist, so a blocked peer's messages showed instead
    // of the "Blocked user" placeholder. Gated on the same flag as the Block
    // button so a host that has not opted in (and a backend that does not serve
    // the blocking routes yet) never consumes a blockedUsers field.
    const userBlockEnabled =
      config?.features?.userBlock === true && !config?.disableUserBlock;
    const blocked = (roomsResponse as { blockedUsers?: { xmppUsername?: string }[] })
      ?.blockedUsers;
    if (userBlockEnabled && blocked) {
      store.dispatch(
        setBlockedUserIds(
          blocked.map((u) => u.xmppUsername).filter(Boolean) as string[]
        )
      );
    }

    items.forEach((room) => {
      if (signal?.aborted) return;
      store.dispatch(
        addRoomViaApi({
          room: createRoomFromApi(room, config?.xmppSettings?.conference),
          xmpp: targetClient as XmppClient,
        })
      );
    });
    store.dispatch(updateUsersSet({ rooms: items }));
    return items;
  };

  const syncRoomsForPreload = async (
    targetClient: XmppClient,
    signal?: AbortSignal,
    prefetched?: any[]
  ) => {
    const items =
      prefetched && prefetched.length
        ? prefetched
        : await prefetchRoomsViaRest(targetClient, signal);
    if (signal?.aborted || !items.length) return;
    // Rooms are joined in the background (active room first): the bootstrap
    // (private store, history preload) must not wait for hundreds of joins.
    void targetClient.sendAllPresencesAndMarkReady().catch((error) => {
      console.warn('[initBeforeLoad] background join sweep failed', error);
    });
  };

  const waitForOnline = (xmppClient: XmppClient, timeoutMs = 30000) =>
    new Promise<void>((resolve, reject) => {
      const startedAt = Date.now();
      const checkStatus = () => {
        if (xmppClient.status === 'online') {
          resolve();
          return;
        }
        if (xmppClient.status === 'auth_failed') {
          reject(new Error('XMPP authentication failed'));
          return;
        }
        if (xmppClient.status === 'error') {
          reject(new Error('Failed to connect.'));
          return;
        }
        if (Date.now() - startedAt > timeoutMs) {
          reject(new Error('XMPP online timeout'));
          return;
        }
        setTimeout(checkStatus, 200);
      };
      checkStatus();
    });

  const credentialsProvider = useMemo<XmppCredentialsProvider>(
    () => async () => {
      const readStoreCreds = () => {
        const u = store.getState().chatSettingStore.user;
        return {
          username: u?.xmppUsername || u?.defaultWallet?.walletAddress || '',
          password: u?.xmppPassword || '',
        };
      };

      // Session rotation first when the host enabled it: it refreshes the
      // REST tokens AND re-issues the XMPP password in one call.
      if (config?.refreshTokens?.enabled) {
        const rotated = await refreshAuthTokensQuietly();
        if (rotated?.xmppPassword) {
          return {
            username: readStoreCreds().username,
            password: rotated.xmppPassword,
          };
        }
      }

      // The refresh above (or any earlier API call) may just have learned
      // that the account is suspended or archived. Then the SASL failure is
      // not an expired password, and retrying would be refused again.
      const blocked = accountBlockedRejection();
      if (blocked) throw blocked;

      // Otherwise (rotation off, or it came back without an xmppPassword)
      // ask the endpoint built for this. The store's own copy is the
      // credential that just failed, so returning it was a no-op retry.
      const fresh = await fetchFreshXmppPassword();
      if (fresh) {
        return { username: readStoreCreds().username, password: fresh };
      }

      return readStoreCreds();
    },
    [config?.refreshTokens?.enabled]
  );

  const initializeClient = async (
    username: string,
    password: string,
    xmppSettings?: xmppSettingsInterface,
    roomsList?: { [jid: string]: IRoom }
  ): Promise<XmppClient> => {
    // Suspended or archived account: the server refuses the login, so do
    // not open a connection that can only fail and retry.
    const blocked = accountBlockedRejection();
    if (blocked) throw blocked;

    const clientKey = buildXmppClientKey(username, xmppSettings);
    const reusableGlobalClient = getReusableXmppClientByKey(clientKey);
    if (reusableGlobalClient) {
      ethoraLogger.log('[InitPolicy] Reusing global XMPP client by key', {
        clientKey,
      });
      setClient(reusableGlobalClient);
      return reusableGlobalClient;
    }

    if (
      client &&
      isXmppClientReusable(client) &&
      getGlobalXmppClientKey() === clientKey
    ) {
      ethoraLogger.log('[InitPolicy] Reusing provider state XMPP client', {
        clientKey,
      });
      return client;
    }
    if (initializingRef.current) {
      return initializingRef.current;
    }

    try {
      const initPromise = withXmppClientInitLock(clientKey, async () => {
        const latestReusableClient = getReusableXmppClientByKey(clientKey);
        if (latestReusableClient) {
          setClient(latestReusableClient);
          return latestReusableClient;
        }

        // We only reach this point because the earlier
        // getReusableXmppClientByKey(clientKey) guard returned null -
        // i.e. either there is no global client, or the one in the
        // registry is bound to a DIFFERENT clientKey (different identity
        // or host). In both "different key but still online" and
        // "same instance held in React state" cases the previous
        // condition (`staleGlobalClient !== client && !isXmppClientReusable`)
        // silently skipped the disconnect and we ended up with two
        // XmppClient instances racing the same JID resource - the XMPP
        // server responded with `<stream:error><conflict/>Replaced by
        // new connection`, both sides re-scheduled their reconnect, and
        // the WS loop never settled (each successful `online` event
        // resets `offlineReconnectAttempts` in xmppClient.ts:447, so the
        // backoff cap never kicks in).
        //
        // Disconnect unconditionally before binding the new client.
        const staleGlobalClient = getGlobalXmppClient();
        if (staleGlobalClient) {
          try {
            await staleGlobalClient.disconnect?.({ suppressReconnect: true });
          } catch (error) {
            console.warn(
              '[InitPolicy] Failed to disconnect stale global client',
              error
            );
          }
        }

        const createInstanceStart = Date.now();
        const newClient = new XmppClient(username, password, xmppSettings);

        newClient.setCredentialsProvider(credentialsProvider);
        ethoraLogger.log(
          `[InitTiming] initClient:create_instance ${Date.now() - createInstanceStart}ms`
        );
        setClient(newClient);
        setGlobalXmppClient(newClient, clientKey);

        waitForOnline(newClient)
          .then(() => {})
          .catch((error) => {
            console.warn(
              '[InitTiming] initClient:wait_online:error',
              error instanceof Error ? error.message : String(error)
            );
          });

        setPassword(password);
        setEmail(username);
        setReconnectAttempts(0);
        return newClient;
      });
      initializingRef.current = initPromise;
      const created = await initPromise;
      initializingRef.current = null;
      return created;
    } catch (error) {
      console.error('Error initializing client:', error);
      resetProviderState();
      throw error;
    }
  };

  const reconnectClient = () => {
    if (!client) return;
    if (isAccountBlocked()) return;
    if (
      (client.status === 'error' || client.status === 'offline') &&
      reconnectAttempts < 3
    ) {
      ethoraLogger.log('Attempting to reconnect...');
      client.reconnect();
      setReconnectAttempts((prev) => prev + 1);
    } else if (reconnectAttempts >= 3 && password && email) {
      ethoraLogger.log('Reinitializing XMPP client after failed reconnects...');
      initializeClient(email, password).catch((error) => {
        console.error('Reconnection failed:', error);
      });
    }
  };

  useEffect(() => {
    if (
      client &&
      (client.status === 'offline' || client.status === 'error') &&
      reconnectAttempts < 3
    ) {
      reconnectClient();
    }
    return () => {};
  }, [client?.status, reconnectAttempts]);

  useEffect(() => {
    store.dispatch(setChatConfig(config));
  }, [config]);

  useEffect(() => {
    if (!config?.initBeforeLoad) {
      setProviderBootstrapStatus('idle');
      return;
    }
    if (config?.baseUrl) {
      setBaseURL(config.baseUrl, config.customAppToken);
    }

    const bootstrapKey = JSON.stringify({
      appId: config?.appId || '',
      baseUrl: config?.baseUrl || '',
      customAppToken: config?.customAppToken || '',
      xmppUsername: config?.userLogin?.user?.xmppUsername || '',
      xmppPassword: config?.userLogin?.user?.xmppPassword || '',
      walletAddress: config?.userLogin?.user?.defaultWallet?.walletAddress || '',
      jwtToken: config?.jwtLogin?.token || '',
      myEndpoint: config?.initBeforeLoadAuth?.myEndpoint || '',
    });

    if (completedInitBeforeLoadKeyRef.current === bootstrapKey) {
      ethoraLogger.log('[initBeforeLoad] skipped:bootstrap_key_completed');
      return;
    }
    const inFlight = inFlightInitBeforeLoadRef.current;
    if (inFlight && inFlight.key !== bootstrapKey) {
      ethoraLogger.log('[initBeforeLoad] skipped:bootstrap_promise_busy');
      return;
    }
    if (inFlight && !inFlight.controller.signal.aborted) {
      ethoraLogger.log('[initBeforeLoad] kept:bootstrap_key_inflight');
      cancelInitBeforeLoadAbort(inFlight);
      return () => {
        scheduleInitBeforeLoadAbort(inFlight);
      };
    }

    const abortController = new AbortController();
    const run: InFlightInitBeforeLoad = {
      key: bootstrapKey,
      controller: abortController,
      abortTicket: 0,
    };

    const runInitBeforeLoad = async () => {
      setProviderBootstrapStatus('running');
      // TODO(merge from tf-dev): tf-dev introduced a `setProviderBootstrapStatus`
      // status enum (running / ready) that's a useful UX signal. Took main's
      // `completedSuccessfully` flag here for now because the tf-dev status
      // setter requires a new state field that doesn't exist in main yet.
      // Worth re-adding the status enum on top of the bootstrap-key tracking.
      let completedSuccessfully = false;
      const resolvedUser = await resolveInitBeforeLoadUser({
        config,
        signal: abortController.signal,
      });
      if (abortController.signal.aborted) return;
      if (!resolvedUser || isAccountBlocked()) {
        setProviderBootstrapStatus('idle');
        return;
      }

      applyResolvedUserToStore(resolvedUser);

      // Stamp the cache scope marker BEFORE we start writing rooms into
      // redux-persist. Without this, the first <ChatWrapper> mount after
      // login sees `previousScope === null` + freshly-persisted rooms in
      // localStorage and treats them as legacy/foreign data - wiping all the
      // rooms the bootstrap just loaded. Legacy data for a different scope
      // is still cleared inside ensureScopedChatCache.
      try {
        ensureScopedChatCache(config);
      } catch (error) {
        console.warn('[initBeforeLoad] ensureScopedChatCache failed', error);
      }

      const resolvedUsername =
        resolvedUser.xmppUsername ||
        resolvedUser.defaultWallet?.walletAddress;
      const resolvedPassword = resolvedUser.xmppPassword;

      if (!resolvedUsername || !resolvedPassword) {
        setProviderBootstrapStatus('failed');
        return;
      }

      const prefetchPromise = prefetchRoomsViaRest(null).catch(
        () => [] as any[]
      );

      const targetClient = await initializeClient(
        resolvedUsername,
        resolvedPassword,
        {
          ...(config?.xmppSettings || {}),
          historyQoS: config?.historyQoS,
        } as xmppSettingsInterface
      );

      const isOnline = await waitForOnline(targetClient)
        .then(() => true)
        .catch((error) => {
          console.warn(
            '[initBeforeLoad] ws auth/connect failed, bootstrap stopped',
            error instanceof Error ? error.message : String(error)
          );
          return false;
        });
      if (!isOnline) {
        setProviderBootstrapStatus('failed');
        return;
      }

      const prefetchedItems = await prefetchPromise;
      await syncRoomsForPreload(targetClient, undefined, prefetchedItems);

      // Read markers can arrive after the room list. A slow or unavailable
      // XMPP private store should never hold up opening Chats.
      if (!config?.disableLastRead) {
        void targetClient.getChatsPrivateStoreRequestStanza()
          .then((roomTimestampObject) => {
            if (abortController.signal.aborted) return;
            updatedChatLastTimestamps(
              roomTimestampObject as Record<string, string | number>,
              store.dispatch
            );
          })
          .catch((error: unknown) => {
            if (!abortController.signal.aborted) {
              console.warn('[initBeforeLoad] read markers could not be loaded', error);
            }
          });
      }

      const preloadCfg = resolveHistoryPreloadConfig(config);
      if (preloadCfg.mode !== 'off') {
        void runHistoryPreloadScheduler({
          client: targetClient,
          // intentionally no signal - see comment above
          concurrency: preloadCfg.concurrency,
          pageSize: 10,
          retryLimit: 2,
          // Top-N by recent activity only (0 = every room, mode 'all');
          // the rest load when opened.
          roomLimit: preloadCfg.topRooms || undefined,
          selectedRoomJid: store.getState().rooms.activeRoomJID || null,
          defaultRoomJids: (config?.defaultRooms || []).map((room) => room.jid),
        });
      }

      completedSuccessfully = true;
      if (completedSuccessfully) {
        completedInitBeforeLoadKeyRef.current = bootstrapKey;
      }
    };

    inFlightInitBeforeLoadRef.current = run;
    runInitBeforeLoad()
      .catch((error) => {
        console.warn('[initBeforeLoad] bootstrap failed', error);
        setProviderBootstrapStatus('failed');
      })
      .finally(() => {
        if (inFlightInitBeforeLoadRef.current === run) {
          inFlightInitBeforeLoadRef.current = null;
        }
      });

    return () => {
      scheduleInitBeforeLoadAbort(run);
    };
  }, [
    config?.initBeforeLoad,
    config?.xmppSettings,
    config?.defaultRooms,
    config?.userLogin?.user?.xmppUsername,
    config?.userLogin?.user?.xmppPassword,
    config?.userLogin?.user?.defaultWallet?.walletAddress,
    config?.jwtLogin?.token,
    config?.initBeforeLoadAuth?.myEndpoint,
    config?.baseUrl,
    config?.customAppToken,
    config?.appId,
  ]);

  useEffect(() => {
    if (!config?.initBeforeLoad) return;
    if (client && (client.status === 'online' || client.status === 'connecting')) {
      setProviderBootstrapStatus('ready');
    }
  }, [client, client?.status, config?.initBeforeLoad]);

  useEffect(() => {
    // Only set up event listeners in browser
    if (typeof window === "undefined") {
      return;
    }

    const handleLogout = () => {
      const activeClient = client;
      resetProviderState();
      // Wipe per-session rooms data so the next consumer (full re-login
      // OR a multi-tenant App Switcher in the same browser tab) doesn't
      // see leftover rooms from the previous user's context. Without
      // this, room JIDs persisted from the previous app stay visible
      // after the new XmppClient connects, mod_ethora rejects presence
      // attempts on those rooms ("wrong app name"), and the room list
      // shows a mix of stale + new entries.
      try {
        store.dispatch(resetRoomsState());
      } catch (e) {
        console.warn('XmppProvider: rooms state reset failed', e);
      }
      if (!activeClient) return;

      void (async () => {
        try {
          ethoraLogger.log("XmppProvider: Disconnecting client due to logout event");
          await activeClient.disconnect({ suppressReconnect: true });
        } catch (error) {
          console.warn('XmppProvider: client disconnect failed on logout', error);
        }
      })();
    };

    // Suspended or archived account: the middleware has already closed the
    // connection. Drop the provider's reference too, so nothing keeps
    // reconnecting it and a later sign-in builds a new client. Rooms are
    // kept: this is not a logout, and the same user may be reinstated.
    const handleAccountBlocked = () => {
      resetProviderState();
    };

    window.addEventListener("ethora-xmpp-logout", handleLogout);
    window.addEventListener(ACCOUNT_BLOCKED_EVENT, handleAccountBlocked);

    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("ethora-xmpp-logout", handleLogout);
        window.removeEventListener(ACCOUNT_BLOCKED_EVENT, handleAccountBlocked);
      }
    };
  }, [client, resetProviderState]);

  return (
    <XmppContext.Provider
      value={{
        client,
        providerBootstrapStatus,
        initMode: config?.initBeforeLoad ? 'provider' : 'chat',
        initializeClient,
        setClient,
      }}
      data-xmpp-provider="true"
    >
      <Provider store={store}>
        <XmppProviderPushNotificationsEnabler
          pushNotifications={pushNotifications}
        />
        {/* Lives here (not inside <Chat>) so registration with
            messageNotificationManager, and the toast UI, persist across the
            whole host app - not just while the chat page/component happens
            to be mounted. */}
        <MessageNotificationProvider config={config}>
          {children}
          {/* Also lives here, not inside <Chat> - an incoming call-token
              can arrive (and must still ring) while the user is on a
              different in-app page than chat, as long as the tab itself
              is open. VideoCallOverlay reads config/call state from Redux
              itself, so it needs nothing passed in. */}
          {/* Its own boundary, separate from the one inside <Chat>: this
              overlay is a SIBLING of `children`, so the chat's boundary can
              never see it, and a throw here (livekit, a half-built call
              state, a device-permission edge case) would still unmount the
              host app. `silent` because a crashed overlay must disappear,
              not leave an error panel floating over the host's UI - the
              error is still logged and still reported to
              config.eventHandlers.onError with scope "call-overlay". */}
          <ChatErrorBoundary config={config} scope="call-overlay" silent>
            <React.Suspense fallback={null}>
              <VideoCallOverlay />
            </React.Suspense>
          </ChatErrorBoundary>
        </MessageNotificationProvider>
      </Provider>
    </XmppContext.Provider>
  );
};

export const useXmppClient = () => {
  const context = useContext(XmppContext);
  if (!context) {
    throw new Error('useXmppClient must be used within an XmppProvider');
  }
  return context;
};
