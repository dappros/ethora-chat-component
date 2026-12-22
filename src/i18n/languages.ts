// The languages the chat ships captions for. This is the one list: the
// pickers, the types and the caption coverage test are built on it.
//
// Ids carry a region where the deployments' readers have one (Canadian
// English / French, US Spanish) and otherwise the language's usual region, so
// Intl formats dates and numbers as its readers expect ('ar-AE' keeps Western
// digits). Captions only look at the base language.
export const UI_LANGUAGES = [
  { name: 'English', id: 'en-CA' },
  { name: '中文', id: 'zh-CN' },
  { name: 'Español', id: 'es-US' },
  { name: 'العربية', id: 'ar-AE' },
  { name: 'Português', id: 'pt-BR' },
  { name: 'Українська', id: 'uk-UA' },
  { name: '日本語', id: 'ja-JP' },
  { name: 'Türkçe', id: 'tr-TR' },
  { name: 'Tiếng Việt', id: 'vi-VN' },
  { name: '한국어', id: 'ko-KR' },
  { name: 'Bahasa Indonesia', id: 'id-ID' },
  { name: 'Français', id: 'fr-CA' },
  { name: 'Italiano', id: 'it-IT' },
] as const;

export type UiLanguageId = (typeof UI_LANGUAGES)[number]['id'];

// Hebrew, Persian and Urdu have no built-in captions, but a host can supply
// them through `config.i18n.strings`.
const RTL_LANGUAGES = ['ar', 'he', 'fa', 'ur'];

export const isRtlLocale = (locale?: string | null): boolean =>
  RTL_LANGUAGES.includes(String(locale || '').split(/[-_]/)[0].toLowerCase());
