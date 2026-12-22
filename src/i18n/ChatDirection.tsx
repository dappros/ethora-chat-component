import React from 'react';
import { StyleSheetManager } from 'styled-components';
import rtlPlugin from 'stylis-plugin-rtl';
import { useUiLocale } from './useT';
import { isRtlLocale } from './languages';

type StylisPlugin = NonNullable<
  React.ComponentProps<typeof StyleSheetManager>['stylisPlugins']
>[number];

// Swaps left / right and horizontal translations.
const RTL_PLUGINS = [rtlPlugin as unknown as StylisPlugin];
const NO_PLUGINS: StylisPlugin[] = [];

/** 'rtl' for a right-to-left interface; undefined leaves the page's own. */
export const useUiDirection = (): 'rtl' | undefined =>
  isRtlLocale(useUiLocale()) ? 'rtl' : undefined;

/**
 * Mirrors the chat's styles for a right-to-left interface language. The
 * manager is always mounted, so switching the language never remounts the
 * chat. Pair it with `dir={useUiDirection()}` on the root element.
 */
export const ChatDirection: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const rtl = useUiDirection() === 'rtl';
  return (
    <StyleSheetManager stylisPlugins={rtl ? RTL_PLUGINS : NO_PLUGINS}>
      <>{children}</>
    </StyleSheetManager>
  );
};
