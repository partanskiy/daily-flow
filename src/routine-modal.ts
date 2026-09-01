import { App, Modal, Notice } from "obsidian";

import { CalendarDate } from "./calendar-date";
import {
  nextRoutineDates,
  parseRoutineRule,
  routineScheduleSummary,
} from "./routine-schedule";
import type {
  RoutineCalendarSchedule,
  RoutineIntervalUnit,
  RoutineOrdinalWeekday,
  RoutineRule,
  RoutineSchedule,
} from "./types";

const WEEKDAY_CHOICES = [
  { value: 1, label: "Пн" },
  { value: 2, label: "Вт" },
  { value: 3, label: "Ср" },
  { value: 4, label: "Чт" },
  { value: 5, label: "Пт" },
  { value: 6, label: "Сб" },
  { value: 0, label: "Вс" },
];

const MONTH_CHOICES = [
  "Янв", "Фев", "Мар", "Апр", "Май", "Июн",
  "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек",
];

const ORDINAL_CHOICES = [
  { value: 1, label: "Первый" },
  { value: 2, label: "Второй" },
  { value: 3, label: "Третий" },
  { value: 4, label: "Четвёртый" },
  { value: 5, label: "Пятый" },
  { value: -1, label: "Последний" },
];

const UNIT_CHOICES: Array<{ value: RoutineIntervalUnit; label: string }> = [
  { value: "day", label: "дней" },
  { value: "week", label: "недель" },
  { value: "month", label: "месяцев" },
  { value: "year", label: "лет" },
];

export interface RoutineManagerHost {
  settings: { groups: string[] };
  loadRoutineRulesForEditor(): Promise<RoutineRule[]>;
  saveRoutineRulesFromEditor(rules: readonly RoutineRule[]): Promise<void>;
  openRoutinesNote(): Promise<void>;
}

const cloneSchedule = (schedule: RoutineSchedule): RoutineSchedule => {
  if (schedule.type === "dates") return { ...schedule, dates: [...schedule.dates] };
  if (schedule.type === "after-completion") return { ...schedule };
  return {
    ...schedule,
    ...(schedule.weekdays ? { weekdays: [...schedule.weekdays] } : {}),
    ...(schedule.months ? { months: [...schedule.months] } : {}),
    ...(schedule.monthDays ? { monthDays: [...schedule.monthDays] } : {}),
    ...(schedule.ordinalWeekdays
      ? { ordinalWeekdays: schedule.ordinalWeekdays.map((item) => ({ ...item })) }
      : {}),
  };
};

const cloneRule = (rule: RoutineRule): RoutineRule => ({
  ...rule,
  schedule: cloneSchedule(rule.schedule),
});

