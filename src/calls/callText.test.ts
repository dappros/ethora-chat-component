import { describe, expect, it } from 'vitest';
import { translateKey } from '../i18n/strings';
import { translateCallText } from './callText';

const t = (key: string) => translateKey(key, 'uk');

describe('translateCallText', () => {
  it('translates the texts the call controllers store in English', () => {
    expect(translateCallText('Connection lost', t)).toBe(t('call.error.p2pConnectionLost'));
    expect(
      translateCallText('No camera or microphone found on this device.', t)
    ).toBe(t('call.error.deviceNotFound'));
  });

  it('shows an unknown text as it is', () => {
    expect(translateCallText('Room is full', t)).toBe('Room is full');
  });
});
