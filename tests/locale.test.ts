import { describe, expect, it } from "vitest";

import {
  isSupportedLocale,
  localeMonthLabels,
  localeWeekdayLabels,
} from "../src/locale";

describe("locale-derived calendar labels", () => {
  it("uses ISO order from Monday through Sunday", () => {
    expect(localeWeekdayLabels("en")).toEqual([
      "MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN",
    ]);
  });

  it("supports Russian and arbitrary runtime locales through Intl", () => {
    expect(localeWeekdayLabels("ru")[0]).toMatch(/^ПН/);
    expect(localeMonthLabels("de-CH")).toHaveLength(12);
    expect(isSupportedLocale("eo")).toBe(true);
  });

  it("rejects malformed locale tags without throwing", () => {
    expect(isSupportedLocale("not_a_locale")).toBe(false);
  });
});