const createId = (): string => (
  `routine-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
);

const today = (): string => CalendarDate.today().formatIso();

const defaultCalendar = (unit: RoutineIntervalUnit): RoutineCalendarSchedule => {
  const date = CalendarDate.today();
  const base = {
    type: "calendar" as const,
    unit,
    every: 1,
    from: date.formatIso(),
  };
  if (unit === "week") return { ...base, weekdays: [date.weekdayIndex()] };
  if (unit === "month") return { ...base, monthDays: [date.dayOfMonth()] };
  if (unit === "year") {
    return {
      ...base,
      months: [date.monthNumber()],
      monthDays: [date.dayOfMonth()],
    };
  }
  return base;
};

const defaultRule = (group: string): RoutineRule => ({
  id: createId(),
  text: "",
  group,
  enabled: true,
  schedule: defaultCalendar("week"),
});

const addOption = (
  select: HTMLSelectElement,
  value: string,
  label: string,
): void => {
  select.add(new Option(label, value));
};

const createField = (
  parent: HTMLElement,
  label: string,
  description?: string,
): HTMLElement => {
  const field = parent.createDiv({ cls: "daily-flow-routine-field" });
  field.createEl("label", { text: label, cls: "daily-flow-routine-label" });
  if (description) field.createDiv({ text: description, cls: "daily-flow-routine-hint" });
  return field;
};

const selectedValues = (
  selectors: readonly RoutineOrdinalWeekday[],
  ordinal: number,
): number[] => selectors
  .filter((selector) => selector.ordinal === ordinal)
  .map((selector) => selector.weekday);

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
      text: "Календарные правила идут по сетке дат; интервальные отсчитываются от выполнения.",
      cls: "daily-flow-routine-muted",
    });
    const add = header.createEl("button", { text: "Добавить", cls: "mod-cta" });
    add.addEventListener("click", () => this.startEditing(null));

    if (!this.rules.length) {
      this.contentEl.createDiv({
        text: "Рутин пока нет. Добавь первую — файл Рутины.md будет создан автоматически.",
        cls: "daily-flow-routine-empty",
      });
    }

    const list = this.contentEl.createDiv({ cls: "daily-flow-routine-list" });
    this.rules.forEach((rule, index) => this.renderCard(list, rule, index));

    const footer = this.contentEl.createDiv({ cls: "daily-flow-routine-footer" });
    const advanced = footer.createEl("button", { text: "Открыть JSON (для сложных случаев)" });
    advanced.addEventListener("click", () => this.openJson());
  }

  private renderCard(parent: HTMLElement, rule: RoutineRule, index: number): void {
    const card = parent.createDiv({
      cls: `daily-flow-routine-card${rule.enabled ? "" : " is-disabled"}`,
    });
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
      this.pendingDeleteId = null;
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
    void this.host.openRoutinesNote()
      .then(() => this.close())
      .catch((error: unknown) => {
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

    const basics = this.contentEl.createDiv({ cls: "daily-flow-routine-section" });
    const taskField = createField(basics, "Задача");
    const task = taskField.createEl("input", { type: "text" });
    task.placeholder = "Например: пропылесосить";
    task.value = draft.text;
    task.addEventListener("input", () => {
      draft.text = task.value;
    });

    const groupField = createField(basics, "Группа ежедневки");
    const group = groupField.createEl("select");
    this.host.settings.groups.forEach((name) => addOption(group, name, name));
    group.value = draft.group;
    group.addEventListener("change", () => {
      draft.group = group.value;
    });

    const enabledField = basics.createEl("label", { cls: "daily-flow-routine-inline-check" });
    const enabled = enabledField.createEl("input", { type: "checkbox" });
    enabled.checked = draft.enabled;
    enabledField.createSpan({ text: "Рутина включена" });
    enabled.addEventListener("change", () => {
      draft.enabled = enabled.checked;
    });

    const scheduleSection = this.contentEl.createDiv({ cls: "daily-flow-routine-section" });
    scheduleSection.createEl("h3", { text: "Расписание" });
    const basisField = createField(
      scheduleSection,
      "От чего считать",
      "Календарь не сдвигается из-за выполнения. Второй режим начинает новый интервал после галочки.",
    );
    const basis = basisField.createEl("select");
    addOption(basis, "calendar", "По календарю");
    addOption(basis, "completion", "После последнего выполнения");
    basis.value = draft.schedule.type === "after-completion" ? "completion" : "calendar";
    basis.addEventListener("change", () => {
      draft.schedule = basis.value === "completion"
        ? { type: "after-completion", unit: "month", every: 1, first: today() }
        : defaultCalendar("week");
      this.renderEditor();
    });

    if (draft.schedule.type === "after-completion") {
      this.renderAfterCompletion(scheduleSection, draft.schedule);
    } else {
      this.renderCalendar(scheduleSection, draft.schedule);
    }

    this.renderPreview();
    if (this.editorError) {
      this.contentEl.createDiv({ text: this.editorError, cls: "daily-flow-routine-error" });
    }
    const actions = this.contentEl.createDiv({ cls: "daily-flow-actions" });
    const cancel = actions.createEl("button", { text: "Отмена" });
    cancel.addEventListener("click", () => this.renderList());
    const save = actions.createEl("button", { text: "Сохранить", cls: "mod-cta" });
    save.addEventListener("click", () => void this.saveDraft());
  }

  private renderCalendar(parent: HTMLElement, schedule: Exclude<RoutineSchedule, { type: "after-completion" }>): void {
    const patternField = createField(parent, "Повторение");
    const pattern = patternField.createEl("select");
    addOption(pattern, "dates", "В конкретные даты");
    addOption(pattern, "day", "Каждые N дней");
    addOption(pattern, "week", "Каждые N недель");
    addOption(pattern, "month", "Каждые N месяцев");
    addOption(pattern, "year", "Каждые N лет");
    pattern.value = schedule.type === "dates" ? "dates" : schedule.unit;
    pattern.addEventListener("change", () => {
      if (!this.draft) return;
      this.draft.schedule = pattern.value === "dates"
        ? { type: "dates", dates: [today()] }
        : defaultCalendar(pattern.value as RoutineIntervalUnit);
      this.renderEditor();
    });

    if (schedule.type === "dates") {
      this.renderSpecificDates(parent, schedule.dates);
      return;
    }

    const intervalField = createField(parent, "Интервал");
    const intervalLine = intervalField.createDiv({ cls: "daily-flow-routine-inline" });
    intervalLine.createSpan({ text: "Каждые" });
    const every = intervalLine.createEl("input", { type: "number" });
    every.min = "1";
    every.max = "1000";
    every.step = "1";
    every.value = String(schedule.every);
    every.addEventListener("input", () => {
      schedule.every = Number(every.value);
      this.refreshPreview();
    });
    intervalLine.createSpan({ text: UNIT_CHOICES.find((item) => item.value === schedule.unit)?.label ?? "" });

    const range = parent.createDiv({ cls: "daily-flow-routine-range" });
    this.renderDateField(range, "Начинать с", schedule.from, (value) => {
      schedule.from = value;
    });
    this.renderDateField(range, "Закончить после (необязательно)", schedule.until ?? "", (value) => {
      if (value) schedule.until = value;
      else delete schedule.until;
    });

    if (schedule.unit === "week") this.renderWeekdays(parent, schedule);
    if (schedule.unit === "month" || schedule.unit === "year") {
      if (schedule.unit === "year") this.renderMonths(parent, schedule);
      this.renderMonthlySelectors(parent, schedule);
    }
  }

  private renderSpecificDates(parent: HTMLElement, dates: readonly string[]): void {
    const field = createField(
      parent,
      "Даты",
      "Каждая дата создаёт один экземпляр. После выполнения она не повторяется.",
    );
    dates.forEach((date, index) => {
      const row = field.createDiv({ cls: "daily-flow-routine-date-row" });
      const input = row.createEl("input", { type: "date" });
      input.value = date;
      input.addEventListener("input", () => {
        if (this.draft?.schedule.type === "dates") {
          this.draft.schedule.dates[index] = input.value;
          this.refreshPreview();
        }
      });
      const remove = row.createEl("button", { text: "Убрать" });
      remove.addEventListener("click", () => {
        if (this.draft?.schedule.type !== "dates") return;
        this.draft.schedule.dates.splice(index, 1);
        this.renderEditor();
      });
    });
    const add = field.createEl("button", { text: "+ Добавить дату" });
    add.addEventListener("click", () => {
      if (this.draft?.schedule.type !== "dates") return;
      this.draft.schedule.dates.push(today());
      this.renderEditor();
    });
  }

  private renderAfterCompletion(
    parent: HTMLElement,
    schedule: Extract<RoutineSchedule, { type: "after-completion" }>,
  ): void {
    const intervalField = createField(
      parent,
      "Новый экземпляр",
      "Пока предыдущая задача не выполнена, Daily Flow не создаёт ещё одну.",
    );
    const line = intervalField.createDiv({ cls: "daily-flow-routine-inline" });
    line.createSpan({ text: "Через" });
    const every = line.createEl("input", { type: "number" });
    every.min = "1";
    every.max = "1000";
    every.step = "1";
    every.value = String(schedule.every);
    every.addEventListener("input", () => {
      schedule.every = Number(every.value);
      this.refreshPreview();
    });
    const unit = line.createEl("select");
    UNIT_CHOICES.forEach((item) => addOption(unit, item.value, item.label));
    unit.value = schedule.unit;
    unit.addEventListener("change", () => {
      schedule.unit = unit.value as RoutineIntervalUnit;
      this.renderEditor();
    });
    line.createSpan({ text: "после выполнения" });

    this.renderDateField(
      parent,
      "Первый раз",
      schedule.first,
      (value) => {
        schedule.first = value;
      },
      "Если выполнений ещё не было, рутина впервые станет положена в эту дату.",
    );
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
    input.addEventListener("input", () => {
      onInput(input.value);
      this.refreshPreview();
    });
  }

  private renderWeekdays(parent: HTMLElement, schedule: RoutineCalendarSchedule): void {
    const field = createField(parent, "В какие дни недели");
    this.renderChoiceGrid(field, WEEKDAY_CHOICES, schedule.weekdays ?? [], (value) => {
      const selected = new Set(schedule.weekdays ?? []);
      if (selected.has(value)) selected.delete(value);
      else selected.add(value);
      schedule.weekdays = [...selected];
    });
  }

  private renderMonths(parent: HTMLElement, schedule: RoutineCalendarSchedule): void {
    const field = createField(parent, "В какие месяцы");
    const choices = MONTH_CHOICES.map((label, index) => ({ value: index + 1, label }));
    this.renderChoiceGrid(field, choices, schedule.months ?? [], (value) => {
      const selected = new Set(schedule.months ?? []);
      if (selected.has(value)) selected.delete(value);
      else selected.add(value);
      schedule.months = [...selected].sort((left, right) => left - right);
    });
  }

  private renderMonthlySelectors(parent: HTMLElement, schedule: RoutineCalendarSchedule): void {
    const days = createField(
      parent,
      "По числам месяца",
      "Можно выбрать несколько чисел. «Последний» всегда означает реальный последний день месяца.",
    );
    const dayChoices = Array.from({ length: 31 }, (_, index) => ({
      value: index + 1,
      label: String(index + 1),
    }));
    dayChoices.push({ value: -1, label: "Последний" });
    this.renderChoiceGrid(days, dayChoices, schedule.monthDays ?? [], (value) => {
      const selected = new Set(schedule.monthDays ?? []);
      if (selected.has(value)) selected.delete(value);
      else selected.add(value);
      schedule.monthDays = [...selected].sort((left, right) => left - right);
    }, "is-compact");

    const ordinalField = createField(
      parent,
      "По дню недели внутри месяца",
      "Например: «Третий» + «Сб» — третья суббота месяца. Условия складываются с выбранными числами.",
    );
    const selectors = schedule.ordinalWeekdays ?? [];
    const ordinals = [...new Set(selectors.map((selector) => selector.ordinal))];
    ordinals.forEach((ordinal) => this.renderOrdinalRow(ordinalField, schedule, ordinal));
    const add = ordinalField.createEl("button", { text: "+ Добавить условие" });
    add.addEventListener("click", () => {
      const used = new Set((schedule.ordinalWeekdays ?? []).map((item) => item.ordinal));
      const ordinal = ORDINAL_CHOICES.find((item) => !used.has(item.value))?.value ?? 1;
      schedule.ordinalWeekdays = [
        ...(schedule.ordinalWeekdays ?? []),
        { ordinal, weekday: CalendarDate.today().weekdayIndex() },
      ];
      this.renderEditor();
    });
  }

  private renderOrdinalRow(
    parent: HTMLElement,
    schedule: RoutineCalendarSchedule,
    ordinal: number,
  ): void {
    const row = parent.createDiv({ cls: "daily-flow-routine-ordinal" });
    const select = row.createEl("select");
    ORDINAL_CHOICES.forEach((item) => addOption(select, String(item.value), item.label));
    select.value = String(ordinal);
    select.addEventListener("change", () => {
      const nextOrdinal = Number(select.value);
      schedule.ordinalWeekdays = (schedule.ordinalWeekdays ?? []).map((selector) => (
        selector.ordinal === ordinal ? { ...selector, ordinal: nextOrdinal } : selector
      )).filter((selector, index, all) => all.findIndex((candidate) => (
        candidate.ordinal === selector.ordinal && candidate.weekday === selector.weekday
      )) === index);
      this.renderEditor();
    });

    const choices = row.createDiv({ cls: "daily-flow-routine-ordinal-days" });
    this.renderChoiceGrid(choices, WEEKDAY_CHOICES, selectedValues(schedule.ordinalWeekdays ?? [], ordinal), (weekday) => {
      const existing = schedule.ordinalWeekdays ?? [];
      const hasValue = existing.some((item) => item.ordinal === ordinal && item.weekday === weekday);
      schedule.ordinalWeekdays = hasValue
        ? existing.filter((item) => item.ordinal !== ordinal || item.weekday !== weekday)
        : [...existing, { ordinal, weekday }];
    });
    const remove = row.createEl("button", { text: "Убрать" });
    remove.addEventListener("click", () => {
      schedule.ordinalWeekdays = (schedule.ordinalWeekdays ?? [])
        .filter((selector) => selector.ordinal !== ordinal);
      this.renderEditor();
    });
  }

  private renderChoiceGrid(
    parent: HTMLElement,
    choices: readonly { value: number; label: string }[],
    selected: readonly number[],
    onToggle: (value: number) => void,
    extraClass = "",
  ): void {
    const grid = parent.createDiv({ cls: `daily-flow-routine-choice-grid ${extraClass}` });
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

  private renderPreview(): void {
    const draft = this.draft;
    if (!draft) return;
    const preview = this.contentEl.createDiv({ cls: "daily-flow-routine-preview" });
    preview.dataset.preview = "routine";
    preview.createEl("h3", { text: "Как это будет работать" });
    preview.createDiv({ text: routineScheduleSummary(draft.schedule) });
    if (draft.schedule.type === "after-completion") {
      preview.createDiv({
        text: `Без истории выполнения первый экземпляр: ${draft.schedule.first}. Затем отсчёт начинается заново от даты галочки.`,
        cls: "daily-flow-routine-muted",
      });
      return;
    }
    const dates = nextRoutineDates(draft.schedule, CalendarDate.today(), 6);
    preview.createDiv({
      text: dates.length
        ? `Ближайшие даты: ${dates.map((date) => date.formatIso()).join(", ")}`
        : "Будущих дат с текущими условиями не найдено.",
      cls: "daily-flow-routine-muted",
    });
  }

  private refreshPreview(): void {
    const replacement = this.contentEl.querySelector<HTMLElement>("[data-preview='routine']");
    if (!replacement) return;
    replacement.empty();
    const draft = this.draft;
    if (!draft) return;
    replacement.createEl("h3", { text: "Как это будет работать" });
    replacement.createDiv({ text: routineScheduleSummary(draft.schedule) });
    if (draft.schedule.type !== "after-completion") {
      const dates = nextRoutineDates(draft.schedule, CalendarDate.today(), 6);
      replacement.createDiv({
        text: dates.length
          ? `Ближайшие даты: ${dates.map((date) => date.formatIso()).join(", ")}`
          : "Будущих дат с текущими условиями не найдено.",
        cls: "daily-flow-routine-muted",
      });
    }
  }

  private async saveDraft(): Promise<void> {
    const draft = this.draft;
    if (!draft) return;
    const parsed = parseRoutineRule(draft, this.host.settings.groups);
    if (!parsed.rule) {
      this.editorError = `Не удалось сохранить: ${parsed.error ?? "проверь расписание"}.`;
      this.renderEditor();
      return;
    }
    const duplicate = this.rules.some((rule, index) => (
      index !== this.editingIndex && rule.id === parsed.rule?.id
    ));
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
      } else {
        this.renderList();
      }
    }
  }
}
