export interface TaskRow {
  group: string;
  start: number;
  end: number;
  status: string;
  text: string;
  blockLines: string[];
  identity: string;
}

export interface TaskBlock {
  group: string;
  text: string;
  blockLines: string[];
}

export type RoutineIntervalUnit = "day" | "week" | "month" | "year";

export interface RoutineOrdinalWeekday {
  /** 1–5 means the Nth occurrence, -1 means the last occurrence. */
  ordinal: number;
  /** Sunday is 0, Monday is 1, and Saturday is 6. */
  weekday: number;
}

export interface RoutineDatesSchedule {
  type: "dates";
  dates: string[];
}

export interface RoutineCalendarSchedule {
  type: "calendar";
  unit: RoutineIntervalUnit;
  every: number;
  from: string;
  until?: string;
  /** Used by weekly recurrences. */
  weekdays?: number[];
  /** Used by yearly recurrences. */
  months?: number[];
  /** 1–31 are literal dates, -1 is the last day of the month. */
  monthDays?: number[];
  /** Alternative monthly selectors, for example the third Saturday. */
  ordinalWeekdays?: RoutineOrdinalWeekday[];
}

export interface RoutineAfterCompletionSchedule {
  type: "after-completion";
  unit: RoutineIntervalUnit;
  every: number;
  /** Initial due date when the routine has never been completed. */
  first: string;
}

export type RoutineSchedule =
  | RoutineDatesSchedule
  | RoutineCalendarSchedule
  | RoutineAfterCompletionSchedule;

export interface RoutineRule {
  id: string;
  text: string;
  group: string;
  enabled: boolean;
  schedule: RoutineSchedule;
}
