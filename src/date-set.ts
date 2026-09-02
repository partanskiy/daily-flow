import { CalendarDate } from "./calendar-date";
import type { RoutineDateField, RoutineDateSet } from "./types";

const fieldValue = (field: RoutineDateField, date: CalendarDate): number => {
  if (field === "weekday") return date.weekdayIndex();
  if (field === "day-of-month") return date.dayOfMonth();
  if (field === "month-of-year") return date.monthNumber();
  if (field === "year") return date.yearNumber();
  if (field === "day-of-year") return date.dayOfYear();
  if (field === "iso-week") return date.isoWeekNumber();
  if (field === "iso-week-year") return date.isoWeekYear();
  if (field === "week-of-month") return date.weekOfMonth();
  return date.quarterNumber();
};

const periodStart = (
  date: CalendarDate,
  period: "week" | "month" | "year",
): CalendarDate => {
  if (period === "week") return date.startOfWeek();
  if (period === "month") return date.startOfMonth();
  return date.startOfYear();
};

const nextPeriod = (
  date: CalendarDate,
  period: "week" | "month" | "year",
): CalendarDate => {
  if (period === "week") return date.addDays(7);
  if (period === "month") return date.addMonths(1);
  return date.addYears(1);
};

const cadenceMatches = (
  set: Extract<RoutineDateSet, { type: "cadence" }>,
  target: CalendarDate,
  triggerDate: CalendarDate,
): boolean => {
  const anchor = set.anchor === "trigger"
    ? triggerDate
    : CalendarDate.parseIso(set.anchor);
  if (!anchor) return false;
  if (set.unit === "day") return anchor.daysUntil(target) % set.every === 0;
  if (set.unit === "week") {
    const weeks = anchor.startOfWeek().daysUntil(target.startOfWeek()) / 7;
    return weeks % set.every === 0;
  }
  if (set.unit === "month") return anchor.monthsUntil(target) % set.every === 0;
  return (target.yearNumber() - anchor.yearNumber()) % set.every === 0;
};

const ordinalMatches = (
  set: Extract<RoutineDateSet, { type: "ordinal" }>,
  target: CalendarDate,
  triggerDate: CalendarDate,
): boolean => {
  if (!dateSetMatches(set.set, target, triggerDate)) return false;
  const start = periodStart(target, set.within);
  const end = nextPeriod(start, set.within);
  let count = 0;

  if (set.direction === "from-start") {
    for (let candidate = start; candidate.isBefore(end); candidate = candidate.addDays(1)) {
      if (!dateSetMatches(set.set, candidate, triggerDate)) continue;
      count += 1;
      if (candidate.isSame(target)) return count === set.ordinal;
    }
    return false;
  }

  for (let candidate = end.addDays(-1); !candidate.isBefore(start); candidate = candidate.addDays(-1)) {
    if (!dateSetMatches(set.set, candidate, triggerDate)) continue;
    count += 1;
    if (candidate.isSame(target)) return count === set.ordinal;
  }
  return false;
};

export const dateSetMatches = (
  set: RoutineDateSet,
  target: CalendarDate,
  triggerDate: CalendarDate,
): boolean => {
  if (set.type === "all") return true;
  if (set.type === "dates") return set.dates.includes(target.formatIso());
  if (set.type === "field") return set.values.includes(fieldValue(set.field, target));
  if (set.type === "cadence") return cadenceMatches(set, target, triggerDate);
  if (set.type === "ordinal") return ordinalMatches(set, target, triggerDate);
  if (set.type === "all-of") {
    return set.sets.every((candidate) => dateSetMatches(candidate, target, triggerDate));
  }
  if (set.type === "any-of") {
    return set.sets.some((candidate) => dateSetMatches(candidate, target, triggerDate));
  }
  if (set.type === "except") {
    return dateSetMatches(set.base, target, triggerDate)
      && !dateSetMatches(set.exclude, target, triggerDate);
  }
  return false;
};

export const nextDateSetMatches = (
  set: RoutineDateSet,
  triggerDate: CalendarDate,
  onOrAfter: CalendarDate,
  until: CalendarDate | null,
  limit = 6,
): CalendarDate[] => {
  if (limit <= 0) return [];
  if (set.type === "all") {
    const result: CalendarDate[] = [];
    for (let index = 0; index < limit; index += 1) {
      const candidate = onOrAfter.addDays(index);
      if (until && candidate.isAfter(until)) break;
      result.push(candidate);
    }
    return result;
  }
  if (set.type === "dates") {
    return set.dates
      .map((value) => CalendarDate.parseIso(value))
      .filter((value): value is CalendarDate => value !== null)
      .filter((value) => !value.isBefore(onOrAfter) && (!until || !value.isAfter(until)))
      .sort((left, right) => left.formatIso().localeCompare(right.formatIso()))
      .filter((value, index, all) => index === 0 || !value.isSame(all[index - 1] as CalendarDate))
      .slice(0, limit);
  }
  const result: CalendarDate[] = [];
  let candidate = onOrAfter;
  for (let checked = 0; checked <= 500_000 && result.length < limit; checked += 1) {
    if (until && candidate.isAfter(until)) break;
    if (dateSetMatches(set, candidate, triggerDate)) result.push(candidate);
    candidate = candidate.addDays(1);
  }
  return result;
};
