const pad2 = (value: number): string => String(value).padStart(2, "0");

const isLeapYear = (year: number): boolean => (
  year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
);

const daysInMonth = (year: number, month: number): number => {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
};

/** An immutable local calendar date with no time or timezone component. */
export class CalendarDate {
  private constructor(
    private readonly year: number,
    private readonly month: number,
    private readonly day: number,
  ) {}

  static today(now: Date = new Date()): CalendarDate {
    return new CalendarDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
  }

  static parseIso(value: string): CalendarDate | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 1 || month < 1 || month > 12) return null;
    if (day < 1 || day > daysInMonth(year, month)) return null;
    return new CalendarDate(year, month, day);
  }

  formatIso(): string {
    return `${String(this.year).padStart(4, "0")}-${pad2(this.month)}-${pad2(this.day)}`;
  }

  formatFilename(): string {
    return `${String(this.year).padStart(4, "0")}.${pad2(this.month)}.${pad2(this.day)}`;
  }

  formatShort(): string {
    return `${pad2(this.day)}.${pad2(this.month)}`;
  }

  weekdayIndex(): number {
    return this.toUtcDate().getUTCDay();
  }

  weekdayLabel(): string {
    return new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      timeZone: "UTC",
    }).format(this.toUtcDate());
  }

  monthNumber(): number {
    return this.month;
  }

  yearNumber(): number {
    return this.year;
  }

  dayOfMonth(): number {
    return this.day;
  }

  daysInMonth(): number {
    return daysInMonth(this.year, this.month);
  }

  addDays(amount: number): CalendarDate {
    const value = this.toUtcDate();
    value.setUTCDate(value.getUTCDate() + amount);
    return CalendarDate.fromUtcDate(value);
  }

  addMonths(amount: number): CalendarDate {
    const monthIndex = this.year * 12 + (this.month - 1) + amount;
    const year = Math.floor(monthIndex / 12);
    const month = ((monthIndex % 12) + 12) % 12 + 1;
    return new CalendarDate(year, month, Math.min(this.day, daysInMonth(year, month)));
  }

  addYears(amount: number): CalendarDate {
    const year = this.year + amount;
    const day = Math.min(this.day, daysInMonth(year, this.month));
    return new CalendarDate(year, this.month, day);
  }

  startOfWeek(firstWeekday = 1): CalendarDate {
    const offset = (this.weekdayIndex() - firstWeekday + 7) % 7;
    return this.addDays(-offset);
  }

  startOfMonth(): CalendarDate {
    return new CalendarDate(this.year, this.month, 1);
  }

  startOfYear(): CalendarDate {
    return new CalendarDate(this.year, 1, 1);
  }

  dayOfYear(): number {
    return this.startOfYear().daysUntil(this) + 1;
  }

  isoWeekYear(): number {
    return this.addDays(4 - ((this.weekdayIndex() + 6) % 7 + 1)).year;
  }

  isoWeekNumber(): number {
    const weekday = (this.weekdayIndex() + 6) % 7 + 1;
    const thursday = this.addDays(4 - weekday);
    const firstThursday = new CalendarDate(thursday.year, 1, 4);
    return Math.floor(firstThursday.startOfWeek().daysUntil(thursday.startOfWeek()) / 7) + 1;
  }

  weekOfMonth(): number {
    return Math.floor(this.startOfMonth().startOfWeek().daysUntil(this) / 7) + 1;
  }

  quarterNumber(): number {
    return Math.floor((this.month - 1) / 3) + 1;
  }

  daysUntil(other: CalendarDate): number {
    const millisecondsPerDay = 24 * 60 * 60 * 1000;
    return Math.round((other.toUtcDate().getTime() - this.toUtcDate().getTime()) / millisecondsPerDay);
  }

  monthsUntil(other: CalendarDate): number {
    return (other.year - this.year) * 12 + other.month - this.month;
  }

  isSame(other: CalendarDate): boolean {
    return this.sortKey() === other.sortKey();
  }

  isBefore(other: CalendarDate): boolean {
    return this.sortKey() < other.sortKey();
  }

  isAfter(other: CalendarDate): boolean {
    return this.sortKey() > other.sortKey();
  }

  private sortKey(): number {
    return this.year * 10_000 + this.month * 100 + this.day;
  }

  private toUtcDate(): Date {
    const value = new Date(0);
    value.setUTCHours(0, 0, 0, 0);
    value.setUTCFullYear(this.year, this.month - 1, this.day);
    return value;
  }

  private static fromUtcDate(value: Date): CalendarDate {
    return new CalendarDate(
      value.getUTCFullYear(),
      value.getUTCMonth() + 1,
      value.getUTCDate(),
    );
  }
}
