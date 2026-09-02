import { App, Modal, Notice } from "obsidian";

import { CalendarDate } from "./calendar-date";
import { localeMonthLabels, localeWeekdayLabels } from "./locale";
import {
  datesForTrigger,
  nextRoutineDates,
  parseRoutineRule,
  routineScheduleSummary,
} from "./routine-schedule";
import type {
  RoutineDateField,
  RoutineDateSet,
  RoutineIntervalUnit,
  RoutineRule,
  RoutineSchedule,
} from "./types";

const UNIT_CHOICES: Array<{ value: RoutineIntervalUnit; label: string }> = [
  { value: "day", label: "days" },
  { value: "week", label: "weeks" },
  { value: "month", label: "months" },
  { value: "year", label: "years" },
];

const FIELD_CHOICES: Array<{ value: RoutineDateField; label: string }> = [
  { value: "weekday", label: "Weekday" },
  { value: "day-of-month", label: "Day of month" },
  { value: "month-of-year", label: "Month of year" },
  { value: "year", label: "Year" },
  { value: "day-of-year", label: "Day of year" },
  { value: "iso-week", label: "ISO week number" },
  { value: "iso-week-year", label: "ISO week-year" },
  { value: "week-of-month", label: "Week of month" },
  { value: "quarter", label: "Quarter" },
];

const SET_CHOICES: Array<{ value: RoutineDateSet["type"]; label: string }> = [
  { value: "all", label: "Any date" },
  { value: "field", label: "Calendar field value" },
  { value: "dates", label: "Specific dates" },
  { value: "cadence", label: "Every N days / weeks / months / years" },
  { value: "ordinal", label: "N-th matching date within a period" },
  { value: "all-of", label: "All conditions (AND)" },
  { value: "any-of", label: "Any condition (OR)" },
  { value: "except", label: "Condition with exclusions" },
];

export interface RoutineManagerHost {
  settings: { groups: string[]; locale: string };
  loadRoutineRulesForEditor(): Promise<RoutineRule[]>;
  saveRoutineRulesFromEditor(rules: readonly RoutineRule[]): Promise<void>;
  openRoutinesNote(): Promise<void>;
}

const cloneRule = (rule: RoutineRule): RoutineRule => (
  JSON.parse(JSON.stringify(rule)) as RoutineRule
);

