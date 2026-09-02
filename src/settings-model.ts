import { isSupportedLocale, localeWeekdayLabels } from "./locale";

export type WeekdayLabelSource = "locale" | "custom";

export interface DailyFlowSettings {
  dailyFolder: string;
  dailyTemplatePath: string;
  backlogPath: string;
  routinesPath: string;
  groups: string[];
  locale: string;
  weekdayLabelSource: WeekdayLabelSource;
  weekdayLabels: string[];
}

export const DEFAULT_SETTINGS: DailyFlowSettings = {
  dailyFolder: "Daily notes",
  dailyTemplatePath: "Templates/Daily note.md",
  backlogPath: "Backlog.md",
  routinesPath: "Routines.md",
  groups: ["Work", "Personal", "Shopping"],
  locale: "auto",
  weekdayLabelSource: "locale",
  weekdayLabels: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
};

const cleanPath = (value: unknown, fallback: string): string => {
  if (typeof value !== "string") return fallback;
  const cleaned = value.trim().replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
  return cleaned || fallback;
};

const uniqueLabels = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const label = item.trim();
    const key = label.toLocaleLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    result.push(label);
  }
  return result;
};

export const sanitizeSettings = (
  input: Partial<DailyFlowSettings> | null | undefined,
): DailyFlowSettings => {
  const groups = uniqueLabels(input?.groups);
  const inputWeekdayLabels = uniqueLabels(input?.weekdayLabels);
  const locale = typeof input?.locale === "string" && input.locale.trim()
    ? input.locale.trim()
    : DEFAULT_SETTINGS.locale;
  const legacyCustomLabels = input?.weekdayLabelSource === undefined
    && Array.isArray(input?.weekdayLabels);
  const weekdayLabelSource = input?.weekdayLabelSource === "custom" || legacyCustomLabels
    ? "custom"
    : "locale";
  const weekdayLabels = legacyCustomLabels && inputWeekdayLabels.length === 7
    ? [...inputWeekdayLabels.slice(1), inputWeekdayLabels[0] as string]
    : inputWeekdayLabels;

  return {
    dailyFolder: cleanPath(input?.dailyFolder, DEFAULT_SETTINGS.dailyFolder),
    dailyTemplatePath: cleanPath(
      input?.dailyTemplatePath,
      DEFAULT_SETTINGS.dailyTemplatePath,
    ),
    backlogPath: cleanPath(input?.backlogPath, DEFAULT_SETTINGS.backlogPath),
    routinesPath: cleanPath(input?.routinesPath, DEFAULT_SETTINGS.routinesPath),
    groups: groups.length > 0 ? groups : [...DEFAULT_SETTINGS.groups],
    locale: isSupportedLocale(locale) ? locale : DEFAULT_SETTINGS.locale,
    weekdayLabelSource,
    weekdayLabels: weekdayLabels.length === 7
      ? weekdayLabels
      : [...DEFAULT_SETTINGS.weekdayLabels],
  };
};

export const effectiveWeekdayLabels = (settings: DailyFlowSettings): string[] => (
  settings.weekdayLabelSource === "custom"
    ? [...settings.weekdayLabels]
    : localeWeekdayLabels(settings.locale)
);
