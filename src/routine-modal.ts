import { App, Modal, Notice } from "obsidian";

import { CalendarDate } from "./calendar-date";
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

const WEEKDAY_CHOICES = [
  { value: 1, label: "Пн" }, { value: 2, label: "Вт" },
  { value: 3, label: "Ср" }, { value: 4, label: "Чт" },
  { value: 5, label: "Пт" }, { value: 6, label: "Сб" },
  { value: 0, label: "Вс" },
];

const MONTH_CHOICES = [
  "Янв", "Фев", "Мар", "Апр", "Май", "Июн",
  "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек",
].map((label, index) => ({ value: index + 1, label }));

const UNIT_CHOICES: Array<{ value: RoutineIntervalUnit; label: string }> = [
  { value: "day", label: "дней" },
  { value: "week", label: "недель" },
  { value: "month", label: "месяцев" },
  { value: "year", label: "лет" },
];

const FIELD_CHOICES: Array<{ value: RoutineDateField; label: string }> = [
  { value: "weekday", label: "День недели" },
  { value: "day-of-month", label: "Число месяца" },
  { value: "month-of-year", label: "Месяц года" },
  { value: "year", label: "Год" },
  { value: "day-of-year", label: "Номер дня в году" },
  { value: "iso-week", label: "Номер ISO-недели" },
  { value: "iso-week-year", label: "Год ISO-недели" },
  { value: "week-of-month", label: "Номер недели месяца" },
  { value: "quarter", label: "Квартал" },
];

const SET_CHOICES: Array<{ value: RoutineDateSet["type"]; label: string }> = [
  { value: "all", label: "Любая дата" },
  { value: "field", label: "Значение календарного поля" },
  { value: "dates", label: "Конкретные даты" },
  { value: "cadence", label: "Каждые N дней / недель / месяцев / лет" },
  { value: "ordinal", label: "N-й подходящий день внутри периода" },
  { value: "all-of", label: "Все условия одновременно (И)" },
  { value: "any-of", label: "Хотя бы одно условие (ИЛИ)" },
  { value: "except", label: "Условие с исключением" },
];

