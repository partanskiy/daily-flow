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

export interface RoutineOffset {
  value: number;
  unit: RoutineIntervalUnit;
}

export type RoutineTrigger = {
  type: "fixed";
  date: string;
} | {
  type: "completion";
  /** "self" means the previous occurrence of this routine. */
  routine: string;
  /** Direct first due date when no matching completion exists yet. */
  initial?: string;
};

export type RoutineDateField =
  | "weekday"
  | "day-of-month"
  | "month-of-year"
  | "year"
  | "day-of-year"
  | "iso-week"
  | "iso-week-year"
  | "week-of-month"
  | "quarter";

export interface RoutineAllDates {
  type: "all";
}

export interface RoutineSpecificDates {
  type: "dates";
  dates: string[];
}

export interface RoutineFieldDates {
  type: "field";
  field: RoutineDateField;
  values: number[];
}

export interface RoutineCadenceDates {
  type: "cadence";
  unit: RoutineIntervalUnit;
  every: number;
  /** "trigger" makes the cadence relative to the event that activated the rule. */
  anchor: string;
}

export interface RoutineOrdinalDates {
  type: "ordinal";
  set: RoutineDateSet;
  within: "week" | "month" | "year";
  ordinal: number;
  direction: "from-start" | "from-end";
}

export interface RoutineCombinedDates {
  type: "all-of" | "any-of";
  sets: RoutineDateSet[];
}

export interface RoutineExceptDates {
  type: "except";
  base: RoutineDateSet;
  exclude: RoutineDateSet;
}

export type RoutineDateSet =
  | RoutineAllDates
  | RoutineSpecificDates
  | RoutineFieldDates
  | RoutineCadenceDates
  | RoutineOrdinalDates
  | RoutineCombinedDates
  | RoutineExceptDates;

export interface RoutineSchedule {
  version: 2;
  trigger: RoutineTrigger;
  window: {
    notBefore?: RoutineOffset;
    /** An absolute inclusive upper bound. */
    until?: string;
  };
  dates: RoutineDateSet;
  select: {
    type: "all" | "first";
    relation: "on-or-after";
  };
  lifecycle: {
    /** If true, a missed first selected date may materialize later. */
    catchUp: boolean;
    /** Whether another instance may be emitted while one remains open. */
    overlap: "allow" | "single-open";
  };
}

export interface RoutineRule {
  id: string;
  text: string;
  group: string;
  enabled: boolean;
  schedule: RoutineSchedule;
}
