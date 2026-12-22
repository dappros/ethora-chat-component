import type { UiLanguageId } from '../../i18n/languages';

// The offered languages with their region (see i18n/languages.ts), plus the
// bare 2-letter codes: toBaseLanguage reduces either form to the same base, and
// some flows (config.translates.translations, readerLocale) use the bare form.
export type Iso639_1Codes =
  | UiLanguageId
  | 'en'
  | 'zh'
  | 'es'
  | 'ar'
  | 'pt'
  | 'uk'
  | 'ja'
  | 'tr'
  | 'vi'
  | 'ko'
  | 'id'
  | 'fr'
  | 'it'
  | 'ht';

export interface Language {
  iso639_1: Iso639_1Codes;
  name: string;
}

export type LanguageOptions = {
  languages: Array<Language>;
  language?: Iso639_1Codes;
};
