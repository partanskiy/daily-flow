import { CalendarDate } from "./calendar-date";
import { dateSetMatches, nextDateSetMatches } from "./date-set";
import type {
  RoutineDateField,
  RoutineDateSet,
  RoutineIntervalUnit,
  RoutineOffset,
  RoutineRule,
  RoutineSchedule,
  RoutineTrigger,
} from "./types";

const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const MONTHS = [
  "янв", "фев", "мар", "апр", "май", "июн",
  "июл", "авг", "сен", "окт", "ноя", "дек",
];

const DATE_FIELDS: readonly RoutineDateField[] = [
  "weekday",
  "day-of-month",
  "month-of-year",
  "year",
  "day-of-year",
  "iso-week",
  "iso-week-year",
  "week-of-month",
  "quarter",
];

const isRecord = (value: unknown): value is Record<string, unknown> => (
  typeof value === "object" && value !== null
);

const isUnit = (value: unknown): value is RoutineIntervalUnit => (
  value === "day" || value === "week" || value === "month" || value === "year"
);

const positiveInteger = (value: unknown, maximum = 1000): number | null => (
  typeof value === "number" && Number.isInteger(value) && value > 0 && value <= maximum
    ? value
    : null
);

const nonNegativeInteger = (value: unknown, maximum = 1000): number | null => (
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= maximum
    ? value
    : null
);

const validIso = (value: unknown): value is string => (
  typeof value === "string" && CalendarDate.parseIso(value) !== null
);

const validRoutineId = (value: string): boolean => (
  /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)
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

const fieldRange = (field: RoutineDateField, value: number): boolean => {
  if (field === "weekday") return value >= 0 && value <= 6;
  if (field === "day-of-month") return value >= 1 && value <= 31;
  if (field === "month-of-year") return value >= 1 && value <= 12;
  if (field === "year" || field === "iso-week-year") return value >= 1 && value <= 9999;
  if (field === "day-of-year") return value >= 1 && value <= 366;
  if (field === "iso-week") return value >= 1 && value <= 53;
  if (field === "week-of-month") return value >= 1 && value <= 6;
  return value >= 1 && value <= 4;
};

const parseDateSet = (value: unknown, depth = 0): RoutineDateSet | null => {
  if (!isRecord(value) || depth > 12) return null;
  if (value.type === "all") return { type: "all" };
  if (value.type === "dates") {
    if (!Array.isArray(value.dates) || !value.dates.length || !value.dates.every(validIso)) return null;
    return { type: "dates", dates: [...new Set(value.dates)].sort() };
  }
  if (value.type === "field") {
    if (!DATE_FIELDS.includes(value.field as RoutineDateField)) return null;
    const field = value.field as RoutineDateField;
    const values = integerList(value.values, (item) => fieldRange(field, item));
    return values?.length ? { type: "field", field, values } : null;
  }
  if (value.type === "cadence") {
    if (!isUnit(value.unit)) return null;
    const every = positiveInteger(value.every);
    if (!every || (value.anchor !== "trigger" && !validIso(value.anchor))) return null;
    return { type: "cadence", unit: value.unit, every, anchor: value.anchor };
  }
  if (value.type === "ordinal") {
    const set = parseDateSet(value.set, depth + 1);
    const ordinal = positiveInteger(value.ordinal, 366);
    if (
      !set
      || !ordinal
      || (value.within !== "week" && value.within !== "month" && value.within !== "year")
      || (value.direction !== "from-start" && value.direction !== "from-end")
    ) return null;
    return {
      type: "ordinal",
      set,
      within: value.within,
      ordinal,
      direction: value.direction,
    };
  }
  if (value.type === "all-of" || value.type === "any-of") {
    if (!Array.isArray(value.sets) || !value.sets.length) return null;
    const sets = value.sets.map((item) => parseDateSet(item, depth + 1));
    if (sets.some((item) => item === null)) return null;
    return { type: value.type, sets: sets as RoutineDateSet[] };
  }
  if (value.type === "except") {
    const base = parseDateSet(value.base, depth + 1);
    const exclude = parseDateSet(value.exclude, depth + 1);
    return base && exclude ? { type: "except", base, exclude } : null;
  }
  return null;
};

