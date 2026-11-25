/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * EPIC-GEOSURVEY original code. Working-day calendar arithmetic (day granularity).
 * Concepts (work week + holiday exceptions, lag in working vs. elapsed time) follow the
 * workflow of Open Planner Studio (LGPL-3.0); no OPS source code is used.
 *
 * Dates are ISO 'YYYY-MM-DD' handled in UTC. A task of duration D ≥ 1 occupies D working
 * days: finish = addWorkdays(start, D - 1) (inclusive finish day).
 */

import type { WorkCalendar } from '../../types/index.ts';

const DAY = 86400000;
export const toTime = (iso: string) => Date.parse(iso + 'T00:00:00Z');
export const fromTime = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addCalendarDays = (iso: string, n: number) => fromTime(toTime(iso) + n * DAY);
export const calendarDaysBetween = (a: string, b: string) => Math.round((toTime(b) - toTime(a)) / DAY);

/** 7-day calendar: used when a project has no calendar (identical to the previous calendar-day behaviour). */
export const SEVEN_DAY_CALENDAR: WorkCalendar = { id: '__7d__', name: '7/7', workingWeekdays: [0, 1, 2, 3, 4, 5, 6], holidays: [] };

/** Editable presets – the user chooses; nothing is applied silently. */
export const CALENDAR_PRESETS: Record<string, Omit<WorkCalendar, 'id'>> = {
  sun_thu: { name: 'Sun–Thu (5 days)', workingWeekdays: [0, 1, 2, 3, 4], holidays: [] },
  mon_fri: { name: 'Mon–Fri (5 days)', workingWeekdays: [1, 2, 3, 4, 5], holidays: [] },
  sat_thu: { name: 'Sat–Thu (6 days)', workingWeekdays: [6, 0, 1, 2, 3, 4], holidays: [] },
  all_days: { name: '7 days', workingWeekdays: [0, 1, 2, 3, 4, 5, 6], holidays: [] },
};

export class WorkCalendarEngine {
  readonly cal: WorkCalendar;
  private holidays: Set<string>;
  private exceptions: Set<string>;
  private week: Set<number>;

  constructor(cal: WorkCalendar) {
    this.cal = cal;
    this.holidays = new Set(cal.holidays.map((h) => h.date));
    this.exceptions = new Set(cal.workingExceptions || []);
    this.week = new Set(cal.workingWeekdays);
    if (this.week.size === 0 && this.exceptions.size === 0) throw new Error(`Calendar "${cal.name}" has no working day`);
  }

  isWorkday(iso: string): boolean {
    if (this.exceptions.has(iso)) return true;
    if (this.holidays.has(iso)) return false;
    return this.week.has(new Date(toTime(iso)).getUTCDay());
  }

  /** First working day ≥ iso. */
  nextWorkday(iso: string): string {
    let d = iso;
    for (let i = 0; i < 3660 && !this.isWorkday(d); i++) d = addCalendarDays(d, 1);
    return d;
  }

  /** Last working day ≤ iso. */
  prevWorkday(iso: string): string {
    let d = iso;
    for (let i = 0; i < 3660 && !this.isWorkday(d); i++) d = addCalendarDays(d, -1);
    return d;
  }

  /**
   * Moves n working days from a working day (n may be negative). addWorkdays(d, 0) = nextWorkday(d).
   */
  addWorkdays(iso: string, n: number): string {
    let d = n >= 0 ? this.nextWorkday(iso) : this.prevWorkday(iso);
    const step = n >= 0 ? 1 : -1;
    let left = Math.abs(n);
    let guard = 0;
    while (left > 0 && guard++ < 100000) {
      d = addCalendarDays(d, step);
      if (this.isWorkday(d)) left--;
    }
    return d;
  }

  /** Finish date of a task of `duration` working days starting on `start` (inclusive). Milestones: duration 0 → start. */
  finishFrom(start: string, duration: number): string {
    return duration <= 0 ? this.nextWorkday(start) : this.addWorkdays(start, duration - 1);
  }

  /** Start date of a task of `duration` working days finishing on `finish`. */
  startFrom(finish: string, duration: number): string {
    return duration <= 0 ? this.prevWorkday(finish) : this.addWorkdays(this.prevWorkday(finish), -(duration - 1));
  }

  /** Signed number of working days to move from a to b (0 if same working day). */
  workdaysBetween(a: string, b: string): number {
    if (a === b) return 0;
    const sign = b > a ? 1 : -1;
    let d = a;
    let n = 0;
    let guard = 0;
    while (d !== b && guard++ < 100000) {
      d = addCalendarDays(d, sign);
      if (this.isWorkday(d)) n += sign;
    }
    return n;
  }

  /** Working days in [a, b] inclusive. */
  countWorkdaysInclusive(a: string, b: string): number {
    if (b < a) return 0;
    let n = 0;
    for (let d = a, g = 0; d <= b && g < 100000; d = addCalendarDays(d, 1), g++) if (this.isWorkday(d)) n++;
    return n;
  }

  /** All working days in [a, b]. */
  workdaysIn(a: string, b: string): string[] {
    const out: string[] = [];
    for (let d = a, g = 0; d <= b && g < 100000; d = addCalendarDays(d, 1), g++) if (this.isWorkday(d)) out.push(d);
    return out;
  }
}
