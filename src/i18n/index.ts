import { en, type MessageKey } from "./en";
import { ja } from "./ja";
import { ko } from "./ko";

export type { MessageKey };
export type Language = "ko" | "en" | "ja";
export type LanguageSetting = Language | "system";
export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

const DICTIONARIES: Record<Language, Record<MessageKey, string>> = { en, ko, ja };

export const LANGUAGE_NAMES: Record<Language, string> = { ko: "한국어", en: "English", ja: "日本語" };

export function resolveLanguage(setting: LanguageSetting, systemLocale: string): Language {
  if (setting !== "system") return setting;
  const prefix = systemLocale.slice(0, 2).toLowerCase();
  return prefix === "ko" || prefix === "ja" ? prefix : "en";
}

export function translator(language: Language): Translate {
  const dictionary = DICTIONARIES[language];
  return (key, vars) => {
    const template = dictionary[key] ?? en[key];
    return vars ? template.replace(/\{(\w+)\}/g, (match, name: string) => (vars[name] === undefined ? match : String(vars[name]))) : template;
  };
}