const parseTrigger = (value: unknown): RoutineTrigger | null => {
  if (!isRecord(value)) return null;
  if (value.type === "fixed") {
    return validIso(value.date) ? { type: "fixed", date: value.date } : null;
  }
  if (value.type !== "completion") return null;
  if (typeof value.routine !== "string") return null;
  if (value.routine !== "self" && !validRoutineId(value.routine)) return null;
  if (value.initial !== undefined && !validIso(value.initial)) return null;
  return {
    type: "completion",
    routine: value.routine,
    ...(typeof value.initial === "string" ? { initial: value.initial } : {}),
  };
};

const parseOffset = (value: unknown): RoutineOffset | null => {
  if (!isRecord(value) || !isUnit(value.unit)) return null;
  const amount = nonNegativeInteger(value.value);
  return amount === null ? null : { value: amount, unit: value.unit };
};

const parseVersion2Schedule = (value: Record<string, unknown>): RoutineSchedule | null => {
  const trigger = parseTrigger(value.trigger);
  const dates = parseDateSet(value.dates);
  if (!trigger || !dates || !isRecord(value.window) || !isRecord(value.select) || !isRecord(value.lifecycle)) {
    return null;
  }
  const notBefore = value.window.notBefore === undefined
    ? undefined
    : parseOffset(value.window.notBefore);
  if (value.window.notBefore !== undefined && !notBefore) return null;
  if (value.window.until !== undefined && !validIso(value.window.until)) return null;
  if (
    (value.select.type !== "all" && value.select.type !== "first")
    || value.select.relation !== "on-or-after"
    || typeof value.lifecycle.catchUp !== "boolean"
    || (value.lifecycle.overlap !== "allow" && value.lifecycle.overlap !== "single-open")
  ) return null;
  const until = typeof value.window.until === "string" ? value.window.until : undefined;
  const fixed = trigger.type === "fixed" ? CalendarDate.parseIso(trigger.date) : null;
  const upper = until ? CalendarDate.parseIso(until) : null;
  if (fixed && upper && upper.isBefore(fixed)) return null;
  return {
    version: 2,
    trigger,
    window: {
      ...(notBefore ? { notBefore } : {}),
      ...(until ? { until } : {}),
    },
    dates,
    select: { type: value.select.type, relation: "on-or-after" },
    lifecycle: {
      catchUp: value.lifecycle.catchUp,
      overlap: value.lifecycle.overlap,
    },
  };
};

const combine = (type: "all-of" | "any-of", sets: RoutineDateSet[]): RoutineDateSet => {
  if (sets.length === 0) return { type: "all" };
  if (sets.length === 1) return sets[0] as RoutineDateSet;
  return { type, sets };
};

const ordinalWeekday = (ordinal: number, weekday: number): RoutineDateSet => ({
  type: "ordinal",
  set: { type: "field", field: "weekday", values: [weekday] },
  within: "month",
  ordinal: ordinal === -1 ? 1 : ordinal,
  direction: ordinal === -1 ? "from-end" : "from-start",
});

const legacyMonthlySelectors = (value: Record<string, unknown>): RoutineDateSet | null => {
  const monthDays = value.monthDays === undefined
    ? []
    : integerList(value.monthDays, (item) => item === -1 || (item >= 1 && item <= 31));
  if (!monthDays) return null;
  const selectors: RoutineDateSet[] = [];
  const regularDays = monthDays.filter((item) => item !== -1);
  if (regularDays.length) selectors.push({ type: "field", field: "day-of-month", values: regularDays });
  if (monthDays.includes(-1)) {
    selectors.push({
      type: "ordinal",
      set: { type: "all" },
      within: "month",
      ordinal: 1,
      direction: "from-end",
    });
  }
  const rawOrdinals = value.ordinalWeekdays ?? [];
  if (!Array.isArray(rawOrdinals)) return null;
  for (const item of rawOrdinals) {
    if (!isRecord(item)) return null;
    const ordinal = typeof item.ordinal === "number" && Number.isInteger(item.ordinal) ? item.ordinal : 0;
    const weekday = typeof item.weekday === "number" && Number.isInteger(item.weekday) ? item.weekday : -1;
    if ((ordinal !== -1 && (ordinal < 1 || ordinal > 5)) || weekday < 0 || weekday > 6) return null;
    selectors.push(ordinalWeekday(ordinal, weekday));
  }
  return selectors.length ? combine("any-of", selectors) : null;
};

const baseSchedule = (
  trigger: RoutineTrigger,
  dates: RoutineDateSet,
  until?: string,
): RoutineSchedule => ({
  version: 2,
  trigger,
  window: { ...(until ? { until } : {}) },
  dates,
  select: { type: "all", relation: "on-or-after" },
  lifecycle: { catchUp: false, overlap: "allow" },
});

