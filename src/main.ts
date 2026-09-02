import {
  Editor,
  MarkdownView,
  Modal,
  Notice,
  Plugin,
  TFile,
  normalizePath,
} from "obsidian";

import {
  activeBlock,
  displayTaskText,
  insertBlocks,
  markForwarded,
  parseCalloutTasks,
  removeRows,
  resolveSelections,
  routineIdFromText,
  routineOccurrenceIdFromText,
  taskIdentity,
} from "./markdown";
import { CalendarDate } from "./calendar-date";
import {
  datesForTrigger,
  routineScheduleMatchesDate,
  triggerBoundary,
} from "./routine-schedule";
import { dateSetMatches } from "./date-set";
import { parseRoutinesMarkdown, routinesMarkdown } from "./routines-file";
import { RoutineManagerModal } from "./routine-modal";
import { DEFAULT_SETTINGS, sanitizeSettings } from "./settings-model";
import type { DailyFlowSettings } from "./settings-model";
import { DailyFlowSettingTab } from "./settings";
import type { RoutineRule, TaskBlock, TaskRow } from "./types";

interface RoutineHistoryRow {
  date: CalendarDate;
  row: TaskRow;
  routineId: string | null;
  occurrenceId: string | null;
  completionDate: CalendarDate | null;
}

interface DueRoutineOccurrence {
  rule: RoutineRule;
  dueDate: CalendarDate;
  occurrenceId: string;
}

const errorMessage = (error: unknown): string => error instanceof Error
  ? error.message
  : String(error);

