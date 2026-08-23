export interface DailyFlowSettings {
  dailyFolder: string;
  dailyTemplatePath: string;
  backlogPath: string;
  routinesPath: string;
  groups: string[];
  weekdayLabels: string[];
}

export const DEFAULT_SETTINGS: DailyFlowSettings = {
  dailyFolder: "Ежедневки",
  dailyTemplatePath: "98_Templates/Ежедневка.md",
  backlogPath: "Бэклог.md",
  routinesPath: "Рутины.md",
  groups: ["Рабочее", "Личное", "Покупки"],
  weekdayLabels: ["ВСК", "ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ"],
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
  const weekdayLabels = uniqueLabels(input?.weekdayLabels);

  return {
    dailyFolder: cleanPath(input?.dailyFolder, DEFAULT_SETTINGS.dailyFolder),
    dailyTemplatePath: cleanPath(
      input?.dailyTemplatePath,
      DEFAULT_SETTINGS.dailyTemplatePath,
    ),
    backlogPath: cleanPath(input?.backlogPath, DEFAULT_SETTINGS.backlogPath),
    routinesPath: cleanPath(input?.routinesPath, DEFAULT_SETTINGS.routinesPath),
    groups: groups.length > 0 ? groups : [...DEFAULT_SETTINGS.groups],
    weekdayLabels: weekdayLabels.length === 7
      ? weekdayLabels
      : [...DEFAULT_SETTINGS.weekdayLabels],
  };
};
