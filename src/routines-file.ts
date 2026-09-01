import { parseRoutineRule } from "./routine-schedule";
import type { RoutineRule } from "./types";

const ROUTINES_BLOCK = /```json\s*([\s\S]*?)```/i;

export interface ParsedRoutines {
  rules: RoutineRule[];
  errors: string[];
}

export const parseRoutinesMarkdown = (
  markdown: string,
  groups: readonly string[],
): ParsedRoutines => {
  const block = ROUTINES_BLOCK.exec(markdown);
  if (!block?.[1]) return { rules: [], errors: [] };

  let parsed: unknown;
  try {
    parsed = JSON.parse(block[1]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { rules: [], errors: [`JSON не читается: ${message}`] };
  }
  if (!Array.isArray(parsed)) {
    return { rules: [], errors: ["В JSON-блоке должен быть массив рутин."] };
  }

  const rules: RoutineRule[] = [];
  const errors: string[] = [];
  const ids = new Set<string>();
  parsed.forEach((value, index) => {
    const result = parseRoutineRule(value, groups);
    if (!result.rule) {
      errors.push(`Рутина ${index + 1}: ${result.error ?? "некорректная запись"}.`);
      return;
    }
    if (ids.has(result.rule.id)) {
      errors.push(`Рутина ${index + 1}: повторяется id «${result.rule.id}».`);
      return;
    }
    ids.add(result.rule.id);
    rules.push(result.rule);
  });
  return { rules, errors };
};

export const routinesMarkdown = (markdown: string, rules: readonly RoutineRule[]): string => {
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const json = JSON.stringify(rules, null, 2).replaceAll("\n", eol);
  const block = `\`\`\`json${eol}${json}${eol}\`\`\``;
  if (ROUTINES_BLOCK.test(markdown)) return markdown.replace(ROUTINES_BLOCK, block);

  const prefix = markdown.trimEnd();
  const intro = prefix || [
    "# Рутины",
    "",
    "Правила Daily Flow. Их удобнее менять командой «Управлять рутинами».",
  ].join(eol);
  return `${intro}${eol}${eol}${block}${eol}`;
};
