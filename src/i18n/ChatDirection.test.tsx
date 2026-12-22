import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import styled from 'styled-components';
import { store } from '../roomStore';
import { setConfig } from '../roomStore/chatSettingsSlice';
import { ChatDirection, useUiDirection } from './ChatDirection';
import { UI_LANGUAGES, isRtlLocale } from './languages';

const Box = styled.div`
  padding-left: 7px;
  transform: translateX(18px);
`;

const Root = () => (
  <ChatDirection>
    <Box data-testid="box" dir={useUiDirection()} />
  </ChatDirection>
);

const setLocale = (locale: string) =>
  act(() => {
    store.dispatch(setConfig({ i18n: { locale } } as any));
  });

afterEach(cleanup);

describe('interface languages', () => {
  it('offers 13, of which only Arabic is written right to left', () => {
    expect(UI_LANGUAGES).toHaveLength(13);
    expect(UI_LANGUAGES.filter((l) => isRtlLocale(l.id)).map((l) => l.id)).toEqual(['ar-AE']);
  });
});

describe('ChatDirection', () => {
  it('mirrors the styles for Arabic and puts them back, without a remount', () => {
    setLocale('en-CA');
    render(<Provider store={store}><Root /></Provider>);
    const box = screen.getByTestId('box');
    expect(box.getAttribute('dir')).toBeNull();
    expect(getComputedStyle(box).paddingLeft).toBe('7px');

    setLocale('ar-AE');
    expect(screen.getByTestId('box')).toBe(box);
    expect(box.getAttribute('dir')).toBe('rtl');
    expect(getComputedStyle(box).paddingRight).toBe('7px');
    expect(getComputedStyle(box).transform).toBe('translateX(-18px)');

    setLocale('fr-CA');
    expect(box.getAttribute('dir')).toBeNull();
    expect(getComputedStyle(box).paddingLeft).toBe('7px');
  });
});
