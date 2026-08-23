import {
  Editor,
  MarkdownView,
  Modal,
  Notice,
  Plugin,
  TFile,
  moment,
  normalizePath,
} from "obsidian";
import type { Moment } from "moment";

import {
  activeBlock,
  canonicalGroup,
  displayTaskText,
  insertBlocks,
  markForwarded,
  parseCalloutTasks,
  removeRows,
  resolveSelections,
  taskIdentity,
} from "./markdown";
import { DEFAULT_SETTINGS, sanitizeSettings } from "./settings-model";
import type { DailyFlowSettings } from "./settings-model";
import { DailyFlowSettingTab } from "./settings";
import type { RoutineRule, RoutineSchedule, TaskBlock, TaskRow } from "./types";

const errorMessage = (error: unknown): string => error instanceof Error
  ? error.message
  : String(error);

const isRecord = (value: unknown): value is Record<string, unknown> => (
  typeof value === "object" && value !== null
);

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
      if (!date || date.format("YYYY-MM-DD") !== moment().format("YYYY-MM-DD")) return;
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
      if (date?.format("YYYY-MM-DD") === moment().format("YYYY-MM-DD")) {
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

  private parseDailyDate(file: TFile | null): Moment | null {
    const folder = normalizePath(this.settings.dailyFolder);
    if (!(file instanceof TFile) || !file.path.startsWith(`${folder}/`)) return null;
    const match = file.basename.match(/^(\d{4})\.(\d{2})\.(\d{2})(?:\s|$)/);
    if (!match) return null;
    const value = moment(`${match[1]}-${match[2]}-${match[3]}`, "YYYY-MM-DD", true);
    return value.isValid() ? value.startOf("day") : null;
  }

  private dailyPath(date: Moment): string {
    const weekday = this.settings.weekdayLabels[date.day()] ?? date.format("ddd");
    const filename = `${date.format("YYYY.MM.DD")} ${weekday}.md`;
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

  private async ensureDailyFile(date: Moment): Promise<TFile> {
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
      const targetDate = sourceDate.clone().add(1, "day");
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
      new Notice(`Перенесено на ${targetDate.format("DD.MM")}: ${rows.length}`);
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

  private parseRoutineRule(value: unknown): RoutineRule | null {
    if (!isRecord(value) || !isRecord(value.schedule)) return null;
    const id = typeof value.id === "string" ? value.id.trim() : "";
    const text = typeof value.text === "string" ? value.text.trim() : "";
    const group = canonicalGroup(this.settings.groups, value.group);
    const type = value.schedule.type;
    if (!id || !text || !group) return null;
    if (type !== "weekdays" && type !== "months" && type !== "after-completion") {
      return null;
    }
    const schedule = value.schedule as unknown as RoutineSchedule;
    if (type === "after-completion" && typeof schedule.first !== "string") return null;
    return { id, text, group, schedule };
  }

  private async readRoutineRules(): Promise<RoutineRule[]> {
    const path = normalizePath(this.settings.routinesPath);
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return [];
    const markdown = await this.app.vault.cachedRead(file);
    const block = markdown.match(/```json\s*([\s\S]*?)```/i);
    if (!block?.[1]) return [];
    const parsed: unknown = JSON.parse(block[1]);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((rule) => this.parseRoutineRule(rule))
      .filter((rule): rule is RoutineRule => rule !== null);
  }

  private routineMatches(row: TaskRow, rule: RoutineRule): boolean {
    return row.text.includes(`%%routine:${rule.id}%%`)
      || taskIdentity(row.text) === taskIdentity(rule.text);
  }

  private async afterCompletionDue(rule: RoutineRule, targetDate: Moment): Promise<boolean> {
    const files = this.app.vault.getMarkdownFiles()
      .filter((file) => {
        const date = this.parseDailyDate(file);
        return date ? !date.isAfter(targetDate, "day") : false;
      });
    const contents = await Promise.all(files.map(async (file) => ({
      date: this.parseDailyDate(file),
      markdown: await this.app.vault.cachedRead(file),
    })));

    let latestCompletion: Moment | null = null;
    const openDates: Moment[] = [];
    for (const { date, markdown } of contents) {
      if (!date) continue;
      for (const row of parseCalloutTasks(markdown, this.settings.groups)) {
        if (!this.routineMatches(row, rule)) continue;
        if (row.status.toLocaleLowerCase() === "x") {
          const explicit = row.text.match(/✅\s*(\d{4}-\d{2}-\d{2})/)?.[1];
          const completion = explicit
            ? moment(explicit, "YYYY-MM-DD", true).startOf("day")
            : date;
          if (completion.isValid() && (
            !latestCompletion || completion.isAfter(latestCompletion)
          )) {
            latestCompletion = completion;
          }
        } else if (row.status === " ") {
          openDates.push(date);
        }
      }
    }

    const first = rule.schedule.first;
    let due = latestCompletion
      ? latestCompletion.clone()
      : moment(first, "YYYY-MM-DD", true).startOf("day");
    if (!due.isValid()) return false;
    if (latestCompletion) {
      if (typeof rule.schedule.days === "number") due = due.add(rule.schedule.days, "days");
      if (typeof rule.schedule.years === "number") due = due.add(rule.schedule.years, "years");
    }
    if (targetDate.isBefore(due, "day")) return false;

    return !openDates.some((date) => (
      !date.isBefore(due, "day") && !date.isAfter(targetDate, "day")
    ));
  }

  private async routineDue(rule: RoutineRule, targetDate: Moment): Promise<boolean> {
    const { schedule } = rule;
    if (schedule.from) {
      const from = moment(schedule.from, "YYYY-MM-DD", true).startOf("day");
      if (from.isValid() && targetDate.isBefore(from, "day")) return false;
    }
    if (schedule.type === "weekdays") {
      return Array.isArray(schedule.days) && schedule.days.includes(targetDate.day());
    }
    if (schedule.type === "months") {
      return Array.isArray(schedule.months)
        && schedule.months.includes(targetDate.month() + 1)
        && targetDate.date() === schedule.day;
    }
    return this.afterCompletionDue(rule, targetDate);
  }

  private async materializeRoutines(
    file: TFile | null,
    notify: boolean,
    editor: Editor | null = null,
    explicitDate: Moment | null = null,
  ): Promise<void> {
    try {
      const targetDate = explicitDate ?? this.parseDailyDate(file);
      if (!(file instanceof TFile) || !targetDate) return;
      const rules = await this.readRoutineRules();
      const markdown = editor
        ? editor.getValue()
        : await this.app.vault.cachedRead(file);
      const currentRows = parseCalloutTasks(markdown, this.settings.groups);
      const due: RoutineRule[] = [];

      for (const rule of rules) {
        const alreadyPresent = currentRows.some((row) => this.routineMatches(row, rule));
        if (!alreadyPresent && await this.routineDue(rule, targetDate)) due.push(rule);
      }

      if (!due.length) {
        if (notify) new Notice("На этот день новых рутин нет");
        return;
      }
      const blocks: TaskBlock[] = due.map((rule) => ({
        group: rule.group,
        text: `${rule.text} %%routine:${rule.id}%%`,
        blockLines: [`> - [ ] ${rule.text} %%routine:${rule.id}%%`],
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
