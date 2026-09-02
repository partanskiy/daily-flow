import { describe, expect, it } from "vitest";

import {
  DEFAULT_SETTINGS,
  effectiveWeekdayLabels,
  sanitizeSettings,
} from "../src/settings-model";

describe("settings", () => {
  it("uses language-neutral English defaults", () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.dailyFolder).toBe("Daily notes");
    expect(DEFAULT_SETTINGS.groups).toEqual(["Work", "Personal", "Shopping"]);
    expect(DEFAULT_SETTINGS.weekdayLabelSource).toBe("locale");
  });

  it("normalizes paths and removes duplicate groups", () => {
    const settings = sanitizeSettings({
      dailyFolder: "/Journal/Daily/",
      backlogPath: "Tasks\\Backlog.md",
      groups: ["Work", " work ", "Home"],
    });

    expect(settings.dailyFolder).toBe("Journal/Daily");
    expect(settings.backlogPath).toBe("Tasks/Backlog.md");
    expect(settings.groups).toEqual(["Work", "Home"]);
  });

  it("requires seven weekday labels", () => {
    const settings = sanitizeSettings({ weekdayLabels: ["Sun", "Mon"] });
    expect(settings.weekdayLabels).toEqual(DEFAULT_SETTINGS.weekdayLabels);
  });

  it("migrates existing label arrays to custom mode", () => {
    const settings = sanitizeSettings({
      locale: "ru",
      weekdayLabels: ["ВС", "ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ"],
    });

    expect(settings.weekdayLabelSource).toBe("custom");
    expect(settings.weekdayLabels).toEqual(["ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ", "ВС"]);
    expect(effectiveWeekdayLabels(settings)[0]).toBe("ПН");
  });
});
