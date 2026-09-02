import { describe, expect, it } from "vitest";

import { CalendarDate } from "../src/calendar-date";
import { dateSetMatches } from "../src/date-set";
import {
  datesForTrigger,
  nextRoutineDates,
  parseRoutineRule,
  routineScheduleMatchesDate,
} from "../src/routine-schedule";
import type { RoutineDateSet, RoutineSchedule } from "../src/types";

const GROUPS = ["Рабочее", "Личное"];

const date = (value: string): CalendarDate => {
  const result = CalendarDate.parseIso(value);
  if (!result) throw new Error(`Bad test date: ${value}`);
  return result;
};

const schedule = (dates: RoutineDateSet, overrides: Partial<RoutineSchedule> = {}): RoutineSchedule => ({
  version: 2,
  trigger: { type: "fixed", date: "2026-09-01" },
  window: {},
  dates,
  select: { type: "all", relation: "on-or-after" },
  lifecycle: { catchUp: false, overlap: "allow" },
  ...overrides,
});

const thirdSaturday: RoutineDateSet = {
  type: "ordinal",
  set: { type: "field", field: "weekday", values: [6] },
  within: "month",
  ordinal: 3,
  direction: "from-start",
};

describe("date-set algebra", () => {
  it("combines conditions with AND, OR and exclusion", () => {
    const set: RoutineDateSet = {
      type: "except",
      base: {
        type: "any-of",
        sets: [
          { type: "field", field: "weekday", values: [6, 7] },
          { type: "field", field: "day-of-month", values: [1] },
        ],
      },
      exclude: { type: "dates", dates: ["2026-11-01"] },
    };
    const trigger = date("2026-09-01");

    expect(dateSetMatches(set, date("2026-10-31"), trigger)).toBe(true);
    expect(dateSetMatches(set, date("2026-11-01"), trigger)).toBe(false);
    expect(dateSetMatches(set, date("2026-11-02"), trigger)).toBe(false);
  });

  it("finds the third Saturday and the last day of a month", () => {
    const trigger = date("2026-01-01");
    const lastDay: RoutineDateSet = {
      type: "ordinal",
      set: { type: "all" },
      within: "month",
      ordinal: 1,
      direction: "from-end",
    };

    expect(dateSetMatches(thirdSaturday, date("2026-09-19"), trigger)).toBe(true);
    expect(dateSetMatches(thirdSaturday, date("2026-09-12"), trigger)).toBe(false);
    expect(dateSetMatches(lastDay, date("2026-02-28"), trigger)).toBe(true);
    expect(dateSetMatches(lastDay, date("2026-02-27"), trigger)).toBe(false);
  });
});

describe("fixed-trigger chains", () => {
  it("matches the third Saturday of every second calendar month", () => {
    const value = schedule({
      type: "all-of",
      sets: [
        { type: "cadence", unit: "month", every: 2, anchor: "2026-09-01" },
        thirdSaturday,
      ],
    });

    expect(routineScheduleMatchesDate(value, date("2026-09-19"))).toBe(true);
    expect(routineScheduleMatchesDate(value, date("2026-10-17"))).toBe(false);
    expect(routineScheduleMatchesDate(value, date("2026-11-21"))).toBe(true);
    expect(nextRoutineDates(value, date("2026-09-01"), 3).map((item) => item.formatIso()))
      .toEqual(["2026-09-19", "2026-11-21", "2027-01-16"]);
  });

  it("supports all common calendar fields", () => {
    const trigger = date("2026-01-01");
    const leapDay = date("2024-02-29");

    expect(dateSetMatches({ type: "field", field: "day-of-year", values: [60] }, leapDay, trigger)).toBe(true);
    expect(dateSetMatches({ type: "field", field: "iso-week", values: [1] }, date("2026-01-01"), trigger)).toBe(true);
    expect(dateSetMatches({ type: "field", field: "quarter", values: [3] }, date("2026-09-01"), trigger)).toBe(true);
  });
});

