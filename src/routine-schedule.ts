import { CalendarDate } from "./calendar-date";
import type {
  RoutineAfterCompletionSchedule,
  RoutineCalendarSchedule,
  RoutineIntervalUnit,
  RoutineOrdinalWeekday,
  RoutineRule,
  RoutineSchedule,
} from "./types";

const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const MONTHS = [
  "янв",
  "фев",
  "мар",
  "апр",
  "май",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
];

const isRecord = (value: unknown): value is Record<string, unknown> => (
  typeof value === "object" && value !== null
);

const isUnit = (value: unknown): value is RoutineIntervalUnit => (
  value === "day" || value === "week" || value === "month" || value === "year"
);

const positiveInteger = (value: unknown): number | null => (
  typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 1000
    ? value
    : null
);

const validIso = (value: unknown): value is string => (
  typeof value === "string" && CalendarDate.parseIso(value) !== null
);

const integerList = (
  value: unknown,
  allowed: (item: number) => boolean,
): number[] | null => {
  if (!Array.isArray(value)) return null;
  const result: number[] = [];
  for (const item of value) {
    if (typeof item !== "number" || !Number.isInteger(item) || !allowed(item)) return null;
    if (!result.includes(item)) result.push(item);
  }
  return result;
};

const ordinalWeekdays = (value: unknown): RoutineOrdinalWeekday[] | null => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const result: RoutineOrdinalWeekday[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    const { ordinal, weekday } = item;
    if (
      typeof ordinal !== "number"
      || !Number.isInteger(ordinal)
      || (ordinal !== -1 && (ordinal < 1 || ordinal > 5))
      || typeof weekday !== "number"
      || !Number.isInteger(weekday)
      || weekday < 0
      || weekday > 6
    ) return null;
    if (!result.some((entry) => entry.ordinal === ordinal && entry.weekday === weekday)) {
      result.push({ ordinal, weekday });
    }
  }
  return result;
};

const parseCalendarSchedule = (
  value: Record<string, unknown>,
): RoutineCalendarSchedule | null => {
  if (!isUnit(value.unit) || !validIso(value.from)) return null;
  const every = positiveInteger(value.every);
  if (!every) return null;
  if (value.until !== undefined && !validIso(value.until)) return null;
  const until = typeof value.until === "string" ? value.until : undefined;
  const fromDate = CalendarDate.parseIso(value.from);
  const untilDate = until ? CalendarDate.parseIso(until) : null;
  if (!fromDate || (untilDate && untilDate.isBefore(fromDate))) return null;

  const base = {
    type: "calendar" as const,
    unit: value.unit,
    every,
    from: value.from,
    ...(until ? { until } : {}),
  };
  if (value.unit === "day") return base;
  if (value.unit === "week") {
    const weekdays = integerList(value.weekdays, (item) => item >= 0 && item <= 6);
    return weekdays?.length ? { ...base, weekdays } : null;
  }

  const monthDays = value.monthDays === undefined
    ? []
    : integerList(value.monthDays, (item) => item === -1 || (item >= 1 && item <= 31));
  const ordinals = ordinalWeekdays(value.ordinalWeekdays);
  if (!monthDays || !ordinals || (!monthDays.length && !ordinals.length)) return null;
  const selectors = {
    ...(monthDays.length ? { monthDays } : {}),
    ...(ordinals.length ? { ordinalWeekdays: ordinals } : {}),
  };
  if (value.unit === "month") return { ...base, ...selectors };

  const months = integerList(value.months, (item) => item >= 1 && item <= 12);
  return months?.length ? { ...base, months, ...selectors } : null;
};

const parseAfterCompletionSchedule = (
  value: Record<string, unknown>,
): RoutineAfterCompletionSchedule | null => {
  if (!validIso(value.first)) return null;
  if (isUnit(value.unit)) {
    const every = positiveInteger(value.every);
    return every ? {
      type: "after-completion",
      unit: value.unit,
      every,
      first: value.first,
    } : null;
  }

  const legacyUnits: Array<[RoutineIntervalUnit, unknown]> = [
    ["day", value.days],
    ["week", value.weeks],
    ["month", value.months],
    ["year", value.years],
  ];
  const legacy = legacyUnits.find(([, amount]) => positiveInteger(amount) !== null);
  const every = legacy ? positiveInteger(legacy[1]) : null;
  return legacy && every ? {
    type: "after-completion",
    unit: legacy[0],
    every,
    first: value.first,
  } : null;
};

