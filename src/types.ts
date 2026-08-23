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

export interface RoutineSchedule {
  type: "weekdays" | "months" | "after-completion";
  from?: string;
  first?: string;
  days?: number[] | number;
  months?: number[];
  day?: number;
  years?: number;
}

export interface RoutineRule {
  id: string;
  text: string;
  group: string;
  schedule: RoutineSchedule;
}