export interface RoutineManagerHost {
  settings: { groups: string[] };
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
  return { type: "except", base: { type: "all" }, exclude: { type: "field", field: "weekday", values: [0, 6] } };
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
    this.contentEl.createEl("h2", { text: "Рутины" });
    this.contentEl.createEl("p", { text: "Загружаю правила…", cls: "daily-flow-routine-muted" });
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
    this.contentEl.createEl("h2", { text: "Рутины" });
    this.contentEl.createDiv({
      text: `Редактор не открыл файл, чтобы случайно не потерять данные: ${message}`,
      cls: "daily-flow-routine-error",
    });
    const actions = this.contentEl.createDiv({ cls: "daily-flow-actions" });
    const open = actions.createEl("button", { text: "Открыть файл рутин", cls: "mod-cta" });
    open.addEventListener("click", () => this.openJson());
  }

  private renderList(): void {
    this.draft = null;
    this.editorError = "";
    this.contentEl.empty();
    const header = this.contentEl.createDiv({ cls: "daily-flow-routine-header" });
    const title = header.createDiv();
    title.createEl("h2", { text: "Рутины" });
    title.createDiv({
      text: "Каждое правило — цепочка: событие → задержка → подходящие даты → выбор экземпляров.",
      cls: "daily-flow-routine-muted",
    });
    const add = header.createEl("button", { text: "Добавить", cls: "mod-cta" });
    add.addEventListener("click", () => this.startEditing(null));

    if (!this.rules.length) {
      this.contentEl.createDiv({
        text: "Рутин пока нет. Добавь первую — файл будет создан автоматически.",
        cls: "daily-flow-routine-empty",
      });
    }
    const list = this.contentEl.createDiv({ cls: "daily-flow-routine-list" });
    this.rules.forEach((rule, index) => this.renderCard(list, rule, index));
    const footer = this.contentEl.createDiv({ cls: "daily-flow-routine-footer" });
    const advanced = footer.createEl("button", { text: "Открыть исходный JSON" });
    advanced.addEventListener("click", () => this.openJson());
  }

  private renderCard(parent: HTMLElement, rule: RoutineRule, index: number): void {
    const card = parent.createDiv({ cls: `daily-flow-routine-card${rule.enabled ? "" : " is-disabled"}` });
    const heading = card.createDiv({ cls: "daily-flow-routine-card-heading" });
    const toggleLabel = heading.createEl("label", { cls: "daily-flow-routine-toggle" });
    const toggle = toggleLabel.createEl("input", { type: "checkbox" });
    toggle.checked = rule.enabled;
    toggleLabel.createSpan({ text: rule.enabled ? "Включена" : "Выключена" });
    toggle.addEventListener("change", () => {
      const next = this.rules.map((item, itemIndex) => itemIndex === index
        ? { ...item, enabled: toggle.checked }
        : item);
      void this.persist(next, false);
    });
    card.createEl("h3", { text: rule.text });
    card.createDiv({ text: routineScheduleSummary(rule.schedule), cls: "daily-flow-routine-summary" });
    card.createDiv({ text: `Группа: ${rule.group}`, cls: "daily-flow-routine-muted" });
    const actions = card.createDiv({ cls: "daily-flow-routine-card-actions" });
    const edit = actions.createEl("button", { text: "Изменить" });
    edit.addEventListener("click", () => this.startEditing(index));
    const duplicate = actions.createEl("button", { text: "Дублировать" });
    duplicate.addEventListener("click", () => {
      const copy = cloneRule(rule);
      copy.id = createId();
      copy.text = `${copy.text} — копия`;
      this.editingIndex = null;
      this.draft = copy;
      this.editorError = "";
      this.renderEditor();
    });
    const remove = actions.createEl("button", { text: "Удалить", cls: "mod-warning" });
    if (this.pendingDeleteId === rule.id) remove.setText("Нажми ещё раз для удаления");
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
      new Notice(`Не удалось открыть файл рутин: ${message}`);
    });
  }

  private renderEditor(): void {
    const draft = this.draft;
    if (!draft) return;
    this.contentEl.empty();
    const top = this.contentEl.createDiv({ cls: "daily-flow-routine-editor-heading" });
    const back = top.createEl("button", { text: "← К списку" });
    back.addEventListener("click", () => this.renderList());
    top.createEl("h2", { text: this.editingIndex === null ? "Новая рутина" : "Изменить рутину" });

    const basics = this.section("Задача");
    const taskField = createField(basics, "Текст задачи");
    const task = taskField.createEl("input", { type: "text" });
    task.placeholder = "Например: пропылесосить";
    task.value = draft.text;
    task.addEventListener("input", () => { draft.text = task.value; });
    const groupField = createField(basics, "Группа ежедневки");
    const group = groupField.createEl("select");
    this.host.settings.groups.forEach((name) => addOption(group, name, name));
    group.value = draft.group;
    group.addEventListener("change", () => { draft.group = group.value; });
    const enabledLabel = basics.createEl("label", { cls: "daily-flow-routine-inline-check" });
    const enabled = enabledLabel.createEl("input", { type: "checkbox" });
    enabled.checked = draft.enabled;
    enabledLabel.createSpan({ text: "Рутина включена" });
    enabled.addEventListener("change", () => { draft.enabled = enabled.checked; });

    this.renderTrigger(this.section("1. Событие запуска"), draft.schedule);
    this.renderWindow(this.section("2. Временная граница"), draft.schedule);
    const dates = this.section("3. Какие даты подходят");
    dates.createDiv({
      text: "Условия можно вкладывать: например, «третья (суббота) месяца» или «(каждый второй месяц) И (третья суббота)».",
      cls: "daily-flow-routine-hint",
    });
    this.renderDateSet(dates, draft.schedule.dates, (set) => {
      draft.schedule.dates = set;
      this.renderEditor();
    });
    this.renderSelection(this.section("4. Выбор и жизненный цикл"), draft.schedule);
    this.renderPreview();

    if (this.editorError) this.contentEl.createDiv({ text: this.editorError, cls: "daily-flow-routine-error" });
    const actions = this.contentEl.createDiv({ cls: "daily-flow-actions" });
    const cancel = actions.createEl("button", { text: "Отмена" });
    cancel.addEventListener("click", () => this.renderList());
    const save = actions.createEl("button", { text: "Сохранить", cls: "mod-cta" });
    save.addEventListener("click", () => void this.saveDraft());
  }

  private section(title: string): HTMLElement {
    const section = this.contentEl.createDiv({ cls: "daily-flow-routine-section" });
    section.createEl("h3", { text: title });
    return section;
  }

  private renderTrigger(parent: HTMLElement, schedule: RoutineSchedule): void {
    const field = createField(parent, "Что запускает цепочку");
    const select = field.createEl("select");
    addOption(select, "fixed", "Фиксированная начальная дата");
    addOption(select, "self", "Выполнение предыдущего экземпляра этой рутины");
    addOption(select, "other", "Выполнение другой рутины");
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
      this.renderDateField(parent, "Начальная дата", schedule.trigger.date, (value) => {
        if (schedule.trigger.type === "fixed") schedule.trigger.date = value;
      }, "Это якорь цепочки и ритма; он не обязан сам быть подходящей датой.");
      return;
    }

    if (schedule.trigger.routine !== "self") {
      const currentSource = schedule.trigger.routine;
      const source = createField(parent, "Какая рутина служит источником");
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
      "Первый срок, пока события ещё не было",
      schedule.trigger.initial ?? "",
      (value) => {
        if (schedule.trigger.type !== "completion") return;
        if (value) schedule.trigger.initial = value;
        else delete schedule.trigger.initial;
      },
      "Необязательно. Это готовый первый срок; минимальная задержка к нему не прибавляется.",
    );
  }

  private renderWindow(parent: HTMLElement, schedule: RoutineSchedule): void {
    const offset = schedule.window.notBefore ?? { value: 0, unit: "day" as const };
    schedule.window.notBefore = offset;
    const field = createField(parent, "Не раньше чем после события");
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
    this.renderDateField(parent, "Абсолютная конечная дата", schedule.window.until ?? "", (value) => {
      if (value) schedule.window.until = value;
      else delete schedule.window.until;
    }, "Необязательно; после этой даты цепочка больше ничего не создаёт.");
  }

  private renderSelection(parent: HTMLElement, schedule: RoutineSchedule): void {
    const selection = createField(parent, "После границы взять");
    const select = selection.createEl("select");
    addOption(select, "first", "Только первую подходящую дату");
    addOption(select, "all", "Все подходящие даты");
    select.value = schedule.select.type;
    select.addEventListener("change", () => {
      schedule.select.type = select.value as "first" | "all";
      this.renderEditor();
    });
    if (schedule.select.type === "first") {
      const catchUpLabel = parent.createEl("label", { cls: "daily-flow-routine-inline-check" });
      const catchUp = catchUpLabel.createEl("input", { type: "checkbox" });
      catchUp.checked = schedule.lifecycle.catchUp;
      catchUpLabel.createSpan({ text: "Догонять пропущенный срок при следующем открытии ежедневки" });
      catchUp.addEventListener("change", () => { schedule.lifecycle.catchUp = catchUp.checked; });
    }
    const overlap = createField(parent, "Если экземпляр ещё не выполнен");
    const overlapSelect = overlap.createEl("select");
    addOption(overlapSelect, "single-open", "Не создавать следующий");
    addOption(overlapSelect, "allow", "Разрешать несколько открытых экземпляров");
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
    const typeField = createField(node, depth ? "Вложенное условие" : "Тип условия");
    const type = typeField.createEl("select");
    SET_CHOICES.forEach((item) => addOption(type, item.value, item.label));
    type.value = set.type;
    type.addEventListener("change", () => replace(defaultSet(type.value as RoutineDateSet["type"])));

    if (set.type === "dates") this.renderSpecificDates(node, set);
    else if (set.type === "field") this.renderFieldSet(node, set);
    else if (set.type === "cadence") this.renderCadence(node, set);
    else if (set.type === "ordinal") {
      const line = createField(node, "Позиция внутри периода").createDiv({ cls: "daily-flow-routine-inline" });
      const ordinal = line.createEl("input", { type: "number" });
      ordinal.min = "1";
      ordinal.max = "366";
      ordinal.value = String(set.ordinal);
      ordinal.addEventListener("input", () => { set.ordinal = Number(ordinal.value); this.refreshPreview(); });
      const direction = line.createEl("select");
      addOption(direction, "from-start", "по счёту от начала");
      addOption(direction, "from-end", "по счёту от конца");
      direction.value = set.direction;
      direction.addEventListener("change", () => {
        set.direction = direction.value as "from-start" | "from-end";
        this.refreshPreview();
      });
      const within = line.createEl("select");
      addOption(within, "week", "недели");
      addOption(within, "month", "месяца");
      addOption(within, "year", "года");
      within.value = set.within;
      within.addEventListener("change", () => {
        set.within = within.value as "week" | "month" | "year";
        this.refreshPreview();
      });
      const inner = createField(node, "Среди каких дат");
      this.renderDateSet(inner, set.set, (next) => { set.set = next; this.renderEditor(); }, depth + 1);
    } else if (set.type === "all-of" || set.type === "any-of") {
      const heading = set.type === "all-of" ? "Должны выполниться все условия" : "Достаточно любого условия";
      const list = createField(node, heading);
      set.sets.forEach((child, index) => {
        const row = list.createDiv({ cls: "daily-flow-routine-condition-row" });
        this.renderDateSet(row, child, (next) => { set.sets[index] = next; this.renderEditor(); }, depth + 1);
        const remove = row.createEl("button", { text: "Убрать условие" });
        remove.addEventListener("click", () => { set.sets.splice(index, 1); this.renderEditor(); });
      });
      const add = list.createEl("button", { text: "+ Добавить условие" });
      add.addEventListener("click", () => { set.sets.push({ type: "all" }); this.renderEditor(); });
    } else if (set.type === "except") {
      const base = createField(node, "Подходят");
      this.renderDateSet(base, set.base, (next) => { set.base = next; this.renderEditor(); }, depth + 1);
      const exclude = createField(node, "Но исключить");
      this.renderDateSet(exclude, set.exclude, (next) => { set.exclude = next; this.renderEditor(); }, depth + 1);
    }
  }

  private renderSpecificDates(parent: HTMLElement, set: Extract<RoutineDateSet, { type: "dates" }>): void {
    const field = createField(parent, "Даты");
    set.dates.forEach((date, index) => {
      const row = field.createDiv({ cls: "daily-flow-routine-date-row" });
      const input = row.createEl("input", { type: "date" });
      input.value = date;
      input.addEventListener("input", () => { set.dates[index] = input.value; this.refreshPreview(); });
      const remove = row.createEl("button", { text: "Убрать" });
      remove.addEventListener("click", () => { set.dates.splice(index, 1); this.renderEditor(); });
    });
    const add = field.createEl("button", { text: "+ Добавить дату" });
    add.addEventListener("click", () => { set.dates.push(today()); this.renderEditor(); });
  }

  private renderFieldSet(parent: HTMLElement, set: Extract<RoutineDateSet, { type: "field" }>): void {
    const field = createField(parent, "Календарное поле");
    const select = field.createEl("select");
    FIELD_CHOICES.forEach((item) => addOption(select, item.value, item.label));
    select.value = set.field;
    select.addEventListener("change", () => {
      set.field = select.value as RoutineDateField;
      set.values = set.field === "weekday" ? [6] : [1];
      this.renderEditor();
    });
    const values = createField(parent, "Допустимые значения");
    if (set.field === "weekday") {
      this.renderChoiceGrid(values, WEEKDAY_CHOICES, set.values, (value) => this.toggleValue(set.values, value));
    } else if (set.field === "month-of-year") {
      this.renderChoiceGrid(values, MONTH_CHOICES, set.values, (value) => this.toggleValue(set.values, value));
    } else if (set.field === "quarter") {
      this.renderChoiceGrid(values, [1, 2, 3, 4].map((value) => ({ value, label: String(value) })), set.values, (value) => this.toggleValue(set.values, value));
    } else {
      const input = values.createEl("input", { type: "text" });
      input.placeholder = "Например: 1, 15, 31";
      input.value = set.values.join(", ");
      input.addEventListener("input", () => { set.values = parseNumbers(input.value); this.refreshPreview(); });
    }
  }

  private renderCadence(parent: HTMLElement, set: Extract<RoutineDateSet, { type: "cadence" }>): void {
    const field = createField(parent, "Ритм", "Проверяется номер календарного дня, недели, месяца или года относительно якоря.");
    const line = field.createDiv({ cls: "daily-flow-routine-inline" });
    line.createSpan({ text: "Каждые" });
    const every = line.createEl("input", { type: "number" });
    every.min = "1";
    every.max = "1000";
    every.value = String(set.every);
    every.addEventListener("input", () => { set.every = Number(every.value); this.refreshPreview(); });
    const unit = line.createEl("select");
    UNIT_CHOICES.forEach((item) => addOption(unit, item.value, item.label));
    unit.value = set.unit;
    unit.addEventListener("change", () => { set.unit = unit.value as RoutineIntervalUnit; this.refreshPreview(); });
    const anchor = createField(parent, "Якорь ритма");
    const mode = anchor.createEl("select");
    addOption(mode, "trigger", "Дата события запуска");
    addOption(mode, "fixed", "Отдельная фиксированная дата");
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
        ? `Ближайшие даты: ${dates.map((date) => date.formatIso()).join(", ")}`
        : "Будущих дат с текущими условиями не найдено."];
    }
    const lines: string[] = [];
    if (schedule.trigger.initial) {
      const initial = CalendarDate.parseIso(schedule.trigger.initial);
      if (initial) {
        const dates = datesForTrigger(schedule, initial, 6, true);
        lines.push(dates.length ? `Первый срок: ${dates.map((date) => date.formatIso()).join(", ")}` : "Первый срок не найден.");
      }
    }
    const hypothetical = CalendarDate.today();
    const next = datesForTrigger(schedule, hypothetical, 6);
    lines.push(next.length
      ? `Если событие произойдёт сегодня: ${next.map((date) => date.formatIso()).join(", ")}`
      : "Если событие произойдёт сегодня, подходящая дата не найдена.");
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
    parent.createEl("h3", { text: "Как это будет работать" });
    parent.createDiv({ text: routineScheduleSummary(schedule) });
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
      this.editorError = `Не удалось сохранить: ${parsed.error ?? "проверь условия"}.`;
      this.renderEditor();
      return;
    }
    const duplicate = this.rules.some((rule, index) => index !== this.editingIndex && rule.id === parsed.rule?.id);
    if (duplicate) {
      this.editorError = "Не удалось сохранить: внутренний id уже используется.";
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
      if (announce) new Notice("Рутины сохранены");
      this.renderList();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      new Notice(`Не удалось сохранить рутины: ${message}`);
      if (this.draft) {
        this.editorError = `Не удалось записать файл: ${message}`;
        this.renderEditor();
      } else this.renderList();
    }
  }
}
