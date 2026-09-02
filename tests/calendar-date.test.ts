import { describe, expect, it } from "vitest";

import { CalendarDate } from "../src/calendar-date";

describe("CalendarDate", () => {
  it("parses and formats an ISO calendar date", () => {
    const date = CalendarDate.parseIso("2026-08-23");

    expect(date?.formatIso()).toBe("2026-08-23");
    expect(date?.formatFilename()).toBe("2026.08.23");
    expect(date?.formatShort()).toBe("23.08");
    expect(date?.weekdayIndex()).toBe(7);
    expect(date?.monthNumber()).toBe(8);
    expect(date?.dayOfMonth()).toBe(23);
  });

  it.each(["2026-02-29", "2026-13-01", "2026-00-01", "not-a-date"])(
    "rejects invalid date %s",
    (value) => {
      expect(CalendarDate.parseIso(value)).toBeNull();
    },
  );

  it("adds days across month and year boundaries", () => {
    const date = CalendarDate.parseIso("2026-12-31");

    expect(date?.addDays(1).formatIso()).toBe("2027-01-01");
    expect(date?.addDays(-31).formatIso()).toBe("2026-11-30");
  });

  it("clamps leap day when adding years", () => {
    const date = CalendarDate.parseIso("2024-02-29");

    expect(date?.addYears(1).formatIso()).toBe("2025-02-28");
    expect(date?.addYears(4).formatIso()).toBe("2028-02-29");
  });

  it("adds months and clamps dates that do not exist", () => {
    const date = CalendarDate.parseIso("2026-01-31");

    expect(date?.addMonths(1).formatIso()).toBe("2026-02-28");
    expect(date?.addMonths(13).formatIso()).toBe("2027-02-28");
  });

  it("measures calendar day and month distances", () => {
    const start = CalendarDate.parseIso("2026-01-31");
    const end = CalendarDate.parseIso("2026-03-02");

    expect(start && end && start.daysUntil(end)).toBe(30);
    expect(start && end && start.monthsUntil(end)).toBe(2);
    expect(end?.startOfWeek().formatIso()).toBe("2026-03-02");
  });

  it("derives calendar fields across ISO-year boundaries", () => {
    const date = CalendarDate.parseIso("2021-01-01");

    expect(date?.dayOfYear()).toBe(1);
    expect(date?.isoWeekYear()).toBe(2020);
    expect(date?.isoWeekNumber()).toBe(53);
    expect(date?.quarterNumber()).toBe(1);
  });

  it("numbers weekdays in ISO order from Monday 1 through Sunday 7", () => {
    expect(CalendarDate.parseIso("2026-08-24")?.weekdayIndex()).toBe(1);
    expect(CalendarDate.parseIso("2026-08-30")?.weekdayIndex()).toBe(7);
  });

  it("compares calendar dates", () => {
    const earlier = CalendarDate.parseIso("2026-08-22");
    const later = CalendarDate.parseIso("2026-08-23");

    expect(earlier && later && earlier.isBefore(later)).toBe(true);
    expect(earlier && later && later.isAfter(earlier)).toBe(true);
    expect(earlier && earlier.isAfter(earlier)).toBe(false);
  });

  it("uses local date components for today", () => {
    const now = new Date(2026, 7, 23, 23, 59, 59);

    expect(CalendarDate.today(now).formatIso()).toBe("2026-08-23");
  });
});
