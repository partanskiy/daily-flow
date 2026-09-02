import type { TaskBlock, TaskRow } from "./types";

interface SplitMarkdown {
  eol: "\r\n" | "\n";
  lines: string[];
}

interface GroupBounds {
  header: number;
  end: number;
}

export const canonicalGroup = (
  groups: readonly string[],
  title: unknown,
): string | null => groups.find(
  (group) => group.toLocaleLowerCase() === String(title).trim().toLocaleLowerCase(),
) ?? null;

export const splitMarkdown = (markdown: string): SplitMarkdown => ({
  eol: markdown.includes("\r\n") ? "\r\n" : "\n",
  lines: markdown.split(/\r?\n/),
});

export const taskIdentity = (text: string | null | undefined): string => (text ?? "")
  .replace(/\s*%%routine:[^%]+%%/g, "")
  .replace(/\s*%%routine-occurrence:[^%]+%%/g, "")
  .replace(/\s*%%routine-due:\d{4}-\d{2}-\d{2}%%/g, "")
  .replace(/\s*✅\s*\d{4}-\d{2}-\d{2}\b/g, "")
  .replace(/\s*➡\s*\[\[[^\]]+\]\]\s*$/g, "")
  .replace(/\s+/g, " ")
  .trim()
  .toLocaleLowerCase();

export const displayTaskText = (text: string | null | undefined): string => (text ?? "")
  .replace(/\s*%%routine:[^%]+%%/g, "")
  .replace(/\s*%%routine-occurrence:[^%]+%%/g, "")
  .replace(/\s*%%routine-due:\d{4}-\d{2}-\d{2}%%/g, "")
  .replace(/\s+/g, " ")
  .trim();

export const routineIdFromText = (text: string | null | undefined): string | null => (
  (text ?? "").match(/%%routine:([A-Za-z0-9][A-Za-z0-9._-]*)%%/)?.[1] ?? null
);

export const routineOccurrenceIdFromText = (
  text: string | null | undefined,
): string | null => (
  (text ?? "").match(/%%routine-occurrence:([A-Za-z0-9][A-Za-z0-9._-]*)%%/)?.[1] ?? null
);

export const parseCalloutTasks = (
  markdown: string,
  groups: readonly string[],
): TaskRow[] => {
  const { lines } = splitMarkdown(markdown);
  const rows: TaskRow[] = [];
  let group: string | null = null;

  for (let lineNumber = 0; lineNumber < lines.length; lineNumber += 1) {
    const line = lines[lineNumber] ?? "";
    const callout = line.match(/^\s*>\s*\[!todo\][+-]?\s*(.*?)\s*$/i);
    if (callout) {
      group = canonicalGroup(groups, callout[1]);
      continue;
    }

    if (!/^\s*>/.test(line)) {
      group = null;
      continue;
    }

    if (!group) continue;
    const task = line.match(/^(\s*>\s?[-*+]\s+)\[([^\]])\]\s*(.*)$/);
    if (!task) continue;

    rows.push({
      group,
      start: lineNumber,
      end: lineNumber + 1,
      status: task[2] ?? "",
      text: task[3] ?? "",
      blockLines: [line],
      identity: taskIdentity(task[3]),
    });
  }

  for (const row of rows) {
    let end = row.start + 1;
    while (end < lines.length) {
      const line = lines[end] ?? "";
      if (/^\s*>\s*\[!todo\][+-]?/.test(line)) break;
      if (/^\s*>\s?[-*+]\s+\[[^\]]\]/.test(line)) break;
      if (!/^\s*>/.test(line)) break;
      end += 1;
    }
    row.end = end;
    row.blockLines = lines.slice(row.start, row.end);
  }

  return rows;
};

const selectionKey = (row: TaskRow): string => `${row.group}\u0000${row.identity}`;

export const resolveSelections = (
  markdown: string,
  selections: readonly TaskRow[],
  groups: readonly string[],
  onlyOpen = true,
): TaskRow[] => {
  const counts = new Map<string, number>();
  for (const row of selections) {
    const key = selectionKey(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return parseCalloutTasks(markdown, groups).filter((row) => {
    if (onlyOpen && row.status !== " ") return false;
    if (!row.identity) return false;
    const key = selectionKey(row);
    const left = counts.get(key) ?? 0;
    if (!left) return false;
    counts.set(key, left - 1);
    return true;
  });
};

const groupBounds = (
  lines: readonly string[],
  group: string,
  groups: readonly string[],
): GroupBounds | null => {
  const header = lines.findIndex((line) => {
    const match = line.match(/^\s*>\s*\[!todo\][+-]?\s*(.*?)\s*$/i);
    return match ? canonicalGroup(groups, match[1]) === group : false;
  });
  if (header < 0) return null;

  let end = header + 1;
  while (end < lines.length) {
    const line = lines[end] ?? "";
    if (/^\s*>\s*\[!todo\][+-]?/.test(line)) break;
    if (!/^\s*>/.test(line)) break;
    end += 1;
  }
  return { header, end };
};

export const activeBlock = (row: TaskRow): string[] => {
  const block = [...row.blockLines];
  const firstLine = block[0];
  if (firstLine !== undefined) {
    block[0] = firstLine
      .replace(/\[[^\]]\]/, "[ ]")
      .replace(/\s*➡\s*\[\[[^\]]+\]\]\s*$/, "");
  }
  return block;
};