const parseSchedule = (value: Record<string, unknown>): RoutineSchedule | null => {
  if (value.type === "dates") {
    if (!Array.isArray(value.dates) || !value.dates.length || !value.dates.every(validIso)) {
      return null;
    }
    return { type: "dates", dates: [...new Set(value.dates)].sort() };
  }
  if (value.type === "calendar") return parseCalendarSchedule(value);
  if (value.type === "after-completion") return parseAfterCompletionSchedule(value);

  // Legacy schedules remain readable and are written in the new format on the next UI save.
  if (value.type === "weekdays") {
    const weekdays = integerList(value.days, (item) => item >= 0 && item <= 6);
    if (!weekdays?.length) return null;
    return {
      type: "calendar",
      unit: "week",
      every: 1,
      from: validIso(value.from) ? value.from : "1970-01-01",
      weekdays,
    };
  }
  if (value.type === "months") {
    const months = integerList(value.months, (item) => item >= 1 && item <= 12);
    const day = typeof value.day === "number" && Number.isInteger(value.day)
      ? value.day
      : null;
    if (!months?.length || day === null || day < 1 || day > 31) return null;
    return {
      type: "calendar",
      unit: "year",
      every: 1,
      from: validIso(value.from) ? value.from : "1970-01-01",
      months,
      monthDays: [day],
    };
  }
  return null;
};

export interface RoutineRuleParseResult {
  rule: RoutineRule | null;
  error?: string;
}

export const parseRoutineRule = (
  value: unknown,
  groups: readonly string[],
): RoutineRuleParseResult => {
  if (!isRecord(value) || !isRecord(value.schedule)) {
    return { rule: null, error: "ожидался объект с расписанием" };
  }
  const id = typeof value.id === "string" ? value.id.trim() : "";
  const text = typeof value.text === "string" ? value.text.trim() : "";
  const group = groups.find((candidate) => (
    candidate.toLocaleLowerCase() === String(value.group).trim().toLocaleLowerCase()
  ));
  if (!id) return { rule: null, error: "не указан id" };
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) {
    return { rule: null, error: `у ${id} недопустимый id` };
  }
  if (!text) return { rule: null, error: `у ${id} не указан текст` };
  if (!group) return { rule: null, error: `у ${id} неизвестная группа` };
  const schedule = parseSchedule(value.schedule);
  if (!schedule) return { rule: null, error: `у ${id} некорректное расписание` };
  return {
    rule: {
      id,
      text,
      group,
      enabled: value.enabled !== false,
      schedule,
    },
  };
};

export const routineValidationError = (
  rule: RoutineRule,
  groups: readonly string[],
): string | null => parseRoutineRule(rule, groups).error ?? null;

const monthlySelectorMatches = (
  schedule: RoutineCalendarSchedule,
  target: CalendarDate,
): boolean => {
  const monthDayMatches = schedule.monthDays?.some((day) => (
    day === target.dayOfMonth()
    || (day === -1 && target.dayOfMonth() === target.daysInMonth())
  )) ?? false;
  const ordinal = Math.floor((target.dayOfMonth() - 1) / 7) + 1;
  const isLast = target.dayOfMonth() + 7 > target.daysInMonth();
  const weekdayMatches = schedule.ordinalWeekdays?.some((selector) => (
    selector.weekday === target.weekdayIndex()
    && (selector.ordinal === ordinal || (selector.ordinal === -1 && isLast))
  )) ?? false;
  return monthDayMatches || weekdayMatches;
};

export const routineScheduleMatchesDate = (
  schedule: RoutineSchedule,
  target: CalendarDate,
): boolean => {
  if (schedule.type === "after-completion") return false;
  if (schedule.type === "dates") return schedule.dates.includes(target.formatIso());

  const from = CalendarDate.parseIso(schedule.from);
  const until = schedule.until ? CalendarDate.parseIso(schedule.until) : null;
  if (!from || target.isBefore(from) || (until && target.isAfter(until))) return false;

  if (schedule.unit === "day") {
    return from.daysUntil(target) % schedule.every === 0;
  }
  if (schedule.unit === "week") {
    const weeks = from.startOfWeek().daysUntil(target.startOfWeek()) / 7;
    return weeks % schedule.every === 0
      && (schedule.weekdays?.includes(target.weekdayIndex()) ?? false);
  }
  if (schedule.unit === "month") {
    return from.monthsUntil(target) % schedule.every === 0
      && monthlySelectorMatches(schedule, target);
  }
  return (target.yearNumber() - from.yearNumber()) % schedule.every === 0
    && (schedule.months?.includes(target.monthNumber()) ?? false)
    && monthlySelectorMatches(schedule, target);
};

