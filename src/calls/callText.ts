// The call controllers put plain English in the store (a status, the reason a
// call failed), and those texts also go to logs and to the host. The call
// screens translate them here, when they are shown. A text that is not listed
// (a server's own message) is shown as it is.
const CALL_TEXT_KEYS: Record<string, string> = {
  'Incoming call': 'call.incoming',
  'No answer': 'call.noAnswer',
  'Another call is already in progress': 'call.disabled.busy',
  'Failed to create call': 'toast.failedToCreateCall',
  'Cannot reach the other participant': 'call.error.p2pNoPeer',
  'Camera or microphone permission denied': 'call.error.deviceDenied',
  'No camera or microphone found on this device': 'call.error.deviceNotFound',
  'Your camera or microphone is already in use by another app':
    'call.error.deviceInUse',
  'Could not access your camera or microphone': 'call.error.deviceGeneric',
  'The other person could not access their camera or microphone':
    'call.error.p2pPeerMedia',
  'The call could not be connected': 'call.error.p2pConnect',
  'Could not start the call': 'call.error.p2pSetup',
  'Could not set up the call': 'call.error.p2pSetup',
  'Could not connect the call': 'call.error.connectFailed',
  'Connection lost': 'call.error.p2pConnectionLost',
  'Failed to join call': 'call.error.connectFailed',
  'Camera/microphone access is blocked. Allow it in your browser (the lock icon in the address bar), then tap the mic or camera button again.':
    'call.error.deviceBlockedWeb',
};

export const translateCallText = (
  text: string,
  t: (key: string) => string
): string => {
  const key = CALL_TEXT_KEYS[text] ?? CALL_TEXT_KEYS[text.replace(/\.$/, '')];
  return key ? t(key) : text;
};