export const insertBlocks = (
  markdown: string,
  blocks: readonly TaskBlock[],
  groups: readonly string[],
): string => {
  const { eol } = splitMarkdown(markdown);
  const lines = markdown.split(/\r?\n/);

  for (const group of groups) {
    const groupBlocks = blocks.filter((block) => block.group === group);
    if (!groupBlocks.length) continue;

    const insertionIdentity = (text: string): string => {
      const occurrence = routineOccurrenceIdFromText(text);
      return occurrence ? `routine-occurrence:${occurrence}` : taskIdentity(text);
    };
    const existing = new Set(
      parseCalloutTasks(lines.join(eol), groups)
        .filter((row) => row.group === group && row.status === " ")
        .map((row) => insertionIdentity(row.text)),
    );
    const accepted: TaskBlock[] = [];
    for (const block of groupBlocks) {
      const identity = insertionIdentity(block.text || block.blockLines[0] || "");
      if (!identity || existing.has(identity)) continue;
      existing.add(identity);
      accepted.push(block);
    }
    if (!accepted.length) continue;

    let bounds = groupBounds(lines, group, groups);
    if (!bounds) {
      while (lines.length && lines.at(-1) === "") lines.pop();
      if (lines.length) lines.push("");
      lines.push(`> [!todo]+ ${group}`);
      bounds = { header: lines.length - 1, end: lines.length };
    }

    const placeholderLines: number[] = [];
    for (let index = bounds.header + 1; index < bounds.end; index += 1) {
      if (/^\s*>\s?[-*+]\s+\[ \]\s*$/.test(lines[index] ?? "")) {
        placeholderLines.push(index);
      }
    }
    for (const index of placeholderLines.reverse()) lines.splice(index, 1);

    const updatedBounds = groupBounds(lines, group, groups);
    if (!updatedBounds) continue;
    const flattened = accepted.flatMap((block) => block.blockLines);
    lines.splice(updatedBounds.end, 0, ...flattened);
  }

  return lines.join(eol);
};

export const ensurePlaceholders = (
  markdown: string,
  groups: readonly string[],
): string => {
  const { eol } = splitMarkdown(markdown);
  const lines = markdown.split(/\r?\n/);

  for (const group of groups) {
    const bounds = groupBounds(lines, group, groups);
    if (!bounds) {
      while (lines.length && lines.at(-1) === "") lines.pop();
      if (lines.length) lines.push("");
      lines.push(`> [!todo]+ ${group}`, "> - [ ]");
      continue;
    }
    const hasTask = lines.slice(bounds.header + 1, bounds.end)
      .some((line) => /^\s*>\s?[-*+]\s+\[[^\]]\]/.test(line));
    if (!hasTask) lines.splice(bounds.end, 0, "> - [ ]");
  }

  return lines.join(eol);
};

export const removeRows = (
  markdown: string,
  selections: readonly TaskRow[],
  groups: readonly string[],
): string => {
  const { eol, lines } = splitMarkdown(markdown);
  const rows = resolveSelections(markdown, selections, groups, true)
    .sort((left, right) => right.start - left.start);
  for (const row of rows) lines.splice(row.start, row.end - row.start);
  return ensurePlaceholders(lines.join(eol), groups);
};

export const markForwarded = (
  markdown: string,
  selections: readonly TaskRow[],
  targetLink: string,
  groups: readonly string[],
): string => {
  const { eol, lines } = splitMarkdown(markdown);
  const rows = resolveSelections(markdown, selections, groups, true);
  for (const row of rows) {
    const current = lines[row.start];
    if (current === undefined) continue;
    const suffix = ` ➡ [[${targetLink}]]`;
    lines[row.start] = current.replace(/\[[^\]]\]/, "[>]");
    if (!lines[row.start]?.endsWith(suffix)) lines[row.start] += suffix;
  }
  return lines.join(eol);
};
