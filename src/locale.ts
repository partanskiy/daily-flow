export const isSupportedLocale = (locale: string): boolean => {
  if (locale === "auto") return true;
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([locale]).length > 0;
  } catch {
    return false;
  }
};

export const resolveLocale = (locale: string): string => {
  if (locale !== "auto" && isSupportedLocale(locale)) return locale;
  return Intl.DateTimeFormat().resolvedOptions().locale || "en";
};

const utcDate = (year: number, monthIndex: number, day: number): Date => {
  const value = new Date(0);
  value.setUTCHours(0, 0, 0, 0);
  value.setUTCFullYear(year, monthIndex, day);
  return value;
};

export const localeWeekdayLabels = (locale: string): string[] => {
  const resolved = resolveLocale(locale);
  const formatter = new Intl.DateTimeFormat(resolved, {
    weekday: "short",
    timeZone: "UTC",
  });
  // 1970-01-05 was a Monday. Labels follow ISO weekday order.
  return Array.from({ length: 7 }, (_, index) => (
    formatter.format(utcDate(1970, 0, 5 + index)).toLocaleUpperCase(resolved)
  ));
};

export const localeMonthLabels = (locale: string): string[] => {
  const resolved = resolveLocale(locale);
  const formatter = new Intl.DateTimeFormat(resolved, {
    month: "short",
    timeZone: "UTC",
  });
  return Array.from({ length: 12 }, (_, index) => (
    formatter.format(utcDate(2000, index, 1))
  ));
};
