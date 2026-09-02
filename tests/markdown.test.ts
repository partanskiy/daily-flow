import { describe, expect, it } from "vitest";

import {
  activeBlock,
  ensurePlaceholders,
  insertBlocks,
  markForwarded,
  parseCalloutTasks,
  removeRows,
  routineIdFromText,
  routineOccurrenceIdFromText,
  taskIdentity,
} from "../src/markdown";

const GROUPS = ["Рабочее", "Личное", "Покупки"];

const DAILY = `> [!todo]+ Рабочее
> - [ ] Подготовить отчёт
>   Дополнительный контекст

> [!todo]+ Личное
> - [ ]

> [!todo]+ Покупки
> - [x] Купить кофе ✅ 2026-08-22
`;

describe("task parsing", () => {
  it("parses callout tasks and their continuation lines", () => {
    const rows = parseCalloutTasks(DAILY, GROUPS);

    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      group: "Рабочее",
      status: " ",
      text: "Подготовить отчёт",
      blockLines: ["> - [ ] Подготовить отчёт", ">   Дополнительный контекст"],
    });
  });

  it("normalizes routine, completion, and forwarding metadata", () => {
    expect(taskIdentity(
      "Проверить почту %%routine:mail%% %%routine-occurrence:mail.abc%% %%routine-due:2026-08-20%% ✅ 2026-08-23 ➡ [[2026.08.24 ПН]]",
    )).toBe("проверить почту");
    expect(routineIdFromText("Task %%routine:mail%%")).toBe("mail");
    expect(routineOccurrenceIdFromText("Task %%routine-occurrence:mail.abc%%")).toBe("mail.abc");
  });
});

describe("task moves", () => {
  it("inserts a block once and removes a placeholder", () => {
    const row = parseCalloutTasks(DAILY, GROUPS)[0];
    expect(row).toBeDefined();
    const emptyTarget = ensurePlaceholders("", GROUPS);
    const block = {
      group: row!.group,
      text: row!.text,
      blockLines: activeBlock(row!),
    };

    const inserted = insertBlocks(emptyTarget, [block, block], GROUPS);

    expect(inserted.match(/Подготовить отчёт/g)).toHaveLength(1);
    expect(inserted).not.toContain("> [!todo]+ Рабочее\n> - [ ]\n");
  });

  it("allows distinct routine occurrences with the same visible text", () => {
    const target = ensurePlaceholders("", GROUPS);
    const first = "> - [ ] Полить цветы %%routine:flowers%% %%routine-occurrence:flowers.a%%";
    const second = "> - [ ] Полить цветы %%routine:flowers%% %%routine-occurrence:flowers.b%%";
    const inserted = insertBlocks(target, [
      { group: "Личное", text: first, blockLines: [first] },
      { group: "Личное", text: second, blockLines: [second] },
    ], GROUPS);

    expect(inserted.match(/Полить цветы/g)).toHaveLength(2);
  });

  it("marks the source row as forwarded", () => {
    const row = parseCalloutTasks(DAILY, GROUPS)[0];
    expect(row).toBeDefined();

    const updated = markForwarded(DAILY, [row!], "2026.08.24 ПН", GROUPS);

    expect(updated).toContain("> - [>] Подготовить отчёт ➡ [[2026.08.24 ПН]]");
  });

  it("removes selected rows and restores the empty placeholder", () => {
    const row = parseCalloutTasks(DAILY, GROUPS)[0];
    expect(row).toBeDefined();

    const updated = removeRows(DAILY, [row!], GROUPS);

    expect(updated).not.toContain("Подготовить отчёт");
    expect(updated).toContain("> [!todo]+ Рабочее\n> - [ ]");
  });

  it("supports user-defined group names", () => {
    const groups = ["Work", "Home"];
    const markdown = "> [!todo]+ Work\n> - [ ] Ship release\n";

    expect(parseCalloutTasks(markdown, groups)[0]).toMatchObject({
      group: "Work",
      text: "Ship release",
    });
  });
});
