import { model, Schema, type InferSchemaType } from 'mongoose';
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  BOOKING_STATUSES,
  GROUP_ASSIGNMENT_STATUSES,
} from '@krishilink/shared';

const applicationSchema = new Schema(
  {
    requestId: { type: Schema.Types.ObjectId, ref: 'WorkRequest', required: true },
    workerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    source: { type: String, enum: APPLICATION_SOURCES, required: true },
    status: { type: String, enum: APPLICATION_STATUSES, default: 'PENDING' },
    message: { type: String },
    invitedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    respondedAt: { type: Date },
  },
  { timestamps: true },
);
applicationSchema.index({ requestId: 1, workerUserId: 1 }, { unique: true });
applicationSchema.index({ workerUserId: 1, status: 1 });

export type ApplicationDoc = InferSchemaType<typeof applicationSchema>;
export const Application = model('Application', applicationSchema);

const bookingSchema = new Schema(
  {
    requestId: { type: Schema.Types.ObjectId, ref: 'WorkRequest', required: true },
    workerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', required: true },
    confirmedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: BOOKING_STATUSES, default: 'CONFIRMED' },
    idempotencyKey: { type: String },
    interval: {
      type: new Schema(
        { start: { type: Date, required: true }, end: { type: Date, required: true } },
        { _id: false },
      ),
      required: true,
    },
    snapshot: {
      type: new Schema(
        {
          title: String,
          cropId: String,
          taskId: String,
          startDate: String,
          endDate: String,
          startTime: String,
          endTime: String,
          location: new Schema(
            { district: String, taluk: String, village: String },
            { _id: false },
          ),
          wage: new Schema({ amount: Number, currency: String, unit: String }, { _id: false }),
        },
        { _id: false },
      ),
      required: true,
    },
    cancellationReason: { type: String },
    cancelledAt: { type: Date },
    cancelledByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    fixtureKey: { type: String },
  },
  { timestamps: true },
);
bookingSchema.index({ workerUserId: 1, status: 1, 'interval.start': 1, 'interval.end': 1 });
bookingSchema.index({ requestId: 1, status: 1 });
bookingSchema.index(
  { requestId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
// Database-level guard against a second confirmed booking for the same worker and request.
bookingSchema.index(
  { requestId: 1, workerUserId: 1 },
  { unique: true, partialFilterExpression: { status: 'CONFIRMED' } },
);
bookingSchema.index(
  { fixtureKey: 1 },
  { unique: true, partialFilterExpression: { fixtureKey: { $type: 'string' } } },
);

export type BookingDoc = InferSchemaType<typeof bookingSchema>;
export const Booking = model('Booking', bookingSchema);

const groupAssignmentSchema = new Schema(
  {
    requestId: { type: Schema.Types.ObjectId, ref: 'WorkRequest', required: true },
    workerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    coordinatorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: GROUP_ASSIGNMENT_STATUSES, default: 'PROPOSED' },
    consentAt: { type: Date },
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application' },
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking' },
    replacedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    conflictReason: { type: String },
  },
  { timestamps: true },
);
groupAssignmentSchema.index({ requestId: 1, workerUserId: 1 }, { unique: true });
groupAssignmentSchema.index({ workerUserId: 1, status: 1 });

export type GroupAssignmentDoc = InferSchemaType<typeof groupAssignmentSchema>;
export const GroupAssignment = model('GroupAssignment', groupAssignmentSchema);