const createId = (): string => (
  `routine-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
);

const today = (): string => CalendarDate.today().formatIso();

const defaultSchedule = (): RoutineSchedule => ({
  version: 2,
  trigger: { type: "fixed", date: today() },
  window: { notBefore: { value: 0, unit: "day" } },
  dates: {
    type: "field",
    field: "weekday",
    values: [CalendarDate.today().weekdayIndex()],
  },
  select: { type: "all", relation: "on-or-after" },
  lifecycle: { catchUp: false, overlap: "allow" },
});

const defaultRule = (group: string): RoutineRule => ({
  id: createId(),
  text: "",
  group,
  enabled: true,
  schedule: defaultSchedule(),
});

const defaultSet = (type: RoutineDateSet["type"]): RoutineDateSet => {
  if (type === "all") return { type: "all" };
  if (type === "dates") return { type: "dates", dates: [today()] };
  if (type === "field") return { type: "field", field: "weekday", values: [6] };
  if (type === "cadence") return { type: "cadence", unit: "month", every: 1, anchor: "trigger" };
  if (type === "ordinal") {
    return {
      type: "ordinal",
      set: { type: "field", field: "weekday", values: [6] },
      within: "month",
      ordinal: 3,
      direction: "from-start",
    };
  }
  if (type === "all-of" || type === "any-of") {
    return { type, sets: [{ type: "field", field: "weekday", values: [6] }] };
  }
  return { type: "except", base: { type: "all" }, exclude: { type: "field", field: "weekday", values: [6, 7] } };
};

const addOption = (select: HTMLSelectElement, value: string, label: string): void => {
  select.add(new Option(label, value));
};

const createField = (parent: HTMLElement, label: string, description?: string): HTMLElement => {
  const field = parent.createDiv({ cls: "daily-flow-routine-field" });
  field.createEl("label", { text: label, cls: "daily-flow-routine-label" });
  if (description) field.createDiv({ text: description, cls: "daily-flow-routine-hint" });
  return field;
};

const parseNumbers = (value: string): number[] => [...new Set(value
  .split(/[ ,;]+/)
  .map(Number)
  .filter((item) => Number.isInteger(item)))];

export class RoutineManagerModal extends Modal {
  private rules: RoutineRule[] = [];
  private draft: RoutineRule | null = null;
  private editingIndex: number | null = null;
  private editorError = "";
  private pendingDeleteId: string | null = null;

  constructor(app: App, private readonly host: RoutineManagerHost) {
    super(app);
  }

  private weekdayChoices(): Array<{ value: number; label: string }> {
    const labels = localeWeekdayLabels(this.host.settings.locale);
    return [1, 2, 3, 4, 5, 6, 7].map((value) => ({
      value,
      label: labels[value - 1] ?? String(value),
    }));
  }

  private monthChoices(): Array<{ value: number; label: string }> {
    return localeMonthLabels(this.host.settings.locale)
      .map((label, index) => ({ value: index + 1, label }));
  }

  onOpen(): void {
    this.modalEl.addClass("daily-flow-routines-modal");
    this.renderLoading();
    void this.load();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private renderLoading(): void {
    this.contentEl.empty();
    this.contentEl.createEl("h2", { text: "Routines" });
    this.contentEl.createEl("p", { text: "Loading rules…", cls: "daily-flow-routine-muted" });
  }

  private async load(): Promise<void> {
    try {
      this.rules = (await this.host.loadRoutineRulesForEditor()).map(cloneRule);
      this.renderList();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.renderLoadError(message);
    }
  }

  private renderLoadError(message: string): void {
    this.contentEl.empty();
    this.contentEl.createEl("h2", { text: "Routines" });
    this.contentEl.createDiv({
      text: `The editor did not open the file to avoid losing data: ${message}`,
      cls: "daily-flow-routine-error",
    });
    const actions = this.contentEl.createDiv({ cls: "daily-flow-actions" });
    const open = actions.createEl("button", { text: "Open routines note", cls: "mod-cta" });
    open.addEventListener("click", () => this.openJson());
  }

  private renderList(): void {
    this.draft = null;
    this.editorError = "";
    this.contentEl.empty();
    const header = this.contentEl.createDiv({ cls: "daily-flow-routine-header" });
    const title = header.createDiv();
    title.createEl("h2", { text: "Routines" });
    title.createDiv({
      text: "Each rule is a chain: event → delay → eligible dates → occurrence selection.",
      cls: "daily-flow-routine-muted",
    });
    const add = header.createEl("button", { text: "Add", cls: "mod-cta" });
    add.addEventListener("click", () => this.startEditing(null));

    if (!this.rules.length) {
      this.contentEl.createDiv({
        text: "There are no routines yet. Add one and the note will be created automatically.",
        cls: "daily-flow-routine-empty",
      });
    }
    const list = this.contentEl.createDiv({ cls: "daily-flow-routine-list" });
    this.rules.forEach((rule, index) => this.renderCard(list, rule, index));
    const footer = this.contentEl.createDiv({ cls: "daily-flow-routine-footer" });
    const advanced = footer.createEl("button", { text: "Open source JSON" });
    advanced.addEventListener("click", () => this.openJson());
  }

  private renderCard(parent: HTMLElement, rule: RoutineRule, index: number): void {
    const card = parent.createDiv({ cls: `daily-flow-routine-card${rule.enabled ? "" : " is-disabled"}` });
    const heading = card.createDiv({ cls: "daily-flow-routine-card-heading" });
    const toggleLabel = heading.createEl("label", { cls: "daily-flow-routine-toggle" });
    const toggle = toggleLabel.createEl("input", { type: "checkbox" });
    toggle.checked = rule.enabled;
    toggleLabel.createSpan({ text: rule.enabled ? "Enabled" : "Disabled" });
    toggle.addEventListener("change", () => {
      const next = this.rules.map((item, itemIndex) => itemIndex === index
        ? { ...item, enabled: toggle.checked }
        : item);
      void this.persist(next, false);
    });
    card.createEl("h3", { text: rule.text });
    card.createDiv({ text: routineScheduleSummary(rule.schedule, this.host.settings.locale), cls: "daily-flow-routine-summary" });
    card.createDiv({ text: `Group: ${rule.group}`, cls: "daily-flow-routine-muted" });
    const actions = card.createDiv({ cls: "daily-flow-routine-card-actions" });
    const edit = actions.createEl("button", { text: "Edit" });
    edit.addEventListener("click", () => this.startEditing(index));
    const duplicate = actions.createEl("button", { text: "Duplicate" });
    duplicate.addEventListener("click", () => {
      const copy = cloneRule(rule);
      copy.id = createId();
      copy.text = `${copy.text} — copy`;
      this.editingIndex = null;
      this.draft = copy;
      this.editorError = "";
      this.renderEditor();
    });
    const remove = actions.createEl("button", { text: "Delete", cls: "mod-warning" });
    if (this.pendingDeleteId === rule.id) remove.setText("Click again to delete");
    remove.addEventListener("click", () => {
      if (this.pendingDeleteId !== rule.id) {
        this.pendingDeleteId = rule.id;
        this.renderList();
        return;
      }
      this.pendingDeleteId = null;
      void this.persist(this.rules.filter((_, itemIndex) => itemIndex !== index), true);
    });
  }

  private startEditing(index: number | null): void {
    const group = this.host.settings.groups[0] ?? "";
    this.editingIndex = index;
    this.draft = index === null ? defaultRule(group) : cloneRule(this.rules[index] ?? defaultRule(group));
    this.editorError = "";
    this.pendingDeleteId = null;
    this.renderEditor();
  }

  private openJson(): void {
    void this.host.openRoutinesNote().then(() => this.close()).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      new Notice(`Could not open the routines note: ${message}`);
    });
  }

  private renderEditor(): void {
    const draft = this.draft;
    if (!draft) return;
    this.contentEl.empty();
    const top = this.contentEl.createDiv({ cls: "daily-flow-routine-editor-heading" });
    const back = top.createEl("button", { text: "← back to list" });
    back.addEventListener("click", () => this.renderList());
    top.createEl("h2", { text: this.editingIndex === null ? "New routine" : "Edit routine" });

    const basics = this.section("Task");
    const taskField = createField(basics, "Task text");
    const task = taskField.createEl("input", { type: "text" });
    task.placeholder = "For example: vacuum the floor";
    task.value = draft.text;
    task.addEventListener("input", () => { draft.text = task.value; });
    const groupField = createField(basics, "Daily-note group");
    const group = groupField.createEl("select");
    this.host.settings.groups.forEach((name) => addOption(group, name, name));
    group.value = draft.group;
    group.addEventListener("change", () => { draft.group = group.value; });
    const enabledLabel = basics.createEl("label", { cls: "daily-flow-routine-inline-check" });
    const enabled = enabledLabel.createEl("input", { type: "checkbox" });
    enabled.checked = draft.enabled;
    enabledLabel.createSpan({ text: "Routine enabled" });
    enabled.addEventListener("change", () => { draft.enabled = enabled.checked; });

    this.renderTrigger(this.section("1. Trigger event"), draft.schedule);
    this.renderWindow(this.section("2. Time boundary"), draft.schedule);
    const dates = this.section("3. Eligible dates");
    dates.createDiv({
      text: "Conditions can be nested, for example the third (Saturday) of a month, or (every second month) AND (third Saturday).",
      cls: "daily-flow-routine-hint",
    });
    this.renderDateSet(dates, draft.schedule.dates, (set) => {
      draft.schedule.dates = set;
      this.renderEditor();
    });
    this.renderSelection(this.section("4. Selection and lifecycle"), draft.schedule);
    this.renderPreview();

    if (this.editorError) this.contentEl.createDiv({ text: this.editorError, cls: "daily-flow-routine-error" });
    const actions = this.contentEl.createDiv({ cls: "daily-flow-actions" });
    const cancel = actions.createEl("button", { text: "Cancel" });
    cancel.addEventListener("click", () => this.renderList());
    const save = actions.createEl("button", { text: "Save", cls: "mod-cta" });
    save.addEventListener("click", () => void this.saveDraft());
  }

  private section(title: string): HTMLElement {
    const section = this.contentEl.createDiv({ cls: "daily-flow-routine-section" });
    section.createEl("h3", { text: title });
    return section;
  }

  private renderTrigger(parent: HTMLElement, schedule: RoutineSchedule): void {
    const field = createField(parent, "What starts the chain");
    const select = field.createEl("select");
    addOption(select, "fixed", "A fixed start date");
    addOption(select, "self", "Completion of the previous occurrence of this routine");
    addOption(select, "other", "Completion of another routine");
    select.value = schedule.trigger.type === "fixed"
      ? "fixed"
      : schedule.trigger.routine === "self" ? "self" : "other";
    select.addEventListener("change", () => {
      if (select.value === "fixed") schedule.trigger = { type: "fixed", date: today() };
      else if (select.value === "self") schedule.trigger = { type: "completion", routine: "self", initial: today() };
      else {
        const other = this.rules.find((rule) => rule.id !== this.draft?.id)?.id ?? "self";
        schedule.trigger = { type: "completion", routine: other, initial: today() };
      }
      this.renderEditor();
    });

    if (schedule.trigger.type === "fixed") {
      this.renderDateField(parent, "Start date", schedule.trigger.date, (value) => {
        if (schedule.trigger.type === "fixed") schedule.trigger.date = value;
      }, "This anchors the chain and cadence; it does not have to be an eligible date itself.");
      return;
    }

    if (schedule.trigger.routine !== "self") {
      const currentSource = schedule.trigger.routine;
      const source = createField(parent, "Source routine");
      const sourceSelect = source.createEl("select");
      this.rules.filter((rule) => rule.id !== this.draft?.id).forEach((rule) => (
        addOption(sourceSelect, rule.id, `${rule.text} (${rule.id})`)
      ));
      if (!Array.from(sourceSelect.options).some((option) => option.value === currentSource)) {
        addOption(sourceSelect, currentSource, currentSource);
      }
      sourceSelect.value = currentSource;
      sourceSelect.addEventListener("change", () => {
        if (schedule.trigger.type === "completion") schedule.trigger.routine = sourceSelect.value;
        this.refreshPreview();
      });
    }
    this.renderDateField(
      parent,
      "Initial due date before the first event",
      schedule.trigger.initial ?? "",
      (value) => {
        if (schedule.trigger.type !== "completion") return;
        if (value) schedule.trigger.initial = value;
        else delete schedule.trigger.initial;
      },
      "Optional. This is a ready initial due date; the minimum delay is not added to it.",
    );
  }

  private renderWindow(parent: HTMLElement, schedule: RoutineSchedule): void {
    const offset = schedule.window.notBefore ?? { value: 0, unit: "day" as const };
    schedule.window.notBefore = offset;
    const field = createField(parent, "No earlier than this long after the event");
    const line = field.createDiv({ cls: "daily-flow-routine-inline" });
    const amount = line.createEl("input", { type: "number" });
    amount.min = "0";
    amount.max = "1000";
    amount.step = "1";
    amount.value = String(offset.value);
    amount.addEventListener("input", () => {
      offset.value = Number(amount.value);
      this.refreshPreview();
    });
    const unit = line.createEl("select");
    UNIT_CHOICES.forEach((item) => addOption(unit, item.value, item.label));
    unit.value = offset.unit;
    unit.addEventListener("change", () => {
      offset.unit = unit.value as RoutineIntervalUnit;
      this.refreshPreview();
    });
    this.renderDateField(parent, "Absolute end date", schedule.window.until ?? "", (value) => {
      if (value) schedule.window.until = value;
      else delete schedule.window.until;
    }, "Optional. The chain produces nothing after this date.");
  }

  private renderSelection(parent: HTMLElement, schedule: RoutineSchedule): void {
    const selection = createField(parent, "After the boundary, select");
    const select = selection.createEl("select");
    addOption(select, "first", "Only the first eligible date");
    addOption(select, "all", "Every eligible date");
    select.value = schedule.select.type;
    select.addEventListener("change", () => {
      schedule.select.type = select.value as "first" | "all";
      this.renderEditor();
    });
    if (schedule.select.type === "first") {
      const catchUpLabel = parent.createEl("label", { cls: "daily-flow-routine-inline-check" });
      const catchUp = catchUpLabel.createEl("input", { type: "checkbox" });
      catchUp.checked = schedule.lifecycle.catchUp;
      catchUpLabel.createSpan({ text: "Catch up a missed due date when the next daily note opens" });
      catchUp.addEventListener("change", () => { schedule.lifecycle.catchUp = catchUp.checked; });
    }
    const overlap = createField(parent, "When an occurrence is still open");
    const overlapSelect = overlap.createEl("select");
    addOption(overlapSelect, "single-open", "Do not create another one");
    addOption(overlapSelect, "allow", "Allow multiple open occurrences");
    overlapSelect.value = schedule.lifecycle.overlap;
    overlapSelect.addEventListener("change", () => {
      schedule.lifecycle.overlap = overlapSelect.value as "allow" | "single-open";
    });
  }

  private renderDateSet(
    parent: HTMLElement,
    set: RoutineDateSet,
    replace: (set: RoutineDateSet) => void,
    depth = 0,
  ): void {
    const node = parent.createDiv({ cls: `daily-flow-routine-condition depth-${Math.min(depth, 3)}` });
    const typeField = createField(node, depth ? "Nested condition" : "Condition type");
    const type = typeField.createEl("select");
    SET_CHOICES.forEach((item) => addOption(type, item.value, item.label));
    type.value = set.type;
    type.addEventListener("change", () => replace(defaultSet(type.value as RoutineDateSet["type"])));

    if (set.type === "dates") this.renderSpecificDates(node, set);
    else if (set.type === "field") this.renderFieldSet(node, set);
    else if (set.type === "cadence") this.renderCadence(node, set);
    else if (set.type === "ordinal") {
      const line = createField(node, "Position within the period").createDiv({ cls: "daily-flow-routine-inline" });
      const ordinal = line.createEl("input", { type: "number" });
      ordinal.min = "1";
      ordinal.max = "366";
      ordinal.value = String(set.ordinal);
      ordinal.addEventListener("input", () => { set.ordinal = Number(ordinal.value); this.refreshPreview(); });
      const direction = line.createEl("select");
      addOption(direction, "from-start", "counting from the start");
      addOption(direction, "from-end", "counting from the end");
      direction.value = set.direction;
      direction.addEventListener("change", () => {
        set.direction = direction.value as "from-start" | "from-end";
        this.refreshPreview();
      });
      const within = line.createEl("select");
      addOption(within, "week", "week");
      addOption(within, "month", "month");
      addOption(within, "year", "year");
      within.value = set.within;
      within.addEventListener("change", () => {
        set.within = within.value as "week" | "month" | "year";
        this.refreshPreview();
      });
      const inner = createField(node, "Dates to count");
      this.renderDateSet(inner, set.set, (next) => { set.set = next; this.renderEditor(); }, depth + 1);
    } else if (set.type === "all-of" || set.type === "any-of") {
      const heading = set.type === "all-of" ? "All conditions must match" : "Any condition may match";
      const list = createField(node, heading);
      set.sets.forEach((child, index) => {
        const row = list.createDiv({ cls: "daily-flow-routine-condition-row" });
        this.renderDateSet(row, child, (next) => { set.sets[index] = next; this.renderEditor(); }, depth + 1);
        const remove = row.createEl("button", { text: "Remove condition" });
        remove.addEventListener("click", () => { set.sets.splice(index, 1); this.renderEditor(); });
      });
      const add = list.createEl("button", { text: "+ add condition" });
      add.addEventListener("click", () => { set.sets.push({ type: "all" }); this.renderEditor(); });
    } else if (set.type === "except") {
      const base = createField(node, "Include");
      this.renderDateSet(base, set.base, (next) => { set.base = next; this.renderEditor(); }, depth + 1);
      const exclude = createField(node, "Exclude");
      this.renderDateSet(exclude, set.exclude, (next) => { set.exclude = next; this.renderEditor(); }, depth + 1);
    }
  }

  private renderSpecificDates(parent: HTMLElement, set: Extract<RoutineDateSet, { type: "dates" }>): void {
    const field = createField(parent, "Dates");
    set.dates.forEach((date, index) => {
      const row = field.createDiv({ cls: "daily-flow-routine-date-row" });
      const input = row.createEl("input", { type: "date" });
      input.value = date;
      input.addEventListener("input", () => { set.dates[index] = input.value; this.refreshPreview(); });
      const remove = row.createEl("button", { text: "Remove" });
      remove.addEventListener("click", () => { set.dates.splice(index, 1); this.renderEditor(); });
    });
    const add = field.createEl("button", { text: "+ add date" });
    add.addEventListener("click", () => { set.dates.push(today()); this.renderEditor(); });
  }

  private renderFieldSet(parent: HTMLElement, set: Extract<RoutineDateSet, { type: "field" }>): void {
    const field = createField(parent, "Calendar field");
    const select = field.createEl("select");
    FIELD_CHOICES.forEach((item) => addOption(select, item.value, item.label));
    select.value = set.field;
    select.addEventListener("change", () => {
      set.field = select.value as RoutineDateField;
      set.values = set.field === "weekday" ? [6] : [1];
      this.renderEditor();
    });
    const values = createField(parent, "Allowed values");
    if (set.field === "weekday") {
      this.renderChoiceGrid(values, this.weekdayChoices(), set.values, (value) => this.toggleValue(set.values, value));
    } else if (set.field === "month-of-year") {
      this.renderChoiceGrid(values, this.monthChoices(), set.values, (value) => this.toggleValue(set.values, value));
    } else if (set.field === "quarter") {
      this.renderChoiceGrid(values, [1, 2, 3, 4].map((value) => ({ value, label: String(value) })), set.values, (value) => this.toggleValue(set.values, value));
    } else {
      const input = values.createEl("input", { type: "text" });
      input.placeholder = "For example: 1, 15, 31";
      input.value = set.values.join(", ");
      input.addEventListener("input", () => { set.values = parseNumbers(input.value); this.refreshPreview(); });
    }
  }

  private renderCadence(parent: HTMLElement, set: Extract<RoutineDateSet, { type: "cadence" }>): void {
    const field = createField(parent, "Cadence", "Matches a calendar day, week, month, or year index relative to the anchor.");
    const line = field.createDiv({ cls: "daily-flow-routine-inline" });
    line.createSpan({ text: "Every" });
    const every = line.createEl("input", { type: "number" });
    every.min = "1";
    every.max = "1000";
    every.value = String(set.every);
    every.addEventListener("input", () => { set.every = Number(every.value); this.refreshPreview(); });
    const unit = line.createEl("select");
    UNIT_CHOICES.forEach((item) => addOption(unit, item.value, item.label));
    unit.value = set.unit;
    unit.addEventListener("change", () => { set.unit = unit.value as RoutineIntervalUnit; this.refreshPreview(); });
    const anchor = createField(parent, "Cadence anchor");
    const mode = anchor.createEl("select");
    addOption(mode, "trigger", "Trigger event date");
    addOption(mode, "fixed", "A separate fixed date");
    mode.value = set.anchor === "trigger" ? "trigger" : "fixed";
    mode.addEventListener("change", () => { set.anchor = mode.value === "trigger" ? "trigger" : today(); this.renderEditor(); });
    if (set.anchor !== "trigger") {
      const input = anchor.createEl("input", { type: "date" });
      input.value = set.anchor;
      input.addEventListener("input", () => { set.anchor = input.value; this.refreshPreview(); });
    }
  }

  private toggleValue(values: number[], value: number): void {
    const index = values.indexOf(value);
    if (index >= 0) values.splice(index, 1);
    else values.push(value);
    values.sort((left, right) => left - right);
  }

  private renderChoiceGrid(
    parent: HTMLElement,
    choices: readonly { value: number; label: string }[],
    selected: readonly number[],
    onToggle: (value: number) => void,
  ): void {
    const grid = parent.createDiv({ cls: "daily-flow-routine-choice-grid" });
    choices.forEach((choice) => {
      const label = grid.createEl("label", { cls: "daily-flow-routine-choice-chip" });
      const input = label.createEl("input", { type: "checkbox" });
      input.checked = selected.includes(choice.value);
      label.createSpan({ text: choice.label });
      input.addEventListener("change", () => {
        onToggle(choice.value);
        label.toggleClass("is-selected", input.checked);
        this.refreshPreview();
      });
      label.toggleClass("is-selected", input.checked);
    });
  }

  private renderDateField(
    parent: HTMLElement,
    label: string,
    value: string,
    onInput: (value: string) => void,
    description?: string,
  ): void {
    const field = createField(parent, label, description);
    const input = field.createEl("input", { type: "date" });
    input.value = value;
    input.addEventListener("input", () => { onInput(input.value); this.refreshPreview(); });
  }

  private previewLines(schedule: RoutineSchedule): string[] {
    if (schedule.trigger.type === "fixed") {
      const dates = nextRoutineDates(schedule, CalendarDate.today(), 6);
      return [dates.length
        ? `Upcoming dates: ${dates.map((date) => date.formatIso()).join(", ")}`
        : "No future dates match the current conditions."];
    }
    const lines: string[] = [];
    if (schedule.trigger.initial) {
      const initial = CalendarDate.parseIso(schedule.trigger.initial);
      if (initial) {
        const dates = datesForTrigger(schedule, initial, 6, true);
        lines.push(dates.length ? `Initial due date: ${dates.map((date) => date.formatIso()).join(", ")}` : "No initial due date found.");
      }
    }
    const hypothetical = CalendarDate.today();
    const next = datesForTrigger(schedule, hypothetical, 6);
    lines.push(next.length
      ? `If the event happens today: ${next.map((date) => date.formatIso()).join(", ")}`
      : "If the event happens today, no eligible date is found.");
    return lines;
  }

  private renderPreview(): void {
    const draft = this.draft;
    if (!draft) return;
    const preview = this.contentEl.createDiv({ cls: "daily-flow-routine-preview" });
    preview.dataset.preview = "routine";
    this.fillPreview(preview, draft.schedule);
  }

  private fillPreview(parent: HTMLElement, schedule: RoutineSchedule): void {
    parent.createEl("h3", { text: "How this works" });
    parent.createDiv({ text: routineScheduleSummary(schedule, this.host.settings.locale) });
    this.previewLines(schedule).forEach((line) => parent.createDiv({ text: line, cls: "daily-flow-routine-muted" }));
  }

  private refreshPreview(): void {
    const preview = this.contentEl.querySelector<HTMLElement>("[data-preview='routine']");
    if (!preview || !this.draft) return;
    preview.empty();
    this.fillPreview(preview, this.draft.schedule);
  }

  private async saveDraft(): Promise<void> {
    const draft = this.draft;
    if (!draft) return;
    const parsed = parseRoutineRule(draft, this.host.settings.groups);
    if (!parsed.rule) {
      this.editorError = `Could not save: ${parsed.error ?? "check the conditions"}.`;
      this.renderEditor();
      return;
    }
    const duplicate = this.rules.some((rule, index) => index !== this.editingIndex && rule.id === parsed.rule?.id);
    if (duplicate) {
      this.editorError = "Could not save: the internal id is already in use.";
      this.renderEditor();
      return;
    }
    const next = [...this.rules];
    if (this.editingIndex === null) next.push(parsed.rule);
    else next[this.editingIndex] = parsed.rule;
    await this.persist(next, true);
  }

  private async persist(next: RoutineRule[], announce: boolean): Promise<void> {
    try {
      await this.host.saveRoutineRulesFromEditor(next);
      this.rules = next.map(cloneRule);
      this.pendingDeleteId = null;
      if (announce) new Notice("Routines saved");
      this.renderList();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      new Notice(`Could not save routines: ${message}`);
      if (this.draft) {
        this.editorError = `Could not write the file: ${message}`;
        this.renderEditor();
      } else this.renderList();
    }
  }
}
