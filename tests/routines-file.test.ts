import { describe, expect, it } from "vitest";

import { parseRoutinesMarkdown, routinesMarkdown } from "../src/routines-file";
import type { RoutineRule } from "../src/types";

const GROUPS = ["Рабочее", "Личное"];

const RULE: RoutineRule = {
  id: "vacuum",
  text: "Пропылесосить",
  group: "Личное",
  enabled: true,
  schedule: {
    version: 2,
    trigger: { type: "fixed", date: "2026-09-01" },
    window: {},
    dates: {
      type: "ordinal",
      set: { type: "field", field: "weekday", values: [6] },
      within: "month",
      ordinal: 3,
      direction: "from-start",
    },
    select: { type: "all", relation: "on-or-after" },
    lifecycle: { catchUp: false, overlap: "allow" },
  },
};

describe("routines Markdown", () => {
  it("adds a JSON block to a new note and reads it back", () => {
    const markdown = routinesMarkdown("", [RULE]);
    const parsed = parseRoutinesMarkdown(markdown, GROUPS);

    expect(markdown).toContain("# Routines");
    expect(parsed.errors).toEqual([]);
    expect(parsed.rules).toEqual([RULE]);
  });

  it("replaces only the existing JSON block and preserves surrounding prose", () => {
    const original = "# Правила\n\nДо блока.\n\n```json\n[]\n```\n\nПосле блока.\n";
    const updated = routinesMarkdown(original, [RULE]);

    expect(updated).toContain("До блока.");
    expect(updated).toContain("После блока.");
    expect(updated.match(/```json/g)).toHaveLength(1);
    expect(parseRoutinesMarkdown(updated, GROUPS).rules).toEqual([RULE]);
  });

  it("reports invalid JSON without discarding it", () => {
    const markdown = "```json\n[{ nope }]\n```";
    const parsed = parseRoutinesMarkdown(markdown, GROUPS);

    expect(parsed.rules).toEqual([]);
    expect(parsed.errors[0]).toContain("Could not parse JSON");
    expect(markdown).toContain("[{ nope }]");
  });

  it("reports duplicate ids", () => {
    const markdown = `\`\`\`json\n${JSON.stringify([RULE, RULE])}\n\`\`\``;
    const parsed = parseRoutinesMarkdown(markdown, GROUPS);

    expect(parsed.rules).toEqual([RULE]);
    expect(parsed.errors).toHaveLength(1);
    expect(parsed.errors[0]).toContain("duplicate id");
  });
});