export const addRoutineInterval = (
  date: CalendarDate,
  every: number,
  unit: RoutineIntervalUnit,
): CalendarDate => {
  if (unit === "day") return date.addDays(every);
  if (unit === "week") return date.addDays(every * 7);
  if (unit === "month") return date.addMonths(every);
  return date.addYears(every);
};

export const nextAfterCompletionDate = (
  schedule: RoutineAfterCompletionSchedule,
  latestCompletion: CalendarDate | null,
): CalendarDate | null => {
  if (!latestCompletion) return CalendarDate.parseIso(schedule.first);
  return addRoutineInterval(latestCompletion, schedule.every, schedule.unit);
};

export const nextRoutineDates = (
  schedule: RoutineSchedule,
  onOrAfter: CalendarDate,
  limit = 6,
): CalendarDate[] => {
  if (schedule.type === "after-completion" || limit <= 0) return [];
  if (schedule.type === "dates") return schedule.dates
    .map((date) => CalendarDate.parseIso(date))
    .filter((date): date is CalendarDate => date !== null && !date.isBefore(onOrAfter))
    .sort((left, right) => left.formatIso().localeCompare(right.formatIso()))
    .slice(0, limit);

  const from = CalendarDate.parseIso(schedule.from);
  if (!from) return [];
  let candidate = onOrAfter.isBefore(from) ? from : onOrAfter;
  const result: CalendarDate[] = [];
  const maximumDays = Math.min(500_000, 370 * schedule.every * Math.max(limit, 1) + 370);
  for (let checked = 0; checked <= maximumDays && result.length < limit; checked += 1) {
    if (routineScheduleMatchesDate(schedule, candidate)) result.push(candidate);
    candidate = candidate.addDays(1);
  }
  return result;
};

const plural = (value: number, forms: readonly [string, string, string]): string => {
  const remainder100 = value % 100;
  const remainder10 = value % 10;
  if (remainder100 >= 11 && remainder100 <= 14) return forms[2];
  if (remainder10 === 1) return forms[0];
  if (remainder10 >= 2 && remainder10 <= 4) return forms[1];
  return forms[2];
};

const intervalLabel = (every: number, unit: RoutineIntervalUnit): string => {
  const forms: Record<RoutineIntervalUnit, readonly [string, string, string]> = {
    day: ["день", "дня", "дней"],
    week: ["неделю", "недели", "недель"],
    month: ["месяц", "месяца", "месяцев"],
    year: ["год", "года", "лет"],
  };
  return every === 1 ? forms[unit][0] : `${every} ${plural(every, forms[unit])}`;
};

const singleCalendarInterval = (unit: RoutineIntervalUnit): string => {
  const labels: Record<RoutineIntervalUnit, string> = {
    day: "Каждый день",
    week: "Каждую неделю",
    month: "Каждый месяц",
    year: "Каждый год",
  };
  return labels[unit];
};

const ordinalLabel = (ordinal: number): string => ordinal === -1
  ? "последний"
  : `${ordinal}-й`;

const selectorSummary = (schedule: RoutineCalendarSchedule): string => {
  const parts: string[] = [];
  if (schedule.monthDays?.length) {
    parts.push(schedule.monthDays.map((day) => day === -1 ? "последний день" : String(day)).join(", "));
  }
  if (schedule.ordinalWeekdays?.length) {
    parts.push(schedule.ordinalWeekdays.map((selector) => (
      `${ordinalLabel(selector.ordinal)} ${WEEKDAYS[selector.weekday] ?? selector.weekday}`
    )).join(", "));
  }
  return parts.join("; ");
};

export const routineScheduleSummary = (schedule: RoutineSchedule): string => {
  if (schedule.type === "dates") return `По датам: ${schedule.dates.join(", ")}`;
  if (schedule.type === "after-completion") {
    return `Через ${intervalLabel(schedule.every, schedule.unit)} после выполнения · впервые ${schedule.first}`;
  }

  let summary = schedule.every === 1
    ? singleCalendarInterval(schedule.unit)
    : `Каждые ${intervalLabel(schedule.every, schedule.unit)}`;
  if (schedule.unit === "week") {
    summary += ` · ${schedule.weekdays?.map((day) => WEEKDAYS[day] ?? day).join(", ") ?? ""}`;
  }
  if (schedule.unit === "year") {
    summary += ` · ${schedule.months?.map((month) => MONTHS[month - 1] ?? month).join(", ") ?? ""}`;
  }
  if (schedule.unit === "month" || schedule.unit === "year") {
    summary += ` · ${selectorSummary(schedule)}`;
  }
  summary += ` · с ${schedule.from}`;
  if (schedule.until) summary += ` до ${schedule.until}`;
  return summary;
};