const migrateCalendarSchedule = (value: Record<string, unknown>): RoutineSchedule | null => {
  if (!isUnit(value.unit) || !validIso(value.from)) return null;
  const every = positiveInteger(value.every);
  if (!every || (value.until !== undefined && !validIso(value.until))) return null;
  const until = typeof value.until === "string" ? value.until : undefined;
  const cadence: RoutineDateSet = {
    type: "cadence",
    unit: value.unit,
    every,
    anchor: value.from,
  };
  if (value.unit === "day") return baseSchedule({ type: "fixed", date: value.from }, cadence, until);
  if (value.unit === "week") {
    const weekdays = integerList(value.weekdays, (item) => item >= 0 && item <= 6);
    if (!weekdays?.length) return null;
    return baseSchedule(
      { type: "fixed", date: value.from },
      combine("all-of", [cadence, { type: "field", field: "weekday", values: weekdays }]),
      until,
    );
  }
  const selectors = legacyMonthlySelectors(value);
  if (!selectors) return null;
  if (value.unit === "month") {
    return baseSchedule({ type: "fixed", date: value.from }, combine("all-of", [cadence, selectors]), until);
  }
  const months = integerList(value.months, (item) => item >= 1 && item <= 12);
  if (!months?.length) return null;
  return baseSchedule(
    { type: "fixed", date: value.from },
    combine("all-of", [
      cadence,
      { type: "field", field: "month-of-year", values: months },
      selectors,
    ]),
    until,
  );
};

const migrateAfterCompletion = (value: Record<string, unknown>): RoutineSchedule | null => {
  if (!validIso(value.first)) return null;
  let unit: RoutineIntervalUnit | null = isUnit(value.unit) ? value.unit : null;
  let every = positiveInteger(value.every);
  if (!unit || !every) {
    const legacy: Array<[RoutineIntervalUnit, unknown]> = [
      ["day", value.days], ["week", value.weeks], ["month", value.months], ["year", value.years],
    ];
    const match = legacy.find(([, amount]) => positiveInteger(amount) !== null);
    unit = match?.[0] ?? null;
    every = match ? positiveInteger(match[1]) : null;
  }
  if (!unit || !every) return null;
  return {
    version: 2,
    trigger: { type: "completion", routine: "self", initial: value.first },
    window: { notBefore: { value: every, unit } },
    dates: { type: "all" },
    select: { type: "first", relation: "on-or-after" },
    lifecycle: { catchUp: true, overlap: "single-open" },
  };
};

