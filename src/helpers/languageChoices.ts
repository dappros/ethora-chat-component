import { LANGUAGE_OPTIONS } from './constants/LANGUAGE_OPTIONS';
import { toBaseLanguage } from './toBaseLanguage';
import type { IConfig } from '../types/models/config.model';

export interface LanguageChoice {
  /** BCP-47 tag, e.g. "fr-CA". */
  id: string;
  /** The language's own name for itself. */
  name: string;
}

/** "fr-ca" -> "fr-CA"; anything that is not a language tag -> undefined. */
const canonicalLocale = (value: unknown): string | undefined => {
  const match = /^([A-Za-z]{2,3})(?:[-_]([A-Za-z0-9]{2,8}))?$/.exec(
    String(value ?? '').trim()
  );
  if (!match) return undefined;
  const [, language, region] = match;
  const base = language.toLowerCase();
  if (!region) return base;
  return `${base}-${region.length === 2 ? region.toUpperCase() : region}`;
};

const languageName = (id: string): string => {
  const known = LANGUAGE_OPTIONS.find((option) => option.id === id);
  if (known) return known.name;
  try {
    return new Intl.DisplayNames([id], { type: 'language' }).of(id) || id;
  } catch {
    return id;
  }
};

/**
 * What messages can be translated into: the install's own list
 * (`config.translates.languages`, get-config's `translateLanguages`), or the
 * built-in one when the host did not pass it. `[]` means the install has no
 * translation server, which is an answer, not a reason to fall back.
 */
export const chatLanguageChoices = (
  config?: Pick<IConfig, 'translates'> | null
): LanguageChoice[] => {
  const raw = config?.translates?.languages;
  if (!Array.isArray(raw)) return [...LANGUAGE_OPTIONS];
  const ids = raw.map(canonicalLocale).filter((id): id is string => !!id);
  return Array.from(new Set(ids)).map((id) => ({ id, name: languageName(id) }));
};

/** The choice a language stands for: the exact tag, else the same language. */
export const findLanguageChoice = (
  choices: LanguageChoice[],
  locale?: string | null
): LanguageChoice | undefined => {
  if (!locale) return undefined;
  return (
    choices.find((choice) => choice.id === locale) ||
    choices.find(
      (choice) => toBaseLanguage(choice.id) === toBaseLanguage(locale)
    )
  );
};