class TaskPickerModal extends Modal {
  constructor(
    app: DailyFlowPlugin["app"],
    private readonly title: string,
    private readonly rows: readonly TaskRow[],
    private readonly groups: readonly string[],
    private readonly actionText: string,
    private readonly selectedByDefault: boolean,
    private readonly onSubmit: (rows: TaskRow[]) => Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.contentEl.empty();
    this.contentEl.createEl("h2", { text: this.title });
    const choices: Array<{ input: HTMLInputElement; row: TaskRow }> = [];

    for (const group of this.groups) {
      const rows = this.rows.filter((row) => row.group === group);
      if (!rows.length) continue;
      this.contentEl.createEl("h3", { text: group });
      for (const row of rows) {
        const label = this.contentEl.createEl("label", { cls: "daily-flow-choice" });
        const input = label.createEl("input", { type: "checkbox" });
        input.checked = this.selectedByDefault;
        label.createSpan({ text: displayTaskText(row.text) });
        choices.push({ input, row });
      }
    }

    const actions = this.contentEl.createDiv({ cls: "daily-flow-actions" });
    const button = actions.createEl("button", { text: this.actionText, cls: "mod-cta" });
    button.addEventListener("click", () => {
      const selected = choices
        .filter(({ input }) => input.checked)
        .map(({ row }) => row);
      if (!selected.length) {
        new Notice("Ничего не выбрано");
        return;
      }
      this.close();
      void this.onSubmit(selected);
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export default class DailyFlowPlugin extends Plugin {
  settings: DailyFlowSettings = sanitizeSettings(DEFAULT_SETTINGS);

  async onload(): Promise<void> {
    await this.loadSettings();
    this.addSettingTab(new DailyFlowSettingTab(this.app, this));

    document.body.addClass("daily-flow-enabled");
    this.register(() => document.body.removeClass("daily-flow-enabled"));

    this.addDailyCommand(
      "take-from-backlog",
      "Взять задачи из бэклога",
      (view) => this.openBacklogPicker(view),
    );
    this.addDailyCommand(
      "move-task-tomorrow",
      "Перенести задачу под курсором на завтра",
      (view) => this.moveTaskUnderCursorToTomorrow(view),
    );
    this.addDailyCommand(
      "move-open-tomorrow",
      "Выбрать незавершённые задачи для переноса на завтра",
      (view) => this.openTomorrowPicker(view),
    );
    this.addDailyCommand(
      "move-task-backlog",
      "Убрать задачу под курсором в бэклог",
      (view) => this.moveTaskUnderCursorToBacklog(view),
    );
    this.addDailyCommand(
      "materialize-routines",
      "Добавить положенные рутины в эту ежедневку",
      (view) => this.materializeRoutines(view.file, true, this.editorFor(view)),
    );
    this.addCommand({
      id: "manage-routines",
      name: "Управлять рутинами",
      callback: () => this.openRoutineManager(),
    });

    this.addRibbonIcon("list-checks", "Взять задачи из бэклога", () => {
      const view = this.getDailyView();
      if (!view) {
        new Notice("Открой ежедневку");
        return;
      }
      void this.openBacklogPicker(view);
    });

    this.registerEvent(this.app.workspace.on("file-open", (file) => {
      const date = this.parseDailyDate(file);
      if (!date || date.formatIso() !== CalendarDate.today().formatIso()) return;
      window.setTimeout(() => {
        const view = this.getDailyView();
        const editor = view && view.file?.path === file?.path
          ? this.editorFor(view)
          : null;
        void this.materializeRoutines(file, false, editor);
      }, 300);
    }));

    this.app.workspace.onLayoutReady(() => {
      const view = this.getDailyView();
      if (!view) return;
      const date = this.parseDailyDate(view.file);
      if (date?.formatIso() === CalendarDate.today().formatIso()) {
        void this.materializeRoutines(view.file, false, this.editorFor(view));
      }
    });
  }

  async updateSettings(patch: Partial<DailyFlowSettings>): Promise<void> {
    this.settings = sanitizeSettings({ ...this.settings, ...patch });
    await this.saveData(this.settings);
  }

  async onExternalSettingsChange(): Promise<void> {
    await this.loadSettings();
  }

  openRoutineManager(): void {
    new RoutineManagerModal(this.app, this).open();
  }

  async loadRoutineRulesForEditor(): Promise<RoutineRule[]> {
    const path = normalizePath(this.settings.routinesPath);
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file) return [];
    if (!(file instanceof TFile)) throw new Error(`Путь занят не файлом: ${path}`);
    const parsed = parseRoutinesMarkdown(
      await this.app.vault.cachedRead(file),
      this.settings.groups,
    );
    if (parsed.errors.length) throw new Error(parsed.errors.join(" "));
    return parsed.rules;
  }

  async saveRoutineRulesFromEditor(rules: readonly RoutineRule[]): Promise<void> {
    const path = normalizePath(this.settings.routinesPath);
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing && !(existing instanceof TFile)) {
      throw new Error(`Путь занят не файлом: ${path}`);
    }
    if (existing instanceof TFile) {
      await this.app.vault.process(existing, (markdown) => routinesMarkdown(markdown, rules));
      return;
    }
    await this.ensureParentFolder(path);
    await this.app.vault.create(path, routinesMarkdown("", rules));
  }

  async openRoutinesNote(): Promise<void> {
    const path = normalizePath(this.settings.routinesPath);
    let file = this.app.vault.getAbstractFileByPath(path);
    if (!file) {
      await this.saveRoutineRulesFromEditor([]);
      file = this.app.vault.getAbstractFileByPath(path);
    }
    if (!(file instanceof TFile)) throw new Error(`Не удалось открыть ${path}`);
    await this.app.workspace.getLeaf(false).openFile(file);
  }

  private async loadSettings(): Promise<void> {
    this.settings = sanitizeSettings(await this.loadData() as Partial<DailyFlowSettings> | null);
  }

  private addDailyCommand(
    id: string,
    name: string,
    callback: (view: MarkdownView) => Promise<void>,
  ): void {
    this.addCommand({
      id,
      name,
      checkCallback: (checking) => {
        const view = this.getDailyView();
        if (!view) return false;
        if (!checking) void callback(view);
        return true;
      },
    });
  }

  private getDailyView(): MarkdownView | null {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    return view?.file && this.parseDailyDate(view.file) ? view : null;
  }

  private isSourceMode(view: MarkdownView): boolean {
    return view.getMode() === "source";
  }

  private editorFor(view: MarkdownView): Editor | null {
    return this.isSourceMode(view) ? view.editor : null;
  }

  private async readViewMarkdown(view: MarkdownView): Promise<string> {
    if (this.isSourceMode(view)) return view.editor.getValue();
    if (!(view.file instanceof TFile)) return "";
    return this.app.vault.cachedRead(view.file);
  }

  private async updateViewMarkdown(
    view: MarkdownView,
    transform: (markdown: string) => string,
  ): Promise<void> {
    if (this.isSourceMode(view)) {
      const cursor = view.editor.getCursor();
      const current = view.editor.getValue();
      const updated = transform(current);
      if (updated !== current) view.editor.setValue(updated);
      view.editor.setCursor(cursor);
      return;
    }
    if (view.file) await this.app.vault.process(view.file, transform);
  }

  private parseDailyDate(file: TFile | null): CalendarDate | null {
    const folder = normalizePath(this.settings.dailyFolder);
    if (!(file instanceof TFile) || !file.path.startsWith(`${folder}/`)) return null;
    const match = file.basename.match(/^(\d{4})\.(\d{2})\.(\d{2})(?:\s|$)/);
    if (!match) return null;
    return CalendarDate.parseIso(`${match[1]}-${match[2]}-${match[3]}`);
  }

  private dailyPath(date: CalendarDate): string {
    const weekday = this.settings.weekdayLabels[date.weekdayIndex()] ?? date.weekdayLabel();
    const filename = `${date.formatFilename()} ${weekday}.md`;
    return normalizePath(`${this.settings.dailyFolder}/${filename}`);
  }

  private defaultDaily(): string {
    return `${this.settings.groups.map((group) => (
      `> [!todo]+ ${group}\n> - [ ]`
    )).join("\n\n")}\n`;
  }

  private defaultBacklog(): string {
    return `# Бэклог\n\nЗдесь лежат только задачи без назначенного дня.\n\n${this.defaultDaily()}`;
  }

  private async ensureParentFolder(filePath: string): Promise<void> {
    const parts = normalizePath(filePath).split("/").slice(0, -1);
    let current = "";
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(current)) {
        await this.app.vault.createFolder(current);
      }
    }
  }