describe("completion-trigger chains", () => {
  const completionSchedule = (offset: { value: number; unit: "day" | "month" }): RoutineSchedule => ({
    version: 2,
    trigger: { type: "completion", routine: "self", initial: "2026-09-01" },
    window: { notBefore: offset },
    dates: thirdSaturday,
    select: { type: "first", relation: "on-or-after" },
    lifecycle: { catchUp: true, overlap: "single-open" },
  });

  it("takes the next Saturday no earlier than ten days after completion", () => {
    const value = completionSchedule({ value: 10, unit: "day" });
    value.dates = { type: "field", field: "weekday", values: [6] };

    expect(datesForTrigger(value, date("2026-09-03"), 1)[0]?.formatIso())
      .toBe("2026-09-19");
  });

  it("distinguishes ninety days from three calendar months before alignment", () => {
    const ninetyDays = completionSchedule({ value: 90, unit: "day" });
    const threeMonths = completionSchedule({ value: 3, unit: "month" });
    const completed = date("2026-09-20");

    expect(datesForTrigger(ninetyDays, completed, 1)[0]?.formatIso()).toBe("2026-12-19");
    expect(datesForTrigger(threeMonths, completed, 1)[0]?.formatIso()).toBe("2027-01-16");
  });

  it("uses initial as a ready first due date, without applying the offset", () => {
    const value = completionSchedule({ value: 90, unit: "day" });

    expect(datesForTrigger(value, date("2026-09-01"), 1, true)[0]?.formatIso())
      .toBe("2026-09-19");
  });

  it("uses calendar arithmetic for month offsets", () => {
    const value = completionSchedule({ value: 1, unit: "month" });
    value.dates = { type: "all" };

    expect(datesForTrigger(value, date("2027-01-31"), 1)[0]?.formatIso())
      .toBe("2027-02-28");
  });
});

describe("routine parsing and migration", () => {
  it("accepts and normalizes version 2", () => {
    const value = schedule(thirdSaturday);
    const parsed = parseRoutineRule({
      id: "vacuum",
      text: "Пропылесосить",
      group: "личное",
      schedule: value,
    }, GROUPS);

    expect(parsed.rule?.group).toBe("Личное");
    expect(parsed.rule?.schedule).toEqual(value);
  });

  it("imports the released calendar format into the date-set model", () => {
    const parsed = parseRoutineRule({
      id: "sport",
      text: "Заняться спортом",
      group: "личное",
      schedule: { type: "calendar", unit: "week", every: 1, from: "2026-08-10", weekdays: [1, 4] },
    }, GROUPS);

    expect(parsed.rule?.schedule.version).toBe(2);
    expect(routineScheduleMatchesDate(parsed.rule!.schedule, date("2026-09-03"))).toBe(true);
  });

  it("converts Sunday zero from the released format to ISO Sunday seven", () => {
    const parsed = parseRoutineRule({
      id: "sunday",
      text: "Sunday routine",
      group: "Личное",
      schedule: { type: "calendar", unit: "week", every: 1, from: "2026-08-10", weekdays: [0] },
    }, GROUPS);

    const dates = parsed.rule?.schedule.dates;
    expect(dates?.type).toBe("all-of");
    const weekday = dates?.type === "all-of"
      ? dates.sets.find((set) => set.type === "field" && set.field === "weekday")
      : null;
    expect(weekday).toEqual({ type: "field", field: "weekday", values: [7] });
    expect(routineScheduleMatchesDate(parsed.rule!.schedule, date("2026-08-16"))).toBe(true);
  });

  it("rejects Sunday zero in version 2 rules", () => {
    const parsed = parseRoutineRule({
      id: "invalid-sunday",
      text: "Invalid Sunday routine",
      group: "Личное",
      schedule: schedule({ type: "field", field: "weekday", values: [0] }),
    }, GROUPS);

    expect(parsed.rule).toBeNull();
    expect(parsed.error).toContain("schedule");
  });

  it("imports the released completion-relative format", () => {
    const parsed = parseRoutineRule({
      id: "nails",
      text: "Подстричь ногти",
      group: "Личное",
      schedule: { type: "after-completion", unit: "day", every: 10, first: "2026-08-18" },
    }, GROUPS);

    expect(parsed.rule?.schedule.trigger).toEqual({ type: "completion", routine: "self", initial: "2026-08-18" });
    expect(parsed.rule?.schedule.window.notBefore).toEqual({ value: 10, unit: "day" });
  });

  it("rejects ids that would break the Markdown marker", () => {
    const parsed = parseRoutineRule({
      id: "bad%%id",
      text: "Broken",
      group: "Личное",
      schedule: schedule({ type: "all" }),
    }, GROUPS);

    expect(parsed.rule).toBeNull();
    expect(parsed.error).toContain("id");
  });
});
