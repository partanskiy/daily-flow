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
    return { rules: [], errors: [`Could not parse JSON: ${message}`] };
  }
  if (!Array.isArray(parsed)) {
    return { rules: [], errors: ["The JSON block must contain an array of routines."] };
  }

  const rules: RoutineRule[] = [];
  const errors: string[] = [];
  const ids = new Set<string>();
  parsed.forEach((value, index) => {
    const result = parseRoutineRule(value, groups);
    if (!result.rule) {
      errors.push(`Routine ${index + 1}: ${result.error ?? "invalid entry"}.`);
      return;
    }
    if (ids.has(result.rule.id)) {
      errors.push(`Routine ${index + 1}: duplicate id "${result.rule.id}".`);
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
    "# Routines",
    "",
    "Daily Flow rules. The Manage routines command is the easiest way to edit them.",
  ].join(eol);
  return `${intro}${eol}${eol}${block}${eol}`;
};
