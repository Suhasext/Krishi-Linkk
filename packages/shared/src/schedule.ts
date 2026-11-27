import { DEFAULT_TIMEZONE } from './constants';

/** India has no daylight saving, so Asia/Kolkata is a fixed +05:30 offset. */
const KOLKATA_OFFSET = '+05:30';

export interface WorkInterval {
  start: Date;
  end: Date;
}

export interface ScheduleInput {
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
}

/** Normalized UTC instants for a request's schedule, interpreted in Asia/Kolkata. */
export function toWorkInterval(schedule: ScheduleInput): WorkInterval {
  return {
    start: new Date(`${schedule.startDate}T${schedule.startTime}:00${KOLKATA_OFFSET}`),
    end: new Date(`${schedule.endDate}T${schedule.endTime}:00${KOLKATA_OFFSET}`),
  };
}

/** Overlap rule from the PRD: a.start < b.end AND a.end > b.start. Adjacent intervals do not overlap. */
export function intervalsOverlap(a: WorkInterval, b: WorkInterval): boolean {
  return a.start.getTime() < b.end.getTime() && a.end.getTime() > b.start.getTime();
}

/** End must not precede start; on the same day the end time must be later. */
export function isScheduleValid(schedule: ScheduleInput): boolean {
  const { start, end } = toWorkInterval(schedule);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
  if (schedule.endDate < schedule.startDate) return false;
  return end.getTime() > start.getTime();
}

/** Local calendar date (YYYY-MM-DD) in Asia/Kolkata for a UTC instant. */
export function toLocalDate(instant: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}
