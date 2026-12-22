import { describe, expect, it } from 'vitest';
import { LANGUAGE_OPTIONS } from './constants/LANGUAGE_OPTIONS';
import { chatLanguageChoices, findLanguageChoice } from './languageChoices';

const choices = (languages?: string[]) =>
  chatLanguageChoices({ translates: { enabled: true, languages } });

describe('chatLanguageChoices', () => {
  it('offers the built-in list when the host passed none', () => {
    expect(chatLanguageChoices(undefined)).toEqual([...LANGUAGE_OPTIONS]);
    expect(choices()).toEqual([...LANGUAGE_OPTIONS]);
  });

  it("follows the install's list, in its order, without doubles or junk", () => {
    expect(choices(['tr-TR', 'en-ca', 'tr-tr', 'junk!', 'de'])).toEqual([
      { id: 'tr-TR', name: 'Türkçe' },
      { id: 'en-CA', name: 'English' },
      { id: 'de', name: 'Deutsch' },
    ]);
  });

  it('an empty list means no translation server: nothing to choose', () => {
    expect(choices([])).toEqual([]);
  });
});

describe('findLanguageChoice', () => {
  it('prefers the exact tag, then the same language', () => {
    const list = choices(['fr-FR', 'fr-CA', 'es-US']);
    expect(findLanguageChoice(list, 'fr-CA')?.id).toBe('fr-CA');
    expect(findLanguageChoice(list, 'es')?.id).toBe('es-US');
    expect(findLanguageChoice(list, 'tr')).toBeUndefined();
    expect(findLanguageChoice(list, undefined)).toBeUndefined();
  });
});
