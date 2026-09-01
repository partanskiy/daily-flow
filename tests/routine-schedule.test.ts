import { describe, expect, it } from "vitest";

import { CalendarDate } from "../src/calendar-date";
import {
  nextAfterCompletionDate,
  nextRoutineDates,
  parseRoutineRule,
  routineScheduleMatchesDate,
} from "../src/routine-schedule";
import type { RoutineCalendarSchedule, RoutineSchedule } from "../src/types";

const GROUPS = ["Рабочее", "Личное"];

const date = (value: string): CalendarDate => {
  const result = CalendarDate.parseIso(value);
  if (!result) throw new Error(`Bad test date: ${value}`);
  return result;
};

describe("calendar routine schedules", () => {
  it("matches exact dates only once", () => {
    const schedule: RoutineSchedule = {
      type: "dates",
      dates: ["2026-09-01", "2026-12-31"],
    };

    expect(routineScheduleMatchesDate(schedule, date("2026-09-01"))).toBe(true);
    expect(routineScheduleMatchesDate(schedule, date("2026-09-02"))).toBe(false);
  });

  it("anchors every N days at the start date and respects the end date", () => {
    const schedule: RoutineCalendarSchedule = {
      type: "calendar",
      unit: "day",
      every: 3,
      from: "2026-09-02",
      until: "2026-09-08",
    };

    expect(routineScheduleMatchesDate(schedule, date("2026-09-01"))).toBe(false);
    expect(routineScheduleMatchesDate(schedule, date("2026-09-02"))).toBe(true);
    expect(routineScheduleMatchesDate(schedule, date("2026-09-05"))).toBe(true);
    expect(routineScheduleMatchesDate(schedule, date("2026-09-08"))).toBe(true);
    expect(routineScheduleMatchesDate(schedule, date("2026-09-11"))).toBe(false);
  });

  it("supports selected weekdays in every second Monday-based week", () => {
    const schedule: RoutineCalendarSchedule = {
      type: "calendar",
      unit: "week",
      every: 2,
      from: "2026-08-31",
      weekdays: [1, 4],
    };

    expect(routineScheduleMatchesDate(schedule, date("2026-08-31"))).toBe(true);
    expect(routineScheduleMatchesDate(schedule, date("2026-09-03"))).toBe(true);
    expect(routineScheduleMatchesDate(schedule, date("2026-09-07"))).toBe(false);
    expect(routineScheduleMatchesDate(schedule, date("2026-09-14"))).toBe(true);
  });

  it("matches the third Saturday of every second month", () => {
    const schedule: RoutineCalendarSchedule = {
      type: "calendar",
      unit: "month",
      every: 2,
      from: "2026-09-01",
      ordinalWeekdays: [{ ordinal: 3, weekday: 6 }],
    };

    expect(routineScheduleMatchesDate(schedule, date("2026-09-19"))).toBe(true);
    expect(routineScheduleMatchesDate(schedule, date("2026-10-17"))).toBe(false);
    expect(routineScheduleMatchesDate(schedule, date("2026-11-21"))).toBe(true);
    expect(nextRoutineDates(schedule, date("2026-09-01"), 3).map((item) => item.formatIso()))
      .toEqual(["2026-09-19", "2026-11-21", "2027-01-16"]);
  });

  it("supports literal and last days of a month", () => {
    const schedule: RoutineCalendarSchedule = {
      type: "calendar",
      unit: "month",
      every: 1,
      from: "2026-01-01",
      monthDays: [15, -1],
    };

    expect(routineScheduleMatchesDate(schedule, date("2026-02-15"))).toBe(true);
    expect(routineScheduleMatchesDate(schedule, date("2026-02-28"))).toBe(true);
    expect(routineScheduleMatchesDate(schedule, date("2026-02-27"))).toBe(false);
  });

  it("combines yearly month and within-month selectors", () => {
    const schedule: RoutineCalendarSchedule = {
      type: "calendar",
      unit: "year",
      every: 2,
      from: "2026-09-01",
      months: [3, 9],
      monthDays: [1],
    };

    expect(routineScheduleMatchesDate(schedule, date("2026-09-01"))).toBe(true);
    expect(routineScheduleMatchesDate(schedule, date("2027-09-01"))).toBe(false);
    expect(routineScheduleMatchesDate(schedule, date("2028-03-01"))).toBe(true);
  });
});

describe("completion-relative schedules", () => {
  it("uses the first date without history and counts calendar months after completion", () => {
    const schedule = {
      type: "after-completion" as const,
      unit: "month" as const,
      every: 1,
      first: "2026-09-01",
    };

    expect(nextAfterCompletionDate(schedule, null)?.formatIso()).toBe("2026-09-01");
    expect(nextAfterCompletionDate(schedule, date("2027-01-31"))?.formatIso())
      .toBe("2027-02-28");
  });
});

describe("routine parsing", () => {
  it("normalizes legacy weekday schedules", () => {
    const parsed = parseRoutineRule({
      id: "sport",
      text: "Заняться спортом",
      group: "личное",
      schedule: { type: "weekdays", days: [1, 4], from: "2026-08-10" },
    }, GROUPS);

    expect(parsed.rule).toEqual({
      id: "sport",
      text: "Заняться спортом",
      group: "Личное",
      enabled: true,
      schedule: {
        type: "calendar",
        unit: "week",
        every: 1,
        from: "2026-08-10",
        weekdays: [1, 4],
      },
    });
  });

  it("rejects a monthly schedule without a day selector", () => {
    const parsed = parseRoutineRule({
      id: "broken",
      text: "Broken",
      group: "Личное",
      schedule: { type: "calendar", unit: "month", every: 1, from: "2026-09-01" },
    }, GROUPS);

    expect(parsed.rule).toBeNull();
    expect(parsed.error).toContain("расписание");
  });

  it("rejects ids that would break the Markdown routine marker", () => {
    const parsed = parseRoutineRule({
      id: "bad%%id",
      text: "Broken",
      group: "Личное",
      schedule: { type: "dates", dates: ["2026-09-01"] },
    }, GROUPS);

    expect(parsed.rule).toBeNull();
    expect(parsed.error).toContain("id");
  });
});