  private async ensureDailyFile(date: CalendarDate): Promise<TFile> {
    const path = this.dailyPath(date);
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) return existing;
    if (existing) throw new Error(`Путь занят не файлом: ${path}`);

    const templatePath = normalizePath(this.settings.dailyTemplatePath);
    const templateFile = this.app.vault.getAbstractFileByPath(templatePath);
    const template = templateFile instanceof TFile
      ? await this.app.vault.cachedRead(templateFile)
      : this.defaultDaily();
    await this.ensureParentFolder(path);
    const file = await this.app.vault.create(path, `${template.trimEnd()}\n`);
    await this.materializeRoutines(file, false, null, date);
    return file;
  }

  private async ensureBacklogFile(): Promise<TFile> {
    const path = normalizePath(this.settings.backlogPath);
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) return existing;
    if (existing) throw new Error(`Путь занят не файлом: ${path}`);
    await this.ensureParentFolder(path);
    return this.app.vault.create(path, this.defaultBacklog());
  }

  private rowAtCursor(editor: Editor): TaskRow | null {
    const line = editor.getCursor().line;
    return parseCalloutTasks(editor.getValue(), this.settings.groups).find(
      (row) => row.start <= line && line < row.end,
    ) ?? null;
  }

  private async moveTaskUnderCursorToTomorrow(view: MarkdownView): Promise<void> {
    if (!this.isSourceMode(view)) {
      new Notice("Сначала нажми карандаш и поставь курсор на задачу");
      return;
    }
    const row = this.rowAtCursor(view.editor);
    if (!row?.identity || row.status !== " ") {
      new Notice("Поставь курсор на незавершённую задачу");
      return;
    }
    await this.moveRowsToTomorrow(view, [row]);
  }

  private async openTomorrowPicker(view: MarkdownView): Promise<void> {
    const markdown = await this.readViewMarkdown(view);
    const rows = parseCalloutTasks(markdown, this.settings.groups)
      .filter((row) => row.status === " " && row.identity);
    if (!rows.length) {
      new Notice("Незавершённых задач нет");
      return;
    }
    new TaskPickerModal(
      this.app,
      "Что перенести на завтра?",
      rows,
      this.settings.groups,
      "Перенести",
      true,
      (selected) => this.moveRowsToTomorrow(view, selected),
    ).open();
  }

  private async moveRowsToTomorrow(
    view: MarkdownView,
    selections: readonly TaskRow[],
  ): Promise<void> {
    try {
      const source = await this.readViewMarkdown(view);
      const rows = resolveSelections(source, selections, this.settings.groups, true);
      if (!rows.length) {
        new Notice("Задачи уже изменились");
        return;
      }

      const sourceDate = this.parseDailyDate(view.file);
      if (!sourceDate) return;
      const targetDate = sourceDate.addDays(1);
      const targetFile = await this.ensureDailyFile(targetDate);
      const blocks: TaskBlock[] = rows.map((row) => ({
        group: row.group,
        text: row.text,
        blockLines: activeBlock(row),
      }));
      await this.app.vault.process(
        targetFile,
        (markdown) => insertBlocks(markdown, blocks, this.settings.groups),
      );

      await this.updateViewMarkdown(
        view,
        (current) => markForwarded(
          current,
          rows,
          targetFile.basename,
          this.settings.groups,
        ),
      );
      new Notice(`Перенесено на ${targetDate.formatShort()}: ${rows.length}`);
    } catch (error) {
      console.error("Daily Flow: move to tomorrow failed", error);
      new Notice(`Не удалось перенести: ${errorMessage(error)}`);
    }
  }

  private async moveTaskUnderCursorToBacklog(view: MarkdownView): Promise<void> {
    if (!this.isSourceMode(view)) {
      new Notice("Сначала нажми карандаш и поставь курсор на задачу");
      return;
    }
    const row = this.rowAtCursor(view.editor);
    if (!row?.identity || row.status !== " ") {
      new Notice("Поставь курсор на незавершённую задачу");
      return;
    }
    if (/%%routine:[^%]+%%/.test(row.text)) {
      new Notice("Рутину можно оставить в этом дне или перенести на завтра");
      return;
    }

    try {
      const backlog = await this.ensureBacklogFile();
      await this.app.vault.process(
        backlog,
        (markdown) => insertBlocks(markdown, [{
          group: row.group,
          text: row.text,
          blockLines: activeBlock(row),
        }], this.settings.groups),
      );

      const source = await this.readViewMarkdown(view);
      const current = resolveSelections(source, [row], this.settings.groups, true);
      await this.updateViewMarkdown(
        view,
        (markdown) => markForwarded(
          markdown,
          current,
          backlog.basename,
          this.settings.groups,
        ),
      );
      new Notice("Задача перенесена в бэклог");
    } catch (error) {
      console.error("Daily Flow: move to backlog failed", error);
      new Notice(`Не удалось перенести: ${errorMessage(error)}`);
    }
  }

  private async openBacklogPicker(view: MarkdownView): Promise<void> {
    try {
      const backlog = await this.ensureBacklogFile();
      const markdown = await this.app.vault.cachedRead(backlog);
      const rows = parseCalloutTasks(markdown, this.settings.groups)
        .filter((row) => row.status === " " && row.identity);
      if (!rows.length) {
        new Notice("Бэклог пуст");
        return;
      }

      new TaskPickerModal(
        this.app,
        "Что взять в этот день?",
        rows,
        this.settings.groups,
        "Взять в ежедневку",
        false,
        (selected) => this.takeFromBacklog(view, backlog, selected),
      ).open();
    } catch (error) {
      console.error("Daily Flow: open backlog failed", error);
      new Notice(`Не удалось открыть бэклог: ${errorMessage(error)}`);
    }
  }

  private async takeFromBacklog(
    view: MarkdownView,
    backlog: TFile,
    selections: readonly TaskRow[],
  ): Promise<void> {
    try {
      const blocks: TaskBlock[] = selections.map((row) => ({
        group: row.group,
        text: row.text,
        blockLines: activeBlock(row),
      }));
      await this.updateViewMarkdown(
        view,
        (markdown) => insertBlocks(markdown, blocks, this.settings.groups),
      );

      await this.app.vault.process(
        backlog,
        (markdown) => removeRows(markdown, selections, this.settings.groups),
      );
      new Notice(`Взято из бэклога: ${selections.length}`);
    } catch (error) {
      console.error("Daily Flow: take from backlog failed", error);
      new Notice(`Не удалось перенести: ${errorMessage(error)}`);
    }
  }

  private async readRoutineRules(): Promise<RoutineRule[]> {
    const path = normalizePath(this.settings.routinesPath);
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return [];
    const markdown = await this.app.vault.cachedRead(file);
    const parsed = parseRoutinesMarkdown(markdown, this.settings.groups);
    if (parsed.errors.length) {
      console.warn("Daily Flow: some routines could not be read", parsed.errors);
    }
    return parsed.rules;
  }

  private async routineHistory(
    rules: readonly RoutineRule[],
    targetDate: CalendarDate,
    currentFile: TFile,
    currentMarkdown: string,
  ): Promise<RoutineHistoryRow[]> {
    const files = this.app.vault.getMarkdownFiles()
      .filter((file) => {
        const date = this.parseDailyDate(file);
        return date ? !date.isAfter(targetDate) : false;
      });
    const contents = await Promise.all(files.map(async (file) => ({
      date: this.parseDailyDate(file),
      markdown: file.path === currentFile.path
        ? currentMarkdown
        : await this.app.vault.cachedRead(file),
    })));
    const result: RoutineHistoryRow[] = [];
    for (const { date, markdown } of contents) {
      if (!date) continue;
      for (const row of parseCalloutTasks(markdown, this.settings.groups)) {
        const routineId = routineIdFromText(row.text)
          ?? rules.find((rule) => taskIdentity(row.text) === taskIdentity(rule.text))?.id
          ?? null;
        if (!routineId) continue;
        let completionDate: CalendarDate | null = null;
        if (row.status.toLocaleLowerCase() === "x") {
          const explicit = row.text.match(/✅\s*(\d{4}-\d{2}-\d{2})/)?.[1];
          completionDate = explicit ? CalendarDate.parseIso(explicit) : date;
          if (completionDate?.isAfter(targetDate)) completionDate = null;
        }
        result.push({
          date,
          row,
          routineId,
          occurrenceId: routineOccurrenceIdFromText(row.text),
          completionDate,
        });
      }
    }
    return result;
  }

  private occurrenceId(ruleId: string, eventKey: string, dueDate?: CalendarDate): string {
    const source = `${ruleId}|${eventKey}|${dueDate?.formatIso() ?? "first"}`;
    let hash = 2166136261;
    for (let index = 0; index < source.length; index += 1) {
      hash ^= source.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return `${ruleId}.${(hash >>> 0).toString(36)}`;
  }

  private dueForFixedTrigger(
    rule: RoutineRule,
    targetDate: CalendarDate,
  ): DueRoutineOccurrence[] {
    const { schedule } = rule;
    if (schedule.trigger.type !== "fixed") return [];
    if (schedule.select.type === "all") {
      if (!routineScheduleMatchesDate(schedule, targetDate)) return [];
      return [{
        rule,
        dueDate: targetDate,
        occurrenceId: this.occurrenceId(rule.id, `fixed:${schedule.trigger.date}`, targetDate),
      }];
    }
    const triggerDate = CalendarDate.parseIso(schedule.trigger.date);
    if (!triggerDate) return [];
    const dueDate = datesForTrigger(schedule, triggerDate, 1)[0];
    if (!dueDate || targetDate.isBefore(dueDate)) return [];
    if (!targetDate.isSame(dueDate) && !schedule.lifecycle.catchUp) return [];
    return [{
      rule,
      dueDate,
      occurrenceId: this.occurrenceId(rule.id, `fixed:${schedule.trigger.date}`),
    }];
  }

  private dueForCompletionTrigger(
    rule: RoutineRule,
    targetDate: CalendarDate,
    history: readonly RoutineHistoryRow[],
  ): DueRoutineOccurrence[] {
    const { schedule } = rule;
    if (schedule.trigger.type !== "completion") return [];
    const sourceId = schedule.trigger.routine === "self"
      ? rule.id
      : schedule.trigger.routine;
    let events = history
      .filter((item) => item.routineId === sourceId && item.completionDate)
      .map((item) => ({
        date: item.completionDate as CalendarDate,
        key: item.occurrenceId
          ? `occurrence:${item.occurrenceId}`
          : `legacy:${sourceId}:${item.date.formatIso()}:${item.row.start}`,
        initial: false,
      }));
    if (schedule.lifecycle.overlap === "single-open" && events.length > 1) {
      events = events.sort((left, right) => left.date.formatIso().localeCompare(right.date.formatIso())).slice(-1);
    }
    if (!events.length && schedule.trigger.initial) {
      const initial = CalendarDate.parseIso(schedule.trigger.initial);
      if (initial) events.push({ date: initial, key: "initial", initial: true });
    }

    const result: DueRoutineOccurrence[] = [];
    for (const event of events) {
      if (event.date.isAfter(targetDate)) continue;
      if (schedule.select.type === "first") {
        const dueDate = datesForTrigger(schedule, event.date, 1, event.initial)[0];
        if (!dueDate || targetDate.isBefore(dueDate)) continue;
        if (!targetDate.isSame(dueDate) && !schedule.lifecycle.catchUp) continue;
        result.push({
          rule,
          dueDate,
          occurrenceId: this.occurrenceId(rule.id, event.key),
        });
        continue;
      }

      const boundary = triggerBoundary(schedule, event.date, event.initial);
      const until = schedule.window.until ? CalendarDate.parseIso(schedule.window.until) : null;
      if (
        targetDate.isBefore(boundary)
        || (until && targetDate.isAfter(until))
        || !dateSetMatches(schedule.dates, targetDate, event.date)
      ) continue;
      result.push({
        rule,
        dueDate: targetDate,
        occurrenceId: this.occurrenceId(rule.id, event.key, targetDate),
      });
    }
    return result;
  }

  private async materializeRoutines(
    file: TFile | null,
    notify: boolean,
    editor: Editor | null = null,
    explicitDate: CalendarDate | null = null,
  ): Promise<void> {
    try {
      const targetDate = explicitDate ?? this.parseDailyDate(file);
      if (!(file instanceof TFile) || !targetDate) return;
      const rules = await this.readRoutineRules();
      const markdown = editor
        ? editor.getValue()
        : await this.app.vault.cachedRead(file);
      const history = await this.routineHistory(rules, targetDate, file, markdown);
      const materialized = new Set(
        history.map((item) => item.occurrenceId).filter((item): item is string => item !== null),
      );
      const due: DueRoutineOccurrence[] = [];

      for (const rule of rules) {
        if (!rule.enabled) continue;
        const hasOpen = history.some((item) => item.routineId === rule.id && item.row.status === " ");
        if (rule.schedule.lifecycle.overlap === "single-open" && hasOpen) continue;
        const candidates = rule.schedule.trigger.type === "fixed"
          ? this.dueForFixedTrigger(rule, targetDate)
          : this.dueForCompletionTrigger(rule, targetDate, history);
        for (const candidate of candidates) {
          if (!materialized.has(candidate.occurrenceId)) {
            due.push(candidate);
            materialized.add(candidate.occurrenceId);
            if (rule.schedule.lifecycle.overlap === "single-open") break;
          }
        }
      }

      if (!due.length) {
        if (notify) new Notice("На этот день новых рутин нет");
        return;
      }
      const blocks: TaskBlock[] = due.map(({ rule, dueDate, occurrenceId }) => ({
        group: rule.group,
        text: `${rule.text} %%routine:${rule.id}%% %%routine-occurrence:${occurrenceId}%% %%routine-due:${dueDate.formatIso()}%%`,
        blockLines: [`> - [ ] ${rule.text} %%routine:${rule.id}%% %%routine-occurrence:${occurrenceId}%% %%routine-due:${dueDate.formatIso()}%%`],
      }));

      if (editor) {
        const cursor = editor.getCursor();
        editor.setValue(insertBlocks(editor.getValue(), blocks, this.settings.groups));
        editor.setCursor(cursor);
      } else {
        await this.app.vault.process(
          file,
          (current) => insertBlocks(current, blocks, this.settings.groups),
        );
      }
      if (notify) new Notice(`Добавлено рутин: ${due.length}`);
    } catch (error) {
      console.error("Daily Flow: routine materialization failed", error);
      if (notify) new Notice(`Не удалось добавить рутины: ${errorMessage(error)}`);
    }
  }
}
