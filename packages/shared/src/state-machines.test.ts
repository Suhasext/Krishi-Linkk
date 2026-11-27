import { describe, expect, it } from 'vitest';
import {
  APPLICATION_TRANSITIONS,
  BOOKING_TRANSITIONS,
  GROUP_ASSIGNMENT_TRANSITIONS,
  REQUEST_TRANSITIONS,
  canTransition,
} from './state-machines';

describe('request state machine', () => {
  it.each([
    ['DRAFT', 'PUBLISHED'],
    ['PUBLISHED', 'PAUSED'],
    ['PAUSED', 'PUBLISHED'],
    ['PUBLISHED', 'FILLED'],
    ['PUBLISHED', 'CANCELLED'],
    ['PAUSED', 'CANCELLED'],
    ['FILLED', 'CANCELLED'],
    ['FILLED', 'COMPLETED'],
  ] as const)('allows %s -> %s', (from, to) => {
    expect(canTransition(REQUEST_TRANSITIONS, from, to)).toBe(true);
  });

  it.each([
    ['DRAFT', 'COMPLETED'],
    ['DRAFT', 'CANCELLED'],
    ['PAUSED', 'FILLED'],
    ['PUBLISHED', 'COMPLETED'],
    ['CANCELLED', 'PUBLISHED'],
    ['COMPLETED', 'CANCELLED'],
  ] as const)('rejects %s -> %s', (from, to) => {
    expect(canTransition(REQUEST_TRANSITIONS, from, to)).toBe(false);
  });
});

describe('application state machine', () => {
  it('allows the PRD transitions only', () => {
    expect(canTransition(APPLICATION_TRANSITIONS, 'PENDING', 'ACCEPTED')).toBe(true);
    expect(canTransition(APPLICATION_TRANSITIONS, 'PENDING', 'REJECTED')).toBe(true);
    expect(canTransition(APPLICATION_TRANSITIONS, 'PENDING', 'WITHDRAWN')).toBe(true);
    expect(canTransition(APPLICATION_TRANSITIONS, 'ACCEPTED', 'CANCELLED')).toBe(true);
    expect(canTransition(APPLICATION_TRANSITIONS, 'REJECTED', 'ACCEPTED')).toBe(false);
    expect(canTransition(APPLICATION_TRANSITIONS, 'WITHDRAWN', 'PENDING')).toBe(false);
    expect(canTransition(APPLICATION_TRANSITIONS, 'ACCEPTED', 'WITHDRAWN')).toBe(false);
  });
});

describe('booking state machine', () => {
  it('only CONFIRMED bookings can be cancelled, completed or marked no-show', () => {
    expect(canTransition(BOOKING_TRANSITIONS, 'OFFERED', 'CONFIRMED')).toBe(true);
    expect(canTransition(BOOKING_TRANSITIONS, 'OFFERED', 'DECLINED')).toBe(true);
    expect(canTransition(BOOKING_TRANSITIONS, 'CONFIRMED', 'CANCELLED')).toBe(true);
    expect(canTransition(BOOKING_TRANSITIONS, 'CONFIRMED', 'COMPLETED')).toBe(true);
    expect(canTransition(BOOKING_TRANSITIONS, 'CONFIRMED', 'NO_SHOW')).toBe(true);
    expect(canTransition(BOOKING_TRANSITIONS, 'OFFERED', 'CANCELLED')).toBe(false);
    expect(canTransition(BOOKING_TRANSITIONS, 'CANCELLED', 'CANCELLED')).toBe(false);
    expect(canTransition(BOOKING_TRANSITIONS, 'DECLINED', 'CONFIRMED')).toBe(false);
  });
});

describe('group assignment state machine', () => {
  it('follows PROPOSED -> WORKER_ACCEPTED -> CONFIRMED', () => {
    expect(canTransition(GROUP_ASSIGNMENT_TRANSITIONS, 'PROPOSED', 'WORKER_ACCEPTED')).toBe(true);
    expect(canTransition(GROUP_ASSIGNMENT_TRANSITIONS, 'WORKER_ACCEPTED', 'CONFIRMED')).toBe(true);
    expect(canTransition(GROUP_ASSIGNMENT_TRANSITIONS, 'CONFIRMED', 'CANCELLED')).toBe(true);
  });

  it('does not let a coordinator skip worker acceptance', () => {
    expect(canTransition(GROUP_ASSIGNMENT_TRANSITIONS, 'PROPOSED', 'CONFIRMED')).toBe(false);
    expect(canTransition(GROUP_ASSIGNMENT_TRANSITIONS, 'DECLINED', 'CONFIRMED')).toBe(false);
  });
});