const parseSchedule = (value: Record<string, unknown>): RoutineSchedule | null => {
  if (value.version === 2) return parseVersion2Schedule(value);
  if (value.type === "dates") {
    if (!Array.isArray(value.dates) || !value.dates.length || !value.dates.every(validIso)) return null;
    const dates = [...new Set(value.dates)].sort();
    return baseSchedule({ type: "fixed", date: dates[0] as string }, { type: "dates", dates });
  }
  if (value.type === "calendar") return migrateCalendarSchedule(value);
  if (value.type === "after-completion") return migrateAfterCompletion(value);
  if (value.type === "weekdays") {
    return migrateCalendarSchedule({
      unit: "week",
      every: 1,
      from: validIso(value.from) ? value.from : "1970-01-01",
      weekdays: value.days,
    });
  }
  if (value.type === "months") {
    return migrateCalendarSchedule({
      unit: "year",
      every: 1,
      from: validIso(value.from) ? value.from : "1970-01-01",
      months: value.months,
      monthDays: [value.day],
    });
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
  if (!validRoutineId(id)) return { rule: null, error: `у ${id} недопустимый id` };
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

export const triggerBoundary = (
  schedule: RoutineSchedule,
  triggerDate: CalendarDate,
  initial = false,
): CalendarDate => {
  if (initial && schedule.trigger.type === "completion" && schedule.trigger.initial) return triggerDate;
  const offset = schedule.window.notBefore;
  return offset ? addRoutineInterval(triggerDate, offset.value, offset.unit) : triggerDate;
};

export const datesForTrigger = (
  schedule: RoutineSchedule,
  triggerDate: CalendarDate,
  limit = 6,
  initial = false,
): CalendarDate[] => {
  const boundary = triggerBoundary(schedule, triggerDate, initial);
  const until = schedule.window.until ? CalendarDate.parseIso(schedule.window.until) : null;
  const requested = schedule.select.type === "first" ? 1 : limit;
  return nextDateSetMatches(schedule.dates, triggerDate, boundary, until, requested);
};

export const routineScheduleMatchesDate = (
  schedule: RoutineSchedule,
  target: CalendarDate,
): boolean => {
  if (schedule.trigger.type !== "fixed") return false;
  const triggerDate = CalendarDate.parseIso(schedule.trigger.date);
  if (!triggerDate) return false;
  const boundary = triggerBoundary(schedule, triggerDate);
  const until = schedule.window.until ? CalendarDate.parseIso(schedule.window.until) : null;
  if (target.isBefore(boundary) || (until && target.isAfter(until))) return false;
  if (schedule.select.type === "all") return dateSetMatches(schedule.dates, target, triggerDate);
  return nextDateSetMatches(schedule.dates, triggerDate, boundary, until, 1)[0]?.isSame(target) ?? false;
};

export const nextRoutineDates = (
  schedule: RoutineSchedule,
  onOrAfter: CalendarDate,
  limit = 6,
): CalendarDate[] => {
  if (limit <= 0 || schedule.trigger.type !== "fixed") return [];
  const triggerDate = CalendarDate.parseIso(schedule.trigger.date);
  if (!triggerDate) return [];
  const boundary = triggerBoundary(schedule, triggerDate);
  const until = schedule.window.until ? CalendarDate.parseIso(schedule.window.until) : null;
  if (schedule.select.type === "first") {
    return nextDateSetMatches(schedule.dates, triggerDate, boundary, until, 1)
      .filter((candidate) => !candidate.isBefore(onOrAfter));
  }
  const start = onOrAfter.isBefore(boundary) ? boundary : onOrAfter;
  return nextDateSetMatches(schedule.dates, triggerDate, start, until, limit);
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
  return `${every} ${plural(every, forms[unit])}`;
};

const dateSetSummary = (set: RoutineDateSet): string => {
  if (set.type === "all") return "любой день";
  if (set.type === "dates") return `даты ${set.dates.join(", ")}`;
  if (set.type === "field") {
    if (set.field === "weekday") return set.values.map((item) => WEEKDAYS[item] ?? item).join(", ");
    if (set.field === "month-of-year") return set.values.map((item) => MONTHS[item - 1] ?? item).join(", ");
    const labels: Record<Exclude<RoutineDateField, "weekday" | "month-of-year">, string> = {
      "day-of-month": "дни месяца",
      year: "годы",
      "day-of-year": "дни года",
      "iso-week": "ISO-недели",
      "iso-week-year": "ISO-годы",
      "week-of-month": "недели месяца",
      quarter: "кварталы",
    };
    return `${labels[set.field]} ${set.values.join(", ")}`;
  }
  if (set.type === "cadence") {
    const anchor = set.anchor === "trigger" ? "от триггера" : `от ${set.anchor}`;
    return `каждые ${intervalLabel(set.every, set.unit)} (${anchor})`;
  }
  if (set.type === "ordinal") {
    const direction = set.direction === "from-start" ? `${set.ordinal}-й` : `${set.ordinal}-й с конца`;
    const within = set.within === "week" ? "недели" : set.within === "month" ? "месяца" : "года";
    return `${direction} подходящий день ${within}: ${dateSetSummary(set.set)}`;
  }
  if (set.type === "except") return `${dateSetSummary(set.base)}, кроме ${dateSetSummary(set.exclude)}`;
  const glue = set.type === "all-of" ? " и " : " или ";
  return set.sets.map((item) => `(${dateSetSummary(item)})`).join(glue);
};

export const routineScheduleSummary = (schedule: RoutineSchedule): string => {
  const trigger = schedule.trigger.type === "fixed"
    ? `От даты ${schedule.trigger.date}`
    : schedule.trigger.routine === "self"
      ? "После выполнения этой рутины"
      : `После выполнения ${schedule.trigger.routine}`;
  const offset = schedule.window.notBefore
    ? ` · не ранее чем через ${intervalLabel(schedule.window.notBefore.value, schedule.window.notBefore.unit)}`
    : "";
  const selection = schedule.select.type === "first" ? "первый подходящий" : "все подходящие";
  const initial = schedule.trigger.type === "completion" && schedule.trigger.initial
    ? ` · впервые ${schedule.trigger.initial}`
    : "";
  const until = schedule.window.until ? ` · до ${schedule.window.until}` : "";
  return `${trigger}${offset} · ${selection}: ${dateSetSummary(schedule.dates)}${initial}${until}`;
};
