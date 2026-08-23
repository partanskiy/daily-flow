import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, sanitizeSettings } from "../src/settings-model";

describe("settings", () => {
  it("preserves the original vault layout as defaults", () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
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
});
