export const languageNames = {
  en: "English",
  id: "Bahasa Indonesia",
  nl: "Nederlands",
  fr: "Français",
} as const;

export type SiteLanguage = keyof typeof languageNames;

export function responseLanguageInstruction(lang?: SiteLanguage) {
  if (!lang || lang === "en") return "";
  return " Write all explanatory text in " + languageNames[lang] + ". Preserve JSON keys, enum values, amounts, addresses, and protocol identifiers.";
}

export function isSiteLanguage(value: unknown): value is SiteLanguage {
  return typeof value === "string" && Object.hasOwn(languageNames, value);
}
