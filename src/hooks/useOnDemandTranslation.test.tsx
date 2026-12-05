import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';

const view = vi.hoisted(() => ({ inView: false }));
vi.mock('./useInView', () => ({
  useInView: () => ({ ref: { current: null }, inView: view.inView }),
}));

import { ON_DEMAND_DWELL_MS, useOnDemandTranslation } from './useOnDemandTranslation';
import { resetOnDemandTranslationForTests } from '../utils/onDemandTranslation';

const ROOM = 'app_room@conference.example.com';
const message = {
  id: '1796456421673119',
  roomJid: ROOM,
  body: 'Good morning everyone',
  langSource: 'en',
  date: new Date().toISOString(),
} as any;

const store = configureStore({ reducer: (s: unknown = {}) => s });
const wrapper = ({ children }: { children: React.ReactNode }) => <Provider store={store}>{children}</Provider>;

const render = (requester: any, msg = message) =>
  renderHook(({ m }) => useOnDemandTranslation<HTMLDivElement>(m, 'fr', true, requester), {
    wrapper,
    initialProps: { m: msg },
  });

describe('useOnDemandTranslation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetOnDemandTranslationForTests();
    view.inView = false;
  });
  afterEach(() => vi.useRealTimers());

  it('asks only after the bubble has stayed on screen for the dwell time', async () => {
    const requester = vi.fn().mockResolvedValue({ status: 'done', translations: {} });
    view.inView = true;
    render(requester);
    await act(async () => { vi.advanceTimersByTime(ON_DEMAND_DWELL_MS - 50); });
    expect(requester).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(requester).toHaveBeenCalledWith(ROOM, '1796456421673119', 'fr');
  });

  it('asks nothing for a bubble scrolled past before the dwell time', async () => {
    const requester = vi.fn();
    view.inView = true;
    const { rerender } = render(requester);
    await act(async () => { vi.advanceTimersByTime(ON_DEMAND_DWELL_MS / 2); });
    view.inView = false;
    rerender({ m: { ...message } });
    await act(async () => { vi.advanceTimersByTime(ON_DEMAND_DWELL_MS * 3); });
    expect(requester).not.toHaveBeenCalled();
  });

  it('asks nothing off screen, for a message in the reader\'s language, or one already translated', async () => {
    const requester = vi.fn();
    render(requester);
    view.inView = true;
    render(requester, { ...message, id: '2', langSource: 'fr' });
    render(requester, { ...message, id: '3', translations: { fr: { translatedText: 'Bonjour à tous', language: 'fr', languageName: 'French' } } });
    render(requester, { ...message, id: '4', translationPending: true });
    await act(async () => { vi.advanceTimersByTime(ON_DEMAND_DWELL_MS * 2); });
    expect(requester).not.toHaveBeenCalled();
  });
});
