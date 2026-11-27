import type {
  ApplicationStatus,
  BookingStatus,
  GroupAssignmentStatus,
  RequestStatus,
} from './enums';

type Transitions<S extends string> = Readonly<Record<S, readonly S[]>>;

export const REQUEST_TRANSITIONS: Transitions<RequestStatus> = {
  DRAFT: ['PUBLISHED'],
  PUBLISHED: ['PAUSED', 'FILLED', 'CANCELLED'],
  PAUSED: ['PUBLISHED', 'CANCELLED'],
  FILLED: ['CANCELLED', 'COMPLETED', 'PUBLISHED'],
  CANCELLED: [],
  COMPLETED: [],
};

export const APPLICATION_TRANSITIONS: Transitions<ApplicationStatus> = {
  PENDING: ['ACCEPTED', 'REJECTED', 'WITHDRAWN'],
  ACCEPTED: ['CANCELLED'],
  REJECTED: [],
  WITHDRAWN: [],
  CANCELLED: [],
};

export const BOOKING_TRANSITIONS: Transitions<BookingStatus> = {
  OFFERED: ['CONFIRMED', 'DECLINED'],
  CONFIRMED: ['CANCELLED', 'COMPLETED', 'NO_SHOW'],
  DECLINED: [],
  CANCELLED: [],
  COMPLETED: [],
  NO_SHOW: [],
};

export const GROUP_ASSIGNMENT_TRANSITIONS: Transitions<GroupAssignmentStatus> = {
  PROPOSED: ['WORKER_ACCEPTED', 'DECLINED', 'CONFLICT'],
  WORKER_ACCEPTED: ['CONFIRMED', 'CONFLICT'],
  DECLINED: [],
  CONFLICT: [],
  CONFIRMED: ['CANCELLED'],
  CANCELLED: [],
};

export function canTransition<S extends string>(table: Transitions<S>, from: S, to: S): boolean {
  return table[from].includes(to);
}
